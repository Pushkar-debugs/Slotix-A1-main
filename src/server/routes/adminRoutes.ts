import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  bookings,
  cameras,
  cctvEvents,
  feedback,
  localCredentials,
  managerInvites,
  managerLocationAssignments,
  parkingLocations,
  parkingSessions,
  parkingSlots,
  parkingZones,
  payments,
  profiles,
  supportReports,
  systemSettings,
} from '../../db/schema.ts';
import { type AuthRequest, requireAuth, requireRole } from '../../middleware/auth.ts';
import { writeAuditLog } from '../audit.ts';
import { generateReportRef } from '../paymentCrypto.ts';
import { mapDatabaseError } from '../dbErrors.ts';
import { ensureLocalCredentialTable, hashPassword, verifyPassword } from '../localAuth.ts';
import { getSecretReadiness } from '../secrets.ts';
import { mirrorAccountInBackground } from '../supabaseAccounts.ts';
import { anprWorkerSupervisorStatus } from '../anpr/workerSupervisor.ts';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole('admin'));

/** Location ids this admin may see: assigned facilities, or all for an unassigned admin. */
function adminLocationIds(req: AuthRequest): number[] {
  return req.assignedLocationIds ?? [];
}

/** A safe non-empty list for SQL IN filters when the scope is empty. */
function scopeIds(ids: number[]): number[] {
  return ids.length > 0 ? ids : [-1];
}

// User Management lists customer/driver accounts only. Role changes moved to the
// manager email invite flow, so this endpoint only changes account status.
const updateUserSchema = z.object({
  status: z.enum(['active', 'suspended']),
});

const assignManagerSchema = z
  .object({
    managerProfileId: z.number().int().positive().optional(),
    managerEmail: z.string().trim().email().max(160).optional(),
    locationId: z.number().int().positive(),
  })
  .refine((data) => Boolean(data.managerProfileId) || Boolean(data.managerEmail), {
    message: 'Provide a manager account or a manager email.',
  });

const createManagerSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(160),
  password: z.string().min(6).max(128),
});

const superAdminFeedbackSchema = z.object({
  subject: z.string().trim().min(3).max(160),
  category: z.enum(['platform_issue', 'payment_issue', 'facility_issue', 'account_issue', 'other']).default('other'),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  description: z.string().trim().min(10).max(2000),
});

// A payment is "cash" at the counter, "online" through a gateway, or still waiting.
function resolvePaymentMode(row: {
  status: string;
  paymentMethodLabel?: string | null;
  provider?: string | null;
}): 'cash' | 'online' | 'pending' {
  if (row.status === 'pending' || row.status === 'refund_pending') return 'pending';
  const label = `${row.paymentMethodLabel ?? ''} ${row.provider ?? ''}`.toLowerCase();
  if (label.includes('cash') || label.includes('counter')) return 'cash';
  return 'online';
}

// Explicitly excludes EV Charging Facilities fields per project scope exclusions
const createLocationSchema = z.object({
  code: z.string().trim().min(3).max(24).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(3).max(120),
  address: z.string().trim().min(5).max(200),
  city: z.string().trim().min(2).max(80),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  hourlyRateCents: z.number().int().min(100).max(100000),
  openingHours: z.string().trim().min(2).max(80).default('24/7'),
  isOpen247: z.boolean().default(true),
  status: z.enum(['active', 'maintenance', 'inactive']).default('active'),
  supportedVehicleTypes: z.array(z.enum(['car', 'suv', 'motorcycle'])).min(1),
  description: z.string().trim().max(500).optional().default(''),
  initialSlotCount: z.number().int().min(2).max(40).optional().default(8),
  isDemoData: z.boolean().optional().default(false),
});

const updateLocationSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  address: z.string().trim().min(5).max(200).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  hourlyRateCents: z.number().int().min(100).max(100000).optional(),
  openingHours: z.string().trim().min(2).max(80).optional(),
  isOpen247: z.boolean().optional(),
  status: z.enum(['active', 'maintenance', 'inactive']).optional(),
  description: z.string().trim().max(500).optional(),
  isDemoData: z.boolean().optional(),
});

const updateSettingSchema = z.object({
  value: z.string().trim().min(1).max(200),
});

const updateOwnProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(30).optional().default(''),
});

const passwordChangeSchema = z.object({
  currentPassword: z.string().max(128).optional(),
  newPassword: z.string().min(8).max(128),
});

const updateSupportReportSchema = z.object({
  status: z.enum(['open', 'in_review', 'resolved', 'closed']),
  resolutionNotes: z.string().trim().max(1500).optional().default(''),
});

const createZoneSchema = z.object({
  name: z.string().trim().min(2).max(100),
  floor: z.string().trim().min(1).max(40),
});

const createSlotSchema = z.object({
  zoneId: z.number().int().positive(),
  slotCode: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .transform((v) => v.toUpperCase()),
  vehicleType: z.enum(['car', 'suv', 'motorcycle']).default('car'),
  operationalStatus: z
    .enum(['available', 'occupied', 'reserved', 'maintenance'])
    .default('available'),
});

const createCameraSchema = z.object({
  sourceCameraId: z
    .string()
    .trim()
    .min(3)
    .max(80)
    .transform((v) => v.toUpperCase()),
  zoneId: z.number().int().positive().nullable().optional(),
  name: z.string().trim().min(3).max(120),
  rtspUrl: z.string().url().optional(),
  protocol: z.enum(['RTSP', 'RTMP']).default('RTSP'),
  enabled: z.boolean().default(false),
  status: z.enum(['disabled', 'enabled', 'online', 'offline', 'error']).default('disabled'),
});

const updateCameraSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  zoneId: z.number().int().positive().nullable().optional(),
  rtspUrl: z.string().url().optional(),
  protocol: z.enum(['RTSP', 'RTMP']).optional(),
  enabled: z.boolean().optional(),
  status: z.enum(['disabled', 'enabled', 'online', 'offline', 'error']).optional(),
});

// Uses the settled value of one dashboard query, or an empty list when that
// table is missing, empty or blocked. One bad query never blanks the dashboard.
function settledRows<T>(result: PromiseSettledResult<T[]>, label: string): T[] {
  if (result.status === 'fulfilled') return result.value;
  const reason = result.reason;
  console.warn(
    `Admin dashboard: ${label} unavailable, using empty list:`,
    reason instanceof Error ? reason.message : reason
  );
  return [];
}

// 1. Admin Main Dashboard
adminRouter.get('/dashboard', async (req: AuthRequest, res) => {
  try {
    const scoped = scopeIds(adminLocationIds(req));
    const [usersR, locationsR, zonesR, slotsR, bookingsR, sessionsR, paymentsR, reportsR, cctvR, auditR] =
      await Promise.allSettled([
        db.select().from(profiles),
        db.select().from(parkingLocations).where(inArray(parkingLocations.id, scoped)),
        db.select().from(parkingZones).where(inArray(parkingZones.locationId, scoped)),
        db.select().from(parkingSlots).where(inArray(parkingSlots.locationId, scoped)),
        db.select().from(bookings).where(inArray(bookings.locationId, scoped)),
        db.select().from(parkingSessions).where(inArray(parkingSessions.locationId, scoped)),
        db.select().from(payments).where(inArray(payments.locationId, scoped)),
        db.select().from(supportReports).where(inArray(supportReports.locationId, scoped)),
        db
          .select()
          .from(cctvEvents)
          .where(
            and(
              inArray(cctvEvents.locationId, scoped),
              eq(cctvEvents.reviewStatus, 'pending')
            )
          ),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(10),
      ]);

    const allUsers = settledRows(usersR, 'profiles');
    const allLocations = settledRows(locationsR, 'parking locations');
    const allZones = settledRows(zonesR, 'parking zones');
    const allSlots = settledRows(slotsR, 'parking slots');
    const allBookings = settledRows(bookingsR, 'bookings');
    const allSessions = settledRows(sessionsR, 'parking sessions');
    const allPayments = settledRows(paymentsR, 'payments');
    const allReports = settledRows(reportsR, 'support reports');
    const pendingCctv = settledRows(cctvR, 'pending CCTV events');
    const recentAudit = settledRows(auditR, 'audit logs');

    const verifiedRevenueCents = allPayments
      .filter((p) => p.status === 'verified')
      .reduce((sum, p) => sum + p.amountCents, 0);

    const refundedCents = allPayments
      .filter((p) => p.status === 'refunded')
      .reduce((sum, p) => sum + p.amountCents, 0);

    const facilityPerformance = allLocations.map((loc) => {
      const locSlots = allSlots.filter((s) => s.locationId === loc.id);
      const locRev = allPayments
        .filter((p) => p.locationId === loc.id && p.status === 'verified')
        .reduce((sum, p) => sum + p.amountCents, 0);
      const locBookings = allBookings.filter((b) => b.locationId === loc.id).length;
      return {
        id: loc.id,
        code: loc.code,
        name: loc.name,
        status: loc.status,
        totalSlots: locSlots.length,
        availableSlots: locSlots.filter((s) => s.operationalStatus === 'available').length,
        occupiedSlots: locSlots.filter((s) => s.operationalStatus === 'occupied').length,
        bookingsCount: locBookings,
        revenueDollars: Number((locRev / 100).toFixed(2)),
      };
    });

    res.json({
      kpis: {
        totalUsers: allUsers.length,
        normalUsers: allUsers.filter((u) => u.role === 'normal_user').length,
        parkingManagers: allUsers.filter((u) => u.role === 'parking_manager').length,
        admins: allUsers.filter((u) => u.role === 'admin').length,
        totalLocations: allLocations.length,
        activeLocations: allLocations.filter((l) => l.status === 'active').length,
        totalZones: allZones.length,
        totalSlots: allSlots.length,
        availableSlots: allSlots.filter((s) => s.operationalStatus === 'available').length,
        activeSessions: allSessions.filter((s) => s.status === 'active').length,
        totalBookings: allBookings.length,
        verifiedRevenueCents,
        refundedCents,
        openSupportReports: allReports.filter((r) => r.status === 'open' || r.status === 'in_review').length,
        pendingCctvAlerts: pendingCctv.length,
        auditLogCount: recentAudit.length,
      },
      facilityPerformance,
      integrationHealth: (() => {
        const readiness = getSecretReadiness();
        return {
          databaseConnected: true,
          googleMapsConfigured: readiness.googleMapsConfigured,
          localAnprWorkerRunning: anprWorkerSupervisorStatus().running,

          paymentSigningConfigured: readiness.paymentWebhookSecretConfigured,
          qrSigningConfigured: readiness.qrSigningConfigured,
          qrRotationConfigured: readiness.qrRotationConfigured,
          razorpayConfigured: readiness.razorpayConfigured,
          razorpayMode: readiness.razorpayMode,
          razorpayWebhookConfigured: readiness.razorpayWebhookConfigured,
          missingRequiredForProduction: readiness.missingRequiredForProduction,
        };
      })(),
    });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to load admin dashboard.');
    const detail = error instanceof Error ? error.message : '';
    console.error('GET /api/admin/dashboard failed:', detail || mapped.pgCode || error);
    const message =
      mapped.status >= 500 && detail
        ? `${mapped.message} Details: ${detail.slice(0, 300)}`
        : mapped.message;
    res.status(mapped.status).json({ error: message });
  }
});

