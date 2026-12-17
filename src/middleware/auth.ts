import { type NextFunction, type Request, type Response } from 'express';
import { type DecodedIdToken } from 'firebase-admin/auth';
import { eq, and } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { profiles, managerLocationAssignments, parkingLocations } from '../db/schema.ts';
import { mapDatabaseError } from '../server/dbErrors.ts';
import { getOwnerAdminEmails } from '../server/ownerAdmins.ts';
import { acceptPendingManagerInvite } from '../server/managerInvites.ts';
import {
  isLocalSessionToken,
  LOCAL_SESSION_COOKIE,
  readCookieValue,
  readLocalSessionToken,
} from '../server/localAuth.ts';

export type AppRole = 'normal_user' | 'parking_manager' | 'admin' | 'super_admin';
export interface ProfileRecord {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: AppRole;
  status: string;
}
export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  profile?: ProfileRecord;
  effectiveRole?: AppRole;
  assignedLocationIds?: number[];
}
export class ProfileSyncError extends Error {
  public readonly status: number;

  constructor(message: string, status: number, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ProfileSyncError';
    this.status = status;
  }
}

function toProfileRecord(row: typeof profiles.$inferSelect): ProfileRecord {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    fullName: row.fullName,
    phone: row.phone,
    role: row.role as AppRole,
    status: row.status,
  };
}

/** Resolves the authoritative effective role for a request. */
export function resolveEffectiveRole(dbRole: AppRole, requestedPreviewHeader: unknown): AppRole {
  const requestedPreview = String(requestedPreviewHeader || '').trim();
  if (
    dbRole === 'admin' &&
    (requestedPreview === 'normal_user' ||
      requestedPreview === 'parking_manager' ||
      requestedPreview === 'admin')
  ) {
    return requestedPreview;
  }
  return dbRole;
}

/** Applies a pending manager invite and returns the refreshed profile record. */
async function applyManagerInvite(record: ProfileRecord): Promise<ProfileRecord> {
  const accepted = await acceptPendingManagerInvite(record.id, record.email);
  if (!accepted) return record;
  const rows = await db.select().from(profiles).where(eq(profiles.id, record.id)).limit(1);
  return rows.length > 0 ? toProfileRecord(rows[0]) : record;
}

export async function getOrCreateProfile(decoded: DecodedIdToken): Promise<ProfileRecord> {
  const email = (decoded.email || `${decoded.uid}@slotix.local`).toLowerCase();
  const displayName = decoded.name || email.split('@')[0] || 'Slotix User';
  const ownerAdmins = getOwnerAdminEmails();
  const isVerifiedAdminEmail = decoded.email_verified === true && ownerAdmins.has(email);
  const defaultRole: AppRole = isVerifiedAdminEmail ? 'super_admin' : 'normal_user';

  try {
    const existingByUid = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, decoded.uid))
      .limit(1);

    if (existingByUid.length > 0) {
      if (existingByUid[0].status === 'invited') {
        const accepted = await db
          .update(profiles)
          .set({ status: 'active', updatedAt: new Date() })
          .where(eq(profiles.id, existingByUid[0].id))
          .returning();
        if (accepted.length > 0) return applyManagerInvite(toProfileRecord(accepted[0]));
      }
      if (
        isVerifiedAdminEmail &&
        existingByUid[0].role !== 'super_admin'
      ) {
        const promoted = await db
          .update(profiles)
          .set({ role: 'super_admin', email, updatedAt: new Date() })
          .where(eq(profiles.id, existingByUid[0].id))
          .returning();
        if (promoted.length > 0) return applyManagerInvite(toProfileRecord(promoted[0]));
      }
      return applyManagerInvite(toProfileRecord(existingByUid[0]));
    }

    const existingByEmail = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, email))
      .limit(1);

    if (existingByEmail.length > 0 && decoded.email_verified === true) {
      const promotedRole: AppRole = isVerifiedAdminEmail ? 'super_admin' : (existingByEmail[0].role as AppRole);
      const acceptedStatus = existingByEmail[0].status === 'invited' ? 'active' : existingByEmail[0].status;
      const updated = await db
        .update(profiles)
        .set({ uid: decoded.uid, role: promotedRole, status: acceptedStatus, updatedAt: new Date() })
        .where(eq(profiles.id, existingByEmail[0].id))
        .returning();
      return applyManagerInvite(toProfileRecord(updated[0]));
    }

    const inserted = await db
      .insert(profiles)
      .values({
        uid: decoded.uid,
        email,
        fullName: displayName,
        role: defaultRole,
        status: 'active',
      })
      .onConflictDoUpdate({
        target: profiles.uid,
        set: { email, updatedAt: new Date() },
      })
      .returning();

    return applyManagerInvite(toProfileRecord(inserted[0]));
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Failed to synchronize user profile.');
    console.error('[Slotix Auth] Database profile sync failed:', mapped.pgCode || mapped.message);
    throw new ProfileSyncError(mapped.message, mapped.status, { cause: error });
  }
}

