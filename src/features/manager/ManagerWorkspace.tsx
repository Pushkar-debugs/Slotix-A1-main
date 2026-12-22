import React, { startTransition, useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Video,
  Clock3,
  CreditCard,
  FileText,
  Grid3X3,
  LayoutDashboard,
  LifeBuoy,
  LogIn,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  ShieldAlert,
  Wrench,
  Play,
  Square,
  X,
  Edit,
  Trash2,
} from 'lucide-react';
import { ApiError, apiRequest, getAuthHeaders } from '../../services/api';
import { supabase } from '../../lib/supabase';
import { PlateBadge } from '../../components/PlateBadge';
import { RollingNumber } from '../../components/RollingNumber';
import { LaserScanPlate, useLaserScanTracking } from '../../components/LaserScanReveal';
import { OcrPlateResolve } from '../../components/OcrPlateResolve';
import { useToast } from '../../components/Toast';
import { DashboardSkeleton } from '../../components/ui/SlotixUI';
import { RadarEmptyState } from '../../components/RadarEmptyState';
import { HoldToDelete } from '../../components/HoldToDelete';
import { MorphActionButton } from '../../components/MorphActionButton';
import { RefreshParkingLane, useRefreshAnimation } from '../../components/RefreshParkingLane';
import { PlateFilterBar } from '../../components/PlateFilterBar';
import { VehicleLogExportButton } from '../../components/VehicleLogExportButton';
import {
  formatElapsedDuration,
  formatExactDetectionTime,
  getDetectionElapsedSeconds,
  getDetectionTimestamp,
  getSessionElapsedSeconds,
  matchesPlateFilters,
  plateQueryParams,
  resolvePlateBounds,
  type PlateQueryState,
} from '../../lib/plateDetections';
import { CameraLivePreview } from './CameraLivePreview';
import { useLiveLocationMetrics } from '../../hooks/useLiveLocationMetrics';
import { RoiPlateStrip, type RoiDetection } from './RoiPlateStrip';
import { useDemoSimulation } from '../../context/DemoSimulationContext';
import { useAuth } from '../../context/AuthContext';
import { CameraRecord, CctvEventRecord, LocationSummary, ParkingSlot, ParkingZone } from '../../types/slotix';
import { formatRelativeTime } from '../../utils/format';
import { ManagerFeedbackPanel } from './ManagerOpsPanels';
import { ManagerTimePanel } from './TimeMonitoringPanel';
import { ManagerSettingsPanel } from './ManagerSettingsPanel';
import { VehicleLogbookPanel } from '../logbook/VehicleLogbookPanel';
import {
  DEMO_MANAGER_ANALYTICS,
  DEMO_MANAGER_CAMERAS,
  DEMO_MANAGER_CCTV_EVENTS,
  DEMO_MANAGER_DASHBOARD,
  DEMO_MANAGER_OPS,
} from '../../lib/demoData';
import { VideoInfoPanel } from './VideoInfoPanel';
import { GlassSelect } from '../../components/GlassSelect';
import { StaggerView, TAB_CONTAINER_TRANSITION } from '../../components/StaggerView';
import {
  ManagerAnalyticsSnapshot,
  ManagerDashboardPanels,
  ManagerOpsSnapshot,
  ManagerOverstayRow,
} from '../dashboards/ManagerDashboardPanels';

export type ManagerSection = 'dashboard' | 'cctv' | 'time' | 'logbook' | 'feedback' | 'settings';

interface ManagerDashboardResponse {
  locations: LocationSummary[];
  summary: {
    totalLocations: number;
    totalSlots: number;
    availableSlots: number;
    occupiedSlots: number;
    reservedSlots: number;
    maintenanceSlots: number;
    activeSessions: number;
    todayRevenueCents: number;
    totalVerifiedRevenueCents: number;
    pendingCctvReviews: number;
  };
}

interface ManagerWorkspaceProps {
  activeSection?: ManagerSection;
  onDataMutated: () => void;
  onSelectSection?: (section: ManagerSection) => void;
}

interface WorkerCameraStatus {
  cameraId: number;
  state: string;
  lastError: string;
  online: boolean;
  framesRead: number;
  accepted: number;
  reconnects: number;
}

interface WorkerInfo {
  running: boolean;
  restarts: number;
  pid: number | null;
}

const INDIAN_PLATE_RE = /^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{4}$/;
const BH_PLATE_RE = /^[0-9]{2}BH[0-9]{4}[A-Z]{1,2}$/;

/** Reasons a plate read needs a manager check. Empty means the read is clean. */
function plateWarnings(ev: CctvEventRecord): string[] {
  const reasons: string[] = [];
  const plate = (ev.plateText ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!plate) {
    reasons.push('No plate text was read.');
  } else {
    if (plate.length < 8) {
      reasons.push(`Partial / incomplete plate: only ${plate.length} characters read.`);
    }
    if (plate.length > 10) {
      reasons.push(`Plate is too long: ${plate.length} characters.`);
    }
    if (!INDIAN_PLATE_RE.test(plate) && !BH_PLATE_RE.test(plate)) {
      reasons.push('Non-standard Indian plate format (expected AA00AA0000 style).');
    }
  }
  const confidence = ev.confidence ?? 0;
  if (ev.reviewStatus !== 'confirmed' && confidence < 0.85) {
    reasons.push(`Low OCR confidence: ${Math.round(confidence * 100)}% (below 85%).`);
  }
  if (ev.reviewStatus === 'pending' && reasons.length === 0) {
    reasons.push('Flagged by the ANPR pipeline for manager review.');
  }
  return reasons;
}

/** True when the read is a clean, valid plate that belongs in the accurate list. */
function isCleanPlate(ev: CctvEventRecord): boolean {
  return ev.reviewStatus !== 'dismissed' && plateWarnings(ev).length === 0;
}

type BulkDeleteMode = 'first' | 'last' | 'range';

