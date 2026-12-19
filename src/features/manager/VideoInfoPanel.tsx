import React from 'react';
import { useToast } from '../../components/Toast';
import { apiRequest, getAuthHeaders } from '../../services/api';
import { HoldToDelete } from '../../components/HoldToDelete';
import type { VideoScanJobRecord } from '../../types/slotix';
import { VideoJobStatusBadge } from './VideoJobStatusBadge';

interface VideoInfoPanelProps {
  cameraId: number;
  initialJob?: VideoScanJobRecord | null;
  onJobComplete?: () => void;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-white/[0.05] py-1.5 last:border-b-0">
      <span className="obs-label text-[10px]">{label}</span>
      <span className="obs-mono truncate text-[10.5px] text-[#cbd5e1]">{value}</span>
    </div>
  );
}

interface VideoInfoResponse {
  video: {
    durationSeconds: number;
    width: number;
    height: number;
    sourceFps: number;
    fileSizeBytes: number;
    playbackFps: number;
    originalName: string | null;
  } | null;
  job?: VideoScanJobRecord | null;
}

export function VideoInfoPanel({ cameraId, initialJob, onJobComplete }: VideoInfoPanelProps) {
  const { notify } = useToast();
  const [info, setInfo] = React.useState<VideoInfoResponse['video']>(null);
  const [job, setJob] = React.useState<VideoScanJobRecord | null>(initialJob ?? null);
  const [loading, setLoading] = React.useState(true);
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const previousStatusRef = React.useRef<VideoScanJobRecord['status'] | null>(initialJob?.status ?? null);
  const onJobCompleteRef = React.useRef(onJobComplete);
  onJobCompleteRef.current = onJobComplete;

  React.useEffect(() => {
    setLoading(true);
    setInfo(null);
    setJob(initialJob ?? null);
    previousStatusRef.current = initialJob?.status ?? null;
    let cancelled = false;
    void (async () => {
      try {
        const result = await apiRequest<VideoInfoResponse>(`/api/cameras/${cameraId}/video-info`);
        if (!cancelled) {
          setInfo(result.video ?? null);
          if (result.job !== undefined) setJob(result.job);
        }
      } catch {
        // ignore errors; the job badge still works from the camera list
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraId]);

  // Poll the job while it is queued or being scanned by the local worker.
  const activeJobId = job && (job.status === 'queued' || job.status === 'processing') ? job.id : null;
  const activeJobStatus = job?.status ?? null;
  React.useEffect(() => {
    if (!activeJobId) return;
    let cancelled = false;
    let timer: number | null = null;
    const poll = async () => {
      if (!cancelled && document.visibilityState === 'visible') {
        try {
          const result = await apiRequest<VideoInfoResponse & { job?: VideoScanJobRecord | null }>(
            `/api/cameras/${cameraId}/video-info`
          );
          if (cancelled) return;
          if (result.video !== undefined) setInfo(result.video ?? null);
          const nextJob = result.job ?? null;
          if (nextJob) {
            const before = previousStatusRef.current;
            previousStatusRef.current = nextJob.status;
            setJob(nextJob);
            if (
              (before === 'queued' || before === 'processing') &&
              nextJob.status === 'completed'
            ) {
              window.dispatchEvent(new CustomEvent('slotix:telemetry-sync'));
              onJobCompleteRef.current?.();
            }
          }
        } catch {
          // Keep the last known job state; the next poll retries.
        }
      }
      if (!cancelled) {
        timer = window.setTimeout(() => { void poll(); }, 2_000);
      }
    };
    timer = window.setTimeout(() => { void poll(); }, 2_000);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [cameraId, activeJobId, activeJobStatus]);

  const handleReplaceVideo = async () => {
    const confirmed = window.confirm(
      'Replace the current demo video with a new one?\n\nThe video will be uploaded to private storage and queued for scanning. Continue?'
    );
    if (!confirmed) return;
    setBusyKey(`replace-video-${cameraId}`);
    try {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'video/*,.mp4,.mov,.mkv,.avi,.webm,.m4v';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        if (file.size === 0) {
          notify('The selected video file is empty (0 B). Choose a real video file.', 'error');
          return;
        }
        const formData = new FormData();
        formData.append('video', file);
        const headers = await getAuthHeaders();
        const response = await fetch(`/api/cameras/${cameraId}/video?replace=1`, {
          method: 'POST',
          headers,
          body: formData,
        });
        if (!response.ok) {
          const data = await response.json().catch(() => null);
          notify(
            (data && typeof data.error === 'string' && data.error) ||
              'Failed to replace video.',
            'error'
          );
          return;
        }
        notify('Video replaced and queued for scanning.', 'success');
        window.location.reload();
      };
      input.click();
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteVideo = async () => {
    const confirmed = window.confirm(
      'Remove the demo video from this camera?\n\nThe video file will be DELETED. This cannot be undone. Continue?'
    );
    if (!confirmed) return;
    setBusyKey(`delete-video-${cameraId}`);
    try {
      const headers = await getAuthHeaders();
      const response = await fetch(`/api/cameras/${cameraId}/video`, {
        method: 'DELETE',
        headers,
      });
      if (!response.ok) {
        notify('Failed to remove video.', 'error');
        return;
      }
      notify('Demo video removed.', 'success');
      window.location.reload();
    } finally {
      setBusyKey(null);
    }
  };

  if (loading) {
    return (
      <div className="obs-card p-3.5">
        <div className="obs-label mb-2.5">Source media</div>
        <div className="space-y-2">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="slotix-skeleton h-3.5 rounded" />
          ))}
        </div>
      </div>
    );
  }

  if (!info && !job) {
    return null;
  }

  const summary = job?.summary ?? {};
  return (
    <div className="obs-card p-3.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="obs-label">Source media</span>
          <VideoJobStatusBadge job={job} />
        </div>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={handleReplaceVideo}
            disabled={busyKey !== null}
            className="slotix-press rounded border border-[#262932] bg-[#1a1e28] px-1.5 py-0.5 text-[9.5px] font-medium text-[#cbd5e1] hover:border-white/[0.13] cursor-pointer disabled:opacity-50"
          >
            {busyKey ? 'Working…' : 'Replace'}
          </button>
          <HoldToDelete
            onConfirm={() => void handleDeleteVideo()}
            busy={busyKey !== null}
            idleLabel="Hold to delete"
            className="rounded border border-rose-500/25 bg-rose-500/[0.08] px-1.5 py-0.5 text-[9.5px] font-medium text-rose-300 hover:bg-rose-500/15 cursor-pointer disabled:opacity-50"
          />
        </div>
      </div>

      <div className="rounded-lg border border-white/[0.05] bg-[#090a0d]/40 px-2.5 py-1">
        <InfoRow label="Filename" value={info?.originalName || job?.originalName || '—'} />
        {info && (
          <>
            <InfoRow
              label="Resolution"
              value={info.width && info.height ? `${info.width} × ${info.height}` : '—'}
            />
            <InfoRow
              label="Source FPS"
              value={info.sourceFps ? `${Math.round(info.sourceFps * 100) / 100} FPS` : '—'}
            />
            <InfoRow
              label="Duration"
              value={info.durationSeconds ? formatDuration(info.durationSeconds) : '—'}
            />
            <InfoRow label="File size" value={formatFileSize(info.fileSizeBytes || 0)} />
            <InfoRow label="Stream FPS" value={info.playbackFps ? `${info.playbackFps} FPS` : '—'} />
          </>
        )}
        {job && (
          <>
            <InfoRow label="Scan direction" value={job.direction} />
            {job.status === 'completed' && (
              <InfoRow
                label="Scan result"
                value={`${summary.accepted ?? 0} accepted / ${summary.detections ?? 0} detections`}
              />
            )}
            {job.status === 'failed' && job.errorMessage && (
              <InfoRow label="Error" value={job.errorMessage} />
            )}
          </>
        )}
      </div>

      {job && (job.status === 'queued' || job.status === 'processing') && (
        <p className="mt-2 text-[9.5px] leading-relaxed text-amber-200/80">
          {job.status === 'queued'
            ? 'Waiting in the remote scan queue. The local worker will download and scan this video.'
            : 'The local worker is scanning this video now. Detections appear in the live feed when it finishes.'}
        </p>
      )}
      {!info && job && (
        <p className="mt-2 text-[9.5px] leading-relaxed text-[#64748b]">
          This video is stored in private cloud storage for remote scanning.
        </p>
      )}
    </div>
  );
}
