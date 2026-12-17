import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  bookings,
  cameras,
  localCredentials,
  managerLocationAssignments,
  operatingHours,
  parkingLocations,
  parkingSessions,
  parkingSettings,
  parkingSlots,
  parkingZones,
  payments,
  profiles,
  supportReports,
} from '../../db/schema.ts';
import { bookingDisputes } from '../../db/opsSchema.ts';
import { type AuthRequest, requireAuth, requireRole } from '../../middleware/auth.ts';
import { writeAuditLog } from '../audit.ts';
import { mapDatabaseError } from '../dbErrors.ts';
import { getOwnerAdminEmails } from '../ownerAdmins.ts';
import {
  ensureLocalCredentialTable,
  hashPassword,
  verifyPassword,
} from '../localAuth.ts';
import { mirrorAccountInBackground, type MirrorAccountRole } from '../supabaseAccounts.ts';

/**
 * Platform owner (Super Admin) console API.
 *
 * Every route requires the effective super_admin role. An admin account may
 * preview that role through the existing workspace switch header, so the owner
 * console is reachable without a second sign-in when the owner is also an admin.
 */
export const superAdminRouter = Router();
superAdminRouter.use(requireAuth, requireRole('super_admin'));

const createLocationSchema = z.object({
  name: z.string().trim().min(3).max(120),
  code: z.string().trim().min(3).max(24).optional(),
  address: z.string().trim().min(5).max(200),
  city: z.string().trim().min(2).max(80).default('Mumbai'),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  totalSlots: z.number().int().min(2).max(400).default(20),
  hourlyRateCents: z.number().int().min(100).max(100000),
});

const updateLocationSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  address: z.string().trim().min(5).max(200).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  hourlyRateCents: z.number().int().min(100).max(100000).optional(),
  totalSlots: z.number().int().min(2).max(400).optional(),
  status: z.enum(['active', 'maintenance', 'inactive', 'suspended']).optional(),
});

const locationStatusSchema = z.object({
  status: z.enum(['active', 'suspended']),
});

const updateUserSchema = z.object({
  role: z.enum(['normal_user', 'parking_manager', 'admin']).optional(),
  status: z.enum(['active', 'suspended']).optional(),
  locationId: z.number().int().positive().nullable().optional(),
});

const createUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  phone: z.string().trim().max(30).optional().default(''),
  role: z.enum(['normal_user', 'parking_manager', 'admin']),
  locationId: z.number().int().positive().nullable().optional(),
});

const updateOwnProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(30).optional().default(''),
});

const passwordChangeSchema = z.object({
  currentPassword: z.string().max(128).optional().default(''),
  newPassword: z.string().min(8).max(128),
});

const caseUpdateSchema = z.object({
  status: z.enum(['open', 'in_review', 'resolved']),
  resolutionNotes: z.string().trim().max(1500).default(''),
});

// Customer tickets and booking disputes use different status words. The owner
// console shows one shared set: open, in_review, resolved.
type CaseStatus = 'open' | 'in_review' | 'resolved';

const DISPUTE_STATUS_TO_CASE: Record<string, CaseStatus> = {
  open: 'open',
  investigating: 'in_review',
  resolved: 'resolved',
  rejected: 'resolved',
};

const SUPPORT_STATUS_TO_CASE: Record<string, CaseStatus> = {
  open: 'open',
  in_review: 'in_review',
  resolved: 'resolved',
  closed: 'resolved',
};

const CASE_TO_DISPUTE_STATUS: Record<CaseStatus, string> = {
  open: 'open',
  in_review: 'investigating',
  resolved: 'resolved',
};

interface PlatformCase {
  id: number;
  reference_code: string;
  type: 'DISPUTE' | 'SUPPORT';
  location_id: number | null;
  location_name: string;
  booking_id: number | null;
  booking_code: string;
  user_name: string;
  user_email: string;
  subject: string;
  description: string;
  category: string;
  priority: string | null;
  status: CaseStatus;
  resolution_notes: string;
  created_at: string;
}

