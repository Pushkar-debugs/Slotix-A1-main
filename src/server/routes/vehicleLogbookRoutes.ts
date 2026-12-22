import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { Router, type Response } from 'express';
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  cameras,
  cctvEvents,
  managerLocationAssignments,
  parkingLocations,
  parkingZones,
  profiles,
} from '../../db/schema.ts';
import { type AuthRequest, requireAuth, requireRole } from '../../middleware/auth.ts';
import { writeAuditLog } from '../audit.ts';
import { mapDatabaseError } from '../dbErrors.ts';
import {
  APPROX_CROP_BYTES,
  RETENTION_OPTIONS,
  cleanupExpiredCrops,
  countSavedCrops,
  deleteCropObjects,
  getSignedCropUrl,
  isCropStorageConfigured,
  readLogbookCropSettings,
  writeLogbookCropSetting,
  LOGBOOK_ENABLED_KEY,
  LOGBOOK_RETENTION_KEY,
} from '../plateCropStorage.ts';

export const vehicleLogbookRouter = Router();

vehicleLogbookRouter.use(requireAuth, requireRole('parking_manager', 'admin', 'super_admin'));

const PAGE_SIZE = 25;
const MAX_RAW_EVENTS = 25000;
const PRE_WINDOW_LOOKBACK_MS = 48 * 60 * 60 * 1000;
const OCR_FUZZY_WINDOW_MS = 24 * 60 * 60 * 1000;
const HIGH_CONFIDENCE = 0.9;
const LOW_CONFIDENCE = 0.75;
const NEEDS_REVIEW_CONFIDENCE = 0.8;
const PLATE_MIN_LEN = 4;
const PLATE_MAX_LEN = 12;
const CORRECTION_NOTE_MAX = 140;
const EVIDENCE_DIR = resolve(process.cwd(), 'uploads', 'anpr');
const EVIDENCE_DIR_PREFIX = EVIDENCE_DIR.endsWith(sep) ? EVIDENCE_DIR : `${EVIDENCE_DIR}${sep}`;

/**
 * Safely resolve a `plate_image_ref` inside `uploads/anpr/`, handling both `/`
 * and Windows `\` separators and optional subpaths while blocking traversal.
 */
