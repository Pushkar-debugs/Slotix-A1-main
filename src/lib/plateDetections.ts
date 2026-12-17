export type PlateRangeKey = 'all' | 'today' | '6h' | '24h';

/** Minimal detection shape accepted by the shared filter and time-lapse helpers. */
export interface PlateDetectionLike {
  eventTimestamp: string;
  eventType?: string;
  detectedAt?: string | null;
  elapsedSeconds?: number;
  sessionElapsedSeconds?: number | null;
  sessionStartedAt?: string | null;
  plateText?: string | null;
  cameraName?: string;
  sourceCameraId?: string;
  locationName?: string;
  bayRef?: string | null;
  matchedBookingRef?: string | null;
}

export interface PlateQueryState {
  q: string;
  range: PlateRangeKey;
  /** Local datetime-local input value (YYYY-MM-DDTHH:mm). */
  from: string;
  /** Local datetime-local input value (YYYY-MM-DDTHH:mm). */
  to: string;
}

export interface PlateFilterBounds {
  q: string;
  fromIso: string | null;
  toIso: string | null;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** Convert a local datetime-local value to an ISO UTC string. */
export function localInputToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Convert an ISO timestamp to a local datetime-local input value. */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Resolve quick range chips + explicit From/To values into UTC bounds.
 * Explicit From/To always win over the chip when both are present.
 */
export function resolvePlateBounds(state: PlateQueryState, nowMs = Date.now()): PlateFilterBounds {
  let fromIso = localInputToIso(state.from);
  let toIso = localInputToIso(state.to);

  if (!fromIso && state.range !== 'all') {
    const now = new Date(nowMs);
    if (state.range === 'today') {
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      fromIso = start.toISOString();
      if (!toIso) toIso = new Date(nowMs).toISOString();
    } else if (state.range === '6h') {
      fromIso = new Date(nowMs - 6 * 60 * 60 * 1000).toISOString();
      if (!toIso) toIso = new Date(nowMs).toISOString();
    } else if (state.range === '24h') {
      fromIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
      if (!toIso) toIso = new Date(nowMs).toISOString();
    }
  }

  return { q: state.q.trim(), fromIso, toIso };
}

/** Build API query params for /api/cctv-events from the active filters. */
export function plateQueryParams(bounds: PlateFilterBounds): string {
  const params = new URLSearchParams();
  if (bounds.q) params.set('q', bounds.q);
  if (bounds.fromIso) params.set('from', bounds.fromIso);
  if (bounds.toIso) params.set('to', bounds.toIso);
  return params.toString();
}

/** Effective detection/arrival timestamp for a detection row. */
export function getDetectionTimestamp(
  event: Pick<PlateDetectionLike, 'detectedAt' | 'eventTimestamp'>
): string {
  return event.detectedAt || event.eventTimestamp;
}

/** Client-side filter: matches plate, camera, gate, facility, bay or booking ref plus date range. */
export function matchesPlateFilters(
  event: PlateDetectionLike,
  bounds: PlateFilterBounds
): boolean {
  const timestamp = getDetectionTimestamp(event);
  const ms = new Date(timestamp).getTime();
  if (bounds.fromIso) {
    const fromMs = new Date(bounds.fromIso).getTime();
    if (Number.isFinite(fromMs) && ms < fromMs) return false;
  }
  if (bounds.toIso) {
    const toMs = new Date(bounds.toIso).getTime();
    if (Number.isFinite(toMs) && ms > toMs) return false;
  }
  if (!bounds.q) return true;
  const tokens = bounds.q.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = [
    event.plateText ?? '',
    event.cameraName ?? '',
    event.sourceCameraId ?? '',
    event.locationName ?? '',
    event.bayRef ?? '',
    event.matchedBookingRef ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/** Exact local date and time with seconds, e.g. "17 Dec 2026, 14:22:08". */
export function formatExactDetectionTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const date = d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const time = d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  return `${date}, ${time}`;
}

/** Compact elapsed duration: 42s, 04m 12s, 2h 05m, 1d 03h 20m. */
export function formatElapsedDuration(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  if (sec < 60) return `${sec}s`;
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(minutes)}m`;
  if (hours > 0) return `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
  return `${pad(minutes)}m ${pad(seconds)}s`;
}

/** Live elapsed seconds since the plate was detected/arrived. */
export function getDetectionElapsedSeconds(
  event: PlateDetectionLike,
  nowMs = Date.now()
): number {
  const ms = new Date(getDetectionTimestamp(event)).getTime();
  if (Number.isFinite(ms)) return Math.max(0, Math.floor((nowMs - ms) / 1000));
  return Math.max(0, Math.floor(event.elapsedSeconds ?? 0));
}

/** Time-lapse since a matched parking session started, when available. */
export function getSessionElapsedSeconds(
  event: PlateDetectionLike,
  nowMs = Date.now()
): number | null {
  if (!event.sessionStartedAt) {
    return typeof event.sessionElapsedSeconds === 'number' ? event.sessionElapsedSeconds : null;
  }
  const startMs = new Date(event.sessionStartedAt).getTime();
  if (!Number.isFinite(startMs)) return null;
  const endMs =
    event.eventType === 'vehicle_exit'
      ? new Date(event.eventTimestamp).getTime()
      : nowMs;
  return Math.max(0, Math.floor(((Number.isFinite(endMs) ? endMs : nowMs) - startMs) / 1000));
}
