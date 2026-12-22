import * as XLSX from 'xlsx';
import { apiRequest } from '../services/api';
import {
  formatElapsedDuration,
  getDetectionTimestamp,
  matchesPlateFilters,
} from './plateDetections';

export interface VehicleLogEvent {
  id: number;
  plateText?: string | null;
  eventType?: string;
  confidence?: number;
  eventTimestamp: string;
  detectedAt?: string | null;
  sessionStartedAt?: string | null;
  sessionExitTime?: string | null;
  sessionId?: number | null;
  matchedBookingRef?: string | null;
  bayRef?: string | null;
  cameraName?: string;
  sourceCameraId?: string;
  locationName?: string;
  cameraDirection?: string | null;
  vehicleType?: string | null;
  originalPlateNumber?: string | null;
  ocrReviewStatus?: string | null;
  plateCorrectedByName?: string | null;
  plateCorrectionNote?: string | null;
}

export interface VehicleLogQuery {
  q?: string;
  fromIso?: string | null;
  toIso?: string | null;
  locationId?: number | null;
  cameraId?: number | null;
  /** Optional local rows (for demo mode). When set, no network fetch is done. */
  events?: VehicleLogEvent[];
}

export interface VehicleLogRow {
  plate: string;
  vehicleType: string;
  location: string;
  camera: string;
  bay: string;
  entryIso: string | null;
  exitIso: string | null;
  status: string;
  confidence: number;
  durationSeconds: number | null;
  originalPlate: string;
  reviewStatus: string;
  correctedBy: string;
  correctionNote: string;
}

export const VEHICLE_LOG_HEADERS = [
  'Number Plate',
  'Vehicle Type / Category',
  'Facility / Location Name',
  'Camera / Gate ID',
  'Bay / Slot',
  'Entry Date',
  'Entry Time',
  'Exit Date',
  'Exit Time',
  'Time-Lapse / Total Duration',
  'Confidence Score (%)',
  'Status',
  'Original AI Plate',
  'Review Status',
  'Corrected By',
  'Correction Note',
] as const;

const MAX_ROWS = 5000;

const pad = (value: number) => String(value).padStart(2, '0');
const cleanPlate = (plate: string | null | undefined) =>
  (plate ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const safeTime = (iso: string | null | undefined): number => {
  if (!iso) return NaN;
  return new Date(iso).getTime();
};

function typeLabel(value: string | null | undefined): string {
  const key = (value ?? '').trim().toLowerCase();
  if (!key) return 'Vehicle';
  if (key === 'suv') return 'SUV';
  return key.charAt(0).toUpperCase() + key.slice(1);
}

function confidencePercent(value: number | undefined): number {
  const raw = Number(value ?? 0);
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(100, Math.round(raw <= 1 ? raw * 100 : raw)));
}

function localDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function localTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function isEntry(event: VehicleLogEvent) {
  return event.eventType === 'vehicle_entry' || event.eventType === 'entry';
}
function isExit(event: VehicleLogEvent) {
  return event.eventType === 'vehicle_exit' || event.eventType === 'exit';
}
function isPlateOnly(event: VehicleLogEvent) {
  return !isEntry(event) && !isExit(event);
}

/** Pairs entry and exit detections into clean log rows with live durations. */
export function buildVehicleLogRows(
  events: VehicleLogEvent[],
  nowMs = Date.now()
): VehicleLogRow[] {
  const sorted = [...events].sort(
    (a, b) => safeTime(getDetectionTimestamp(a)) - safeTime(getDetectionTimestamp(b))
  );
  const entries = sorted.filter(isEntry);
  const exits = sorted.filter(isExit);
  const usedExitIds = new Set<number>();

  const findExitForEntry = (entry: VehicleLogEvent): VehicleLogEvent | null => {
    const entryMs = safeTime(getDetectionTimestamp(entry));
    const plate = cleanPlate(entry.plateText);
    for (const exit of exits) {
      if (usedExitIds.has(exit.id)) continue;
      const exitMs = safeTime(getDetectionTimestamp(exit));
      if (!Number.isFinite(exitMs) || !Number.isFinite(entryMs) || exitMs < entryMs) continue;
      const sameSession =
        entry.sessionId != null && exit.sessionId != null && entry.sessionId === exit.sessionId;
      const sameBooking =
        Boolean(entry.matchedBookingRef) &&
        entry.matchedBookingRef === exit.matchedBookingRef;
      const samePlate = Boolean(plate) && plate === cleanPlate(exit.plateText);
      if (sameSession || sameBooking || samePlate) return exit;
    }
    return null;
  };

  const base = (event: VehicleLogEvent) => ({
    plate: event.plateText || '—',
    vehicleType: typeLabel(event.vehicleType),
    location: event.locationName || '—',
    camera: event.cameraName || event.sourceCameraId || '—',
    bay: event.bayRef || '—',
    confidence: confidencePercent(event.confidence),
    originalPlate: event.originalPlateNumber || '—',
    reviewStatus: event.ocrReviewStatus || 'unreviewed',
    correctedBy: event.plateCorrectedByName || '—',
    correctionNote: event.plateCorrectionNote || '—',
  });

  const rows: VehicleLogRow[] = [];

  for (const entry of entries) {
    const entryIso = getDetectionTimestamp(entry);
    const entryMs = safeTime(entryIso);
    const exitEvent = findExitForEntry(entry);
    if (exitEvent) usedExitIds.add(exitEvent.id);
    const exitIso =
      (exitEvent ? getDetectionTimestamp(exitEvent) : null) ?? entry.sessionExitTime ?? null;
    const exitMs = safeTime(exitIso);
    const hasExit = Number.isFinite(exitMs);
    const endMs = hasExit ? exitMs : nowMs;
    rows.push({
      ...base(entry),
      entryIso,
      exitIso: hasExit ? exitIso : null,
      status: hasExit ? 'Exited' : 'Parked',
      durationSeconds:
        Number.isFinite(entryMs) && Number.isFinite(endMs)
          ? Math.max(0, Math.floor((endMs - entryMs) / 1000))
          : null,
    });
  }

  for (const exit of exits) {
    if (usedExitIds.has(exit.id)) continue;
    const exitIso = getDetectionTimestamp(exit);
    const exitMs = safeTime(exitIso);
    const entryIso = exit.sessionStartedAt ?? null;
    const entryMs = safeTime(entryIso);
    rows.push({
      ...base(exit),
      entryIso,
      exitIso,
      status: 'Exited',
      durationSeconds:
        Number.isFinite(entryMs) && Number.isFinite(exitMs)
          ? Math.max(0, Math.floor((exitMs - entryMs) / 1000))
          : null,
    });
  }

  for (const event of sorted.filter(isPlateOnly)) {
    const entryIso = getDetectionTimestamp(event);
    const entryMs = safeTime(entryIso);
    rows.push({
      ...base(event),
      entryIso,
      exitIso: null,
      status: event.cameraDirection === 'entry' ? 'Entered' : 'Detected',
      durationSeconds: Number.isFinite(entryMs)
        ? Math.max(0, Math.floor((nowMs - entryMs) / 1000))
        : null,
    });
  }

  return rows.sort((a, b) => {
    const aMs = safeTime(a.entryIso ?? a.exitIso);
    const bMs = safeTime(b.entryIso ?? b.exitIso);
    return (Number.isFinite(bMs) ? bMs : 0) - (Number.isFinite(aMs) ? aMs : 0);
  });
}

