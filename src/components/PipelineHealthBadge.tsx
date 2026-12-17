import React from 'react';
import { Activity } from 'lucide-react';

export type PipelineSyncState = 'synced' | 'degraded' | 'offline';

const SYNC_META: Record<PipelineSyncState, { label: string; dot: string; text: string }> = {
  synced: { label: 'Backend synced', dot: 'bg-[#10b981]', text: 'text-[#f28c6b]' },
  degraded: { label: 'Sync delayed', dot: 'bg-amber-400', text: 'text-amber-300' },
  offline: { label: 'Backend offline', dot: 'bg-[#64748b]', text: 'text-[#94a3b8]' },
};

/**
 * Live OpenCV pipeline telemetry: capture FPS, inference latency and the
 * backend synchronisation state, in one compact monospace pill.
 */
export function PipelineHealthBadge({
  fps,
  latencyMs,
  sync,
  mode = 'live',
  className = '',
}: {
  fps: number | null;
  latencyMs: number | null;
  sync: PipelineSyncState;
  mode?: 'live' | 'demo';
  className?: string;
}) {
  const meta = SYNC_META[sync];
  const fpsLabel = fps === null || !Number.isFinite(fps) ? '—' : String(Math.round(fps));
  const latencyLabel =
    latencyMs === null || !Number.isFinite(latencyMs) ? '—' : String(Math.round(latencyMs));

  return (
    <div
      className={`inline-flex items-center gap-2 rounded-md border border-white/[0.08] bg-[#090a0d]/80 px-2 py-1 backdrop-blur ${className}`}
      title={`${meta.label} · ${mode === 'demo' ? 'demo simulation' : 'live pipeline'}`}
    >
      <Activity className="h-3 w-3 text-[#64748b]" aria-hidden="true" />
      <span className="obs-mono text-[9px] tabular-nums text-[#cbd5e1]">
        {fpsLabel} <span className="text-[#64748b]">FPS</span>
      </span>
      <span className="h-2.5 w-px bg-white/[0.08]" aria-hidden="true" />
      <span className="obs-mono text-[9px] tabular-nums text-[#cbd5e1]">
        {latencyLabel} <span className="text-[#64748b]">ms</span>
      </span>
      <span className="h-2.5 w-px bg-white/[0.08]" aria-hidden="true" />
      <span className="inline-flex items-center gap-1">
        <span
          className={`h-1.5 w-1.5 rounded-full ${meta.dot} ${
            sync === 'synced' ? 'slotix-live-dot' : ''
          }`}
          aria-hidden="true"
        />
        <span className={`text-[9px] font-semibold ${meta.text}`}>
          {mode === 'demo' ? 'Demo' : meta.label}
        </span>
      </span>
    </div>
  );
}

export default PipelineHealthBadge;
