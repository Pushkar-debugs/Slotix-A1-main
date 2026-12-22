import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import './RefreshParkingLane.css';

/** Minimum time the lane stays open, so fast refreshes never flicker. */
export const REFRESH_LANE_MIN_MS = 1450;

export interface RefreshAnimationController {
  /** True while the refresh lane is open and the Refresh button is locked. */
  isRefreshing: boolean;
  /** Runs a refresh task inside the animation window. Re-entry is ignored. */
  run: (task?: () => unknown | Promise<unknown>) => Promise<void>;
}

/**
 * Wires a Refresh button to the parking lane animation.
 * The lane stays open until the task resolves AND the minimum duration passed.
 * Task errors are swallowed here because the caller's loader reports them.
 */
export function useRefreshAnimation(minDurationMs: number = REFRESH_LANE_MIN_MS): RefreshAnimationController {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const activeRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(
    async (task?: () => unknown | Promise<unknown>) => {
      if (activeRef.current) return;
      activeRef.current = true;
      setIsRefreshing(true);
      const startedAt = performance.now();
      try {
        await task?.();
      } catch {
        // The loader shows its own error. The lane only needs to collapse.
      } finally {
        const remaining = minDurationMs - (performance.now() - startedAt);
        if (remaining > 0) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, remaining));
        }
        activeRef.current = false;
        if (mountedRef.current) setIsRefreshing(false);
      }
    },
    [minDurationMs]
  );

  return { isRefreshing, run };
}

export interface RefreshParkingLaneProps {
  /** Open the lane while true; collapse it when false. */
  isRefreshing: boolean;
  /** Small confirmation label shown once the car parks. Defaults to "Synced". */
  statusLabel?: string;
  className?: string;
}

/**
 * Slim dark-glass parking lane that expands below a page header during a
 * refresh. A copper car drives from the left edge into a right-end parking bay,
 * then the lane collapses when the refresh finishes.
 */