// 2. User Management
adminRouter.get('/users', async (_req, res) => {
  try {
    const rows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.role, 'normal_user'))
      .orderBy(desc(profiles.createdAt));
    res.json({ users: rows });
  } catch (error) {
    console.error('GET /api/admin/users failed:', error);
    res.status(500).json({ error: 'Unable to load users.' });
  }
});

adminRouter.patch('/users/:id', async (req: AuthRequest, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }

  const parsed = updateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid user update fields.' });
  }

  if (userId === req.profile!.id) {
    return res.status(400).json({ error: 'You cannot change the status of your own account.' });
  }

  try {
    const targetRows = await db
      .select({ id: profiles.id, role: profiles.role })
      .from(profiles)
      .where(eq(profiles.id, userId))
      .limit(1);
    if (targetRows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (targetRows[0].role !== 'normal_user') {
      return res.status(403).json({
        error: 'Staff accounts are managed by the manager invite flow, not User Management.',
      });
    }

    const updatedUser = await db.transaction(async (tx) => {
      const updateValues: Partial<typeof profiles.$inferInsert> = {
        status: parsed.data.status,
        updatedAt: new Date(),
      };

      const updated = await tx
        .update(profiles)
        .set(updateValues)
        .where(eq(profiles.id, userId))
        .returning();

      if (updated.length === 0) {
        return null;
      }

      return updated[0];
    });

    if (!updatedUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_user_updated',
      entityType: 'profile',
      entityId: userId,
      metadata: parsed.data,
    });

    res.json({ user: updatedUser });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to update user account.');
    console.error('PATCH /api/admin/users/:id failed:', mapped.pgCode || error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

interface AdminFacility {
  id: number;
  code: string;
  name: string;
}

/**
 * The facility a Parking Admin works in: their own active assignment, else the
 * first configured facility, so manager creation never needs a picker.
 */
async function resolveAdminFacility(adminProfileId: number): Promise<AdminFacility | null> {
  const assigned = await db
    .select({ id: parkingLocations.id, code: parkingLocations.code, name: parkingLocations.name })
    .from(managerLocationAssignments)
    .innerJoin(parkingLocations, eq(managerLocationAssignments.locationId, parkingLocations.id))
    .where(
      and(
        eq(managerLocationAssignments.managerProfileId, adminProfileId),
        eq(managerLocationAssignments.active, true)
      )
    )
    .orderBy(managerLocationAssignments.locationId)
    .limit(1);
  if (assigned.length > 0) return assigned[0];

  const fallback = await db
    .select({ id: parkingLocations.id, code: parkingLocations.code, name: parkingLocations.name })
    .from(parkingLocations)
    .orderBy(parkingLocations.id)
    .limit(1);
  return fallback[0] ?? null;
}

// 3. Parking Manager Management & Location Assignments
adminRouter.get('/managers', async (req: AuthRequest, res) => {
  try {
    const scoped = scopeIds(adminLocationIds(req));
    const scopedSet = new Set(adminLocationIds(req));
    const [allProfiles, allLocations, facility] = await Promise.all([
      db.select().from(profiles).orderBy(desc(profiles.createdAt)),
      db.select().from(parkingLocations).where(inArray(parkingLocations.id, scoped)),
      resolveAdminFacility(req.profile!.id),
    ]);

    const assignmentRows = await db
      .select({
        id: managerLocationAssignments.id,
        managerProfileId: managerLocationAssignments.managerProfileId,
        locationId: managerLocationAssignments.locationId,
        active: managerLocationAssignments.active,
        assignedAt: managerLocationAssignments.assignedAt,
        managerName: profiles.fullName,
        managerEmail: profiles.email,
        managerRole: profiles.role,
        locationName: parkingLocations.name,
        locationCode: parkingLocations.code,
      })
      .from(managerLocationAssignments)
      .innerJoin(profiles, eq(managerLocationAssignments.managerProfileId, profiles.id))
      .innerJoin(parkingLocations, eq(managerLocationAssignments.locationId, parkingLocations.id))
      .orderBy(desc(managerLocationAssignments.assignedAt));

    // The list is scoped to this admin's own assigned facilities only.
    const assignments = assignmentRows.filter((row) => scopedSet.has(row.locationId));

    res.json({
      candidates: allProfiles.filter((p) => p.role === 'parking_manager' || p.role === 'admin'),
      locations: allLocations,
      facility,
      assignments,
    });
  } catch (error) {
    console.error('GET /api/admin/managers failed:', error);
    res.status(500).json({ error: 'Unable to load parking manager assignments.' });
  }
});

// Creates a manager account with a password, without touching the admin session.
adminRouter.post('/managers', async (req: AuthRequest, res) => {
  const parsed = createManagerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Enter the manager name, a valid email and a password of at least 6 characters.',
    });
  }

  const email = parsed.data.email.toLowerCase();
  const username = email.split('@')[0] || '';

  try {
    await ensureLocalCredentialTable();

    const facility = await resolveAdminFacility(req.profile!.id);
    if (!facility) {
      return res.status(409).json({
        error: 'No parking facility is linked to this admin account yet.',
      });
    }

    const [existingProfile, existingCredential] = await Promise.all([
      db.select({ id: profiles.id }).from(profiles).where(eq(profiles.email, email)).limit(1),
      db
        .select({ id: localCredentials.id })
        .from(localCredentials)
        .where(eq(localCredentials.email, email))
        .limit(1),
    ]);
    if (existingProfile.length > 0 || existingCredential.length > 0) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await hashPassword(parsed.data.password);

    const createdRows = await db
      .insert(profiles)
      .values({
        uid: `local_${randomUUID()}`,
        email,
        fullName: parsed.data.fullName,
        phone: '',
        role: 'parking_manager',
        status: 'active',
      })
      .returning();
    const manager = createdRows[0];

    await db.insert(localCredentials).values({
      profileId: manager.id,
      email,
      username,
      passwordHash,
    });

    await db
      .insert(managerLocationAssignments)
      .values({ managerProfileId: manager.id, locationId: facility.id, active: true })
      .onConflictDoUpdate({
        target: [
          managerLocationAssignments.managerProfileId,
          managerLocationAssignments.locationId,
        ],
        set: { active: true },
      });

    // Keep an invite row as a creation record; the account already works without it.
    try {
      await db
        .insert(managerInvites)
        .values({
          invitedEmail: email,
          assignedLocationId: facility.id,
          role: 'manager',
          status: 'accepted',
          acceptedAt: new Date(),
          createdByProfileId: req.profile!.id,
        })
        .onConflictDoUpdate({
          target: managerInvites.invitedEmail,
          set: {
            assignedLocationId: facility.id,
            role: 'manager',
            status: 'accepted',
            acceptedAt: new Date(),
            createdByProfileId: req.profile!.id,
          },
        });
    } catch (inviteError) {
      console.warn('[Slotix Admin] Manager invite record skipped:', inviteError);
    }

    mirrorAccountInBackground({
      profileId: manager.id,
      email,
      username,
      fullName: manager.fullName,
      phone: manager.phone,
      role: 'parking_manager',
      status: 'active',
      passwordHash,
      createdAt: manager.createdAt,
    });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_manager_created',
      entityType: 'profile',
      entityId: manager.id,
      metadata: { email, locationId: facility.id },
    });

    res.status(201).json({
      manager: {
        id: manager.id,
        fullName: manager.fullName,
        email: manager.email,
        role: manager.role,
      },
      facility,
    });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to create the parking manager.');
    console.error('POST /api/admin/managers failed:', mapped.pgCode || error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

adminRouter.post('/managers/assignments', async (req: AuthRequest, res) => {
  const parsed = assignManagerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please select a valid manager and parking facility.' });
  }

  try {
    const [targetProfiles, targetLocations] = await Promise.all([
      parsed.data.managerEmail
        ? db
            .select({ id: profiles.id, role: profiles.role, status: profiles.status })
            .from(profiles)
            .where(eq(profiles.email, parsed.data.managerEmail.toLowerCase()))
            .limit(1)
        : db
            .select({ id: profiles.id, role: profiles.role, status: profiles.status })
            .from(profiles)
            .where(eq(profiles.id, parsed.data.managerProfileId!))
            .limit(1),
      db
        .select({ id: parkingLocations.id })
        .from(parkingLocations)
        .where(eq(parkingLocations.id, parsed.data.locationId))
        .limit(1),
    ]);

    if (targetProfiles.length === 0) {
      return res.status(404).json({
        error: parsed.data.managerEmail
          ? `No manager record found for ${parsed.data.managerEmail}.`
          : 'Target user profile not found.',
      });
    }
    if (
      targetProfiles[0].role !== 'parking_manager' &&
      targetProfiles[0].role !== 'admin'
    ) {
      return res.status(409).json({
        error: 'Only Parking Manager or Admin accounts can be assigned to manage a facility.',
      });
    }
    if (targetLocations.length === 0) {
      return res.status(404).json({ error: 'Parking facility not found.' });
    }
    if (!adminLocationIds(req).includes(parsed.data.locationId)) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const managerProfileId = targetProfiles[0].id;
    const inserted = await db
      .insert(managerLocationAssignments)
      .values({
        managerProfileId,
        locationId: parsed.data.locationId,
        active: true,
      })
      .onConflictDoUpdate({
        target: [
          managerLocationAssignments.managerProfileId,
          managerLocationAssignments.locationId,
        ],
        set: { active: true },
      })
      .returning();

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_manager_location_assigned',
      entityType: 'manager_location_assignment',
      entityId: inserted[0].id,
      metadata: { managerProfileId, locationId: parsed.data.locationId },
    });

    res.status(201).json({ assignment: inserted[0] });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to assign parking manager to facility.');
    console.error('POST /api/admin/managers/assignments failed:', mapped.pgCode || error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

adminRouter.delete('/managers/assignments/:id', async (req: AuthRequest, res) => {
  const assignmentId = Number(req.params.id);
  if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
    return res.status(400).json({ error: 'Invalid assignment ID.' });
  }

  try {
    const existing = await db
      .select({ locationId: managerLocationAssignments.locationId })
      .from(managerLocationAssignments)
      .where(eq(managerLocationAssignments.id, assignmentId))
      .limit(1);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Assignment not found.' });
    }
    if (!adminLocationIds(req).includes(existing[0].locationId)) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }
    const deleted = await db
      .delete(managerLocationAssignments)
      .where(eq(managerLocationAssignments.id, assignmentId))
      .returning();

    if (deleted.length === 0) {
      return res.status(404).json({ error: 'Assignment not found.' });
    }

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_manager_location_revoked',
      entityType: 'manager_location_assignment',
      entityId: assignmentId,
      metadata: {
        managerProfileId: deleted[0].managerProfileId,
        locationId: deleted[0].locationId,
      },
    });

    res.json({ deletedId: assignmentId });
  } catch (error) {
    console.error('DELETE /api/admin/managers/assignments/:id failed:', error);
    res.status(500).json({ error: 'Unable to revoke location assignment.' });
  }
});

