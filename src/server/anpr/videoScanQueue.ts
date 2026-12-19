import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { videoScanJobs } from '../../db/schema.ts';

/**
 * Supabase Storage-backed remote video scan queue.
 *
 * Files live in a PRIVATE bucket. Only this server module talks to Storage,
 * using SUPABASE_SERVICE_ROLE_KEY. The Python worker receives a short-lived
 * signed download URL from the token-protected jobs endpoint.
 */

export type VideoScanDirection = 'IN' | 'OUT';
export type VideoScanJobStatus = 'queued' | 'processing' | 'completed' | 'failed';

export interface VideoScanJobRecord {
  id: number;
  locationId: number;
  cameraId: number;
  direction: VideoScanDirection;
  originalName: string;
  storagePath: string;
  status: VideoScanJobStatus;
  errorMessage: string;
  summary: Record<string, number>;
  claimedBy: string;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

interface StorageConfig {
  url: string;
  key: string;
}

const ALLOWED_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/x-matroska',
  'video/x-msvideo',
  'video/webm',
  'video/mpeg',
  'application/octet-stream',
];
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const SIGNED_URL_TTL_SECONDS = 900;

let bucketReadyPromise: Promise<void> | null = null;

function storageConfig(): StorageConfig | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return null;
  return { url, key };
}

function storageHeaders(config: StorageConfig, extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: config.key,
    Authorization: `Bearer ${config.key}`,
    ...extra,
  };
}

export function videoUploadBucket(): string {
  return (process.env.ANPR_UPLOAD_BUCKET || 'anpr-uploads').trim() || 'anpr-uploads';
}

export function isVideoStorageConfigured(): boolean {
  return storageConfig() !== null;
}

function encodeStoragePath(storagePath: string): string {
  return storagePath
    .split('/')
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join('/');
}

/** Creates the private bucket when missing and forces public=false when present. */
async function ensurePrivateBucket(): Promise<StorageConfig> {
  const config = storageConfig();
  if (!config) throw new Error('Supabase Storage is not configured on the server.');
  const bucket = videoUploadBucket();

  const existing = await fetch(`${config.url}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
    headers: storageHeaders(config),
  });
  if (existing.ok) {
    const info = (await existing.json().catch(() => ({}))) as { public?: boolean };
    if (info.public === true) {
      const update = await fetch(`${config.url}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
        method: 'PUT',
        headers: storageHeaders(config, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          id: bucket,
          name: bucket,
          public: false,
          file_size_limit: MAX_VIDEO_BYTES,
          allowed_mime_types: ALLOWED_VIDEO_MIME_TYPES,
        }),
      });
      if (!update.ok) {
        throw new Error(`Unable to make Storage bucket ${bucket} private (HTTP ${update.status}).`);
      }
    }
    return config;
  }

  if (existing.status === 404 || existing.status === 400) {
    const created = await fetch(`${config.url}/storage/v1/bucket`, {
      method: 'POST',
      headers: storageHeaders(config, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        id: bucket,
        name: bucket,
        public: false,
        file_size_limit: MAX_VIDEO_BYTES,
        allowed_mime_types: ALLOWED_VIDEO_MIME_TYPES,
      }),
    });
    if (!created.ok && created.status !== 409) {
      const detail = await created.text().catch(() => '');
      throw new Error(`Unable to create Storage bucket ${bucket} (HTTP ${created.status}): ${detail.slice(0, 200)}`);
    }
    return config;
  }

  throw new Error(`Unable to inspect Storage bucket ${bucket} (HTTP ${existing.status}).`);
}

async function readyBucket(): Promise<StorageConfig> {
  if (!bucketReadyPromise) {
    bucketReadyPromise = ensurePrivateBucket()
      .then(() => undefined)
      .catch((error) => {
        bucketReadyPromise = null;
        throw error;
      });
  }
  await bucketReadyPromise;
  return storageConfig()!;
}

/** Builds `<location_id>/<camera_id>/<uuid>.<ext>` inside the bucket. */
export function buildVideoStoragePath(locationId: number, cameraId: number, originalName: string): string {
  const rawExt = extname(originalName || '').toLowerCase();
  const ext = /^\.(mp4|mov|mkv|avi|webm|m4v|ts|mpeg|mpg)$/.test(rawExt) ? rawExt : '.mp4';
  return `${locationId}/${cameraId}/${randomUUID()}${ext}`;
}

