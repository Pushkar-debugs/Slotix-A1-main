import { and, eq, inArray, isNotNull, lt, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { cctvEvents, systemSettings } from '../db/schema.ts';

/**
 * Plate crop storage for the Vehicle Logbook.
 *
 * Only tiny compressed JPEG thumbnails (max width ~320 px, quality ~74) are
 * stored, in the private Supabase Storage bucket `plate-crops`. The database
 * keeps only the object path in `cctv_events.crop_image_path`.
 *
 * The service-role key is used on the server only. If Supabase Storage is not
 * configured or a call fails, every helper returns null/false and the caller
 * keeps the text log working.
 */

const DEFAULT_BUCKET = 'plate-crops';
export const LOGBOOK_ENABLED_KEY = 'logbook_crop_enabled';
export const LOGBOOK_RETENTION_KEY = 'logbook_crop_retention_days';
export const RETENTION_OPTIONS = [7, 15, 30] as const;
export const APPROX_CROP_BYTES = 16 * 1024;

interface StorageConfig {
  url: string;
  key: string;
  bucket: string;
}

function readConfig(): StorageConfig | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = (process.env.PLATE_CROPS_BUCKET || DEFAULT_BUCKET).trim() || DEFAULT_BUCKET;
  if (!url || !key) return null;
  return { url, key, bucket };
}

export function isCropStorageConfigured(): boolean {
  return readConfig() !== null;
}

function authHeaders(config: StorageConfig, extra: Record<string, string> = {}) {
  return {
    apikey: config.key,
    Authorization: `Bearer ${config.key}`,
    ...extra,
  };
}

function encodePath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join('/');
}

export interface LogbookCropSettings {
  enabled: boolean;
  retentionDays: number;
}

export async function readLogbookCropSettings(): Promise<LogbookCropSettings> {
  const defaults: LogbookCropSettings = { enabled: true, retentionDays: 15 };
  try {
    const rows = await db
      .select({ key: systemSettings.key, value: systemSettings.value })
      .from(systemSettings)
      .where(inArray(systemSettings.key, [LOGBOOK_ENABLED_KEY, LOGBOOK_RETENTION_KEY]));
    for (const row of rows) {
      if (row.key === LOGBOOK_ENABLED_KEY) {
        defaults.enabled = String(row.value).trim().toLowerCase() !== 'false';
      }
      if (row.key === LOGBOOK_RETENTION_KEY) {
        const parsed = Number.parseInt(String(row.value), 10);
        if ((RETENTION_OPTIONS as readonly number[]).includes(parsed)) {
          defaults.retentionDays = parsed;
        }
      }
    }
  } catch (error) {
    console.error(
      '[Logbook Crops] Settings read failed:',
      error instanceof Error ? error.message : 'unknown'
    );
  }
  return defaults;
}

export async function writeLogbookCropSetting(
  key: string,
  value: string,
  profileId: number | null
): Promise<void> {
  await db
    .insert(systemSettings)
    .values({
      key,
      value,
      category: 'logbook',
      description:
        key === LOGBOOK_ENABLED_KEY
          ? 'Save compressed plate crop images to the Vehicle Logbook'
          : 'Days to keep plate crop images before cleanup',
      updatedByProfileId: profileId,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value, updatedByProfileId: profileId, updatedAt: new Date() },
    });
}

export interface CropUploadInput {
  locationId: number;
  cameraId: number;
  detectedAt: Date;
}

let bucketReadyPromise: Promise<boolean> | null = null;

/**
 * Verify (and create if missing) the private `plate-crops` bucket via the
 * Supabase Storage Admin API so uploads work even before SQL 004 is executed.
 */
