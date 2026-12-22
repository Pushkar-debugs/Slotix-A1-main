import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import {
  ArrowDownToLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  CheckCircle2,
  Eye,
  Flag,
  ImageOff,
  Layers,
  List,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  Pencil,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import { GlassSelect } from '../../components/GlassSelect';
import { GlassDateRangePicker } from '../../components/GlassDateRangePicker';
import { HoldToDelete } from '../../components/HoldToDelete';
import { LiveStayDuration, syncLiveClockFromServer } from '../../components/LiveStayDuration';
import { RollingNumber } from '../../components/RollingNumber';
import { RadarEmptyState } from '../../components/RadarEmptyState';
import { MetricCard } from '../../components/ui/SlotixUI';
import { StaggerView } from '../../components/StaggerView';
import { CopperSkeleton } from '../../components/CopperSkeleton';
import { PaymentMorphButton, type PaymentMorphPhase } from '../../components/PaymentMorph';
import { MorphActionButton } from '../../components/MorphActionButton';
import { VehicleLogExportButton } from '../../components/VehicleLogExportButton';
import { useToast } from '../../components/Toast';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../services/api';
import {
  cacheCropUrls,
  evictCropCache,
  evictLocalCropCache,
  restoreCropCache,
  useCropImageUrl,
} from '../../lib/plateCropCache';
import { supabase } from '../../lib/supabase';
import { formatElapsedDuration } from '../../lib/plateDetections';

export interface LogbookFacilityOption {
  id: number;
  name: string;
  code?: string;
}

interface LogbookEvent {
  id: number;
  sourceEventId?: string;
  time: string;
  confidence: number;
  cameraName: string;
  zoneName?: string;
  cropPath: string;
  cropUrl: string | null;
  hasLocalCrop?: boolean;
  plateText?: string;
  reviewStatus?: string;
  reviewNotes?: string;
  originalPlateNumber?: string | null;
  ocrReviewStatus?: string | null;
  plateCorrectedBy?: number | null;
  plateCorrectedByName?: string | null;
  plateCorrectedAt?: string | null;
  plateCorrectionNote?: string | null;
  matchStatus?: string;
  bayRef?: string;
  matchedBookingRef?: string;
  sessionId?: number | null;
  sourceSystem?: string;
  orphanExit?: boolean;
}

type VisitStatus = 'inside' | 'exited' | 'orphan_exit';

interface LogbookVisit {
  key: string;
  plate: string;
  status: VisitStatus;
  locationId: number;
  locationName: string;
  locationCode: string;
  zoneName: string;
  ownerLabel?: string;
  fuzzyMatched?: boolean;
  fuzzyNote?: string;
  entry: LogbookEvent | null;
  exit: LogbookEvent | null;
}

interface LogbookRawEvent extends LogbookEvent {
  plate: string;
  eventType: string;
  locationId: number;
  locationName: string;
  locationCode: string;
  ownerLabel?: string;
}

interface LogbookSummary {
  totalVisits: number;
  inside: number;
  exited: number;
  avgStaySeconds?: number | null;
  cropsSaved: number;
  needsReviewCount?: number;
}

interface OpenInsideEntry {
  locationId: number;
  plate: string;
  entryTime: string;
}

interface PlateReviewResponse {
  ok: boolean;
  event?: {
    id: number;
    plate: string;
    plateText: string;
    confidence: number;
    originalPlateNumber?: string | null;
    ocrReviewStatus?: string | null;
    plateCorrectedByName?: string | null;
    plateCorrectedAt?: string | null;
    plateCorrectionNote?: string | null;
  };
  repairedVisit?: {
    paired: boolean;
    newlyPaired?: boolean;
    status: VisitStatus;
    matchedSide: 'entry' | 'exit';
    pairedWith: 'entry' | 'exit' | null;
    entryTime: string | null;
    exitTime: string | null;
    stayDuration: string | null;
    stayDurationSeconds: number | null;
  };
  needsReviewCount?: number;
}

interface LogbookResponse {
  view?: 'paired' | 'raw';
  visits: LogbookVisit[];
  events?: LogbookRawEvent[];
  openInside?: OpenInsideEntry[];
  summary: LogbookSummary;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  storageConfigured: boolean;
  serverTime?: string;
}

interface DeleteLogbookResponse {
  ok: boolean;
  deletedIds: number[];
  deletedCropPaths: string[];
  objectsDeleted: number;
}

type LogbookView = 'paired' | 'raw';
type RangePreset = 'today' | '7d' | 'custom';
type StatusFilter = 'all' | 'inside' | 'exited' | 'orphan_exit';
type ConfidenceFilter = 'all' | 'high' | 'low';

const IST_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

function formatIst(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${IST_FORMATTER.format(date)} IST`;
}

function confidencePct(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return `${Math.round(num <= 1 ? num * 100 : num)}%`;
}

const NEEDS_REVIEW_THRESHOLD = 0.8;
const PLATE_REASON_CHIPS = ['Night glare', 'Rain blur', 'Damaged plate'] as const;

function normalizePlateInput(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function eventPlateText(event: LogbookEvent | null | undefined): string {
  if (!event) return '';
  const raw = event.plateText || (event as LogbookRawEvent).plate || '';
  return normalizePlateInput(raw) || raw.toUpperCase();
}

function isLowConfidenceEvent(event: LogbookEvent | null | undefined): boolean {
  if (!event) return false;
  const conf = Number(event.confidence ?? 0);
  const normalized = conf > 1 ? conf / 100 : conf;
  return normalized < NEEDS_REVIEW_THRESHOLD;
}

function isUnreviewedEvent(event: LogbookEvent | null | undefined): boolean {
  return (event?.ocrReviewStatus || 'unreviewed') === 'unreviewed';
}

function needsReviewEvent(event: LogbookEvent | null | undefined): boolean {
  return isLowConfidenceEvent(event) && isUnreviewedEvent(event);
}

function plateEditDistance(a: string, b: string): number {
  if (a === b) return 0;
  const rows = a.length + 1;
  const cols = b.length + 1;
  let prev = Array.from({ length: cols }, (_, index) => index);
  for (let i = 1; i < rows; i += 1) {
    const curr = new Array<number>(cols);
    curr[0] = i;
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[cols - 1];
}

function pickReviewTargetEvent(
  selection: ModalSelection
): LogbookEvent | null {
  if (selection.kind === 'raw') return selection.event;
  const { visit } = selection;
  const events = [visit.entry, visit.exit].filter((item): item is LogbookEvent => item !== null);
  if (visit.status === 'orphan_exit' && visit.exit) return visit.exit;
  const lowConfidence = events.find((event) => needsReviewEvent(event));
  if (lowConfidence) return lowConfidence;
  const audited = events.find(
    (event) => event.ocrReviewStatus === 'corrected' || event.ocrReviewStatus === 'verified'
  );
  return audited ?? events[0] ?? null;
}

function startOfDayIso(date: Date): string {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy.toISOString();
}

function endOfDayIso(date: Date): string {
  const copy = new Date(date);
  copy.setHours(23, 59, 59, 999);
  return copy.toISOString();
}

function statusMeta(status: VisitStatus) {
  if (status === 'inside') {
    return { label: 'Inside', className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' };
  }
  if (status === 'orphan_exit') {
    return { label: 'Orphan Exit', className: 'border-amber-500/30 bg-amber-500/10 text-amber-300' };
  }
  return { label: 'Exited', className: 'border-sky-500/30 bg-sky-500/10 text-sky-300' };
}

function rawTypeMeta(eventType: string) {
  if (eventType === 'vehicle_exit') {
    return { label: 'EXIT', className: 'border-rose-500/30 bg-rose-500/10 text-rose-300' };
  }
  return { label: 'ENTRY', className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' };
}

function shouldIgnoreRowActivation(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('button, a, input, select, textarea, [data-no-row-click]'));
}

function pickPrimaryCropEvent(
  entry: LogbookEvent | null,
  exit: LogbookEvent | null
): LogbookEvent | null {
  const hasCrop = (event: LogbookEvent | null) =>
    Boolean(event && (event.cropUrl || event.cropPath || event.hasLocalCrop));
  if (hasCrop(entry)) return entry;
  if (hasCrop(exit)) return exit;
  return entry ?? exit;
}

function CropThumb({
  event,
  label,
  onClick,
}: {
  event: LogbookEvent | null;
  label: string;
  onClick?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const url = useCropImageUrl(event);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  const content =
    url && !failed ? (
      <img
        src={url}
        alt={`${label} plate crop`}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="block h-10 w-[72px] bg-[#0f1117] object-cover"
      />
    ) : (
      <span className="flex h-10 w-[72px] items-center justify-center border border-dashed border-white/[0.1] bg-[#0f1117] text-[#526074]">
        <ImageOff className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
    );

  if (!onClick) return content;
  return (
    <button
      type="button"
      onClick={(eventClick) => {
        eventClick.stopPropagation();
        onClick();
      }}
      className="block h-10 w-[72px] cursor-pointer"
      aria-label={`Open ${label.toLowerCase()} crop`}
    >
      {content}
    </button>
  );
}

function ModalCropPreview({
  event,
  label,
  plate,
}: {
  event: LogbookEvent | null;
  label: string;
  plate: string;
}) {
  const [failed, setFailed] = useState(false);
  const url = useCropImageUrl(event);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (url && !failed) {
    return (
      <img
        src={url}
        alt={`${label} plate crop for ${plate}`}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="max-h-40 w-full object-contain"
      />
    );
  }

  return (
    <span className="flex flex-col items-center gap-1.5 text-[10.5px] text-[#526074]">
      <ImageOff className="h-5 w-5" aria-hidden="true" />
      {event ? 'Crop image not available or expired' : `No ${label.toLowerCase()} record`}
    </span>
  );
}

interface BulkDeleteConfirmState {
  mode: 'page' | 'exited' | 'filtered';
  title: string;
  description: string;
  recordCount: number;
  eventCount: number;
  cropCount: number;
  ids?: number[];
  cropPaths?: string[];
  visitKeys?: string[];
  rawIds?: number[];
  summaryDeltas?: {
    totalVisits: number;
    inside: number;
    exited: number;
    cropsSaved: number;
  };
}

/**
 * Wraps the shared HoldToDelete button so pointer, click, and keyboard hold
 * activations inside table rows never bubble to the row click/detail modal.
 */
function LogbookHoldToDelete({
  onConfirm,
  busy = false,
  disabled = false,
  title,
  'aria-label': ariaLabel,
  idleLabel = 'Hold to delete',
  className = '',
}: {
  onConfirm: () => void;
  busy?: boolean;
  disabled?: boolean;
  title: string;
  'aria-label': string;
  idleLabel?: string;
  className?: string;
}) {
  const stopPointerAndClick = (event: React.SyntheticEvent) => {
    event.stopPropagation();
  };
  const stopKeyboard = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.stopPropagation();
    }
  };

  return (
    <span
      data-no-row-click="true"
      onPointerDown={stopPointerAndClick}
      onMouseDown={stopPointerAndClick}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onKeyDown={stopKeyboard}
      onKeyUp={stopKeyboard}
      className="inline-flex shrink-0"
    >
      <HoldToDelete
        onConfirm={onConfirm}
        busy={busy}
        disabled={disabled}
        idleLabel={idleLabel}
        title={title}
        aria-label={ariaLabel}
        className={`inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-2 py-1 text-[10.5px] font-semibold text-rose-300 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      >
        <Trash2 className="h-3 w-3 shrink-0" aria-hidden="true" />
      </HoldToDelete>
    </span>
  );
}

type ModalSelection =
  | { kind: 'paired'; visit: LogbookVisit }
  | { kind: 'raw'; event: LogbookRawEvent };

