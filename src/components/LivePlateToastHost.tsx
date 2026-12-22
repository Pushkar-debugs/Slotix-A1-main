import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Car, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useDemoSimulation } from '../context/DemoSimulationContext';
import { useCropImageUrl } from '../lib/plateCropCache';
import { triggerSlotixSoundWavePulse } from '../lib/soundEffects';
import { supabase } from '../lib/supabase';
import { getAuthHeaders } from '../services/api';

const MAX_VISIBLE_TOASTS = 3;
const TOAST_DURATION_MS = 4500;

interface LivePlateToastData {
  id: number;
  dedupKey: string;
  plateText: string;
  eventType: 'entry' | 'exit';
  facilityLabel: string;
  cameraLabel: string;
  cropPath: string;
  confidence: number | null;
  arrivedAt: number;
}

interface SuperAdminScopeDetail {
  locationId: number | null;
  locations: Array<{ id: number; name: string; code: string }>;
}

interface LivePlateToastHostProps {
  /** Navigate the active console cleanly to Vehicle Logbook when a chip is clicked. */
  onNavigateToLogbook: () => void;
}

function normalizeDirection(value: unknown): 'entry' | 'exit' {
  const raw = String(value ?? '').trim().toLowerCase();
  return raw === 'exit' || raw === 'out' ? 'exit' : 'entry';
}

function ToastCropThumb({ eventId, cropPath, plateText }: { eventId: number; cropPath: string; plateText: string }) {
  const cropRef = useMemo(
    () => (eventId > 0 ? { id: eventId, cropPath, cropUrl: null, hasLocalCrop: true } : null),
    [eventId, cropPath]
  );
  const src = useCropImageUrl(cropRef);

  return (
    <div className="flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/[0.1] bg-[#0b0c10]">
      {src ? (
        <img src={src} alt={plateText} className="h-full w-full object-cover" loading="lazy" />
      ) : (
        <Car className="h-4 w-4 text-[#64748b]" aria-hidden="true" />
      )}
    </div>
  );
}

