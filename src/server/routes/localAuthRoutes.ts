import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  localCredentials,
  managerLocationAssignments,
  parkingLocations,
  profiles,
} from '../../db/schema.ts';
import {
  clearAttempts,
  clearLocalSessionCookie,
  ensureLocalCredentialTable,
  hashPassword,
  isLocalAuthEnabled,
  isThrottled,
  issueLocalSessionToken,
  noteFailedAttempt,
  setLocalSessionCookie,
  verifyPassword,
} from '../localAuth.ts';
import { mapDatabaseError } from '../dbErrors.ts';
import { isOwnerAdminEmail } from '../ownerAdmins.ts';
import { mirrorAccountInBackground, type MirrorAccountRole } from '../supabaseAccounts.ts';
import { acceptPendingManagerInvite } from '../managerInvites.ts';

export const localAuthRouter = Router();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,32}$/;

/** The three account types the sign-in page offers. */
const ACCOUNT_TYPES = ['customer', 'manager', 'admin', 'super_admin'] as const;
type AccountType = (typeof ACCOUNT_TYPES)[number];

const ROLE_FOR_ACCOUNT_TYPE: Record<AccountType, 'normal_user' | 'parking_manager' | 'admin' | 'super_admin'> = {
  customer: 'normal_user',
  manager: 'parking_manager',
  admin: 'admin',
  super_admin: 'super_admin',
};

function readAccountType(value: unknown): AccountType | null {
  const raw = String(value ?? '')
    .trim()
    .toLowerCase();
  return (ACCOUNT_TYPES as readonly string[]).includes(raw) ? (raw as AccountType) : null;
}

/** Facilities a signed-in account may see, using the same scope as the API middleware. */
async function loadAssignedLocations(profile: { id: number; role: string }) {
  if (profile.role === 'parking_manager' || profile.role === 'admin') {
    const assigned = await db
      .select({
        locationId: managerLocationAssignments.locationId,
        name: parkingLocations.name,
        code: parkingLocations.code,
      })
      .from(managerLocationAssignments)
      .innerJoin(parkingLocations, eq(managerLocationAssignments.locationId, parkingLocations.id))
      .where(
        and(
          eq(managerLocationAssignments.managerProfileId, profile.id),
          eq(managerLocationAssignments.active, true)
        )
      );
    if (assigned.length > 0) return assigned;
    if (profile.role === 'admin') {
      return db
        .select({
          locationId: parkingLocations.id,
          name: parkingLocations.name,
          code: parkingLocations.code,
        })
        .from(parkingLocations)
        .orderBy(parkingLocations.name);
    }
  }
  return [];
}

/** GET /api/auth/local/status — lets the UI know whether to offer local sign-in. */
localAuthRouter.get('/status', (_req, res) => {
  return res.json({ enabled: isLocalAuthEnabled() });
});

function rejectWhenDisabled(res: import('express').Response): boolean {
  if (isLocalAuthEnabled()) return false;
  res.status(503).json({
    error: 'Email & password sign-in is disabled on this server. Set LOCAL_AUTH_ENABLED=true and restart.',
  });
  return true;
}

/** Clears the session cookie and any stored password session. */
localAuthRouter.post('/logout', (req, res) => {
  clearLocalSessionCookie(res, req.secure);
  return res.json({ ok: true });
});

function readCredentials(body: unknown) {
  const input = (body ?? {}) as Record<string, unknown>;
  return {
    email: String(input.email ?? '')
      .trim()
      .toLowerCase(),
    password: String(input.password ?? ''),
    fullName: String(input.fullName ?? '').trim(),
    phone: String(input.phone ?? '').trim(),
    username: String(input.username ?? '').trim(),
    accountType: readAccountType(input.accountType),
  };
}

