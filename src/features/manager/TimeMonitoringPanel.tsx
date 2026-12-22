import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  CreditCard,
  IndianRupee,
  LogOut,
  RefreshCw,
  Smartphone,
  Timer,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useToast } from '../../components/Toast';
import {
  ActionButton,
  MetricCard,
  SectionHeader,
  SurfaceCard,
} from '../../components/ui/SlotixUI';
import { RadarEmptyState } from '../../components/RadarEmptyState';
import { MorphActionButton } from '../../components/MorphActionButton';
import { RefreshParkingLane, useRefreshAnimation } from '../../components/RefreshParkingLane';
import { GlassSelect } from '../../components/GlassSelect';
import { RollingNumber } from '../../components/RollingNumber';
import { LiveOperationsClock } from '../dashboards/LiveOperationsClock';
import { getLiveNowMs, syncLiveClockFromServer, useLiveNow } from '../../components/LiveStayDuration';
import { StaggerView } from '../../components/StaggerView';
import { CopperSkeleton } from '../../components/CopperSkeleton';
import { PaymentMorphButton, type PaymentMorphPhase } from '../../components/PaymentMorph';
import { formatDateTime } from '../../utils/format';
import type { ManagerLocationOption } from './ManagerOpsPanels';
import {
  OVERSTAY_GRACE_MINUTES,
  calculateLiveOverstayChargeCents,
  computeMonitorPhase,
  formatBookedDuration,
  formatClockDuration,
  formatRupees,
  type MonitorPhase,
} from '../../lib/liveBilling';

interface PayLaterArrival {
  id: number;
  bookingRef: string;
  locationId: number;
  locationName: string;
  slotCode: string;
  zoneName: string;
  floor: string;
  plateNumber: string;
  vehicleLabel: string;
  customerName: string;
  customerEmail: string;
  startTime: string;
  endTime: string;
  amountCents: number;
  currency: string;
  status: string;
  paymentStatus: string;
  paymentMethod?: string | null;
  bookingType?: string;
  createdAt?: string;
}

interface ActiveSessionRow {
  id: number;
  bookingRef: string;
  locationId: number;
  locationName: string;
  slotCode: string;
  zoneName: string;
  floor: string;
  plateNumber: string;
  vehicleLabel: string;
  customerName: string;
  entryTime: string;
  expectedExitTime: string;
  hourlyRateCents?: number;
  entryMethod?: string;
  bookingStartTime?: string;
  bookingEndTime?: string;
}

interface TimeMonitoringResponse {
  arrivals?: PayLaterArrival[];
  sessions?: ActiveSessionRow[];
  graceMinutes?: number;
  serverTime?: string;
}

type MonitorFilter = 'all' | 'overstay' | 'expiring' | 'paylater';
type PayLaterMethod = 'cash' | 'upi' | 'card';

function PulsingColonTime({ value }: { value: string }) {
  const parts = value.split(':');
  return (
    <>
      {parts.map((part, index) => (
        <React.Fragment key={index}>
          {index > 0 && (
            <span aria-hidden="true" className="slotix-colon-pulse">
              :
            </span>
          )}
          {part}
        </React.Fragment>
      ))}
    </>
  );
}

/** Live clock card: only this small wrapper re-renders every second. */
function LiveClockHost({
  sessions,
  facilityCount,
  graceMinutes,
}: {
  sessions: ActiveSessionRow[];
  facilityCount: number;
  graceMinutes: number;
}) {
  const now = useLiveNow();
  let overstayCount = 0;
  for (const row of sessions) {
    if (computeMonitorPhase(now, new Date(row.expectedExitTime).getTime()) === 'overstay') {
      overstayCount += 1;
    }
  }
  return (
    <LiveOperationsClock
      nowMs={now}
      overstayCount={overstayCount}
      activeSessions={sessions.length}
      facilityCount={facilityCount}
      graceMinutes={graceMinutes}
    />
  );
}

/** KPI 3: live overstay count updated on the shared 1-second clock. */
function LiveOverstayCount({ sessions }: { sessions: ActiveSessionRow[] }) {
  const now = useLiveNow();
  let count = 0;
  for (const row of sessions) {
    if (computeMonitorPhase(now, new Date(row.expectedExitTime).getTime()) === 'overstay') {
      count += 1;
    }
  }
  return <RollingNumber value={count} />;
}