function resolveLocalPlateFilePath(plateImageRef: string | null | undefined): string | null {
  const raw = String(plateImageRef ?? '').trim();
  if (!raw || raw.includes('\0')) return null;

  const segments = raw
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg.length > 0 && seg !== '.');
  if (segments.length === 0 || segments.some((seg) => seg === '..')) return null;

  const candidates: string[] = [resolve(EVIDENCE_DIR, ...segments)];
  if (
    segments.length > 2 &&
    segments[0].toLowerCase() === 'uploads' &&
    segments[1].toLowerCase() === 'anpr'
  ) {
    candidates.push(resolve(EVIDENCE_DIR, ...segments.slice(2)));
  }
  const leaf = segments[segments.length - 1];
  if (leaf && segments.length > 1) {
    candidates.push(join(EVIDENCE_DIR, leaf));
  }

  for (const candidate of candidates) {
    if (candidate.startsWith(EVIDENCE_DIR_PREFIX) && existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function normalizePlate(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function normalizeEventKind(raw: unknown): 'entry' | 'exit' | null {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val === 'vehicle_entry' || val === 'entry' || val === 'in') return 'entry';
  if (val === 'vehicle_exit' || val === 'exit' || val === 'out') return 'exit';
  return null;
}

const OCR_CONFUSION_PAIRS: Record<string, string[]> = {
  '0': ['O', 'D', 'Q'],
  O: ['0', 'D', 'Q'],
  D: ['0', 'O'],
  Q: ['0', 'O'],
  '1': ['I', 'L'],
  I: ['1', 'L'],
  L: ['1', 'I'],
  '2': ['Z'],
  Z: ['2'],
  '5': ['S'],
  S: ['5'],
  '8': ['B'],
  B: ['8'],
};

function isSingleOcrConfusion(a: string, b: string): boolean {
  if (a.length !== b.length || a === b || a.length < 6) return false;
  let diffs = 0;
  for (let idx = 0; idx < a.length; idx += 1) {
    if (a[idx] === b[idx]) continue;
    diffs += 1;
    if (diffs > 1) return false;
    const allowed = OCR_CONFUSION_PAIRS[a[idx]];
    if (!allowed || !allowed.includes(b[idx])) return false;
  }
  return diffs === 1;
}

function hasLocalPlateFile(plateImageRef: string | null | undefined): boolean {
  return resolveLocalPlateFilePath(plateImageRef) !== null;
}

function parseId(value: unknown): number | null {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function isGlobalScope(req: AuthRequest): boolean {
  return req.effectiveRole === 'super_admin' || req.profile?.role === 'super_admin';
}

function canEditSettings(req: AuthRequest): boolean {
  return req.effectiveRole === 'super_admin' || req.effectiveRole === 'admin';
}

function canDeleteLogbookEvents(req: AuthRequest): boolean {
  return req.effectiveRole === 'super_admin' || req.effectiveRole === 'admin';
}

/** Facility ids the caller may read. null = every facility (super admin). */
function scopeLocationIds(req: AuthRequest): number[] | null {
  if (isGlobalScope(req)) return null;
  return req.assignedLocationIds ?? [];
}

type VisitStatus = 'inside' | 'exited' | 'orphan_exit';
type LogbookView = 'paired' | 'raw';

interface EventSlice {
  id: number;
  sourceEventId: string;
  time: Date;
  confidence: number;
  cameraName: string;
  zoneName: string;
  cropPath: string;
  hasLocalCrop: boolean;
  plateText: string;
  reviewStatus: string;
  reviewNotes: string;
  originalPlateNumber: string;
  ocrReviewStatus: string;
  plateCorrectedBy: number | null;
  plateCorrectedByName: string;
  plateCorrectedAt: string | null;
  plateCorrectionNote: string;
  matchStatus: string;
  bayRef: string;
  matchedBookingRef: string;
  sessionId: number | null;
  sourceSystem: string;
}

interface RawVisit {
  locationId: number;
  locationName: string;
  locationCode: string;
  zoneName: string;
  plate: string;
  status: VisitStatus;
  entry: EventSlice | null;
  exit: EventSlice | null;
  lastMs: number;
  fuzzyMatched?: boolean;
  fuzzyNote?: string;
}

interface LogbookFilters {
  q: string;
  status: string;
  confidence: string;
  review: string;
  locationId: number | null;
  fromIso: string | null;
  toIso: string | null;
}

function confidenceValue(value: number | null | undefined): number {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return 0;
  return num > 1 ? Math.min(100, Math.round(num)) / 100 : num;
}

function eventTime(row: { eventTimestamp: Date; detectedAt: Date | null }): Date {
  return row.detectedAt ?? row.eventTimestamp;
}

function parseFilters(source: Record<string, unknown>): LogbookFilters {
  const fromRaw = source.from ? new Date(String(source.from)) : null;
  const toRaw = source.to ? new Date(String(source.to)) : null;
  return {
    q: String(source.q ?? '').trim(),
    status: String(source.status ?? 'all').trim().toLowerCase(),
    confidence: String(source.confidence ?? 'all').trim().toLowerCase(),
    review: String(source.review ?? '').trim().toLowerCase(),
    locationId: parseId(source.locationId),
    fromIso: fromRaw && !Number.isNaN(fromRaw.getTime()) ? fromRaw.toISOString() : null,
    toIso: toRaw && !Number.isNaN(toRaw.getTime()) ? toRaw.toISOString() : null,
  };
}

function readFilters(req: AuthRequest): LogbookFilters {
  return parseFilters(req.query as Record<string, unknown>);
}

async function loadOwnerLabels(): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  try {
    const rows = await db
      .select({
        locationId: managerLocationAssignments.locationId,
        fullName: profiles.fullName,
      })
      .from(managerLocationAssignments)
      .innerJoin(profiles, eq(managerLocationAssignments.managerProfileId, profiles.id))
      .where(eq(managerLocationAssignments.active, true));
    const grouped = new Map<number, string[]>();
    for (const row of rows) {
      const list = grouped.get(row.locationId) ?? [];
      if (row.fullName && !list.includes(row.fullName)) list.push(row.fullName);
      grouped.set(row.locationId, list);
    }
    for (const [locationId, names] of grouped) {
      map.set(locationId, names.join(', '));
    }
  } catch (error) {
    console.error(
      '[Vehicle Logbook API] Owner labels read failed:',
      error instanceof Error ? error.message : 'unknown'
    );
  }
  return map;
}

interface RawEventItem extends EventSlice {
  plate: string;
  eventType: string;
  locationId: number;
  locationName: string;
  locationCode: string;
  orphanExit?: boolean;
}

interface OpenInsideEntry {
  locationId: number;
  plate: string;
  entryTime: string;
}

interface LoadedLogbook {
  visits: RawVisit[];
  rawEvents: RawEventItem[];
  openInside: OpenInsideEntry[];
  summary: {
    totalVisits: number;
    inside: number;
    exited: number;
    avgStaySeconds: number | null;
    cropsSaved: number;
    needsReviewCount: number;
  };
}

function isLowConfidenceUnreviewed(slice: EventSlice | null | undefined): boolean {
  if (!slice) return false;
  const status = slice.ocrReviewStatus || 'unreviewed';
  return slice.confidence < NEEDS_REVIEW_CONFIDENCE && status === 'unreviewed';
}

function formatStayDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const two = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}h ${two(minutes)}m ${two(secs)}s` : `${two(minutes)}m ${two(secs)}s`;
}

interface RepairedVisitInfo {
  paired: boolean;
  newlyPaired?: boolean;
  status: VisitStatus;
  matchedSide: 'entry' | 'exit';
  pairedWith: 'entry' | 'exit' | null;
  entryTime: string | null;
  exitTime: string | null;
  stayDuration: string | null;
  stayDurationSeconds: number | null;
}

function findRepairedVisit(visits: RawVisit[], eventId: number): RepairedVisitInfo | null {
  const visit = visits.find((item) => item.entry?.id === eventId || item.exit?.id === eventId);
  if (!visit) return null;
  const entry = visit.entry;
  const exit = visit.exit;
  const paired = Boolean(entry && exit);
  const staySeconds =
    entry && exit
      ? Math.max(0, Math.floor((exit.time.getTime() - entry.time.getTime()) / 1000))
      : null;
  const matchedSide: 'entry' | 'exit' = visit.entry?.id === eventId ? 'entry' : 'exit';
  return {
    paired,
    status: visit.status,
    matchedSide,
    pairedWith: !paired ? null : matchedSide === 'entry' ? 'exit' : 'entry',
    entryTime: entry ? entry.time.toISOString() : null,
    exitTime: exit ? exit.time.toISOString() : null,
    stayDuration: staySeconds === null ? null : formatStayDuration(staySeconds),
    stayDurationSeconds: staySeconds,
  };
}

async function loadLogbook(
  req: AuthRequest,
  filters: LogbookFilters,
  view: LogbookView
): Promise<LoadedLogbook | { denied: true }> {
  const scope = scopeLocationIds(req);
  if (scope !== null && scope.length === 0) {
    return {
      visits: [],
      rawEvents: [],
      openInside: [],
      summary: { totalVisits: 0, inside: 0, exited: 0, avgStaySeconds: null, cropsSaved: 0, needsReviewCount: 0 },
    };
  }
  if (filters.locationId && scope !== null && !scope.includes(filters.locationId)) {
    return { denied: true };
  }

  const from = filters.fromIso ? new Date(filters.fromIso) : null;
  const to = filters.toIso ? new Date(filters.toIso) : null;
  // Look back 48h before `from` so overnight entries still pair with exits
  // inside `[from, to]`, and defer `q` search until AFTER pairing so searching
  // one camera/zone never drops the paired event from another gate/zone.
  const preFrom = from ? new Date(from.getTime() - PRE_WINDOW_LOOKBACK_MS) : null;

  const baseFilters: SQL[] = [
    inArray(sql`lower(${cctvEvents.eventType})`, [
      'vehicle_entry',
      'vehicle_exit',
      'entry',
      'exit',
      'in',
      'out',
    ]),
  ];
  if (scope !== null) baseFilters.push(inArray(cctvEvents.locationId, scope));
  if (filters.locationId) baseFilters.push(eq(cctvEvents.locationId, filters.locationId));
  if (preFrom) {
    baseFilters.push(sql`coalesce(${cctvEvents.detectedAt}, ${cctvEvents.eventTimestamp}) >= ${preFrom}`);
  }
  if (to) {
    baseFilters.push(sql`coalesce(${cctvEvents.detectedAt}, ${cctvEvents.eventTimestamp}) <= ${to}`);
  }

  const cameraJoin = sql`${cameras.id}::text = ${cctvEvents.sourceCameraId} OR ${cameras.sourceCameraId} = ${cctvEvents.sourceCameraId}`;
  const baseFrom = () =>
    db
      .select({
        id: cctvEvents.id,
        sourceEventId: cctvEvents.sourceEventId,
        locationId: cctvEvents.locationId,
        locationName: parkingLocations.name,
        locationCode: parkingLocations.code,
        zoneName: parkingZones.name,
        plateText: cctvEvents.plateText,
        eventType: cctvEvents.eventType,
        eventTimestamp: cctvEvents.eventTimestamp,
        detectedAt: cctvEvents.detectedAt,
        confidence: cctvEvents.confidence,
        cameraName: cameras.name,
        sourceCameraId: cctvEvents.sourceCameraId,
        cropImagePath: cctvEvents.cropImagePath,
        plateImageRef: cctvEvents.plateImageRef,
        reviewStatus: cctvEvents.reviewStatus,
        reviewNotes: cctvEvents.reviewNotes,
        originalPlateNumber: cctvEvents.originalPlateNumber,
        ocrReviewStatus: cctvEvents.ocrReviewStatus,
        plateCorrectedBy: cctvEvents.plateCorrectedBy,
        plateCorrectedByName: cctvEvents.plateCorrectedByName,
        plateCorrectedAt: cctvEvents.plateCorrectedAt,
        plateCorrectionNote: cctvEvents.plateCorrectionNote,
        matchStatus: cctvEvents.matchStatus,
        bayRef: cctvEvents.bayRef,
        matchedBookingRef: cctvEvents.matchedBookingRef,
        sessionId: cctvEvents.sessionId,
        sourceSystem: cctvEvents.sourceSystem,
      })
      .from(cctvEvents)
      .innerJoin(parkingLocations, eq(cctvEvents.locationId, parkingLocations.id))
      .leftJoin(cameras, cameraJoin)
      .leftJoin(parkingZones, eq(cameras.zoneId, parkingZones.id));

  const rows = await baseFrom()
    .where(and(...baseFilters))
    .orderBy(
      asc(cctvEvents.locationId),
      asc(sql`coalesce(${cctvEvents.detectedAt}, ${cctvEvents.eventTimestamp})`),
      asc(cctvEvents.id)
    )
    .limit(MAX_RAW_EVENTS);

  const toSlice = (row: (typeof rows)[number]): EventSlice => ({
    id: row.id,
    sourceEventId: String(row.sourceEventId ?? ''),
    time: eventTime(row),
    confidence: confidenceValue(row.confidence),
    cameraName: row.cameraName || row.sourceCameraId || '',
    zoneName: row.zoneName ?? '',
    cropPath: String(row.cropImagePath ?? '').trim(),
    hasLocalCrop: hasLocalPlateFile(row.plateImageRef),
    plateText: normalizePlate(row.plateText),
    reviewStatus: String(row.reviewStatus ?? 'pending'),
    reviewNotes: String(row.reviewNotes ?? ''),
    originalPlateNumber: String(row.originalPlateNumber ?? ''),
    ocrReviewStatus: String(row.ocrReviewStatus ?? 'unreviewed'),
    plateCorrectedBy: row.plateCorrectedBy ?? null,
    plateCorrectedByName: String(row.plateCorrectedByName ?? ''),
    plateCorrectedAt: row.plateCorrectedAt
      ? new Date(row.plateCorrectedAt).toISOString()
      : null,
    plateCorrectionNote: String(row.plateCorrectionNote ?? ''),
    matchStatus: String(row.matchStatus ?? ''),
    bayRef: String(row.bayRef ?? ''),
    matchedBookingRef: String(row.matchedBookingRef ?? ''),
    sessionId: row.sessionId ?? null,
    sourceSystem: String(row.sourceSystem ?? ''),
  });

  // Pair strictly by `locationId + normalizedPlate` (no zone or camera_id in key)
  // using a FIFO queue of open entries so earlier unmatched entries stay open
  // and later exits always pair with the oldest valid entry (exitTime >= entryTime).
  const openQueueByKey = new Map<string, RawVisit[]>();
  const allVisits: RawVisit[] = [];
  const rawEvents: RawEventItem[] = [];

  for (const row of rows) {
    const plate = normalizePlate(row.plateText);
    const kind = normalizeEventKind(row.eventType);
    if (!plate || !kind) continue;
    const slice = toSlice(row);
    rawEvents.push({
      ...slice,
      plate,
      eventType: kind === 'entry' ? 'vehicle_entry' : 'vehicle_exit',
      locationId: row.locationId,
      locationName: row.locationName,
      locationCode: row.locationCode,
    });
    const key = `${row.locationId}|${plate}`;

    if (kind === 'entry') {
      const visit: RawVisit = {
        locationId: row.locationId,
        locationName: row.locationName,
        locationCode: row.locationCode,
        zoneName: slice.zoneName,
        plate,
        status: 'inside',
        entry: slice,
        exit: null,
        lastMs: slice.time.getTime(),
      };
      allVisits.push(visit);
      const queue = openQueueByKey.get(key) ?? [];
      queue.push(visit);
      openQueueByKey.set(key, queue);
    } else {
      const queue = openQueueByKey.get(key);
      const exitMs = slice.time.getTime();
      const matchIdx = queue
        ? queue.findIndex((candidate) => candidate.entry && candidate.entry.time.getTime() <= exitMs)
        : -1;
      if (queue && matchIdx >= 0) {
        const [open] = queue.splice(matchIdx, 1);
        if (queue.length === 0) openQueueByKey.delete(key);
        open.exit = slice;
        open.status = 'exited';
        if (!open.zoneName && slice.zoneName) open.zoneName = slice.zoneName;
        open.lastMs = Math.max(open.lastMs, exitMs);
      } else {
        allVisits.push({
          locationId: row.locationId,
          locationName: row.locationName,
          locationCode: row.locationCode,
          zoneName: slice.zoneName,
          plate,
          status: 'orphan_exit',
          entry: null,
          exit: slice,
          lastMs: exitMs,
        });
      }
    }
  }

  // Conservative 1-character visual OCR fallback for remaining unmatched exits
  // at the same facility (only applied when there is one unambiguous open entry).
  const absorbedOrphans = new Set<RawVisit>();
  for (const orphan of allVisits) {
    if (orphan.status !== 'orphan_exit' || !orphan.exit) continue;
    const exitMs = orphan.exit.time.getTime();
    const candidates = allVisits.filter((visit) => {
      if (visit.status !== 'inside' || !visit.entry) return false;
      if (visit.locationId !== orphan.locationId) return false;
      const entryMs = visit.entry.time.getTime();
      if (exitMs < entryMs || exitMs - entryMs > OCR_FUZZY_WINDOW_MS) return false;
      return isSingleOcrConfusion(visit.plate, orphan.plate);
    });
    if (candidates.length === 1) {
      const target = candidates[0];
      target.exit = orphan.exit;
      target.status = 'exited';
      if (!target.zoneName && orphan.zoneName) target.zoneName = orphan.zoneName;
      target.lastMs = Math.max(target.lastMs, exitMs);
      target.fuzzyMatched = true;
      target.fuzzyNote = `OCR match: ${target.plate} ↔ ${orphan.plate}`;
      absorbedOrphans.add(orphan);
    }
  }
  const visits = absorbedOrphans.size > 0
    ? allVisits.filter((visit) => !absorbedOrphans.has(visit))
    : allVisits;

  const orphanExitIds = new Set<number>();
  for (const visit of visits) {
    if (visit.status === 'orphan_exit' && visit.exit) orphanExitIds.add(visit.exit.id);
  }
  for (const event of rawEvents) {
    event.orphanExit = orphanExitIds.has(event.id);
  }
  const openInside: OpenInsideEntry[] = visits
    .filter((visit) => visit.status === 'inside' && visit.entry)
    .map((visit) => ({
      locationId: visit.locationId,
      plate: visit.plate,
      entryTime: (visit.entry as EventSlice).time.toISOString(),
    }));

  // Apply date window, search query, and confidence filters AFTER pairing.
  const fromMs = from ? from.getTime() : null;
  const toMs = to ? to.getTime() : null;
  const inDateWindow = (time: Date | null | undefined): boolean => {
    if (!time) return false;
    const ms = time.getTime();
    if (fromMs !== null && ms < fromMs) return false;
    if (toMs !== null && ms > toMs) return false;
    return true;
  };

  const qLower = filters.q.toLowerCase();
  const qNorm = normalizePlate(filters.q);
  const numericQ = Number.parseInt(filters.q.replace(/^#/, ''), 10);

  const sliceMatchesQuery = (slice: EventSlice | null, plate: string, locName: string, locCode: string): boolean => {
    if (!qLower) return true;
    if (qNorm && plate.includes(qNorm)) return true;
    if (locName.toLowerCase().includes(qLower) || locCode.toLowerCase().includes(qLower)) return true;
    if (!slice) return false;
    if (slice.cameraName.toLowerCase().includes(qLower)) return true;
    if (slice.zoneName.toLowerCase().includes(qLower)) return true;
    if (slice.sourceEventId.toLowerCase().includes(qLower)) return true;
    if (Number.isInteger(numericQ) && numericQ > 0 && slice.id === numericQ) return true;
    return false;
  };

  const visitMatchesFilters = (visit: RawVisit): boolean => {
    const events = [visit.entry, visit.exit].filter((item): item is EventSlice => item !== null);
    if (events.length === 0) return false;
    if (fromMs !== null || toMs !== null) {
      if (!events.some((item) => inDateWindow(item.time))) return false;
    }
    if (qLower) {
      const matchesVisit =
        visit.zoneName.toLowerCase().includes(qLower) ||
        sliceMatchesQuery(visit.entry, visit.plate, visit.locationName, visit.locationCode) ||
        sliceMatchesQuery(visit.exit, visit.plate, visit.locationName, visit.locationCode);
      if (!matchesVisit) return false;
    }
    if (filters.confidence === 'high') return events.every((item) => item.confidence >= HIGH_CONFIDENCE);
    if (filters.confidence === 'low') return events.some((item) => item.confidence < LOW_CONFIDENCE);
    if (filters.review === 'needs') {
      return visit.status === 'orphan_exit' || events.some((item) => isLowConfidenceUnreviewed(item));
    }
    return true;
  };

  const scopedVisits = visits.filter(visitMatchesFilters);
  const totalVisits = scopedVisits.length;
  const inside = scopedVisits.filter((visit) => visit.status === 'inside').length;
  const exitedVisits = scopedVisits.filter((visit) => visit.status === 'exited' && visit.entry && visit.exit);
  const exited = totalVisits - inside;
  const avgStaySeconds =
    exitedVisits.length > 0
      ? Math.round(
          exitedVisits.reduce(
            (sum, visit) =>
              sum +
              Math.max(
                0,
                Math.floor(
                  ((visit.exit as EventSlice).time.getTime() - (visit.entry as EventSlice).time.getTime()) / 1000
                )
              ),
            0
          ) / exitedVisits.length
        )
      : null;

  const filteredRaw = rawEvents.filter((event) => {
    if ((fromMs !== null || toMs !== null) && !inDateWindow(event.time)) return false;
    if (qLower && !sliceMatchesQuery(event, event.plate, event.locationName, event.locationCode)) {
      return false;
    }
    if (filters.confidence === 'high' && event.confidence < HIGH_CONFIDENCE) return false;
    if (filters.confidence === 'low' && event.confidence >= LOW_CONFIDENCE) return false;
    if (filters.review === 'needs') {
      if (!event.orphanExit && !isLowConfidenceUnreviewed(event)) return false;
    }
    return true;
  });

  const needsReviewIds = new Set<number>();
  for (const visit of scopedVisits) {
    if (visit.status === 'orphan_exit' && visit.exit) needsReviewIds.add(visit.exit.id);
    if (isLowConfidenceUnreviewed(visit.entry) && visit.entry) needsReviewIds.add(visit.entry.id);
    if (isLowConfidenceUnreviewed(visit.exit) && visit.exit) needsReviewIds.add(visit.exit.id);
  }

  const cropsSaved =
    view === 'raw'
      ? filteredRaw.filter((event) => event.cropPath.length > 0 || event.hasLocalCrop).length
      : scopedVisits.reduce((count, visit) => {
          const entryHasCrop = visit.entry && (visit.entry.cropPath.length > 0 || visit.entry.hasLocalCrop) ? 1 : 0;
          const exitHasCrop = visit.exit && (visit.exit.cropPath.length > 0 || visit.exit.hasLocalCrop) ? 1 : 0;
          return count + entryHasCrop + exitHasCrop;
        }, 0);

  return {
    visits: scopedVisits,
    rawEvents: filteredRaw,
    openInside,
    summary: {
      totalVisits,
      inside,
      exited,
      avgStaySeconds,
      cropsSaved,
      needsReviewCount: needsReviewIds.size,
    },
  };
}

function pairedStatusFilter(visit: RawVisit, status: string): boolean {
  if (status === 'inside') return visit.status === 'inside';
  if (status === 'exited') return visit.status === 'exited';
  if (status === 'orphan_exit') return visit.status === 'orphan_exit';
  return true;
}

function rawStatusFilter(row: { eventType: string }, status: string): boolean {
  if (status === 'inside' || status === 'entry') return row.eventType === 'vehicle_entry';
  if (status === 'exited' || status === 'orphan_exit' || status === 'exit') {
    return row.eventType === 'vehicle_exit';
  }
  return true;
}

async function signedPath(path: string): Promise<string | null> {
  if (!path) return null;
  try {
    return await getSignedCropUrl(path);
  } catch {
    return null;
  }
}

function serializeSlice(slice: EventSlice, cropUrl: string | null) {
  return {
    id: slice.id,
    sourceEventId: slice.sourceEventId,
    time: slice.time.toISOString(),
    confidence: slice.confidence,
    cameraName: slice.cameraName,
    zoneName: slice.zoneName,
    cropPath: slice.cropPath,
    cropUrl,
    hasLocalCrop: slice.hasLocalCrop,
    plateText: slice.plateText,
    reviewStatus: slice.reviewStatus,
    reviewNotes: slice.reviewNotes,
    originalPlateNumber: slice.originalPlateNumber || null,
    ocrReviewStatus: slice.ocrReviewStatus || 'unreviewed',
    plateCorrectedBy: slice.plateCorrectedBy,
    plateCorrectedByName: slice.plateCorrectedByName,
    plateCorrectedAt: slice.plateCorrectedAt,
    plateCorrectionNote: slice.plateCorrectionNote,
    matchStatus: slice.matchStatus,
    bayRef: slice.bayRef,
    matchedBookingRef: slice.matchedBookingRef,
    sessionId: slice.sessionId,
    sourceSystem: slice.sourceSystem,
  };
}

/** GET /api/vehicle-logbook — paired visits or raw events, 25 per page. */
vehicleLogbookRouter.get('/', async (req: AuthRequest, res) => {
  try {
    const view: LogbookView = String(req.query.view ?? 'paired').trim().toLowerCase() === 'raw' ? 'raw' : 'paired';
    const filters = readFilters(req);
    const loaded = await loadLogbook(req, filters, view);
    if ('denied' in loaded) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const superAdmin = isGlobalScope(req);
    const owners = superAdmin ? await loadOwnerLabels() : new Map<number, string>();
    const ownerFor = (locationId: number) => (superAdmin ? owners.get(locationId) ?? '' : undefined);

    const requestedPage = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
    const pageSize = PAGE_SIZE;

    if (view === 'raw') {
      const filtered = loaded.rawEvents
        .filter((row) => rawStatusFilter(row, filters.status))
        .sort((a, b) => b.time.getTime() - a.time.getTime());
      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const page = Math.min(requestedPage, totalPages);
      const paged = filtered.slice((page - 1) * pageSize, page * pageSize);
      const events = await Promise.all(
        paged.map(async (row) => {
          const cropUrl = await signedPath(row.cropPath);
          return {
            ...serializeSlice(row, cropUrl),
            plate: row.plate,
            eventType: row.eventType,
            orphanExit: Boolean(row.orphanExit),
            locationId: row.locationId,
            locationName: row.locationName,
            locationCode: row.locationCode,
            ownerLabel: ownerFor(row.locationId),
          };
        })
      );
      return res.json({
        view,
        visits: [],
        events,
        openInside: loaded.openInside,
        summary: loaded.summary,
        page,
        pageSize,
        total,
        totalPages,
        storageConfigured: isCropStorageConfigured(),
        serverTime: new Date().toISOString(),
      });
    }

    const filtered = loaded.visits
      .filter((visit) => pairedStatusFilter(visit, filters.status))
      .sort((a, b) => b.lastMs - a.lastMs);
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

    const visits = await Promise.all(
      paged.map(async (visit) => {
        const [entryCropUrl, exitCropUrl] = await Promise.all([
          signedPath(visit.entry?.cropPath ?? ''),
          signedPath(visit.exit?.cropPath ?? ''),
        ]);
        return {
          key: `${visit.locationId}|${visit.plate}|${visit.entry?.id ?? 'x'}|${visit.exit?.id ?? 'x'}`,
          plate: visit.plate,
          status: visit.status,
          locationId: visit.locationId,
          locationName: visit.locationName,
          locationCode: visit.locationCode,
          zoneName: visit.zoneName,
          ownerLabel: ownerFor(visit.locationId),
          fuzzyMatched: Boolean(visit.fuzzyMatched),
          fuzzyNote: visit.fuzzyNote ?? '',
          entry: visit.entry ? serializeSlice(visit.entry, entryCropUrl) : null,
          exit: visit.exit ? serializeSlice(visit.exit, exitCropUrl) : null,
        };
      })
    );

    res.json({
      view,
      visits,
      events: [],
      openInside: loaded.openInside,
      summary: loaded.summary,
      page,
      pageSize,
      total,
      totalPages,
      storageConfigured: isCropStorageConfigured(),
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    console.error(
      '[Vehicle Logbook API] List failed:',
      error instanceof Error ? error.message : 'unknown'
    );
    res.status(500).json({ error: 'Unable to load the vehicle logbook.' });
  }
});

/** GET /api/vehicle-logbook/export — all filtered rows for Excel / CSV export. */
vehicleLogbookRouter.get('/export', async (req: AuthRequest, res) => {
  try {
    const view: LogbookView = String(req.query.view ?? 'paired').trim().toLowerCase() === 'raw' ? 'raw' : 'paired';
    const filters = readFilters(req);
    const loaded = await loadLogbook(req, filters, view);
    if ('denied' in loaded) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }
    const superAdmin = isGlobalScope(req);
    const owners = superAdmin ? await loadOwnerLabels() : new Map<number, string>();
    const ownerFor = (locationId: number) => (superAdmin ? owners.get(locationId) ?? '' : '');

    if (view === 'raw') {
      const events = loaded.rawEvents
        .filter((row) => rawStatusFilter(row, filters.status))
        .sort((a, b) => b.time.getTime() - a.time.getTime())
        .map((row) => ({
          ...serializeSlice(row, null),
          cropAvailable: row.cropPath.length > 0 || row.hasLocalCrop,
          plate: row.plate,
          eventType: row.eventType,
          locationId: row.locationId,
          locationName: row.locationName,
          locationCode: row.locationCode,
          ownerLabel: ownerFor(row.locationId),
        }));
      return res.json({ view, visits: [], events, total: events.length });
    }

    const visits = loaded.visits
      .filter((visit) => pairedStatusFilter(visit, filters.status))
      .sort((a, b) => b.lastMs - a.lastMs)
      .map((visit) => ({
        key: `${visit.locationId}|${visit.plate}|${visit.entry?.id ?? 'x'}|${visit.exit?.id ?? 'x'}`,
        plate: visit.plate,
        status: visit.status,
        locationId: visit.locationId,
        locationName: visit.locationName,
        locationCode: visit.locationCode,
        zoneName: visit.zoneName,
        ownerLabel: ownerFor(visit.locationId),
        entry: visit.entry ? serializeSlice(visit.entry, null) : null,
        exit: visit.exit ? serializeSlice(visit.exit, null) : null,
      }));
    res.json({ view, visits, events: [], total: visits.length });
  } catch (error) {
    console.error(
      '[Vehicle Logbook API] Export failed:',
      error instanceof Error ? error.message : 'unknown'
    );
    res.status(500).json({ error: 'Unable to export the vehicle logbook.' });
  }
});

const DELETE_CHUNK_SIZE = 200;
const MAX_BULK_DELETE_IDS = 5000;

async function resolveBulkDeleteTargets(
  req: AuthRequest,
  body: Record<string, unknown>
): Promise<
  | { denied: true }
  | {
      recordCount: number;
      eventIds: number[];
      cropCount: number;
    }
> {
  const bulkScope = String(body.scope ?? 'filtered').trim().toLowerCase() === 'exited' ? 'exited' : 'filtered';
  const view: LogbookView = String(body.view ?? 'paired').trim().toLowerCase() === 'raw' ? 'raw' : 'paired';
  const filters = parseFilters(body);
  const loaded = await loadLogbook(req, filters, view);
  if ('denied' in loaded) return { denied: true };

  if (view === 'raw') {
    const matched = loaded.rawEvents.filter((row) =>
      bulkScope === 'exited' ? row.eventType === 'vehicle_exit' : rawStatusFilter(row, filters.status)
    );
    const eventIds = Array.from(new Set(matched.map((row) => row.id)));
    const cropCount = matched.filter((row) => row.cropPath.length > 0 || row.hasLocalCrop).length;
    return { recordCount: matched.length, eventIds, cropCount };
  }

  const matched = loaded.visits.filter((visit) =>
    bulkScope === 'exited' ? visit.status === 'exited' : pairedStatusFilter(visit, filters.status)
  );
  const eventIds: number[] = [];
  const seenIds = new Set<number>();
  let cropCount = 0;
  for (const visit of matched) {
    for (const slice of [visit.entry, visit.exit]) {
      if (!slice) continue;
      if (!seenIds.has(slice.id)) {
        seenIds.add(slice.id);
        eventIds.push(slice.id);
      }
      if (slice.cropPath.length > 0 || slice.hasLocalCrop) {
        cropCount += 1;
      }
    }
  }
  return { recordCount: matched.length, eventIds, cropCount };
}

/**
 * Delete one or more scoped logbook event rows (`cctv_events`) inside a DB
 * transaction (in chunks of 200) and best-effort remove their `plate-crops`
 * Storage objects. Never touches `cameras` or other configuration tables.
 */
async function deleteScopedLogbookEvents(req: AuthRequest, res: Response, rawIds: unknown[]) {
  if (!canDeleteLogbookEvents(req)) {
    return res.status(403).json({ error: 'Only administrators can delete vehicle logs.' });
  }
  const ids: number[] = [];
  for (const value of rawIds) {
    const parsed = parseId(value);
    if (parsed !== null && !ids.includes(parsed)) ids.push(parsed);
  }
  if (ids.length === 0) {
    return res.status(400).json({ error: 'Select at least one logbook record to delete.' });
  }
  if (ids.length > MAX_BULK_DELETE_IDS) {
    return res.status(400).json({
      error: `Too many records in one delete request (max ${MAX_BULK_DELETE_IDS}). Narrow your date or facility filter.`,
    });
  }

  const scope = scopeLocationIds(req);
  if (scope !== null && scope.length === 0) {
    return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
  }

  try {
    const existing: Array<{ id: number; locationId: number; cropImagePath: string | null }> = [];
    for (let i = 0; i < ids.length; i += DELETE_CHUNK_SIZE) {
      const chunk = ids.slice(i, i + DELETE_CHUNK_SIZE);
      const rows = await db
        .select({
          id: cctvEvents.id,
          locationId: cctvEvents.locationId,
          cropImagePath: cctvEvents.cropImagePath,
        })
        .from(cctvEvents)
        .where(inArray(cctvEvents.id, chunk));
      existing.push(...rows);
    }

    if (existing.length === 0) {
      return res.status(404).json({ error: 'Logbook record not found.' });
    }

    if (scope !== null && existing.some((row) => !scope.includes(row.locationId))) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const targetIds = existing.map((row) => row.id);
    const deletedRows = await db.transaction(async (tx) => {
      const removed: Array<{ id: number; locationId: number; cropImagePath: string | null }> = [];
      for (let i = 0; i < targetIds.length; i += DELETE_CHUNK_SIZE) {
        const chunk = targetIds.slice(i, i + DELETE_CHUNK_SIZE);
        const deleteWhere =
          scope !== null
            ? and(inArray(cctvEvents.id, chunk), inArray(cctvEvents.locationId, scope))
            : inArray(cctvEvents.id, chunk);
        const rows = await tx
          .delete(cctvEvents)
          .where(deleteWhere)
          .returning({
            id: cctvEvents.id,
            locationId: cctvEvents.locationId,
            cropImagePath: cctvEvents.cropImagePath,
          });
        removed.push(...rows);
      }
      return removed;
    });

    if (deletedRows.length === 0) {
      return res.status(404).json({ error: 'Logbook record not found.' });
    }

    const deletedIds = deletedRows.map((row) => row.id);
    const deletedCropPaths = Array.from(
      new Set(
        deletedRows
          .map((row) => String(row.cropImagePath ?? '').trim())
          .filter((path) => path.length > 0)
      )
    );
    const objectsDeleted = await deleteCropObjects(deletedCropPaths);

    await writeAuditLog({
      actorProfileId: req.profile?.id ?? null,
      actorEmail: req.profile?.email ?? '',
      actorRole: req.effectiveRole ?? 'admin',
      action: 'logbook_events_deleted',
      entityType: 'cctv_event',
      entityId: deletedIds.slice(0, 50).join(','),
      metadata: {
        deletedCount: deletedIds.length,
        deletedIds: deletedIds.slice(0, 200),
        locationIds: Array.from(new Set(deletedRows.map((row) => row.locationId))),
        cropCount: deletedCropPaths.length,
        objectsDeleted,
      },
    });

    return res.json({ ok: true, deletedIds, deletedCropPaths, objectsDeleted });
  } catch (error) {
    const mapped = mapDatabaseError(error, 'Unable to delete logbook record.');
    console.error('[Vehicle Logbook API] Delete failed:', mapped.pgCode || mapped.message);
    return res.status(mapped.status).json({ error: mapped.message });
  }
}

/** GET /api/vehicle-logbook/events/:id/crop — scoped local or Storage crop image. */
vehicleLogbookRouter.get('/events/:id/crop', async (req: AuthRequest, res) => {
  const eventId = parseId(req.params.id);
  if (!eventId) return res.status(400).json({ error: 'Invalid event ID.' });

  try {
    const rows = await db
      .select({
        locationId: cctvEvents.locationId,
        plateImageRef: cctvEvents.plateImageRef,
        cropImagePath: cctvEvents.cropImagePath,
      })
      .from(cctvEvents)
      .where(eq(cctvEvents.id, eventId))
      .limit(1);
    const event = rows[0];
    if (!event) return res.status(404).json({ error: 'Event not found.' });

    const scope = scopeLocationIds(req);
    if (scope !== null && !scope.includes(event.locationId)) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const filePath = resolveLocalPlateFilePath(event.plateImageRef);
    if (filePath) {
      res.setHeader('Cache-Control', 'private, max-age=600');
      return res.sendFile(filePath);
    }

    const cropPath = String(event.cropImagePath ?? '').trim();
    if (cropPath) {
      const signed = await getSignedCropUrl(cropPath);
      if (signed) {
        const upstream = await fetch(signed, { signal: AbortSignal.timeout(8000) });
        if (upstream.ok) {
          const contentType = upstream.headers.get('content-type') || 'image/jpeg';
          const buf = Buffer.from(await upstream.arrayBuffer());
          res.setHeader('Content-Type', contentType);
          res.setHeader('Cache-Control', 'private, max-age=600');
          return res.send(buf);
        }
      }
    }

    return res.status(404).json({ error: 'Crop image file is no longer available.' });
  } catch (error) {
    console.error(
      '[Vehicle Logbook API] Local crop read failed:',
      error instanceof Error ? error.message : 'unknown'
    );
    return res.status(500).json({ error: 'Unable to load crop image.' });
  }
});

/** POST /api/vehicle-logbook/bulk-preview — count matching rows & crops before confirming bulk delete. Admin / Super Admin only. */
vehicleLogbookRouter.post('/bulk-preview', async (req: AuthRequest, res) => {
  if (!canDeleteLogbookEvents(req)) {
    return res.status(403).json({ error: 'Only administrators can delete vehicle logs.' });
  }
  try {
    const preview = await resolveBulkDeleteTargets(req, (req.body ?? {}) as Record<string, unknown>);
    if ('denied' in preview) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }
    return res.json(preview);
  } catch (error) {
    console.error(
      '[Vehicle Logbook API] Bulk preview failed:',
      error instanceof Error ? error.message : 'unknown'
    );
    return res.status(500).json({ error: 'Unable to calculate matching logbook records.' });
  }
});

/** POST /api/vehicle-logbook/delete — delete paired visit IDs, raw event IDs, or scoped filter matches. Admin / Super Admin only. */
vehicleLogbookRouter.post('/delete', async (req: AuthRequest, res) => {
  if (!canDeleteLogbookEvents(req)) {
    return res.status(403).json({ error: 'Only administrators can delete vehicle logs.' });
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (body.scope === 'filtered' || body.scope === 'exited') {
    try {
      const target = await resolveBulkDeleteTargets(req, body);
      if ('denied' in target) {
        return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
      }
      if (target.eventIds.length === 0) {
        return res.status(404).json({ error: 'No matching logbook records to delete.' });
      }
      return deleteScopedLogbookEvents(req, res, target.eventIds);
    } catch (error) {
      console.error(
        '[Vehicle Logbook API] Scoped bulk delete failed:',
        error instanceof Error ? error.message : 'unknown'
      );
      return res.status(500).json({ error: 'Unable to resolve logbook records for deletion.' });
    }
  }
  const rawIds = Array.isArray(body.ids) ? body.ids : [];
  return deleteScopedLogbookEvents(req, res, rawIds);
});

/** DELETE /api/vehicle-logbook/events/:id — delete one single raw event row. Admin / Super Admin only. */
vehicleLogbookRouter.delete('/events/:id', async (req: AuthRequest, res) => {
  if (!canDeleteLogbookEvents(req)) {
    return res.status(403).json({ error: 'Only administrators can delete vehicle logs.' });
  }
  return deleteScopedLogbookEvents(req, res, [req.params.id]);
});

/**
 * PATCH /api/vehicle-logbook/events/:id/plate — Human-in-the-loop OCR plate fix.
 *
 * Modes:
 *  - `correct`: normalizes and stores a corrected plate. On the first edit the
 *    raw AI plate is preserved in `original_plate_number` (never overwritten).
 *  - `verify`: marks a low-confidence scan as verified without changing the plate.
 *
 * The AI confidence score is never modified. `super_admin`, scoped `admin` and
 * scoped `parking_manager` may edit only within their authorized facilities.
 */
vehicleLogbookRouter.patch('/events/:id/plate', async (req: AuthRequest, res) => {
  const eventId = parseId(req.params.id);
  if (!eventId) return res.status(400).json({ error: 'Invalid event ID.' });

  const role = req.effectiveRole ?? req.profile?.role;
  if (role !== 'super_admin' && role !== 'admin' && role !== 'parking_manager') {
    return res.status(403).json({ error: 'You do not have permission to review OCR plates.' });
  }

  const mode = String(req.body?.mode ?? 'correct').trim().toLowerCase();
  if (mode !== 'correct' && mode !== 'verify') {
    return res.status(400).json({ error: "Mode must be 'correct' or 'verify'." });
  }
  const note = String(req.body?.note ?? '').trim().slice(0, CORRECTION_NOTE_MAX);
  let nextPlate = '';
  if (mode === 'correct') {
    nextPlate = normalizePlate(req.body?.plateNumber);
    if (nextPlate.length < PLATE_MIN_LEN || nextPlate.length > PLATE_MAX_LEN) {
      return res.status(400).json({
        error: `Plate must contain ${PLATE_MIN_LEN} to ${PLATE_MAX_LEN} letters or digits.`,
      });
    }
  }

  try {
    const existingRows = await db
      .select({
        id: cctvEvents.id,
        locationId: cctvEvents.locationId,
        plateText: cctvEvents.plateText,
        confidence: cctvEvents.confidence,
        originalPlateNumber: cctvEvents.originalPlateNumber,
        ocrReviewStatus: cctvEvents.ocrReviewStatus,
      })
      .from(cctvEvents)
      .where(eq(cctvEvents.id, eventId))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) return res.status(404).json({ error: 'Event not found.' });

    const scope = scopeLocationIds(req);
    if (scope !== null && !scope.includes(existing.locationId)) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    const scopedFilters: LogbookFilters = parseFilters({ locationId: String(existing.locationId) });
    const beforeLoaded = await loadLogbook(req, scopedFilters, 'paired');
    const beforeVisit = 'denied' in beforeLoaded ? null : findRepairedVisit(beforeLoaded.visits, eventId);

    const actor = req.profile;
    const updated = await db.transaction(async (tx) => {
      const currentRows = await tx
        .select({
          id: cctvEvents.id,
          plateText: cctvEvents.plateText,
          originalPlateNumber: cctvEvents.originalPlateNumber,
        })
        .from(cctvEvents)
        .where(eq(cctvEvents.id, eventId))
        .limit(1);
      const current = currentRows[0];
      if (!current) return null;

      const currentPlate = normalizePlate(current.plateText);
      const nextValues: Record<string, unknown> = {
        ocrReviewStatus: mode === 'correct' ? 'corrected' : 'verified',
        plateCorrectedBy: actor?.id ?? null,
        plateCorrectedByName: actor?.fullName || actor?.email || '',
        plateCorrectedAt: new Date(),
        plateCorrectionNote: note,
      };
      if (mode === 'correct') {
        nextValues.plateText = nextPlate;
        if (!current.originalPlateNumber && nextPlate !== currentPlate) {
          nextValues.originalPlateNumber = String(current.plateText ?? '');
        }
      }
      const rows = await tx
        .update(cctvEvents)
        .set(nextValues)
        .where(eq(cctvEvents.id, eventId))
        .returning();
      return rows[0] ?? null;
    });

    if (!updated) return res.status(404).json({ error: 'Event not found.' });

    const afterLoaded = await loadLogbook(req, scopedFilters, 'paired');
    const afterVisit = 'denied' in afterLoaded ? null : findRepairedVisit(afterLoaded.visits, eventId);
    const pairedNow = Boolean(afterVisit?.paired);
    const pairedBefore = Boolean(beforeVisit?.paired);
    const repairedVisit: RepairedVisitInfo = afterVisit
      ? { ...afterVisit, newlyPaired: pairedNow && !pairedBefore }
      : {
          paired: false,
          newlyPaired: false,
          status: 'orphan_exit',
          matchedSide: 'exit',
          pairedWith: null,
          entryTime: null,
          exitTime: null,
          stayDuration: null,
          stayDurationSeconds: null,
        };
    const needsReviewCount = 'denied' in afterLoaded ? 0 : afterLoaded.summary.needsReviewCount;
    const updatedPlate = normalizePlate(updated.plateText);

    await writeAuditLog({
      actorProfileId: actor?.id ?? null,
      actorEmail: actor?.email ?? '',
      actorRole: req.effectiveRole ?? 'parking_manager',
      action: mode === 'correct' ? 'logbook_plate_corrected' : 'logbook_plate_verified',
      entityType: 'cctv_event',
      entityId: String(eventId),
      metadata: {
        locationId: existing.locationId,
        previousPlate: normalizePlate(existing.plateText),
        newPlate: mode === 'correct' ? nextPlate : normalizePlate(existing.plateText),
        originalPlateNumber: updated.originalPlateNumber ?? '',
        ocrReviewStatus: updated.ocrReviewStatus ?? '',
        note,
        confidence: confidenceValue(updated.confidence),
        newlyPaired: repairedVisit.newlyPaired,
        paired: repairedVisit.paired,
      },
    });

    return res.json({
      ok: true,
      event: {
        id: updated.id,
        plate: updatedPlate,
        plateText: updatedPlate,
        confidence: confidenceValue(updated.confidence),
        reviewStatus: updated.reviewStatus,
        reviewNotes: updated.reviewNotes ?? '',
        originalPlateNumber: updated.originalPlateNumber ?? null,
        ocrReviewStatus: updated.ocrReviewStatus ?? 'unreviewed',
        plateCorrectedBy: updated.plateCorrectedBy ?? null,
        plateCorrectedByName: updated.plateCorrectedByName ?? '',
        plateCorrectedAt: updated.plateCorrectedAt
          ? new Date(updated.plateCorrectedAt).toISOString()
          : null,
        plateCorrectionNote: updated.plateCorrectionNote ?? '',
      },
      repairedVisit,
      needsReviewCount,
    });
  } catch (error) {
    console.error(
      '[Vehicle Logbook API] Plate review failed:',
      error instanceof Error ? error.message : 'unknown'
    );
    return res.status(500).json({ error: 'Unable to update this OCR plate read.' });
  }
});

/** PATCH /api/vehicle-logbook/events/:id/flag — report a wrong plate read. */
vehicleLogbookRouter.patch('/events/:id/flag', async (req: AuthRequest, res) => {
  const eventId = parseId(req.params.id);
  if (!eventId) return res.status(400).json({ error: 'Invalid event ID.' });
  const note = String(req.body?.note ?? '').trim().slice(0, 300);

  try {
    const rows = await db
      .select({ locationId: cctvEvents.locationId })
      .from(cctvEvents)
      .where(eq(cctvEvents.id, eventId))
      .limit(1);
    if (rows.length === 0) return res.status(404).json({ error: 'Event not found.' });
    const scope = scopeLocationIds(req);
    if (scope !== null && !scope.includes(rows[0].locationId)) {
      return res.status(403).json({ error: 'Access denied for unassigned parking facility.' });
    }

    await db
      .update(cctvEvents)
      .set({
        reviewStatus: 'escalated',
        reviewNotes:
          note.length > 0 ? `Wrong read flagged: ${note}` : 'Wrong read flagged from Vehicle Logbook',
        reviewedByProfileId: req.profile?.id ?? null,
      })
      .where(eq(cctvEvents.id, eventId));

    res.json({ ok: true });
  } catch (error) {
    console.error(
      '[Vehicle Logbook API] Flag failed:',
      error instanceof Error ? error.message : 'unknown'
    );
    res.status(500).json({ error: 'Unable to flag this read.' });
  }
});

/** GET /api/vehicle-logbook/settings — crop storage settings and usage. */
vehicleLogbookRouter.get('/settings', async (req: AuthRequest, res) => {
  try {
    const settings = await readLogbookCropSettings();
    const scope = scopeLocationIds(req);
    const savedCrops = await countSavedCrops(scope);
    res.json({
      enabled: settings.enabled,
      retentionDays: settings.retentionDays,
      retentionOptions: RETENTION_OPTIONS,
      savedCrops,
      approxBytes: savedCrops * APPROX_CROP_BYTES,
      storageConfigured: isCropStorageConfigured(),
      canEdit: canEditSettings(req),
      bucket: process.env.PLATE_CROPS_BUCKET || 'plate-crops',
    });
  } catch (error) {
    console.error(
      '[Vehicle Logbook API] Settings read failed:',
      error instanceof Error ? error.message : 'unknown'
    );
    res.status(500).json({ error: 'Unable to load logbook storage settings.' });
  }
});

/** PATCH /api/vehicle-logbook/settings — Admin / Super Admin only. */
vehicleLogbookRouter.patch('/settings', async (req: AuthRequest, res) => {
  if (!canEditSettings(req)) {
    return res.status(403).json({ error: 'Only Admin and Super Admin can change crop storage settings.' });
  }
  try {
    const nextEnabled = req.body?.enabled;
    const nextRetention = req.body?.retentionDays;

    if (typeof nextEnabled === 'boolean') {
      await writeLogbookCropSetting(
        LOGBOOK_ENABLED_KEY,
        nextEnabled ? 'true' : 'false',
        req.profile?.id ?? null
      );
    }
    if (nextRetention !== undefined) {
      const parsed = Number.parseInt(String(nextRetention), 10);
      if (!(RETENTION_OPTIONS as readonly number[]).includes(parsed)) {
        return res.status(400).json({ error: 'Retention must be 7, 15 or 30 days.' });
      }
      await writeLogbookCropSetting(
        LOGBOOK_RETENTION_KEY,
        String(parsed),
        req.profile?.id ?? null
      );
    }

    await writeAuditLog({
      actorProfileId: req.profile?.id ?? null,
      actorEmail: req.profile?.email ?? '',
      actorRole: req.effectiveRole ?? 'admin',
      action: 'logbook_crop_settings_updated',
      entityType: 'system_setting',
      entityId: 'logbook_crops',
      metadata: {
        enabled: typeof nextEnabled === 'boolean' ? nextEnabled : undefined,
        retentionDays: nextRetention,
      },
    });

    const settings = await readLogbookCropSettings();
    res.json({ enabled: settings.enabled, retentionDays: settings.retentionDays });
  } catch (error) {
    console.error(
      '[Vehicle Logbook API] Settings update failed:',
      error instanceof Error ? error.message : 'unknown'
    );
    res.status(500).json({ error: 'Unable to save logbook storage settings.' });
  }
});

/** POST /api/vehicle-logbook/cleanup — delete expired crop files. Admin / Super Admin only. */
vehicleLogbookRouter.post('/cleanup', async (req: AuthRequest, res) => {
  if (!canEditSettings(req)) {
    return res.status(403).json({ error: 'Only Admin and Super Admin can clean up expired crops.' });
  }
  try {
    const settings = await readLogbookCropSettings();
    const requested = req.body?.retentionDays;
    const parsed = Number.parseInt(String(requested ?? settings.retentionDays), 10);
    const retentionDays = (RETENTION_OPTIONS as readonly number[]).includes(parsed)
      ? parsed
      : settings.retentionDays;

    // Admin cleanup is limited to the admin's own facilities. Super Admin can clean all.
    const result = await cleanupExpiredCrops(retentionDays, scopeLocationIds(req));

    await writeAuditLog({
      actorProfileId: req.profile?.id ?? null,
      actorEmail: req.profile?.email ?? '',
      actorRole: req.effectiveRole ?? 'admin',
      action: 'logbook_crops_cleaned',
      entityType: 'system_setting',
      entityId: 'logbook_crops',
      metadata: { ...result, retentionDays },
    });

    res.json({ ...result, retentionDays });
  } catch (error) {
    console.error(
      '[Vehicle Logbook API] Cleanup failed:',
      error instanceof Error ? error.message : 'unknown'
    );
    res.status(500).json({ error: 'Unable to clean up expired crops.' });
  }
});