function LivePlateToastCard({
  toast,
  onDismiss,
  onSelect,
}: {
  toast: LivePlateToastData;
  onDismiss: (dedupKey: string) => void;
  onSelect: () => void;
}) {
  const remainingRef = useRef<number>(TOAST_DURATION_MS);
  const startedAtRef = useRef<number>(Date.now());
  const timerRef = useRef<number | null>(null);

  const scheduleDismiss = useCallback(
    (delayMs: number) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      startedAtRef.current = Date.now();
      timerRef.current = window.setTimeout(() => {
        onDismiss(toast.dedupKey);
      }, delayMs);
    },
    [onDismiss, toast.dedupKey]
  );

  useEffect(() => {
    scheduleDismiss(remainingRef.current);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [scheduleDismiss]);

  const handleMouseEnter = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const elapsed = Date.now() - startedAtRef.current;
    remainingRef.current = Math.max(150, remainingRef.current - elapsed);
  };

  const handleMouseLeave = () => {
    scheduleDismiss(remainingRef.current);
  };

  const isExit = toast.eventType === 'exit';

  return (
    <div
      role="status"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      aria-label={`${toast.plateText} ${isExit ? 'Exit' : 'Entry'} at ${toast.facilityLabel}`}
      className="slotix-live-toast-card slotix-live-toast-enter pointer-events-auto relative flex cursor-pointer items-stretch overflow-hidden rounded-xl border border-white/[0.12] bg-[#111319]/95 shadow-[0_18px_40px_rgba(0,0,0,0.58)] backdrop-blur-md transition-colors hover:border-[rgba(224,122,95,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e07a5f]/70"
    >
      {/* IND-inspired subtle copper/indigo vertical plate stripe */}
      <div
        aria-hidden="true"
        className="flex w-4 shrink-0 flex-col items-center justify-center bg-gradient-to-b from-[#1e3a8a] via-[#312e81] to-[#e07a5f] px-0.5 select-none"
      >
        <span className="text-[6.5px] font-bold tracking-[0.08em] text-white/90 [writing-mode:vertical-rl] rotate-180">
          IND
        </span>
      </div>

      <div className="flex min-w-0 flex-1 items-center gap-2.5 py-2.5 pl-2.5 pr-8">
        <ToastCropThumb eventId={toast.id} cropPath={toast.cropPath} plateText={toast.plateText} />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-mono text-[13.5px] font-bold tracking-wider text-[#f8fafc]">
              {toast.plateText}
            </span>
            <span
              className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider ${
                isExit
                  ? 'border-[#e07a5f]/40 bg-[#e07a5f]/15 text-[#f28c6b]'
                  : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
              }`}
            >
              {isExit ? 'EXIT' : 'ENTRY'}
            </span>
          </div>

          <div className="mt-0.5 truncate text-[11px] text-[#94a3b8]">
            {toast.facilityLabel}
            {toast.cameraLabel ? ` · ${toast.cameraLabel}` : ''}
            {toast.confidence !== null ? ` · ${Math.round(toast.confidence)}%` : ''}
          </div>
        </div>
      </div>

      <button
        type="button"
        aria-label="Dismiss detection alert"
        onClick={(e) => {
          e.stopPropagation();
          onDismiss(toast.dedupKey);
        }}
        className="absolute right-2 top-2 rounded-md p-1 text-[#64748b] transition-colors hover:bg-white/[0.08] hover:text-[#f8fafc]"
      >
        <X className="h-3.5 w-3.5" />
      </button>

      {/* Auto-dismiss timer progress bar (hover pauses animation & timer) */}
      <div
        aria-hidden="true"
        className="slotix-live-toast-progress absolute bottom-0 left-4 right-0 h-[2px] bg-gradient-to-r from-[#e07a5f] to-[#f28c6b]"
      />
    </div>
  );
}

/**
 * Global role- and facility-scoped live ANPR toast stack (bottom-right).
 * Strictly isolated by authorized facility IDs and deduplicated across transports.
 */
export function LivePlateToastHost({ onNavigateToLogbook }: LivePlateToastHostProps) {
  const { profile, effectiveRole, assignedLocations, loading } = useAuth();
  const { demoMode } = useDemoSimulation();
  const [toasts, setToasts] = useState<LivePlateToastData[]>([]);
  const [superAdminScope, setSuperAdminScope] = useState<SuperAdminScopeDetail>({
    locationId: null,
    locations: [],
  });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());

  const isStaffRole =
    effectiveRole === 'super_admin' ||
    effectiveRole === 'admin' ||
    effectiveRole === 'parking_manager';

  const authorizedLocationMap = useMemo(() => {
    const map = new Map<number, { name: string; code: string }>();
    for (const loc of assignedLocations) {
      map.set(loc.locationId, { name: loc.name, code: loc.code });
    }
    return map;
  }, [assignedLocations]);

  const superAdminLocationMap = useMemo(() => {
    const map = new Map<number, { name: string; code: string }>();
    for (const loc of superAdminScope.locations) {
      map.set(loc.id, { name: loc.name, code: loc.code });
    }
    return map;
  }, [superAdminScope.locations]);

  // Listen for Super Admin sidebar facility filter changes.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<Partial<SuperAdminScopeDetail>>).detail;
      if (!detail) return;
      setSuperAdminScope((prev) => ({
        locationId: detail.locationId !== undefined ? detail.locationId : prev.locationId,
        locations: Array.isArray(detail.locations) ? detail.locations : prev.locations,
      }));
    };
    window.addEventListener('slotix:superadmin-location', handler);
    return () => window.removeEventListener('slotix:superadmin-location', handler);
  }, []);

  const dismissToast = useCallback((dedupKey: string) => {
    setToasts((prev) => prev.filter((item) => item.dedupKey !== dedupKey));
  }, []);

  // Avoid overlap between bottom-right live plate cards and Sonner notifications.
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    const updateBodyOffset = () => {
      const el = containerRef.current;
      if (!el || toasts.length === 0) {
        delete document.body.dataset.livePlateToasts;
        document.body.style.removeProperty('--slotix-live-toast-height');
        return;
      }
      const height = Math.ceil(el.getBoundingClientRect().height) + 12;
      document.body.dataset.livePlateToasts = 'true';
      document.body.style.setProperty('--slotix-live-toast-height', `${height}px`);
    };

    updateBodyOffset();
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return () => {
        delete document.body.dataset.livePlateToasts;
        document.body.style.removeProperty('--slotix-live-toast-height');
      };
    }
    const observer = new ResizeObserver(updateBodyOffset);
    observer.observe(el);
    return () => {
      observer.disconnect();
      delete document.body.dataset.livePlateToasts;
      document.body.style.removeProperty('--slotix-live-toast-height');
    };
  }, [toasts.length]);

  const locationScopeKey = useMemo(
    () =>
      effectiveRole === 'super_admin'
        ? `sa:${superAdminScope.locationId ?? 'all'}`
        : assignedLocations.map((l) => l.locationId).sort((a, b) => a - b).join(','),
    [effectiveRole, superAdminScope.locationId, assignedLocations]
  );

  // Clear visible alerts and dedup state on sign-out, account change, role switch, or filter change.
  useEffect(() => {
    seenIdsRef.current.clear();
    setToasts([]);
  }, [profile?.uid, effectiveRole, locationScopeKey, demoMode]);

  useEffect(() => {
    if (loading || !profile || !isStaffRole || demoMode) return;
    if (effectiveRole !== 'super_admin' && authorizedLocationMap.size === 0) {
      return;
    }

    const sessionStartedMs = Date.now();
    let disposed = false;

    const acceptDetection = (raw: {
      id: unknown;
      plateText: unknown;
      eventType: unknown;
      locationId: unknown;
      locationName?: unknown;
      cameraName?: unknown;
      cameraId?: unknown;
      cropImagePath?: unknown;
      confidence?: unknown;
      timestampMs?: number;
    }) => {
      if (disposed) return;

      const numericId = Number(raw.id);
      const dedupKey = Number.isInteger(numericId) && numericId > 0 ? String(numericId) : '';
      const plate = String(raw.plateText ?? '').trim().toUpperCase();
      const locId = Number(raw.locationId);

      if (!dedupKey || !plate || !Number.isInteger(locId) || locId <= 0) return;
      if (seenIdsRef.current.has(dedupKey)) return;

      // Drop stale replay payloads predating this mounted session.
      if (typeof raw.timestampMs === 'number' && raw.timestampMs < sessionStartedMs - 60_000) {
        return;
      }

      // Strict per-tenant facility guard before rendering anything.
      if (effectiveRole === 'super_admin') {
        if (superAdminScope.locationId !== null && locId !== superAdminScope.locationId) {
          return;
        }
      } else if (!authorizedLocationMap.has(locId)) {
        return;
      }

      seenIdsRef.current.add(dedupKey);
      if (seenIdsRef.current.size > 400) {
        const oldest = seenIdsRef.current.values().next().value;
        if (oldest) seenIdsRef.current.delete(oldest);
      }

      const locMeta =
        effectiveRole === 'super_admin'
          ? superAdminLocationMap.get(locId)
          : authorizedLocationMap.get(locId);

      const facilityLabel =
        String(raw.locationName ?? '').trim() ||
        locMeta?.name ||
        locMeta?.code ||
        `Facility #${locId}`;
      const cameraLabel =
        String(raw.cameraName ?? '').trim() ||
        (Number(raw.cameraId) > 0 ? `Cam #${Number(raw.cameraId)}` : '');
      const rawConf = Number(raw.confidence);
      const confidence = Number.isFinite(rawConf)
        ? rawConf <= 1
          ? rawConf * 100
          : rawConf
        : null;

      const nextToast: LivePlateToastData = {
        id: numericId,
        dedupKey,
        plateText: plate,
        eventType: normalizeDirection(raw.eventType),
        facilityLabel,
        cameraLabel,
        cropPath: String(raw.cropImagePath ?? '').trim(),
        confidence,
        arrivedAt: Date.now(),
      };

      setToasts((prev) => [nextToast, ...prev].slice(0, MAX_VISIBLE_TOASTS));
      triggerSlotixSoundWavePulse();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('slotix:telemetry-sync'));
      }
    };

    // 1. Authenticated SSE stream (supports Firebase Bearer + cookie + role-view header).
    const sseAbort = new AbortController();
    let reconnectTimer: number | null = null;
    let backoffMs = 2000;

    const connectSse = async () => {
      if (disposed) return;
      try {
        const headers = await getAuthHeaders();
        const query =
          effectiveRole === 'super_admin' && superAdminScope.locationId !== null
            ? `?locationId=${superAdminScope.locationId}`
            : '';
        const response = await fetch(`/api/anpr/worker/scans/stream${query}`, {
          headers,
          credentials: 'include',
          signal: sseAbort.signal,
        });

        if (!response.ok || !response.body) {
          if (response.status === 401 || response.status === 403) {
            return;
          }
          throw new Error(`SSE HTTP ${response.status}`);
        }

        backoffMs = 2000;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!disposed) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const dataLines = frame
              .split(/\r?\n/)
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trim());
            if (dataLines.length === 0) continue;
            try {
              const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
              const ts = Date.parse(String(payload.detectedAt ?? payload.eventTimestamp ?? ''));
              acceptDetection({
                id: payload.id,
                plateText: payload.plateText,
                eventType: payload.eventType,
                locationId: payload.locationId,
                locationName: payload.locationName,
                cameraName: payload.cameraName,
                cameraId: payload.cameraId,
                cropImagePath: payload.cropImagePath,
                confidence: payload.confidence,
                timestampMs: Number.isFinite(ts) ? ts : undefined,
              });
            } catch {
              // Ignore non-JSON heartbeat or malformed frames.
            }
          }
        }
      } catch {
        // Reconnect below unless aborted/unmounted.
      }

      if (!disposed && !sseAbort.signal.aborted) {
        const delay = backoffMs;
        backoffMs = Math.min(15_000, backoffMs * 2);
        reconnectTimer = window.setTimeout(() => {
          void connectSse();
        }, delay);
      }
    };

    void connectSse();

    // 2. Supabase Realtime postgres_changes fallback for direct DB inserts.
    let rtChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    if (supabase) {
      rtChannel = supabase
        .channel(`slotix-live-plate-toasts-${profile.uid}-${effectiveRole}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'cctv_events' },
          (payload) => {
            const row = payload.new as Record<string, unknown> | undefined;
            if (!row) return;
            const ts = Date.parse(String(row.detected_at ?? row.event_timestamp ?? ''));
            acceptDetection({
              id: row.id,
              plateText: row.plate_text,
              eventType: row.event_type,
              locationId: row.location_id,
              cameraId: row.camera_id,
              cropImagePath: row.crop_image_path,
              confidence: row.confidence,
              timestampMs: Number.isFinite(ts) ? ts : undefined,
            });
          }
        )
        .subscribe();
    }

    return () => {
      disposed = true;
      sseAbort.abort();
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (rtChannel && supabase) {
        void supabase.removeChannel(rtChannel);
      }
    };
  }, [
    loading,
    profile,
    isStaffRole,
    demoMode,
    effectiveRole,
    authorizedLocationMap,
    superAdminScope.locationId,
    superAdminLocationMap,
  ]);

  if (!isStaffRole || demoMode || toasts.length === 0) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      aria-live="polite"
      aria-label="Live ANPR vehicle detections"
      className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-2.5"
    >
      {toasts.map((toast) => (
        <LivePlateToastCard
          key={toast.dedupKey}
          toast={toast}
          onDismiss={dismissToast}
          onSelect={onNavigateToLogbook}
        />
      ))}
    </div>
  );
}