/** KPI 4: live overstay dues (in ₹) updated on the shared 1-second clock. */
function LiveOverstayDues({
  sessions,
  graceMinutes,
}: {
  sessions: ActiveSessionRow[];
  graceMinutes: number;
}) {
  const now = useLiveNow();
  let totalCents = 0;
  for (const row of sessions) {
    totalCents += calculateLiveOverstayChargeCents(
      now,
      new Date(row.expectedExitTime).getTime(),
      Number(row.hourlyRateCents ?? 0),
      graceMinutes
    );
  }
  return (
    <RollingNumber
      value={Math.round(totalCents / 100)}
      format={(rupees) => formatRupees(rupees * 100)}
    />
  );
}

/** Live ring around an active monitor card. Never attached to table nodes. */
function LiveMonitorRing({ expectedExitTime }: { expectedExitTime: string }) {
  const now = useLiveNow();
  const phase = computeMonitorPhase(now, new Date(expectedExitTime).getTime());
  if (phase === 'healthy') return null;
  return (
    <span
      aria-hidden="true"
      className={`slotix-monitor-ring pointer-events-none absolute inset-0 rounded-2xl ${
        phase === 'overstay' ? 'is-overstay' : 'is-expiring'
      }`}
    />
  );
}

/** Live status pill, elapsed stay, +overstay timer and live fee for one row. */
function LiveMonitorReadout({
  row,
  graceMinutes,
}: {
  row: ActiveSessionRow;
  graceMinutes: number;
}) {
  const now = useLiveNow();
  const entryMs = new Date(row.entryTime).getTime();
  const expectedMs = new Date(row.expectedExitTime).getTime();
  const hasExpected = Number.isFinite(expectedMs);
  const phase: MonitorPhase = hasExpected
    ? computeMonitorPhase(now, expectedMs)
    : 'healthy';
  const elapsedSeconds = Number.isFinite(entryMs)
    ? Math.max(0, Math.floor((now - entryMs) / 1000))
    : 0;
  const chargeCents =
    phase === 'overstay'
      ? calculateLiveOverstayChargeCents(
          now,
          expectedMs,
          Number(row.hourlyRateCents ?? 0),
          graceMinutes
        )
      : 0;

  let primary = formatClockDuration(elapsedSeconds);
  let label = hasExpected ? 'Within Time' : 'Walk-in';
  let pillClass = 'is-normal text-[#f28c6b]';
  let prefix = '';

  if (phase === 'overstay') {
    primary = formatClockDuration(Math.floor((now - expectedMs) / 1000));
    prefix = '+';
    label = 'Overstay';
    pillClass = 'is-overstay text-[#ef4444]';
  } else if (phase === 'expiring') {
    primary = formatClockDuration(Math.max(0, Math.ceil((expectedMs - now) / 1000)));
    label = 'Expiring Soon';
    pillClass = 'is-warning text-[#f59e0b]';
  } else if (hasExpected) {
    primary = formatClockDuration(Math.max(0, Math.ceil((expectedMs - now) / 1000)));
  }

  return (
    <div className="text-right">
      <div
        aria-label={
          phase === 'overstay'
            ? `Overstay +${primary}, ${formatRupees(chargeCents)} due`
            : `${label}, ${primary} ${hasExpected ? 'remaining' : 'elapsed'}`
        }
        className={`slotix-stay-pill ${pillClass} inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-sm font-bold tabular-nums`}
      >
        {phase === 'overstay' && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
        <span className="inline-flex items-center">
          {prefix}
          <PulsingColonTime value={primary} />
        </span>
        <span className="ml-1 text-[10px] font-semibold uppercase tracking-wide">{label}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-[10.5px] text-[#94a3b8] tabular-nums">
        <span>
          {hasExpected ? 'Elapsed ' : 'Stay '}
          <span className="font-mono text-[#cbd5e1]">
            <PulsingColonTime value={formatClockDuration(elapsedSeconds)} />
          </span>
        </span>
        {phase === 'overstay' && (
          <span>
            Due{' '}
            <span className="font-mono font-bold text-[#ef4444]">
              {formatRupees(chargeCents)}
            </span>
          </span>
        )}
      </div>
      {phase === 'overstay' && chargeCents === 0 && Number(row.hourlyRateCents ?? 0) > 0 && (
        <div className="mt-0.5 text-[10px] text-[#64748b]">
          {graceMinutes} min grace window
        </div>
      )}
    </div>
  );
}

function LiveCheckoutDue({
  row,
  graceMinutes,
}: {
  row: ActiveSessionRow;
  graceMinutes: number;
}) {
  const now = useLiveNow();
  const expectedMs = new Date(row.expectedExitTime).getTime();
  const chargeCents = calculateLiveOverstayChargeCents(
    now,
    expectedMs,
    Number(row.hourlyRateCents ?? 0),
    graceMinutes
  );
  return (
    <>
      <span className="font-mono text-lg font-bold text-[#ef4444] tabular-nums">
        {formatRupees(chargeCents)}
      </span>
      <p className="mt-1 text-[10.5px] leading-relaxed text-[#64748b]">
        {graceMinutes} min grace, then each started 30-minute block bills half the facility
        hourly rate (₹
        {(Number(row.hourlyRateCents ?? 0) / 100).toLocaleString('en-IN')}/hr).
      </p>
    </>
  );
}

function MonitorDialog({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={reduceMotion ? { duration: 0 } : { duration: 0.18 }}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.98 }}
        transition={
          reduceMotion ? { duration: 0 } : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
        }
        className="relative z-10 w-full max-w-md rounded-2xl border border-[#e07a5f]/25 bg-[#13151b]/95 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_28px_70px_-30px_rgba(0,0,0,0.95)]"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#f8fafc]">{title}</h3>
            {subtitle && <p className="mt-0.5 text-[11px] text-[#94a3b8]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-[#1a1e28] text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        {children}
      </motion.div>
    </div>
  );
}

function formatRateLabel(cents: number | undefined): string {
  const rupees = Number(cents ?? 0) / 100;
  return `₹${rupees.toLocaleString('en-IN', { maximumFractionDigits: 2 })}/hr`;
}

function announceTimeMonitorChange(): void {
  window.dispatchEvent(new CustomEvent('slotix:telemetry-sync'));
  window.dispatchEvent(
    new CustomEvent('slotix:cctv-events-changed', {
      detail: { source: 'time-monitoring' },
    })
  );
  window.dispatchEvent(new CustomEvent('slotix:payments-changed'));
}

export function ManagerTimePanel({
  locations,
  onMutated,
}: {
  locations: ManagerLocationOption[];
  onMutated?: () => void;
}) {
  const { notify } = useToast();
  const [arrivals, setArrivals] = useState<PayLaterArrival[]>([]);
  const [sessions, setSessions] = useState<ActiveSessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [locationFilter, setLocationFilter] = useState('');
  const [filter, setFilter] = useState<MonitorFilter>('all');
  const [snapshotNow, setSnapshotNow] = useState(() => Date.now());
  const [graceMinutes, setGraceMinutes] = useState(OVERSTAY_GRACE_MINUTES);
  const [busy, setBusy] = useState<string | null>(null);
  const [payLaterTarget, setPayLaterTarget] = useState<PayLaterArrival | null>(null);
  const [payLaterMethod, setPayLaterMethod] = useState<PayLaterMethod>('cash');
  const [payConfirmPhase, setPayConfirmPhase] = useState<PaymentMorphPhase>('idle');
  const [activatedBookingRefs, setActivatedBookingRefs] = useState<Set<string>>(() => new Set());
  const [checkoutTarget, setCheckoutTarget] = useState<ActiveSessionRow | null>(null);
  const reduceMotion = useReducedMotion();
  const refreshLane = useRefreshAnimation();

  const loadBusyRef = useRef(false);
  const loadTokenRef = useRef(0);
  const activationTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(
    () => () => {
      for (const timer of activationTimersRef.current.values()) window.clearTimeout(timer);
      activationTimersRef.current.clear();
    },
    []
  );

  const load = useCallback(
    async (silent = false) => {
      if (silent && loadBusyRef.current) return;
      const token = ++loadTokenRef.current;
      loadBusyRef.current = true;
      if (!silent) setLoading(true);
      try {
        const res = await apiRequest<TimeMonitoringResponse>('/api/manager/ops/time-monitoring');
        if (token !== loadTokenRef.current) return;
        syncLiveClockFromServer(res.serverTime);
        const apply = () => {
          setArrivals(res.arrivals ?? []);
          setSessions(res.sessions ?? []);
          setGraceMinutes(res.graceMinutes ?? OVERSTAY_GRACE_MINUTES);
          setSnapshotNow(getLiveNowMs());
        };
        if (silent) startTransition(apply);
        else apply();
      } catch (error) {
        if (!silent) {
          notify(
            error instanceof Error ? error.message : 'Unable to load time monitoring data.',
            'error'
          );
        }
      } finally {
        if (token === loadTokenRef.current) {
          loadBusyRef.current = false;
          if (!silent) setLoading(false);
        }
      }
    },
    [notify]
  );

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 5_000);
    const onTelemetrySync = () => {
      if (document.visibilityState === 'visible') void load(true);
    };
    window.addEventListener('slotix:telemetry-sync', onTelemetrySync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('slotix:telemetry-sync', onTelemetrySync);
    };
  }, [load]);

  const facilityOptions = useMemo(() => {
    const map = new Map<number, ManagerLocationOption>();
    for (const loc of locations) map.set(loc.id, loc);
    for (const row of sessions) {
      if (!map.has(row.locationId)) {
        map.set(row.locationId, { id: row.locationId, code: '', name: row.locationName });
      }
    }
    for (const row of arrivals) {
      if (!map.has(row.locationId)) {
        map.set(row.locationId, { id: row.locationId, code: '', name: row.locationName });
      }
    }
    return Array.from(map.values());
  }, [locations, sessions, arrivals]);

  const liveCounts = useMemo(() => {
    let overstay = 0;
    let expiring = 0;
    let healthy = 0;
    for (const row of sessions) {
      const phase = computeMonitorPhase(snapshotNow, new Date(row.expectedExitTime).getTime());
      if (phase === 'overstay') overstay += 1;
      else if (phase === 'expiring') expiring += 1;
      else healthy += 1;
    }
    return { overstay, expiring, healthy };
  }, [sessions, snapshotNow]);

  const sortedSessions = useMemo(() => {
    const rank: Record<MonitorPhase, number> = { overstay: 0, expiring: 1, healthy: 2 };
    return sessions
      .filter((row) => !locationFilter || String(row.locationId) === locationFilter)
      .map((row) => {
        const expectedMs = new Date(row.expectedExitTime).getTime();
        const sortKey = Number.isFinite(expectedMs) ? expectedMs : Number.MAX_SAFE_INTEGER;
        return {
          row,
          sortKey,
          phase: computeMonitorPhase(snapshotNow, expectedMs),
        };
      })
      .sort((a, b) => {
        const rankDiff = rank[a.phase] - rank[b.phase];
        if (rankDiff !== 0) return rankDiff;
        return a.sortKey - b.sortKey;
      });
  }, [sessions, locationFilter, snapshotNow]);

  const visibleSessions = useMemo(() => {
    if (filter === 'overstay') return sortedSessions.filter((item) => item.phase === 'overstay');
    if (filter === 'expiring') return sortedSessions.filter((item) => item.phase === 'expiring');
    if (filter === 'all') return sortedSessions;
    return [];
  }, [sortedSessions, filter]);

  const visibleArrivals = useMemo(
    () =>
      locationFilter
        ? arrivals.filter((row) => String(row.locationId) === locationFilter)
        : arrivals,
    [arrivals, locationFilter]
  );

  const activeTotal = sessions.length;
  const pendingTotal = arrivals.length;
  const facilityCount =
    new Set([
      ...sessions.map((row) => row.locationId),
      ...arrivals.map((row) => row.locationId),
    ]).size || locations.length;
  const healthyShare =
    activeTotal > 0 ? Math.round((liveCounts.healthy / activeTotal) * 100) : 0;
  const pendingShare =
    activeTotal + pendingTotal > 0
      ? Math.round((pendingTotal / (activeTotal + pendingTotal)) * 100)
      : 0;
  const overstayShare =
    activeTotal > 0 ? Math.round((liveCounts.overstay / activeTotal) * 100) : 0;

  const filterTabs: Array<{ id: MonitorFilter; label: string; count: number }> = [
    { id: 'all', label: 'All Active', count: activeTotal },
    { id: 'overstay', label: 'Overstaying', count: liveCounts.overstay },
    { id: 'expiring', label: 'Expiring Soon', count: liveCounts.expiring },
    { id: 'paylater', label: 'Pending Pay Later', count: pendingTotal },
  ];

  const openPayLater = (row: PayLaterArrival) => {
    if (busy) return;
    setPayLaterMethod('cash');
    setPayConfirmPhase('idle');
    setPayLaterTarget(row);
  };

  const confirmPayLater = async () => {
    if (!payLaterTarget || busy) return;
    const target = payLaterTarget;
    const method = payLaterMethod;
    setBusy(`paylater-${target.id}`);
    setPayConfirmPhase('confirming');
    try {
      await apiRequest(`/api/manager/ops/pay-later/${target.id}/confirm`, {
        method: 'POST',
        body: { method },
      });
      if (!reduceMotion) {
        setPayConfirmPhase('confirmed');
        await new Promise((resolve) => window.setTimeout(resolve, 450));
      }
      setPayConfirmPhase('idle');
      setPayLaterTarget(null);
      notify(
        `Payment confirmed in ${method.toUpperCase()}. Timer started for ${target.plateNumber}.`,
        'success'
      );
      announceTimeMonitorChange();
      await load();
      onMutated?.();
      if (!reduceMotion) {
        const bookingRef = target.bookingRef;
        setActivatedBookingRefs((prev) => {
          const next = new Set(prev);
          next.add(bookingRef);
          return next;
        });
        const existing = activationTimersRef.current.get(bookingRef);
        if (existing !== undefined) window.clearTimeout(existing);
        const timer = window.setTimeout(() => {
          activationTimersRef.current.delete(bookingRef);
          setActivatedBookingRefs((prev) => {
            if (!prev.has(bookingRef)) return prev;
            const next = new Set(prev);
            next.delete(bookingRef);
            return next;
          });
        }, 950);
        activationTimersRef.current.set(bookingRef, timer);
      }
    } catch (error) {
      setPayConfirmPhase('idle');
      notify(
        error instanceof Error ? error.message : 'Unable to confirm the payment.',
        'error'
      );
    } finally {
      setBusy(null);
    }
  };

  const confirmCheckout = async () => {
    if (!checkoutTarget || busy) return;
    const target = checkoutTarget;
    setBusy(`checkout-${target.id}`);
    try {
      const res = await apiRequest<{ overstayChargeCents?: number }>(
        `/api/manager/ops/time-monitoring/sessions/${target.id}/checkout`,
        { method: 'POST' }
      );
      const due = Number(res.overstayChargeCents ?? 0);
      notify(
        due > 0
          ? `${target.plateNumber} checked out. Overstay due ${formatRupees(due)} recorded.`
          : `${target.plateNumber} checked out cleanly.`,
        'success'
      );
      setCheckoutTarget(null);
      announceTimeMonitorChange();
      await load();
      onMutated?.();
    } catch (error) {
      notify(
        error instanceof Error ? error.message : 'Unable to complete the checkout.',
        'error'
      );
    } finally {
      setBusy(null);
    }
  };

  const showPending = filter === 'all' || filter === 'paylater';
  const showActive = filter !== 'paylater';

  return (
    <StaggerView className="space-y-4">
      <div>
        <SectionHeader
          subtitle="Confirm Pay Later payments, watch active vehicles tick live and collect overstay dues. Exited history stays in Vehicle Logbook."
          action={
            <MorphActionButton
              size="sm"
              variant="secondary"
              label="Refresh"
              actionIcon={Check}
              loading={refreshLane.isRefreshing}
              loadingIcon={<RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />}
              onClick={() => void refreshLane.run(() => load())}
            />
          }
        />
        <RefreshParkingLane isRefreshing={refreshLane.isRefreshing} />
      </div>

      {loading && sessions.length === 0 && arrivals.length === 0 && (
        <CopperSkeleton className="h-28 w-full rounded-xl" />
      )}

      <LiveClockHost
        sessions={sessions}
        facilityCount={facilityCount}
        graceMinutes={graceMinutes}
      />

      <div className="slotix-stagger grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="CURRENTLY INSIDE"
          icon={Activity}
          value={<RollingNumber value={activeTotal} />}
          accent="turquoise"
          sublabel={`${Math.max(0, activeTotal - liveCounts.overstay)} within time · ${liveCounts.expiring} expiring soon`}
          progress={healthyShare}
        />
        <MetricCard
          label="PENDING PAY LATER"
          icon={Banknote}
          value={<RollingNumber value={pendingTotal} />}
          accent="cyan"
          sublabel={
            pendingTotal > 0
              ? 'Awaiting payment confirmation'
              : 'No booking is waiting for payment'
          }
          progress={pendingShare}
        />
        <MetricCard
          label="OVERSTAYING NOW"
          icon={AlertTriangle}
          value={<LiveOverstayCount sessions={sessions} />}
          accent={liveCounts.overstay > 0 ? 'rose' : 'violet'}
          className={liveCounts.overstay > 0 ? 'ring-1 ring-[#ef4444]/25' : ''}
          sublabel={
            liveCounts.overstay > 0
              ? `${liveCounts.overstay} of ${activeTotal} active sessions past time`
              : 'Every active vehicle is within time'
          }
          progress={overstayShare}
        />
        <MetricCard
          label="LIVE OVERSTAY DUES (₹)"
          icon={IndianRupee}
          value={<LiveOverstayDues sessions={sessions} graceMinutes={graceMinutes} />}
          accent={liveCounts.overstay > 0 ? 'rose' : 'turquoise'}
          sublabel="Settled at each facility hourly rate"
          progress={overstayShare}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <div className="inline-flex flex-wrap rounded-xl border border-white/[0.07] bg-[#13151b] p-1">
          {filterTabs.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                aria-pressed={active}
                className={`relative h-8 rounded-lg px-2.5 text-[11px] font-medium slotix-transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e07a5f] ${
                  active ? 'text-[#140c09]' : 'text-[#94a3b8] hover:text-[#f8fafc]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="time-monitoring-filter-pill"
                    transition={
                      reduceMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 520, damping: 30, mass: 0.65 }
                    }
                    className="absolute inset-0 rounded-lg bg-[linear-gradient(180deg,#f28c6b,#e07a5f)] shadow-[inset_0_1px_0_rgba(255,240,232,0.45),0_8px_20px_-10px_rgba(224,122,95,0.7)]"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  {tab.label}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums ${
                      active
                        ? 'bg-[#140c09]/20 text-[#140c09]'
                        : 'bg-white/[0.06] text-[#cbd5e1]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <GlassSelect
          aria-label="Filter Time Monitoring by facility"
          className="w-full max-w-xs text-xs sm:ml-auto"
          value={locationFilter}
          onChange={(event) => setLocationFilter(event.target.value)}
        >
          <option value="">All assigned facilities</option>
          {facilityOptions.map((loc) => (
            <option key={loc.id} value={loc.id}>
              {loc.code ? `${loc.code} · ${loc.name}` : loc.name}
            </option>
          ))}
        </GlassSelect>
      </div>

      {showPending && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-amber-500/25 bg-amber-500/10 text-amber-300">
                <Banknote className="h-3.5 w-3.5" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-[#f8fafc]">Pending Pay Later</h3>
                <p className="text-[11px] text-[#94a3b8]">
                  Collect the payment at the desk, then the live timer starts.
                </p>
              </div>
            </div>
            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 tabular-nums">
              {visibleArrivals.length} awaiting payment
            </span>
          </div>

          {visibleArrivals.length === 0 ? (
            loading ? (
              <div className="space-y-2.5">
                {[0, 1].map((key) => (
                  <CopperSkeleton key={key} className="h-[96px] w-full rounded-2xl" />
                ))}
              </div>
            ) : (
              <RadarEmptyState
                icon={Banknote}
                tone="copper"
                title="All clear — zero Pending Pay Later items"
                subtitle="Pay Later reservations appear here as soon as a customer chooses to pay at the facility."
              />
            )
          ) : (
            <motion.div layout className="space-y-2.5">
              <AnimatePresence initial={false}>
              {visibleArrivals.map((row) => (
                <motion.div
                  key={row.id}
                  layout={!reduceMotion}
                  initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    reduceMotion
                      ? { opacity: 0, transition: { duration: 0 } }
                      : { opacity: 0, y: -10, transition: { duration: 0.18 } }
                  }
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 420, damping: 34, mass: 0.7 }
                  }
                  className="relative overflow-hidden rounded-2xl border border-amber-500/20 bg-[linear-gradient(160deg,rgba(26,30,40,0.92),rgba(19,21,27,0.96))] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] sm:p-4"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#f8fafc]">
                          {row.plateNumber}
                        </span>
                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-amber-300">
                          Pay Later · Unpaid
                        </span>
                        <span className="text-[11px] text-[#94a3b8]">{row.vehicleLabel}</span>
                      </div>
                      <div className="text-[11px] text-[#94a3b8]">
                        <span className="font-mono text-[#e07a5f]">{row.bookingRef}</span> ·{' '}
                        {row.customerName}
                        {row.customerEmail ? ` (${row.customerEmail})` : ''}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[#64748b] tabular-nums">
                        <span>
                          {row.locationName} · {row.zoneName} · {row.floor} · Slot {row.slotCode}
                        </span>
                        <span>Booked {formatBookedDuration(row.startTime, row.endTime)}</span>
                        <span>
                          Arrival / booking {formatDateTime(row.createdAt || row.startTime)}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 lg:justify-end">
                      <div className="text-right">
                        <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#64748b]">
                          Payable
                        </div>
                        <div className="font-mono text-lg font-bold text-[#f8fafc] tabular-nums">
                          {formatRupees(Number(row.amountCents || 0))}
                        </div>
                      </div>
                      <ActionButton
                        size="sm"
                        disabled={busy === `paylater-${row.id}`}
                        onClick={() => openPayLater(row)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        Confirm Payment &amp; Start Timer
                      </ActionButton>
                    </div>
                  </div>
                </motion.div>
              ))}
              </AnimatePresence>
            </motion.div>
          )}
        </section>
      )}

      {showActive && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#e07a5f]/25 bg-[#e07a5f]/10 text-[#f28c6b]">
                <Timer className="h-3.5 w-3.5" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-[#f8fafc]">Active Time Monitoring</h3>
                <p className="text-[11px] text-[#94a3b8]">
                  Only vehicles currently inside. Overstaying vehicles stay pinned at the top.
                </p>
              </div>
            </div>
            <span className="rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-2 py-0.5 text-[10px] font-semibold text-[#f28c6b] tabular-nums">
              {visibleSessions.length} active
            </span>
          </div>

          {visibleSessions.length === 0 ? (
            loading ? (
              <div className="space-y-2.5">
                {[0, 1].map((key) => (
                  <CopperSkeleton key={key} className="h-[108px] w-full rounded-2xl" />
                ))}
              </div>
            ) : (
              <RadarEmptyState
                icon={Timer}
                tone={filter === 'overstay' ? 'emerald' : 'copper'}
                title={
                  filter === 'overstay'
                    ? 'All clear — no overstaying vehicles'
                    : filter === 'expiring'
                      ? 'All clear — no vehicles are expiring soon'
                      : 'All clear — zero active vehicles'
                }
                subtitle="Active sessions from confirmed entries and Pay Later confirmations appear here with a live timer."
              />
            )
          ) : (
            <motion.div layout className="space-y-2.5">
              <AnimatePresence initial={false}>
              {visibleSessions.map(({ row }) => {
                const isActivated =
                  !reduceMotion && activatedBookingRefs.has(row.bookingRef);
                return (
                <motion.article
                  key={row.id}
                  layout={!reduceMotion}
                  initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    reduceMotion
                      ? { opacity: 0, transition: { duration: 0 } }
                      : { opacity: 0, y: -8, transition: { duration: 0.18 } }
                  }
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 420, damping: 34, mass: 0.7 }
                  }
                  className="slotix-monitor-card relative rounded-2xl border border-white/[0.08] bg-[linear-gradient(160deg,rgba(26,30,40,0.92),rgba(19,21,27,0.96))] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_16px_38px_-28px_rgba(0,0,0,0.95)] sm:p-4"
                >
                  {isActivated && (
                    <span aria-hidden="true" className="slotix-arrival-ring" />
                  )}
                  <LiveMonitorRing expectedExitTime={row.expectedExitTime} />
                  <div className="relative z-10 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#f8fafc]">
                          {row.plateNumber}
                        </span>
                        <span className="inline-flex items-center rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-[#f28c6b]">
                          Slot {row.slotCode}
                        </span>
                        {row.entryMethod === 'anpr' && (
                          <span className="inline-flex items-center rounded-full border border-[#f28c6b]/30 bg-[#f28c6b]/10 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-[#f28c6b]">
                            Walk-in / ANPR
                          </span>
                        )}
                        <span className="text-[11px] text-[#94a3b8]">{row.vehicleLabel}</span>
                      </div>
                      <div className="truncate text-[11px] text-[#94a3b8]">
                        <span className="font-mono text-[#e07a5f]">{row.bookingRef}</span> ·{' '}
                        {row.locationName} · {row.zoneName} · {row.floor} · {row.customerName}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[#64748b] tabular-nums">
                        <span>In {formatDateTime(row.entryTime)}</span>
                        <span>Expected out {formatDateTime(row.expectedExitTime)}</span>
                        <span>Rate {formatRateLabel(row.hourlyRateCents)}</span>
                        <span>
                          Booked{' '}
                          {formatBookedDuration(
                            row.bookingStartTime ?? row.entryTime,
                            row.bookingEndTime ?? row.expectedExitTime
                          )}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 lg:justify-end">
                      <LiveMonitorReadout row={row} graceMinutes={graceMinutes} />
                      <ActionButton
                        size="sm"
                        variant="secondary"
                        disabled={busy === `checkout-${row.id}`}
                        onClick={() => setCheckoutTarget(row)}
                      >
                        <LogOut className="h-3.5 w-3.5 shrink-0" />
                        Mark Exited / Checkout
                      </ActionButton>
                    </div>
                  </div>
                </motion.article>
                );
              })}
              </AnimatePresence>
            </motion.div>
          )}
        </section>
      )}

      <AnimatePresence>
        {payLaterTarget && (
          <MonitorDialog
            key="paylater-dialog"
            title="Confirm Pay Later payment"
            subtitle={`${payLaterTarget.plateNumber} · ${payLaterTarget.bookingRef}`}
            onClose={() => {
              if (!busy) setPayLaterTarget(null);
            }}
          >
            <div className="space-y-2.5 rounded-xl border border-white/[0.07] bg-[#0f1117] p-3 text-[11px]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#94a3b8]">Facility / zone</span>
                <span className="text-right text-[#cbd5e1]">
                  {payLaterTarget.locationName} · {payLaterTarget.zoneName} · Slot{' '}
                  {payLaterTarget.slotCode}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#94a3b8]">Booked duration</span>
                <span className="text-[#cbd5e1] tabular-nums">
                  {formatBookedDuration(payLaterTarget.startTime, payLaterTarget.endTime)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#94a3b8]">Arrival / booking time</span>
                <span className="text-right text-[#cbd5e1] tabular-nums">
                  {formatDateTime(payLaterTarget.createdAt || payLaterTarget.startTime)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] pt-2">
                <span className="text-[#94a3b8]">Payable amount</span>
                <span className="font-mono text-base font-bold text-[#f8fafc] tabular-nums">
                  {formatRupees(Number(payLaterTarget.amountCents || 0))}
                </span>
              </div>
            </div>

            <div className="mt-3 rounded-xl border border-white/[0.07] bg-[#0f1117] p-2.5">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#64748b]">
                Payment mode
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'cash' as const, label: 'Cash', icon: Banknote },
                    { id: 'upi' as const, label: 'UPI', icon: Smartphone },
                    { id: 'card' as const, label: 'Card', icon: CreditCard },
                  ]
                ).map((option) => {
                  const active = payLaterMethod === option.id;
                  const Icon = option.icon;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setPayLaterMethod(option.id)}
                      aria-pressed={active}
                      disabled={Boolean(busy)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-60 ${
                        active
                          ? 'border-[#e07a5f]/55 bg-[#e07a5f]/15 text-[#f8fafc]'
                          : 'border-white/[0.07] bg-[#13151b] text-[#94a3b8] hover:text-[#f8fafc]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <ActionButton
                size="sm"
                variant="secondary"
                disabled={Boolean(busy)}
                onClick={() => setPayLaterTarget(null)}
              >
                Cancel
              </ActionButton>
              <PaymentMorphButton
                phase={payConfirmPhase}
                idleLabel="Confirm Payment & Start Timer"
                confirmingLabel="Confirming payment…"
                confirmedLabel="Payment Confirmed"
                disabled={Boolean(busy) && payConfirmPhase === 'idle'}
                onClick={() => void confirmPayLater()}
              />
            </div>
          </MonitorDialog>
        )}

        {checkoutTarget && (
          <MonitorDialog
            key="checkout-dialog"
            title="Mark exited / checkout"
            subtitle={`${checkoutTarget.plateNumber} · ${checkoutTarget.bookingRef}`}
            onClose={() => {
              if (!busy) setCheckoutTarget(null);
            }}
          >
            <div className="space-y-2.5 rounded-xl border border-white/[0.07] bg-[#0f1117] p-3 text-[11px]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#94a3b8]">Facility / slot</span>
                <span className="text-right text-[#cbd5e1]">
                  {checkoutTarget.locationName} · Slot {checkoutTarget.slotCode}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#94a3b8]">Entry</span>
                <span className="text-[#cbd5e1] tabular-nums">
                  {formatDateTime(checkoutTarget.entryTime)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#94a3b8]">Expected exit</span>
                <span className="text-[#cbd5e1] tabular-nums">
                  {formatDateTime(checkoutTarget.expectedExitTime)}
                </span>
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-[#ef4444]/20 bg-[#ef4444]/[0.06] p-3">
              <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#94a3b8]">
                Overstay due now
              </div>
              <LiveCheckoutDue row={checkoutTarget} graceMinutes={graceMinutes} />
            </div>
            <p className="mt-3 text-[10.5px] leading-relaxed text-[#64748b]">
              This closes the session, frees the slot and records a clean manual exit event. It
              does not delete any CCTV log rows.
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <ActionButton
                size="sm"
                variant="secondary"
                disabled={Boolean(busy)}
                onClick={() => setCheckoutTarget(null)}
              >
                Cancel
              </ActionButton>
              <ActionButton
                size="sm"
                disabled={Boolean(busy)}
                onClick={() => void confirmCheckout()}
              >
                <LogOut className="h-3.5 w-3.5" />
                {busy === `checkout-${checkoutTarget.id}`
                  ? 'Checking out…'
                  : 'Mark Exited / Checkout'}
              </ActionButton>
            </div>
          </MonitorDialog>
        )}
      </AnimatePresence>
    </StaggerView>
  );
}
