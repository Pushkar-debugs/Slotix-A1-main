import { eq, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import { parkingSettings } from '../db/schema.ts';

/**
 * Additive schema for manual parking configuration.
 *
 * The same DDL also ships in src/server/featureSchema.ts (applied at startup).
 * This module applies it lazily before the first settings read/write, so an
 * Admin who saves before the next server restart still gets a working save
 * instead of a silent failure.
 */
const DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS parking_settings (
     id SERIAL PRIMARY KEY,
     location_id INTEGER NOT NULL UNIQUE REFERENCES parking_locations(id) ON DELETE CASCADE,
     contact_phone TEXT NOT NULL DEFAULT '',
     total_capacity INTEGER NOT NULL DEFAULT 0,
     base_hourly_rate_cents INTEGER NOT NULL DEFAULT 0,
     currency TEXT NOT NULL DEFAULT 'INR',
     grace_minutes INTEGER NOT NULL DEFAULT 10,
     overstay_penalty_cents INTEGER NOT NULL DEFAULT 0,
     advance_window_hours INTEGER NOT NULL DEFAULT 24,
     advance_window_unit TEXT NOT NULL DEFAULT 'hours',
     min_booking_minutes INTEGER NOT NULL DEFAULT 30,
     allow_walkin BOOLEAN NOT NULL DEFAULT TRUE,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `ALTER TABLE parking_zones ADD COLUMN IF NOT EXISTS capacity INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE parking_zones ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open'`,
  `ALTER TABLE facility_closures ADD COLUMN IF NOT EXISTS zone_id INTEGER REFERENCES parking_zones(id) ON DELETE CASCADE`,
];

let schemaReady = false;

export async function ensureParkingConfigSchema(): Promise<boolean> {
  if (schemaReady) return true;
  if (!isDatabaseConfigured()) return false;
  try {
    for (const statement of DDL) {
      await db.execute(sql.raw(statement));
    }
    schemaReady = true;
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown schema error';
    console.error('[Slotix DB] Parking configuration schema failed:', message);
    return false;
  }
}

export interface ParkingSettingsValues {
  contactPhone: string;
  totalCapacity: number;
  baseHourlyRateCents: number;
  currency: string;
  graceMinutes: number;
  overstayPenaltyCents: number;
  advanceWindowHours: number;
  advanceWindowUnit: 'hours' | 'days';
  minBookingMinutes: number;
  allowWalkin: boolean;
}

export const DEFAULT_PARKING_SETTINGS: ParkingSettingsValues = {
  contactPhone: '',
  totalCapacity: 0,
  baseHourlyRateCents: 0,
  currency: 'INR',
  graceMinutes: 10,
  overstayPenaltyCents: 0,
  advanceWindowHours: 24,
  advanceWindowUnit: 'hours',
  minBookingMinutes: 30,
  allowWalkin: true,
};

type SettingsRow = typeof parkingSettings.$inferSelect;

function mapRow(row: SettingsRow): ParkingSettingsValues {
  return {
    contactPhone: row.contactPhone ?? '',
    totalCapacity: row.totalCapacity ?? 0,
    baseHourlyRateCents: row.baseHourlyRateCents ?? 0,
    currency: row.currency || 'INR',
    graceMinutes: row.graceMinutes ?? 0,
    overstayPenaltyCents: row.overstayPenaltyCents ?? 0,
    advanceWindowHours: row.advanceWindowHours ?? 24,
    advanceWindowUnit: row.advanceWindowUnit === 'days' ? 'days' : 'hours',
    minBookingMinutes: row.minBookingMinutes ?? 0,
    allowWalkin: row.allowWalkin ?? true,
  };
}

export async function readParkingSettings(locationId: number): Promise<ParkingSettingsValues> {
  await ensureParkingConfigSchema();
  try {
    const rows = await db
      .select()
      .from(parkingSettings)
      .where(eq(parkingSettings.locationId, locationId))
      .limit(1);
    if (rows.length === 0) return { ...DEFAULT_PARKING_SETTINGS };
    return mapRow(rows[0]);
  } catch (error) {
    console.error('readParkingSettings failed:', error);
    return { ...DEFAULT_PARKING_SETTINGS };
  }
}

export async function readAllParkingSettings(): Promise<Map<number, ParkingSettingsValues>> {
  await ensureParkingConfigSchema();
  try {
    const rows = await db.select().from(parkingSettings);
    return new Map(rows.map((row) => [row.locationId, mapRow(row)]));
  } catch (error) {
    console.error('readAllParkingSettings failed:', error);
    return new Map();
  }
}

export async function upsertParkingSettings(
  locationId: number,
  values: Partial<ParkingSettingsValues>
): Promise<ParkingSettingsValues> {
  await ensureParkingConfigSchema();
  const merged: ParkingSettingsValues = { ...DEFAULT_PARKING_SETTINGS, ...values };
  await db
    .insert(parkingSettings)
    .values({ locationId, ...merged })
    .onConflictDoUpdate({
      target: parkingSettings.locationId,
      set: { ...merged, updatedAt: new Date() },
    });
  return merged;
}