// 4. Location Management (Explicitly excludes EV Charging Facilities management)
adminRouter.get('/locations', async (req: AuthRequest, res) => {
  try {
    const scoped = scopeIds(adminLocationIds(req));
    const [locs, slots, cams] = await Promise.all([
      db.select().from(parkingLocations).where(inArray(parkingLocations.id, scoped)).orderBy(parkingLocations.id),
      db.select().from(parkingSlots).where(inArray(parkingSlots.locationId, scoped)),
      db.select().from(cameras).where(inArray(cameras.locationId, scoped)),
    ]);

    res.json({
      locations: locs.map((l) => {
        const locSlots = slots.filter((s) => s.locationId === l.id);
        let parsedTypes: string[] = ['car'];
        try {
          parsedTypes = JSON.parse(l.supportedVehicleTypes);
        } catch {
          parsedTypes = ['car'];
        }
        return {
          ...l,
          supportedVehicleTypes: parsedTypes,
          totalSlots: locSlots.length,
          availableSlots: locSlots.filter((s) => s.operationalStatus === 'available').length,
          cameraCount: cams.filter((c) => c.locationId === l.id).length,
        };
      }),
    });
  } catch (error) {
    console.error('GET /api/admin/locations failed:', error);
    res.status(500).json({ error: 'Unable to load parking infrastructure.' });
  }
});

