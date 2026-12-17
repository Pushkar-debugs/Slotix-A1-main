import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  bookings,
  facilityClosures,
  localCredentials,
  managerInvites,
  operatingHours,
  parkingCategories,
  parkingLocations,
  parkingSlots,
  parkingZones,
  profiles,
  supportReports,
} from '../../db/schema.ts';
import { acceptPendingManagerInvite } from '../managerInvites.ts';
import {
  DEFAULT_PARKING_SETTINGS,
  ensureParkingConfigSchema,
  readAllParkingSettings,
  readParkingSettings,
  upsertParkingSettings,
} from '../parkingSettings.ts';
import { type AuthRequest, requireAuth, requireRole } from '../../middleware/auth.ts';
import { writeAuditLog } from '../audit.ts';
import { mapDatabaseError } from '../dbErrors.ts';
import { hashPassword } from '../localAuth.ts';
import { getOwnerAdminEmails } from '../ownerAdmins.ts';

export const adminConfigRouter = Router();
adminConfigRouter.use(requireAuth, requireRole('admin'));

const categorySchema = z.object({
  code: z.string().trim().min(2).max(24).transform((value) => value.toUpperCase()),
  name: z.string().trim().min(2).max(80),
  vehicleType: z.enum(['car', 'suv', 'motorcycle', 'any']).default('car'),
  hourlyRateCents: z.number().int().min(0).max(100000),
  capacity: z.number().int().min(0).max(5000).default(0),
  description: z.string().trim().max(300).optional().default(''),
  isActive: z.boolean().optional().default(true),
});

const updateCategorySchema = categorySchema.partial();

const hoursSchema = z.object({
  hours: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        openTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        closeTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        isClosed: z.boolean().default(false),
      })
    )
    .min(1)
    .max(7),
  isOpen247: z.boolean().optional(),
});

const closureSchema = z.object({
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  reason: z.string().trim().max(300).optional().default(''),
  // null / missing = the whole facility, otherwise a single zone.
  zoneId: z.number().int().positive().nullable().optional(),
});

const zoneSchema = z.object({
  name: z.string().trim().min(2).max(100),
  floor: z.string().trim().min(1).max(40),
  description: z.string().trim().max(300).optional().default(''),
  capacity: z.number().int().min(0).max(5000).optional(),
  hourlyRateCents: z.number().int().min(0).max(100000).nullable().optional(),
  status: z.enum(['open', 'closed']).optional(),
});

// Manual facility entry: creates/updates parking_locations + parking_settings.
const facilitySchema = z.object({
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().min(3).max(240),
  city: z.string().trim().max(80).optional().default(''),
  code: z.string().trim().max(12).optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  totalCapacity: z.number().int().min(0).max(20000).optional(),
  hourlyRateCents: z.number().int().min(0).max(100000).optional(),
  contactPhone: z.string().trim().max(30).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

const facilityPatchSchema = facilitySchema.partial();

const pricingSettingsSchema = z.object({
  currency: z.string().trim().min(1).max(8).optional(),
  graceMinutes: z.number().int().min(0).max(180).optional(),
  overstayPenaltyCents: z.number().int().min(0).max(100000).optional(),
  advanceWindowHours: z.number().int().min(1).max(8760).optional(),
  advanceWindowUnit: z.enum(['hours', 'days']).optional(),
  minBookingMinutes: z.number().int().min(0).max(1440).optional(),
  allowWalkin: z.boolean().optional(),
  totalCapacity: z.number().int().min(0).max(20000).optional(),
  contactPhone: z.string().trim().max(30).optional(),
  baseHourlyRateCents: z.number().int().min(0).max(100000).optional(),
});

const manualSlotSchema = z.object({
  slotCode: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .transform((value) => value.toUpperCase()),
  categoryId: z.number().int().positive().nullable().optional(),
  operationalStatus: z.enum(['available', 'reserved', 'maintenance']).default('available'),
  vehicleType: z.enum(['car', 'suv', 'motorcycle']).optional(),
});

const bulkSlotSchema = z.object({
  prefix: z.string().trim().max(10).optional().default(''),
  start: z.number().int().min(1).max(9999),
  end: z.number().int().min(1).max(9999),
  categoryId: z.number().int().positive().nullable().optional(),
  operationalStatus: z.enum(['available', 'reserved', 'maintenance']).default('available'),
});

const VEHICLE_TYPES = ['car', 'suv', 'motorcycle', 'ev'] as const;
const VEHICLE_TYPE_LABELS: Record<(typeof VEHICLE_TYPES)[number], string> = {
  car: 'Car',
  suv: 'SUV',
  motorcycle: 'Bike / 2-Wheeler',
  ev: 'EV',
};

const updateZoneSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  floor: z.string().trim().min(1).max(40).optional(),
  description: z.string().trim().max(300).optional(),
  vehicleTypes: z.array(z.enum(VEHICLE_TYPES)).max(4).optional(),
  hourlyRateCents: z.number().int().min(0).max(100000).optional(),
  capacity: z.number().int().min(0).max(5000).optional(),
  status: z.enum(['open', 'closed']).optional(),
});

// Manual slot generation: one batch per supported vehicle type.
const zoneSlotsSchema = z.object({
  batches: z
    .array(
      z.object({
        vehicleType: z.enum(VEHICLE_TYPES),
        count: z.number().int().min(0).max(500),
        hourlyRateCents: z.number().int().min(0).max(100000),
      })
    )
    .min(1)
    .max(4),
});

const managerInviteSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .max(160)
    .transform((value) => value.toLowerCase()),
  locationId: z.number().int().positive(),
});

const createUserSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(160).transform((value) => value.toLowerCase()),
  phone: z.string().trim().max(30).optional().default(''),
  // Admins provision staff accounts only; normal end-users are not managed here.
  role: z.enum(['parking_manager', 'admin']),
  username: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]{3,32}$/)
    .optional(),
  password: z.string().min(8).max(128),
});

const updateUserConfigSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(30).optional(),
  role: z.enum(['parking_manager', 'admin']).optional(),
  status: z.enum(['active', 'suspended']).optional(),
});

const updateSlotConfigSchema = z.object({
  categoryId: z.number().int().positive().nullable().optional(),
  vehicleType: z.enum(['car', 'suv', 'motorcycle']).optional(),
  operationalStatus: z.enum(['available', 'occupied', 'reserved', 'maintenance']).optional(),
});

function validDay(day: unknown): number | null {
  const parsed = Number(day);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 6 ? parsed : null;
}

// ---------------------------------------------------------------------------
// Parking categories
// ---------------------------------------------------------------------------

adminConfigRouter.get('/categories', async (_req, res) => {
  try {
    const [rows, slots] = await Promise.all([
      db.select().from(parkingCategories).orderBy(parkingCategories.name),
      db.select({ categoryId: parkingSlots.categoryId }).from(parkingSlots),
    ]);
    const counts = new Map<number, number>();
    for (const slot of slots) {
      if (!slot.categoryId) continue;
      counts.set(slot.categoryId, (counts.get(slot.categoryId) ?? 0) + 1);
    }
    res.json({
      categories: rows.map((row) => ({ ...row, linkedSlots: counts.get(row.id) ?? 0 })),
    });
  } catch (error) {
    console.error('GET /api/admin/config/categories failed:', error);
    res.status(500).json({ error: 'Unable to load parking categories.' });
  }
});

adminConfigRouter.post('/categories', async (req: AuthRequest, res) => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid parking category details.' });
  try {
    const inserted = await db.insert(parkingCategories).values(parsed.data).returning();
    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_parking_category_created',
      entityType: 'parking_category',
      entityId: inserted[0].id,
      metadata: { code: inserted[0].code, hourlyRateCents: inserted[0].hourlyRateCents },
    });
    res.status(201).json({ category: inserted[0] });
  } catch (error: unknown) {
    const pgCode = (error as { code?: string; cause?: { code?: string } })?.code ||
      (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      return res.status(409).json({ error: 'A parking category with that code already exists.' });
    }
    console.error('POST /api/admin/config/categories failed:', error);
    res.status(500).json({ error: 'Unable to create parking category.' });
  }
});

adminConfigRouter.patch('/categories/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid category ID.' });
  const parsed = updateCategorySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid parking category update.' });
  try {
    const updated = await db
      .update(parkingCategories)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(parkingCategories.id, id))
      .returning();
    if (updated.length === 0) return res.status(404).json({ error: 'Parking category not found.' });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_parking_category_updated',
      entityType: 'parking_category',
      entityId: id,
      metadata: parsed.data,
    });
    res.json({ category: updated[0] });
  } catch (error) {
    console.error('PATCH /api/admin/config/categories/:id failed:', error);
    res.status(500).json({ error: 'Unable to update parking category.' });
  }
});

// ---------------------------------------------------------------------------
// Manager email invites (auto-access on sign-up/sign-in)
// ---------------------------------------------------------------------------

adminConfigRouter.get('/manager-invites', async (_req, res) => {
  try {
    const rows = await db
      .select({
        invite: managerInvites,
        locationName: parkingLocations.name,
        locationCode: parkingLocations.code,
      })
      .from(managerInvites)
      .innerJoin(parkingLocations, eq(managerInvites.assignedLocationId, parkingLocations.id))
      .orderBy(desc(managerInvites.createdAt));
    res.json({
      invites: rows.map((row) => ({
        ...row.invite,
        locationName: row.locationName,
        locationCode: row.locationCode,
      })),
    });
  } catch (error) {
    console.error('GET /api/admin/config/manager-invites failed:', error);
    res.status(500).json({ error: 'Unable to load manager invites.' });
  }
});

adminConfigRouter.post('/manager-invites', async (req: AuthRequest, res) => {
  const parsed = managerInviteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Enter a valid manager email and parking location.' });
  }
  const { email, locationId } = parsed.data;

  try {
    const locationRows = await db
      .select({ id: parkingLocations.id })
      .from(parkingLocations)
      .where(eq(parkingLocations.id, locationId))
      .limit(1);
    if (locationRows.length === 0) {
      return res.status(404).json({ error: 'Parking facility not found.' });
    }

    const inserted = await db
      .insert(managerInvites)
      .values({
        invitedEmail: email,
        assignedLocationId: locationId,
        role: 'manager',
        status: 'pending',
        createdByProfileId: req.profile!.id,
      })
      .onConflictDoUpdate({
        target: managerInvites.invitedEmail,
        set: {
          assignedLocationId: locationId,
          role: 'manager',
          status: 'pending',
          acceptedAt: null,
          createdByProfileId: req.profile!.id,
        },
      })
      .returning();

    // If this person already has an account, apply the invite immediately.
    const existingProfile = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.email, email))
      .limit(1);
    const acceptedNow =
      existingProfile.length > 0
        ? Boolean(await acceptPendingManagerInvite(existingProfile[0].id, email))
        : false;

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_manager_invite_created',
      entityType: 'manager_invite',
      entityId: inserted[0].id,
      metadata: { email, locationId, acceptedNow },
    });

    res.status(201).json({ invite: inserted[0], acceptedNow });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to create manager invite.');
    console.error('POST /api/admin/config/manager-invites failed:', mapped.pgCode || error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

adminConfigRouter.delete('/manager-invites/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid invite ID.' });
  }
  try {
    const deleted = await db.delete(managerInvites).where(eq(managerInvites.id, id)).returning();
    if (deleted.length === 0) return res.status(404).json({ error: 'Invite not found.' });
    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_manager_invite_revoked',
      entityType: 'manager_invite',
      entityId: id,
      metadata: { email: deleted[0].invitedEmail },
    });
    res.json({ deletedId: id });
  } catch (error) {
    console.error('DELETE /api/admin/config/manager-invites/:id failed:', error);
    res.status(500).json({ error: 'Unable to revoke manager invite.' });
  }
});