export function resolveVideoDirection(
  raw: unknown,
  cameraDirection?: string | null
): VideoScanDirection {
  const value = String(raw ?? '').trim().toUpperCase();
  if (value === 'IN' || value === 'ENTRY') return 'IN';
  if (value === 'OUT' || value === 'EXIT') return 'OUT';
  if (String(cameraDirection || '').toLowerCase() === 'exit') return 'OUT';
  return 'IN';
}

/** Uploads one video object with the service role. The bucket stays private. */
export async function uploadVideoToStorage(
  storagePath: string,
  buffer: Buffer,
  contentType = 'video/mp4'
): Promise<void> {
  const config = await readyBucket();
  const bucket = videoUploadBucket();
  const response = await fetch(
    `${config.url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeStoragePath(storagePath)}`,
    {
      method: 'POST',
      headers: storageHeaders(config, {
        'Content-Type': contentType || 'application/octet-stream',
        'x-upsert': 'false',
      }),
      body: new Uint8Array(buffer),
    }
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Storage upload failed (HTTP ${response.status}): ${detail.slice(0, 240)}`);
  }
}

/** Signed URL for the local worker to download one private object. */
export async function createVideoDownloadUrl(storagePath: string): Promise<string | null> {
  const config = storageConfig();
  if (!config) return null;
  const bucket = videoUploadBucket();
  try {
    const response = await fetch(
      `${config.url}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${encodeStoragePath(storagePath)}`,
      {
        method: 'POST',
        headers: storageHeaders(config, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ expiresIn: SIGNED_URL_TTL_SECONDS }),
      }
    );
    if (!response.ok) return null;
    const body = (await response.json().catch(() => ({}))) as { signedURL?: string; signedUrl?: string };
    const signed = body.signedURL || body.signedUrl || '';
    if (!signed) return null;
    if (/^https?:\/\//i.test(signed)) return signed;
    return `${config.url}/storage/v1${signed.startsWith('/') ? '' : '/'}${signed}`;
  } catch {
    return null;
  }
}

/** Removes one object after processing when cleanup is requested. */
export async function deleteVideoFromStorage(storagePath: string): Promise<void> {
  const config = storageConfig();
  if (!config) return;
  const bucket = videoUploadBucket();
  try {
    await fetch(
      `${config.url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeStoragePath(storagePath)}`,
      { method: 'DELETE', headers: storageHeaders(config) }
    );
  } catch {
    // Cleanup is best effort; the job result is already saved.
  }
}

export function parseVideoJobSummary(raw: unknown): Record<string, number> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return normalizeSummary(raw as Record<string, unknown>);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return normalizeSummary(parsed as Record<string, unknown>);
      }
    } catch {
      // Ignore malformed summary text.
    }
  }
  return {};
}

function normalizeSummary(input: Record<string, unknown>): Record<string, number> {
  const output: Record<string, number> = {};
  for (const [key, value] of Object.entries(input)) {
    const number = Number(value);
    if (Number.isFinite(number)) output[key] = Math.max(0, Math.round(number));
  }
  return output;
}

function iso(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function mapRawJob(row: Record<string, unknown>): VideoScanJobRecord {
  const direction = String(row.direction || 'IN').toUpperCase() === 'OUT' ? 'OUT' : 'IN';
  const statusRaw = String(row.status || 'queued').toLowerCase();
  const status: VideoScanJobStatus =
    statusRaw === 'processing' || statusRaw === 'completed' || statusRaw === 'failed'
      ? statusRaw
      : 'queued';
  return {
    id: Number(row.id),
    locationId: Number(row.location_id),
    cameraId: Number(row.camera_id),
    direction,
    originalName: String(row.original_name || ''),
    storagePath: String(row.storage_path || ''),
    status,
    errorMessage: String(row.error_message || ''),
    summary: parseVideoJobSummary(row.summary_json),
    claimedBy: String(row.claimed_by || ''),
    createdAt: iso(row.created_at) || new Date().toISOString(),
    startedAt: iso(row.started_at),
    completedAt: iso(row.completed_at),
  };
}

export function serializeVideoScanJob(row: typeof videoScanJobs.$inferSelect): VideoScanJobRecord {
  const direction: VideoScanDirection = String(row.direction || 'IN').toUpperCase() === 'OUT' ? 'OUT' : 'IN';
  const statusRaw = String(row.status || 'queued').toLowerCase();
  const status: VideoScanJobStatus =
    statusRaw === 'processing' || statusRaw === 'completed' || statusRaw === 'failed'
      ? statusRaw
      : 'queued';
  return {
    id: Number(row.id),
    locationId: Number(row.locationId),
    cameraId: Number(row.cameraId),
    direction,
    originalName: String(row.originalName || ''),
    storagePath: String(row.storagePath || ''),
    status,
    errorMessage: String(row.errorMessage || ''),
    summary: parseVideoJobSummary(row.summaryJson),
    claimedBy: String(row.claimedBy || ''),
    createdAt: iso(row.createdAt) || new Date().toISOString(),
    startedAt: iso(row.startedAt),
    completedAt: iso(row.completedAt),
  };
}

export async function createVideoScanJob(input: {
  locationId: number;
  cameraId: number;
  direction: VideoScanDirection;
  originalName?: string;
  storagePath: string;
}): Promise<VideoScanJobRecord> {
  const [row] = await db
    .insert(videoScanJobs)
    .values({
      locationId: input.locationId,
      cameraId: input.cameraId,
      direction: input.direction,
      originalName: (input.originalName || '').slice(0, 255),
      storagePath: input.storagePath,
      status: 'queued',
    })
    .returning();
  return serializeVideoScanJob(row);
}

/** Latest job per camera, used by Manager status badges and worker camera skip logic. */
export async function latestVideoJobsByCamera(
  cameraIds: number[]
): Promise<Map<number, VideoScanJobRecord>> {
  const result = new Map<number, VideoScanJobRecord>();
  const unique = Array.from(new Set(cameraIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (unique.length === 0) return result;
  const rows = await db
    .select()
    .from(videoScanJobs)
    .where(inArray(videoScanJobs.cameraId, unique))
    .orderBy(desc(videoScanJobs.createdAt), desc(videoScanJobs.id));
  for (const row of rows) {
    if (!result.has(row.cameraId)) result.set(row.cameraId, serializeVideoScanJob(row));
  }
  return result;
}

export async function latestVideoJobForCamera(cameraId: number): Promise<VideoScanJobRecord | null> {
  const map = await latestVideoJobsByCamera([cameraId]);
  return map.get(cameraId) ?? null;
}

/**
 * Atomically claims the oldest queued job: UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED).
 * Safe when several local workers poll at the same time.
 */
export async function claimNextVideoScanJob(
  claimedBy = 'anpr-worker'
): Promise<VideoScanJobRecord | null> {
  const claimer = (claimedBy || 'anpr-worker').trim().slice(0, 120) || 'anpr-worker';
  const result = await db.execute(sql`
    UPDATE video_scan_jobs
    SET status = 'processing',
        started_at = NOW(),
        claimed_by = ${claimer},
        error_message = ''
    WHERE id = (
      SELECT id FROM video_scan_jobs
      WHERE status = 'queued'
      ORDER BY created_at ASC, id ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING id, location_id, camera_id, direction, original_name, storage_path,
              status, error_message, summary_json, claimed_by, created_at,
              started_at, completed_at
  `);
  const rows = (result.rows ?? []) as Array<Record<string, unknown>>;
  return rows.length > 0 ? mapRawJob(rows[0]) : null;
}

export async function completeVideoScanJob(
  jobId: number,
  input: {
    status: 'completed' | 'failed';
    errorMessage?: string;
    summary?: unknown;
  }
): Promise<{ job: VideoScanJobRecord | null; updated: boolean }> {
  const summary = parseVideoJobSummary(input.summary);
  const updated = await db
    .update(videoScanJobs)
    .set({
      status: input.status,
      errorMessage: input.status === 'failed' ? (input.errorMessage || 'Scan failed.').slice(0, 1000) : '',
      summaryJson: JSON.stringify(summary),
      completedAt: new Date(),
    })
    .where(and(eq(videoScanJobs.id, jobId), eq(videoScanJobs.status, 'processing')))
    .returning();
  if (updated.length > 0) {
    return { job: serializeVideoScanJob(updated[0]), updated: true };
  }
  const existing = await db
    .select()
    .from(videoScanJobs)
    .where(eq(videoScanJobs.id, jobId))
    .limit(1);
  return {
    job: existing.length > 0 ? serializeVideoScanJob(existing[0]) : null,
    updated: false,
  };
}
