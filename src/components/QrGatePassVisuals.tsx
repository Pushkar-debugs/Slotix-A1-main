import { useEffect, useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

const WARNING_THRESHOLD_MS = 15 * 60_000;

export type GatePassRingTone = 'healthy' | 'warning' | 'expired';

export interface GatePassTimingState {
  tone: GatePassRingTone;
  strokeColor: string;
  ratio: number;
  isValid: boolean;
  label: string;
}

function formatCompactDuration(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function computeGatePassTiming({
  startIso,
  endIso,
  tokenExpiresAt,
  bookingStatus,
  nowMs,
}: {
  startIso?: string | null;
  endIso?: string | null;
  tokenExpiresAt?: string | null;
  bookingStatus?: string | null;
  nowMs: number;
}): GatePassTimingState {
  const normalizedStatus = String(bookingStatus ?? '').trim().toLowerCase();
  if (normalizedStatus === 'cancelled' || normalizedStatus === 'completed') {
    return {
      tone: 'expired',
      strokeColor: '#EF4444',
      ratio: 0,
      isValid: false,
      label: normalizedStatus === 'cancelled' ? 'Cancelled' : 'Completed',
    };
  }

  const tokenExpMs = tokenExpiresAt ? new Date(tokenExpiresAt).getTime() : NaN;
  if (Number.isFinite(tokenExpMs) && tokenExpMs <= nowMs) {
    return {
      tone: 'expired',
      strokeColor: '#EF4444',
      ratio: 0,
      isValid: false,
      label: 'Token expired',
    };
  }

  const endMs = endIso ? new Date(endIso).getTime() : NaN;
  const startMs = startIso ? new Date(startIso).getTime() : NaN;

  // Use booking stay window when available; fall back to the 15m token window.
  const targetEndMs = Number.isFinite(endMs) ? endMs : tokenExpMs;
  if (!Number.isFinite(targetEndMs)) {
    return {
      tone: 'healthy',
      strokeColor: '#F28C6B',
      ratio: 1,
      isValid: true,
      label: 'Pass active',
    };
  }

  const remainingMs = targetEndMs - nowMs;
  if (remainingMs <= 0) {
    return {
      tone: 'expired',
      strokeColor: '#EF4444',
      ratio: 0,
      isValid: false,
      label: normalizedStatus === 'active' ? 'Overtime' : 'Expired',
    };
  }

  const effectiveStartMs = Number.isFinite(startMs)
    ? startMs
    : Number.isFinite(endMs)
      ? targetEndMs - 2 * 3600_000
      : targetEndMs - 15 * 60_000;
  const totalWindowMs = Math.max(60_000, targetEndMs - effectiveStartMs);
  const rawRatio =
    nowMs < effectiveStartMs ? 1 : Math.min(1, Math.max(0.03, remainingMs / totalWindowMs));

  if (remainingMs < WARNING_THRESHOLD_MS) {
    return {
      tone: 'warning',
      strokeColor: '#F59E0B',
      ratio: rawRatio,
      isValid: true,
      label: `${formatCompactDuration(remainingMs)} left`,
    };
  }

  return {
    tone: 'healthy',
    strokeColor: '#F28C6B',
    ratio: rawRatio,
    isValid: true,
    label:
      Number.isFinite(startMs) && nowMs < startMs
        ? `Starts in ${formatCompactDuration(startMs - nowMs)}`
        : `${formatCompactDuration(remainingMs)} left`,
  };
}

/** Soft diagonal metallic copper card shimmer (`z-0` so `#FFFFFF` QR stays crisp). */
export function QrMetallicSheenLayer() {
  return <div aria-hidden="true" className="slotix-qr-pass-sheen" />;
}

interface PassCountdownRingProps {
  startIso?: string | null;
  endIso?: string | null;
  tokenExpiresAt?: string | null;
  bookingStatus?: string | null;
  nowMs?: number;
  size?: number;
  strokeWidth?: number;
  showLabel?: boolean;
}

/**
 * Minimalist SVG circular countdown ring (`#F28C6B` -> `#F59E0B` <15m -> `#EF4444` expired/overtime).
 */
export function PassCountdownRing({
  startIso,
  endIso,
  tokenExpiresAt,
  bookingStatus,
  nowMs,
  size = 34,
  strokeWidth = 2.5,
  showLabel = true,
}: PassCountdownRingProps) {
  const [internalNow, setInternalNow] = useState(() => Date.now());
  const activeNow = nowMs ?? internalNow;

  useEffect(() => {
    if (typeof nowMs === 'number') return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setInternalNow(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [nowMs]);

  const timing = useMemo(
    () =>
      computeGatePassTiming({
        startIso,
        endIso,
        tokenExpiresAt,
        bookingStatus,
        nowMs: activeNow,
      }),
    [startIso, endIso, tokenExpiresAt, bookingStatus, activeNow]
  );

  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - timing.ratio);

  const textTone =
    timing.tone === 'expired'
      ? 'text-rose-300'
      : timing.tone === 'warning'
        ? 'text-amber-300'
        : 'text-[#f28c6b]';

  return (
    <div
      className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#0d0f14]/90 px-2.5 py-1"
      aria-label={`Pass timing status: ${timing.label}`}
    >
      <div className="relative flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={timing.strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{
              transition: 'stroke-dashoffset 500ms linear, stroke 350ms ease',
            }}
          />
        </svg>
        <ShieldCheck
          className={`absolute h-3.5 w-3.5 ${textTone}`}
          strokeWidth={2}
          aria-hidden="true"
        />
      </div>
      {showLabel && (
        <span className={`font-mono text-[11px] font-semibold tabular-nums ${textTone}`}>
          {timing.label}
        </span>
      )}
    </div>
  );
}

interface QrGatePassFrameProps {
  token: string;
  size?: number;
  title?: string;
  startIso?: string | null;
  endIso?: string | null;
  tokenExpiresAt?: string | null;
  bookingStatus?: string | null;
  nowMs?: number;
}

/**
 * High-contrast opaque white QR container (`z-20 isolate`) paired with an active-only
 * ultra-thin 2px translucent copper scanner beam (`opacity: 0.30`) and countdown ring badge.
 */
export function QrGatePassFrame({
  token,
  size = 172,
  title,
  startIso,
  endIso,
  tokenExpiresAt,
  bookingStatus,
  nowMs,
}: QrGatePassFrameProps) {
  const [internalNow, setInternalNow] = useState(() => Date.now());
  const activeNow = nowMs ?? internalNow;

  useEffect(() => {
    if (typeof nowMs === 'number') return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setInternalNow(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [nowMs]);

  const timing = useMemo(
    () =>
      computeGatePassTiming({
        startIso,
        endIso,
        tokenExpiresAt,
        bookingStatus,
        nowMs: activeNow,
      }),
    [startIso, endIso, tokenExpiresAt, bookingStatus, activeNow]
  );

  return (
    <div className="relative z-10 flex flex-col items-center gap-3">
      {/* Pure opaque #FFFFFF canvas isolates QR modules from outer dark-glass card sheen */}
      <div className="relative z-20 isolate inline-block overflow-hidden rounded-2xl border border-[#f28c6b]/30 bg-white p-4 shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
        {title && (
          <div className="mb-1.5 text-[11px] font-semibold text-[#e07a5f]">{title}</div>
        )}
        <div className="relative overflow-hidden rounded-lg bg-white">
          <QRCodeSVG
            value={token}
            size={size}
            bgColor="#FFFFFF"
            fgColor="#090a0d"
            level="M"
          />
          {timing.isValid && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden z-10">
              <div className="slotix-qr-beam-track">
                <div className="slotix-qr-beam" />
              </div>
            </div>
          )}
        </div>
      </div>

      <PassCountdownRing
        startIso={startIso}
        endIso={endIso}
        tokenExpiresAt={tokenExpiresAt}
        bookingStatus={bookingStatus}
        nowMs={activeNow}
      />
    </div>
  );
}