adminRouter.post('/locations', async (req: AuthRequest, res) => {
  const parsed = createLocationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid parking facility details.', details: parsed.error.flatten() });
  }

  const data = parsed.data;
  if (Math.abs(data.latitude) < 0.0001 && Math.abs(data.longitude) < 0.0001) {
    return res
      .status(400)
      .json({ error: 'Valid non-zero real-world latitude and longitude coordinates are required.' });
  }

  try {
    const created = await db.transaction(async (tx) => {
      const locRows = await tx
        .insert(parkingLocations)
        .values({
          code: data.code,
          name: data.name,
          address: data.address,
          city: data.city,
          latitude: data.latitude,
          longitude: data.longitude,
          hourlyRateCents: data.hourlyRateCents,
          openingHours: data.openingHours,
          isOpen247: data.isOpen247,
          status: data.status,
          supportedVehicleTypes: JSON.stringify(data.supportedVehicleTypes),
          description: data.description,
          isDemoData: data.isDemoData,
        })
        .returning();

      const loc = locRows[0];

      const zoneRows = await tx
        .insert(parkingZones)
        .values({
          locationId: loc.id,
          name: 'Level 1 Main Deck',
          floor: 'Level 1',
        })
        .returning();

      const zone = zoneRows[0];
      const slotValues = Array.from({ length: data.initialSlotCount }, (_, idx) => ({
        locationId: loc.id,
        zoneId: zone.id,
        slotCode: `A-${String(idx + 1).padStart(2, '0')}`,
        vehicleType: data.supportedVehicleTypes[idx % data.supportedVehicleTypes.length],
        operationalStatus: data.status === 'maintenance' ? 'maintenance' : 'available',
      }));

      await tx.insert(parkingSlots).values(slotValues);

      await tx.insert(cameras).values({
        sourceCameraId: `CAM-${loc.code}-ENTRY-01`,
        locationId: loc.id,
        zoneId: zone.id,
        name: `${loc.name} Entry Gate ANPR`,
        rtspUrl: '',
        protocol: 'RTSP',
        enabled: false,
        status: 'disabled',
      });

      return loc;
    });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_location_created',
      entityType: 'parking_location',
      entityId: created.id,
      metadata: { code: created.code, name: created.name, lat: created.latitude, lng: created.longitude },
    });

    res.status(201).json({ location: created });
  } catch (error: unknown) {
    const mapped = mapDatabaseError(error, 'Unable to create parking facility.', {
      uniqueConflictMessage: 'A parking facility with that unique code already exists.',
    });
    if (mapped.status !== 409) {
      console.error('POST /api/admin/locations failed:', mapped.pgCode || error);
    }
    res.status(mapped.status).json({ error: mapped.message });
  }
});

adminRouter.patch('/locations/:id', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }

  const parsed = updateLocationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid facility update fields.' });
  }

  try {
    const existingRows = await db
      .select()
      .from(parkingLocations)
      .where(eq(parkingLocations.id, locationId))
      .limit(1);

    if (existingRows.length === 0) {
      return res.status(404).json({ error: 'Parking facility not found.' });
    }

    const existing = existingRows[0];

    // Prevent converting seeded demo facilities into operational records merely by flipping the flag
    if (existing.isDemoData && parsed.data.isDemoData === false) {
      return res.status(400).json({
        error:
          'Seeded demo facilities cannot be converted into operational facilities by changing their label. Create a new operational facility using verified real-world details.',
      });
    }

    const nextLat = parsed.data.latitude ?? existing.latitude;
    const nextLng = parsed.data.longitude ?? existing.longitude;
    if (Math.abs(nextLat) < 0.0001 && Math.abs(nextLng) < 0.0001) {
      return res
        .status(400)
        .json({ error: 'Valid non-zero latitude and longitude coordinates are required.' });
    }

    const updated = await db
      .update(parkingLocations)
      .set({
        ...parsed.data,
        updatedAt: new Date(),
      })
      .where(eq(parkingLocations.id, locationId))
      .returning();

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_location_updated',
      entityType: 'parking_location',
      entityId: locationId,
      metadata: parsed.data,
    });

    res.json({ location: updated[0] });
  } catch (error) {
    console.error('PATCH /api/admin/locations/:id failed:', error);
    res.status(500).json({ error: 'Unable to update parking facility.' });
  }
});