export function RefreshParkingLane({
  isRefreshing,
  statusLabel = 'Synced',
  className = '',
}: RefreshParkingLaneProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const bodyGrad = `refresh-car-body-${uid}`;
  const glassGrad = `refresh-car-glass-${uid}`;
  const on = isRefreshing ? 'on' : '';

  return (
    <div
      aria-hidden="true"
      data-refresh-lane={isRefreshing ? 'open' : 'closed'}
      className={`refresh-lane grid w-full select-none pointer-events-none ${className}`}
      style={{
        gridTemplateRows: isRefreshing ? '1fr' : '0fr',
        opacity: isRefreshing ? 1 : 0,
      }}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="pt-3.5">
          <div className="refresh-lane-strip relative h-[52px] w-full overflow-hidden rounded-xl">
            {/* Road surface details */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-white/[0.06]" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-white/[0.05]" />
            <div className="refresh-lane-dash pointer-events-none absolute left-3 right-[104px] top-1/2 h-px -translate-y-1/2" />

            {/* Parking bay at the far-right end */}
            <div className="absolute right-2 top-1/2 h-[38px] w-[72px] -translate-y-1/2">
              <div className="absolute inset-0 rounded-lg border border-dashed border-[#e07a5f]/35 bg-[#e07a5f]/[0.04]" />
              <div className={`refresh-bay-pulse absolute inset-0 rounded-lg ${on ? 'refresh-bay-pulse-on' : ''}`} />
              {/* Corner brackets */}
              <span className="absolute left-0 top-0 h-2 w-2 rounded-tl border-l border-t border-[#f28c6b]/70" />
              <span className="absolute right-0 top-0 h-2 w-2 rounded-tr border-r border-t border-[#f28c6b]/70" />
              <span className="absolute bottom-0 left-0 h-2 w-2 rounded-bl border-b border-l border-[#f28c6b]/70" />
              <span className="absolute bottom-0 right-0 h-2 w-2 rounded-br border-b border-r border-[#f28c6b]/70" />
              <span className="absolute left-1/2 top-[2px] -translate-x-1/2 font-mono text-[8px] font-bold leading-none tracking-[0.18em] text-[#f28c6b]/60">
                P
              </span>
            </div>

            {/* Sync confirmation chip, sits just left of the bay */}
            <div
              className={`refresh-synced absolute right-[86px] top-1/2 z-10 inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-emerald-400/35 bg-emerald-400/10 px-1.5 py-[3px] text-[9px] font-semibold leading-none text-emerald-300 ${
                on ? 'refresh-synced-on' : ''
              }`}
            >
              <span className="h-1 w-1 rounded-full bg-emerald-300 shadow-[0_0_6px_rgba(52,211,153,0.9)]" />
              {statusLabel}
            </div>

            {/* Car track: full lane width, moved only with transform */}
            <div
              className={`refresh-car-track absolute inset-y-0 left-0 z-20 w-full will-change-transform ${
                on ? 'refresh-car-track-on' : ''
              }`}
            >
              <div className="absolute bottom-[7px] left-0 h-[28px] w-[56px]">
                {/* Warm-white headlight cone */}
                <div
                  className={`refresh-headlight pointer-events-none absolute right-[-22px] top-[9px] h-[10px] w-[26px] ${
                    on ? 'refresh-headlight-on' : ''
                  }`}
                />
                {/* Rear brake light */}
                <div
                  className={`refresh-brake absolute left-[3px] top-[13px] h-[4px] w-[5px] rounded-[1.5px] bg-rose-500 shadow-[0_0_8px_2px_rgba(244,63,94,0.85)] ${
                    on ? 'refresh-brake-on' : ''
                  }`}
                />
                {/* Minimal side-profile car, facing right */}
                <svg viewBox="0 0 56 28" className="relative h-full w-full overflow-visible" fill="none">
                  <defs>
                    <linearGradient id={bodyGrad} x1="28" y1="7" x2="28" y2="22" gradientUnits="userSpaceOnUse">
                      <stop offset="0" stopColor="#f9a184" />
                      <stop offset="0.45" stopColor="#f28c6b" />
                      <stop offset="1" stopColor="#c9664b" />
                    </linearGradient>
                    <linearGradient id={glassGrad} x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0" stopColor="#1c2230" />
                      <stop offset="1" stopColor="#0a0c11" />
                    </linearGradient>
                  </defs>
                  {/* Ground shadow */}
                  <ellipse cx="28" cy="25.6" rx="23" ry="1.7" fill="rgba(0,0,0,0.55)" />
                  {/* Body */}
                  <path
                    d="M4.6 20.4 L5.7 15.8 C6.5 12.4 9.2 10 13 9.3 L21.5 8 C27 7.4 32.4 8 37 10 L42.6 12.4 L49.4 13.5 C52.2 14 53.6 15.6 53.6 17.8 L53.6 19.6 C53.6 20.4 52.9 21.1 52.1 21.1 L6 21.1 C5.2 21.1 4.6 20.4 4.6 19.6 Z"
                    fill={`url(#${bodyGrad})`}
                  />
                  {/* Roof highlight */}
                  <path
                    d="M13.2 9.4 L21.5 8.1 C27 7.5 32.2 8.1 36.8 10"
                    stroke="rgba(255,236,224,0.55)"
                    strokeWidth="0.6"
                    strokeLinecap="round"
                  />
                  {/* Windows */}
                  <path
                    d="M14.2 9.9 L20.8 8.8 L26.1 8.7 L26.1 12.1 L14 12.4 Z"
                    fill={`url(#${glassGrad})`}
                  />
                  <path
                    d="M27.9 8.7 L34.1 9.3 L38.5 11.9 L27.9 12.1 Z"
                    fill={`url(#${glassGrad})`}
                  />
                  {/* Side character line */}
                  <path d="M8 17.4 H51" stroke="rgba(20,12,9,0.35)" strokeWidth="0.6" strokeLinecap="round" />
                  {/* Headlight */}
                  <rect x="50.8" y="15.1" width="2.8" height="2.3" rx="1.1" fill="#fff4e6" opacity="0.92" />
                  {/* Wheels */}
                  <circle cx="16.6" cy="21.1" r="4.5" fill="#090a0d" stroke="#3a3f4b" strokeWidth="1.1" />
                  <circle cx="16.6" cy="21.1" r="1.7" fill="#f28c6b" opacity="0.8" />
                  <circle cx="43.4" cy="21.1" r="4.5" fill="#090a0d" stroke="#3a3f4b" strokeWidth="1.1" />
                  <circle cx="43.4" cy="21.1" r="1.7" fill="#f28c6b" opacity="0.8" />
                </svg>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default RefreshParkingLane;
