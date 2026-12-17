import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import { managerLocationAssignments, profiles } from '../db/schema.ts';

/**
 * Merchant UPI settings for the built-in "UPI / QR Instant Pay" checkout option.
 *
 * Defaults (used whenever an admin or facility has no custom override):
 *   UPI ID: hvjadhav19@okicici
 *   QR image: the bundled default-admin-qr.jpg asset (resolved on the client)
 *
 * Custom values are stored per admin profile (owner) and per owned facility
 * (location) so customer checkout can resolve the selected facility's owner
 * settings without knowing the admin profile id.
 */
export const PLATFORM_CURRENCY = 'INR';
export const DEFAULT_MERCHANT_UPI_ID = 'hvjadhav19@okicici';

const DDL = `CREATE TABLE IF NOT EXISTS upi_payment_settings_scoped (
  scope_key TEXT PRIMARY KEY,
  owner_id INTEGER,
  merchant_upi_id TEXT NOT NULL DEFAULT '',
  qr_image_url TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`;
const OWNER_COLUMN_DDL = `ALTER TABLE upi_payment_settings_scoped ADD COLUMN IF NOT EXISTS owner_id INTEGER`;

let schemaReady = false;

export interface UpiSettingsValues {
  merchantUpiId: string;
  qrImageUrl: string;
}

export interface UpiSettingsResolution extends UpiSettingsValues {
  hasCustomUpiId: boolean;
  hasCustomQrImage: boolean;
  locationId: number | null;
  locationIds: number[];
  ownerId: number | null;
}

interface ScopedRow {
  ownerId: number | null;
  merchantUpiId: string;
  qrImageUrl: string;
}

function emptyRow(): ScopedRow {
  return { ownerId: null, merchantUpiId: '', qrImageUrl: '' };
}

function envDefaultUpiId(): string {
  const raw = (process.env.MERCHANT_UPI_ID || process.env.VITE_MERCHANT_UPI_ID || '').trim();
  return raw || DEFAULT_MERCHANT_UPI_ID;
}

export function isValidUpiId(value: string): boolean {
  return /^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$/.test(value.trim());
}

export async function ensureUpiSettingsSchema(): Promise<boolean> {
  if (schemaReady) return true;
  if (!isDatabaseConfigured()) return false;
  try {
    await db.execute(sql.raw(DDL));
    await db.execute(sql.raw(OWNER_COLUMN_DDL));
    schemaReady = true;
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown schema error';
    console.error('[Slotix DB] UPI settings schema failed:', message);
    return false;
  }
}

async function readScopedRow(scopeKey: string): Promise<ScopedRow> {
  const ready = await ensureUpiSettingsSchema();
  if (!ready) return emptyRow();
  try {
    const result = await db.execute(
      sql`SELECT owner_id, merchant_upi_id, qr_image_url FROM upi_payment_settings_scoped WHERE scope_key = ${scopeKey} LIMIT 1`
    );
    const row = result.rows[0] as
      | { owner_id?: number | null; merchant_upi_id?: string; qr_image_url?: string }
      | undefined;
    const ownerId = Number(row?.owner_id);
    return {
      ownerId: Number.isInteger(ownerId) && ownerId > 0 ? ownerId : null,
      merchantUpiId: (row?.merchant_upi_id || '').trim(),
      qrImageUrl: (row?.qr_image_url || '').trim(),
    };
  } catch (error) {
    console.error('readScopedRow failed:', error);
    return emptyRow();
  }
}

async function upsertScopedRow(
  scopeKey: string,
  values: { merchantUpiId: string; qrImageUrl: string },
  ownerId: number | null
): Promise<void> {
  await db.execute(
    sql`INSERT INTO upi_payment_settings_scoped (scope_key, owner_id, merchant_upi_id, qr_image_url, updated_at)
        VALUES (${scopeKey}, ${ownerId}, ${values.merchantUpiId}, ${values.qrImageUrl}, NOW())
        ON CONFLICT (scope_key) DO UPDATE
        SET owner_id = ${ownerId},
            merchant_upi_id = ${values.merchantUpiId},
            qr_image_url = ${values.qrImageUrl},
            updated_at = NOW()`
  );
}

async function deleteScopedRow(scopeKey: string): Promise<void> {
  await db.execute(sql`DELETE FROM upi_payment_settings_scoped WHERE scope_key = ${scopeKey}`);
}

async function pruneOwnerLocationRows(ownerId: number, keepKeys: Set<string>): Promise<void> {
  try {
    const result = await db.execute(
      sql`SELECT scope_key FROM upi_payment_settings_scoped WHERE owner_id = ${ownerId}`
    );
    for (const raw of result.rows) {
      const key = String((raw as { scope_key?: string }).scope_key ?? '');
      if (key.startsWith('location:') && !keepKeys.has(key)) {
        await deleteScopedRow(key);
      }
    }
  } catch (error) {
    console.error('pruneOwnerLocationRows failed:', error);
  }
}