// 4b. Facility Onboarding Detail Configuration (Zones, Slots, Cameras, Manager Assignments)
adminRouter.get('/locations/:id/config', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }

  try {
    const locRows = await db
      .select()
      .from(parkingLocations)
      .where(eq(parkingLocations.id, locationId))
      .limit(1);

    if (locRows.length === 0) {
      return res.status(404).json({ error: 'Parking facility not found.' });
    }

    const [zones, slots, cams, managers] = await Promise.all([
      db.select().from(parkingZones).where(eq(parkingZones.locationId, locationId)).orderBy(parkingZones.id),
      db.select().from(parkingSlots).where(eq(parkingSlots.locationId, locationId)).orderBy(parkingSlots.slotCode),
      db.select().from(cameras).where(eq(cameras.locationId, locationId)).orderBy(cameras.id),
      db
        .select({
          id: managerLocationAssignments.id,
          managerProfileId: managerLocationAssignments.managerProfileId,
          managerName: profiles.fullName,
          managerEmail: profiles.email,
          active: managerLocationAssignments.active,
        })
        .from(managerLocationAssignments)
        .innerJoin(profiles, eq(managerLocationAssignments.managerProfileId, profiles.id))
        .where(eq(managerLocationAssignments.locationId, locationId)),
    ]);

    res.json({
      location: locRows[0],
      zones,
      slots,
      cameras: cams,
      managers,
    });
  } catch (error) {
    console.error('GET /api/admin/locations/:id/config failed:', error);
    res.status(500).json({ error: 'Unable to load facility configuration.' });
  }
});

adminRouter.post('/locations/:id/zones', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }

  const parsed = createZoneSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid zone details.' });
  }

  try {
    const locRows = await db
      .select({ id: parkingLocations.id })
      .from(parkingLocations)
      .where(eq(parkingLocations.id, locationId))
      .limit(1);
    if (locRows.length === 0) {
      return res.status(404).json({ error: 'Parking facility not found.' });
    }

    const inserted = await db
      .insert(parkingZones)
      .values({
        locationId,
        name: parsed.data.name,
        floor: parsed.data.floor,
      })
      .returning();

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_zone_created',
      entityType: 'parking_zone',
      entityId: inserted[0].id,
      metadata: { locationId, name: parsed.data.name, floor: parsed.data.floor },
    });

    res.status(201).json({ zone: inserted[0] });
  } catch (error) {
    console.error('POST /api/admin/locations/:id/zones failed:', error);
    res.status(500).json({ error: 'Unable to create parking zone.' });
  }
});

adminRouter.post('/locations/:id/slots', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }

  const parsed = createSlotSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid slot details.' });
  }

  try {
    const zoneRows = await db
      .select()
      .from(parkingZones)
      .where(and(eq(parkingZones.id, parsed.data.zoneId), eq(parkingZones.locationId, locationId)))
      .limit(1);

    if (zoneRows.length === 0) {
      return res.status(404).json({ error: 'Selected parking zone does not belong to this facility.' });
    }

    const inserted = await db
      .insert(parkingSlots)
      .values({
        locationId,
        zoneId: parsed.data.zoneId,
        slotCode: parsed.data.slotCode,
        vehicleType: parsed.data.vehicleType,
        operationalStatus: parsed.data.operationalStatus,
      })
      .returning();

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_slot_created',
      entityType: 'parking_slot',
      entityId: inserted[0].id,
      metadata: { locationId, zoneId: parsed.data.zoneId, slotCode: parsed.data.slotCode },
    });

    res.status(201).json({ slot: inserted[0] });
  } catch (error: unknown) {
    const pgCode =
      (error as { code?: string; cause?: { code?: string } })?.code ||
      (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      return res
        .status(409)
        .json({ error: `Slot code '${parsed.data.slotCode}' already exists in this facility.` });
    }
    console.error('POST /api/admin/locations/:id/slots failed:', error);
    res.status(500).json({ error: 'Unable to create parking slot.' });
  }
});

adminRouter.post('/locations/:id/cameras', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }

  const parsed = createCameraSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid camera details.' });
  }

  try {
    const locRows = await db
      .select({ id: parkingLocations.id })
      .from(parkingLocations)
      .where(eq(parkingLocations.id, locationId))
      .limit(1);
    if (locRows.length === 0) {
      return res.status(404).json({ error: 'Parking facility not found.' });
    }

    if (parsed.data.zoneId) {
      const zRows = await db
        .select({ id: parkingZones.id })
        .from(parkingZones)
        .where(and(eq(parkingZones.id, parsed.data.zoneId), eq(parkingZones.locationId, locationId)))
        .limit(1);
      if (zRows.length === 0) {
        return res.status(400).json({ error: 'Camera zone must belong to this facility.' });
      }
    }

    const inserted = await db
      .insert(cameras)
      .values({
        sourceCameraId: parsed.data.sourceCameraId,
        locationId,
        zoneId: parsed.data.zoneId ?? null,
        name: parsed.data.name,
        rtspUrl: parsed.data.rtspUrl || '',
        protocol: parsed.data.protocol,
        enabled: parsed.data.enabled,
        status: parsed.data.status,
      })
      .returning();

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_camera_created',
      entityType: 'camera',
      entityId: inserted[0].id,
      metadata: { locationId, sourceCameraId: parsed.data.sourceCameraId },
    });

    res.status(201).json({ camera: inserted[0] });
  } catch (error: unknown) {
    const pgCode =
      (error as { code?: string; cause?: { code?: string } })?.code ||
      (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      return res
        .status(409)
        .json({
          error: `Camera identifier '${parsed.data.sourceCameraId}' is already registered.`,
        });
    }
    console.error('POST /api/admin/locations/:id/cameras failed:', error);
    res.status(500).json({ error: 'Unable to configure facility camera.' });
  }
});