export async function ensurePlateCropsBucket(): Promise<boolean> {
  const config = readConfig();
  if (!config) return false;
  if (bucketReadyPromise) return bucketReadyPromise;

  bucketReadyPromise = (async () => {
    try {
      const check = await fetch(`${config.url}/storage/v1/bucket/${config.bucket}`, {
        headers: authHeaders(config),
        signal: AbortSignal.timeout(5000),
      });
      if (check.ok) return true;

      const create = await fetch(`${config.url}/storage/v1/bucket`, {
        method: 'POST',
        headers: authHeaders(config, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          id: config.bucket,
          name: config.bucket,
          public: false,
          file_size_limit: 102400,
          allowed_mime_types: ['image/jpeg', 'image/webp'],
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (create.ok || create.status === 409) return true;
      const msg = await create.text().catch(() => '');
      console.error(`[Logbook Crops] Bucket create HTTP ${create.status}: ${msg.slice(0, 160)}`);
      bucketReadyPromise = null;
      return false;
    } catch (error) {
      console.error(
        '[Logbook Crops] Bucket check error:',
        error instanceof Error ? error.message : 'unknown'
      );
      bucketReadyPromise = null;
      return false;
    }
  })();

  return bucketReadyPromise;
}

/**
 * Upload one compressed crop. Returns the Storage object path or null.
 * Path format: "<locationId>/<cameraId>-<epochMs>-<rand>.jpg".
 */
export async function uploadPlateCrop(
  buffer: Buffer,
  input: CropUploadInput
): Promise<string | null> {
  const config = readConfig();
  if (!config) return null;
  if (buffer.length === 0 || buffer.length > 100 * 1024) return null;

  const safeLocation = Math.trunc(input.locationId);
  const safeCamera = Math.trunc(input.cameraId);
  if (!Number.isFinite(safeLocation) || safeLocation <= 0) return null;
  const stamp = Number.isFinite(input.detectedAt.getTime()) ? input.detectedAt.getTime() : Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  const path = `${safeLocation}/${safeCamera}-${stamp}-${rand}.jpg`;

  await ensurePlateCropsBucket();

  const sendUpload = () =>
    fetch(`${config.url}/storage/v1/object/${config.bucket}/${encodePath(path)}`, {
      method: 'POST',
      headers: authHeaders(config, {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'private, max-age=3600',
        'x-upsert': 'false',
      }),
      body: new Uint8Array(buffer),
      signal: AbortSignal.timeout(8000),
    });

  try {
    let response = await sendUpload();
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      if (/Bucket not found|NoSuchBucket/i.test(text)) {
        bucketReadyPromise = null;
        if (await ensurePlateCropsBucket()) {
          response = await sendUpload();
        }
      }
      if (!response.ok) {
        console.error(`[Logbook Crops] Upload failed HTTP ${response.status}: ${text.slice(0, 160)}`);
        return null;
      }
    }
    return path;
  } catch (error) {
    console.error(
      '[Logbook Crops] Upload error:',
      error instanceof Error ? error.message : 'unknown'
    );
    return null;
  }
}

const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

/** Create (or reuse) a short-lived signed URL for a private crop object. */
export async function getSignedCropUrl(
  path: string,
  expiresInSeconds = 600
): Promise<string | null> {
  const config = readConfig();
  if (!config || !path) return null;
  const cached = signedUrlCache.get(path);
  if (cached && cached.expiresAt > Date.now() + 30_000) return cached.url;

  try {
    const response = await fetch(
      `${config.url}/storage/v1/object/sign/${config.bucket}/${encodePath(path)}`,
      {
        method: 'POST',
        headers: authHeaders(config, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ expiresIn: expiresInSeconds }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!response.ok) return null;
    const data = (await response.json()) as { signedURL?: string; signedUrl?: string };
    const raw = data.signedURL || data.signedUrl || '';
    if (!raw) return null;
    const url = raw.startsWith('http') ? raw : `${config.url}/storage/v1${raw.startsWith('/') ? '' : '/'}${raw}`;
    signedUrlCache.set(path, { url, expiresAt: Date.now() + expiresInSeconds * 1000 });
    if (signedUrlCache.size > 2000) signedUrlCache.clear();
    return url;
  } catch {
    return null;
  }
}

/** Delete objects from the bucket in batches of 100. Best effort. */
export async function deleteCropObjects(paths: string[]): Promise<number> {
  const uniquePaths = Array.from(
    new Set(paths.map((item) => String(item ?? '').trim()).filter(Boolean))
  );
  for (const path of uniquePaths) {
    signedUrlCache.delete(path);
  }
  const config = readConfig();
  if (!config || uniquePaths.length === 0) return 0;
  let deleted = 0;
  for (let index = 0; index < uniquePaths.length; index += 100) {
    const batch = uniquePaths.slice(index, index + 100);
    try {
      const response = await fetch(`${config.url}/storage/v1/object/${config.bucket}`, {
        method: 'DELETE',
        headers: authHeaders(config, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefixes: batch }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        if (response.status !== 404) {
          console.error(`[Logbook Crops] Delete failed HTTP ${response.status}`);
        }
        continue;
      }
      const payload = await response.json().catch(() => null);
      deleted += Array.isArray(payload) ? payload.length : batch.length;
    } catch (error) {
      console.error(
        '[Logbook Crops] Delete error:',
        error instanceof Error ? error.message : 'unknown'
      );
    }
  }
  return deleted;
}

/** Count saved crop images, optionally scoped to facility ids. */
export async function countSavedCrops(locationIds: number[] | null): Promise<number> {
  const filters = [isNotNull(cctvEvents.cropImagePath), ne(cctvEvents.cropImagePath, '')];
  if (locationIds !== null) {
    if (locationIds.length === 0) return 0;
    filters.push(inArray(cctvEvents.locationId, locationIds));
  }
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(cctvEvents)
    .where(and(...filters));
  return Number(rows[0]?.count ?? 0);
}

export interface CleanupResult {
  cutoff: string;
  expiredFound: number;
  objectsDeleted: number;
  rowsCleared: number;
}

/**
 * Delete crop objects older than the retention window and clear their
 * crop_image_path. Text log rows are kept.
 */
export async function cleanupExpiredCrops(
  retentionDays: number,
  locationIds: number[] | null
): Promise<CleanupResult> {
  const safeDays = (RETENTION_OPTIONS as readonly number[]).includes(retentionDays)
    ? retentionDays
    : 15;
  const cutoff = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000);

  const filters = [
    isNotNull(cctvEvents.cropImagePath),
    ne(cctvEvents.cropImagePath, ''),
    lt(sql`coalesce(${cctvEvents.detectedAt}, ${cctvEvents.eventTimestamp})`, cutoff),
  ];
  if (locationIds !== null) {
    if (locationIds.length === 0) {
      return { cutoff: cutoff.toISOString(), expiredFound: 0, objectsDeleted: 0, rowsCleared: 0 };
    }
    filters.push(inArray(cctvEvents.locationId, locationIds));
  }

  const expired = await db
    .select({ id: cctvEvents.id, cropImagePath: cctvEvents.cropImagePath })
    .from(cctvEvents)
    .where(and(...filters))
    .limit(5000);

  const ids = expired.map((row) => row.id);
  const paths = expired
    .map((row) => String(row.cropImagePath ?? '').trim())
    .filter((path) => path.length > 0);

  const objectsDeleted = await deleteCropObjects(paths);

  let rowsCleared = 0;
  for (let index = 0; index < ids.length; index += 500) {
    const chunk = ids.slice(index, index + 500);
    await db
      .update(cctvEvents)
      .set({ cropImagePath: '' })
      .where(inArray(cctvEvents.id, chunk));
    rowsCleared += chunk.length;
  }

  return {
    cutoff: cutoff.toISOString(),
    expiredFound: expired.length,
    objectsDeleted,
    rowsCleared,
  };
}
