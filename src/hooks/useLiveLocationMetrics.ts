import { useEffect, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { apiRequest } from '../services/api';
import { supabase } from '../lib/supabase';

export interface LiveLocationMetrics {
  locationId: number;
  totalCapacity: number;
  occupied: number;
  reserved: number;
  available: number;
  remaining: number;
  full: boolean;
  anprReads: number;
  activeSessions: number;
  updatedAt: string;
}

const DEFAULT_POLL_MS = 2_000;

/**
 * Live per-facility metrics for dashboard KPI cards.
 * - Fetches the shared backend source of truth: /api/cctv-events/slot-capacity
 * - Subscribes to Supabase Realtime changes for cctv_events / bookings /
 *   parking_settings on the active location_id when the browser client is configured
 * - Refetches on worker telemetry events (slotix:telemetry-sync)
 * - Polls every 2 s as a fallback, and only while the tab is visible
 * - Never returns metrics for a different location_id than the active one
 */
export function useLiveLocationMetrics(
  locationId: number | null,
  options: { enabled?: boolean; pollMs?: number } = {}
): { metrics: LiveLocationMetrics | null } {
  const { enabled = true, pollMs = DEFAULT_POLL_MS } = options;
  const [metrics, setMetrics] = useState<LiveLocationMetrics | null>(null);

  useEffect(() => {
    setMetrics(null);
    if (!enabled || !locationId) return;

    let cancelled = false;
    let inFlight = false;
    let timeoutId: number | null = null;

    const load = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const res = await apiRequest<LiveLocationMetrics>(
          `/api/cctv-events/slot-capacity?locationId=${locationId}&_=${Date.now()}`
        );
        if (!cancelled && res && res.locationId === locationId) {
          setMetrics(res);
        }
      } catch {
        // Keep the last good snapshot on a temporary network error.
      } finally {
        inFlight = false;
      }
    };

    const schedule = () => {
      if (cancelled) return;
      timeoutId = window.setTimeout(() => {
        if (document.visibilityState === 'visible') void load();
        schedule();
      }, pollMs);
    };

    void load();
    schedule();

    let channel: RealtimeChannel | null = null;
    if (supabase) {
      channel = supabase
        .channel(`slotix-live-metrics-${locationId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'cctv_events',
            filter: `location_id=eq.${locationId}`,
          },
          () => {
            void load();
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'bookings',
            filter: `location_id=eq.${locationId}`,
          },
          () => {
            void load();
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'parking_settings',
            filter: `location_id=eq.${locationId}`,
          },
          () => {
            void load();
          }
        )
        .subscribe();
    }

    const onTelemetry = () => {
      void load();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void load();
    };
    window.addEventListener('slotix:telemetry-sync', onTelemetry);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      window.removeEventListener('slotix:telemetry-sync', onTelemetry);
      document.removeEventListener('visibilitychange', onVisibility);
      if (channel && supabase) void supabase.removeChannel(channel);
    };
  }, [enabled, locationId, pollMs]);

  const current =
    enabled && locationId && metrics && metrics.locationId === locationId ? metrics : null;
  return { metrics: current };
}
