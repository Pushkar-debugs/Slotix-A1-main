import { memo, useSyncExternalStore } from 'react';
import { formatElapsedDuration } from '../lib/plateDetections';

/**
 * Shared 1-second clock for live "Still Inside" stay durations.
 * One interval total (not one per row). Only mounted <LiveStayDuration />
 * components re-render on each tick.
 */
const listeners = new Set<() => void>();
let timerId: number | null = null;
let serverOffsetMs = 0;
let nowMs = Date.now();

function currentNowMs(): number {
  return Date.now() + serverOffsetMs;
}

function notify(): void {
  for (const listener of listeners) listener();
}

function tick(): void {
  if (typeof document !== 'undefined' && document.hidden) {
    stopTimer();
    return;
  }
  const next = currentNowMs();
  if (next !== nowMs) {
    nowMs = next;
    notify();
  }
}

function startTimer(): void {
  if (typeof window === 'undefined' || timerId !== null) return;
  if (typeof document !== 'undefined' && document.hidden) {
    nowMs = currentNowMs();
    return;
  }
  nowMs = currentNowMs();
  timerId = window.setInterval(tick, 1000);
}

function stopTimer(): void {
  if (timerId !== null && typeof window !== 'undefined') {
    window.clearInterval(timerId);
  }
  timerId = null;
}

function handleVisibilityChange(): void {
  if (typeof document === 'undefined') return;
  if (document.hidden) {
    stopTimer();
    return;
  }
  tick();
  if (listeners.size > 0) startTimer();
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', handleVisibilityChange);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) startTimer();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stopTimer();
  };
}

function getSnapshot(): number {
  return nowMs;
}

/** Server-aligned current time without subscribing. */
export function getLiveNowMs(): number {
  return currentNowMs();
}

/** Subscribe a small component to the single shared 1-second clock. */
export function useLiveNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Align the shared clock with a server timestamp so live counters start where
 * server durations left off. Ignores impossible skew (> 60s).
 */
export function syncLiveClockFromServer(serverTimeIso?: string | null): void {
  if (!serverTimeIso) return;
  const parsed = Date.parse(serverTimeIso);
  if (!Number.isFinite(parsed)) return;
  const drift = parsed - Date.now();
  if (Math.abs(drift) > 60_000) return;
  serverOffsetMs = drift;
  nowMs = currentNowMs();
  if (listeners.size > 0) notify();
}

export interface LiveStayDurationProps {
  /** ISO timestamp of the entry scan. */
  entryTime: string | null | undefined;
  /** Optional trailing label, e.g. " · Still Inside". */
  suffix?: string;
  className?: string;
  /** When false, skip the shared clock and render the initial value once (static). */
  ticking?: boolean;
}

function StaticStayDuration({
  entryTime,
  suffix = '',
  className,
}: {
  entryTime: string | null | undefined;
  suffix?: string;
  className?: string;
}) {
  const entryMs = entryTime ? new Date(entryTime).getTime() : NaN;
  const text = Number.isFinite(entryMs)
    ? `${formatElapsedDuration(Math.max(0, Math.floor((Date.now() - entryMs) / 1000)))}${suffix}`
    : '—';
  return <span className={`tabular-nums ${className ?? ''}`}>{text}</span>;
}

const TickingStayDuration = memo(function TickingStayDuration({
  entryTime,
  suffix = '',
  className,
}: {
  entryTime: string | null | undefined;
  suffix?: string;
  className?: string;
}) {
  const now = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const entryMs = entryTime ? new Date(entryTime).getTime() : NaN;
  const text = Number.isFinite(entryMs)
    ? `${formatElapsedDuration(Math.max(0, Math.floor((now - entryMs) / 1000)))}${suffix}`
    : '—';
  return <span className={`tabular-nums ${className ?? ''}`}>{text}</span>;
});

/**
 * Memoized live stay duration. Each mounted instance subscribes to the single
 * shared 1-second clock, so only this text re-renders every second.
 */
export const LiveStayDuration = memo(function LiveStayDuration({
  entryTime,
  suffix = '',
  className,
  ticking = true,
}: LiveStayDurationProps) {
  if (!ticking) {
    return <StaticStayDuration entryTime={entryTime} suffix={suffix} className={className} />;
  }
  return <TickingStayDuration entryTime={entryTime} suffix={suffix} className={className} />;
});