adminRouter.patch('/cameras/:cameraId', async (req: AuthRequest, res) => {
  const cameraId = Number(req.params.cameraId);
  if (!Number.isInteger(cameraId) || cameraId <= 0) {
    return res.status(400).json({ error: 'Invalid camera ID.' });
  }

  const parsed = updateCameraSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid camera update details.' });
  }

  try {
    const existing = await db
      .select()
      .from(cameras)
      .where(eq(cameras.id, cameraId))
      .limit(1);

    if (existing.length === 0) {
      return res.status(404).json({ error: 'Camera not found.' });
    }

    if (parsed.data.zoneId) {
      const zRows = await db
        .select({ id: parkingZones.id })
        .from(parkingZones)
        .where(
          and(
            eq(parkingZones.id, parsed.data.zoneId),
            eq(parkingZones.locationId, existing[0].locationId)
          )
        )
        .limit(1);
      if (zRows.length === 0) {
        return res.status(400).json({ error: 'Target zone does not belong to this camera facility.' });
      }
    }

    const updated = await db
      .update(cameras)
      .set(parsed.data)
      .where(eq(cameras.id, cameraId))
      .returning();

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_camera_updated',
      entityType: 'camera',
      entityId: cameraId,
      metadata: parsed.data,
    });

    res.json({ camera: updated[0] });
  } catch (error) {
    const pgCode = mapDatabaseError(error, 'Unable to update camera configuration.').pgCode;
    if (pgCode === '23505') {
      return res.status(409).json({
        error: 'That camera id is already mapped to another camera.',
      });
    }
    console.error('PATCH /api/admin/cameras/:cameraId failed:', error);
    res.status(500).json({ error: 'Unable to update camera configuration.' });
  }
});

// 5. Financial Management (Explicitly excludes Platform Commission Management)
adminRouter.get('/finance', async (req: AuthRequest, res) => {
  try {
    const scoped = scopeIds(adminLocationIds(req));
    const [allStatusAmounts, rows] = await Promise.all([
      db
        .select({ status: payments.status, amountCents: payments.amountCents })
        .from(payments)
        .where(inArray(payments.locationId, scoped)),
      db
        .select({
          payment: payments,
          bookingRef: bookings.bookingRef,
          locationName: parkingLocations.name,
          customerEmail: profiles.email,
        })
        .from(payments)
        .innerJoin(bookings, eq(payments.bookingId, bookings.id))
        .innerJoin(parkingLocations, eq(payments.locationId, parkingLocations.id))
        .innerJoin(profiles, eq(payments.userProfileId, profiles.id))
        .where(inArray(payments.locationId, scoped))
        .orderBy(desc(payments.createdAt))
        .limit(150),
    ]);

    let verifiedGrossCents = 0;
    let refundedCents = 0;
    let pendingCents = 0;
    let cashCents = 0;
    let onlineCents = 0;

    for (const r of allStatusAmounts) {
      if (r.status === 'verified') verifiedGrossCents += r.amountCents;
      else if (r.status === 'refunded') refundedCents += r.amountCents;

      const mode = resolvePaymentMode(r);
      if (mode === 'pending') pendingCents += r.amountCents;
      else if (mode === 'cash') cashCents += r.amountCents;
      else onlineCents += r.amountCents;
    }

    res.json({
      summary: {
        verifiedGrossCents,
        refundedCents,
        pendingCents,
        cashCents,
        onlineCents,
        totalTransactions: allStatusAmounts.length,
      },
      transactions: rows.map((r) => ({
        ...r.payment,
        bookingRef: r.bookingRef,
        locationName: r.locationName,
        customerEmail: r.customerEmail,
        paymentMode: resolvePaymentMode(r.payment),
        // Cash vs Online once settled; null while the money is still pending.
        paymentMethod:
          r.payment.status === 'verified'
            ? resolvePaymentMode(r.payment) === 'cash'
              ? 'cash'
              : 'online'
            : null,
        paymentStatusLabel:
          r.payment.status === 'verified'
            ? 'paid'
            : r.payment.status === 'pending' || r.payment.status === 'refund_pending'
              ? 'pending'
              : r.payment.status === 'failed'
                ? 'failed'
                : 'refunded',
        paidAt: r.payment.verifiedAt,
      })),
    });
  } catch (error) {
    console.error('GET /api/admin/finance failed:', error);
    res.status(500).json({ error: 'Unable to load platform financial records.' });
  }
});

// 6. System Policies (Admin Settings & Profile)
adminRouter.get('/settings', async (_req, res) => {
  try {
    const settings = await db
      .select()
      .from(systemSettings)
      .orderBy(systemSettings.category, systemSettings.key);

    res.json({ settings });
  } catch (error) {
    console.error('GET /api/admin/settings failed:', error);
    res.status(500).json({ error: 'Unable to load system settings.' });
  }
});

adminRouter.patch('/settings/:key', async (req: AuthRequest, res) => {
  const settingKey = String(req.params.key || '').trim();
  const parsed = updateSettingSchema.safeParse(req.body);
  if (!settingKey || !parsed.success) {
    return res.status(400).json({ error: 'Invalid system setting update.' });
  }

  try {
    const updated = await db
      .update(systemSettings)
      .set({
        value: parsed.data.value,
        updatedByProfileId: req.profile!.id,
        updatedAt: new Date(),
      })
      .where(eq(systemSettings.key, settingKey))
      .returning();

    if (updated.length === 0) {
      return res.status(404).json({ error: 'System setting not found.' });
    }

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_system_setting_updated',
      entityType: 'system_setting',
      entityId: settingKey,
      metadata: { value: parsed.data.value },
    });

    res.json({ setting: updated[0] });
  } catch (error) {
    console.error('PATCH /api/admin/settings/:key failed:', error);
    res.status(500).json({ error: 'Unable to update system setting.' });
  }
});