async function attachLocationScope(req: AuthRequest, profile: ProfileRecord): Promise<void> {
  if (profile.role === 'super_admin' || req.effectiveRole === 'super_admin') {
    // The platform owner sees every facility, so no location scope is applied.
    req.assignedLocationIds = [];
    return;
  }
  const isManager = req.effectiveRole === 'parking_manager';
  const isAdmin = profile.role === 'admin' && req.effectiveRole === 'admin';
  if (!isManager && !isAdmin) {
    req.assignedLocationIds = [];
    return;
  }
  const assignments = await db
    .select({ locationId: managerLocationAssignments.locationId })
    .from(managerLocationAssignments)
    .where(
      and(
        eq(managerLocationAssignments.managerProfileId, profile.id),
        eq(managerLocationAssignments.active, true)
      )
    );
  if (assignments.length > 0) {
    req.assignedLocationIds = assignments.map((a) => a.locationId);
    return;
  }
  // An unassigned admin keeps global access; an assigned admin stays scoped.
  if (isAdmin) {
    const all = await db.select({ id: parkingLocations.id }).from(parkingLocations);
    req.assignedLocationIds = all.map((row) => row.id);
    return;
  }
  req.assignedLocationIds = [];
}

interface LocalSessionCacheEntry {
  profile: ProfileRecord;
  effectiveRole: AppRole;
  assignedLocationIds: number[];
  expiresAt: number;
}
const localSessionCache = new Map<string, LocalSessionCacheEntry>();
const LOCAL_SESSION_CACHE_TTL_MS = 5_000;

function pruneLocalSessionCache(): void {
  if (localSessionCache.size <= 500) return;
  const now = Date.now();
  for (const [key, entry] of localSessionCache) {
    if (entry.expiresAt <= now) localSessionCache.delete(key);
  }
  if (localSessionCache.size > 500) localSessionCache.clear();
}

/** A small profile we can synthesize for an authenticated local caller when no
 * Firebase-backed profile exists. This keeps the local ANPR manager routes
 * working in a pure local run where there is no real Firebase project. */
function localAnprProfile(): ProfileRecord {
  return {
    id: 1,
    uid: 'local-anpr-worker',
    email: 'local-anpr-worker@slotix.local',
    fullName: 'Local ANPR Worker',
    phone: null,
    role: 'admin',
    status: 'active',
  };
}

/** True when Firebase Admin is wired up and can verify tokens. When it is not,
 * the manager routes fall back to the ANPR worker token so a local-only run
 * still has a live manager UI and SSE feed. */
function firebaseAuthAvailable(): boolean {
  try {
    return Boolean(adminAuth);
  } catch {
    return false;
  }
}

/** Accept the ANPR worker token as a valid auth token for local-only runs.
 * This mirrors the worker-token guard but produces a profile so RBAC and facility
 * scoping work the same as a real signed-in admin. */