// ---------------------------------------------------------------------------
// Facilities (manual add / edit) and booking & pricing rules
// ---------------------------------------------------------------------------

adminConfigRouter.get('/facilities', async (_req, res) => {
  try {
    await ensureParkingConfigSchema();
    const [rows, settingsMap] = await Promise.all([
      db.select().from(parkingLocations).orderBy(parkingLocations.name),
      readAllParkingSettings(),
    ]);
    res.json({
      facilities: rows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        address: row.address,
        city: row.city,
        latitude: row.latitude,
        longitude: row.longitude,
        hourlyRateCents: row.hourlyRateCents,
        currency: row.currency,
        status: row.status,
        isOpen247: row.isOpen247,
        openingHours: row.openingHours,
        settings: settingsMap.get(row.id) ?? { ...DEFAULT_PARKING_SETTINGS },
      })),
    });
  } catch (error) {
    console.error('GET /api/admin/config/facilities failed:', error);
    res.status(500).json({ error: 'Unable to load parking facilities.' });
  }
});

async function nextFacilityCode(name: string): Promise<string> {
  const base = name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'SLOT';
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}${attempt + 1}`;
    const clash = await db
      .select({ id: parkingLocations.id })
      .from(parkingLocations)
      .where(eq(parkingLocations.code, candidate))
      .limit(1);
    if (clash.length === 0) return candidate;
  }
  return `${base}${Date.now().toString().slice(-4)}`;
}

adminConfigRouter.post('/facilities', async (req: AuthRequest, res) => {
  const parsed = facilitySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Enter a facility name, full address and base rate.' });
  }
  const data = parsed.data;
  try {
    await ensureParkingConfigSchema();
    const code =
      data.code && data.code.trim() ? data.code.trim().toUpperCase() : await nextFacilityCode(data.name);

    const inserted = await db
      .insert(parkingLocations)
      .values({
        code,
        name: data.name,
        address: data.address,
        city: data.city || '',
        latitude: data.latitude ?? 0,
        longitude: data.longitude ?? 0,
        hourlyRateCents: data.hourlyRateCents ?? 0,
        currency: 'INR',
        status: data.status ?? 'active',
        // Manually entered facilities are real records, not demo data.
        isDemoData: false,
      })
      .returning();

    const settings = await upsertParkingSettings(inserted[0].id, {
      totalCapacity: data.totalCapacity ?? 0,
      contactPhone: data.contactPhone ?? '',
      baseHourlyRateCents: data.hourlyRateCents ?? 0,
      currency: 'INR',
    });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_facility_created',
      entityType: 'parking_location',
      entityId: inserted[0].id,
      metadata: { code, name: data.name, city: data.city },
    });

    res.status(201).json({ facility: { ...inserted[0], settings } });
  } catch (error: unknown) {
    const pgCode =
      (error as { code?: string })?.code || (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      return res.status(409).json({ error: 'A facility with that code already exists. Pick another code.' });
    }
    console.error('POST /api/admin/config/facilities failed:', error);
    res.status(500).json({ error: 'Unable to create the parking facility.' });
  }
});

adminConfigRouter.patch('/facilities/:id', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid facility ID.' });
  }
  const parsed = facilityPatchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid facility details.' });
  const { totalCapacity, contactPhone, hourlyRateCents, latitude, longitude, ...locationPatch } =
    parsed.data;

  try {
    await ensureParkingConfigSchema();
    const existing = await db
      .select({ id: parkingLocations.id, hourlyRateCents: parkingLocations.hourlyRateCents })
      .from(parkingLocations)
      .where(eq(parkingLocations.id, locationId))
      .limit(1);
    if (existing.length === 0) return res.status(404).json({ error: 'Parking facility not found.' });

    const updated = await db
      .update(parkingLocations)
      .set({
        ...locationPatch,
        ...(typeof hourlyRateCents === 'number' ? { hourlyRateCents } : {}),
        // Empty coordinates fall back to 0 so the NOT NULL columns stay valid.
        ...(latitude === null ? { latitude: 0 } : typeof latitude === 'number' ? { latitude } : {}),
        ...(longitude === null
          ? { longitude: 0 }
          : typeof longitude === 'number'
            ? { longitude }
            : {}),
        updatedAt: new Date(),
      })
      .where(eq(parkingLocations.id, locationId))
      .returning();

    const settings = await upsertParkingSettings(locationId, {
      ...(typeof totalCapacity === 'number' ? { totalCapacity } : {}),
      ...(typeof contactPhone === 'string' ? { contactPhone } : {}),
      ...(typeof hourlyRateCents === 'number' ? { baseHourlyRateCents: hourlyRateCents } : {}),
    });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_facility_updated',
      entityType: 'parking_location',
      entityId: locationId,
      metadata: parsed.data,
    });

    res.json({ facility: { ...updated[0], settings } });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to update the parking facility.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

adminConfigRouter.get('/locations/:id/settings', async (req, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }
  try {
    const settings = await readParkingSettings(locationId);
    res.json({ settings });
  } catch (error) {
    console.error('GET /api/admin/config/locations/:id/settings failed:', error);
    res.status(500).json({ error: 'Unable to load booking and pricing rules.' });
  }
});

adminConfigRouter.put('/locations/:id/settings', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }
  const parsed = pricingSettingsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid booking or pricing rule.' });

  try {
    await ensureParkingConfigSchema();
    const existing = await db
      .select({ id: parkingLocations.id })
      .from(parkingLocations)
      .where(eq(parkingLocations.id, locationId))
      .limit(1);
    if (existing.length === 0) return res.status(404).json({ error: 'Parking facility not found.' });

    const settings = await upsertParkingSettings(locationId, parsed.data);

    // Keep the customer-facing location rate and currency in sync.
    if (
      typeof parsed.data.baseHourlyRateCents === 'number' ||
      typeof parsed.data.currency === 'string'
    ) {
      await db
        .update(parkingLocations)
        .set({
          ...(typeof parsed.data.baseHourlyRateCents === 'number'
            ? { hourlyRateCents: parsed.data.baseHourlyRateCents }
            : {}),
          ...(typeof parsed.data.currency === 'string' ? { currency: parsed.data.currency } : {}),
          updatedAt: new Date(),
        })
        .where(eq(parkingLocations.id, locationId));
    }

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_pricing_rules_updated',
      entityType: 'parking_location',
      entityId: locationId,
      metadata: parsed.data,
    });

    res.json({ settings });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to save booking and pricing rules.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// ---------------------------------------------------------------------------
// Operating hours & temporary closures
// ---------------------------------------------------------------------------

adminConfigRouter.get('/locations/:id/operating-hours', async (req, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }
  try {
    const rows = await db
      .select()
      .from(operatingHours)
      .where(eq(operatingHours.locationId, locationId))
      .orderBy(operatingHours.dayOfWeek);
    const byDay = new Map(rows.map((row) => [row.dayOfWeek, row]));
    const hours = Array.from({ length: 7 }, (_, dayOfWeek) => {
      const existing = byDay.get(dayOfWeek);
      return (
        existing ?? {
          id: 0,
          locationId,
          dayOfWeek,
          openTime: '00:00',
          closeTime: '23:59',
          isClosed: false,
          updatedAt: new Date(),
        }
      );
    });
    const locationRows = await db
      .select({ isOpen247: parkingLocations.isOpen247 })
      .from(parkingLocations)
      .where(eq(parkingLocations.id, locationId))
      .limit(1);
    res.json({ hours, isOpen247: locationRows[0]?.isOpen247 ?? false });
  } catch (error) {
    console.error('GET /api/admin/config/locations/:id/operating-hours failed:', error);
    res.status(500).json({ error: 'Unable to load operating hours.' });
  }
});

adminConfigRouter.put('/locations/:id/operating-hours', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }
  const parsed = hoursSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Provide valid opening and closing times.' });
  }
  const days = new Set(parsed.data.hours.map((row) => row.dayOfWeek));
  if (days.size !== parsed.data.hours.length) {
    return res.status(400).json({ error: 'Only one entry per weekday is allowed.' });
  }
  for (const row of parsed.data.hours) {
    if (!row.isClosed && row.closeTime <= row.openTime) {
      return res
        .status(400)
        .json({ error: `Day ${row.dayOfWeek}: closing time must be after opening time.` });
    }
  }

  try {
    const locationRows = await db
      .select({ id: parkingLocations.id })
      .from(parkingLocations)
      .where(eq(parkingLocations.id, locationId))
      .limit(1);
    if (locationRows.length === 0) return res.status(404).json({ error: 'Parking facility not found.' });

    await db.transaction(async (tx) => {
      for (const row of parsed.data.hours) {
        await tx
          .insert(operatingHours)
          .values({ locationId, ...row })
          .onConflictDoUpdate({
            target: [operatingHours.locationId, operatingHours.dayOfWeek],
            set: {
              openTime: row.openTime,
              closeTime: row.closeTime,
              isClosed: row.isClosed,
              updatedAt: new Date(),
            },
          });
      }
    });

    if (typeof parsed.data.isOpen247 === 'boolean') {
      await db
        .update(parkingLocations)
        .set({
          isOpen247: parsed.data.isOpen247,
          openingHours: parsed.data.isOpen247 ? '24/7' : 'See weekly hours',
          updatedAt: new Date(),
        })
        .where(eq(parkingLocations.id, locationId));
    }

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_operating_hours_updated',
      entityType: 'parking_location',
      entityId: locationId,
      metadata: { days: parsed.data.hours, isOpen247: parsed.data.isOpen247 },
    });

    res.json({ hours: parsed.data.hours, isOpen247: parsed.data.isOpen247 });
  } catch (error) {
    console.error('PUT /api/admin/config/locations/:id/operating-hours failed:', error);
    res.status(500).json({ error: 'Unable to save operating hours.' });
  }
});

adminConfigRouter.get('/locations/:id/closures', async (req, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }
  try {
    await ensureParkingConfigSchema();
    const [rows, zoneRows] = await Promise.all([
      db
        .select()
        .from(facilityClosures)
        .where(eq(facilityClosures.locationId, locationId))
        .orderBy(desc(facilityClosures.startsAt)),
      db
        .select({ id: parkingZones.id, name: parkingZones.name })
        .from(parkingZones)
        .where(eq(parkingZones.locationId, locationId)),
    ]);
    const zoneNames = new Map(zoneRows.map((zone) => [zone.id, zone.name]));
    res.json({
      closures: rows.map((row) => ({
        ...row,
        zoneName: row.zoneId ? (zoneNames.get(row.zoneId) ?? null) : null,
      })),
    });
  } catch (error) {
    console.error('GET /api/admin/config/locations/:id/closures failed:', error);
    res.status(500).json({ error: 'Unable to load temporary closures.' });
  }
});

adminConfigRouter.post('/locations/:id/closures', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }
  const parsed = closureSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid closure window.' });
  const startsAt = new Date(parsed.data.startsAt);
  const endsAt = new Date(parsed.data.endsAt);
  if (endsAt <= startsAt) {
    return res.status(400).json({ error: 'Closure end must be after the start.' });
  }
  try {
    await ensureParkingConfigSchema();
    if (parsed.data.zoneId) {
      const zoneRows = await db
        .select({ id: parkingZones.id })
        .from(parkingZones)
        .where(
          and(eq(parkingZones.id, parsed.data.zoneId), eq(parkingZones.locationId, locationId))
        )
        .limit(1);
      if (zoneRows.length === 0) return res.status(404).json({ error: 'Zone not found.' });
    }
    const inserted = await db
      .insert(facilityClosures)
      .values({
        locationId,
        zoneId: parsed.data.zoneId ?? null,
        startsAt,
        endsAt,
        reason: parsed.data.reason,
        createdByProfileId: req.profile!.id,
      })
      .returning();

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_facility_closure_created',
      entityType: 'facility_closure',
      entityId: inserted[0].id,
      metadata: {
        locationId,
        zoneId: parsed.data.zoneId ?? null,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
      },
    });

    res.status(201).json({ closure: inserted[0] });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to create temporary closure.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

adminConfigRouter.delete('/closures/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid closure ID.' });
  try {
    const deleted = await db.delete(facilityClosures).where(eq(facilityClosures.id, id)).returning();
    if (deleted.length === 0) return res.status(404).json({ error: 'Closure not found.' });
    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_facility_closure_removed',
      entityType: 'facility_closure',
      entityId: id,
      metadata: { locationId: deleted[0].locationId },
    });
    res.json({ deletedId: id });
  } catch (error) {
    console.error('DELETE /api/admin/config/closures/:id failed:', error);
    res.status(500).json({ error: 'Unable to remove closure.' });
  }
});

// ---------------------------------------------------------------------------
// Zones & slots configuration
// ---------------------------------------------------------------------------

adminConfigRouter.get('/locations/:id/zones', async (req, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }
  try {
    await ensureParkingConfigSchema();
    const [zones, slots] = await Promise.all([
      db.select().from(parkingZones).where(eq(parkingZones.locationId, locationId)).orderBy(parkingZones.id),
      db.select().from(parkingSlots).where(eq(parkingSlots.locationId, locationId)),
    ]);
    res.json({
      zones: zones.map((zone) => {
        const zoneSlots = slots.filter((slot) => slot.zoneId === zone.id);
        return {
          ...zone,
          totalSlots: zoneSlots.length,
          availableSlots: zoneSlots.filter((slot) => slot.operationalStatus === 'available').length,
          occupiedSlots: zoneSlots.filter((slot) => slot.operationalStatus === 'occupied').length,
          slotsByVehicleType: zoneSlots.reduce<Record<string, number>>((acc, slot) => {
            acc[slot.vehicleType] = (acc[slot.vehicleType] ?? 0) + 1;
            return acc;
          }, {}),
        };
      }),
      slots,
    });
  } catch (error) {
    console.error('GET /api/admin/config/locations/:id/zones failed:', error);
    res.status(500).json({ error: 'Unable to load zones and slots.' });
  }
});

adminConfigRouter.post('/locations/:id/zones', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.id);
  if (!Number.isInteger(locationId) || locationId <= 0) {
    return res.status(400).json({ error: 'Invalid location ID.' });
  }
  const parsed = zoneSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid zone details.' });
  try {
    await ensureParkingConfigSchema();
    const { hourlyRateCents, ...rest } = parsed.data;
    const inserted = await db
      .insert(parkingZones)
      .values({
        locationId,
        ...rest,
        ...(typeof hourlyRateCents === 'number' ? { hourlyRateCents } : {}),
      })
      .returning();
    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_zone_created',
      entityType: 'parking_zone',
      entityId: inserted[0].id,
      metadata: { locationId, ...parsed.data },
    });
    res.status(201).json({ zone: inserted[0] });
  } catch (error) {
    console.error('POST /api/admin/config/locations/:id/zones failed:', error);
    res.status(500).json({ error: 'Unable to create zone.' });
  }
});

adminConfigRouter.patch('/zones/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid zone ID.' });
  const parsed = updateZoneSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid zone update.' });
  const { vehicleTypes, ...rest } = parsed.data;
  const patch = {
    ...rest,
    ...(vehicleTypes ? { vehicleTypes: JSON.stringify(vehicleTypes) } : {}),
  };
  try {
    await ensureParkingConfigSchema();
    const updated = await db
      .update(parkingZones)
      .set(patch)
      .where(eq(parkingZones.id, id))
      .returning();
    if (updated.length === 0) return res.status(404).json({ error: 'Zone not found.' });
    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_zone_updated',
      entityType: 'parking_zone',
      entityId: id,
      metadata: patch,
    });
    res.json({ zone: updated[0] });
  } catch (error) {
    console.error('PATCH /api/admin/config/zones/:id failed:', error);
    res.status(500).json({ error: 'Unable to update zone.' });
  }
});

// Manual slot generation/sync for a zone: creates or removes parking_slots rows
// and links every slot to a parking category that holds the vehicle-type rate.
adminConfigRouter.put('/locations/:locationId/zones/:zoneId/slots', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.locationId);
  const zoneId = Number(req.params.zoneId);
  if (!Number.isInteger(locationId) || locationId <= 0 || !Number.isInteger(zoneId) || zoneId <= 0) {
    return res.status(400).json({ error: 'Invalid zone reference.' });
  }
  const parsed = zoneSlotsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid slot configuration.' });

  const types = parsed.data.batches.map((batch) => batch.vehicleType);
  if (new Set(types).size !== types.length) {
    return res.status(400).json({ error: 'Each vehicle type can appear only once.' });
  }

  try {
    const zoneRows = await db
      .select()
      .from(parkingZones)
      .where(and(eq(parkingZones.id, zoneId), eq(parkingZones.locationId, locationId)))
      .limit(1);
    if (zoneRows.length === 0) return res.status(404).json({ error: 'Zone not found.' });
    const zone = zoneRows[0];

    const existing = await db.select().from(parkingSlots).where(eq(parkingSlots.zoneId, zoneId));
    const prefix = (zone.name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4) || 'ZONE').toUpperCase();
    const typeCode: Record<string, string> = { car: 'C', suv: 'S', motorcycle: 'B', ev: 'E' };

    for (const batch of parsed.data.batches) {
      const current = existing.filter((slot) => slot.vehicleType === batch.vehicleType);

      const categoryCode = `Z${zoneId}-${batch.vehicleType.toUpperCase()}`.slice(0, 24);
      const categoryName = `${zone.name} \u00b7 ${VEHICLE_TYPE_LABELS[batch.vehicleType]}`.slice(0, 80);
      const category = await db
        .insert(parkingCategories)
        .values({
          code: categoryCode,
          name: categoryName,
          vehicleType: batch.vehicleType,
          hourlyRateCents: batch.hourlyRateCents,
          capacity: batch.count,
          description: `Manual rate for ${zone.name}`,
        })
        .onConflictDoUpdate({
          target: parkingCategories.code,
          set: {
            name: categoryName,
            vehicleType: batch.vehicleType,
            hourlyRateCents: batch.hourlyRateCents,
            capacity: batch.count,
            updatedAt: new Date(),
          },
        })
        .returning();
      const categoryId = category[0].id;

      if (current.length > batch.count) {
        const surplus = current.slice(batch.count);
        const surplusIds = surplus.map((slot) => slot.id);
        const usedRows = await db
          .select({ slotId: bookings.slotId, status: bookings.status })
          .from(bookings)
          .where(inArray(bookings.slotId, surplusIds));
        const inUse = new Set(
          usedRows
            .filter((row) => row.status !== 'cancelled' && row.status !== 'completed')
            .map((row) => row.slotId)
        );
        const removable = surplus.filter(
          (slot) => slot.operationalStatus === 'available' && !inUse.has(slot.id)
        );
        if (removable.length < surplus.length) {
          return res.status(409).json({
            error: `${VEHICLE_TYPE_LABELS[batch.vehicleType]} slots are in use, so the count cannot be reduced to ${batch.count} right now.`,
          });
        }
        if (removable.length > 0) {
          await db.delete(parkingSlots).where(
            inArray(
              parkingSlots.id,
              removable.map((slot) => slot.id)
            )
          );
        }
      }

      if (current.length < batch.count) {
        const rows = Array.from({ length: batch.count - current.length }, (_, index) => {
          const number = current.length + index + 1;
          return {
            locationId,
            zoneId,
            slotCode: `${prefix}${zoneId}-${typeCode[batch.vehicleType]}${String(number).padStart(2, '0')}`,
            vehicleType: batch.vehicleType,
            categoryId,
            operationalStatus: 'available',
          };
        });
        await db.insert(parkingSlots).values(rows).onConflictDoNothing();
      }

      const keepIds = current.slice(0, batch.count).map((slot) => slot.id);
      if (keepIds.length > 0) {
        await db
          .update(parkingSlots)
          .set({
            categoryId,
            vehicleType: batch.vehicleType,
            updatedAt: new Date(),
          })
          .where(inArray(parkingSlots.id, keepIds));
      }
    }

    await db
      .update(parkingZones)
      .set({
        vehicleTypes: JSON.stringify(types),
        hourlyRateCents: parsed.data.batches[0]?.hourlyRateCents ?? 0,
      })
      .where(eq(parkingZones.id, zoneId));

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_zone_slots_synced',
      entityType: 'parking_zone',
      entityId: zoneId,
      metadata: { locationId, batches: parsed.data.batches },
    });

    res.json({ ok: true });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to sync zone slots.');
    console.error('PUT /api/admin/config/locations/:locationId/zones/:zoneId/slots failed:', mapped.pgCode || error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

adminConfigRouter.delete('/zones/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid zone ID.' });
  try {
    const slots = await db
      .select({ id: parkingSlots.id })
      .from(parkingSlots)
      .where(eq(parkingSlots.zoneId, id))
      .limit(1);
    if (slots.length > 0) {
      return res.status(409).json({
        error: 'This zone still contains parking slots. Move or remove its slots before deleting the zone.',
      });
    }
    const deleted = await db.delete(parkingZones).where(eq(parkingZones.id, id)).returning();
    if (deleted.length === 0) return res.status(404).json({ error: 'Zone not found.' });
    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_zone_deleted',
      entityType: 'parking_zone',
      entityId: id,
      metadata: { locationId: deleted[0].locationId },
    });
    res.json({ deletedId: id });
  } catch (error) {
    console.error('DELETE /api/admin/config/zones/:id failed:', error);
    res.status(500).json({ error: 'Unable to delete zone.' });
  }
});

adminConfigRouter.patch('/slots/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid slot ID.' });
  const parsed = updateSlotConfigSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid slot configuration.' });
  try {
    if (parsed.data.categoryId) {
      const categoryRows = await db
        .select({ id: parkingCategories.id })
        .from(parkingCategories)
        .where(eq(parkingCategories.id, parsed.data.categoryId))
        .limit(1);
      if (categoryRows.length === 0) {
        return res.status(404).json({ error: 'Parking category not found.' });
      }
    }
    const updated = await db
      .update(parkingSlots)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(parkingSlots.id, id))
      .returning();
    if (updated.length === 0) return res.status(404).json({ error: 'Slot not found.' });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_slot_configured',
      entityType: 'parking_slot',
      entityId: id,
      metadata: parsed.data,
    });
    res.json({ slot: updated[0] });
  } catch (error) {
    console.error('PATCH /api/admin/config/slots/:id failed:', error);
    res.status(500).json({ error: 'Unable to update slot configuration.' });
  }
});

// ---------------------------------------------------------------------------
// Categories (delete) & manual / bulk slot builder
// ---------------------------------------------------------------------------

adminConfigRouter.delete('/categories/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid category ID.' });
  try {
    const rows = await db
      .select({ id: parkingCategories.id, name: parkingCategories.name })
      .from(parkingCategories)
      .where(eq(parkingCategories.id, id))
      .limit(1);
    if (rows.length === 0) return res.status(404).json({ error: 'Parking category not found.' });

    // Slots keep working: only the category link is cleared.
    await db
      .update(parkingSlots)
      .set({ categoryId: null, updatedAt: new Date() })
      .where(eq(parkingSlots.categoryId, id));
    await db.delete(parkingCategories).where(eq(parkingCategories.id, id));

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_parking_category_deleted',
      entityType: 'parking_category',
      entityId: id,
      metadata: { name: rows[0].name },
    });
    res.json({ deletedId: id });
  } catch (error) {
    console.error('DELETE /api/admin/config/categories/:id failed:', error);
    res.status(500).json({ error: 'Unable to delete parking category.' });
  }
});

function slotVehicleType(vehicleType: string | null | undefined) {
  return vehicleType === 'suv' || vehicleType === 'motorcycle' ? vehicleType : 'car';
}

async function resolveZone(locationId: number, zoneId: number) {
  const rows = await db
    .select()
    .from(parkingZones)
    .where(and(eq(parkingZones.id, zoneId), eq(parkingZones.locationId, locationId)))
    .limit(1);
  return rows[0] ?? null;
}

// Manual single slot entry.
adminConfigRouter.post('/locations/:locationId/zones/:zoneId/slots', async (req: AuthRequest, res) => {
  const locationId = Number(req.params.locationId);
  const zoneId = Number(req.params.zoneId);
  if (!Number.isInteger(locationId) || locationId <= 0 || !Number.isInteger(zoneId) || zoneId <= 0) {
    return res.status(400).json({ error: 'Invalid zone reference.' });
  }
  const parsed = manualSlotSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid slot code.' });

  try {
    await ensureParkingConfigSchema();
    const zone = await resolveZone(locationId, zoneId);
    if (!zone) return res.status(404).json({ error: 'Zone not found in this facility.' });

    let vehicleType = parsed.data.vehicleType ?? 'car';
    if (parsed.data.categoryId) {
      const categoryRows = await db
        .select()
        .from(parkingCategories)
        .where(eq(parkingCategories.id, parsed.data.categoryId))
        .limit(1);
      if (categoryRows.length === 0) return res.status(404).json({ error: 'Parking category not found.' });
      vehicleType = slotVehicleType(categoryRows[0].vehicleType);
    }

    const inserted = await db
      .insert(parkingSlots)
      .values({
        locationId,
        zoneId,
        slotCode: parsed.data.slotCode,
        categoryId: parsed.data.categoryId ?? null,
        vehicleType,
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
      metadata: { locationId, zoneId, slotCode: inserted[0].slotCode },
    });

    res.status(201).json({ slot: inserted[0] });
  } catch (error: unknown) {
    const pgCode =
      (error as { code?: string })?.code || (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      return res.status(409).json({ error: 'A slot with that code already exists in this facility.' });
    }
    console.error('POST /api/admin/config/locations/:id/zones/:zoneId/slots failed:', error);
    res.status(500).json({ error: 'Unable to add the parking slot.' });
  }
});

// Bulk slot generator: prefix + start + end (e.g. A- 1 20 -> A-01 … A-20).
adminConfigRouter.post(
  '/locations/:locationId/zones/:zoneId/slots/bulk',
  async (req: AuthRequest, res) => {
    const locationId = Number(req.params.locationId);
    const zoneId = Number(req.params.zoneId);
    if (!Number.isInteger(locationId) || locationId <= 0 || !Number.isInteger(zoneId) || zoneId <= 0) {
      return res.status(400).json({ error: 'Invalid zone reference.' });
    }
    const parsed = bulkSlotSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Enter a valid prefix and slot range.' });
    const { start, end } = parsed.data;
    if (end < start) return res.status(400).json({ error: 'End number must be greater than start.' });
    const count = end - start + 1;
    if (count > 300) return res.status(400).json({ error: 'Generate at most 300 slots at a time.' });

    try {
      await ensureParkingConfigSchema();
      const zone = await resolveZone(locationId, zoneId);
      if (!zone) return res.status(404).json({ error: 'Zone not found in this facility.' });

      let vehicleType = 'car';
      if (parsed.data.categoryId) {
        const categoryRows = await db
          .select()
          .from(parkingCategories)
          .where(eq(parkingCategories.id, parsed.data.categoryId))
          .limit(1);
        if (categoryRows.length === 0) {
          return res.status(404).json({ error: 'Parking category not found.' });
        }
        vehicleType = slotVehicleType(categoryRows[0].vehicleType);
      }

      const prefix = parsed.data.prefix.toUpperCase();
      const codes = Array.from({ length: count }, (_, index) => {
        const number = start + index;
        return `${prefix}${String(number).padStart(2, '0')}`;
      });

      const created = await db
        .insert(parkingSlots)
        .values(
          codes.map((slotCode) => ({
            locationId,
            zoneId,
            slotCode,
            categoryId: parsed.data.categoryId ?? null,
            vehicleType,
            operationalStatus: parsed.data.operationalStatus,
          }))
        )
        .onConflictDoNothing()
        .returning({ id: parkingSlots.id });

      await writeAuditLog({
        actorProfileId: req.profile!.id,
        actorEmail: req.profile!.email,
        actorRole: 'admin',
        action: 'admin_slots_bulk_generated',
        entityType: 'parking_zone',
        entityId: zoneId,
        metadata: { locationId, prefix, start, end, created: created.length },
      });

      res.status(201).json({ created: created.length, skipped: count - created.length });
    } catch (error) {
      const mapped = mapDatabaseError(error, 'Unable to generate slots.');
      res.status(mapped.status).json({ error: mapped.message });
    }
  }
);

adminConfigRouter.delete('/slots/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid slot ID.' });
  try {
    const inUse = await db
      .select({ status: bookings.status })
      .from(bookings)
      .where(eq(bookings.slotId, id));
    const blocking = inUse.some(
      (row) => row.status !== 'cancelled' && row.status !== 'completed'
    );
    if (blocking) {
      return res.status(409).json({ error: 'This slot has an active booking, so it cannot be deleted.' });
    }
    const deleted = await db.delete(parkingSlots).where(eq(parkingSlots.id, id)).returning();
    if (deleted.length === 0) return res.status(404).json({ error: 'Slot not found.' });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_slot_deleted',
      entityType: 'parking_slot',
      entityId: id,
      metadata: { locationId: deleted[0].locationId, slotCode: deleted[0].slotCode },
    });
    res.json({ deletedId: id });
  } catch (error) {
    console.error('DELETE /api/admin/config/slots/:id failed:', error);
    res.status(500).json({ error: 'Unable to delete the parking slot.' });
  }
});

// ---------------------------------------------------------------------------
// User administration (create, edit, block, history)
// ---------------------------------------------------------------------------

adminConfigRouter.post('/users', async (req: AuthRequest, res) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Provide a name, valid email, role and a password of at least 8 characters.',
      details: parsed.error.flatten(),
    });
  }
  const data = parsed.data;

  try {
    const existing = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.email, data.email))
      .limit(1);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'An account with that email already exists.' });
    }

    const passwordHash = await hashPassword(data.password);
    const username = data.username || data.email.split('@')[0];

    const created = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(profiles)
        .values({
          uid: `local:${data.email}`,
          email: data.email,
          fullName: data.fullName,
          phone: data.phone,
          role: data.role,
          status: 'active',
        })
        .returning();

      await tx.insert(localCredentials).values({
        profileId: inserted[0].id,
        email: data.email,
        username,
        passwordHash,
      });

      return inserted[0];
    });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_user_created',
      entityType: 'profile',
      entityId: created.id,
      metadata: { email: created.email, role: created.role },
    });

    res.status(201).json({ user: created });
  } catch (error: unknown) {
    const mapped = mapDatabaseError(error, 'Unable to create user account.', {
      uniqueConflictMessage: 'That email or username is already in use.',
    });
    console.error('POST /api/admin/config/users failed:', mapped.pgCode || error);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

adminConfigRouter.patch('/users/:id', async (req: AuthRequest, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  const parsed = updateUserConfigSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid user update.' });

  try {
    const targetRows = await db.select().from(profiles).where(eq(profiles.id, userId)).limit(1);
    if (targetRows.length === 0) return res.status(404).json({ error: 'User not found.' });
    const target = targetRows[0];
    if (target.role === 'normal_user') {
      return res.status(403).json({
        error: 'Normal user accounts are not managed in the Admin console.',
      });
    }

    const demotingSelf = userId === req.profile!.id && parsed.data.role && parsed.data.role !== 'admin';
    const suspendingSelf = userId === req.profile!.id && parsed.data.status === 'suspended';
    if (demotingSelf || suspendingSelf) {
      return res.status(400).json({ error: 'You cannot demote or suspend your own active admin account.' });
    }

    if (target.role === 'admin' && (parsed.data.role !== 'admin' || parsed.data.status === 'suspended')) {
      const activeAdmins = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.role, 'admin'), eq(profiles.status, 'active')));
      if (activeAdmins.length <= 1) {
        return res.status(409).json({ error: 'At least one active admin account must remain.' });
      }
    }

    const updated = await db
      .update(profiles)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(profiles.id, userId))
      .returning();

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_user_updated',
      entityType: 'profile',
      entityId: userId,
      metadata: parsed.data,
    });

    res.json({ user: updated[0] });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to update user account.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

adminConfigRouter.post('/users/:id/block', async (req: AuthRequest, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  if (userId === req.profile!.id) {
    return res.status(400).json({ error: 'You cannot block your own admin account.' });
  }
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';

  try {
    const targetRows = await db.select().from(profiles).where(eq(profiles.id, userId)).limit(1);
    if (targetRows.length === 0) return res.status(404).json({ error: 'User not found.' });
    const target = targetRows[0];
    if (target.role === 'normal_user') {
      return res.status(403).json({
        error: 'Normal user accounts are not managed in the Admin console.',
      });
    }
    if (target.role === 'admin' && getOwnerAdminEmails().has(target.email.toLowerCase())) {
      return res.status(403).json({ error: 'Owner admin accounts cannot be blocked from the console.' });
    }

    const updated = await db
      .update(profiles)
      .set({ status: 'suspended', updatedAt: new Date() })
      .where(eq(profiles.id, userId))
      .returning();

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_user_blocked',
      entityType: 'profile',
      entityId: userId,
      metadata: { reason, email: target.email, previousStatus: target.status },
    });

    res.json({ user: updated[0] });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to block user account.');
    res.status(mapped.status).json({ error: mapped.message });
  }
});

adminConfigRouter.post('/users/:id/unblock', async (req: AuthRequest, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  try {
    const targetRows = await db.select().from(profiles).where(eq(profiles.id, userId)).limit(1);
    if (targetRows.length === 0) return res.status(404).json({ error: 'User not found.' });
    if (targetRows[0].role === 'normal_user') {
      return res.status(403).json({
        error: 'Normal user accounts are not managed in the Admin console.',
      });
    }

    const updated = await db
      .update(profiles)
      .set({ status: 'active', updatedAt: new Date() })
      .where(eq(profiles.id, userId))
      .returning();
    if (updated.length === 0) return res.status(404).json({ error: 'User not found.' });

    await writeAuditLog({
      actorProfileId: req.profile!.id,
      actorEmail: req.profile!.email,
      actorRole: 'admin',
      action: 'admin_user_unblocked',
      entityType: 'profile',
      entityId: userId,
      metadata: { email: updated[0].email },
    });

    res.json({ user: updated[0] });
  } catch (error) {
    console.error('POST /api/admin/config/users/:id/unblock failed:', error);
    res.status(500).json({ error: 'Unable to unblock user account.' });
  }
});

adminConfigRouter.get('/users/:id/history', async (req, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  try {
    const [accountLogs, credentialRows] = await Promise.all([
      db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.entityType, 'profile'), eq(auditLogs.entityId, String(userId))))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50),
      db
        .select({
          lastLoginAt: localCredentials.lastLoginAt,
          createdAt: localCredentials.createdAt,
          username: localCredentials.username,
        })
        .from(localCredentials)
        .where(eq(localCredentials.profileId, userId))
        .limit(1),
    ]);

    res.json({
      history: accountLogs,
      credential: credentialRows[0] ?? null,
    });
  } catch (error) {
    console.error('GET /api/admin/config/users/:id/history failed:', error);
    res.status(500).json({ error: 'Unable to load account history.' });
  }
});
