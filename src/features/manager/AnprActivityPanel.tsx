import React from 'react';
import { ArrowDownLeft, ArrowUpRight, Camera, Check, Clock3, Pencil, RefreshCw, ScanLine, X } from 'lucide-react';
import { apiBlob, apiRequest } from '../../services/api';
import { PanelCard, StatusPill } from '../../components/ui/SlotixUI';
import { RadarEmptyState } from '../../components/RadarEmptyState';
import { formatRelativeTime } from '../../utils/format';
import { useToast } from '../../components/Toast';
import { PlateFilterBar } from '../../components/PlateFilterBar';
import { OcrPlateResolve } from '../../components/OcrPlateResolve';
import { VehicleLogExportButton } from '../../components/VehicleLogExportButton';
import {
  formatElapsedDuration,
  formatExactDetectionTime,
  getDetectionElapsedSeconds,
  getDetectionTimestamp,
  getSessionElapsedSeconds,
  matchesPlateFilters,
  plateQueryParams,
  resolvePlateBounds,
  type PlateQueryState,
} from '../../lib/plateDetections';

interface AnprEvent {
  id: number;
  plateText: string;
  eventType: string;
  confidence: number;
  eventTimestamp: string;
  detectedAt?: string | null;
  elapsedSeconds?: number;
  sessionElapsedSeconds?: number | null;
  sessionStartedAt?: string | null;
  bayRef?: string | null;
  cameraName: string;
  locationName: string;
  sourceCameraId?: string;
  cameraDirection: string | null;
  matchStatus: string | null;
  reviewStatus: string;
  sessionId: number | null;
  matchedBookingRef: string | null;
  requiresReview: boolean;
  vehicleImageRef: string | null;
  plateImageRef: string | null;
  confidenceLabel: string | null;
  engine?: string | null;
}

/**
 * Dashboard metrics computed only from real ANPR events returned by the API.
 * No fabricated counts are shown.
 */
function EventMetrics({ events }: { events: AnprEvent[] }) {
  const plates = events.filter((e) => e.plateText && e.plateText.trim().length > 0);
  const entries = events.filter((e) => e.eventType === 'vehicle_entry').length;
  const exits = events.filter((e) => e.eventType === 'vehicle_exit').length;
  const plateDrives = events.filter((e) => e.eventType === 'plate_read').length;
  const lowConfidence = plates.filter((e) => (e.confidence ?? 0) < 0.85).length;
  return { entries, exits, plateDrives, lowConfidence, plates: plates.length, totalEvents: events.length };
}

const REFRESH_MS = 1_500;

function MatchBadge({ status }: { status: string | null }) {
  const map: Record<string, { label: string; tone: 'emerald' | 'amber' | 'rose' | 'neutral' | 'accent' }> = {
    session_open: { label: 'Session opened', tone: 'emerald' },
    session_closed: { label: 'Session closed', tone: 'emerald' },
    booking_matched: { label: 'Booking matched', tone: 'accent' },
    needs_direction: { label: 'Set camera direction', tone: 'amber' },
    unmatched: { label: 'Unmatched', tone: 'neutral' },
  };
  const entry = map[status || 'unmatched'] ?? map.unmatched;
  return <StatusPill tone={entry.tone}>{entry.label}</StatusPill>;
}

