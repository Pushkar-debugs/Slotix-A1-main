import React from 'react';
import { RollingNumber } from './RollingNumber';

interface OccupancyArcGaugeProps {
  occupied: number;
  total: number;
  available?: number;
  className?: string;
  label?: string;
}

const ARC_RADIUS = 80;
const ARC_LENGTH = Math.PI * ARC_RADIUS;

function safeCount(value: number | undefined): number {
  return Number.isFinite(value) ? Math.max(0, Number(value)) : 0;
}

/**
 * Semi-circular 180 degree occupancy arc gauge.
 * Arc colour shifts copper -> amber -> crimson as occupancy rises.
 * The SVG stroke animates with stroke-dashoffset only (no layout work).
 */
export function OccupancyArcGauge({
  occupied,
  total,
  available,
  className = '',
  label = 'Live occupancy',
}: OccupancyArcGaugeProps) {
  const safeTotal = safeCount(total);
  const clampedOccupied = Math.min(safeCount(occupied), safeTotal > 0 ? safeTotal : 0);
  const safeAvailable =
    available !== undefined
      ? safeCount(available)
      : Math.max(0, safeTotal - clampedOccupied);
  const percent =
    safeTotal > 0 ? Math.max(0, Math.min(100, Math.round((clampedOccupied / safeTotal) * 100))) : 0;

  const tone = percent > 85 ? 'crimson' : percent >= 71 ? 'amber' : 'copper';
  const gradientId = React.useId();
  const strokeColor =
    tone === 'crimson' ? '#EF4444' : tone === 'amber' ? '#F59E0B' : `url(#${gradientId})`;
  const offset = ARC_LENGTH * (1 - percent / 100);
  const tipGlow =
    tone === 'crimson' ? 'drop-shadow(0 0 6px rgba(239, 68, 68, 0.55))' : undefined;

  return (
    <div
      className={`occupancy-gauge relative mx-auto flex w-full max-w-[300px] flex-col items-center ${className}`}
      role="img"
      aria-label={`${label}: ${percent}% occupied, ${clampedOccupied} of ${safeTotal} slots occupied, ${safeAvailable} available`}
    >
      <div className="relative w-full">
        <svg viewBox="0 0 200 118" className="h-auto w-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#E07A5F" />
              <stop offset="100%" stopColor="#F28C6B" />
            </linearGradient>
          </defs>
          <path
            d={`M 20 100 A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 1 180 100`}
            fill="none"
            stroke="rgba(148, 163, 184, 0.16)"
            strokeWidth="12"
            strokeLinecap="round"
          />
          <path
            d={`M 20 100 A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 1 180 100`}
            fill="none"
            stroke={strokeColor}
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={ARC_LENGTH}
            strokeDashoffset={offset}
            className="occupancy-arc__progress"
            style={{ filter: tipGlow }}
          />
        </svg>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center">
          <div className="flex items-end font-mono text-[30px] font-bold leading-none text-[#f8fafc] tabular-nums">
            <RollingNumber value={percent} />
            <span className="ml-0.5 text-base font-semibold text-[#94a3b8]">%</span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[10.5px] tabular-nums text-[#94a3b8]">
            <span>
              Occupied{' '}
              <span className="font-mono font-semibold text-[#f8fafc]">
                {clampedOccupied}/{safeTotal}
              </span>
            </span>
            <span aria-hidden="true" className="text-[#3a3f4b]">
              ·
            </span>
            <span>
              Available{' '}
              <span className="font-mono font-semibold text-[#f28c6b]">{safeAvailable}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default OccupancyArcGauge;