/** All active facilities assigned to this profile, in stable order. */
export async function resolveAdminLocationIds(profileId: number): Promise<number[]> {
  try {
    const rows = await db
      .select({ locationId: managerLocationAssignments.locationId })
      .from(managerLocationAssignments)
      .where(
        and(
          eq(managerLocationAssignments.managerProfileId, profileId),
          eq(managerLocationAssignments.active, true)
        )
      )
      .orderBy(managerLocationAssignments.locationId);
    return rows.map((row) => row.locationId);
  } catch (error) {
    console.error('resolveAdminLocationIds failed:', error);
    return [];
  }
}

/** First active facility assigned to this profile, if any. */
export async function resolveAdminLocationId(profileId: number): Promise<number | null> {
  const ids = await resolveAdminLocationIds(profileId);
  return ids[0] ?? null;
}

/**
 * Resolves the owner admin/manager profile for a facility. Admin roles take
 * precedence over parking managers when both are assigned.
 */
export async function resolveLocationOwnerId(locationId: number): Promise<number | null> {
  try {
    const rows = await db
      .select({ profileId: managerLocationAssignments.managerProfileId, role: profiles.role })
      .from(managerLocationAssignments)
      .innerJoin(profiles, eq(managerLocationAssignments.managerProfileId, profiles.id))
      .where(
        and(
          eq(managerLocationAssignments.locationId, locationId),
          eq(managerLocationAssignments.active, true)
        )
      )
      .orderBy(managerLocationAssignments.managerProfileId)
      .limit(10);
    const adminOwner = rows.find((row) => row.role === 'admin' || row.role === 'super_admin');
    return adminOwner?.profileId ?? rows[0]?.profileId ?? null;
  } catch (error) {
    console.error('resolveLocationOwnerId failed:', error);
    return null;
  }
}

function fillDefaults(
  custom: { merchantUpiId: string; qrImageUrl: string },
  locationId: number | null,
  ownerId: number | null = null,
  locationIds: number[] = []
): UpiSettingsResolution {
  const hasCustomUpiId = Boolean(custom.merchantUpiId);
  const hasCustomQrImage = Boolean(custom.qrImageUrl);
  return {
    merchantUpiId: custom.merchantUpiId || envDefaultUpiId(),
    qrImageUrl: custom.qrImageUrl,
    hasCustomUpiId,
    hasCustomQrImage,
    locationId,
    locationIds,
    ownerId,
  };
}

/** Settings as seen by the signed-in admin/manager in the settings form. */
export async function readAdminUpiSettings(
  profileId: number,
  selectedLocationId?: number | null
): Promise<UpiSettingsResolution> {
  const ownedLocationIds = await resolveAdminLocationIds(profileId);
  const selected =
    selectedLocationId && selectedLocationId > 0 &&
    (ownedLocationIds.includes(selectedLocationId) || ownedLocationIds.length === 0)
      ? selectedLocationId
      : null;
  const locationId = selected ?? ownedLocationIds[0] ?? null;
  const locationRow = locationId ? await readScopedRow(`location:${locationId}`) : null;
  const adminRow = await readScopedRow(`admin:${profileId}`);
  const custom = {
    merchantUpiId: adminRow.merchantUpiId || locationRow?.merchantUpiId || '',
    qrImageUrl: adminRow.qrImageUrl || locationRow?.qrImageUrl || '',
  };
  const locationIds =
    ownedLocationIds.length > 0 ? ownedLocationIds : locationId ? [locationId] : [];
  return fillDefaults(custom, locationId, profileId, locationIds);
}

/**
 * Saves custom settings for an admin/owner and every facility they own.
 * Empty strings clear the override back to the platform default.
 */
export async function writeAdminUpiSettings(
  profileId: number,
  locationIdsInput: number[],
  values: Partial<UpiSettingsValues>,
  selectedLocationId?: number | null
): Promise<UpiSettingsResolution> {
  const ready = await ensureUpiSettingsSchema();
  if (!ready) {
    throw new Error('Database is unavailable. UPI settings could not be saved.');
  }

  const locationIds = Array.from(
    new Set(
      locationIdsInput.filter((id) => Number.isInteger(id) && id > 0)
    )
  );
  const adminKey = `admin:${profileId}`;
  const currentAdmin = await readScopedRow(adminKey);

  const next = {
    merchantUpiId:
      values.merchantUpiId !== undefined
        ? values.merchantUpiId.trim()
        : currentAdmin.merchantUpiId,
    qrImageUrl:
      values.qrImageUrl !== undefined ? values.qrImageUrl.trim() : currentAdmin.qrImageUrl,
  };

  const clearAll = !next.merchantUpiId && !next.qrImageUrl;
  if (clearAll) {
    await deleteScopedRow(adminKey);
    await db.execute(
      sql`DELETE FROM upi_payment_settings_scoped WHERE owner_id = ${profileId}`
    );
    for (const id of locationIds) {
      await deleteScopedRow(`location:${id}`);
    }
  } else {
    await upsertScopedRow(adminKey, next, profileId);
    for (const id of locationIds) {
      await upsertScopedRow(`location:${id}`, next, profileId);
    }
    const keep = new Set<string>([adminKey, ...locationIds.map((id) => `location:${id}`)]);
    await pruneOwnerLocationRows(profileId, keep);
  }
  return readAdminUpiSettings(profileId, selectedLocationId ?? locationIds[0] ?? null);
}