function EvidenceThumb({ eventId, alt, plate }: { eventId: number; alt: string; plate?: boolean }) {
  const [url, setUrl] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    const kind = plate ? 'plate' : 'vehicle';
    void apiBlob(`/api/cctv-events/${eventId}/evidence/${kind}`).then((blob) => {
      if (!active || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [eventId, plate]);

  if (failed) {
    return (
      <div className="flex h-11 w-16 shrink-0 items-center justify-center rounded-md border border-rose-500/25 bg-rose-500/5">
        <X className="h-4 w-4 text-rose-300/70" />
      </div>
    );
  }
  if (!url) {
    return (
      <div className="flex h-11 w-16 shrink-0 items-center justify-center rounded-md border border-[#262932] bg-[#13151b]">
        <ScanLine className="h-4 w-4 text-[#2e323c]" />
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={alt}
      className="h-11 w-16 shrink-0 rounded-md border border-[#262932] object-cover"
    />
  );
}

/** A single SSE push of a new plate read. */
interface SseEvent {
  id: number;
  plateText: string;
  confidence: number;
  eventType: string;
  eventTimestamp: string;
  cameraId: number;
}

/** A bare event enough to prepend to the list. */
function minimalEventFromSse(raw: SseEvent, name: string, location: string): AnprEvent {
  return {
    id: raw.id,
    plateText: raw.plateText,
    eventType: raw.eventType,
    confidence: raw.confidence,
    eventTimestamp: raw.eventTimestamp,
    cameraName: name,
    locationName: location,
    cameraDirection: null,
    matchStatus: 'unmatched',
    reviewStatus: raw.confidence >= 0.85 ? 'confirmed' : 'pending',
    sessionId: null,
    matchedBookingRef: null,
    requiresReview: raw.confidence < 0.85,
    vehicleImageRef: null,
    plateImageRef: null,
    confidenceLabel: `${Math.round(raw.confidence * 100)}%`,
    engine: 'fast-alpr',
    detectedAt: raw.eventTimestamp,
  };
}

/**
 * Real-time ANPR activity for the manager's assigned facilities.
 * Refreshes automatically (and immediately when the tab becomes visible), with
 * no manual reload required. Events are scoped server-side by facility.
 */
export function AnprActivityPanel({ onOpenSection }: { onOpenSection?: () => void }) {
  const { notify } = useToast();
  const [events, setEvents] = React.useState<AnprEvent[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [busyId, setBusyId] = React.useState<number | null>(null);
  const [editingId, setEditingId] = React.useState<number | null>(null);
  const [editValue, setEditValue] = React.useState('');
  const [lastUpdated, setLastUpdated] = React.useState<number | null>(null);
  const [filters, setFilters] = React.useState<PlateQueryState>({
    q: '',
    range: 'all',
    from: '',
    to: '',
  });
  const [debouncedQuery, setDebouncedQuery] = React.useState('');
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const [activeCameras, setActiveCameras] = React.useState(0);
  const seenIds = React.useRef<Set<number>>(new Set());
  const [freshIds, setFreshIds] = React.useState<number[]>([]);
  const [sseMode, setSseMode] = React.useState<'none' | 'connecting' | 'open'>('none');
  const sseCleanupRef = React.useRef<(() => void) | null>(null);
  const queryParamsRef = React.useRef('');

  // Debounce the search term so backend queries stay light while typing.
  React.useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(filters.q.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  // Tick every second so time-lapse labels advance live.
  React.useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const apiBounds = React.useMemo(
    () => resolvePlateBounds({ ...filters, q: debouncedQuery }),
    [filters.range, filters.from, filters.to, debouncedQuery]
  );
  const clientBounds = React.useMemo(
    () => resolvePlateBounds(filters),
    [filters.q, filters.range, filters.from, filters.to]
  );
  queryParamsRef.current = plateQueryParams(apiBounds);
  const queryString = queryParamsRef.current;

  const load = React.useCallback(async () => {
    const params = queryParamsRef.current;
    const [eventsResult, camerasResult] = await Promise.allSettled([
      apiRequest<{ events: AnprEvent[] }>(
        `/api/cctv-events?limit=150${params ? `&${params}` : ''}`
      ),
      apiRequest<{ cameras: Array<{ id: number; enabled: boolean; status: string; name: string; locationName: string }> }>('/api/cameras?limit=100'),
    ]);
    const eventsRes = eventsResult.status === 'fulfilled' ? eventsResult.value : null;
    const camerasRes = camerasResult.status === 'fulfilled' ? camerasResult.value : null;
    if (!eventsRes) {
      // Keep showing events if one request fails; never fabricate camera counts.
      setError(
        eventsResult.status === 'rejected' && eventsResult.reason instanceof Error
          ? eventsResult.reason.message
          : 'Unable to load ANPR activity.'
      );
    }

    const incoming = eventsRes?.events ?? [];
    if (incoming.length > 0) {
      const firstLoad = seenIds.current.size === 0;
      const added = incoming.filter((event) => !seenIds.current.has(event.id));
      for (const event of incoming) seenIds.current.add(event.id);
      if (!firstLoad && added.length > 0) {
        setFreshIds(added.map((event) => event.id));
        const newest = added[0];
        if (newest.matchStatus === 'session_open') {
          notify(
            `${newest.plateText || 'Vehicle'} matched booking ${newest.matchedBookingRef ?? ''}. Slot marked occupied.`.trim(),
            'success'
          );
        } else if (newest.matchStatus === 'session_closed') {
          notify(
            `${newest.plateText || 'Vehicle'} exit matched. Session closed and slot released.`,
            'success'
          );
        } else {
          notify(`New plate detected: ${newest.plateText || 'unknown'}`, 'success');
        }
        window.setTimeout(() => setFreshIds([]), 3_000);
      }
    }

    setEvents(incoming);
    setActiveCameras((camerasRes?.cameras ?? []).filter((c) => c.enabled && (c.status === 'online' || c.status === 'enabled')).length);
    setError('');
    setLastUpdated(Date.now());
    setLoading(false);
  }, [notify]);

  /** Subscribe to the live plate feed once the base data is in place. */
  const startSse = React.useCallback(() => {
    if (sseMode !== 'none') return;
    setSseMode('connecting');
    let cancelled = false;

    // Build a once-off subscription on the window so the stream can be closed
    // cleanly when the panel unmounts.
    const source = new globalThis.EventSource('/api/anpr/worker/scans/stream');
    source.onopen = () => {
      if (!cancelled) setSseMode('open');
    };
    source.onmessage = (event) => {
      if (cancelled) return;
      try {
        const raw: SseEvent = JSON.parse(event.data);
        const cameraName = camerasRes?.cameras.find((c) => c.id === raw.cameraId)?.name ?? `Camera ${raw.cameraId}`;
        const locationName = camerasRes?.cameras.find((c) => c.id === raw.cameraId)?.locationName ?? 'Facility';
        const added = minimalEventFromSse(raw, cameraName, locationName);
        if (!seenIds.current.has(added.id)) {
          seenIds.current.add(added.id);
          setEvents((prev) => [added, ...prev].slice(0, 100));
          setFreshIds((prev) => (prev.includes(added.id) ? prev : [added.id]));
          notify(`New plate detected: ${added.plateText || 'unknown'}`, 'success');
          window.setTimeout(() => setFreshIds([]), 3_000);
        }
      } catch {
        // ignore malformed pushes
      }
    };
    source.onerror = () => {
      if (!cancelled) {
        setSseMode('none');
        source.close();
      }
    };

    // Keep a reference so the poll fallback can reuse camera names.
    let camerasRes: { cameras: Array<{ id: number; enabled: boolean; status: string; name: string; locationName: string }> } | null = null;
    void apiRequest<{ cameras: Array<{ id: number; enabled: boolean; status: string; name: string; locationName: string }> }>('/api/cameras?limit=100')
      .then((res) => { camerasRes = res; })
      .catch(() => undefined);

    const cleanup = () => {
      cancelled = true;
      try { source.close(); } catch { /* already closed */ }
      setSseMode('none');
    };
    sseCleanupRef.current = cleanup;
    return cleanup;
  }, [sseMode]);

  React.useEffect(() => {
    void load();

    const sse = startSse();
    // One poll timer only, and only while SSE is unavailable.
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && sseMode === 'none') void load();
    }, REFRESH_MS);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        if (sseMode === 'none') void load();
      }
    };
    const onEventsChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ deletedIds?: number[] }>).detail;
      if (!Array.isArray(detail?.deletedIds) || detail.deletedIds.length === 0) return;
      const deletedSet = new Set(detail.deletedIds);
      setEvents((prev) => prev.filter((row) => !deletedSet.has(row.id)));
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('slotix:cctv-events-changed', onEventsChanged);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('slotix:cctv-events-changed', onEventsChanged);
      if (sseCleanupRef.current) sseCleanupRef.current();
    };
  }, [load, startSse, sseMode]);

  const review = async (id: number, status: 'confirmed' | 'dismissed') => {
    setBusyId(id);
    try {
      await apiRequest(`/api/cctv-events/${id}/review`, {
        method: 'PATCH',
        body: { reviewStatus: status, reviewNotes: `Manager ${status} from dashboard` },
      });
      setEvents((prev) =>
        prev.map((event) =>
          event.id === id ? { ...event, reviewStatus: status, requiresReview: false } : event
        )
      );
      notify(`Detection ${status}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to review detection.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const savePlate = async (id: number) => {
    setBusyId(id);
    try {
      const result = await apiRequest<{ event: { plateText: string } }>(
        `/api/cctv-events/${id}/plate`,
        { method: 'PATCH', body: { plateText: editValue } }
      );
      setEvents((prev) =>
        prev.map((event) =>
          event.id === id
            ? { ...event, plateText: result.event.plateText, reviewStatus: 'confirmed', requiresReview: false }
            : event
        )
      );
      setEditingId(null);
      setEditValue('');
      notify('Plate corrected.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to correct the plate.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  // Re-query the backend after the debounced filters change.
  React.useEffect(() => {
    const timer = window.setTimeout(() => void load(), 180);
    return () => window.clearTimeout(timer);
  }, [queryString, load]);

  const filtered = React.useMemo(
    () => events.filter((event) => matchesPlateFilters(event, clientBounds)),
    [events, clientBounds]
  );
  const metrics = EventMetrics({ events: filtered });
  const plates = filtered.filter((e) => e.plateText && e.plateText.trim().length > 0).length;
  const pending = events.filter((event) => event.requiresReview).length;
  const entries = metrics.entries;
  const exits = metrics.exits;

  return (
    <PanelCard
      title="ANPR activity"
      subtitle={sseMode === 'open' ? 'Live feed open' : 'Live plate detections across your assigned facilities'}
      icon={Camera}
      action={
        <div className="flex items-center gap-2">
          <span className="slotix-live-pill">{sseMode === 'open' ? 'SSE live' : 'Auto-refresh'}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1 rounded-md border border-[#2e323c] bg-[#13151b] px-2 py-1 text-[10px] font-semibold text-[#cbd5e1] hover:border-[#e07a5f]"
          >
            <RefreshCw className="h-2.5 w-2.5" /> Refresh
          </button>
        </div>
      }
    >
      <div className="mb-3 grid grid-cols-4 gap-2">
        <div className="rounded-lg border border-[#262932] bg-[#1a1e28]/70 px-2.5 py-2">
          <div className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#64748b]">Active Cameras</div>
          <div className="mt-0.5 font-mono text-base font-bold text-[#f8fafc]">{activeCameras}</div>
        </div>
        <div className="rounded-lg border border-[#262932] bg-[#1a1e28]/70 px-2.5 py-2">
          <div className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#64748b]">Vehicles Detected</div>
          <div className="mt-0.5 font-mono text-base font-bold text-[#f28c6b]">{metrics.plateDrives}</div>
        </div>
        <div className="rounded-lg border border-[#262932] bg-[#1a1e28]/70 px-2.5 py-2">
          <div className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#64748b]">Recognized Plates</div>
          <div className="mt-0.5 font-mono text-base font-bold text-[#f28c6b]">{metrics.plates}</div>
        </div>
        <div className="rounded-lg border border-[#262932] bg-[#1a1e28]/70 px-2.5 py-2">
          <div className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#64748b]">Low Confidence</div>
          <div className={`mt-0.5 font-mono text-base font-bold ${metrics.lowConfidence > 0 ? 'text-amber-300' : 'text-[#f8fafc]'}`}>
            {metrics.lowConfidence}
          </div>
        </div>
      </div>

      <PlateFilterBar
        value={filters}
        onChange={setFilters}
        resultCount={filtered.length}
        totalCount={events.length}
        className="mb-3"
        actions={
          <VehicleLogExportButton
            search={filters.q}
            fromIso={clientBounds.fromIso}
            toIso={clientBounds.toIso}
          />
        }
      />

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((row) => (
            <div key={row} className="h-14 animate-pulse rounded-lg bg-[#1a1e28]" />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-3 py-2 text-[11px] text-amber-200/90">
          {error}
        </div>
      ) : events.length === 0 ? (
        <RadarEmptyState
          icon={ScanLine}
          tone="copper"
          title="All clear — no detections yet"
          subtitle="Plate reads appear here automatically once an RTSP camera is scanning. Add a camera in the RTSP Cameras panel to start detection."
        />
      ) : filtered.length === 0 ? (
        <RadarEmptyState
          icon={ScanLine}
          tone="emerald"
          title="All clear — no detections match these filters"
          subtitle="Try a wider date range or clear the search."
        />
      ) : (
        <ul className="divide-y divide-[#262932]/80">
          {filtered.map((event) => (
            <li key={event.id} className={`flex items-center gap-3 py-2.5 first:pt-0 last:pb-0 ${freshIds.includes(event.id) ? 'rounded-md bg-[#e07a5f]/10 pl-1.5' : ''}`}>
              {event.vehicleImageRef ? (
                <EvidenceThumb eventId={event.id} alt={`Vehicle for ${event.plateText}`} />
              ) : (
                <div className="flex h-11 w-16 shrink-0 items-center justify-center rounded-md border border-[#262932] bg-[#13151b]">
                  <ScanLine className="h-4 w-4 text-[#2e323c]" />
                </div>
              )}
              {event.plateImageRef && (
                <EvidenceThumb eventId={event.id} alt={`Plate crop for ${event.plateText}`} plate />
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <OcrPlateResolve
                    plate={event.plateText || '—'}
                    isNew={freshIds.includes(event.id)}
                    eventId={event.id}
                    className="text-xs font-bold tracking-wide text-[#f8fafc]"
                  />
                  {event.eventType === 'vehicle_entry' ? (
                    <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold text-[#f28c6b]">
                      <ArrowDownLeft className="h-2.5 w-2.5" /> ENTRY
                    </span>
                  ) : event.eventType === 'vehicle_exit' ? (
                    <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold text-[#f28c6b]">
                      <ArrowUpRight className="h-2.5 w-2.5" /> EXIT
                    </span>
                  ) : (
                    <span className="text-[9.5px] font-semibold text-[#94a3b8]">PLATE</span>
                  )}
                  <MatchBadge status={event.matchStatus} />
                  {event.engine ? (
                    <span className="inline-flex items-center gap-0.5 rounded-full border border-[#262932] bg-[#13151b] px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wider text-[#64748b]">
                      {event.engine === 'fast-alpr' ? 'fast-alpr' : 'local'}
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 truncate text-[10px] text-[#64748b]">
                  {event.confidenceLabel ? event.confidenceLabel + ' · ' : ''}
                  {event.cameraName} · {event.locationName}
                  {event.bayRef ? ` · Bay ${event.bayRef}` : ''}
                  {event.cameraDirection ? ` · ${event.cameraDirection}` : ''}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px]">
                  <span className="text-[#cbd5e1]">
                    Arrival{' '}
                    <span className="font-mono text-[#f8fafc]">
                      {formatExactDetectionTime(getDetectionTimestamp(event))}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#f28c6b]">
                    <Clock3 className="h-2.5 w-2.5" />
                    Time-lapse {formatElapsedDuration(getDetectionElapsedSeconds(event, nowMs))}
                  </span>
                  {(() => {
                    const sessionElapsed = getSessionElapsedSeconds(event, nowMs);
                    return sessionElapsed !== null ? (
                      <span className="font-mono text-[9.5px] text-[#94a3b8]">
                        Session {formatElapsedDuration(sessionElapsed)}
                      </span>
                    ) : null;
                  })()}
                </div>
                {editingId === event.id && (
                  <div className="mt-1 flex items-center gap-1">
                    <input
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value.toUpperCase())}
                      placeholder="MH12AB1234"
                      className="h-6 w-32 rounded border border-[#2e323c] bg-[#090a0d] px-1.5 font-mono text-[10px] text-[#f8fafc]"
                    />
                    <button
                      type="button"
                      onClick={() => void savePlate(event.id)}
                      disabled={busyId === event.id}
                      className="rounded border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-1.5 py-0.5 text-[9px] font-semibold text-[#f28c6b] disabled:opacity-50"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => { setEditingId(null); setEditValue(''); }}
                      className="rounded border border-[#2e323c] bg-[#13151b] px-1.5 py-0.5 text-[9px] text-[#cbd5e1]"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => { setEditingId(event.id); setEditValue(event.plateText || ''); }}
                title="Correct the plate"
                className="shrink-0 rounded border border-[#2e323c] bg-[#13151b] p-1 text-[#cbd5e1] hover:border-[#e07a5f]"
              >
                <Pencil className="h-3 w-3" />
              </button>

              {event.requiresReview ? (
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => void review(event.id, 'confirmed')}
                    disabled={busyId === event.id}
                    title="Confirm detection"
                    className="rounded border border-[#e07a5f]/30 bg-[#e07a5f]/10 p-1 text-[#f28c6b] hover:bg-[#e07a5f]/20 disabled:opacity-50"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void review(event.id, 'dismissed')}
                    disabled={busyId === event.id}
                    title="Dismiss detection"
                    className="rounded border border-[#2e323c] bg-[#13151b] p-1 text-[#cbd5e1] hover:bg-[#262932] disabled:opacity-50"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <span className="shrink-0 text-[9.5px] font-semibold capitalize text-[#64748b]">
                  {event.reviewStatus}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#262932] pt-2.5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[9.5px] text-[#64748b]">
            {lastUpdated ? `updated ${formatRelativeTime(new Date(lastUpdated).toISOString())}` : 'waiting for data'}
          </span>
          {events.length > 0 ? (
            <span className="text-[9.5px] text-[#64748b]">
              {filtered.length} of {events.length} shown
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {onOpenSection && (
            <button
              type="button"
              onClick={onOpenSection}
              className="text-[10.5px] font-semibold text-[#e07a5f] hover:text-[#f28c6b]"
            >
              Open camera console →
            </button>
          )}
        </div>
      </div>
    </PanelCard>
  );
}