function categoryLabel(category: string): string {
  const words = category.replace(/_/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Booking dispute';
}

function rupeeRate(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

async function activeAssignmentMap() {
  const rows = await db
    .select({
      profileId: managerLocationAssignments.managerProfileId,
      locationId: managerLocationAssignments.locationId,
    })
    .from(managerLocationAssignments)
    .where(eq(managerLocationAssignments.active, true));
  const map = new Map<number, number>();
  for (const row of rows) {
    if (!map.has(row.profileId)) map.set(row.profileId, row.locationId);
  }
  return map;
}

// 1. Platform overview: KPIs, platform totals and abnormal activity feed.
superAdminRouter.get('/overview', async (_req, res) => {
  try {
    const [allProfiles, allLocations, allSlots, allCameras, allPayments, allReports, activeSessions] =
      await Promise.all([
        db.select().from(profiles),
        db.select().from(parkingLocations),
        db.select().from(parkingSlots),
        db.select().from(cameras),
        db.select({ status: payments.status, amountCents: payments.amountCents }).from(payments),
        db.select().from(supportReports),
        db.select({ id: parkingSessions.id }).from(parkingSessions).where(eq(parkingSessions.status, 'active')),
      ]);

    const verifiedRevenueCents = allPayments
      .filter((p) => p.status === 'verified')
      .reduce((sum, p) => sum + p.amountCents, 0);

    const activeLocations = allLocations.filter((l) => l.status === 'active');
    const onlineCameras = allCameras.filter((c) => c.enabled && c.status === 'online');
    const offlineCameras = allCameras.filter(
      (c) => c.enabled && c.status !== 'online'
    );
    const openReports = allReports.filter((r) => r.status === 'open' || r.status === 'in_review');

    const alerts: Array<{
      id: string;
      tone: 'critical' | 'warn' | 'info';
      title: string;
      detail: string;
    }> = [];

    for (const cam of offlineCameras.slice(0, 8)) {
      const loc = allLocations.find((l) => l.id === cam.locationId);
      alerts.push({
        id: `cam-${cam.id}`,
        tone: 'critical',
        title: `${cam.name} is offline`,
        detail: `${loc?.name ?? 'Unknown location'} · camera health check failed`,
      });
    }
    for (const report of openReports.slice(0, 8)) {
      alerts.push({
        id: `report-${report.id}`,
        tone: report.priority === 'high' ? 'critical' : 'warn',
        title: `Open ${report.category.replace(/_/g, ' ')} report`,
        detail: `${report.reportRef} · ${report.subject}`,
      });
    }
    for (const loc of allLocations.filter((l) => l.status === 'maintenance').slice(0, 5)) {
      alerts.push({
        id: `loc-${loc.id}`,
        tone: 'warn',
        title: `${loc.name} is under maintenance`,
        detail: `${loc.city} · new bookings blocked`,
      });
    }

    res.json({
      summary: {
        totalLocations: allLocations.length,
        activeLocations: activeLocations.length,
        inactiveLocations: allLocations.length - activeLocations.length,
        totalSlots: allSlots.length,
        occupiedSlots: allSlots.filter((s) => s.operationalStatus === 'occupied').length,
        availableSlots: allSlots.filter((s) => s.operationalStatus === 'available').length,
        reservedSlots: allSlots.filter((s) => s.operationalStatus === 'reserved').length,
        activeSessions: activeSessions.length,
        activeOwners: allProfiles.filter((p) => p.role === 'admin').length,
        managers: allProfiles.filter((p) => p.role === 'parking_manager').length,
        totalUsers: allProfiles.length,
        verifiedRevenueCents,
        openReports: openReports.length,
      },
      cameras: {
        total: allCameras.length,
        online: onlineCameras.length,
        offline: offlineCameras.length,
        scanning: allCameras.filter((c) => c.enabled).length,
      },
      alerts,
    });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to load the platform overview.');
    console.error('GET /api/super-admin/overview failed:', mapped.pgCode || error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// 2. Infrastructure: every managed location with slot and owner context.
superAdminRouter.get('/locations', async (_req, res) => {
  try {
    const [locs, slots, cams, assignments, owners] = await Promise.all([
      db.select().from(parkingLocations).orderBy(parkingLocations.id),
      db.select().from(parkingSlots),
      db.select({ id: cameras.id, locationId: cameras.locationId, enabled: cameras.enabled, status: cameras.status }).from(cameras),
      db
        .select({
          locationId: managerLocationAssignments.locationId,
          managerProfileId: managerLocationAssignments.managerProfileId,
        })
        .from(managerLocationAssignments)
        .where(eq(managerLocationAssignments.active, true)),
      db
        .select({
          id: profiles.id,
          fullName: profiles.fullName,
          email: profiles.email,
          role: profiles.role,
          status: profiles.status,
        })
        .from(profiles),
    ]);

    const ownerName = new Map(owners.map((o) => [o.id, o.fullName]));
    const ownerEmail = new Map(owners.map((o) => [o.id, o.email]));
    const ownerRole = new Map(owners.map((o) => [o.id, o.role]));
    const ownerStatus = new Map(owners.map((o) => [o.id, o.status]));

    res.json({
      locations: locs.map((loc) => {
        const locSlots = slots.filter((s) => s.locationId === loc.id);
        const locCams = cams.filter((c) => c.locationId === loc.id);
        const locAdminIds = assignments
          .filter((a) => a.locationId === loc.id)
          .map((a) => a.managerProfileId);
        const locOwners = locAdminIds.map((id) => ownerName.get(id) || 'Unassigned');
        const locAdmins = locAdminIds.map((id) => ({
          id,
          fullName: ownerName.get(id) || 'Unassigned',
          email: ownerEmail.get(id) ?? '',
          role: ownerRole.get(id) ?? 'admin',
          status: ownerStatus.get(id) ?? 'active',
        }));
        const managerCount = locAdminIds.filter(
          (id) => ownerRole.get(id) === 'parking_manager'
        ).length;
        return {
          id: loc.id,
          code: loc.code,
          name: loc.name,
          address: loc.address,
          city: loc.city,
          latitude: loc.latitude,
          longitude: loc.longitude,
          hourlyRateCents: loc.hourlyRateCents,
          status: loc.status,
          totalSlots: locSlots.length,
          occupiedSlots: locSlots.filter((s) => s.operationalStatus === 'occupied').length,
          availableSlots: locSlots.filter((s) => s.operationalStatus === 'available').length,
          ownerNames: locOwners,
          ownerAdmins: locAdmins,
          managerCount,
          cameraCount: locCams.length,
          camerasOnline: locCams.filter((c) => c.enabled && c.status === 'online').length,
        };
      }),
    });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to load platform infrastructure.');
    console.error('GET /api/super-admin/locations failed:', mapped.pgCode || error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

superAdminRouter.post('/locations', async (req: AuthRequest, res) => {
  const parsed = createLocationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid location details.', details: parsed.error.flatten() });
  }
  const data = parsed.data;
  if (Math.abs(data.latitude) < 0.0001 && Math.abs(data.longitude) < 0.0001) {
    return res.status(400).json({ error: 'Valid latitude and longitude are required.' });
  }

  const baseCode =
    data.code ||
    data.name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 16);
  const code = baseCode.length >= 3 ? baseCode : `LOC-${Date.now().toString().slice(-6)}`;

  try {
    const created = await db.transaction(async (tx) => {
      const locRows = await tx
        .insert(parkingLocations)
        .values({
          code,
          name: data.name,
          address: data.address,
          city: data.city,
          latitude: data.latitude,
          longitude: data.longitude,
          hourlyRateCents: data.hourlyRateCents,
          status: 'active',
          supportedVehicleTypes: JSON.stringify(['car', 'suv', 'motorcycle']),
          description: '',
          isDemoData: false,
        })
        .returning();
      const loc = locRows[0];

      const zoneRows = await tx
        .insert(parkingZones)
        .values({ locationId: loc.id, name: 'Level 1 Main Deck', floor: 'Level 1' })
        .returning();
      const zone = zoneRows[0];

      await tx.insert(parkingSlots).values(
        Array.from({ length: data.totalSlots }, (_, idx) => ({
          locationId: loc.id,
          zoneId: zone.id,
          slotCode: `A-${String(idx + 1).padStart(2, '0')}`,
          vehicleType: ['car', 'suv', 'motorcycle'][idx % 3],
          operationalStatus: 'available',
        }))
      );

      // Default facility policy rows created with every new location.
      await tx.insert(operatingHours).values(
        Array.from({ length: 7 }, (_, day) => ({
          locationId: loc.id,
          dayOfWeek: day,
          openTime: '00:00',
          closeTime: '23:59',
          isClosed: false,
        }))
      );

      return loc;
    });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'super_admin',
      action: 'platform_location_onboarded',
      entityType: 'parking_location',
      entityId: created.id,
      metadata: { code: created.code, name: created.name },
    });

    res.status(201).json({ location: created });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to onboard the location.', {
      uniqueConflictMessage: 'A location with that code already exists.',
    });
    if (mapped.status !== 409) {
      console.error('POST /api/super-admin/locations failed:', mapped.pgCode || error);
    }
    res.status(mapped.status).json({ error: mapped.message });
  }
});

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Applies a suspend/activate state to a location and its assigned admins. */
async function setLocationAndAdminStatus(
  tx: DbTransaction,
  locationId: number,
  status: 'active' | 'suspended'
) {
  await tx
    .update(parkingLocations)
    .set({ status, updatedAt: new Date() })
    .where(eq(parkingLocations.id, locationId));

  const assigned = await tx
    .select({ managerProfileId: managerLocationAssignments.managerProfileId })
    .from(managerLocationAssignments)
    .where(eq(managerLocationAssignments.locationId, locationId));
  const profileIds = assigned.map((row) => row.managerProfileId);
  if (profileIds.length > 0) {
    await tx
      .update(profiles)
      .set({ status, updatedAt: new Date() })
      .where(inArray(profiles.id, profileIds));
  }
  return profileIds.length;
}

superAdminRouter.patch('/locations/:id', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }
  const parsed = updateLocationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid location update.' });
  }
  const { totalSlots, ...locationPatch } = parsed.data;
  try {
    const result = await db.transaction(async (tx) => {
      const updated = await tx
        .update(parkingLocations)
        .set({ ...locationPatch, updatedAt: new Date() })
        .where(eq(parkingLocations.id, locationId))
        .returning();
      if (updated.length === 0) return null;

      // Suspending from the edit form also suspends the assigned staff.
      if (locationPatch.status === 'suspended' || locationPatch.status === 'active') {
        await setLocationAndAdminStatus(tx, locationId, locationPatch.status);
      }

      // Resize the physical slot rows to match the new capacity.
      if (totalSlots !== undefined) {
        const current = await tx
          .select({ id: parkingSlots.id })
          .from(parkingSlots)
          .where(eq(parkingSlots.locationId, locationId));
        if (totalSlots > current.length) {
          let zone = (
            await tx
              .select({ id: parkingZones.id })
              .from(parkingZones)
              .where(eq(parkingZones.locationId, locationId))
              .limit(1)
          )[0];
          if (!zone) {
            zone = (
              await tx
                .insert(parkingZones)
                .values({ locationId, name: 'Level 1 Main Deck', floor: 'Level 1' })
                .returning()
            )[0];
          }
          const addCount = totalSlots - current.length;
          await tx.insert(parkingSlots).values(
            Array.from({ length: addCount }, (_, idx) => ({
              locationId,
              zoneId: zone.id,
              slotCode: `A-${String(current.length + idx + 1).padStart(2, '0')}`,
              vehicleType: ['car', 'suv', 'motorcycle'][(current.length + idx) % 3],
              operationalStatus: 'available',
            }))
          );
        } else if (totalSlots < current.length) {
          const slotIds = current.map((slot) => slot.id);
          const booked = await tx
            .select({ slotId: bookings.slotId })
            .from(bookings)
            .where(and(eq(bookings.locationId, locationId), inArray(bookings.slotId, slotIds)));
          const bookedIds = new Set(booked.map((row) => row.slotId));
          const removable = current.filter((slot) => !bookedIds.has(slot.id)).map((slot) => slot.id);
          const need = current.length - totalSlots;
          if (removable.length < need) {
            throw new Error('SLOT_REDUCTION_BLOCKED');
          }
          await tx
            .delete(parkingSlots)
            .where(inArray(parkingSlots.id, removable.slice(removable.length - need)));
        }
      }

      // Keep the manual facility settings row aligned with the live values.
      if (totalSlots !== undefined || locationPatch.hourlyRateCents !== undefined) {
        await tx
          .insert(parkingSettings)
          .values({
            locationId,
            totalCapacity: totalSlots ?? 0,
            baseHourlyRateCents: locationPatch.hourlyRateCents ?? 0,
          })
          .onConflictDoUpdate({
            target: parkingSettings.locationId,
            set: {
              ...(totalSlots !== undefined ? { totalCapacity: totalSlots } : {}),
              ...(locationPatch.hourlyRateCents !== undefined
                ? { baseHourlyRateCents: locationPatch.hourlyRateCents }
                : {}),
              updatedAt: new Date(),
            },
          });
      }

      return updated[0];
    });
    if (!result) return res.status(404).json({ error: 'Location not found.' });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'super_admin',
      action: 'platform_location_updated',
      entityType: 'parking_location',
      entityId: locationId,
      metadata: parsed.data,
    });
    res.json({ location: result });
  } catch (error) {
    if (error instanceof Error && error.message === 'SLOT_REDUCTION_BLOCKED') {
      return res.status(409).json({
        error: 'Some slots at this facility have booking history. Raise the capacity instead of lowering it.',
      });
    }
    const mapped = mapDatabaseError(error, 'Unable to update the location.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// Suspend or reactivate the facility together with its parking admin, in one step.
superAdminRouter.patch('/locations/:id/status', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }
  const parsed = locationStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid location status.' });
  }
  try {
    const adminsUpdated = await db.transaction(async (tx) => {
      const exists = await tx
        .select({ id: parkingLocations.id })
        .from(parkingLocations)
        .where(eq(parkingLocations.id, locationId))
        .limit(1);
      if (exists.length === 0) return null;
      return setLocationAndAdminStatus(tx, locationId, parsed.data.status);
    });
    if (adminsUpdated === null) {
      return res.status(404).json({ error: 'Location not found.' });
    }

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'super_admin',
      action:
        parsed.data.status === 'suspended'
          ? 'platform_location_suspended'
          : 'platform_location_reactivated',
      entityType: 'parking_location',
      entityId: locationId,
      metadata: { status: parsed.data.status, adminsUpdated },
    });
    res.json({ id: locationId, status: parsed.data.status, adminsUpdated });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to change the location status.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

superAdminRouter.delete('/locations/:id', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }
  try {
    const removed = await db.transaction(async (tx) => {
      const target = (
        await tx
          .select({ id: parkingLocations.id, code: parkingLocations.code, name: parkingLocations.name })
          .from(parkingLocations)
          .where(eq(parkingLocations.id, locationId))
          .limit(1)
      )[0];
      if (!target) return null;

      // Dependent rows are removed first (foreign keys restrict the location).
      await tx.delete(payments).where(eq(payments.locationId, locationId));
      await tx.delete(parkingSessions).where(eq(parkingSessions.locationId, locationId));
      await tx.delete(bookings).where(eq(bookings.locationId, locationId));

      // Unassign the parking admins and managers from this facility.
      await tx
        .delete(managerLocationAssignments)
        .where(eq(managerLocationAssignments.locationId, locationId));

      await tx.delete(parkingLocations).where(eq(parkingLocations.id, locationId));
      return target;
    });
    if (!removed) return res.status(404).json({ error: 'Location not found.' });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'super_admin',
      action: 'platform_location_removed',
      entityType: 'parking_location',
      entityId: locationId,
      metadata: { code: removed.code, name: removed.name },
    });
    res.json({ deletedId: locationId });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to remove the location.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// 3. Users, owners and staff directory.