export function VehicleLogbookPanel({
  locations = [],
  showOwnerColumn = false,
}: {
  locations?: LogbookFacilityOption[];
  showOwnerColumn?: boolean;
}) {
  const { notify } = useToast();
  const { effectiveRole, profile } = useAuth();
  const reducedMotion = useReducedMotion();

  const canDeleteLogbook = effectiveRole === 'super_admin' || effectiveRole === 'admin';

  const [view, setView] = useState<LogbookView>('paired');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [range, setRange] = useState<RangePreset>('today');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [confidence, setConfidence] = useState<ConfidenceFilter>('all');
  const [reviewOnly, setReviewOnly] = useState(false);
  const [locationId, setLocationId] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [refreshToken, setRefreshToken] = useState(0);

  const [data, setData] = useState<LogbookResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);

  const [selection, setSelection] = useState<ModalSelection | null>(null);
  const [flagNote, setFlagNote] = useState('');
  const [flagging, setFlagging] = useState(false);
  const [autoFocusReview, setAutoFocusReview] = useState(false);
  const [plateTargetId, setPlateTargetId] = useState<number | null>(null);
  const [plateDraft, setPlateDraft] = useState('');
  const [plateNote, setPlateNote] = useState('');
  const [plateSaving, setPlateSaving] = useState(false);
  const [platePhase, setPlatePhase] = useState<PaymentMorphPhase>('idle');
  const plateInputRef = useRef<HTMLInputElement | null>(null);
  const platePhaseTimerRef = useRef<number | null>(null);
  const preserveReviewRef = useRef<number | null>(null);

  const [deletingKeys, setDeletingKeys] = useState<Set<string>>(() => new Set());
  const [deletingEventIds, setDeletingEventIds] = useState<Set<number>>(() => new Set());
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const inFlightIdsRef = useRef<Set<number>>(new Set());
  const refetchTimerRef = useRef<number | null>(null);

  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const [bulkPreviewLoading, setBulkPreviewLoading] = useState(false);
  const [bulkConfirm, setBulkConfirm] = useState<BulkDeleteConfirmState | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const bulkMenuRef = useRef<HTMLDivElement | null>(null);

  const requestSeq = useRef(0);

  // Close bulk menu when switching views, filters, date ranges, role, or user session.
  useEffect(() => {
    setBulkMenuOpen(false);
    if (!canDeleteLogbook) setBulkConfirm(null);
  }, [
    view,
    debouncedSearch,
    range,
    customFrom,
    customTo,
    status,
    confidence,
    reviewOnly,
    locationId,
    profile?.uid,
    canDeleteLogbook,
  ]);

  useEffect(() => {
    if (!bulkMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (bulkMenuRef.current && !bulkMenuRef.current.contains(event.target as Node)) {
        setBulkMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setBulkMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [bulkMenuOpen]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    return () => {
      if (refetchTimerRef.current !== null) window.clearTimeout(refetchTimerRef.current);
      if (platePhaseTimerRef.current !== null) window.clearTimeout(platePhaseTimerRef.current);
    };
  }, []);

  // Reset to page 1 when any filter or view changes.
  useEffect(() => {
    setPage(1);
  }, [view, debouncedSearch, range, customFrom, customTo, status, confidence, reviewOnly, locationId]);

  const bounds = useMemo(() => {
    const now = new Date();
    if (range === 'today') {
      return { fromIso: startOfDayIso(now), toIso: endOfDayIso(now) };
    }
    if (range === '7d') {
      const start = new Date(now);
      start.setDate(start.getDate() - 6);
      return { fromIso: startOfDayIso(start), toIso: endOfDayIso(now) };
    }
    const from = customFrom ? new Date(`${customFrom}T00:00:00`) : null;
    const to = customTo ? new Date(`${customTo}T23:59:59.999`) : null;
    return {
      fromIso: from && !Number.isNaN(from.getTime()) ? from.toISOString() : null,
      toIso: to && !Number.isNaN(to.getTime()) ? to.toISOString() : null,
    };
  }, [range, customFrom, customTo]);

  const fetchLogbook = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const seq = ++requestSeq.current;
      if (!options.silent) setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set('view', view);
        params.set('page', String(page));
        if (debouncedSearch) params.set('q', debouncedSearch);
        if (bounds.fromIso) params.set('from', bounds.fromIso);
        if (bounds.toIso) params.set('to', bounds.toIso);
        if (status !== 'all') params.set('status', status);
        if (confidence !== 'all') params.set('confidence', confidence);
        if (reviewOnly) params.set('review', 'needs');
        if (locationId) params.set('locationId', String(locationId));
        if (refreshToken > 0) params.set('r', String(refreshToken));
        const res = await apiRequest<LogbookResponse>(`/api/vehicle-logbook?${params.toString()}`);
        if (seq !== requestSeq.current) return null;
        const slices: Array<LogbookEvent | null | undefined> = [];
        for (const visit of res.visits ?? []) {
          slices.push(visit.entry, visit.exit);
        }
        for (const event of res.events ?? []) {
          slices.push(event);
        }
        cacheCropUrls(slices);
        syncLiveClockFromServer(res.serverTime);
        setData(res);
        if (res.page !== page) setPage(res.page);
        return res;
      } catch (err) {
        if (seq !== requestSeq.current) return null;
        if (!options.silent) {
          setError(err instanceof Error ? err.message : 'Unable to load the vehicle logbook.');
        }
        return null;
      } finally {
        if (seq === requestSeq.current && !options.silent) setLoading(false);
      }
    },
    [view, page, debouncedSearch, bounds.fromIso, bounds.toIso, status, confidence, reviewOnly, locationId, refreshToken]
  );

  useEffect(() => {
    void fetchLogbook();
  }, [fetchLogbook]);

  // Keep Logbook live when ANPR events arrive or deletions occur elsewhere in the app.
  useEffect(() => {
    const onExternalChange = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string }>).detail;
      if (detail?.source === 'logbook') return;
      void fetchLogbook({ silent: true });
    };
    const onTelemetrySync = () => {
      void fetchLogbook({ silent: true });
    };
    window.addEventListener('slotix:cctv-events-changed', onExternalChange);
    window.addEventListener('slotix:telemetry-sync', onTelemetrySync);
    return () => {
      window.removeEventListener('slotix:cctv-events-changed', onExternalChange);
      window.removeEventListener('slotix:telemetry-sync', onTelemetrySync);
    };
  }, [fetchLogbook]);

  useEffect(() => {
    const poll = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void fetchLogbook({ silent: true });
      }
    }, 10_000);

    const client = supabase;
    if (!client) {
      return () => window.clearInterval(poll);
    }

    let debounceTimer: number | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        void fetchLogbook({ silent: true });
      }, 350);
    };

    const channel = client
      .channel(`vehicle-logbook-${locationId || 'all'}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'cctv_events' },
        scheduleRefresh
      )
      .subscribe();

    return () => {
      window.clearInterval(poll);
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      void client.removeChannel(channel);
    };
  }, [fetchLogbook, locationId]);

  useEffect(() => {
    if (!selection) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelection(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection]);

  // Reset the OCR review draft whenever a different record opens.
  const activeSelectionKey = selection
    ? selection.kind === 'paired'
      ? `paired:${selection.visit.key}`
      : `raw:${selection.event.id}`
    : '';
  useEffect(() => {
    if (!selection) {
      setPlateTargetId(null);
      setPlateDraft('');
      setPlateNote('');
      setPlatePhase('idle');
      setAutoFocusReview(false);
      return;
    }
    const target = pickReviewTargetEvent(selection);
    if (target && preserveReviewRef.current === target.id) {
      preserveReviewRef.current = null;
      setPlateTargetId(target.id);
      setPlateDraft(eventPlateText(target));
      return;
    }
    setPlateTargetId(target?.id ?? null);
    setPlateDraft(eventPlateText(target));
    setPlateNote(target?.plateCorrectionNote || '');
    setPlatePhase('idle');
  }, [activeSelectionKey]);

  // 1-click Review pill: focus the OCR fix input when the modal opens.
  useEffect(() => {
    if (!selection || !autoFocusReview) return;
    const timer = window.setTimeout(() => {
      plateInputRef.current?.focus();
      plateInputRef.current?.select();
      setAutoFocusReview(false);
    }, 70);
    return () => window.clearTimeout(timer);
  }, [selection, autoFocusReview, plateTargetId]);

  const openVisit = (visit: LogbookVisit, options?: { focusReview?: boolean }) => {
    preserveReviewRef.current = null;
    setSelection({ kind: 'paired', visit });
    setFlagNote('');
    setAutoFocusReview(Boolean(options?.focusReview));
  };

  const openRawEvent = (event: LogbookRawEvent, options?: { focusReview?: boolean }) => {
    preserveReviewRef.current = null;
    setSelection({ kind: 'raw', event });
    setFlagNote('');
    setAutoFocusReview(Boolean(options?.focusReview));
  };

  const executeDelete = useCallback(
    async ({
      key,
      ids,
      cropPaths,
      savedCropCount,
      visitStatus,
      removeFromPairedKey,
      removeFromRawId,
      successMessage,
    }: {
      key: string;
      ids: number[];
      cropPaths: string[];
      savedCropCount?: number;
      visitStatus?: VisitStatus;
      removeFromPairedKey?: string;
      removeFromRawId?: number;
      successMessage: string;
    }) => {
      if (!canDeleteLogbook) return;
      const uniqueIds = Array.from(new Set(ids.filter((id) => Number.isInteger(id) && id > 0)));
      if (uniqueIds.length === 0) return;
      if (
        inFlightKeysRef.current.has(key) ||
        uniqueIds.some((id) => inFlightIdsRef.current.has(id))
      ) {
        return;
      }

      inFlightKeysRef.current.add(key);
      for (const id of uniqueIds) inFlightIdsRef.current.add(id);
      setDeletingKeys((prev) => new Set(prev).add(key));
      setDeletingEventIds((prev) => {
        const next = new Set(prev);
        for (const id of uniqueIds) next.add(id);
        return next;
      });

      const previousData = data;
      const previousPage = page;
      const evictedCache = evictCropCache(cropPaths);

      // Close modal cleanly if the deleted record is currently inspected.
      setSelection((prev) => {
        if (!prev) return null;
        if (prev.kind === 'paired') {
          const modalIds = [prev.visit.entry?.id, prev.visit.exit?.id].filter(
            (id): id is number => typeof id === 'number'
          );
          return modalIds.some((id) => uniqueIds.includes(id)) ? null : prev;
        }
        return uniqueIds.includes(prev.event.id) ? null : prev;
      });

      const uniqueCropCount = Array.from(
        new Set(cropPaths.map((p) => p.trim()).filter(Boolean))
      ).length;
      const removedCrops = savedCropCount ?? uniqueCropCount;

      let steppedBackPage = false;
      if (previousData) {
        const nextVisits = removeFromPairedKey
          ? previousData.visits.filter((item) => item.key !== removeFromPairedKey)
          : previousData.visits;
        const nextEvents =
          removeFromRawId !== undefined
            ? (previousData.events ?? []).filter((item) => item.id !== removeFromRawId)
            : previousData.events ?? [];
        const visibleCountAfter = view === 'paired' ? nextVisits.length : nextEvents.length;
        const nextTotal = Math.max(0, previousData.total - 1);
        const nextTotalPages = Math.max(1, Math.ceil(nextTotal / previousData.pageSize));
        steppedBackPage = visibleCountAfter === 0 && previousPage > 1;

        const nextSummary = { ...previousData.summary };
        nextSummary.cropsSaved = Math.max(0, nextSummary.cropsSaved - removedCrops);
        if (visitStatus) {
          nextSummary.totalVisits = Math.max(0, nextSummary.totalVisits - 1);
          if (visitStatus === 'inside') {
            nextSummary.inside = Math.max(0, nextSummary.inside - 1);
          } else {
            nextSummary.exited = Math.max(0, nextSummary.exited - 1);
          }
        }

        setData({
          ...previousData,
          visits: nextVisits,
          events: nextEvents,
          summary: nextSummary,
          total: nextTotal,
          totalPages: nextTotalPages,
          page: steppedBackPage ? Math.max(1, previousPage - 1) : Math.min(previousPage, nextTotalPages),
        });
      }

      try {
        const res = await apiRequest<DeleteLogbookResponse>('/api/vehicle-logbook/delete', {
          method: 'POST',
          body: { ids: uniqueIds },
        });
        evictCropCache(res.deletedCropPaths ?? []);
        evictLocalCropCache(res.deletedIds ?? uniqueIds);
        notify(successMessage, 'success');

        window.dispatchEvent(new CustomEvent('slotix:telemetry-sync'));
        window.dispatchEvent(
          new CustomEvent('slotix:cctv-events-changed', {
            detail: { source: 'logbook', deletedIds: res.deletedIds ?? uniqueIds },
          })
        );

        // Allow the 240ms row collapse exit animation to finish before stepping
        // pages or backfilling the table from the server.
        const settleDelay = reducedMotion ? 0 : 270;
        if (refetchTimerRef.current !== null) window.clearTimeout(refetchTimerRef.current);
        refetchTimerRef.current = window.setTimeout(() => {
          refetchTimerRef.current = null;
          if (steppedBackPage) {
            setPage((prev) => Math.max(1, prev - 1));
          } else {
            void fetchLogbook({ silent: true });
          }
        }, settleDelay);
      } catch (err) {
        restoreCropCache(evictedCache);
        if (previousData) setData(previousData);
        setPage(previousPage);
        notify(
          err instanceof Error ? err.message : 'Unable to delete this logbook record.',
          'error'
        );
      } finally {
        inFlightKeysRef.current.delete(key);
        for (const id of uniqueIds) inFlightIdsRef.current.delete(id);
        setDeletingKeys((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
        setDeletingEventIds((prev) => {
          const next = new Set(prev);
          for (const id of uniqueIds) next.delete(id);
          return next;
        });
      }
    },
    [canDeleteLogbook, data, page, view, reducedMotion, fetchLogbook, notify]
  );

  const handleDeleteVisit = useCallback(
    (visit: LogbookVisit) => {
      const ids = [visit.entry?.id, visit.exit?.id].filter(
        (id): id is number => typeof id === 'number' && id > 0
      );
      const cropPaths = [visit.entry?.cropPath ?? '', visit.exit?.cropPath ?? ''].filter(Boolean);
      const savedCropCount = [visit.entry, visit.exit].filter((ev) =>
        Boolean(ev?.cropPath || ev?.hasLocalCrop)
      ).length;
      const paired = Boolean(visit.entry && visit.exit);
      return executeDelete({
        key: `visit:${visit.key}`,
        ids,
        cropPaths,
        savedCropCount,
        visitStatus: visit.status,
        removeFromPairedKey: visit.key,
        successMessage: paired
          ? `Deleted paired visit and ${ids.length} scan records for ${visit.plate}.`
          : `Deleted ${visit.plate} scan record.`,
      });
    },
    [executeDelete]
  );

  const handleDeleteRawEvent = useCallback(
    (raw: LogbookRawEvent) => {
      return executeDelete({
        key: `raw:${raw.id}`,
        ids: [raw.id],
        cropPaths: raw.cropPath ? [raw.cropPath] : [],
        savedCropCount: raw.cropPath || raw.hasLocalCrop ? 1 : 0,
        removeFromRawId: raw.id,
        successMessage: `Deleted ${raw.eventType === 'vehicle_exit' ? 'EXIT' : 'ENTRY'} scan for ${raw.plate}.`,
      });
    },
    [executeDelete]
  );

  useEffect(() => {
    if (!bulkConfirm) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !bulkDeleting) setBulkConfirm(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bulkConfirm, bulkDeleting]);

  const openBulkConfirm = useCallback(
    async (mode: 'page' | 'exited' | 'filtered') => {
      setBulkMenuOpen(false);
      if (!canDeleteLogbook) return;

      if (mode === 'page') {
        if (view === 'paired') {
          const targets = data?.visits ?? [];
          if (targets.length === 0) return;
          const idSet = new Set<number>();
          const cropPaths: string[] = [];
          let cropCount = 0;
          let inside = 0;
          let exited = 0;
          for (const visit of targets) {
            if (visit.status === 'inside') inside += 1;
            else exited += 1;
            for (const slice of [visit.entry, visit.exit]) {
              if (!slice) continue;
              if (!idSet.has(slice.id)) idSet.add(slice.id);
              if (slice.cropPath) cropPaths.push(slice.cropPath);
              if (slice.cropPath || slice.hasLocalCrop) cropCount += 1;
            }
          }
          setBulkConfirm({
            mode,
            title: `Delete current page (${targets.length} ${targets.length === 1 ? 'visit' : 'visits'})`,
            description:
              'Removes all paired ENTRY and EXIT scan rows from cctv_events along with associated plate crop images.',
            recordCount: targets.length,
            eventCount: idSet.size,
            cropCount,
            ids: Array.from(idSet),
            cropPaths,
            visitKeys: targets.map((v) => v.key),
            summaryDeltas: {
              totalVisits: targets.length,
              inside,
              exited,
              cropsSaved: cropCount,
            },
          });
        } else {
          const targets = data?.events ?? [];
          if (targets.length === 0) return;
          const ids = Array.from(new Set(targets.map((r) => r.id)));
          const cropPaths = targets.map((r) => r.cropPath).filter(Boolean);
          const cropCount = targets.filter((r) => Boolean(r.cropPath || r.hasLocalCrop)).length;
          setBulkConfirm({
            mode,
            title: `Delete current page (${targets.length} raw ${targets.length === 1 ? 'event' : 'events'})`,
            description:
              'Removes only the raw cctv_events scan rows on this page and their plate crop files.',
            recordCount: targets.length,
            eventCount: ids.length,
            cropCount,
            ids,
            cropPaths,
            rawIds: ids,
            summaryDeltas: { totalVisits: 0, inside: 0, exited: 0, cropsSaved: cropCount },
          });
        }
        return;
      }

      setBulkPreviewLoading(true);
      try {
        const preview = await apiRequest<{
          recordCount: number;
          eventCount: number;
          cropCount: number;
        }>('/api/vehicle-logbook/bulk-preview', {
          method: 'POST',
          body: {
            scope: mode,
            view,
            q: debouncedSearch,
            status,
            confidence,
            review: reviewOnly ? 'needs' : '',
            locationId,
            from: bounds.fromIso,
            to: bounds.toIso,
          },
        });
        if (preview.eventCount === 0) {
          notify('No matching logbook records found to delete.', 'info');
          return;
        }
        setBulkConfirm({
          mode,
          title:
            mode === 'exited'
              ? `Delete ${preview.recordCount} exited ${preview.recordCount === 1 ? 'visit' : 'visits'} in filter`
              : `Delete all ${preview.recordCount} matching ${view === 'paired' ? 'visits' : 'events'}`,
          description:
            mode === 'exited'
              ? 'Removes every completed Exited visit matching your current filters (including both paired ENTRY and EXIT rows and crops). Inside vehicles are kept.'
              : 'Removes every logbook record matching your active search, date range, status, confidence, and facility filters within your authorized scope.',
          recordCount: preview.recordCount,
          eventCount: preview.eventCount,
          cropCount: preview.cropCount,
        });
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Unable to count matching logbook records.',
          'error'
        );
      } finally {
        setBulkPreviewLoading(false);
      }
    },
    [
      canDeleteLogbook,
      view,
      data,
      debouncedSearch,
      status,
      confidence,
      reviewOnly,
      locationId,
      bounds.fromIso,
      bounds.toIso,
      notify,
    ]
  );

  const executeBulkDeleteConfirm = useCallback(async () => {
    if (!canDeleteLogbook || !bulkConfirm || bulkDeleting) return;
    setBulkDeleting(true);

    const previousData = data;
    const previousPage = page;
    const targetIds = bulkConfirm.ids ?? [];
    const targetCropPaths = bulkConfirm.cropPaths ?? [];
    const evictedCache = evictCropCache(targetCropPaths);
    let steppedBackPage = false;

    if (bulkConfirm.mode === 'page' && previousData) {
      const removedVisitKeys = new Set(bulkConfirm.visitKeys ?? []);
      const removedRawIds = new Set(bulkConfirm.rawIds ?? []);
      const removedIdSet = new Set(targetIds);

      const nextVisits =
        view === 'paired'
          ? previousData.visits.filter((item) => !removedVisitKeys.has(item.key))
          : previousData.visits;
      const nextEvents =
        view === 'raw'
          ? (previousData.events ?? []).filter((item) => !removedRawIds.has(item.id))
          : previousData.events ?? [];

      const visibleAfter = view === 'paired' ? nextVisits.length : nextEvents.length;
      const removedFromView =
        view === 'paired'
          ? previousData.visits.length - nextVisits.length
          : (previousData.events ?? []).length - nextEvents.length;
      const nextTotal = Math.max(0, previousData.total - removedFromView);
      const nextTotalPages = Math.max(1, Math.ceil(nextTotal / previousData.pageSize));
      steppedBackPage = visibleAfter === 0 && previousPage > 1;

      const deltas = bulkConfirm.summaryDeltas ?? {
        totalVisits: 0,
        inside: 0,
        exited: 0,
        cropsSaved: 0,
      };
      setData({
        ...previousData,
        visits: nextVisits,
        events: nextEvents,
        summary: {
          ...previousData.summary,
          totalVisits: Math.max(0, previousData.summary.totalVisits - deltas.totalVisits),
          inside: Math.max(0, previousData.summary.inside - deltas.inside),
          exited: Math.max(0, previousData.summary.exited - deltas.exited),
          cropsSaved: Math.max(0, previousData.summary.cropsSaved - deltas.cropsSaved),
        },
        total: nextTotal,
        totalPages: nextTotalPages,
        page: steppedBackPage ? Math.max(1, previousPage - 1) : Math.min(previousPage, nextTotalPages),
      });

      setSelection((prev) => {
        if (!prev) return null;
        if (prev.kind === 'paired') {
          const modalIds = [prev.visit.entry?.id, prev.visit.exit?.id].filter(
            (id): id is number => typeof id === 'number'
          );
          return modalIds.some((id) => removedIdSet.has(id)) ? null : prev;
        }
        return removedIdSet.has(prev.event.id) ? null : prev;
      });
    }

    try {
      const payload =
        bulkConfirm.mode === 'page'
          ? { ids: targetIds }
          : {
              scope: bulkConfirm.mode,
              view,
              q: debouncedSearch,
              status,
              confidence,
              review: reviewOnly ? 'needs' : '',
              locationId,
              from: bounds.fromIso,
              to: bounds.toIso,
            };

      const res = await apiRequest<DeleteLogbookResponse>('/api/vehicle-logbook/delete', {
        method: 'POST',
        body: payload,
      });

      evictCropCache(res.deletedCropPaths ?? []);
      evictLocalCropCache(res.deletedIds ?? targetIds);

      if (bulkConfirm.mode !== 'page') {
        setSelection(null);
      }

      const deletedCount = res.deletedIds?.length ?? bulkConfirm.eventCount;
      notify(
        `Deleted ${deletedCount} scan row${deletedCount === 1 ? '' : 's'} and cleaned ${res.objectsDeleted ?? 0} crop file${res.objectsDeleted === 1 ? '' : 's'}.`,
        'success'
      );
      setBulkConfirm(null);

      window.dispatchEvent(new CustomEvent('slotix:telemetry-sync'));
      window.dispatchEvent(
        new CustomEvent('slotix:cctv-events-changed', {
          detail: { source: 'logbook', deletedIds: res.deletedIds ?? targetIds },
        })
      );

      if (bulkConfirm.mode === 'exited' || bulkConfirm.mode === 'filtered') {
        setPage(1);
        void fetchLogbook({ silent: true });
      } else {
        const settleDelay = reducedMotion ? 0 : 270;
        if (refetchTimerRef.current !== null) window.clearTimeout(refetchTimerRef.current);
        refetchTimerRef.current = window.setTimeout(() => {
          refetchTimerRef.current = null;
          if (steppedBackPage) {
            setPage((prev) => Math.max(1, prev - 1));
          } else {
            void fetchLogbook({ silent: true });
          }
        }, settleDelay);
      }
    } catch (err) {
      restoreCropCache(evictedCache);
      if (previousData) setData(previousData);
      setPage(previousPage);
      notify(
        err instanceof Error ? err.message : 'Unable to complete bulk deletion.',
        'error'
      );
    } finally {
      setBulkDeleting(false);
    }
  }, [
    canDeleteLogbook,
    bulkConfirm,
    bulkDeleting,
    data,
    page,
    view,
    debouncedSearch,
    status,
    confidence,
    reviewOnly,
    locationId,
    bounds.fromIso,
    bounds.toIso,
    reducedMotion,
    fetchLogbook,
    notify,
  ]);

  const handleFlagWrongRead = async () => {
    if (!selection) return;
    const target =
      selection.kind === 'paired' ? selection.visit.entry ?? selection.visit.exit : selection.event;
    if (!target || flagging) return;
    setFlagging(true);
    try {
      await apiRequest(`/api/vehicle-logbook/events/${target.id}/flag`, {
        method: 'PATCH',
        body: { note: flagNote.trim() },
      });
      notify('Wrong plate read flagged for review.', 'success');
      setSelection(null);
      setFlagNote('');
      setRefreshToken((value) => value + 1);
      void fetchLogbook();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to flag this read.', 'error');
    } finally {
      setFlagging(false);
    }
  };

  const savePlateReview = async (mode: 'correct' | 'verify', overridePlate?: string) => {
    const targetEvent = plateTargetEvent;
    if (!targetEvent || plateSaving || !selection) return;
    const submittedPlate = normalizePlateInput(overridePlate ?? plateDraft);
    if (mode === 'correct' && (submittedPlate.length < 4 || submittedPlate.length > 12)) {
      notify('Plate must contain 4 to 12 letters or digits.', 'error');
      return;
    }
    setPlateSaving(true);
    setPlatePhase('confirming');
    try {
      const res = await apiRequest<PlateReviewResponse>(
        `/api/vehicle-logbook/events/${targetEvent.id}/plate`,
        {
          method: 'PATCH',
          body: {
            mode,
            ...(mode === 'correct' ? { plateNumber: submittedPlate } : {}),
            note: plateNote.trim().slice(0, 140),
          },
        }
      );
      const fixedPlate =
        normalizePlateInput(res.event?.plate || submittedPlate) || eventPlateText(targetEvent);
      setPlateDraft(fixedPlate);
      setPlatePhase('confirmed');

      const repaired = res.repairedVisit;
      let message: string;
      if (mode === 'verify') {
        message = `AI plate read confirmed${fixedPlate ? ` for ${fixedPlate}` : ''} — removed from Needs Review`;
      } else if (repaired?.paired && repaired.newlyPaired && repaired.pairedWith) {
        const side = repaired.pairedWith === 'entry' ? 'Entry' : 'Exit';
        message = `Plate fixed to ${fixedPlate} — automatically paired with ${side} (Stay: ${repaired.stayDuration || '—'})`;
      } else {
        message = 'Plate updated & logged in audit trail';
      }
      notify(message, 'success');

      window.dispatchEvent(
        new CustomEvent('slotix:cctv-events-changed', {
          detail: { source: 'logbook-plate-fix', eventId: targetEvent.id },
        })
      );
      window.dispatchEvent(new CustomEvent('slotix:telemetry-sync'));

      const refreshed = await fetchLogbook({ silent: true });
      if (refreshed) {
        preserveReviewRef.current = targetEvent.id;
        if (selection.kind === 'paired') {
          const updatedVisit =
            refreshed.visits.find(
              (visit) => visit.entry?.id === targetEvent.id || visit.exit?.id === targetEvent.id
            ) ?? refreshed.visits.find((visit) => visit.key === selection.visit.key);
          if (updatedVisit) {
            setSelection({ kind: 'paired', visit: updatedVisit });
            const nextTarget =
              updatedVisit.entry?.id === targetEvent.id
                ? updatedVisit.entry
                : updatedVisit.exit?.id === targetEvent.id
                  ? updatedVisit.exit
                  : null;
            if (nextTarget) {
              setPlateTargetId(nextTarget.id);
              setPlateDraft(eventPlateText(nextTarget));
            }
          } else {
            setSelection(null);
          }
        } else {
          const updatedEvent = (refreshed.events ?? []).find((event) => event.id === targetEvent.id);
          if (updatedEvent) {
            setSelection({ kind: 'raw', event: updatedEvent });
            setPlateDraft(eventPlateText(updatedEvent));
          } else {
            setSelection(null);
          }
        }
      }

      if (platePhaseTimerRef.current !== null) window.clearTimeout(platePhaseTimerRef.current);
      platePhaseTimerRef.current = window.setTimeout(
        () => {
          platePhaseTimerRef.current = null;
          setPlatePhase('idle');
        },
        reducedMotion ? 0 : 1100
      );
    } catch (err) {
      setPlatePhase('idle');
      notify(err instanceof Error ? err.message : 'Unable to update this plate.', 'error');
    } finally {
      setPlateSaving(false);
    }
  };

  const handleExportCsv = async () => {
    if (exportingCsv) return;
    setExportingCsv(true);
    try {
      const params = new URLSearchParams();
      params.set('view', view);
      if (debouncedSearch) params.set('q', debouncedSearch);
      if (bounds.fromIso) params.set('from', bounds.fromIso);
      if (bounds.toIso) params.set('to', bounds.toIso);
      if (status !== 'all') params.set('status', status);
      if (confidence !== 'all') params.set('confidence', confidence);
      if (reviewOnly) params.set('review', 'needs');
      if (locationId) params.set('locationId', String(locationId));

      const res = await apiRequest<{
        view: LogbookView;
        visits: LogbookVisit[];
        events: LogbookRawEvent[];
      }>(`/api/vehicle-logbook/export?${params.toString()}`);

      const csvRows: Array<Array<string | number>> = [];
      if (view === 'raw') {
        const list = res.events ?? [];
        if (list.length === 0) {
          notify('No raw events match these filters.', 'error');
          return;
        }
        csvRows.push([
          'Plate',
          'Event Type',
          'Facility',
          ...(showOwnerColumn ? ['Owner / Manager'] : []),
          'Zone',
          'Camera',
          'Time (IST)',
          'Confidence',
          'Review Status',
          'Match Status',
          'Original AI Plate',
          'OCR Review Status',
          'Corrected By',
          'Correction Note',
        ]);
        for (const item of list) {
          csvRows.push([
            item.plate,
            item.eventType === 'vehicle_exit' ? 'EXIT' : 'ENTRY',
            item.locationName,
            ...(showOwnerColumn ? [item.ownerLabel || '—'] : []),
            item.zoneName || '—',
            item.cameraName || '—',
            formatIst(item.time),
            confidencePct(item.confidence),
            item.reviewStatus || '—',
            item.matchStatus || '—',
            item.originalPlateNumber || '—',
            item.ocrReviewStatus || 'unreviewed',
            item.plateCorrectedByName || '—',
            item.plateCorrectionNote || '—',
          ]);
        }
      } else {
        const list = res.visits ?? [];
        if (list.length === 0) {
          notify('No vehicle visits match these filters.', 'error');
          return;
        }
        csvRows.push([
          'Plate',
          'Facility',
          ...(showOwnerColumn ? ['Owner / Manager'] : []),
          'Zone',
          'Camera',
          'Entry (IST)',
          'Exit (IST)',
          'Stay Duration',
          'Entry Confidence',
          'Exit Confidence',
          'Status',
          'Original AI Plate',
          'OCR Review Status',
          'Corrected By',
          'Correction Note',
        ]);
        for (const visit of list) {
          const auditEvent =
            [visit.exit, visit.entry].find(
              (event) =>
                event &&
                (event.originalPlateNumber ||
                  (event.ocrReviewStatus && event.ocrReviewStatus !== 'unreviewed'))
            ) ??
            visit.entry ??
            visit.exit;
          const entryMs = visit.entry ? new Date(visit.entry.time).getTime() : NaN;
          const exitMs = visit.exit ? new Date(visit.exit.time).getTime() : NaN;
          const stay =
            Number.isFinite(entryMs) && Number.isFinite(exitMs)
              ? formatElapsedDuration(Math.max(0, Math.floor((exitMs - entryMs) / 1000)))
              : visit.status === 'inside'
                ? 'Still Inside'
                : '—';
          csvRows.push([
            visit.plate,
            visit.locationName,
            ...(showOwnerColumn ? [visit.ownerLabel || '—'] : []),
            visit.zoneName || '—',
            visit.entry?.cameraName || visit.exit?.cameraName || '—',
            visit.entry ? formatIst(visit.entry.time) : '—',
            visit.exit ? formatIst(visit.exit.time) : visit.status === 'inside' ? 'Still Inside' : '—',
            stay,
            visit.entry ? confidencePct(visit.entry.confidence) : '—',
            visit.exit ? confidencePct(visit.exit.confidence) : '—',
            statusMeta(visit.status).label,
            auditEvent?.originalPlateNumber || '—',
            auditEvent?.ocrReviewStatus || 'unreviewed',
            auditEvent?.plateCorrectedByName || '—',
            auditEvent?.plateCorrectionNote || '—',
          ]);
        }
      }

      const csv = csvRows
        .map((line) =>
          line
            .map((cell) => {
              const text = String(cell ?? '');
              return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
            })
            .join(',')
        )
        .join('\r\n');
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `slotix-vehicle-logbook-${view}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      notify(
        `Downloaded ${csvRows.length - 1} log row${csvRows.length - 1 === 1 ? '' : 's'} to CSV.`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to export CSV.', 'error');
    } finally {
      setExportingCsv(false);
    }
  };

  const summary = data?.summary ?? { totalVisits: 0, inside: 0, exited: 0, cropsSaved: 0, needsReviewCount: 0 };
  const visits = data?.visits ?? [];
  const rawEvents = data?.events ?? [];
  const pageSize = data?.pageSize ?? 25;
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(total, page * pageSize);

  const thClass =
    'px-2 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-[#64748b] whitespace-nowrap';
  const tdWrapClass = 'px-2 py-0 align-middle text-[11px] text-[#cbd5e1]';

  // Row collapse animation matching Manager detection lists (fade + slight right slide + 240ms height collapse).
  const rowVariants = useMemo(
    () => ({
      hidden: reducedMotion ? { opacity: 1 } : { opacity: 0, y: 4 },
      visible: {
        opacity: 1,
        y: 0,
        x: 0,
        borderBottomColor: 'rgba(255,255,255,0.05)',
        transition: { duration: reducedMotion ? 0 : 0.16 },
      },
      exit: reducedMotion
        ? {
            opacity: 0,
            transition: { duration: 0 },
          }
        : {
            opacity: 0,
            x: 12,
            borderBottomColor: 'rgba(255,255,255,0)',
            transition: { duration: 0.24, ease: [0.42, 0, 0.58, 1] as [number, number, number, number] },
          },
    }),
    [reducedMotion]
  );

  const cellCollapseVariants = useMemo(
    () => ({
      hidden: { height: 'auto', opacity: 1 },
      visible: {
        height: 'auto',
        opacity: 1,
        transition: { duration: reducedMotion ? 0 : 0.16 },
      },
      exit: reducedMotion
        ? { opacity: 0, transition: { duration: 0 } }
        : {
            height: 0,
            paddingTop: 0,
            paddingBottom: 0,
            opacity: 0,
            overflow: 'hidden' as const,
            transition: { duration: 0.24, ease: [0.42, 0, 0.58, 1] as [number, number, number, number] },
          },
    }),
    [reducedMotion]
  );

  const pairedColCount = 9 + (showOwnerColumn ? 1 : 0);
  const rawColCount = 8 + (showOwnerColumn ? 1 : 0);

  const modalEntryEvent =
    selection?.kind === 'paired'
      ? selection.visit.entry
      : selection?.kind === 'raw' && selection.event.eventType !== 'vehicle_exit'
        ? selection.event
        : null;
  const modalExitEvent =
    selection?.kind === 'paired'
      ? selection.visit.exit
      : selection?.kind === 'raw' && selection.event.eventType === 'vehicle_exit'
        ? selection.event
        : null;
  const modalPrimaryCropEvent =
    selection?.kind === 'paired'
      ? pickPrimaryCropEvent(selection.visit.entry, selection.visit.exit)
      : selection?.kind === 'raw'
        ? selection.event
        : null;
  const modalCropLayoutId =
    selection?.kind === 'paired'
      ? `logbook-crop-visit-${selection.visit.key}`
      : selection?.kind === 'raw'
        ? `logbook-crop-raw-${selection.event.id}`
        : undefined;
  const cropSpringTransition = reducedMotion
    ? ({ duration: 0 } as const)
    : ({ type: 'spring', stiffness: 380, damping: 32, mass: 0.8 } as const);

  const reviewableEvents = [modalEntryEvent, modalExitEvent].filter(
    (event): event is LogbookEvent => event !== null
  );
  const plateTargetEvent = reviewableEvents.find((event) => event.id === plateTargetId) ?? null;
  const plateTargetLocationId =
    selection?.kind === 'paired'
      ? selection.visit.locationId
      : selection?.kind === 'raw'
        ? selection.event.locationId
        : null;
  const plateTargetIsOrphan =
    selection?.kind === 'paired' && selection.visit.status === 'orphan_exit'
      ? selection.visit.exit?.id === plateTargetEvent?.id
      : Boolean(plateTargetEvent?.orphanExit);
  const plateDraftNormalized = normalizePlateInput(plateDraft);
  const plateSuggestions =
    plateTargetEvent &&
    plateDraftNormalized.length >= 3 &&
    (plateTargetIsOrphan || isLowConfidenceEvent(plateTargetEvent))
      ? (data?.openInside ?? [])
          .filter((entry) => {
            if (entry.locationId !== plateTargetLocationId) return false;
            const plate = normalizePlateInput(entry.plate);
            if (!plate || plate === plateDraftNormalized) return false;
            const dist = plateEditDistance(plate, plateDraftNormalized);
            return dist >= 1 && dist <= 2;
          })
          .slice(0, 3)
      : [];
  const showVerifyButton =
    plateTargetEvent !== null &&
    isLowConfidenceEvent(plateTargetEvent) &&
    isUnreviewedEvent(plateTargetEvent);
  const showAuditStrip =
    plateTargetEvent !== null &&
    (Boolean(plateTargetEvent.originalPlateNumber) ||
      plateTargetEvent.ocrReviewStatus === 'corrected' ||
      plateTargetEvent.ocrReviewStatus === 'verified');

  const modalBusy = useMemo(() => {
    if (!selection) return false;
    if (selection.kind === 'paired') {
      const ids = [selection.visit.entry?.id, selection.visit.exit?.id].filter(
        (id): id is number => typeof id === 'number'
      );
      return (
        deletingKeys.has(`visit:${selection.visit.key}`) ||
        ids.some((id) => deletingEventIds.has(id))
      );
    }
    return (
      deletingKeys.has(`raw:${selection.event.id}`) ||
      deletingEventIds.has(selection.event.id)
    );
  }, [selection, deletingKeys, deletingEventIds]);

  const insideShare =
    summary.totalVisits > 0
      ? Math.round((summary.inside / summary.totalVisits) * 100)
      : 0;
  const exitedShare =
    summary.totalVisits > 0
      ? Math.round((summary.exited / summary.totalVisits) * 100)
      : 0;
  const cropExpectedDenom = Math.max(summary.totalVisits, summary.cropsSaved, 1);
  const cropsShare =
    summary.cropsSaved > 0
      ? Math.min(100, Math.round((summary.cropsSaved / cropExpectedDenom) * 100))
      : 0;

  return (
    <LayoutGroup>
    <StaggerView className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#f8fafc]">Vehicle Logbook</h2>
          <p className="mt-0.5 text-[11px] text-[#94a3b8]">
            Paired entry–exit register, plate crops, and stay durations across your facilities · Times shown in IST.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Logbook view mode"
            className="inline-flex h-8 items-center rounded-lg border border-white/[0.08] bg-[#11141b] p-0.5"
          >
            {(
              [
                { id: 'paired', label: 'Paired Visits', Icon: Layers },
                { id: 'raw', label: 'All Raw Entry/Exit Events', Icon: List },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = view === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setView(id)}
                  className={`relative inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                    active ? 'text-[#f8fafc]' : 'text-[#94a3b8] hover:text-[#f8fafc]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="logbook-view-pill"
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 460, damping: 34, mass: 0.7 }
                      }
                      className="slotix-nav-active slotix-nav-pill pointer-events-none absolute inset-0 z-0 rounded-md border"
                      aria-hidden="true"
                    />
                  )}
                  <Icon className={`relative z-10 h-3 w-3 ${active ? 'text-[#f28c6b]' : ''}`} aria-hidden="true" />
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>

          <VehicleLogExportButton
            search={debouncedSearch}
            fromIso={bounds.fromIso}
            toIso={bounds.toIso}
            locationId={locationId}
          />
          <MorphActionButton
            type="button"
            variant="secondary"
            size="sm"
            label="Download CSV"
            onAction={handleExportCsv}
            disabled={exportingCsv}
            className="h-8 !min-h-0 px-2.5 py-0 text-[11px]"
          >
            <ArrowDownToLine className="h-3.5 w-3.5 text-[#f28c6b]" aria-hidden="true" />
            <span>Download CSV</span>
          </MorphActionButton>

          {canDeleteLogbook && (
            <div ref={bulkMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={bulkMenuOpen}
                disabled={loading || bulkPreviewLoading || bulkDeleting}
                onClick={() => setBulkMenuOpen((prev) => !prev)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/12 px-2.5 text-[11px] font-semibold text-rose-300 transition-colors hover:border-rose-400/60 hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {bulkPreviewLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Bulk Delete</span>
                <ChevronDown
                  className={`h-3 w-3 transition-transform duration-150 ${bulkMenuOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {bulkMenuOpen && (
                <div
                  role="menu"
                  aria-label="Bulk delete options"
                  className="absolute right-0 z-40 mt-1.5 w-64 rounded-xl border border-white/[0.1] bg-[#13151b]/95 p-1.5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.95),0_0_24px_-12px_rgba(244,63,94,0.3)] backdrop-blur-md"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={(view === 'paired' ? visits.length : rawEvents.length) === 0}
                    onClick={() => void openBulkConfirm('page')}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-[#f8fafc] hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  >
                    <span>Delete Current Page</span>
                    <span className="font-mono text-[10px] text-rose-300">
                      ({view === 'paired' ? visits.length : rawEvents.length})
                    </span>
                  </button>
                  {view === 'paired' && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={summary.exited === 0}
                      onClick={() => void openBulkConfirm('exited')}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-[#f8fafc] hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                    >
                      <span>Delete Exited in Current Filter</span>
                      <span className="font-mono text-[10px] text-rose-300">({summary.exited})</span>
                    </button>
                  )}
                  <div className="my-1 h-px bg-white/[0.07]" aria-hidden="true" />
                  <button
                    type="button"
                    role="menuitem"
                    disabled={total === 0}
                    onClick={() => void openBulkConfirm('filtered')}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] font-medium text-rose-300 hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  >
                    <span>Delete All Matching Current Filter</span>
                    <span className="font-mono text-[10px]">({total})</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setRefreshToken((value) => value + 1);
              void fetchLogbook();
            }}
            aria-label="Refresh logbook"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#2e323c] bg-[#13151b] text-[#94a3b8] hover:border-[#e07a5f]/50 hover:text-[#f8fafc] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Main Dashboard-styled KPI strip */}
      <div className="slotix-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard
          label="Total Visits"
          icon={Timer}
          accent="turquoise"
          value={<RollingNumber value={summary.totalVisits} />}
          sublabel={`${summary.inside} inside · ${summary.exited} exited`}
          progress={summary.totalVisits > 0 ? 100 : 0}
        />
        <MetricCard
          label="Currently Inside"
          icon={LogIn}
          accent="emerald"
          value={<RollingNumber value={summary.inside} />}
          sublabel={`${insideShare}% of filtered visits`}
          progress={insideShare}
        />
        <MetricCard
          label="Exited"
          icon={LogOut}
          accent="cyan"
          value={<RollingNumber value={summary.exited} />}
          sublabel={`${exitedShare}% completed stays`}
          progress={exitedShare}
        />
        <MetricCard
          label="Crops Saved"
          icon={ShieldAlert}
          accent="amber"
          value={<RollingNumber value={summary.cropsSaved} />}
          sublabel={data?.storageConfigured ? 'Storage + local crops' : 'Local evidence crops'}
          progress={cropsShare}
        />
      </div>

      {/* Filters (clock-glow border without vertical jump when menus open) */}
      <div className="slotix-panel slotix-no-lift flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.08] p-2.5">
        <div className="relative min-w-[190px] flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748b]"
            aria-hidden="true"
          />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search plate, camera, zone or event ID"
            aria-label="Search plate, camera, zone or event ID"
            className="h-8 w-full rounded-lg border border-white/[0.08] bg-[#0f1117] pl-8 pr-2.5 text-[11px] text-[#f8fafc] placeholder:text-[#64748b] outline-none focus:border-[#e07a5f] focus:ring-2 focus:ring-[#e07a5f]/20"
          />
        </div>

        <GlassSelect
          aria-label="Date range"
          value={range}
          onChange={(event) => setRange(event.target.value as RangePreset)}
          className="h-8 min-w-[120px] text-[11px]"
        >
          <option value="today">Today</option>
          <option value="7d">Last 7 Days</option>
          <option value="custom">Custom</option>
        </GlassSelect>

        {range === 'custom' && (
          <GlassDateRangePicker
            value={{ from: customFrom, to: customTo }}
            onChange={(next) => {
              setCustomFrom(next.from);
              setCustomTo(next.to);
            }}
            onClear={() => {
              setCustomFrom('');
              setCustomTo('');
            }}
            compact
          />
        )}

        <GlassSelect
          aria-label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value as StatusFilter)}
          className="h-8 min-w-[110px] text-[11px]"
        >
          <option value="all">{view === 'raw' ? 'All Events' : 'All Status'}</option>
          <option value="inside">{view === 'raw' ? 'Entries Only' : 'Inside'}</option>
          <option value="exited">{view === 'raw' ? 'Exits Only' : 'Exited'}</option>
          {view === 'paired' && <option value="orphan_exit">Orphan Exit</option>}
        </GlassSelect>

        <GlassSelect
          aria-label="Confidence"
          value={confidence}
          onChange={(event) => setConfidence(event.target.value as ConfidenceFilter)}
          className="h-8 min-w-[120px] text-[11px]"
        >
          <option value="all">All Confidence</option>
          <option value="high">High (&ge;90%)</option>
          <option value="low">Low (&lt;75%)</option>
        </GlassSelect>

        <button
          type="button"
          onClick={() => setReviewOnly((prev) => !prev)}
          aria-pressed={reviewOnly}
          title="Show unreviewed detections under 80% confidence and Orphan Exit rows"
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium slotix-transition cursor-pointer ${
            reviewOnly
              ? 'border-amber-500/55 bg-amber-500/15 text-amber-200'
              : 'border-amber-500/25 bg-amber-500/[0.06] text-amber-300/90 hover:border-amber-500/45 hover:text-amber-200'
          }`}
        >
          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
          <span>Needs Review (&lt;80%)</span>
          <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums text-amber-200">
            {summary.needsReviewCount ?? 0}
          </span>
        </button>

        {locations.length > 0 && (
          <GlassSelect
            aria-label="Facility"
            value={locationId ? String(locationId) : ''}
            onChange={(event) => {
              const value = Number.parseInt(event.target.value, 10);
              setLocationId(Number.isInteger(value) && value > 0 ? value : null);
            }}
            className="h-8 min-w-[150px] text-[11px]"
          >
            <option value="">All Facilities</option>
            {locations.map((loc) => (
              <option key={loc.id} value={String(loc.id)}>
                {loc.name}
              </option>
            ))}
          </GlassSelect>
        )}
      </div>

      {!data?.storageConfigured && data && (
        <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">
          Crop images are not saved yet because Supabase Storage is not configured. Entry and exit text records still
          work.
        </p>
      )}

      {error && (
        <p className="rounded-lg border border-[#f43f5e]/25 bg-[#f43f5e]/10 px-3 py-2 text-[11px] text-[#f43f5e]">
          {error}
        </p>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#11141b]/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_18px_40px_-28px_rgba(0,0,0,0.95)]">
        <div className="obs-scroll overflow-x-auto">
          {view === 'paired' ? (
            <table className="w-full min-w-[860px] border-collapse">
              <thead className="border-b border-white/[0.07] bg-[#13151b]/90">
                <tr>
                  <th className={thClass}>Image</th>
                  <th className={thClass}>Plate</th>
                  <th className={thClass}>Facility / Zone / Camera</th>
                  {showOwnerColumn && <th className={thClass}>Owner</th>}
                  <th className={thClass}>Entry (IST)</th>
                  <th className={thClass}>Exit (IST)</th>
                  <th className={thClass}>Stay Duration</th>
                  <th className={thClass}>Confidence</th>
                  <th className={thClass}>Status</th>
                  <th className={`${thClass} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && visits.length === 0 ? (
                  Array.from({ length: 6 }).map((_, index) => (
                    <tr key={`skeleton-${index}`} className="border-b border-white/[0.05]">
                      <td colSpan={pairedColCount} className="px-3 py-2.5">
                        <CopperSkeleton className="h-10 w-full rounded-lg" />
                      </td>
                    </tr>
                  ))
                ) : (
                  <AnimatePresence initial={false}>
                    {visits.map((visit) => {
                      const meta = statusMeta(visit.status);
                      const entryMs = visit.entry ? new Date(visit.entry.time).getTime() : NaN;
                      const exitMs = visit.exit ? new Date(visit.exit.time).getTime() : NaN;
                      let stayText = '—';
                      if (Number.isFinite(entryMs) && Number.isFinite(exitMs)) {
                        stayText = formatElapsedDuration(Math.max(0, Math.floor((exitMs - entryMs) / 1000)));
                      } else if (visit.status === 'inside' && !Number.isFinite(entryMs)) {
                        stayText = 'Still Inside';
                      }
                      const isInsideVisit = visit.status === 'inside';
                      const cameras = [visit.entry?.cameraName, visit.exit?.cameraName]
                        .filter((name): name is string => Boolean(name))
                        .filter((name, idx, arr) => arr.indexOf(name) === idx)
                        .join(' / ') || '—';
                      const primaryCropEvent = pickPrimaryCropEvent(visit.entry, visit.exit);
                      const cropLayoutId =
                        reducedMotion ||
                        (selection !== null &&
                          (selection.kind !== 'paired' || selection.visit.key !== visit.key))
                          ? undefined
                          : `logbook-crop-visit-${visit.key}`;
                      const visitIds = [visit.entry?.id, visit.exit?.id].filter(
                        (id): id is number => typeof id === 'number'
                      );
                      const isDeletingVisit =
                        deletingKeys.has(`visit:${visit.key}`) ||
                        visitIds.some((id) => deletingEventIds.has(id));
                      const hasBoth = Boolean(visit.entry && visit.exit);
                      const deleteTooltip = hasBoth
                        ? 'Hold to delete: removes both paired ENTRY and EXIT scan rows (and their crops) for this visit.'
                        : `Hold to delete: removes this ${visit.entry ? 'ENTRY' : 'EXIT'} scan row (and its crop).`;
                      const deleteAria = hasBoth
                        ? `Hold to delete paired visit for ${visit.plate}. Removes both paired ENTRY and EXIT scan rows and crops.`
                        : `Hold to delete ${visit.entry ? 'entry' : 'exit'} record for ${visit.plate}.`;
                      const needsReviewRow =
                        visit.status === 'orphan_exit' ||
                        needsReviewEvent(visit.entry) ||
                        needsReviewEvent(visit.exit);
                      const correctedEvent =
                        visit.entry?.ocrReviewStatus === 'corrected'
                          ? visit.entry
                          : visit.exit?.ocrReviewStatus === 'corrected'
                            ? visit.exit
                            : null;
                      const verifiedEvent = correctedEvent
                        ? null
                        : visit.entry?.ocrReviewStatus === 'verified'
                          ? visit.entry
                          : visit.exit?.ocrReviewStatus === 'verified'
                            ? visit.exit
                            : null;

                      return (
                        <motion.tr
                          key={visit.key}
                          variants={rowVariants}
                          initial="hidden"
                          animate="visible"
                          exit="exit"
                          onClick={(event) => {
                            if (shouldIgnoreRowActivation(event.target)) return;
                            openVisit(visit);
                          }}
                          tabIndex={0}
                          onKeyDown={(event) => {
                            if (shouldIgnoreRowActivation(event.target)) return;
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              openVisit(visit);
                            }
                          }}
                          className="cursor-pointer border-b border-white/[0.05] transition-colors hover:bg-[#e07a5f]/[0.05] focus-visible:bg-white/[0.04] focus-visible:outline-none"
                        >
                          <td className={tdWrapClass}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              <motion.div
                                layoutId={cropLayoutId}
                                transition={cropSpringTransition}
                                className="inline-block h-10 w-[72px] shrink-0 rounded-md"
                              >
                                <div className="logbook-crop-thumb h-10 w-[72px] overflow-hidden rounded-md border border-white/[0.08] bg-[#0f1117]">
                                  <CropThumb
                                    event={primaryCropEvent}
                                    label={visit.plate}
                                    onClick={() => openVisit(visit)}
                                  />
                                </div>
                              </motion.div>
                            </motion.div>
                          </td>
                          <td className={tdWrapClass}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-mono text-[12px] font-semibold tracking-wide text-[#f8fafc]">
                                  {visit.plate}
                                </span>
                                {needsReviewRow && (
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      openVisit(visit, { focusReview: true });
                                    }}
                                    title="Open OCR review and fix this plate"
                                    className="inline-flex items-center gap-0.5 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                                  >
                                    Review
                                  </button>
                                )}
                                {correctedEvent && (
                                  <span
                                    title={`AI raw: ${correctedEvent.originalPlateNumber || eventPlateText(correctedEvent) || '—'} → Fixed by ${correctedEvent.plateCorrectedByName || 'staff'}`}
                                    className="inline-flex items-center rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-300"
                                  >
                                    Edited
                                  </span>
                                )}
                                {verifiedEvent && (
                                  <span
                                    title={`Verified by ${verifiedEvent.plateCorrectedByName || 'staff'}`}
                                    className="inline-flex items-center text-emerald-400/80"
                                  >
                                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                  </span>
                                )}
                              </div>
                            </motion.div>
                          </td>
                          <td className={tdWrapClass}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              <div className="flex items-center gap-1 text-[11.5px] text-[#e2e8f0]">
                                <MapPin className="h-3 w-3 shrink-0 text-[#64748b]" aria-hidden="true" />
                                <span className="truncate">{visit.locationName}</span>
                              </div>
                              <div className="mt-0.5 text-[10.5px] text-[#64748b]">
                                {visit.zoneName || 'No zone'} · {cameras}
                              </div>
                            </motion.div>
                          </td>
                          {showOwnerColumn && (
                            <td className={tdWrapClass}>
                              <motion.div variants={cellCollapseVariants} className="py-2.5 text-[11px] text-[#94a3b8]">
                                {visit.ownerLabel || '—'}
                              </motion.div>
                            </td>
                          )}
                          <td className={`${tdWrapClass} whitespace-nowrap tabular-nums`}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              {visit.entry ? formatIst(visit.entry.time) : '—'}
                            </motion.div>
                          </td>
                          <td className={`${tdWrapClass} whitespace-nowrap tabular-nums`}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              {visit.exit ? formatIst(visit.exit.time) : visit.status === 'inside' ? 'Still Inside' : '—'}
                            </motion.div>
                          </td>
                          <td
                            className={`${tdWrapClass} whitespace-nowrap tabular-nums ${
                              visit.status === 'inside' ? 'text-emerald-300' : ''
                            }`}
                          >
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              {isInsideVisit ? (
                                <LiveStayDuration
                                  entryTime={visit.entry?.time}
                                  suffix=" · Still Inside"
                                />
                              ) : (
                                stayText
                              )}
                            </motion.div>
                          </td>
                          <td className={`${tdWrapClass} whitespace-nowrap tabular-nums`}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              <div>
                                <span className="text-[10px] text-[#64748b]">E </span>
                                {visit.entry ? confidencePct(visit.entry.confidence) : '—'}
                              </div>
                              <div>
                                <span className="text-[10px] text-[#64748b]">X </span>
                                {visit.exit ? confidencePct(visit.exit.confidence) : '—'}
                              </div>
                            </motion.div>
                          </td>
                          <td className={tdWrapClass}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              <div className="flex flex-wrap items-center gap-1">
                                <span
                                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${meta.className}`}
                                >
                                  {meta.label}
                                </span>
                                {visit.fuzzyMatched && (
                                  <span
                                    title={visit.fuzzyNote || 'Paired using conservative 1-character OCR match'}
                                    className="inline-flex items-center rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-300"
                                  >
                                    OCR match
                                  </span>
                                )}
                              </div>
                            </motion.div>
                          </td>
                          <td className={`${tdWrapClass} text-right`}>
                            <motion.div
                              variants={cellCollapseVariants}
                              className="flex items-center justify-end gap-1.5 py-2.5 whitespace-nowrap"
                            >
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openVisit(visit);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#13151b] px-2.5 py-1 text-[10.5px] font-medium text-[#cbd5e1] hover:border-[#e07a5f]/50 hover:text-[#f8fafc] cursor-pointer"
                              >
                                <Eye className="h-3 w-3 text-[#f28c6b]" aria-hidden="true" />
                                View Full Details
                              </button>
                              {canDeleteLogbook && (
                                <LogbookHoldToDelete
                                  onConfirm={() => void handleDeleteVisit(visit)}
                                  busy={isDeletingVisit}
                                  title={deleteTooltip}
                                  aria-label={deleteAria}
                                />
                              )}
                            </motion.div>
                          </td>
                        </motion.tr>
                      );
                    })}
                  </AnimatePresence>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[860px] border-collapse">
              <thead className="border-b border-white/[0.07] bg-[#13151b]/90">
                <tr>
                  <th className={thClass}>Plate</th>
                  <th className={thClass}>Type</th>
                  <th className={thClass}>Crop</th>
                  <th className={thClass}>Facility / Zone / Camera</th>
                  {showOwnerColumn && <th className={thClass}>Owner</th>}
                  <th className={thClass}>Time (IST)</th>
                  <th className={thClass}>Confidence</th>
                  <th className={thClass}>Review / Match</th>
                  <th className={`${thClass} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && rawEvents.length === 0 ? (
                  Array.from({ length: 6 }).map((_, index) => (
                    <tr key={`raw-skeleton-${index}`} className="border-b border-white/[0.05]">
                      <td colSpan={rawColCount} className="px-3 py-2.5">
                        <CopperSkeleton className="h-10 w-full rounded-lg" />
                      </td>
                    </tr>
                  ))
                ) : (
                  <AnimatePresence initial={false}>
                    {rawEvents.map((raw) => {
                      const typeBadge = rawTypeMeta(raw.eventType);
                      const isDeletingRaw =
                        deletingKeys.has(`raw:${raw.id}`) || deletingEventIds.has(raw.id);
                      const deleteTooltip =
                        'Hold to delete: removes only this single scan row and its crop without deleting paired scans.';
                      const deleteAria = `Hold to delete single ${
                        raw.eventType === 'vehicle_exit' ? 'EXIT' : 'ENTRY'
                      } scan for ${raw.plate}`;
                      const rawNeedsReview = needsReviewEvent(raw) || Boolean(raw.orphanExit);
                      const rawCorrected = raw.ocrReviewStatus === 'corrected';
                      const rawVerified = !rawCorrected && raw.ocrReviewStatus === 'verified';

                      return (
                        <motion.tr
                          key={raw.id}
                          variants={rowVariants}
                          initial="hidden"
                          animate="visible"
                          exit="exit"
                          onClick={(event) => {
                            if (shouldIgnoreRowActivation(event.target)) return;
                            openRawEvent(raw);
                          }}
                          tabIndex={0}
                          onKeyDown={(event) => {
                            if (shouldIgnoreRowActivation(event.target)) return;
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              openRawEvent(raw);
                            }
                          }}
                          className="cursor-pointer border-b border-white/[0.05] transition-colors hover:bg-[#e07a5f]/[0.05] focus-visible:bg-white/[0.04] focus-visible:outline-none"
                        >
                          <td className={tdWrapClass}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-mono text-[12px] font-semibold tracking-wide text-[#f8fafc]">
                                  {raw.plate}
                                </span>
                                {rawNeedsReview && (
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      openRawEvent(raw, { focusReview: true });
                                    }}
                                    title="Open OCR review and fix this plate"
                                    className="inline-flex items-center gap-0.5 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                                  >
                                    Review
                                  </button>
                                )}
                                {rawCorrected && (
                                  <span
                                    title={`AI raw: ${raw.originalPlateNumber || eventPlateText(raw) || '—'} → Fixed by ${raw.plateCorrectedByName || 'staff'}`}
                                    className="inline-flex items-center rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-300"
                                  >
                                    Edited
                                  </span>
                                )}
                                {rawVerified && (
                                  <span
                                    title={`Verified by ${raw.plateCorrectedByName || 'staff'}`}
                                    className="inline-flex items-center text-emerald-400/80"
                                  >
                                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                  </span>
                                )}
                              </div>
                            </motion.div>
                          </td>
                          <td className={tdWrapClass}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              <span
                                className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[9.5px] font-bold ${typeBadge.className}`}
                              >
                                {typeBadge.label}
                              </span>
                            </motion.div>
                          </td>
                          <td className={tdWrapClass}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              <motion.div
                                layoutId={
                                  reducedMotion ||
                                  (selection !== null &&
                                    (selection.kind !== 'raw' || selection.event.id !== raw.id))
                                    ? undefined
                                    : `logbook-crop-raw-${raw.id}`
                                }
                                transition={cropSpringTransition}
                                className="inline-block h-10 w-[72px] shrink-0 rounded-md"
                              >
                                <div className="logbook-crop-thumb h-10 w-[72px] overflow-hidden rounded-md border border-white/[0.08] bg-[#0f1117]">
                                  <CropThumb
                                    event={raw}
                                    label={typeBadge.label}
                                    onClick={() => openRawEvent(raw)}
                                  />
                                </div>
                              </motion.div>
                            </motion.div>
                          </td>
                          <td className={tdWrapClass}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              <div className="flex items-center gap-1 text-[11.5px] text-[#e2e8f0]">
                                <MapPin className="h-3 w-3 shrink-0 text-[#64748b]" aria-hidden="true" />
                                <span className="truncate">{raw.locationName}</span>
                              </div>
                              <div className="mt-0.5 text-[10.5px] text-[#64748b]">
                                {raw.zoneName || 'No zone'} · {raw.cameraName || '—'}
                              </div>
                            </motion.div>
                          </td>
                          {showOwnerColumn && (
                            <td className={tdWrapClass}>
                              <motion.div variants={cellCollapseVariants} className="py-2.5 text-[11px] text-[#94a3b8]">
                                {raw.ownerLabel || '—'}
                              </motion.div>
                            </td>
                          )}
                          <td className={`${tdWrapClass} whitespace-nowrap tabular-nums`}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              {formatIst(raw.time)}
                            </motion.div>
                          </td>
                          <td className={`${tdWrapClass} whitespace-nowrap tabular-nums`}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              {confidencePct(raw.confidence)}
                            </motion.div>
                          </td>
                          <td className={tdWrapClass}>
                            <motion.div variants={cellCollapseVariants} className="py-2.5">
                              <div className="capitalize text-[11px] text-[#e2e8f0]">
                                {raw.reviewStatus || 'pending'}
                              </div>
                              <div className="text-[10px] text-[#64748b]">
                                {raw.matchStatus || 'unmatched'}
                                {raw.bayRef ? ` · Bay ${raw.bayRef}` : ''}
                              </div>
                            </motion.div>
                          </td>
                          <td className={`${tdWrapClass} text-right`}>
                            <motion.div
                              variants={cellCollapseVariants}
                              className="flex items-center justify-end gap-1.5 py-2.5 whitespace-nowrap"
                            >
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openRawEvent(raw);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#13151b] px-2.5 py-1 text-[10.5px] font-medium text-[#cbd5e1] hover:border-[#e07a5f]/50 hover:text-[#f8fafc] cursor-pointer"
                              >
                                <Eye className="h-3 w-3 text-[#f28c6b]" aria-hidden="true" />
                                View Full Details
                              </button>
                              {canDeleteLogbook && (
                                <LogbookHoldToDelete
                                  onConfirm={() => void handleDeleteRawEvent(raw)}
                                  busy={isDeletingRaw}
                                  title={deleteTooltip}
                                  aria-label={deleteAria}
                                />
                              )}
                            </motion.div>
                          </td>
                        </motion.tr>
                      );
                    })}
                  </AnimatePresence>
                )}
              </tbody>
            </table>
          )}
        </div>

        {!loading &&
          ((view === 'paired' && visits.length === 0) || (view === 'raw' && rawEvents.length === 0)) &&
          !error && (
            <div className="p-4">
              <RadarEmptyState
                icon={ImageOff}
                tone={reviewOnly ? 'emerald' : 'copper'}
                title={
                  reviewOnly
                    ? 'All plates verified — zero low-confidence alerts'
                    : view === 'paired'
                      ? 'No vehicle visits match these filters.'
                      : 'No raw entry/exit events match these filters.'
                }
                subtitle={
                  reviewOnly
                    ? 'Every scan has been reviewed, corrected, or verified. Clear the Needs Review filter to see the full logbook.'
                    : 'Try a wider date range, clear the search, or pick All Facilities.'
                }
              />
            </div>
          )}

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] px-3 py-2.5">
          <span className="text-[11px] text-[#64748b]">
            {total === 0
              ? view === 'paired'
                ? '0 visits'
                : '0 events'
              : `Showing ${rangeStart}–${rangeEnd} of ${total} ${view === 'paired' ? 'visits' : 'events'}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              aria-label="Previous page"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.08] px-2 text-[11px] text-[#cbd5e1] hover:border-[#e07a5f]/50 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Prev
            </button>
            <span className="text-[11px] tabular-nums text-[#94a3b8]">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
              aria-label="Next page"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.08] px-2 text-[11px] text-[#cbd5e1] hover:border-[#e07a5f]/50 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Full Detail Modal / Lightbox */}
      <AnimatePresence>
        {selection && (
          <motion.div
            key="logbook-lightbox"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.16 }}
            className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
            role="dialog"
            aria-modal="true"
            aria-label={`Vehicle logbook details for ${
              selection.kind === 'paired' ? selection.visit.plate : selection.event.plate
            }`}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setSelection(null);
            }}
          >
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
              transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
              onMouseDown={(event) => event.stopPropagation()}
              className="obs-scroll relative max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#e07a5f]/25 bg-[#11141b]/95 p-5 text-[#f8fafc] shadow-[inset_0_1px_0_rgba(242,140,107,0.22),0_32px_90px_-30px_rgba(224,122,95,0.4)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-lg font-bold tracking-wide">
                      {selection.kind === 'paired' ? selection.visit.plate : selection.event.plate}
                    </span>
                    {selection.kind === 'paired' ? (
                      <>
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${statusMeta(selection.visit.status).className}`}
                        >
                          {statusMeta(selection.visit.status).label}
                        </span>
                        {selection.visit.fuzzyMatched && (
                          <span
                            title={selection.visit.fuzzyNote}
                            className="inline-flex items-center rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-300"
                          >
                            {selection.visit.fuzzyNote || 'OCR-assisted match'}
                          </span>
                        )}
                      </>
                    ) : (
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${rawTypeMeta(selection.event.eventType).className}`}
                      >
                        {rawTypeMeta(selection.event.eventType).label}
                      </span>
                    )}
                  </div>
                  {selection.kind === 'paired' ? (
                    <p className="mt-1 text-[11px] text-[#94a3b8]">
                      {selection.visit.locationName}
                      {selection.visit.locationCode ? ` (${selection.visit.locationCode})` : ''} · Zone:{' '}
                      {selection.visit.zoneName || '—'} · Stay:{' '}
                      {selection.visit.entry && selection.visit.exit
                        ? formatElapsedDuration(
                            Math.max(
                              0,
                              Math.floor(
                                (new Date(selection.visit.exit.time).getTime() -
                                  new Date(selection.visit.entry.time).getTime()) /
                                  1000
                              )
                            )
                          )
                        : selection.visit.status === 'inside' && selection.visit.entry
                          ? (
                              <LiveStayDuration
                                entryTime={selection.visit.entry.time}
                                suffix=" · Still Inside"
                              />
                            )
                          : '—'}
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] text-[#94a3b8]">
                      {selection.event.locationName}
                      {selection.event.locationCode ? ` (${selection.event.locationCode})` : ''} · Zone:{' '}
                      {selection.event.zoneName || '—'} · Event #{selection.event.id}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelection(null)}
                  aria-label="Close visit details"
                  className="rounded-lg p-1 text-[#64748b] hover:bg-white/[0.05] hover:text-[#f8fafc] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {(
                  [
                    { label: 'Entry', event: modalEntryEvent },
                    { label: 'Exit', event: modalExitEvent },
                  ] as const
                ).map(({ label, event }) => {
                  const plateLabel =
                    selection.kind === 'paired' ? selection.visit.plate : selection.event.plate;
                  const locName =
                    selection.kind === 'paired'
                      ? selection.visit.locationName
                      : selection.event.locationName;
                  const zoneLabel =
                    event?.zoneName ||
                    (selection.kind === 'paired' ? selection.visit.zoneName : selection.event.zoneName) ||
                    '—';
                  return (
                    <div key={label} className="rounded-xl border border-white/[0.08] bg-[#0b0d12] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                          {label}
                        </span>
                        {event && (
                          <span className="rounded border border-white/[0.08] px-1.5 py-0.5 text-[10px] tabular-nums text-[#cbd5e1]">
                            {confidencePct(event.confidence)} confidence
                          </span>
                        )}
                      </div>
                      <motion.div
                        layoutId={
                          !reducedMotion &&
                          event !== null &&
                          modalPrimaryCropEvent !== null &&
                          event.id === modalPrimaryCropEvent.id
                            ? modalCropLayoutId
                            : undefined
                        }
                        transition={cropSpringTransition}
                        className="mt-2 flex h-40 items-center justify-center overflow-hidden rounded-lg border border-white/[0.06] bg-[#11141b]"
                      >
                        <ModalCropPreview event={event} label={label} plate={plateLabel} />
                      </motion.div>
                      {event ? (
                        <dl className="mt-2.5 space-y-1 text-[11px]">
                          <div className="flex justify-between gap-2">
                            <dt className="text-[#64748b]">Time (IST)</dt>
                            <dd className="text-right tabular-nums text-[#e2e8f0]">{formatIst(event.time)}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-[#64748b]">Camera</dt>
                            <dd className="text-right text-[#e2e8f0]">{event.cameraName || '—'}</dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-[#64748b]">Facility / Zone</dt>
                            <dd className="text-right text-[#e2e8f0]">
                              {locName} · {zoneLabel}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-2">
                            <dt className="text-[#64748b]">Review / Match</dt>
                            <dd className="text-right capitalize text-[#e2e8f0]">
                              {event.reviewStatus || 'pending'} · {event.matchStatus || 'unmatched'}
                            </dd>
                          </div>
                          {(event.bayRef || event.matchedBookingRef || event.sessionId) && (
                            <div className="flex justify-between gap-2">
                              <dt className="text-[#64748b]">Bay / Booking</dt>
                              <dd className="text-right font-mono text-[10.5px] text-[#cbd5e1]">
                                {[
                                  event.bayRef ? `Bay ${event.bayRef}` : '',
                                  event.matchedBookingRef || '',
                                  event.sessionId ? `Session #${event.sessionId}` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </dd>
                            </div>
                          )}
                        </dl>
                      ) : (
                        <p className="mt-2.5 text-[11px] text-[#64748b]">
                          {selection.kind === 'raw'
                            ? `Single ${rawTypeMeta(selection.event.eventType).label} scan view.`
                            : label === 'Entry'
                              ? 'No entry scan was paired with this exit.'
                              : 'Vehicle is still inside.'}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {plateTargetEvent && (
                <div className="mt-4 rounded-xl border border-[#e07a5f]/25 bg-[#0b0d12] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#f8fafc]">
                      <Pencil className="h-3.5 w-3.5 text-[#f28c6b]" aria-hidden="true" />
                      OCR Review &amp; Correction
                    </div>
                    <div className="flex items-center gap-1.5">
                      {reviewableEvents.length > 1 &&
                        reviewableEvents.map((event) => {
                          const label = event.id === modalEntryEvent?.id ? 'Entry' : 'Exit';
                          const active = event.id === plateTargetEvent.id;
                          return (
                            <button
                              key={event.id}
                              type="button"
                              disabled={plateSaving}
                              onClick={() => {
                                setPlateTargetId(event.id);
                                setPlateDraft(eventPlateText(event));
                                setPlateNote(event.plateCorrectionNote || '');
                                setPlatePhase('idle');
                              }}
                              aria-pressed={active}
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold cursor-pointer disabled:opacity-50 ${
                                active
                                  ? 'border-[#e07a5f]/55 bg-[#e07a5f]/15 text-[#f28c6b]'
                                  : 'border-white/[0.08] bg-[#13151b] text-[#94a3b8] hover:text-[#f8fafc]'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      <span className="rounded border border-white/[0.08] px-1.5 py-0.5 text-[10px] tabular-nums text-[#94a3b8]">
                        {confidencePct(plateTargetEvent.confidence)} confidence
                      </span>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <input
                      ref={plateInputRef}
                      value={plateDraft}
                      onChange={(event) => setPlateDraft(normalizePlateInput(event.target.value))}
                      maxLength={12}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="e.g. MH12AB1234"
                      aria-label="Corrected plate number"
                      className="h-11 min-w-[200px] flex-1 rounded-lg border border-white/[0.1] bg-[#0f1117] px-3 font-mono text-lg font-bold tracking-wide tabular-nums text-[#f8fafc] placeholder:text-[#475569] outline-none focus-visible:border-[#e07a5f] focus-visible:ring-2 focus-visible:ring-[#e07a5f]/30"
                    />
                    {plateDraftNormalized.length > 0 && (
                      <span className="font-mono text-[10.5px] text-[#64748b] tabular-nums">
                        {plateDraftNormalized.length}/12
                      </span>
                    )}
                  </div>

                  {plateSuggestions.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 text-[10px] text-[#64748b]">
                        <Sparkles className="h-3 w-3 text-[#f28c6b]" aria-hidden="true" />
                        Smart match:
                      </span>
                      {plateSuggestions.map((entry) => (
                        <button
                          key={`${entry.locationId}-${entry.plate}`}
                          type="button"
                          disabled={plateSaving}
                          onClick={() => {
                            setPlateDraft(entry.plate);
                            void savePlateReview('correct', entry.plate);
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
                        >
                          Match open entry: {entry.plate}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {PLATE_REASON_CHIPS.map((chip) => {
                      const active = plateNote === chip;
                      return (
                        <button
                          key={chip}
                          type="button"
                          disabled={plateSaving}
                          onClick={() => setPlateNote(active ? '' : chip)}
                          aria-pressed={active}
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium cursor-pointer disabled:opacity-50 ${
                            active
                              ? 'border-[#e07a5f]/55 bg-[#e07a5f]/15 text-[#f28c6b]'
                              : 'border-white/[0.08] bg-[#13151b] text-[#94a3b8] hover:text-[#f8fafc]'
                          }`}
                        >
                          {chip}
                        </button>
                      );
                    })}
                    <input
                      value={plateNote}
                      onChange={(event) => setPlateNote(event.target.value.slice(0, 140))}
                      maxLength={140}
                      disabled={plateSaving}
                      placeholder="Custom reason note (optional)"
                      aria-label="OCR correction note"
                      className="h-7 min-w-[150px] flex-1 rounded-lg border border-white/[0.08] bg-[#0f1117] px-2 text-[10.5px] text-[#f8fafc] placeholder:text-[#64748b] outline-none focus:border-[#e07a5f] focus:ring-2 focus:ring-[#e07a5f]/20 disabled:opacity-50"
                    />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <PaymentMorphButton
                      phase={platePhase}
                      idleLabel="Save & Re-Pair"
                      confirmingLabel="Saving…"
                      confirmedLabel="Saved"
                      disabled={plateSaving || plateDraftNormalized.length < 4}
                      onClick={() => void savePlateReview('correct')}
                      className="min-w-[170px]"
                    />
                    {showVerifyButton && (
                      <button
                        type="button"
                        disabled={plateSaving || platePhase !== 'idle'}
                        onClick={() => void savePlateReview('verify')}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#13151b] px-3 text-[11px] font-medium text-[#cbd5e1] hover:border-[#e07a5f]/45 hover:text-[#f8fafc] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                        Confirm AI Read ✓
                      </button>
                    )}
                  </div>

                  {showAuditStrip && (
                    <div className="mt-3 rounded-lg border border-white/[0.07] bg-[#0f1117] p-2.5 text-[10.5px]">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-[9.5px] font-semibold uppercase tracking-wider text-[#64748b]">
                          Original AI Read
                        </span>
                        <span className="font-mono text-[11px] text-[#94a3b8] line-through">
                          {plateTargetEvent.originalPlateNumber || eventPlateText(plateTargetEvent) || '—'}
                        </span>
                        <span className="text-[#64748b]">→</span>
                        <span className="text-[9.5px] font-semibold uppercase tracking-wider text-[#64748b]">
                          Verified Plate
                        </span>
                        <span className="font-mono text-[11px] font-bold text-[#f8fafc]">
                          {eventPlateText(plateTargetEvent)}
                        </span>
                        <span
                          className={`ml-auto rounded border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                            plateTargetEvent.ocrReviewStatus === 'corrected'
                              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                              : 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                          }`}
                        >
                          {plateTargetEvent.ocrReviewStatus === 'corrected' ? 'Corrected' : 'Verified'}
                        </span>
                      </div>
                      <div className="mt-1.5 grid gap-1 text-[10px] text-[#94a3b8] sm:grid-cols-3">
                        <span>
                          Edited By:{' '}
                          <span className="text-[#cbd5e1]">
                            {plateTargetEvent.plateCorrectedByName || '—'}
                          </span>
                        </span>
                        <span>
                          Timestamp (IST):{' '}
                          <span className="tabular-nums text-[#cbd5e1]">
                            {plateTargetEvent.plateCorrectedAt
                              ? formatIst(plateTargetEvent.plateCorrectedAt)
                              : '—'}
                          </span>
                        </span>
                        <span>
                          Reason Note:{' '}
                          <span className="text-[#cbd5e1]">
                            {plateTargetEvent.plateCorrectionNote || '—'}
                          </span>
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="mt-4 rounded-xl border border-white/[0.07] bg-[#0b0d12] p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#f8fafc]">
                  <Flag className="h-3.5 w-3.5 text-[#f28c6b]" aria-hidden="true" />
                  Report / Flag wrong read
                </div>
                <p className="mt-1 text-[10.5px] leading-relaxed text-[#64748b]">
                  Flags the{' '}
                  {selection.kind === 'raw'
                    ? selection.event.eventType === 'vehicle_exit'
                      ? 'exit'
                      : 'entry'
                    : selection.visit.entry
                      ? 'entry'
                      : 'exit'}{' '}
                  scan for manager review. The plate text is not changed here.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    value={flagNote}
                    onChange={(event) => setFlagNote(event.target.value)}
                    maxLength={300}
                    placeholder="Optional note, for example: plate shows MH12AB1234"
                    aria-label="Flag note"
                    className="h-8 min-w-[200px] flex-1 rounded-lg border border-white/[0.08] bg-[#0f1117] px-2.5 text-[11px] text-[#f8fafc] placeholder:text-[#64748b] outline-none focus:border-[#e07a5f] focus:ring-2 focus:ring-[#e07a5f]/20"
                  />
                  <button
                    type="button"
                    disabled={flagging || modalBusy}
                    onClick={() => void handleFlagWrongRead()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#e07a5f]/40 bg-[#e07a5f]/10 px-3 text-[11px] font-semibold text-[#f28c6b] hover:border-[#e07a5f]/70 disabled:opacity-60 cursor-pointer"
                  >
                    {flagging ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Flag wrong read
                  </button>
                </div>
              </div>

              {/* Detail Modal Footer with Hold-to-Delete */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-3.5">
                <p className="text-[10.5px] text-[#64748b]">
                  {canDeleteLogbook
                    ? selection.kind === 'paired' && selection.visit.entry && selection.visit.exit
                      ? 'Deleting this visit removes both paired ENTRY and EXIT scan rows and their crops.'
                      : 'Deleting removes this scan row and its crop from Storage.'
                    : 'Inspection mode.'}
                </p>
                <div className="flex items-center gap-2">
                  {canDeleteLogbook && (
                    <LogbookHoldToDelete
                      busy={modalBusy}
                      title={
                        selection.kind === 'paired' && selection.visit.entry && selection.visit.exit
                          ? 'Hold to delete: removes both paired ENTRY and EXIT scan rows and crops'
                          : 'Hold to delete: removes this scan row and its crop'
                      }
                      aria-label={
                        selection.kind === 'paired'
                          ? `Hold to delete visit for ${selection.visit.plate}`
                          : `Hold to delete scan for ${selection.event.plate}`
                      }
                      onConfirm={() => {
                        if (selection.kind === 'paired') {
                          void handleDeleteVisit(selection.visit);
                        } else {
                          void handleDeleteRawEvent(selection.event);
                        }
                      }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setSelection(null)}
                    className="inline-flex h-8 items-center rounded-lg border border-white/[0.1] bg-[#13151b] px-3 text-[11px] font-medium text-[#cbd5e1] hover:border-white/[0.2] hover:text-[#f8fafc] cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Bulk Delete Confirmation Modal */}
      <AnimatePresence>
        {canDeleteLogbook && bulkConfirm && (
          <motion.div
            key="logbook-bulk-delete-modal"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.16 }}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="logbook-bulk-delete-title"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !bulkDeleting) setBulkConfirm(null);
            }}
          >
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.985 }}
              transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
              onMouseDown={(event) => event.stopPropagation()}
              className="w-full max-w-md rounded-2xl border border-rose-500/35 bg-[#11141b]/95 p-5 text-[#f8fafc] shadow-[inset_0_1px_0_rgba(244,63,94,0.22),0_32px_90px_-24px_rgba(244,63,94,0.45)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-rose-500/35 bg-rose-500/15 text-rose-300">
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 id="logbook-bulk-delete-title" className="text-sm font-semibold text-[#f8fafc]">
                      {bulkConfirm.title}
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[#94a3b8]">
                      Permanent database &amp; crop storage cleanup
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={() => setBulkConfirm(null)}
                  aria-label="Cancel bulk delete"
                  className="rounded-lg p-1 text-[#64748b] hover:bg-white/[0.05] hover:text-[#f8fafc] disabled:opacity-40 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="mt-3 text-xs leading-relaxed text-[#cbd5e1]">
                {bulkConfirm.description}
              </p>

              <div className="mt-4 grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-white/[0.08] bg-[#0b0d12] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[#64748b]">
                    {view === 'paired' ? 'Visits' : 'Events'}
                  </div>
                  <div className="mt-1 font-mono text-base font-bold text-[#f8fafc] tabular-nums">
                    {bulkConfirm.recordCount}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#0b0d12] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[#64748b]">
                    DB Rows
                  </div>
                  <div className="mt-1 font-mono text-base font-bold text-rose-300 tabular-nums">
                    {bulkConfirm.eventCount}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#0b0d12] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-[#64748b]">
                    Crop Images
                  </div>
                  <div className="mt-1 font-mono text-base font-bold text-amber-300 tabular-nums">
                    {bulkConfirm.cropCount}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-end gap-2 border-t border-white/[0.08] pt-3.5">
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={() => setBulkConfirm(null)}
                  className="inline-flex h-8 items-center rounded-lg border border-white/[0.1] bg-[#13151b] px-3 text-[11px] font-medium text-[#cbd5e1] hover:border-white/[0.2] hover:text-[#f8fafc] disabled:opacity-40 cursor-pointer"
                >
                  Cancel
                </button>
                <HoldToDelete
                  onConfirm={() => void executeBulkDeleteConfirm()}
                  busy={bulkDeleting}
                  holdMs={900}
                  idleLabel="Hold to delete permanently"
                  busyLabel="Deleting..."
                  aria-label="Hold to delete matching logbook records permanently"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-500/45 bg-rose-500/15 hover:bg-rose-500/25 px-3 text-[11px] font-semibold text-rose-200 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </HoldToDelete>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </StaggerView>
    </LayoutGroup>
  );
}

export default VehicleLogbookPanel;