/** Fetches every page of scoped events that match the active search and dates. */
export async function fetchVehicleLogs(query: VehicleLogQuery): Promise<VehicleLogEvent[]> {
  if (query.events) {
    return query.events.filter((event) =>
      matchesPlateFilters(event, {
        q: (query.q ?? '').trim(),
        fromIso: query.fromIso ?? null,
        toIso: query.toIso ?? null,
      })
    );
  }

  const collected: VehicleLogEvent[] = [];
  const limit = 200;
  let offset = 0;

  while (offset < MAX_ROWS) {
    const params = new URLSearchParams();
    params.set('limit', String(limit));
    params.set('offset', String(offset));
    if (query.q?.trim()) params.set('q', query.q.trim());
    if (query.locationId) params.set('locationId', String(query.locationId));
    if (query.cameraId) params.set('cameraId', String(query.cameraId));
    if (query.fromIso) params.set('from', query.fromIso);
    if (query.toIso) params.set('to', query.toIso);

    const res = await apiRequest<{ events: VehicleLogEvent[]; hasMore?: boolean }>(
      `/api/cctv-events?${params.toString()}`
    );
    const page = res.events ?? [];
    collected.push(...page);
    offset += page.length;
    if (!res.hasMore || page.length === 0) break;
  }

  return collected;
}

export interface ExportWorkbookResult {
  count: number;
  filename: string;
}

/** Builds a clean, filtered .xlsx workbook and triggers a browser download. */
export function exportVehicleLogsToExcel(
  events: VehicleLogEvent[],
  nowMs = Date.now()
): ExportWorkbookResult {
  const rows = buildVehicleLogRows(events, nowMs);
  if (rows.length === 0) {
    throw new Error('No vehicle logs match this date range and search.');
  }

  const data: Array<Array<string | number>> = [Array.from(VEHICLE_LOG_HEADERS)];
  for (const row of rows) {
    const hasExit = Boolean(row.exitIso);
    const activeExit = row.status === 'Parked';
    data.push([
      row.plate,
      row.vehicleType,
      row.location,
      row.camera,
      row.bay,
      localDate(row.entryIso) || '—',
      localTime(row.entryIso) || '—',
      hasExit ? localDate(row.exitIso) : activeExit ? 'Active / Parked' : '—',
      hasExit ? localTime(row.exitIso) : activeExit ? 'Active / Parked' : '—',
      row.durationSeconds != null ? formatElapsedDuration(row.durationSeconds) : '—',
      `${row.confidence}%`,
      row.status,
      row.originalPlate,
      row.reviewStatus,
      row.correctedBy,
      row.correctionNote,
    ]);
  }

  const sheet = XLSX.utils.aoa_to_sheet(data);
  sheet['!cols'] = [
    { wch: 16 },
    { wch: 20 },
    { wch: 26 },
    { wch: 20 },
    { wch: 12 },
    { wch: 12 },
    { wch: 11 },
    { wch: 16 },
    { wch: 11 },
    { wch: 24 },
    { wch: 18 },
    { wch: 13 },
    { wch: 18 },
    { wch: 14 },
    { wch: 20 },
    { wch: 24 },
  ];
  sheet['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: rows.length, c: VEHICLE_LOG_HEADERS.length - 1 },
    }),
  };

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Entry Exit Logs');
  const stamp = localDate(new Date(nowMs).toISOString());
  const filename = `slotix-vehicle-entry-exit-logs-${stamp}.xlsx`;
  XLSX.writeFile(workbook, filename, { compression: true });

  return { count: rows.length, filename };
}