/** One compact bulk-delete control: First N, Last N, or a 1-based index range. */
function PlateBulkDeleteControl({
  rows,
  busy,
  scopeLabel,
  onDeleteIds,
}: {
  rows: CctvEventRecord[];
  busy: boolean;
  scopeLabel: string;
  onDeleteIds: (ids: number[], scopeLabel: string) => void;
}) {
  const total = rows.length;
  const [open, setOpen] = React.useState(false);
  const [mode, setMode] = React.useState<BulkDeleteMode>('first');
  const [firstCount, setFirstCount] = React.useState('100');
  const [lastCount, setLastCount] = React.useState('100');
  const [from, setFrom] = React.useState('1');
  const [to, setTo] = React.useState('100');

  const wholeNumber = (value: string, fallback: number) => {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  let startIndex = 0;
  let endIndex = 0;
  if (total > 0) {
    if (mode === 'first') {
      endIndex = Math.min(total, wholeNumber(firstCount, 100));
    } else if (mode === 'last') {
      startIndex = total - Math.min(total, wholeNumber(lastCount, 100));
      endIndex = total;
    } else {
      let start = Math.min(total, wholeNumber(from, 1));
      let end = Math.min(total, wholeNumber(to, 1));
      if (start > end) [start, end] = [end, start];
      startIndex = start - 1;
      endIndex = end;
    }
  }
  const selectedIds = rows.slice(startIndex, endIndex).map((row) => row.id);
  const count = selectedIds.length;
  const rangeLabel =
    mode === 'first'
      ? `the first ${count}`
      : mode === 'last'
      ? `the last ${count}`
      : `items ${startIndex + 1} to ${endIndex}`;

  const execute = () => {
    if (count === 0 || busy) return;
    onDeleteIds(selectedIds, scopeLabel);
    setOpen(false);
  };

  return (
    <div className="border-b border-[#262932] bg-[#090a0d]/50 px-4 py-2 text-[10px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[#94a3b8]">
          Delete one row with its Delete button, or bulk delete from this list.
        </span>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          disabled={total === 0 || busy}
          aria-expanded={open}
          className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-2 py-1 font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Trash2 className="h-3 w-3" /> Bulk Delete {open ? '▴' : '▾'}
        </button>
      </div>
      {open && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[#262932] bg-[#13151b] p-2">
          <div className="flex items-center gap-1 text-[#cbd5e1]">
            <span>Mode</span>
            <GlassSelect
              aria-label="Bulk delete mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as BulkDeleteMode)}
              className="h-7 min-w-[140px] text-[10.5px]"
            >
              <option value="first">First N</option>
              <option value="last">Last N</option>
              <option value="range">Range (From # to #)</option>
            </GlassSelect>
          </div>
          {mode === 'first' && (
            <label className="flex items-center gap-1 text-[#cbd5e1]">
              First N
              <input
                type="number"
                min={1}
                max={total}
                value={firstCount}
                onChange={(e) => setFirstCount(e.target.value)}
                className="h-6 w-16 rounded border border-[#2e323c] bg-[#090a0d] px-1.5 text-[10px] text-[#f8fafc]"
              />
            </label>
          )}
          {mode === 'last' && (
            <label className="flex items-center gap-1 text-[#cbd5e1]">
              Last N
              <input
                type="number"
                min={1}
                max={total}
                value={lastCount}
                onChange={(e) => setLastCount(e.target.value)}
                className="h-6 w-16 rounded border border-[#2e323c] bg-[#090a0d] px-1.5 text-[10px] text-[#f8fafc]"
              />
            </label>
          )}
          {mode === 'range' && (
            <>
              <label className="flex items-center gap-1 text-[#cbd5e1]">
                From #
                <input
                  type="number"
                  min={1}
                  max={total}
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="h-6 w-16 rounded border border-[#2e323c] bg-[#090a0d] px-1.5 text-[10px] text-[#f8fafc]"
                />
              </label>
              <label className="flex items-center gap-1 text-[#cbd5e1]">
                To #
                <input
                  type="number"
                  min={1}
                  max={total}
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="h-6 w-16 rounded border border-[#2e323c] bg-[#090a0d] px-1.5 text-[10px] text-[#f8fafc]"
                />
              </label>
            </>
          )}
          <span className="font-mono text-amber-300">
            {count > 0
              ? `Will delete ${count} of ${total} item${total === 1 ? '' : 's'}`
              : 'Nothing to delete'}
          </span>
          <HoldToDelete
            onConfirm={execute}
            disabled={count === 0}
            busy={busy}
            idleLabel={`Hold to delete ${count}`}
            title={`Delete ${rangeLabel} of ${total} plate detection${total === 1 ? '' : 's'} from ${scopeLabel}`}
            className="ml-auto inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 font-semibold text-rose-300 hover:bg-rose-500/25 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-3 w-3" />
          </HoldToDelete>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded border border-[#2e323c] bg-[#13151b] px-2 py-1 text-[#cbd5e1] hover:bg-[#262932] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

/** ENTRY (IN) / EXIT (OUT) badge for one ANPR event. */
function eventDirectionLabel(eventType?: string | null): { label: string; className: string } {
  if (eventType === 'vehicle_entry') {
    return {
      label: 'ENTRY',
      className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    };
  }
  if (eventType === 'vehicle_exit') {
    return {
      label: 'EXIT',
      className: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
    };
  }
  return { label: 'READ', className: 'border-[#2e323c] bg-[#1a1e28] text-[#94a3b8]' };
}

/** ENTRY / EXIT badge for a camera direction ('both' is a plain plate read). */
function cameraDirectionLabel(direction?: string | null): { label: string; className: string } {
  if (direction === 'entry') return eventDirectionLabel('vehicle_entry');
  if (direction === 'exit') return eventDirectionLabel('vehicle_exit');
  return eventDirectionLabel(null);
}

/** Plain-language connection state for one camera. */
function cameraConnectionState(
  cam: { enabled: boolean },
  worker?: WorkerCameraStatus,
  workerInfo?: WorkerInfo | null
): { label: string; tone: 'live' | 'connecting' | 'off'; detail: string } {
  if (!cam.enabled) {
    return { label: 'Disabled', tone: 'off', detail: 'Scanning is off for this camera.' };
  }
  if (!worker || !worker.online) {
    if (workerInfo && !workerInfo.running) {
      return {
        label: 'Worker offline',
        tone: 'off',
        detail:
          'The ANPR worker is not running. Click Restart Worker, or start .venv\\Scripts\\python.exe anpr_worker\\anpr_worker.py.',
      };
    }
    if (workerInfo?.running) {
      return {
        label: 'Starting…',
        tone: 'connecting',
        detail: `The ANPR worker is running (PID ${workerInfo.pid ?? '—'}) and has not reported this camera yet.`,
      };
    }
    return {
      label: 'Connecting…',
      tone: 'connecting',
      detail: 'Waiting for the ANPR worker to report this camera.',
    };
  }
  if (worker.state === 'streaming') {
    return {
      label: 'Scanning',
      tone: 'live',
      detail: `Connected · frames read: ${worker.framesRead} · plates saved: ${worker.accepted}`,
    };
  }
  if (worker.state === 'reconnecting') {
    return {
      label: 'Connecting…',
      tone: 'connecting',
      detail: worker.lastError || 'Retrying the stream every 3 seconds.',
    };
  }
  return {
    label: 'Offline',
    tone: 'off',
    detail: worker.lastError || 'The worker is not streaming this camera.',
  };
}

function CameraStatusPill({
  cam,
  worker,
  workerInfo,
}: {
  cam: { enabled: boolean };
  worker?: WorkerCameraStatus;
  workerInfo?: WorkerInfo | null;
}) {
  const state = cameraConnectionState(cam, worker, workerInfo);
  const toneClass =
    state.tone === 'live'
      ? 'text-[#f28c6b]'
      : state.tone === 'connecting'
        ? 'text-amber-400'
        : 'text-[#94a3b8]';
  const dotClass =
    state.tone === 'live'
      ? 'bg-[#f28c6b]'
      : state.tone === 'connecting'
        ? 'bg-amber-400 animate-pulse'
        : 'bg-[#64748b]';
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-medium ${toneClass}`}
      title={state.detail}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dotClass}`} />
      {state.label}
    </span>
  );
}

/** 3-bar live telemetry pulse for active cameras; flat muted line otherwise. */
function CameraTelemetryPulse({
  cam,
  worker,
  workerInfo,
}: {
  cam: { enabled: boolean };
  worker?: WorkerCameraStatus;
  workerInfo?: WorkerInfo | null;
}) {
  const live = cameraConnectionState(cam, worker, workerInfo).tone === 'live';
  if (live) {
    return (
      <span className="rtsp-heartbeat" aria-hidden="true">
        <span className="rtsp-heartbeat__bar" />
        <span className="rtsp-heartbeat__bar" />
        <span className="rtsp-heartbeat__bar" />
      </span>
    );
  }
  return (
    <span className="rtsp-heartbeat rtsp-heartbeat--off" aria-hidden="true">
      <span className="rtsp-heartbeat__line" />
    </span>
  );
}

export function ManagerWorkspace({
  activeSection = 'dashboard',
  onDataMutated,
  onSelectSection,
}: ManagerWorkspaceProps) {
  const { notify } = useToast();
  const {
    enabled: demoEnabled,
    demoMode,
    detections: demoDetections,
    latest: demoLatest,
    metrics: demoMetrics,
    setEnabled: setDemoEnabled,
  } = useDemoSimulation();
  const section: ManagerSection = activeSection;
  const { assignedLocations: authAssignedLocations, effectiveRole } = useAuth();
  const canDeleteDetections =
    effectiveRole === 'super_admin' || effectiveRole === 'admin';
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [realDashboard, setDashboard] = useState<ManagerDashboardResponse | null>(null);
  const [realOpsSnapshot, setOpsSnapshot] = useState<ManagerOpsSnapshot | null>(null);
  const [realAnalyticsSnapshot, setAnalyticsSnapshot] = useState<ManagerAnalyticsSnapshot | null>(null);
  // Demo Mode swaps the dashboard view to read-only sample data.
  const dashboard = demoMode ? DEMO_MANAGER_DASHBOARD : realDashboard;
  const opsSnapshot = demoMode ? DEMO_MANAGER_OPS : realOpsSnapshot;
  const analyticsSnapshot = demoMode ? DEMO_MANAGER_ANALYTICS : realAnalyticsSnapshot;
  const [selectedLocId, setSelectedLocId] = useState<number | null>(() => {
    try {
      const stored = Number(window.localStorage.getItem('slotix.active-facility') || '');
      if (
        Number.isInteger(stored) &&
        authAssignedLocations.some((location) => location.locationId === stored)
      ) {
        return stored;
      }
    } catch {
      // Storage unavailable (private mode).
    }
    return authAssignedLocations[0]?.locationId ?? null;
  });
  // Zones only feed the optional zone picker in the camera form.
  const [zones, setZones] = useState<ParkingZone[]>([]);

  // Camera / ANPR state
  const [realCameras, setCameras] = useState<CameraRecord[]>([]);
  const cameras = demoMode ? DEMO_MANAGER_CAMERAS : realCameras;
  // Camera ids the manager stopped. Stored locally so a tab switch or reload
  // keeps the preview stopped even before the server list is fetched again.
  const [pausedCameraIds, setPausedCameraIds] = useState<number[]>(() => {
    try {
      const raw = window.localStorage.getItem('slotix.paused-cameras');
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        return parsed.map(Number).filter((id) => Number.isInteger(id) && id > 0);
      }
    } catch {
      // Storage unavailable or invalid.
    }
    return [];
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('slotix.paused-cameras', JSON.stringify(pausedCameraIds));
    } catch {
      // Storage unavailable (private mode).
    }
  }, [pausedCameraIds]);
  const [realCctvEvents, setCctvEvents] = useState<CctvEventRecord[]>([]);
  const [realCctvTotal, setCctvTotal] = useState(0);
  // Live per-facility metrics (shared API source of truth) for the KPI cards and
  // the AI & CCTV summary bar. Updates by realtime, telemetry events, and polling.
  const liveMetricsEnabled =
    !demoMode && Boolean(selectedLocId) && (section === 'dashboard' || section === 'cctv');
  const { metrics: slotCapacity } = useLiveLocationMetrics(
    liveMetricsEnabled ? selectedLocId : null,
    { enabled: liveMetricsEnabled }
  );
  const cctvEvents = demoMode ? DEMO_MANAGER_CCTV_EVENTS : realCctvEvents;
  const cctvTotal = demoMode ? DEMO_MANAGER_CCTV_EVENTS.length : realCctvTotal;
  const [workerCameras, setWorkerCameras] = useState<Record<number, WorkerCameraStatus>>({});
  const [workerInfo, setWorkerInfo] = useState<WorkerInfo | null>(null);
  const [cameraEvents, setCameraEvents] = useState<CctvEventRecord[]>([]);
  const [cameraTotal, setCameraTotal] = useState(0);
  // Context keys whose detection snapshot has finished loading. Laser-scan
  // tracking waits for a matching key, so old rows never scan as new.
  const [cctvReadyKey, setCctvReadyKey] = useState('');
  const [cameraReadyKey, setCameraReadyKey] = useState('');
  const [editingEventId, setEditingEventId] = useState<number | null>(null);
  const [plateDraft, setPlateDraft] = useState('');
  // Search + From/To date-time filters for plate detection logs (Manager + Admin).
  const [plateFilters, setPlateFilters] = useState<PlateQueryState>({
    q: '',
    range: 'all',
    from: '',
    to: '',
  });
  const [debouncedPlateQ, setDebouncedPlateQ] = useState('');
  const [plateNowMs, setPlateNowMs] = useState(() => Date.now());

  // Camera CRUD form state. sourceType chooses RTSP camera vs uploaded-video camera.
  const [showCameraForm, setShowCameraForm] = useState(false);
  const [newCamera, setNewCamera] = useState<{
    name: string;
    rtspUrl: string;
    username: string;
    password: string;
    locationId: string;
    zoneId: string;
    direction: 'entry' | 'exit' | 'both';
    enabled: boolean;
    sourceType: 'rtsp' | 'video';
  }>({
    name: '',
    rtspUrl: '',
    username: '',
    password: '',
    locationId: '',
    zoneId: '',
    direction: 'both',
    enabled: true,
    sourceType: 'rtsp',
  });

  // File picked in the Add Camera form, uploaded right after the camera is created.
  const [newVideoFile, setNewVideoFile] = useState<File | null>(null);

  const resetNewCamera = (sourceType: 'rtsp' | 'video') =>
    setNewCamera({
      name: '',
      rtspUrl: '',
      username: '',
      password: '',
      locationId: '',
      zoneId: '',
      direction: 'both',
      enabled: true,
      sourceType,
    });

  // Camera detail state
  const [selectedCameraId, setSelectedCameraId] = useState<number | null>(null);

  const [selectedCamera, setSelectedCamera] = useState<CameraRecord | null>(null);
  const [latestFrameSuccess, setLatestFrameSuccess] = useState(false);
  // Camera sign-in draft. The API never returns a stored password, so the
  // password field starts empty and is only sent when the operator types one.
  const [credUsername, setCredUsername] = useState('');
  const [credPassword, setCredPassword] = useState('');

  // Full camera edit form (name, source, credentials, direction, enabled).
  const [editingCamera, setEditingCamera] = useState(false);
  const [editVideoFile, setEditVideoFile] = useState<File | null>(null);
  const [cameraEdit, setCameraEdit] = useState<{
    name: string;
    sourceType: 'rtsp' | 'video';
    source: string;
    username: string;
    password: string;
    direction: 'entry' | 'exit' | 'both';
    enabled: boolean;
  }>({
    name: '',
    sourceType: 'rtsp',
    source: '',
    username: '',
    password: '',
    direction: 'both',
    enabled: true,
  });

  const loadDashboardAndAll = useCallback(async () => {
    setLoading(true);
    try {
      const rangeTo = new Date();
      const rangeFrom = new Date(rangeTo.getTime() - 29 * 24 * 60 * 60 * 1000);
      const fromParam = rangeFrom.toISOString().slice(0, 10);
      const toParam = rangeTo.toISOString().slice(0, 10);

      const cameraQuery = selectedLocId ? `?locationId=${selectedLocId}` : '';
      const eventQuery = selectedLocId
        ? `?limit=100&locationId=${selectedLocId}`
        : '?limit=100';
      const [dash, camRes, evRes, overRes, anaRes] = await Promise.all([
        apiRequest<ManagerDashboardResponse>('/api/manager/dashboard'),
        apiRequest<{ cameras: CameraRecord[] }>(`/api/cameras${cameraQuery}`),
        apiRequest<{ events: CctvEventRecord[]; total?: number }>(`/api/cctv-events${eventQuery}`),
        apiRequest<{ overstays: ManagerOverstayRow[] }>('/api/manager/ops/overstay').catch(
          () => null
        ),
        apiRequest<ManagerAnalyticsSnapshot>(
          `/api/manager/ops/analytics?from=${fromParam}&to=${toParam}`
        ).catch(() => null),
      ]);

      setDashboard(dash);
      setCameras(camRes.cameras);
      setCctvEvents(evRes.events);
      setCctvTotal(evRes.total ?? evRes.events.length);
      setAnalyticsSnapshot(anaRes);
      setOpsSnapshot({ overstays: overRes?.overstays ?? [] });

      if (dash.locations.length > 0) {
        setSelectedLocId((prev) =>
          prev && dash.locations.some((l) => l.id === prev) ? prev : dash.locations[0].id
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load manager data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, selectedLocId]);

  useEffect(() => {
    void loadDashboardAndAll();
  }, [loadDashboardAndAll]);

  // Live worker + camera stream health, independent of which camera is open.
  const workerStatusRef = React.useRef(false);
  const refreshWorkerStatus = useCallback(async () => {
    if (workerStatusRef.current) return;
    workerStatusRef.current = true;
    try {
      const res = await apiRequest<{ cameras: WorkerCameraStatus[]; worker?: WorkerInfo }>(
        '/api/anpr/worker/status'
      );
      const map: Record<number, WorkerCameraStatus> = {};
      for (const row of res.cameras ?? []) map[row.cameraId] = row;
      // Background health updates are low priority and never block a tab click.
      startTransition(() => {
        setWorkerCameras(map);
        if (res.worker) setWorkerInfo(res.worker);
      });
    } catch {
      // Keep the last known state on a temporary network error.
    } finally {
      workerStatusRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (demoMode || section !== 'cctv') return;
    void refreshWorkerStatus();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshWorkerStatus();
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [refreshWorkerStatus, section, demoMode]);

  // Keep the active facility inside this account's assigned facilities.
  useEffect(() => {
    const ids = authAssignedLocations.map((location) => location.locationId);
    if (ids.length === 0) return;
    setSelectedLocId((prev) => (prev && ids.includes(prev) ? prev : ids[0]));
  }, [authAssignedLocations]);

  useEffect(() => {
    if (!selectedLocId) return;
    try {
      window.localStorage.setItem('slotix.active-facility', String(selectedLocId));
    } catch {
      // Storage unavailable (private mode).
    }
  }, [selectedLocId]);

  // The Ctrl+K quick switcher can change the active facility from anywhere.
  useEffect(() => {
    const allowed = new Set(authAssignedLocations.map((location) => location.locationId));
    const handler = (event: Event) => {
      const locationId = Number((event as CustomEvent<{ locationId?: number }>).detail?.locationId);
      if (Number.isInteger(locationId) && (allowed.size === 0 || allowed.has(locationId))) {
        setSelectedLocId(locationId);
      }
    };
    window.addEventListener('slotix:select-facility', handler);
    return () => window.removeEventListener('slotix:select-facility', handler);
  }, [authAssignedLocations]);

  // Switching facility clears the open camera so another facility never stays open.
  useEffect(() => {
    setSelectedCameraId(null);
    setSelectedCamera(null);
    setEditingCamera(false);
  }, [selectedLocId]);

  // Debounced search + UTC bounds shared by client filtering and API queries.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedPlateQ(plateFilters.q.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [plateFilters.q]);

  const plateApiParams = React.useMemo(
    () =>
      plateQueryParams(
        resolvePlateBounds({ ...plateFilters, q: debouncedPlateQ })
      ),
    [debouncedPlateQ, plateFilters.range, plateFilters.from, plateFilters.to]
  );
  const plateClientBounds = React.useMemo(
    () => resolvePlateBounds(plateFilters),
    [plateFilters.q, plateFilters.range, plateFilters.from, plateFilters.to]
  );
  const filteredCctvEvents = React.useMemo(
    () => cctvEvents.filter((event) => matchesPlateFilters(event, plateClientBounds)),
    [cctvEvents, plateClientBounds]
  );
  const filteredCameraEvents = React.useMemo(
    () => cameraEvents.filter((event) => matchesPlateFilters(event, plateClientBounds)),
    [cameraEvents, plateClientBounds]
  );

  // Laser-scan entrance for brand-new detections only. The first loaded snapshot
  // of each context seeds the baseline silently; rows that arrive later inside
  // either list get the laser scan, including pending rows under Needs Review.
  const cctvContextKey = `${selectedLocId ?? ''}|${plateApiParams}|${demoMode ? 'demo' : 'live'}`;
  const cameraContextKey = `${selectedCameraId ?? ''}|${plateApiParams}|${demoMode ? 'demo' : 'live'}`;
  const freshDetectionIds = useLaserScanTracking({
    events: cctvEvents,
    contextKey: cctvContextKey,
    loading: loading || cctvReadyKey !== cctvContextKey,
  });
  const freshCameraDetectionIds = useLaserScanTracking({
    events: cameraEvents,
    contextKey: cameraContextKey,
    loading: cameraReadyKey !== cameraContextKey,
  });

  // Live time-lapse ticker for visible detection rows.
  useEffect(() => {
    if (section !== 'cctv' && section !== 'dashboard') return;
    const timer = window.setInterval(() => setPlateNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [section]);

  // Load camera events when a camera is selected or filters change.
  useEffect(() => {
    const requestKey = cameraContextKey;
    if (!selectedCameraId) {
      setCameraEvents([]);
      setCameraTotal(0);
      setCameraReadyKey(requestKey);
      return;
    }
    let cancelled = false;
    const filterPart = plateApiParams ? `&${plateApiParams}` : '';
    void apiRequest<{ events: CctvEventRecord[]; total?: number }>(
      `/api/cctv-events?cameraId=${selectedCameraId}&limit=100${filterPart}`
    )
      .then((res) => {
        if (cancelled) return;
        setCameraEvents(res.events);
        setCameraTotal(res.total ?? res.events.length);
        setCameraReadyKey(requestKey);
      })
      .catch(() => {
        if (cancelled) return;
        setCameraEvents([]);
        setCameraTotal(0);
        setCameraReadyKey(requestKey);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCameraId, plateApiParams, cameraContextKey]);

  // Query backend with q/from/to/locationId when filters change (Manager + Admin scoped).
  useEffect(() => {
    if (demoMode || section !== 'cctv') return;
    const requestKey = cctvContextKey;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      params.set('limit', '100');
      if (selectedLocId) params.set('locationId', String(selectedLocId));
      if (plateApiParams) {
        const extra = new URLSearchParams(plateApiParams);
        extra.forEach((value, key) => params.set(key, value));
      }
      void apiRequest<{ events: CctvEventRecord[]; total?: number }>(
        `/api/cctv-events?${params.toString()}`
      )
        .then((res) => {
          if (cancelled) return;
          startTransition(() => {
            setCctvEvents(res.events);
            setCctvTotal(res.total ?? res.events.length);
            setCctvReadyKey(requestKey);
          });
        })
        .catch(() => {
          if (cancelled) return;
          setCctvReadyKey(requestKey);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [demoMode, section, selectedLocId, plateApiParams, cctvContextKey]);

  // True while at least one assigned camera is enabled for scanning, or the
  // ANPR worker reports a live stream. Used to start the live plate poll.
  const anyCameraScanning =
    cameras.some((cam) => cam.enabled) ||
    Object.values(workerCameras).some((worker) => worker.online && worker.state === 'streaming');

  // Zone list for the camera form's optional zone picker.
  useEffect(() => {
    if (!selectedLocId) {
      setZones([]);
      return;
    }
    void apiRequest<{ zones: ParkingZone[] }>(`/api/manager/locations/${selectedLocId}/slots`)
      .then((res) => setZones(res.zones))
      .catch(() => setZones([]));
  }, [selectedLocId]);

  // Live plate poll (2 s): new reads from anpr_worker appear without a page
  // refresh. Uses a chained timeout so slow requests never pile up, and skips
  // work in Demo Mode or while the tab is hidden.
  const telemetrySignatureRef = React.useRef('');
  useEffect(() => {
    if (demoMode || !anyCameraScanning) return;
    if (section !== 'dashboard' && section !== 'cctv') return;
    const eventQuery = `${selectedLocId ? `?limit=100&locationId=${selectedLocId}` : '?limit=100'}${
      plateApiParams ? `${selectedLocId ? '&' : '?'}${plateApiParams}` : ''
    }`;
    let cancelled = false;
    let timeoutId: number | null = null;

    const poll = async () => {
      if (!cancelled && document.visibilityState === 'visible') {
        try {
          const res = await apiRequest<{ events: CctvEventRecord[]; total?: number }>(
            `/api/cctv-events${eventQuery}`
          );
          if (cancelled) return;
          const nextTotal = res.total ?? res.events.length;
          const signature = `${res.events[0]?.id ?? 0}:${res.events.length}:${nextTotal}`;
          startTransition(() => {
            setCctvEvents(res.events);
            setCctvTotal(nextTotal);
          });
          if (signature !== telemetrySignatureRef.current) {
            telemetrySignatureRef.current = signature;
            window.dispatchEvent(new CustomEvent('slotix:telemetry-sync'));
          }
          if (selectedCameraId) {
            const camRes = await apiRequest<{ events: CctvEventRecord[]; total?: number }>(
              `/api/cctv-events?cameraId=${selectedCameraId}&limit=100${
                plateApiParams ? `&${plateApiParams}` : ''
              }`
            );
            if (cancelled) return;
            startTransition(() => {
              setCameraEvents(camRes.events);
              setCameraTotal(camRes.total ?? camRes.events.length);
            });
          }
        } catch {
          // Keep the last good snapshot on a temporary network error.
        }
      }
      if (!cancelled) {
        timeoutId = window.setTimeout(() => {
          void poll();
        }, 2_000);
      }
    };

    timeoutId = window.setTimeout(() => {
      void poll();
    }, 2_000);
    return () => {
      cancelled = true;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    };
  }, [selectedCameraId, anyCameraScanning, selectedLocId, section, demoMode, plateApiParams]);

  const handleSavePlate = async (eventId: number) => {
    const normalized = plateDraft.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!normalized) {
      notify('Enter a plate number before saving.', 'error');
      return;
    }
    setBusyKey(`plate-${eventId}`);
    try {
      const res = await apiRequest<{ event?: { plateText?: string } }>(
        `/api/cctv-events/${eventId}/plate`,
        { method: 'PATCH', body: { plateText: normalized } }
      );
      const savedPlate = (res.event?.plateText || normalized).toUpperCase();
      // Mark the edited plate as corrected + confirmed, so a clean Indian plate
      // moves from Needs Review into All Recent Plate Detections at once.
      const apply = (ev: CctvEventRecord): CctvEventRecord =>
        ev.id === eventId
          ? { ...ev, plateText: savedPlate, reviewStatus: 'confirmed' }
          : ev;
      setCctvEvents((prev) => prev.map(apply));
      setCameraEvents((prev) => prev.map(apply));
      setEditingEventId(null);
      setPlateDraft('');
      notify('Plate updated and warning cleared.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update the plate.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const isMissingEndpoint = (err: unknown): boolean =>
    err instanceof ApiError &&
    err.status === 404 &&
    /api endpoint not found|not found/i.test(err.message);

  /** Fallback delete path when an older backend lacks the delete route. */
  const deleteEventDirect = async (id: number): Promise<void> => {
    if (!supabase) throw new ApiError('Delete endpoint is not available on this server.', 404);
    const { error } = await supabase.from('cctv_events').delete().eq('id', id);
    if (error) throw new Error(error.message);
  };

  const deleteEventsDirect = async (ids: number[]): Promise<void> => {
    if (!supabase) throw new ApiError('Bulk delete endpoint is not available on this server.', 404);
    const { error } = await supabase.from('cctv_events').delete().in('id', ids);
    if (error) throw new Error(error.message);
  };

  const handleDeleteEvent = async (ev: CctvEventRecord) => {
    if (!canDeleteDetections) return;
    const key = `delete-event-${ev.id}`;
    const previousCctv = cctvEvents;
    const previousCamera = cameraEvents;
    const previousCctvTotal = cctvTotal;
    const previousCameraTotal = cameraTotal;
    const wasInCameraList = cameraEvents.some((row) => row.id === ev.id);
    setBusyKey(key);
    setCctvEvents((prev) => prev.filter((row) => row.id !== ev.id));
    setCameraEvents((prev) => prev.filter((row) => row.id !== ev.id));
    setCctvTotal((prev) => Math.max(0, prev - 1));
    if (wasInCameraList) setCameraTotal((prev) => Math.max(0, prev - 1));
    if (editingEventId === ev.id) {
      setEditingEventId(null);
      setPlateDraft('');
    }
    try {
      try {
        await apiRequest(`/api/cctv-events/${ev.id}`, { method: 'DELETE' });
      } catch (err) {
        if (!isMissingEndpoint(err)) throw err;
        // Older server builds may only expose the plate-detections alias.
        try {
          await apiRequest(`/api/plate-detections/${ev.id}`, { method: 'DELETE' });
        } catch (aliasErr) {
          if (!isMissingEndpoint(aliasErr)) throw aliasErr;
          await deleteEventDirect(ev.id);
        }
      }
      notify('Plate detection deleted.', 'success');
      window.dispatchEvent(new CustomEvent('slotix:telemetry-sync'));
      window.dispatchEvent(
        new CustomEvent('slotix:cctv-events-changed', {
          detail: { source: 'manager', deletedIds: [ev.id] },
        })
      );
    } catch (err) {
      setCctvEvents(previousCctv);
      setCameraEvents(previousCamera);
      setCctvTotal(previousCctvTotal);
      setCameraTotal(previousCameraTotal);
      notify(err instanceof Error ? err.message : 'Unable to delete the detection.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleBulkDeleteEvents = async (ids: number[], scopeLabel: string) => {
    if (!canDeleteDetections) return;
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) return;
    const idSet = new Set(uniqueIds);
    const previousCctv = cctvEvents;
    const previousCamera = cameraEvents;
    const previousCctvTotal = cctvTotal;
    const previousCameraTotal = cameraTotal;
    const removedFromCamera = cameraEvents.filter((row) => idSet.has(row.id)).length;
    setBusyKey('bulk-delete-events');
    setCctvEvents((prev) => prev.filter((row) => !idSet.has(row.id)));
    setCameraEvents((prev) => prev.filter((row) => !idSet.has(row.id)));
    setCctvTotal((prev) => Math.max(0, prev - uniqueIds.length));
    if (removedFromCamera > 0) {
      setCameraTotal((prev) => Math.max(0, prev - removedFromCamera));
    }
    if (editingEventId !== null && idSet.has(editingEventId)) {
      setEditingEventId(null);
      setPlateDraft('');
    }
    try {
      let res: { ok?: boolean; deletedIds?: number[]; deniedIds?: number[] } | null = null;
      try {
        res = await apiRequest<{ ok?: boolean; deletedIds?: number[]; deniedIds?: number[] }>(
          '/api/cctv-events/bulk-delete',
          { method: 'POST', body: { ids: uniqueIds } }
        );
      } catch (err) {
        if (!isMissingEndpoint(err)) throw err;
        // Older server builds may only expose the plate-detections alias.
        try {
          res = await apiRequest<{ ok?: boolean; deletedIds?: number[]; deniedIds?: number[] }>(
            '/api/plate-detections/bulk-delete',
            { method: 'POST', body: { ids: uniqueIds } }
          );
        } catch (aliasErr) {
          if (!isMissingEndpoint(aliasErr)) throw aliasErr;
          await deleteEventsDirect(uniqueIds);
        }
      }
      const denied = res?.deniedIds?.length ?? 0;
      const syncedIds = res?.deletedIds ?? uniqueIds;
      window.dispatchEvent(new CustomEvent('slotix:telemetry-sync'));
      window.dispatchEvent(
        new CustomEvent('slotix:cctv-events-changed', {
          detail: { source: 'manager', deletedIds: syncedIds },
        })
      );
      if (denied > 0) {
        notify(
          `${uniqueIds.length - denied} detection(s) deleted; ${denied} skipped (no access or already removed).`,
          'success'
        );
      } else {
        notify(
          `${uniqueIds.length} detection${uniqueIds.length === 1 ? '' : 's'} deleted from ${scopeLabel}.`,
          'success'
        );
      }
    } catch (err) {
      setCctvEvents(previousCctv);
      setCameraEvents(previousCamera);
      setCctvTotal(previousCctvTotal);
      setCameraTotal(previousCameraTotal);
      notify(err instanceof Error ? err.message : 'Unable to delete the selected detections.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  // Keep AI & CCTV detection lists in sync when records are deleted in Vehicle Logbook.
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string; deletedIds?: number[] }>).detail;
      if (!detail || detail.source === 'manager' || !Array.isArray(detail.deletedIds) || detail.deletedIds.length === 0) {
        return;
      }
      const deletedSet = new Set(detail.deletedIds);
      setCctvEvents((prev) => {
        const next = prev.filter((row) => !deletedSet.has(row.id));
        const removed = prev.length - next.length;
        if (removed > 0) setCctvTotal((total) => Math.max(0, total - removed));
        return next;
      });
      setCameraEvents((prev) => {
        const next = prev.filter((row) => !deletedSet.has(row.id));
        const removed = prev.length - next.length;
        if (removed > 0) setCameraTotal((total) => Math.max(0, total - removed));
        return next;
      });
    };
    window.addEventListener('slotix:cctv-events-changed', handler);
    return () => window.removeEventListener('slotix:cctv-events-changed', handler);
  }, []);

  /** Stops or resumes both the browser preview and the worker scan for a camera. */
  const handleSetCameraPaused = async (cameraId: number, paused: boolean) => {
    setPausedCameraIds((prev) =>
      paused ? (prev.includes(cameraId) ? prev : [...prev, cameraId]) : prev.filter((id) => id !== cameraId)
    );
    const applyEnabled = (enabled: boolean) => {
      setCameras((prev) =>
        prev.map((cam) => (cam.id === cameraId ? { ...cam, enabled, status: enabled ? 'enabled' : 'disabled' } : cam))
      );
      setSelectedCamera((prev) =>
        prev && prev.id === cameraId
          ? { ...prev, enabled, status: enabled ? 'enabled' : 'disabled' }
          : prev
      );
    };
    applyEnabled(!paused);
    try {
      const res = await apiRequest<{ camera?: CameraRecord }>(`/api/cameras/${cameraId}`, {
        method: 'PATCH',
        body: { enabled: !paused },
      });
      if (res.camera) applyEnabled(res.camera.enabled);
      notify(
        paused
          ? 'Camera stopped. Preview and scanning stay paused until you start it again.'
          : 'Camera resumed. Preview and scanning are starting.',
        'success'
      );
    } catch (err) {
      applyEnabled(paused);
      setPausedCameraIds((prev) =>
        paused ? prev.filter((id) => id !== cameraId) : prev.includes(cameraId) ? prev : [...prev, cameraId]
      );
      notify(err instanceof Error ? err.message : 'Unable to change the camera state.', 'error');
    }
  };

  const isCameraPaused = (cam: { id: number; enabled: boolean }) =>
    !cam.enabled || pausedCameraIds.includes(cam.id);

  // Camera CRUD handlers
  const handleCreateCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('create-camera');
    try {
      const isVideo = newCamera.sourceType === 'video';
      const source = newCamera.rtspUrl.trim();
      const uploadVideo = isVideo && newVideoFile ? newVideoFile : null;
      if (isVideo && !uploadVideo && !source) {
        throw new Error('Enter a video file path or choose a video file to upload.');
      }
      if (uploadVideo && uploadVideo.size === 0) {
        throw new Error('The selected video file is empty (0 B). Choose a real video file.');
      }
      const res = await apiRequest<{ camera: CameraRecord }>('/api/cameras', {
        method: 'POST',
        body: {
          name: newCamera.name,
          sourceType: newCamera.sourceType,
          rtspUrl: uploadVideo ? undefined : source || undefined,
          username: !isVideo ? newCamera.username.trim() || undefined : undefined,
          password: !isVideo && newCamera.username.trim() ? newCamera.password : undefined,
          locationId: Number(newCamera.locationId),
          zoneId: newCamera.zoneId ? Number(newCamera.zoneId) : null,
          direction: newCamera.direction,
          enabled: newCamera.enabled,
        },
      });
      if (uploadVideo) {
        const headers = await getAuthHeaders();
        const form = new FormData();
        form.append('video', uploadVideo);
        const upload = await fetch(`/api/cameras/${res.camera.id}/video`, {
          method: 'POST',
          headers,
          body: form,
        });
        if (!upload.ok) {
          const data = await upload.json().catch(() => null);
          // Remove the just-created camera so an empty shell is never left behind.
          await apiRequest(`/api/cameras/${res.camera.id}`, { method: 'DELETE' }).catch(
            () => undefined
          );
          throw new Error(
            (data && typeof data.error === 'string' && data.error) ||
              `Video upload failed (${upload.status}). The camera was not created.`
          );
        }
      }
      notify(`Camera "${res.camera.name}" created and scanning started.`, 'success');
      resetNewCamera('rtsp');
      setNewVideoFile(null);
      setShowCameraForm(false);
      await loadDashboardAndAll();
      onDataMutated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create camera.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const openCameraEdit = (cam: CameraRecord) => {
    const isVideo = cam.sourceType === 'video';
    setCameraEdit({
      name: cam.name,
      sourceType: isVideo ? 'video' : 'rtsp',
      source: (isVideo ? cam.videoPath : cam.rtspUrl) || '',
      username: cam.username || '',
      password: '',
      direction: (cam.direction as 'entry' | 'exit' | 'both') || 'both',
      enabled: cam.enabled,
    });
    setEditVideoFile(null);
    setEditingCamera(true);
  };

  const handleUpdateCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCameraId) return;
    setBusyKey('update-camera');
    try {
      const isVideo = cameraEdit.sourceType === 'video';
      const previousSource = (
        (selectedCamera?.sourceType === 'video' ? selectedCamera?.videoPath : selectedCamera?.rtspUrl) ||
        ''
      ).trim();
      const source = cameraEdit.source.trim();
      const sourceChanged = source !== previousSource;
      if (editVideoFile && editVideoFile.size === 0) {
        throw new Error('The selected video file is empty (0 B). Choose a real video file.');
      }
      if (isVideo && selectedCamera?.sourceType !== 'video' && !source && !editVideoFile) {
        throw new Error('Enter a video file path or choose a video file to upload.');
      }
      let saved = (
        await apiRequest<{ camera: CameraRecord }>(`/api/cameras/${selectedCameraId}`, {
          method: 'PATCH',
          body: {
            name: cameraEdit.name,
            sourceType: cameraEdit.sourceType,
            ...(sourceChanged && source ? { rtspUrl: source } : {}),
            username: isVideo ? '' : cameraEdit.username.trim(),
            ...(!isVideo && cameraEdit.password ? { password: cameraEdit.password } : {}),
            direction: cameraEdit.direction,
            enabled: cameraEdit.enabled,
          },
        })
      ).camera;
      if (isVideo && editVideoFile) {
        const headers = await getAuthHeaders();
        const form = new FormData();
        form.append('video', editVideoFile);
        const upload = await fetch(`/api/cameras/${selectedCameraId}/video?replace=1`, {
          method: 'POST',
          headers,
          body: form,
        });
        if (!upload.ok) {
          const data = await upload.json().catch(() => null);
          throw new Error(
            (data && typeof data.error === 'string' && data.error) ||
              `Video upload failed (${upload.status}).`
          );
        }
        const fresh = await apiRequest<{ camera: CameraRecord }>(
          `/api/cameras/${selectedCameraId}`
        ).catch(() => null);
        if (fresh) saved = fresh.camera;
      }
      setSelectedCamera(saved);
      setCredUsername(saved.username || '');
      setCredPassword('');
      setEditingCamera(false);
      setEditVideoFile(null);
      notify('Camera updated.', 'success');
      await loadDashboardAndAll();
      onDataMutated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update camera.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  /** Saves the camera's RTSP sign-in (401-protected streams). */
  const handleSaveCameraCredentials = async () => {
    if (!selectedCameraId) return;
    setBusyKey('save-camera-creds');
    try {
      const res = await apiRequest<{ camera: CameraRecord }>(`/api/cameras/${selectedCameraId}`, {
        method: 'PATCH',
        body: {
          username: credUsername.trim(),
          ...(credPassword ? { password: credPassword } : {}),
        },
      });
      setSelectedCamera((prev) => (prev ? { ...prev, ...res.camera } : res.camera));
      setCredPassword('');
      notify('Camera sign-in saved. Test the stream to confirm the connection.', 'success');
      await loadDashboardAndAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save camera sign-in.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteCamera = async (cameraId: number) => {
    if (!confirm('Delete this camera and stop its scanning?')) return;
    setBusyKey(`delete-camera-${cameraId}`);
    try {
      await apiRequest(`/api/cameras/${cameraId}`, { method: 'DELETE' });
      notify('Camera deleted.', 'success');
      setSelectedCameraId(null);
      setSelectedCamera(null);
      await loadDashboardAndAll();
      onDataMutated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete camera.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleTestCameraStream = async (cameraId: number) => {
    setBusyKey(`test-camera-${cameraId}`);
    try {
      const cam = cameras.find((row) => row.id === cameraId);
      if (cam && isCameraPaused(cam)) {
        await handleSetCameraPaused(cameraId, false);
      }
      await apiRequest(`/api/cameras/${cameraId}/test`, { method: 'POST' });
      notify('RTSP stream test successful - frame captured.', 'success');
      setLatestFrameSuccess(true);
      setTimeout(() => setLatestFrameSuccess(false), 3000);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'RTSP stream test failed.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAttachVideo = async (cameraId: number) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size === 0) {
        notify('The selected video file is empty (0 B). Choose a real video file.', 'error');
        return;
      }
      setBusyKey(`video-camera-${cameraId}`);
      try {
        const headers = await getAuthHeaders();
        const form = new FormData();
        form.append('video', file);
        const res = await fetch(`/api/cameras/${cameraId}/video`, { method: 'POST', headers, body: form });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          throw new Error((data && typeof data.error === 'string' && data.error) || `Upload failed (${res.status})`);
        }
        notify('Uploaded ANPR video attached. ANPR scanning will use it.', 'success');
        await loadDashboardAndAll();
        onDataMutated();
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Video upload failed.', 'error');
      } finally {
        setBusyKey(null);
      }
    };
    input.click();
  };

  const handleDetachVideo = async (cameraId: number) => {
    setBusyKey(`video-camera-${cameraId}`);
    try {
      await apiRequest(`/api/cameras/${cameraId}/video`, { method: 'DELETE' });
                notify('Uploaded video removed.', 'success');
      await loadDashboardAndAll();
      onDataMutated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to remove video.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const refreshLane = useRefreshAnimation();
  const reducedMotion = useReducedMotion();
  // Shared delete-row collapse used by every detection list.
  const collapseExit = reducedMotion
    ? { opacity: 0 }
    : {
        opacity: 0,
        x: 12,
        height: 0,
        paddingTop: 0,
        paddingBottom: 0,
        overflow: 'hidden' as const,
      };
  const collapseTransition = reducedMotion
    ? { duration: 0 }
    : { duration: 0.24, ease: [0.42, 0, 0.58, 1] as [number, number, number, number] };

  const sectionMeta: Record<ManagerSection, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
    dashboard: { label: 'Location Dashboard', icon: LayoutDashboard },
    cctv: { label: 'AI & CCTV Monitoring', icon: Camera },
    time: { label: 'Time Monitoring', icon: AlertTriangle },
    logbook: { label: 'Vehicle Logbook', icon: BookOpen },
    feedback: { label: 'Reports & Feedback', icon: LifeBuoy },
    settings: { label: 'Settings & Profile', icon: Wrench },
  };
  const ActiveSectionIcon = sectionMeta[section].icon;

  const locationChoices =
    authAssignedLocations.length > 0
      ? authAssignedLocations.map((location) => ({
          id: location.locationId,
          code: location.code,
          name: location.name,
        }))
      : (dashboard?.locations || []).map((location) => ({
          id: location.id,
          code: location.code,
          name: location.name,
        }));

  // Newest plate read per camera, so each camera card shows a live badge even
  // when the detail drawer is closed. Built from the 2-second poll.
  const latestPlateByCamera = new Map<
    number,
    { plate: string; at: string; fresh: boolean; eventType?: string | null }
  >();
  for (const event of cctvEvents) {
    const cameraId = Number(event.sourceCameraId);
    if (!Number.isInteger(cameraId) || !event.plateText) continue;
    if (latestPlateByCamera.has(cameraId)) continue;
    latestPlateByCamera.set(cameraId, {
      plate: event.plateText,
      at: event.eventTimestamp,
      fresh: Date.now() - new Date(event.eventTimestamp).getTime() < 30_000,
      eventType: event.eventType,
    });
  }

  // Accurate/clean plates stay in All Recent Plate Detections. Half, malformed
  // and low-confidence reads are grouped under Needs Review until corrected.
  const cleanEvents: CctvEventRecord[] = [];
  const reviewEvents: CctvEventRecord[] = [];
  for (const ev of filteredCctvEvents) {
    if (isCleanPlate(ev)) cleanEvents.push(ev);
    else reviewEvents.push(ev);
  }

  // Selected camera first, so its ROI strip shows only that stream's reads.
  const roiEvents = selectedCameraId ? filteredCameraEvents : filteredCctvEvents;

  // Demo reads lead the ROI strip so a rehearsal never shows an empty feed.
  const roiDetections: RoiDetection[] = React.useMemo(
    () => [
      ...demoDetections.map<RoiDetection>((row) => ({
        id: row.id,
        plateText: row.plateText,
        confidence: row.confidence,
        timestamp: row.timestamp,
        cameraName: row.cameraName,
        cropEventId: null,
      })),
      ...roiEvents
        .filter((event) => Boolean(event.plateText))
        .slice(0, 12)
        .map<RoiDetection>((event) => ({
          id: `event-${event.id}`,
          plateText: event.plateText ?? '',
          confidence: event.confidence ?? 0,
          timestamp: event.eventTimestamp,
          cameraName: event.cameraName ?? event.sourceCameraId,
          cropEventId: event.id,
        })),
    ],
    [demoDetections, roiEvents]
  );

  return (
    <div className="flex-1 flex flex-col min-h-[calc(100vh-57px)] bg-transparent">
      {/* Main Panel */}
      <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <div>
        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <ActiveSectionIcon className="w-5 h-5 text-[#e07a5f] shrink-0" />
              <h1 className="text-xl lg:text-2xl font-bold text-[#f8fafc] truncate">
                {sectionMeta[section].label}
              </h1>
            </div>
            <p className="text-xs text-[#94a3b8] mt-1">
              Scoped strictly to your {locationChoices.length} assigned parking{' '}
              {locationChoices.length === 1 ? 'facility' : 'facilities'}
              {locationChoices.length > 0 && (
                <span className="ml-2 font-mono text-[#e07a5f]">
                  ({locationChoices.map((l) => l.code).join(' · ')})
                </span>
              )}
            </p>
          </div>
          {/* Ops panels own their own data load, so only one refresh control is shown. */}
          {!['time', 'feedback', 'settings'].includes(section) && (
            <MorphActionButton
              type="button"
              variant="secondary"
              size="sm"
              label="Refresh"
              actionIcon={Check}
              loadingIcon={<RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />}
              loading={refreshLane.isRefreshing}
              onClick={() => void refreshLane.run(() => loadDashboardAndAll())}
              className="rounded-lg px-3 py-2"
            />
          )}
        </div>
        <RefreshParkingLane
          isRefreshing={refreshLane.isRefreshing && !['time', 'feedback', 'settings'].includes(section)}
        />
        </div>

        {/* Each tab slides up on switch; the header stays mounted for instant clicks. */}
        <AnimatePresence mode="wait">
          <motion.div
            key={section}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={TAB_CONTAINER_TRANSITION}
            className="space-y-5"
          >
        {/* 1. LOCATION DASHBOARD */}
        {section === 'dashboard' && !dashboard && loading && <DashboardSkeleton />}

        {section === 'dashboard' && dashboard && (
          <ManagerDashboardPanels
            summary={dashboard.summary}
            locations={dashboard.locations}
            ops={opsSnapshot}
            analytics={analyticsSnapshot}
            camerasCount={cameras.length}
            liveEvents={cctvEvents}
            selectedLocationId={selectedLocId}
            liveMetrics={slotCapacity}
            onSelectSection={(next) => onSelectSection?.(next)}
          />
        )}

        {/* 4. RTSP CAMERAS & ANPR */}
        {section === 'cctv' && loading && cameras.length === 0 && cctvEvents.length === 0 && (
          <DashboardSkeleton />
        )}
        {section === 'cctv' && (!loading || cameras.length > 0 || cctvEvents.length > 0) && (
          <StaggerView className="space-y-5">
            {/* Live slot summary for the active facility only. */}
            {!demoMode && slotCapacity && slotCapacity.locationId === selectedLocId && (
              <div className="rounded-xl border border-[#262932] bg-[#13151b] px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-[#94a3b8]">Total Slots</span>
                  <span className="font-mono font-bold text-white">
                    <RollingNumber value={slotCapacity.totalCapacity} />
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[#94a3b8]">Occupied</span>
                  <span className="font-mono font-bold text-[#f28c6b]">
                    <RollingNumber value={slotCapacity.occupied} />
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[#94a3b8]">Remaining</span>
                  <span className="font-mono font-bold text-emerald-300">
                    <RollingNumber value={slotCapacity.remaining} />
                  </span>
                </div>
                {slotCapacity.full && (
                  <span className="slotix-full-pulse inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-300">
                    <span aria-hidden="true" className="slotix-full-pulse__ring" />
                    <span aria-hidden="true" className="slotix-full-pulse__dot" />
                    <span className="relative">FULL</span>
                  </span>
                )}
              </div>
            )}
            {/* Camera List + CRUD */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(340px,0.6fr)] xl:items-start">
              {/* Camera List */}
              <div className="min-w-0 space-y-4 xl:order-2">
                {selectedCamera &&
                  selectedCamera.sourceType === 'video' &&
                  selectedCamera.videoOriginalName && <VideoInfoPanel cameraId={selectedCamera.id} />}
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-[#e07a5f]" />
                    RTSP Cameras ({cameras.length})
                  </h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      title="Restart the local ANPR worker and clear its plate cooldowns"
                      onClick={() => {
                        void apiRequest<{ ok: boolean }>('/api/anpr/worker/restart', { method: 'POST' })
                          .then(() =>
                            notify('ANPR worker restarted. It rescans every camera now.', 'success')
                          )
                          .catch((err: unknown) =>
                            notify(
                              err instanceof Error ? err.message : 'Unable to restart the ANPR worker.',
                              'error'
                            )
                          );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#2e323c] bg-[#13151b] hover:border-[#e07a5f] px-3 py-1.5 text-xs font-semibold text-[#cbd5e1] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Restart Worker
                    </button>
                    <MorphActionButton
                      type="button"
                      variant="copper"
                      size="sm"
                      label="Add RTSP Camera"
                      actionIcon={Check}
                      loadingIcon={<Video className="h-4 w-4 animate-pulse" aria-hidden="true" />}
                      onClick={() => {
                        setShowCameraForm(true);
                        resetNewCamera('rtsp');
                      }}
                      className="rounded-lg px-3 py-1.5"
                    >
                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Add RTSP Camera</span>
                    </MorphActionButton>
                    <MorphActionButton
                      type="button"
                      variant="secondary"
                      size="sm"
                      label="Add Uploaded Video Camera"
                      actionIcon={Check}
                      loadingIcon={<Video className="h-4 w-4 animate-pulse" aria-hidden="true" />}
                      onClick={() => {
                        setShowCameraForm(true);
                        resetNewCamera('video');
                      }}
                      className="rounded-lg px-3 py-1.5"
                    >
                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Add Video Camera</span>
                    </MorphActionButton>
                  </div>
                </div>

                {/* Add Camera Form */}
                {showCameraForm && (
                  <form onSubmit={handleCreateCamera} className="rounded-xl bg-[#13151b] border border-[#262932] p-4 space-y-3">
                    <h3 className="text-xs font-semibold text-[#f8fafc]">
                      Add {newCamera.sourceType === 'video' ? 'Video' : 'RTSP'} Camera
                    </h3>
                    <div className="flex gap-2">
                      {(['rtsp', 'video'] as const).map((type) => (
                        <button
                          key={type}
                          type="button"
                          onClick={() =>
                            setNewCamera({ ...newCamera, sourceType: type, rtspUrl: '' })
                          }
                          className={`rounded-lg border px-3 py-1.5 text-[11px] font-semibold cursor-pointer ${
                            newCamera.sourceType === type
                              ? 'border-[#e07a5f] bg-[#e07a5f]/10 text-[#e07a5f]'
                              : 'border-[#2e323c] bg-[#13151b] text-[#94a3b8]'
                          }`}
                        >
                          {type === 'rtsp' ? 'RTSP URL + sign-in' : 'Video file path / upload'}
                        </button>
                      ))}
                    </div>
                    <div className="grid gap-3">
                      <div className="grid grid-cols-2 gap-3">
                        <label className="space-y-1">
                          <span className="text-[11px] text-[#94a3b8]">Camera Name</span>
                          <input
                            type="text"
                            value={newCamera.name}
                            onChange={(e) => setNewCamera({ ...newCamera, name: e.target.value })}
                            placeholder="Entry Gate Camera"
                            className="w-full rounded-lg bg-[#13151b] border border-[#2e323c] px-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b]"
                            required
                          />
                        </label>
                        <div className="space-y-1">
                          <span className="block text-[11px] text-[#94a3b8]">Location</span>
                          <GlassSelect
                            aria-label="Location"
                            value={newCamera.locationId}
                            onChange={(e) => setNewCamera({ ...newCamera, locationId: e.target.value })}
                            className="w-full text-xs"
                          >
                            <option value="">Select location...</option>
                            {locationChoices.map((loc) => (
                              <option key={loc.id} value={loc.id}>
                                {loc.name}
                              </option>
                            ))}
                          </GlassSelect>
                        </div>
                      </div>
                      <label className="space-y-1">
                        <span className="text-[11px] text-[#94a3b8]">
                          {newCamera.sourceType === 'video'
                            ? 'Video file path or webcam'
                            : 'RTSP URL'}
                        </span>
                        <input
                          type="text"
                          value={newCamera.rtspUrl}
                          onChange={(e) => setNewCamera({ ...newCamera, rtspUrl: e.target.value })}
                          placeholder={
                            newCamera.sourceType === 'video'
                              ? 'C:\\path\\to\\your-video.mp4  ·  0'
                              : 'rtsp://192.168.1.100:8554/live'
                          }
                          className="w-full rounded-lg bg-[#13151b] border border-[#2e323c] px-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b] font-mono"
                          required={newCamera.sourceType === 'rtsp' || !newVideoFile}
                        />
                        <p className="text-[10px] text-[#64748b]">
                          {newCamera.sourceType === 'video'
                            ? 'Enter a local video path (quotes are removed) or choose a video file below. The worker loops the video for plate scanning.'
                            : 'Enter the RTSP address. You can add the sign-in below, or put user:pass@ inside the URL.'}
                        </p>
                      </label>
                      {newCamera.sourceType === 'video' && (
                        <label className="space-y-1">
                          <span className="text-[11px] text-[#94a3b8]">Or upload a video file</span>
                          <input
                            type="file"
                            accept="video/*,.mp4,.mov,.mkv,.avi,.webm,.m4v"
                            onChange={(e) => {
                              const file = e.target.files?.[0] ?? null;
                              if (file && file.size === 0) {
                                notify(
                                  'The selected video file is empty (0 B). Choose a real video file.',
                                  'error'
                                );
                                e.target.value = '';
                                setNewVideoFile(null);
                                return;
                              }
                              setNewVideoFile(file);
                            }}
                            className="w-full rounded-lg bg-[#13151b] border border-[#2e323c] px-3 py-2 text-xs text-[#f8fafc]"
                          />
                          {newVideoFile && (
                            <p className="text-[10px] text-[#e07a5f]">{newVideoFile.name}</p>
                          )}
                        </label>
                      )}
                      {newCamera.sourceType === 'rtsp' && (
                        <div className="grid grid-cols-2 gap-3">
                          <label className="space-y-1">
                            <span className="text-[11px] text-[#94a3b8]">Camera username</span>
                            <input
                              type="text"
                              value={newCamera.username}
                              onChange={(e) => setNewCamera({ ...newCamera, username: e.target.value })}
                              placeholder="(only if the stream asks for a sign-in)"
                              autoComplete="off"
                              className="w-full rounded-lg bg-[#13151b] border border-[#2e323c] px-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] text-[#94a3b8]">Camera password</span>
                            <input
                              type="password"
                              value={newCamera.password}
                              onChange={(e) => setNewCamera({ ...newCamera, password: e.target.value })}
                              placeholder="Shown in the IP Camera app"
                              autoComplete="new-password"
                              className="w-full rounded-lg bg-[#13151b] border border-[#2e323c] px-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b]"
                            />
                          </label>
                        </div>
                      )}
                      <div className="space-y-1">
                        <span className="block text-[11px] text-[#94a3b8]">Zone (Optional)</span>
                        <GlassSelect
                          aria-label="Zone (Optional)"
                          value={newCamera.zoneId}
                          onChange={(e) => setNewCamera({ ...newCamera, zoneId: e.target.value })}
                          className="w-full text-xs"
                        >
                          <option value="">No zone</option>
                          {zones.map((zone) => (
                            <option key={zone.id} value={zone.id}>
                              {zone.name} · {zone.floor}
                            </option>
                          ))}
                        </GlassSelect>
                      </div>
                      <div className="space-y-1">
                        <span className="block text-[11px] text-[#94a3b8]">Detection direction</span>
                        <GlassSelect
                          aria-label="Detection direction"
                          value={newCamera.direction}
                          onChange={(e) =>
                            setNewCamera({
                              ...newCamera,
                              direction: e.target.value as 'entry' | 'exit' | 'both',
                            })
                          }
                          className="w-full text-xs"
                        >
                          <option value="both">Both (plate read only)</option>
                          <option value="entry">IN — Entry camera (opens sessions)</option>
                          <option value="exit">OUT — Exit camera (closes sessions)</option>
                        </GlassSelect>
                        <p className="text-[10px] text-[#64748b]">
                          Automatic entry/exit requires a single-direction camera. A bidirectional
                          camera records plate reads for operator review instead of guessing movement.
                        </p>
                      </div>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={newCamera.enabled}
                          onChange={(e) => setNewCamera({ ...newCamera, enabled: e.target.checked })}
                          className="rounded border-[#2e323c] bg-[#13151b] text-[#e07a5f]"
                        />
                        <span className="text-[11px] text-[#94a3b8]">Enable scanning (start immediately)</span>
                      </label>
                    </div>
                    <div className="flex gap-2">
                      <MorphActionButton
                        type="submit"
                        variant="copper"
                        label="Create Camera"
                        actionIcon={Check}
                        loadingIcon={<Video className="h-4 w-4 animate-pulse" aria-hidden="true" />}
                        loading={busyKey === 'create-camera'}
                        className="rounded-lg px-4 py-2"
                      >
                        <Camera className="h-4 w-4" aria-hidden="true" />
                        <span>Create Camera</span>
                      </MorphActionButton>
                      <button
                        type="button"
                        onClick={() => setShowCameraForm(false)}
                        className="rounded-lg bg-[#262932] hover:bg-[#2e323c] px-4 py-2 text-xs font-medium text-[#cbd5e1] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {/* Camera Cards */}
                {cameras.length === 0 ? (
                  <div className="rounded-xl bg-[#13151b] border border-[#262932] p-8 text-center text-xs text-[#94a3b8]">
                    No RTSP cameras configured. Add a camera to start ANPR plate scanning.
                  </div>
                ) : (
                  <div className="divide-y divide-[#262932]/80">
                    {cameras.map((cam) => (
                      <div
                        key={cam.id}
                        className="rounded-xl bg-[#13151b] border border-[#262932] p-4 hover:border-[#3a3f4b] cursor-pointer"
                        onClick={() => {
                          setSelectedCameraId(cam.id);
                          setSelectedCamera(cam);
                          setCredUsername(cam.username || '');
                          setCredPassword('');
                          setEditingCamera(false);
                          setEditVideoFile(null);
                          setLatestFrameSuccess(false);
                        }}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-[#cbd5e1] truncate">{cam.name}</span>
                              <CameraStatusPill
                                cam={cam}
                                worker={workerCameras[cam.id]}
                                workerInfo={workerInfo}
                              />
                              <CameraTelemetryPulse
                                cam={cam}
                                worker={workerCameras[cam.id]}
                                workerInfo={workerInfo}
                              />
                              {(() => {
                                const lastPlate = latestPlateByCamera.get(cam.id);
                                if (!lastPlate) return null;
                                return (
                                  <PlateBadge
                                    plate={lastPlate.plate}
                                    fresh={lastPlate.fresh}
                                    size="sm"
                                    showCopy={false}
                                    meta={formatRelativeTime(lastPlate.at)}
                                    className="shrink-0"
                                  />
                                );
                              })()}
                              {(() => {
                                const lastPlate = latestPlateByCamera.get(cam.id);
                                const dir = lastPlate?.eventType
                                  ? eventDirectionLabel(lastPlate.eventType)
                                  : cameraDirectionLabel(cam.direction);
                                return (
                                  <span
                                    className={`rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${dir.className}`}
                                  >
                                    {dir.label}
                                  </span>
                                );
                              })()}
                            </div>
                            <div className="font-mono text-[10px] text-[#64748b] mt-0.5 truncate">
                              {cam.sourceType === 'video'
                                ? `VIDEO: ${cam.videoOriginalName || cam.videoPath || 'uploaded video'}`
                                : cam.rtspUrl}
                            </div>
                            <div className="text-[10px] text-[#64748b] mt-0.5">
                              {cam.locationName} {cam.zoneName ? `· ${cam.zoneName}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleSetCameraPaused(cam.id, !isCameraPaused(cam));
                              }}
                              className="inline-flex items-center gap-1 rounded border border-[#2e323c] bg-[#13151b] hover:border-[#e07a5f] px-2 py-1 text-[10px] text-[#cbd5e1] cursor-pointer"
                              title={isCameraPaused(cam) ? 'Start camera preview and scanning' : 'Stop camera preview and scanning'}
                            >
                              {isCameraPaused(cam) ? <Play className="w-3 h-3" /> : <Square className="w-3 h-3" />}
                              {isCameraPaused(cam) ? 'Start' : 'Stop'}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleTestCameraStream(cam.id);
                              }}
                              disabled={busyKey === `test-camera-${cam.id}`}
                              className="inline-flex items-center gap-1 rounded border border-[#2e323c] bg-[#13151b] hover:border-[#e07a5f] px-2 py-1 text-[10px] text-[#cbd5e1] cursor-pointer disabled:opacity-50"
                              title="Test stream"
                            >
                              <Play className="w-3 h-3" />
                              Test
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (cam.hasVideo || cam.sourceType === 'video') handleDetachVideo(cam.id);
                                else handleAttachVideo(cam.id);
                              }}
                              disabled={busyKey === `video-camera-${cam.id}`}
                              className="inline-flex items-center gap-1 rounded border border-[#2e323c] bg-[#13151b] hover:border-[#e07a5f] px-2 py-1 text-[10px] text-[#cbd5e1] cursor-pointer disabled:opacity-50"
                              title={cam.hasVideo || cam.sourceType === 'video' ? 'Remove uploaded video' : 'Upload an ANPR video'}
                            >
                              <Plus className="w-3 h-3" />
                              {cam.hasVideo || cam.sourceType === 'video' ? 'Video' : 'Add video'}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteCamera(cam.id);
                              }}
                              disabled={busyKey === `delete-camera-${cam.id}`}
                              className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-2 py-1 text-[10px] text-rose-400 cursor-pointer disabled:opacity-50"
                              title="Delete camera"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Camera Detail / Recent Scans */}
              <div className="min-w-0 space-y-4 xl:order-1">
                {selectedCamera ? (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-white/[0.07] bg-[#13151b] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                          <Camera className="w-4 h-4 text-[#e07a5f]" />
                          {selectedCamera.name}
                        </h3>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openCameraEdit(selectedCamera)}
                            className="inline-flex items-center gap-1 rounded border border-[#2e323c] bg-[#13151b] hover:border-[#e07a5f] px-2 py-1 text-[10px] text-[#cbd5e1] cursor-pointer"
                          >
                            <Edit className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedCameraId(null)}
                            className="inline-flex items-center gap-1 rounded border border-[#2e323c] bg-[#13151b] hover:border-[#3a3f4b] px-2 py-1 text-[10px] text-[#cbd5e1] cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                            Close
                          </button>
                        </div>
                      </div>

                      {editingCamera && (
                        <form
                          onSubmit={handleUpdateCamera}
                          className="rounded-lg border border-[#262932] bg-[#090a0d]/60 p-3 space-y-2"
                        >
                          <div className="grid grid-cols-2 gap-2">
                            <label className="space-y-1">
                              <span className="text-[10px] text-[#94a3b8]">Camera name</span>
                              <input
                                type="text"
                                value={cameraEdit.name}
                                onChange={(e) => setCameraEdit({ ...cameraEdit, name: e.target.value })}
                                minLength={2}
                                required
                                className="w-full rounded-lg bg-[#090a0d] border border-[#2e323c] px-2.5 py-1.5 text-[11px] text-[#f8fafc]"
                              />
                            </label>
                            <div className="space-y-1">
                              <span className="block text-[10px] text-[#94a3b8]">Source type</span>
                              <GlassSelect
                                aria-label="Source type"
                                value={cameraEdit.sourceType}
                                onChange={(e) =>
                                  setCameraEdit({
                                    ...cameraEdit,
                                    sourceType: e.target.value as 'rtsp' | 'video',
                                    source: '',
                                  })
                                }
                                className="w-full text-[11px]"
                              >
                                <option value="rtsp">RTSP stream</option>
                                <option value="video">Video file / uploaded video</option>
                              </GlassSelect>
                            </div>
                          </div>
                          <label className="block space-y-1">
                            <span className="text-[10px] text-[#94a3b8]">
                              {cameraEdit.sourceType === 'video'
                                ? 'Video file path or webcam (leave blank to keep current video)'
                                : 'RTSP URL'}
                            </span>
                            <input
                              type="text"
                              value={cameraEdit.source}
                              onChange={(e) => setCameraEdit({ ...cameraEdit, source: e.target.value })}
                              placeholder={
                                cameraEdit.sourceType === 'video'
                                  ? 'C:\\path\\to\\your-video.mp4  ·  0'
                                  : 'rtsp://192.168.1.100:8554/live'
                              }
                              className="w-full rounded-lg bg-[#090a0d] border border-[#2e323c] px-2.5 py-1.5 text-[11px] text-[#f8fafc] font-mono"
                            />
                          </label>
                          {cameraEdit.sourceType === 'rtsp' ? (
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={cameraEdit.username}
                                onChange={(e) => setCameraEdit({ ...cameraEdit, username: e.target.value })}
                                placeholder="Username"
                                autoComplete="off"
                                aria-label="Edit camera username"
                                className="rounded-lg bg-[#090a0d] border border-[#2e323c] px-2.5 py-1.5 text-[11px] text-[#f8fafc] placeholder:text-[#64748b]"
                              />
                              <input
                                type="password"
                                value={cameraEdit.password}
                                onChange={(e) => setCameraEdit({ ...cameraEdit, password: e.target.value })}
                                placeholder="Password (leave blank to keep)"
                                autoComplete="new-password"
                                aria-label="Edit camera password"
                                className="rounded-lg bg-[#090a0d] border border-[#2e323c] px-2.5 py-1.5 text-[11px] text-[#f8fafc] placeholder:text-[#64748b]"
                              />
                            </div>
                          ) : (
                            <label className="block space-y-1">
                              <span className="text-[10px] text-[#94a3b8]">Upload / replace video file</span>
                              <input
                                type="file"
                                accept="video/*,.mp4,.mov,.mkv,.avi,.webm,.m4v"
                                onChange={(e) => {
                                  const file = e.target.files?.[0] ?? null;
                                  if (file && file.size === 0) {
                                    notify(
                                      'The selected video file is empty (0 B). Choose a real video file.',
                                      'error'
                                    );
                                    e.target.value = '';
                                    setEditVideoFile(null);
                                    return;
                                  }
                                  setEditVideoFile(file);
                                }}
                                className="w-full rounded-lg bg-[#090a0d] border border-[#2e323c] px-2.5 py-1.5 text-[11px] text-[#f8fafc]"
                              />
                              {editVideoFile && (
                                <span className="block text-[10px] text-[#e07a5f]">{editVideoFile.name}</span>
                              )}
                            </label>
                          )}
                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <span className="block text-[10px] text-[#94a3b8]">Detection direction</span>
                              <GlassSelect
                                aria-label="Detection direction"
                                value={cameraEdit.direction}
                                onChange={(e) =>
                                  setCameraEdit({
                                    ...cameraEdit,
                                    direction: e.target.value as 'entry' | 'exit' | 'both',
                                  })
                                }
                                className="w-full text-[11px]"
                              >
                                <option value="both">Both (plate read)</option>
                                <option value="entry">Entry (IN)</option>
                                <option value="exit">Exit (OUT)</option>
                              </GlassSelect>
                            </div>
                            <label className="flex items-center gap-2 self-end pb-1.5">
                              <input
                                type="checkbox"
                                checked={cameraEdit.enabled}
                                onChange={(e) => setCameraEdit({ ...cameraEdit, enabled: e.target.checked })}
                                className="rounded border-[#2e323c] bg-[#090a0d] text-[#e07a5f]"
                              />
                              <span className="text-[11px] text-[#94a3b8]">Enable scanning</span>
                            </label>
                          </div>
                          <div className="flex gap-2">
                            <MorphActionButton
                              type="submit"
                              variant="copper"
                              size="sm"
                              label="Save changes"
                              actionIcon={Check}
                              loading={busyKey === 'update-camera'}
                              className="min-h-0 rounded-lg px-3 py-1.5"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCamera(false);
                                setEditVideoFile(null);
                              }}
                              className="rounded-lg bg-[#262932] hover:bg-[#2e323c] px-3 py-1.5 text-[11px] font-medium text-[#cbd5e1] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      )}

                      <CameraLivePreview
                        cameraId={selectedCamera.id}
                        cameraName={selectedCamera.name}
                        enabled={selectedCamera.enabled}
                        paused={isCameraPaused(selectedCamera)}
                        onPause={() => handleSetCameraPaused(selectedCamera.id, true)}
                        onResume={() => handleSetCameraPaused(selectedCamera.id, false)}
                        demo={{
                          active: demoEnabled,
                          plate: demoLatest?.plateText ?? null,
                          confidence: demoLatest?.confidence ?? null,
                          fps: demoMetrics.fps,
                          latencyMs: demoMetrics.latencyMs,
                          sync: demoMetrics.sync,
                        }}
                        onEnableDemo={() => setDemoEnabled(true)}
                      />

                      {/* ROI crops sit directly under the optical viewport. */}
                      <RoiPlateStrip
                        detections={roiDetections}
                        scanContextKey={`${selectedCameraId ?? 'all'}|${plateApiParams}|${demoMode ? 'demo' : 'live'}`}
                      />

                      <div className="text-[11px] text-[#94a3b8] space-y-1">
                        <div className="flex justify-between">
                          <span>{selectedCamera.sourceType === 'video' ? 'Video source' : 'RTSP URL'}</span>
                          <span className="font-mono text-[#cbd5e1] truncate max-w-[200px]">
                            {selectedCamera.sourceType === 'video'
                              ? selectedCamera.videoPath || selectedCamera.videoOriginalName || '—'
                              : selectedCamera.rtspUrl || '—'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Location</span>
                          <span className="text-[#cbd5e1]">{selectedCamera.locationName}</span>
                        </div>
                        {selectedCamera.zoneName && (
                          <div className="flex justify-between">
                            <span>Zone</span>
                            <span className="text-[#cbd5e1]">{selectedCamera.zoneName}</span>
                          </div>
                        )}
                        <div className="flex justify-between items-center gap-2">
                          <span>Connection</span>
                          <span className="inline-flex items-center gap-1.5">
                            <CameraStatusPill
                              cam={selectedCamera}
                              worker={workerCameras[selectedCamera.id]}
                              workerInfo={workerInfo}
                            />
                            <CameraTelemetryPulse
                              cam={selectedCamera}
                              worker={workerCameras[selectedCamera.id]}
                              workerInfo={workerInfo}
                            />
                          </span>
                        </div>
                        {(() => {
                          const state = cameraConnectionState(
                            selectedCamera,
                            workerCameras[selectedCamera.id],
                            workerInfo
                          );
                          if (state.tone === 'live') return null;
                          return (
                            <div className="rounded-md border border-amber-500/25 bg-amber-500/[0.07] px-2 py-1.5 text-[10px] leading-relaxed text-amber-200/90">
                              {state.detail}
                            </div>
                          );
                        })()}
                        <div className="flex justify-between">
                          <span>Direction</span>
                          <span className="text-[#cbd5e1] capitalize">{selectedCamera.direction || 'both'}</span>
                        </div>
                        {selectedCamera.sourceType === 'video' && selectedCamera.videoOriginalName && (
                          <div className="flex justify-between">
                            <span>Uploaded video</span>
                            <span className="text-[#cbd5e1] truncate max-w-[200px]">{selectedCamera.videoOriginalName}</span>
                          </div>
                        )}
                      </div>
                      <div className="rounded-lg border border-[#262932] bg-[#13151b] p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#cbd5e1]">Camera sign-in</span>
                          <span
                            className={`text-[10px] font-medium ${
                              selectedCamera.hasCredentials ? 'text-[#f28c6b]' : 'text-amber-400'
                            }`}
                          >
                            {selectedCamera.hasCredentials
                              ? `saved · ${selectedCamera.username || 'credentials set'}`
                              : 'not set'}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={credUsername}
                            onChange={(e) => setCredUsername(e.target.value)}
                            placeholder="Username"
                            autoComplete="off"
                            aria-label="Camera username"
                            className="rounded-lg bg-[#090a0d] border border-[#2e323c] px-2.5 py-1.5 text-[11px] text-[#f8fafc] placeholder:text-[#64748b]"
                          />
                          <input
                            type="password"
                            value={credPassword}
                            onChange={(e) => setCredPassword(e.target.value)}
                            placeholder="Password (leave blank to keep)"
                            autoComplete="new-password"
                            aria-label="Camera password"
                            className="rounded-lg bg-[#090a0d] border border-[#2e323c] px-2.5 py-1.5 text-[11px] text-[#f8fafc] placeholder:text-[#64748b]"
                          />
                        </div>
                        <MorphActionButton
                          type="button"
                          variant="copper"
                          size="sm"
                          label="Save sign-in"
                          actionIcon={Save}
                          loading={busyKey === 'save-camera-creds'}
                          onClick={() => void handleSaveCameraCredentials()}
                          className="w-full min-h-0 rounded-lg px-3 py-1.5"
                        />
                        <p className="text-[10px] text-[#64748b]">
                          Needed when the camera app protects its RTSP stream (401 Unauthorized).
                        </p>
                      </div>

                      <div className="flex gap-2">
                        <MorphActionButton
                          type="button"
                          variant="copper"
                          size="sm"
                          label="Reconnect / Test Stream"
                          actionIcon={CheckCircle2}
                          loading={busyKey === `test-camera-${selectedCamera.id}`}
                          loadingIcon={<Activity className="h-4 w-4 animate-pulse" aria-hidden="true" />}
                          onClick={() => handleTestCameraStream(selectedCamera.id)}
                          className="flex-1 rounded-lg px-3 py-2"
                        />
                        <button
                          type="button"
                          onClick={() => setSelectedCamera(null)}
                          className="rounded-lg bg-[#262932] hover:bg-[#2e323c] px-3 py-2 text-xs font-medium text-[#cbd5e1] cursor-pointer"
                        >
                          Done
                        </button>
                      </div>

                      {latestFrameSuccess && (
                        <div className="text-xs text-[#f28c6b] bg-[#e07a5f]/10 border border-[#e07a5f]/30 rounded-lg px-3 py-2">
                          ✓ Frame captured successfully from RTSP stream
                        </div>
                      )}
                    </div>

                    {/* Recent Scans for this camera */}
                    <div className="rounded-xl bg-[#13151b] border border-[#262932] overflow-hidden">
                      <div className="px-4 py-3 border-b border-[#262932] flex items-center justify-between text-xs">
                        <span className="font-semibold text-white">Recent Plate Detections</span>
                        <span className="text-[#94a3b8] font-mono">
                          {filteredCameraEvents.length} / {cameraTotal || cameraEvents.length} detections
                        </span>
                      </div>

                      {canDeleteDetections && filteredCameraEvents.length > 0 && (
                        <PlateBulkDeleteControl
                          rows={filteredCameraEvents}
                          busy={busyKey === 'bulk-delete-events'}
                          scopeLabel="this camera"
                          onDeleteIds={(ids, scope) => void handleBulkDeleteEvents(ids, scope)}
                        />
                      )}

                      {filteredCameraEvents.length === 0 ? (
                        <div className="p-3">
                          <RadarEmptyState
                            tone={cameraEvents.length === 0 ? 'copper' : 'emerald'}
                            title={
                              cameraEvents.length === 0
                                ? 'All clear — zero detections for this camera'
                                : 'All clear — no detections match these filters'
                            }
                            subtitle={
                              cameraEvents.length === 0
                                ? 'Plate reads appear automatically once scanning is active.'
                                : 'Try a wider date range or clear the search.'
                            }
                          />
                        </div>
                      ) : (
                        <div className="divide-y divide-[#262932]/80 max-h-[300px] overflow-y-auto">
                          <AnimatePresence initial={false}>
                          {filteredCameraEvents.map((ev) => {
                            const warnings = plateWarnings(ev);
                            const improper = warnings.length > 0;
                            const isEditing = editingEventId === ev.id;
                            const isFresh = freshCameraDetectionIds.has(String(ev.id));
                            return (
                              <motion.div
                                key={ev.id}
                                exit={collapseExit}
                                transition={collapseTransition}
                                className={`p-3 space-y-2${isFresh ? ' scan-row-fresh' : ''}`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    {(() => {
                                      const dir = eventDirectionLabel(ev.eventType);
                                      const pulseBadge = isFresh && (dir.label === 'ENTRY' || dir.label === 'EXIT');
                                      return (
                                        <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[9px] font-bold ${dir.className}${pulseBadge ? ' scan-badge-pulse' : ''}`}>
                                          {dir.label}
                                        </span>
                                      );
                                    })()}
                                    <LaserScanPlate active={isFresh} className="font-mono font-bold text-white text-sm">
                                      <OcrPlateResolve plate={ev.plateText || '—'} isNew={isFresh} eventId={ev.id} />
                                    </LaserScanPlate>
                                    {improper && (
                                      <span className="text-xs text-amber-400" title={warnings.join(' ')}>
                                        ⚠️
                                      </span>
                                    )}
                                    <span
                                      className={`text-[10px] font-medium ${
                                        ev.confidence >= 0.9 ? 'text-[#f28c6b]' : ev.confidence >= 0.85 ? 'text-[#f28c6b]' : 'text-amber-400'
                                      }`}
                                    >
                                      {(ev.confidence * 100).toFixed(0)}%
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {canDeleteDetections && (
                                      <HoldToDelete
                                        onConfirm={() => void handleDeleteEvent(ev)}
                                        busy={busyKey === `delete-event-${ev.id}`}
                                        title="Delete this plate detection"
                                        aria-label={`Hold to delete plate detection ${ev.plateText || ''}`}
                                        className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 cursor-pointer disabled:opacity-50"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </HoldToDelete>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (isEditing) {
                                          setEditingEventId(null);
                                          setPlateDraft('');
                                        } else {
                                          setEditingEventId(ev.id);
                                          setPlateDraft(ev.plateText ?? '');
                                        }
                                      }}
                                      title={improper ? warnings.join(' ') : 'Edit plate'}
                                      aria-label={`Review plate ${ev.plateText || ''}`}
                                      className={
                                        improper
                                          ? 'rounded border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-1.5 py-0.5 text-xs text-amber-300 cursor-pointer'
                                          : 'rounded border border-[#2e323c] bg-[#13151b] hover:bg-[#262932] px-1.5 py-0.5 text-xs text-[#94a3b8] cursor-pointer'
                                      }
                                    >
                                      ⚠️
                                    </button>
                                  </div>
                                </div>
                                {isEditing && (
                                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-2 space-y-1.5">
                                    {warnings.length > 0 && (
                                      <ul className="list-disc pl-4 text-[10px] leading-relaxed text-amber-200/90">
                                        {warnings.map((reason) => (
                                          <li key={reason}>{reason}</li>
                                        ))}
                                      </ul>
                                    )}
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        value={plateDraft}
                                        onChange={(e) => setPlateDraft(e.target.value.toUpperCase())}
                                        placeholder="MH12AB1234"
                                        className="h-7 flex-1 rounded border border-[#2e323c] bg-[#090a0d] px-2 font-mono text-[11px] text-[#f8fafc]"
                                      />
                                      <MorphActionButton
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        label="Save"
                                        actionIcon={Check}
                                        loading={busyKey === `plate-${ev.id}`}
                                        onClick={() => void handleSavePlate(ev.id)}
                                        className="min-h-0 rounded border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-2 py-1 text-[10px] font-semibold text-[#f28c6b] hover:bg-[#e07a5f]/20"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingEventId(null);
                                          setPlateDraft('');
                                        }}
                                        className="rounded border border-[#2e323c] bg-[#13151b] hover:bg-[#262932] px-2 py-1 text-[10px] text-[#cbd5e1] cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                )}
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[#64748b]">
                                  <span>
                                    Arrival{' '}
                                    <span className="font-mono text-[#cbd5e1]">
                                      {formatExactDetectionTime(getDetectionTimestamp(ev))}
                                    </span>
                                  </span>
                                  <span className="inline-flex items-center gap-1 rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#f28c6b]">
                                    <Clock3 className="h-2.5 w-2.5" />
                                    Time-lapse {formatElapsedDuration(getDetectionElapsedSeconds(ev, plateNowMs))}
                                  </span>
                                  {ev.bayRef ? <span>Bay {ev.bayRef}</span> : null}
                                  <span>
                                    {(ev.confidence * 100).toFixed(1)}% · {ev.reviewStatus}
                                  </span>
                                </div>
                              </motion.div>
                            );
                          })}
                          </AnimatePresence>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="relative overflow-hidden rounded-xl bg-[#13151b] border border-[#262932] p-8 text-center text-xs text-[#94a3b8]">
                    <span className="obs-reticle obs-reticle--tl" aria-hidden="true" />
                    <span className="obs-reticle obs-reticle--tr" aria-hidden="true" />
                    <span className="obs-reticle obs-reticle--bl" aria-hidden="true" />
                    <span className="obs-reticle obs-reticle--br" aria-hidden="true" />
                    <Camera className="w-8 h-8 text-[#2e323c] mx-auto mb-3" />
                    Select a camera to view details and recent plate detections
                  </div>
                )}
              </div>
            </div>

            {/* Accurate Plate Detections (clean plates only) + Needs Review group */}
            <PlateFilterBar
              value={plateFilters}
              onChange={setPlateFilters}
              resultCount={filteredCctvEvents.length}
              totalCount={cctvEvents.length}
              actions={
                <VehicleLogExportButton
                  search={plateFilters.q}
                  fromIso={plateClientBounds.fromIso}
                  toIso={plateClientBounds.toIso}
                  locationId={selectedLocId}
                  cameraId={selectedCameraId}
                  events={demoMode ? cctvEvents : undefined}
                />
              }
            />
            {cctvEvents.length > 0 && filteredCctvEvents.length === 0 && (
              <RadarEmptyState
                tone="emerald"
                title="All clear — no detections match these filters"
                subtitle="Try a wider date range or clear the search."
              />
            )}
            {cctvEvents.length > 0 && filteredCctvEvents.length > 0 && (
              <>
                <div className="rounded-xl bg-[#13151b] border border-[#262932] overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#262932] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">All Recent Plate Detections</span>
                      <span className="rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#f28c6b]">
                        Accurate plates only
                      </span>
                    </div>
                    <span className="text-[#94a3b8] font-mono">
                      {cleanEvents.length} clean · {cctvTotal || cctvEvents.length} total
                    </span>
                  </div>
                  {canDeleteDetections && (
                    <PlateBulkDeleteControl
                      rows={cleanEvents}
                      busy={busyKey === 'bulk-delete-events'}
                      scopeLabel="accurate detections"
                      onDeleteIds={(ids, scope) => void handleBulkDeleteEvents(ids, scope)}
                    />
                  )}
                  {cleanEvents.length === 0 ? (
                    <div className="p-3">
                      <RadarEmptyState
                        tone="copper"
                        title="All clear — zero accurate plates yet"
                        subtitle="Improper or half reads are grouped under Needs Review below."
                      />
                    </div>
                  ) : (
                    <div className="divide-y divide-[#262932]/80 max-h-[240px] overflow-y-auto">
                      <AnimatePresence initial={false}>
                      {cleanEvents.map((ev) => {
                        const warnings = plateWarnings(ev);
                        const isEditing = editingEventId === ev.id;
                        const isFresh = freshDetectionIds.has(String(ev.id));
                        return (
                          <motion.div
                            key={ev.id}
                            exit={collapseExit}
                            transition={collapseTransition}
                            className={`p-3 space-y-2${isFresh ? ' scan-row-fresh' : ''}`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2 min-w-0">
                                {(() => {
                                  const dir = eventDirectionLabel(ev.eventType);
                                  const pulseBadge = isFresh && (dir.label === 'ENTRY' || dir.label === 'EXIT');
                                  return (
                                    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[9px] font-bold ${dir.className}${pulseBadge ? ' scan-badge-pulse' : ''}`}>
                                      {dir.label}
                                    </span>
                                  );
                                })()}
                                <LaserScanPlate active={isFresh} className="font-mono font-bold text-white">
                                  <OcrPlateResolve plate={ev.plateText || '—'} isNew={isFresh} eventId={ev.id} />
                                </LaserScanPlate>
                                <span className="text-[10px] font-medium text-[#f28c6b]">
                                  {(ev.confidence * 100).toFixed(0)}%
                                </span>
                                <span className="text-[10px] text-[#64748b]">{ev.locationName}</span>
                                <span className="text-[10px] text-[#64748b]">{ev.sourceCameraId}</span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {canDeleteDetections && (
                                  <HoldToDelete
                                    onConfirm={() => void handleDeleteEvent(ev)}
                                    busy={busyKey === `delete-event-${ev.id}`}
                                    title="Delete this plate detection"
                                    aria-label={`Hold to delete plate detection ${ev.plateText || ''}`}
                                    className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 cursor-pointer disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </HoldToDelete>
                                )}
                                <span className="text-[10px] font-medium capitalize whitespace-nowrap text-[#f28c6b]">
                                  {ev.reviewStatus}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingEventId(null);
                                      setPlateDraft('');
                                    } else {
                                      setEditingEventId(ev.id);
                                      setPlateDraft(ev.plateText ?? '');
                                    }
                                  }}
                                  title="Edit plate"
                                  aria-label={`Edit plate ${ev.plateText || ''}`}
                                  className="rounded border border-[#2e323c] bg-[#13151b] hover:bg-[#262932] p-1 text-[#94a3b8] cursor-pointer"
                                >
                                  <Edit className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[#64748b]">
                              <span>
                                Arrival{' '}
                                <span className="font-mono text-[#cbd5e1]">
                                  {formatExactDetectionTime(getDetectionTimestamp(ev))}
                                </span>
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#f28c6b]">
                                <Clock3 className="h-2.5 w-2.5" />
                                Time-lapse {formatElapsedDuration(getDetectionElapsedSeconds(ev, plateNowMs))}
                              </span>
                              {ev.bayRef ? <span>Bay {ev.bayRef}</span> : null}
                              {(() => {
                                const sessionElapsed = getSessionElapsedSeconds(ev, plateNowMs);
                                return sessionElapsed !== null ? (
                                  <span className="font-mono">Session {formatElapsedDuration(sessionElapsed)}</span>
                                ) : null;
                              })()}
                              <span>
                                {(ev.confidence * 100).toFixed(0)}% confidence
                                {warnings.length > 0 ? ` · ${warnings.join(' ')}` : ''}
                              </span>
                            </div>
                            {isEditing && (
                              <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-2 space-y-1.5">
                                {warnings.length > 0 && (
                                  <ul className="list-disc pl-4 text-[10px] leading-relaxed text-amber-200/90">
                                    {warnings.map((reason) => (
                                      <li key={reason}>{reason}</li>
                                    ))}
                                  </ul>
                                )}
                                <div className="flex items-center gap-1.5">
                                  <input
                                    value={plateDraft}
                                    onChange={(e) => setPlateDraft(e.target.value.toUpperCase())}
                                    placeholder="MH12AB1234"
                                    className="h-7 flex-1 rounded border border-[#2e323c] bg-[#090a0d] px-2 font-mono text-[11px] text-[#f8fafc]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void handleSavePlate(ev.id)}
                                    disabled={busyKey === `plate-${ev.id}`}
                                    className="rounded border border-[#e07a5f]/30 bg-[#e07a5f]/10 hover:bg-[#e07a5f]/20 px-2 py-1 text-[10px] font-semibold text-[#f28c6b] cursor-pointer disabled:opacity-50"
                                  >
                                    {busyKey === `plate-${ev.id}` ? 'Saving…' : 'Save'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingEventId(null);
                                      setPlateDraft('');
                                    }}
                                    className="rounded border border-[#2e323c] bg-[#13151b] hover:bg-[#262932] px-2 py-1 text-[10px] text-[#cbd5e1] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}
                          </motion.div>
                        );
                      })}
                      </AnimatePresence>
                    </div>
                  )}
                </div>

                <div className="rounded-xl bg-[#13151b] border border-amber-500/25 overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#262932] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                      <span className="font-semibold text-white">
                        Needs Review (Improper / Half Plates)
                      </span>
                    </div>
                    <span className="text-[#94a3b8] font-mono">{reviewEvents.length} to review</span>
                  </div>
                  {canDeleteDetections && (
                    <PlateBulkDeleteControl
                      rows={reviewEvents}
                      busy={busyKey === 'bulk-delete-events'}
                      scopeLabel="review detections"
                      onDeleteIds={(ids, scope) => void handleBulkDeleteEvents(ids, scope)}
                    />
                  )}
                  {reviewEvents.length === 0 ? (
                    <div className="p-5 text-center text-xs text-[#94a3b8]">
                      No improper or half plates. Every recent detection is a clean, accurate plate.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#262932]/80 max-h-[300px] overflow-y-auto">
                      <AnimatePresence initial={false}>
                      {reviewEvents.map((ev) => {
                        const warnings = plateWarnings(ev);
                        const isEditing = editingEventId === ev.id;
                        const isFresh = freshDetectionIds.has(String(ev.id));
                        return (
                          <motion.div
                            key={ev.id}
                            exit={collapseExit}
                            transition={collapseTransition}
                            className={`p-3 space-y-2${isFresh ? ' scan-row-fresh' : ''}`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2 min-w-0">
                                {(() => {
                                  const dir = eventDirectionLabel(ev.eventType);
                                  const pulseBadge = isFresh && (dir.label === 'ENTRY' || dir.label === 'EXIT');
                                  return (
                                    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[9px] font-bold ${dir.className}${pulseBadge ? ' scan-badge-pulse' : ''}`}>
                                      {dir.label}
                                    </span>
                                  );
                                })()}
                                <LaserScanPlate active={isFresh} className="font-mono font-bold text-white">
                                  <OcrPlateResolve plate={ev.plateText || '—'} isNew={isFresh} eventId={ev.id} />
                                </LaserScanPlate>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingEventId(null);
                                      setPlateDraft('');
                                    } else {
                                      setEditingEventId(ev.id);
                                      setPlateDraft(ev.plateText ?? '');
                                    }
                                  }}
                                  title={warnings.join(' ') || 'Needs review'}
                                  aria-label={`Review plate ${ev.plateText || ''}`}
                                  className="rounded border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-1 py-0.5 text-xs text-amber-300 cursor-pointer"
                                >
                                  ⚠️
                                </button>
                                <span className="text-[10px] font-medium text-amber-400">
                                  {(ev.confidence * 100).toFixed(0)}%
                                </span>
                                <span className="text-[10px] text-[#64748b]">{ev.locationName}</span>
                                <span className="text-[10px] text-[#64748b]">{ev.sourceCameraId}</span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {canDeleteDetections && (
                                  <HoldToDelete
                                    onConfirm={() => void handleDeleteEvent(ev)}
                                    busy={busyKey === `delete-event-${ev.id}`}
                                    title="Delete this plate detection"
                                    aria-label={`Hold to delete plate detection ${ev.plateText || ''}`}
                                    className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 cursor-pointer disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </HoldToDelete>
                                )}
                                <span
                                  className={`text-[10px] font-medium capitalize whitespace-nowrap ${
                                    ev.reviewStatus === 'confirmed'
                                      ? 'text-[#f28c6b]'
                                      : ev.reviewStatus === 'dismissed'
                                      ? 'text-[#64748b]'
                                      : 'text-amber-400'
                                  }`}
                                >
                                  {ev.reviewStatus}
                                </span>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[#64748b]">
                              <span>
                                Arrival{' '}
                                <span className="font-mono text-[#cbd5e1]">
                                  {formatExactDetectionTime(getDetectionTimestamp(ev))}
                                </span>
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#f28c6b]">
                                <Clock3 className="h-2.5 w-2.5" />
                                Time-lapse {formatElapsedDuration(getDetectionElapsedSeconds(ev, plateNowMs))}
                              </span>
                              {ev.bayRef ? <span>Bay {ev.bayRef}</span> : null}
                              <span>
                                {(ev.confidence * 100).toFixed(0)}% confidence
                                {' · '}
                                <span className="text-amber-300/90">{warnings.join(' ') || 'Needs review'}</span>
                              </span>
                            </div>
                            {isEditing && (
                              <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-2 space-y-1.5">
                                {warnings.length > 0 && (
                                  <ul className="list-disc pl-4 text-[10px] leading-relaxed text-amber-200/90">
                                    {warnings.map((reason) => (
                                      <li key={reason}>{reason}</li>
                                    ))}
                                  </ul>
                                )}
                                <div className="flex items-center gap-1.5">
                                  <input
                                    value={plateDraft}
                                    onChange={(e) => setPlateDraft(e.target.value.toUpperCase())}
                                    placeholder="MH12AB1234"
                                    className="h-7 flex-1 rounded border border-[#2e323c] bg-[#090a0d] px-2 font-mono text-[11px] text-[#f8fafc]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void handleSavePlate(ev.id)}
                                    disabled={busyKey === `plate-${ev.id}`}
                                    className="rounded border border-[#e07a5f]/30 bg-[#e07a5f]/10 hover:bg-[#e07a5f]/20 px-2 py-1 text-[10px] font-semibold text-[#f28c6b] cursor-pointer disabled:opacity-50"
                                  >
                                    {busyKey === `plate-${ev.id}` ? 'Saving…' : 'Save'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingEventId(null);
                                      setPlateDraft('');
                                    }}
                                    className="rounded border border-[#2e323c] bg-[#13151b] hover:bg-[#262932] px-2 py-1 text-[10px] text-[#cbd5e1] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}
                          </motion.div>
                        );
                      })}
                      </AnimatePresence>
                    </div>
                  )}
                </div>
              </>
            )}
          </StaggerView>
        )}

        {/* 5. TIME MONITORING */}
        {section === 'time' && (
          <ManagerTimePanel
            locations={locationChoices}
            onMutated={() => {
              void loadDashboardAndAll();
              onDataMutated();
            }}
          />
        )}

        {/* 6. REPORTS & FEEDBACK */}
        {section === 'feedback' && (
          <ManagerFeedbackPanel
            locations={locationChoices}
          />
        )}

        {/* 7. VEHICLE LOGBOOK */}
        {section === 'logbook' && <VehicleLogbookPanel locations={locationChoices} />}

        {/* 8. SETTINGS & PROFILE */}
        {section === 'settings' && <ManagerSettingsPanel />}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