superAdminRouter.get('/users', async (_req, res) => {
  try {
    const [rows, assignments, locs] = await Promise.all([
      db.select().from(profiles).orderBy(desc(profiles.createdAt)),
      db
        .select({
          managerProfileId: managerLocationAssignments.managerProfileId,
          locationId: managerLocationAssignments.locationId,
        })
        .from(managerLocationAssignments)
        .where(eq(managerLocationAssignments.active, true)),
      db.select({ id: parkingLocations.id, name: parkingLocations.name }).from(parkingLocations),
    ]);
    const locName = new Map(locs.map((l) => [l.id, l.name]));
    const assignmentByProfile = new Map<number, number>();
    for (const a of assignments) {
      if (!assignmentByProfile.has(a.managerProfileId)) {
        assignmentByProfile.set(a.managerProfileId, a.locationId);
      }
    }

    res.json({
      users: rows
        .filter((u) => u.status !== 'invited')
        .map((u) => {
          const locId = assignmentByProfile.get(u.id) ?? null;
          return {
            id: u.id,
            email: u.email,
            fullName: u.fullName,
            phone: u.phone,
            role: u.role,
            status: u.status,
            createdAt: u.createdAt,
            locationId: locId,
            locationName: locId ? locName.get(locId) || null : null,
          };
        }),
      locations: locs,
    });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to load platform users.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

superAdminRouter.patch('/users/:id', async (req: AuthRequest, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  const parsed = updateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid user update.' });
  }
  if (userId === req.profile!.id && parsed.data.status === 'suspended') {
    return res.status(400).json({ error: 'You cannot suspend your own account.' });
  }
  try {
    const targetRows = await db
      .select({ id: profiles.id, email: profiles.email, role: profiles.role })
      .from(profiles)
      .where(eq(profiles.id, userId))
      .limit(1);
    if (targetRows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const target = targetRows[0];
    const ownerEmails = getOwnerAdminEmails();
    const isProtectedOwner =
      target.role === 'super_admin' || ownerEmails.has(target.email.trim().toLowerCase());
    if (isProtectedOwner) {
      const attemptsProtectedChange =
        parsed.data.role !== undefined ||
        parsed.data.status !== undefined ||
        parsed.data.locationId !== undefined;
      if (attemptsProtectedChange) {
        return res.status(403).json({
          error: 'Platform owner accounts are protected from role, status and facility changes.',
        });
      }
    }

    const updated = await db.transaction(async (tx) => {
      const result = await tx
        .update(profiles)
        .set({
          ...(parsed.data.role ? { role: parsed.data.role } : {}),
          ...(parsed.data.status ? { status: parsed.data.status } : {}),
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, userId))
        .returning();
      if (result.length === 0) return null;

      if (parsed.data.locationId !== undefined) {
        await tx
          .update(managerLocationAssignments)
          .set({ active: false })
          .where(eq(managerLocationAssignments.managerProfileId, userId));
        const finalRole = parsed.data.role ?? target.role;
        if (parsed.data.locationId && (finalRole === 'parking_manager' || finalRole === 'admin')) {
          await tx
            .insert(managerLocationAssignments)
            .values({ managerProfileId: userId, locationId: parsed.data.locationId, active: true })
            .onConflictDoUpdate({
              target: [managerLocationAssignments.managerProfileId, managerLocationAssignments.locationId],
              set: { active: true },
            });
        }
      }
      return result[0];
    });

    if (!updated) return res.status(404).json({ error: 'User not found or account is not active.' });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'super_admin',
      action: 'platform_user_updated',
      entityType: 'profile',
      entityId: userId,
      metadata: parsed.data,
    });
    res.json({ user: updated });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to update the user account.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// 3b. Direct account creation: the owner sets the password, no invite email is sent.
superAdminRouter.post('/users', async (req: AuthRequest, res) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Enter a valid name, email, password and role.' });
  }
  const data = parsed.data;
  const email = data.email.toLowerCase();
  try {
    await ensureLocalCredentialTable();
    const existing = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.email, email))
      .limit(1);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'An account with this email address already exists.' });
    }

    const passwordHash = await hashPassword(data.password);
    const created = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(profiles)
        .values({
          uid: `local_${randomUUID()}`,
          email,
          fullName: data.fullName,
          phone: data.phone,
          role: data.role,
          status: 'active',
        })
        .returning();
      const profile = inserted[0];

      await tx.insert(localCredentials).values({
        profileId: profile.id,
        email,
        username: '',
        passwordHash,
      });

      if (data.locationId && (data.role === 'parking_manager' || data.role === 'admin')) {
        await tx.insert(managerLocationAssignments).values({
          managerProfileId: profile.id,
          locationId: data.locationId,
          active: true,
        });
      }
      return profile;
    });

    mirrorAccountInBackground({
      profileId: created.id,
      email,
      username: '',
      fullName: created.fullName,
      phone: created.phone,
      role: created.role as MirrorAccountRole,
      status: created.status,
      passwordHash,
      createdAt: created.createdAt,
    });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'super_admin',
      action: 'platform_user_created',
      entityType: 'profile',
      entityId: created.id,
      metadata: { email, role: created.role, locationId: data.locationId ?? null },
    });

    res.status(201).json({
      user: {
        id: created.id,
        email: created.email,
        fullName: created.fullName,
        phone: created.phone,
        role: created.role,
        status: created.status,
        createdAt: created.createdAt,
        locationId: data.locationId ?? null,
      },
    });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to create the user account.', {
      uniqueConflictMessage: 'An account with this email address already exists.',
    });
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// 3c. The signed-in super admin's own profile and password.
superAdminRouter.patch('/profile', async (req: AuthRequest, res) => {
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
      actorRole: 'super_admin',
      action: 'platform_profile_updated',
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

superAdminRouter.patch('/profile/password', async (req: AuthRequest, res) => {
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
      actorRole: 'super_admin',
      action: 'platform_password_changed',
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

// 4. Customer reports, help tickets and booking disputes, in one queue.
superAdminRouter.get('/reports', async (req, res) => {
  const statusFilter = String(req.query.status || '').trim().toLowerCase();
  const locationFilter = Number(req.query.locationId || 0);
  try {
    const [ticketRows, disputeRows] = await Promise.all([
      db
        .select({
          report: supportReports,
          customerName: profiles.fullName,
          customerEmail: profiles.email,
          locationName: parkingLocations.name,
          bookingRef: bookings.bookingRef,
        })
        .from(supportReports)
        .leftJoin(profiles, eq(supportReports.userProfileId, profiles.id))
        .leftJoin(parkingLocations, eq(supportReports.locationId, parkingLocations.id))
        .leftJoin(bookings, eq(bookings.id, supportReports.bookingId))
        .orderBy(desc(supportReports.createdAt))
        .limit(200),
      db
        .select({
          dispute: bookingDisputes,
          bookingRef: bookings.bookingRef,
          locationName: parkingLocations.name,
          customerName: profiles.fullName,
          customerEmail: profiles.email,
        })
        .from(bookingDisputes)
        .innerJoin(bookings, eq(bookingDisputes.bookingId, bookings.id))
        .innerJoin(profiles, eq(bookingDisputes.raisedByProfileId, profiles.id))
        .innerJoin(parkingLocations, eq(bookingDisputes.locationId, parkingLocations.id))
        .orderBy(desc(bookingDisputes.createdAt))
        .limit(200),
    ]);

    const cases: PlatformCase[] = [
      ...ticketRows.map((row) => ({
        id: row.report.id,
        reference_code: row.report.reportRef,
        type: 'SUPPORT' as const,
        location_id: row.report.locationId,
        location_name: row.locationName || 'Unassigned',
        booking_id: row.report.bookingId,
        booking_code: row.bookingRef || '',
        user_name: row.customerName || 'Unknown driver',
        user_email: row.customerEmail || '',
        subject: row.report.subject,
        description: row.report.description,
        category: row.report.category,
        priority: row.report.priority,
        status: SUPPORT_STATUS_TO_CASE[row.report.status] || 'open',
        resolution_notes: row.report.resolutionNotes || '',
        created_at: row.report.createdAt.toISOString(),
      })),
      ...disputeRows.map((row) => ({
        id: row.dispute.id,
        reference_code: row.dispute.disputeRef,
        type: 'DISPUTE' as const,
        location_id: row.dispute.locationId,
        location_name: row.locationName,
        booking_id: row.dispute.bookingId,
        booking_code: row.bookingRef,
        user_name: row.customerName,
        user_email: row.customerEmail,
        subject: categoryLabel(row.dispute.category),
        description: row.dispute.description,
        category: row.dispute.category,
        priority: null,
        status: DISPUTE_STATUS_TO_CASE[row.dispute.status] || 'open',
        resolution_notes: row.dispute.resolutionNotes || '',
        created_at: row.dispute.createdAt.toISOString(),
      })),
    ]
      .filter((item) => !statusFilter || statusFilter === 'all' || item.status === statusFilter)
      .filter((item) => !locationFilter || item.location_id === locationFilter)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    res.json({ cases });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to load platform cases.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

/** PATCH /reports/:type/:id — resolves a dispute or a support ticket. */
superAdminRouter.patch('/reports/:type/:id', async (req: AuthRequest, res) => {
  const type = String(req.params.type || '').trim().toLowerCase();
  const caseId = Number(req.params.id);
  if (!Number.isInteger(caseId) || caseId <= 0) {
    return res.status(400).json({ error: 'Invalid case ID.' });
  }
  const parsed = caseUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid case update.' });
  }

  try {
    if (type === 'support') {
      const updated = await db
        .update(supportReports)
        .set({
          status: parsed.data.status,
          resolutionNotes: parsed.data.resolutionNotes,
          updatedAt: new Date(),
        })
        .where(eq(supportReports.id, caseId))
        .returning();
      if (updated.length === 0) return res.status(404).json({ error: 'Support ticket not found.' });

      await writeAuditLog({
        actorProfileId: req.profile!.id,
        actorEmail: req.profile!.email,
        actorRole: 'super_admin',
        action: 'platform_support_ticket_updated',
        entityType: 'support_report',
        entityId: caseId,
        metadata: { status: parsed.data.status },
      });
      return res.json({ ok: true, status: parsed.data.status });
    }

    if (type === 'dispute') {
      const resolved = parsed.data.status === 'resolved';
      const updated = await db
        .update(bookingDisputes)
        .set({
          status: CASE_TO_DISPUTE_STATUS[parsed.data.status],
          resolutionNotes: parsed.data.resolutionNotes,
          resolvedByProfileId: resolved ? req.profile!.id : null,
          updatedAt: new Date(),
        })
        .where(eq(bookingDisputes.id, caseId))
        .returning();
      if (updated.length === 0) return res.status(404).json({ error: 'Booking dispute not found.' });

      await writeAuditLog({
        actorProfileId: req.profile!.id,
        actorEmail: req.profile!.email,
        actorRole: 'super_admin',
        action: 'platform_dispute_updated',
        entityType: 'booking_dispute',
        entityId: caseId,
        metadata: { status: parsed.data.status },
      });
      return res.json({ ok: true, status: parsed.data.status });
    }

    return res.status(400).json({ error: 'Case type must be dispute or support.' });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to update the case.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// 6. Platform financials.
superAdminRouter.get('/finance', async (_req, res) => {
  try {
    const [rows, locs] = await Promise.all([
      db
        .select({
          payment: payments,
          bookingRef: bookings.bookingRef,
          locationName: parkingLocations.name,
        })
        .from(payments)
        .innerJoin(bookings, eq(payments.bookingId, bookings.id))
        .innerJoin(parkingLocations, eq(payments.locationId, parkingLocations.id))
        .orderBy(desc(payments.createdAt))
        .limit(200),
      db.select({ id: parkingLocations.id, name: parkingLocations.name }).from(parkingLocations),
    ]);

    let verifiedCents = 0;
    let refundedCents = 0;
    let pendingCents = 0;
    const perLocation = new Map<number, { locationId: number; name: string; revenueCents: number; transactions: number }>();
    for (const loc of locs) {
      perLocation.set(loc.id, { locationId: loc.id, name: loc.name, revenueCents: 0, transactions: 0 });
    }
    for (const row of rows) {
      const amount = row.payment.amountCents;
      if (row.payment.status === 'verified') {
        verifiedCents += amount;
        const bucket = perLocation.get(row.payment.locationId);
        if (bucket) {
          bucket.revenueCents += amount;
          bucket.transactions += 1;
        }
      } else if (row.payment.status === 'refunded') refundedCents += amount;
      else if (row.payment.status === 'pending' || row.payment.status === 'refund_pending') {
        pendingCents += amount;
      }
    }

    res.json({
      summary: { verifiedCents, refundedCents, pendingCents, transactions: rows.length },
      perLocation: Array.from(perLocation.values()).sort((a, b) => b.revenueCents - a.revenueCents),
      transactions: rows.slice(0, 60).map((r) => ({
        id: r.payment.id,
        bookingRef: r.bookingRef,
        locationName: r.locationName,
        amountCents: r.payment.amountCents,
        status: r.payment.status,
        createdAt: r.payment.createdAt,
      })),
    });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to load platform financials.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});