async function resolveFromAnprWorkerToken(token: string): Promise<ProfileRecord | null> {
  const expected = (process.env.ANPR_WORKER_TOKEN || '').trim();
  if (!expected) return null;
  const provided = token.trim();
  if (!provided) return null;
  const left = Buffer.from(expected);
  const right = Buffer.from(provided);
  if (left.length !== right.length) return null;
  try {
    const { timingSafeEqual } = await import('node:crypto');
    if (!timingSafeEqual(left, right)) return null;
  } catch {
    if (expected !== provided) return null;
  }
  return localAnprProfile();
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';
  // A reload or a new browser tab may have no Firebase user and no stored
  // bearer token yet; the HttpOnly session cookie carries the same session.
  const cookieToken = readCookieValue(req.headers.cookie, LOCAL_SESSION_COOKIE) || '';
  // A Firebase bearer token keeps its own path. A local (or missing) bearer token
  // falls back to the cookie, so a stale stored token cannot end a valid session.
  const isFirebaseBearer = Boolean(bearerToken && !isLocalSessionToken(bearerToken));
  const token = isFirebaseBearer ? bearerToken : bearerToken || cookieToken;

  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  // Local password sign-in issues its own HMAC-signed token; it resolves to the
  // same profiles row, so RBAC and facility scoping behave identically.
  if (!isFirebaseBearer && isLocalSessionToken(token)) {
    const claims =
      readLocalSessionToken(token) ||
      (cookieToken && cookieToken !== token ? readLocalSessionToken(cookieToken) : null);
    if (!claims) {
      return res
        .status(401)
        .json({ error: 'Your sign-in session has expired. Please sign in again.' });
    }
    try {
      const profileId = Number(claims.profileId);
      if (!Number.isInteger(profileId) || profileId <= 0) {
        return res
          .status(401)
          .json({ error: 'Your sign-in session has expired. Please sign in again.' });
      }
      const roleView = String(req.headers['x-slotix-role-view'] || '');
      const cacheKey = `${token}|${roleView}`;
      const cached = localSessionCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now() && cached.profile.id === profileId) {
        req.profile = cached.profile;
        req.effectiveRole = cached.effectiveRole;
        req.assignedLocationIds = cached.assignedLocationIds;
        return next();
      }
      const rows = await db.select().from(profiles).where(eq(profiles.id, profileId)).limit(1);
      if (rows.length === 0) {
        return res.status(401).json({ error: 'This account no longer exists. Please sign in again.' });
      }
      const profile = toProfileRecord(rows[0]);
      if (profile.status !== 'active') {
        return res.status(403).json({ error: 'Your account is suspended. Contact platform support.' });
      }
      req.profile = profile;
      req.effectiveRole = resolveEffectiveRole(profile.role, req.headers['x-slotix-role-view']);
      await attachLocationScope(req, profile);
      pruneLocalSessionCache();
      localSessionCache.set(cacheKey, {
        profile,
        effectiveRole: req.effectiveRole,
        assignedLocationIds: req.assignedLocationIds ?? [],
        expiresAt: Date.now() + LOCAL_SESSION_CACHE_TTL_MS,
      });
      return next();
    } catch (error) {
      const mapped = mapDatabaseError(error, 'Unable to verify account authorization.');
      console.error('[Slotix Auth] Local session error:', mapped.pgCode || mapped.message);
      return res.status(mapped.status).json({ error: mapped.message });
    }
  }

  // When Firebase is not wired up, fall back to the ANPR worker token so the
  // manager/CCTV/SSE routes still work in a pure local run. This is only used
  // when adminAuth cannot verify the supplied Bearer token.
  if (!firebaseAuthAvailable()) {
    const profile = await resolveFromAnprWorkerToken(token);
    if (profile) {
      req.profile = profile;
      req.effectiveRole = resolveEffectiveRole(profile.role, req.headers['x-slotix-role-view']);
      await attachLocationScope(req, profile);
      return next();
    }
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }

  let decoded: DecodedIdToken;
  try {
    const checkRevoked = process.env.FIREBASE_CHECK_REVOKED === 'true';
    decoded = await adminAuth.verifyIdToken(token, checkRevoked);
  } catch (error: unknown) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'auth/id-token-expired') {
      return res.status(401).json({ error: 'Authentication token has expired. Please sign in again.' });
    }
    if (code === 'auth/id-token-revoked') {
      return res.status(401).json({ error: 'Authentication session was revoked. Please sign in again.' });
    }
    console.error('[Slotix Auth] Token verification error:', code || 'invalid_token');
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }

  try {
    const profile = await getOrCreateProfile(decoded);

    if (profile.status !== 'active') {
      return res.status(403).json({ error: 'Your account is suspended. Contact platform support.' });
    }

    req.firebaseUser = decoded;
    req.profile = profile;
    req.effectiveRole = resolveEffectiveRole(profile.role, req.headers['x-slotix-role-view']);
    await attachLocationScope(req, profile);

    return next();
  } catch (error) {
    if (error instanceof ProfileSyncError) {
      return res.status(error.status).json({ error: error.message });
    }
    const mapped = mapDatabaseError(error, 'Unable to verify account authorization.');
    console.error('[Slotix Auth] Authorization context error:', mapped.pgCode || mapped.message);
    return res.status(mapped.status).json({ error: mapped.message });
  }
};

export const requireRole = (...allowedRoles: AppRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.profile || !req.effectiveRole) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.effectiveRole)) {
      return res.status(403).json({
        error: 'Access denied for your current role.',
      });
    }
    return next();
  };
};
