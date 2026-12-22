/**
 * Live Time Monitoring helpers.
 *
 * The overstay fee matches the server settlement rule in
 * `src/server/parkingSettlement.ts`: a 15 minute grace window, then each
 * started 30-minute block bills half of the facility hourly rate.
 */

export const OVERSTAY_GRACE_MINUTES = 15;
export const EXPIRING_SOON_MS = 15 * 60_000;

export type MonitorPhase = 'healthy' | 'expiring' | 'overstay';

export function computeMonitorPhase(nowMs: number, expectedExitMs: number): MonitorPhase {
  if (!Number.isFinite(expectedExitMs)) return 'healthy';
  if (nowMs > expectedExitMs) return 'overstay';
  if (expectedExitMs - nowMs <= EXPIRING_SOON_MS) return 'expiring';
  return 'healthy';
}

export function calculateLiveOverstayChargeCents(
  nowMs: number,
  expectedExitMs: number,
  hourlyRateCents: number,
  graceMinutes: number = OVERSTAY_GRACE_MINUTES
): number {
  if (!Number.isFinite(expectedExitMs) || !Number.isFinite(hourlyRateCents) || hourlyRateCents <= 0) {
    return 0;
  }
  const overstayMinutes = Math.max(
    0,
    Math.ceil((nowMs - expectedExitMs) / 60000) - Math.max(0, graceMinutes)
  );
  if (overstayMinutes <= 0) return 0;
  return Math.round((Math.ceil(overstayMinutes / 30) * hourlyRateCents) / 2);
}

/** HH:MM:SS (or MM:SS under one hour), padded for a stable tabular width. */
export function formatClockDuration(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

export function formatRupees(cents: number): string {
  const amount = Math.max(0, Number.isFinite(cents) ? cents : 0) / 100;
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function formatBookedDuration(startIso?: string | null, endIso?: string | null): string {
  if (!startIso || !endIso) return '—';
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return '—';
  const minutes = Math.max(1, Math.round((endMs - startMs) / 60000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours > 0 ? `${hours}h ${rest}m` : `${rest}m`;
}