/**
 * Resolves the effective UPI settings a customer should pay to for a facility:
 * 1. facility override saved for the location (when it belongs to the owner)
 * 2. owner/admin override saved for the assigned admin profile
 * 3. any active admin override assigned to the location
 * 4. platform default (hvjadhav19@okicici + bundled default QR image)
 */
export async function readUpiSettingsForLocation(
  locationId: number | null | undefined,
  ownerIdHint?: number | null
): Promise<UpiSettingsResolution> {
  const resolvedLocationId =
    locationId && Number.isInteger(locationId) && locationId > 0 ? locationId : null;
  const hintedOwnerId =
    ownerIdHint && Number.isInteger(ownerIdHint) && ownerIdHint > 0 ? ownerIdHint : null;

  if (!resolvedLocationId) {
    if (hintedOwnerId) {
      const ownerRow = await readScopedRow(`admin:${hintedOwnerId}`);
      return fillDefaults(ownerRow, null, hintedOwnerId, []);
    }
    return fillDefaults(emptyRow(), null, null, []);
  }

  const assignmentOwnerId = await resolveLocationOwnerId(resolvedLocationId);
  const resolvedOwnerId = assignmentOwnerId ?? hintedOwnerId;
  const locationRow = await readScopedRow(`location:${resolvedLocationId}`);
  let custom = { merchantUpiId: '', qrImageUrl: '' };
  let effectiveOwnerId: number | null = resolvedOwnerId;

  // A location row tagged with a different owner is stale and must not leak.
  const locationRowMatchesOwner =
    locationRow.ownerId == null ||
    resolvedOwnerId == null ||
    locationRow.ownerId === resolvedOwnerId;
  if (locationRowMatchesOwner) {
    custom = {
      merchantUpiId: locationRow.merchantUpiId,
      qrImageUrl: locationRow.qrImageUrl,
    };
    if (locationRow.ownerId != null) effectiveOwnerId = locationRow.ownerId;
  }

  if (resolvedOwnerId) {
    const ownerRow = await readScopedRow(`admin:${resolvedOwnerId}`);
    custom = {
      merchantUpiId: custom.merchantUpiId || ownerRow.merchantUpiId,
      qrImageUrl: custom.qrImageUrl || ownerRow.qrImageUrl,
    };
    if (effectiveOwnerId == null) effectiveOwnerId = resolvedOwnerId;
  }

  if (!custom.merchantUpiId || !custom.qrImageUrl) {
    try {
      const assignedAdmins = await db
        .select({ profileId: managerLocationAssignments.managerProfileId })
        .from(managerLocationAssignments)
        .innerJoin(profiles, eq(managerLocationAssignments.managerProfileId, profiles.id))
        .where(
          and(
            eq(managerLocationAssignments.locationId, resolvedLocationId),
            eq(managerLocationAssignments.active, true),
            inArray(profiles.role, ['admin', 'super_admin'])
          )
        )
        .orderBy(managerLocationAssignments.managerProfileId)
        .limit(5);
      for (const admin of assignedAdmins) {
        const adminRow = await readScopedRow(`admin:${admin.profileId}`);
        custom = {
          merchantUpiId: custom.merchantUpiId || adminRow.merchantUpiId,
          qrImageUrl: custom.qrImageUrl || adminRow.qrImageUrl,
        };
        if (effectiveOwnerId == null && (adminRow.merchantUpiId || adminRow.qrImageUrl)) {
          effectiveOwnerId = admin.profileId;
        }
        if (custom.merchantUpiId && custom.qrImageUrl) break;
      }
    } catch (error) {
      console.error('readUpiSettingsForLocation admin lookup failed:', error);
    }
  }

  return fillDefaults(custom, resolvedLocationId, effectiveOwnerId, [resolvedLocationId]);
}

/** Legacy helper retained for callers that only need the platform fallback. */
export async function readUpiSettings(): Promise<UpiSettingsValues> {
  return { merchantUpiId: envDefaultUpiId(), qrImageUrl: '' };
}
