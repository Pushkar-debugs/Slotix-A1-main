import React from 'react';
import type { VideoScanJobRecord } from '../../types/slotix';

/**
 * Badge for one remote Storage video scan job.
 * queued -> "Queued", processing -> "Scanning on worker...",
 * completed -> "Completed", failed -> "Failed".
 */
export function VideoJobStatusBadge({
  job,
  className = '',
}: {
  job?: VideoScanJobRecord | null;
  className?: string;
}) {
  if (!job) return null;

  const status = job.status;
  const label =
    status === 'processing'
      ? 'Scanning on worker...'
      : status === 'completed'
        ? 'Completed'
        : status === 'failed'
          ? 'Failed'
          : 'Queued';
  const tone =
    status === 'processing'
      ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
      : status === 'completed'
        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
        : status === 'failed'
          ? 'border-rose-500/35 bg-rose-500/10 text-rose-300'
          : 'border-sky-500/35 bg-sky-500/10 text-sky-200';
  const title =
    status === 'failed' && job.errorMessage
      ? job.errorMessage
      : status === 'completed' && job.summary
        ? `Frames ${job.summary.framesScanned ?? 0} · Detections ${job.summary.detections ?? 0} · Accepted ${job.summary.accepted ?? 0}`
        : `Video scan job #${job.id} · direction ${job.direction}`;

  return (
    <span
      title={title}
      className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-semibold tracking-wide ${tone} ${className}`}
    >
      {status === 'processing' && (
        <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" aria-hidden="true" />
      )}
      {label}
    </span>
  );
}