// 7. Customer Reports, Problems & Help Reports
adminRouter.get('/support-reports', async (req: AuthRequest, res) => {
  try {
    const scoped = scopeIds(adminLocationIds(req));
    const rows = await db
      .select({
        report: supportReports,
        customerName: profiles.fullName,
        customerEmail: profiles.email,
      })
      .from(supportReports)
      .innerJoin(profiles, eq(supportReports.userProfileId, profiles.id))
      .where(inArray(supportReports.locationId, scoped))
      .orderBy(desc(supportReports.createdAt))
      .limit(100);

    res.json({
      reports: rows.map((r) => ({
        ...r.report,
        customerName: r.customerName,
        customerEmail: r.customerEmail,
      })),
    });
  } catch (error) {
    console.error('GET /api/admin/support-reports failed:', error);
    res.status(500).json({ error: 'Unable to load customer support reports.' });
  }
});

adminRouter.get('/feedback', async (req: AuthRequest, res) => {
  try {
    const scoped = scopeIds(adminLocationIds(req));
    const rows = await db
      .select({
        feedback: feedback,
        bookingRef: bookings.bookingRef,
        customerName: profiles.fullName,
        customerEmail: profiles.email,
        locationName: parkingLocations.name,
      })
      .from(feedback)
      .leftJoin(profiles, eq(feedback.userProfileId, profiles.id))
      .leftJoin(bookings, eq(feedback.bookingId, bookings.id))
      .innerJoin(parkingLocations, eq(feedback.locationId, parkingLocations.id))
      .where(inArray(feedback.locationId, scoped))
      .orderBy(desc(feedback.createdAt))
      .limit(200);

    res.json({
      feedback: rows.map((r) => ({
        ...r.feedback,
        bookingRef: r.bookingRef,
        customerName: r.customerName ?? 'Customer',
        customerEmail: r.customerEmail,
        locationName: r.locationName,
      })),
    });
  } catch (error) {
    console.error('GET /api/admin/feedback failed:', error);
    res.status(500).json({ error: 'Unable to load feedback.' });
  }
});

adminRouter.patch('/support-reports/:id', async (req: AuthRequest, res) => {
  const reportId = Number(req.params.id);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    return res.status(400).json({ error: 'Invalid report ID.' });
  }

  const parsed = updateSupportReportSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid support report update.' });
  }

  try {
    const updated = await db
      .update(supportReports)
      .set({
        status: parsed.data.status,
        resolutionNotes: parsed.data.resolutionNotes,
        updatedAt: new Date(),
      })
      .where(and(eq(supportReports.id, reportId)))
      .returning();

    if (updated.length === 0) {
      return res.status(404).json({ error: 'Support report not found.' });
    }

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_support_report_updated',
      entityType: 'support_report',
      entityId: reportId,
      metadata: { status: parsed.data.status },
    });

    res.json({ report: updated[0] });
  } catch (error) {
    console.error('PATCH /api/admin/support-reports/:id failed:', error);
    res.status(500).json({ error: 'Unable to update support report.' });
  }
});

// 8. The signed-in admin's own profile and password.
adminRouter.patch('/profile', async (req: AuthRequest, res) => {
  const parsed = updateOwnProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid profile details.' });
  }

  try {
    const updated = await db
      .update(profiles)
      .set({
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, req.profile!.id))
      .returning();
    if (updated.length === 0) return res.status(404).json({ error: 'Profile not found.' });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_profile_updated',
      entityType: 'profile',
      entityId: req.profile!.id,
      metadata: { fullName: parsed.data.fullName },
    });

    res.json({ profile: updated[0] });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to update your profile.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

adminRouter.patch('/profile/password', async (req: AuthRequest, res) => {
  const parsed = passwordChangeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'The new password must be at least 8 characters.' });
  }

  try {
    await ensureLocalCredentialTable();
    const rows = await db
      .select()
      .from(localCredentials)
      .where(eq(localCredentials.profileId, req.profile!.id))
      .limit(1);

    if (rows.length > 0) {
      if (!parsed.data.currentPassword) {
        return res.status(400).json({ error: 'Enter your current password to change it.' });
      }
      const matches = await verifyPassword(parsed.data.currentPassword, rows[0].passwordHash);
      if (!matches) {
        return res.status(401).json({ error: 'The current password is not correct.' });
      }
      await db
        .update(localCredentials)
        .set({ passwordHash: await hashPassword(parsed.data.newPassword), updatedAt: new Date() })
        .where(eq(localCredentials.profileId, req.profile!.id));
    } else {
      await db.insert(localCredentials).values({
        profileId: req.profile!.id,
        email: req.profile!.email,
        username: '',
        passwordHash: await hashPassword(parsed.data.newPassword),
      });
    }

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_password_changed',
      entityType: 'profile',
      entityId: req.profile!.id,
      metadata: {},
    });

    res.json({ ok: true });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to update the password.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// 9. Feedback & Report to Super Admin
// Stored as a support report so the owner console inbox (/api/super-admin/reports)
// receives it with no extra table.
adminRouter.post('/superadmin-feedback', async (req: AuthRequest, res) => {
  const parsed = superAdminFeedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please provide a valid subject, type and description.' });
  }

  try {
    const inserted = await db
      .insert(supportReports)
      .values({
        reportRef: generateReportRef(),
        userProfileId: req.profile!.id,
        locationId: null,
        bookingId: null,
        category: parsed.data.category,
        priority: parsed.data.priority,
        subject: parsed.data.subject,
        description: parsed.data.description,
        status: 'open',
      })
      .returning();

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_superadmin_feedback_submitted',
      entityType: 'support_report',
      entityId: String(inserted[0].id),
      metadata: { category: parsed.data.category, priority: parsed.data.priority },
    });

    res.status(201).json({ report: inserted[0] });
  } catch (error) {
    console.error('POST /api/admin/superadmin-feedback failed:', error);
    res.status(500).json({ error: 'Unable to send feedback to the Super Admin.' });
  }
});