/** POST /api/auth/local/register — creates a profile + password credential. */
localAuthRouter.post('/register', async (req, res) => {
  if (rejectWhenDisabled(res)) return;
  const { email, password, fullName, phone, username: rawUsername, accountType } =
    readCredentials(req.body);
  // Username is optional; when omitted it falls back to the email local part.
  const username = rawUsername || email.split('@')[0] || '';

  if (!EMAIL_PATTERN.test(email)) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }
  if (fullName.length < 2) {
    return res.status(400).json({ error: 'Enter your full name.' });
  }
  if (rawUsername && !USERNAME_PATTERN.test(rawUsername)) {
    return res.status(400).json({
      error: 'Username must be 3-32 characters: letters, numbers, dot, dash or underscore.',
    });
  }
  // Self-service sign-up never creates an administrator unless the address is an
  // authorized one (ADMIN_EMAILS / the built-in owner list).
  if ((accountType === 'admin' || accountType === 'super_admin') && !isOwnerAdminEmail(email)) {
    return res.status(403).json({
      error:
        'Admin accounts can only be created for authorized administrator emails. Create a Customer or Manager account instead.',
    });
  }

  try {
    await ensureLocalCredentialTable();

    const existingByEmail = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, email))
      .limit(1);

    // Never let a password attach to an account that was verified through Firebase.
    if (existingByEmail.length > 0 && !existingByEmail[0].uid.startsWith('local_')) {
      return res.status(409).json({
        error: 'This email already belongs to a Google account. Sign in with Google instead.',
      });
    }

    const existingCredential = await db
      .select()
      .from(localCredentials)
      .where(eq(localCredentials.email, email))
      .limit(1);
    if (existingCredential.length > 0) {
      return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
    }

    const passwordHash = await hashPassword(password);
    const isPendingInvite = existingByEmail.length > 0 && existingByEmail[0].status === 'invited';
    const role =
      isPendingInvite
        ? (existingByEmail[0].role as 'normal_user' | 'parking_manager' | 'admin')
        : accountType === 'super_admin' && isOwnerAdminEmail(email)
          ? 'super_admin'
          : isOwnerAdminEmail(email)
            ? 'admin'
            : accountType
              ? ROLE_FOR_ACCOUNT_TYPE[accountType]
              : 'normal_user';

    let profileRow = existingByEmail[0];
    if (profileRow) {
      if (profileRow.status !== 'invited' && profileRow.status !== 'active') {
        return res.status(409).json({
          error: 'This account is not available for registration.',
        });
      }
      const updated = await db
        .update(profiles)
        .set({
          fullName,
          phone,
          role,
          status: 'active',
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, profileRow.id))
        .returning();
      profileRow = updated[0];
    } else {
      const inserted = await db
        .insert(profiles)
        .values({
          uid: `local_${randomUUID()}`,
          email,
          fullName,
          phone,
          role,
          status: 'active',
        })
        .returning();
      profileRow = inserted[0];
    }

    await db.insert(localCredentials).values({
      profileId: profileRow.id,
      email,
      username,
      passwordHash,
    });

    // A pending admin invite upgrades this account to Parking Manager and links
    // the assigned facility, so the person lands on the Manager Ops dashboard.
    const acceptedInvite = await acceptPendingManagerInvite(profileRow.id, email);
    if (acceptedInvite) {
      profileRow = { ...profileRow, role: 'parking_manager', status: 'active' };
    }

    // Mirror the account into Supabase (customers/managers/admins). No-op until
    // SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set.
    mirrorAccountInBackground({
      profileId: profileRow.id,
      email,
      username,
      fullName: profileRow.fullName,
      phone: profileRow.phone,
      role: profileRow.role as MirrorAccountRole,
      status: profileRow.status,
      passwordHash,
      createdAt: profileRow.createdAt,
    });

    const assignedLocations = await loadAssignedLocations(profileRow);
    const registrationToken = issueLocalSessionToken(profileRow.id, email);
    setLocalSessionCookie(res, registrationToken, req.secure);
    return res.status(201).json({
      token: registrationToken,
      profile: profileRow,
      effectiveRole: profileRow.role,
      assignedLocations,
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Could not create the local account.');
    console.error('[Slotix Auth] Local registration failed:', mapped.pgCode || mapped.message);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});

/** POST /api/auth/local/login — verifies the password and issues a session token. */
localAuthRouter.post('/login', async (req, res) => {
  if (rejectWhenDisabled(res)) return;
  const { email, password, accountType } = readCredentials(req.body);

  if (!EMAIL_PATTERN.test(email) || !password) {
    return res.status(400).json({ error: 'Enter your email address and password.' });
  }
  if (isThrottled(email)) {
    return res
      .status(429)
      .json({ error: 'Too many failed attempts. Wait 15 minutes and try again.' });
  }

  try {
    await ensureLocalCredentialTable();

    const rows = await db
      .select({
        credential: localCredentials,
        profile: profiles,
      })
      .from(localCredentials)
      .innerJoin(profiles, eq(localCredentials.profileId, profiles.id))
      .where(eq(localCredentials.email, email))
      .limit(1);

    if (rows.length === 0) {
      noteFailedAttempt(email);
      return res.status(401).json({ error: 'Invalid email address or password.' });
    }

    const { credential, profile } = rows[0];
    const passwordOk = await verifyPassword(password, credential.passwordHash);
    if (!passwordOk) {
      noteFailedAttempt(email);
      return res.status(401).json({ error: 'Invalid email address or password.' });
    }
    if (profile.status !== 'active') {
      return res.status(403).json({ error: 'Your account is suspended. Contact platform support.' });
    }
    if (isOwnerAdminEmail(profile.email) && profile.role !== 'super_admin') {
      const promoted = await db
        .update(profiles)
        .set({ role: 'super_admin', updatedAt: new Date() })
        .where(eq(profiles.id, profile.id))
        .returning();
      if (promoted.length > 0) {
        profile.role = promoted[0].role;
      }
    }
    // The account role comes from this profile row, so the app can send the
    // person to their own dashboard without a role tab on the sign-in page.
    clearAttempts(email);
    const signedInAt = new Date();

    // Accept a pending manager invite and record the login time in parallel.
    const [, acceptedInvite] = await Promise.all([
      db
        .update(localCredentials)
        .set({ lastLoginAt: signedInAt, updatedAt: signedInAt })
        .where(eq(localCredentials.id, credential.id)),
      acceptPendingManagerInvite(profile.id, profile.email),
    ]);
    if (acceptedInvite) {
      profile.role = 'parking_manager';
      profile.status = 'active';
    }

    const assignedLocations = await loadAssignedLocations(profile);

    // Keep the Supabase mirror fresh on every successful sign-in.
    mirrorAccountInBackground({
      profileId: profile.id,
      email: profile.email,
      username: credential.username,
      fullName: profile.fullName,
      phone: profile.phone,
      role: profile.role as MirrorAccountRole,
      status: profile.status,
      passwordHash: credential.passwordHash,
      createdAt: profile.createdAt,
      lastLoginAt: signedInAt,
    });

    const sessionToken = issueLocalSessionToken(profile.id, email);
    setLocalSessionCookie(res, sessionToken, req.secure);
    return res.json({
      token: sessionToken,
      profile,
      effectiveRole: profile.role,
      assignedLocations,
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Could not complete sign in.');
    console.error('[Slotix Auth] Local login failed:', mapped.pgCode || mapped.message);
    return res.status(mapped.status).json({ error: mapped.message });
  }
});
