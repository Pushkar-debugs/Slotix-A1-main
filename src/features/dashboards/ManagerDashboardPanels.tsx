import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RollingNumber } from '../../components/RollingNumber';
import {
  Activity,
  AlertTriangle,
  Building2,
  Camera,
  Car,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  GitMerge,
  LifeBuoy,
  MapPin,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ActionButton,
  ChartTooltip,
  EmptyState,
  EqualizerBars,
  MetricCard,
  MiniStat,
  PanelCard,
  PulseWave,
  RadialGauge,
  StatusPill,
  UsageMeter,
  chartAxisProps,
} from '../../components/ui/SlotixUI';
import { DashboardHeroArt } from './DashboardHeroArt';
import { BookingRecord, CctvEventRecord, LocationSummary } from '../../types/slotix';
import { PlateBadge } from '../../components/PlateBadge';
import { AnprActivityPanel } from '../manager/AnprActivityPanel';
import { RoiPlateStrip } from '../manager/RoiPlateStrip';
import { useDemoSimulation } from '../../context/DemoSimulationContext';
import type { LiveLocationMetrics } from '../../hooks/useLiveLocationMetrics';
import { StaggerView } from '../../components/StaggerView';
import { OccupancyArcGauge } from '../../components/OccupancyArcGauge';
import {
  formatCurrency,
  formatCurrencyCompact,
  formatDateTime,
  formatRelativeTime,
} from '../../utils/format';

export interface ManagerOverstayRow {
  id: number;
  expectedExitTime: string;
  plateNumber: string;
  slotCode: string;
  locationName: string;
  customerName?: string;
  overstayMinutes: number;
}

export interface ManagerOpsSnapshot {
  overstays: ManagerOverstayRow[];
}

export interface ManagerAnalyticsSnapshot {
  daily: Array<{
    key: string;
    label: string;
    bookings: number;
    entries: number;
    exits: number;
    revenueCents: number;
    overstays: number;
  }>;
  totals: {
    bookings: number;
    entries: number;
    exits: number;
    revenueCents: number;
    activeSessions: number;
    averageDurationMinutes: number;
    overstaySessions: number;
    peakHour: string | null;
    averageRating: number | null;
  };
  comparison: {
    bookingsPercent: number | null;
    entriesPercent: number | null;
    revenuePercent: number | null;
  } | null;
  utilization: Array<{
    locationId: number;
    totalSlots: number;
    occupiedNow: number;
    sessions: number;
    utilizationPercent: number;
  }>;
}

interface ManagerDashboardPanelsProps {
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
  locations: LocationSummary[];
  ops: ManagerOpsSnapshot | null;
  analytics: ManagerAnalyticsSnapshot | null;
  camerasCount: number;
  /** Live plate reads from the 2-second poll, so counters move without a reload. */
  liveEvents?: CctvEventRecord[];
  /** Active facility + its shared live metrics, so all four KPI cards stay scoped. */
  selectedLocationId?: number | null;
  liveMetrics?: LiveLocationMetrics | null;
  onSelectSection: (section: 'time' | 'cctv') => void;
}

const SLOT_COLORS = ['#e07a5f', '#f28c6b', '#fbbf24', '#475569'];

function trendLabel(percent: number | null, suffix = 'vs prev. 30d'): string | undefined {
  if (percent === null || !Number.isFinite(percent)) return undefined;
  const sign = percent > 0 ? '+' : '';
  return `${sign}${percent.toFixed(1)}% ${suffix}`;
}

export function ManagerDashboardPanels({
  summary,
  locations,
  ops,
  analytics,
  camerasCount,
  liveEvents,
  selectedLocationId,
  liveMetrics,
  onSelectSection,
}: ManagerDashboardPanelsProps) {
  const livePlateReads = React.useMemo(
    () => (liveEvents ?? []).filter((event) => Boolean(event.plateText)),
    [liveEvents]
  );
  const livePendingReviews = livePlateReads.filter(
    (event) => event.reviewStatus === 'pending'
  ).length;
  // Live metrics for the active facility only. Fall back to the page-load
  // summary until the first live response arrives.
  const live =
    liveMetrics && (selectedLocationId == null || liveMetrics.locationId === selectedLocationId)
      ? liveMetrics
      : null;
  // Until live metrics arrive, only fall back to the page-load summary when it
  // describes one facility. With several facilities, show zeros instead of
  // mixed counts from other locations.
  const fallbackToSummary = selectedLocationId == null || locations.length <= 1;
  const totalSlots = live ? live.totalCapacity : fallbackToSummary ? summary.totalSlots : 0;
  const occupiedSlots = live ? live.occupied : fallbackToSummary ? summary.occupiedSlots : 0;
  const availableSlots = live ? live.available : fallbackToSummary ? summary.availableSlots : 0;
  const reservedSlots = live ? live.reserved : fallbackToSummary ? summary.reservedSlots : 0;
  const maintenanceSlots = live
    ? Math.max(0, totalSlots - occupiedSlots - availableSlots - reservedSlots)
    : fallbackToSummary
      ? summary.maintenanceSlots
      : 0;
  const anprReads = live
    ? live.anprReads
    : fallbackToSummary
      ? livePlateReads.length || camerasCount
      : 0;
  const anprHint = live
    ? `${live.activeSessions} active session${live.activeSessions === 1 ? '' : 's'}`
    : livePlateReads.length > 0
      ? 'plate reads loaded'
      : 'cameras registered';
  const demo = useDemoSimulation();
  const roiDetections = React.useMemo(
    () => [
      ...demo.detections.map((row) => ({
        id: row.id,
        plateText: row.plateText,
        confidence: row.confidence,
        timestamp: row.timestamp,
        cameraName: row.cameraName,
        cropEventId: null,
      })),
      ...livePlateReads.slice(0, 12).map((event) => ({
        id: `event-${event.id}`,
        plateText: event.plateText ?? '',
        confidence: event.confidence ?? 0,
        timestamp: event.eventTimestamp,
        cameraName: event.cameraName ?? null,
        cropEventId: event.id,
      })),
    ],
    [demo.detections, livePlateReads]
  );
  // The server snapshot is a page-load figure; the polled events are newer.
  const pendingReviews = Math.max(summary.pendingCctvReviews, livePendingReviews);
  const occupancyPercent =
    totalSlots > 0
      ? Math.round(((occupiedSlots + reservedSlots) / totalSlots) * 100)
      : 0;

  const slotComposition = [
    { name: 'Available', value: availableSlots },
    { name: 'Occupied', value: occupiedSlots },
    { name: 'Reserved', value: reservedSlots },
    { name: 'Maintenance', value: maintenanceSlots },
  ].filter((row) => row.value > 0);

  const dailySeries = React.useMemo(() => {
    const rows = analytics?.daily ?? [];
    return rows.slice(-14).map((row) => ({
      label: new Date(`${row.key}T00:00:00Z`).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      }),
      Revenue: Math.round(row.revenueCents / 100),
      Bookings: row.bookings,
      Entries: row.entries,
    }));
  }, [analytics]);

  const overstayRows = ops?.overstays.slice(0, 4) ?? [];

  const utilization = (analytics?.utilization ?? [])
    .map((row) => ({
      ...row,
      name: locations.find((l) => l.id === row.locationId)?.name || `Facility #${row.locationId}`,
      code: locations.find((l) => l.id === row.locationId)?.code || '',
    }))
    .sort((a, b) => b.utilizationPercent - a.utilizationPercent);

  return (
    <StaggerView className="space-y-5 sm:space-y-6">
      {/* Hero command card + 2x2 KPI grid */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)] lg:items-stretch">
        <section className="slotix-hero slotix-hero-luminous relative flex flex-col justify-center overflow-hidden p-5 sm:p-6 lg:p-7">
          <DashboardHeroArt />
          <div className="relative z-10 min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="slotix-live-pill">Live facility feed</span>
              <StatusPill>
                {summary.totalLocations} assigned facilit{summary.totalLocations === 1 ? 'y' : 'ies'}
              </StatusPill>
              {ops && ops.overstays.length > 0 && (
                <StatusPill tone="rose">{ops.overstays.length} time alert{ops.overstays.length === 1 ? '' : 's'}</StatusPill>
              )}
            </div>
            <h2 className="text-2xl sm:text-[28px] font-extrabold leading-tight">
              Facility operations <span className="slotix-text-gradient">at a glance</span>
            </h2>
            <p className="max-w-2xl text-xs sm:text-[13px] leading-relaxed text-[#cbd5e1]">
              {totalSlots > 0
                ? `${availableSlots} of ${totalSlots} slots are free right now, ${live ? live.activeSessions : summary.activeSessions} vehicles are parked and ${pendingReviews} ANPR event${pendingReviews === 1 ? '' : 's'} await review. All figures are scoped to your assigned facilities.`
                : 'No parking slots are registered for your assigned facilities yet. Ask a platform administrator to add slots to start tracking occupancy.'}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <ActionButton onClick={() => onSelectSection('time')}>
                <AlertTriangle className="w-3.5 h-3.5" /> Time monitoring
              </ActionButton>
              <ActionButton variant="secondary" onClick={() => onSelectSection('cctv')}>
                <Camera className="w-3.5 h-3.5" /> AI &amp; CCTV monitoring
              </ActionButton>
            </div>
            {locations.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {locations.map((loc) => (
                  <span key={loc.id} className="slotix-chip">
                    <MapPin className="w-2.5 h-2.5" /> {loc.code}
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>

        <div className="grid grid-cols-2 gap-2.5 auto-rows-fr">
          <MiniStat
            label="Occupied"
            value={<RollingNumber value={occupiedSlots} />}
            tone="rose"
            hint={`of ${totalSlots} slots`}
            icon={Car}
            progress={totalSlots > 0 ? (occupiedSlots / totalSlots) * 100 : 0}
          />
          <MiniStat
            label="Available"
            value={<RollingNumber value={availableSlots} />}
            tone="accent"
            hint={live && live.full ? 'FULL' : 'ready to book'}
            icon={CheckCircle2}
            progress={totalSlots > 0 ? (availableSlots / totalSlots) * 100 : 0}
          />
          <MiniStat
            label="Reserved"
            value={<RollingNumber value={reservedSlots} />}
            tone="accent"
            hint="active bookings"
            icon={Building2}
            progress={totalSlots > 0 ? (reservedSlots / totalSlots) * 100 : 0}
          />
          <MiniStat
            label="ANPR reads"
            value={<RollingNumber value={anprReads} />}
            tone={anprReads > 0 ? 'accent' : 'default'}
            hint={anprHint}
            icon={Camera}
            visual={
              <EqualizerBars
                values={[occupiedSlots, availableSlots, reservedSlots, anprReads]}
                className="h-5"
              />
            }
          />
        </div>
      </div>

      {/* KPIs */}
      <div className="slotix-stagger grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <MetricCard
          label="Live occupancy"
          icon={Activity}
          numericValue={occupancyPercent / 100}
          numberFormat={{ style: 'percent', maximumFractionDigits: 0 }}
          accent="turquoise"
          sublabel={`${occupiedSlots + reservedSlots} of ${totalSlots} slots engaged`}
          aside={<RadialGauge value={occupancyPercent} size={58} />}
          progress={occupancyPercent}
        />
        <MetricCard
          label="Active sessions"
          icon={Car}
          numericValue={summary.activeSessions}
          numberFormat={{ maximumFractionDigits: 0 }}
          accent="turquoise"
          sublabel={`${summary.totalLocations} facilit${summary.totalLocations === 1 ? 'y' : 'ies'} under management`}
          trend={dailySeries.map((day) => day.Bookings)}
        />
        <MetricCard
          label="Revenue today"
          icon={CircleDollarSign}
          numericValue={summary.todayRevenueCents / 100}
          numberFormat={{ style: 'currency', currency: 'INR', maximumFractionDigits: 0 }}
          accent="cyan"
          sublabel={`Verified lifetime ${formatCurrency(summary.totalVerifiedRevenueCents)}`}
          trend={dailySeries.map((day) => day.Revenue)}
        />
        <MetricCard
          label="Time alerts"
          icon={AlertTriangle}
          numericValue={ops?.overstays.length ?? 0}
          numberFormat={{ maximumFractionDigits: 0 }}
          accent={ops && ops.overstays.length > 0 ? 'rose' : 'violet'}
          sublabel={
            ops && ops.overstays.length > 0
              ? `Longest: ${Math.max(...ops.overstays.map((row) => row.overstayMinutes))} min past expected exit`
              : 'Every active session is within its window'
          }
          visual={
            <PulseWave
              active={Boolean(ops && ops.overstays.length > 0)}
              tone={ops && ops.overstays.length > 0 ? '#fb7185' : '#e07a5f'}
              className="h-6 w-full"
            />
          }
        />
      </div>

      {/* Live occupancy arc gauge — updates with realtime/polled metrics */}
      <PanelCard
        title="Live occupancy"
        subtitle="Current slot occupancy across your assigned facilities · updates live"
        icon={Activity}
        action={
          <StatusPill tone={occupancyPercent > 85 ? 'rose' : occupancyPercent >= 71 ? 'amber' : 'accent'}>
            {occupancyPercent}% occupied
          </StatusPill>
        }
      >
        <OccupancyArcGauge
          occupied={occupiedSlots}
          total={totalSlots}
          available={availableSlots}
        />
      </PanelCard>

      {/* Live ANPR plate reads — refreshed by the 2 s poll */}
      <PanelCard
        title="Live ANPR plate reads"
        subtitle="Newest reads from your cameras · refreshes every 2 seconds"
        icon={Camera}
        action={
          <div className="flex items-center gap-2">
            <span className="slotix-live-pill">Live</span>
            <StatusPill tone={pendingReviews > 0 ? 'amber' : 'accent'}>
              {pendingReviews} pending
            </StatusPill>
          </div>
        }
      >
        {livePlateReads.length === 0 ? (
          <EmptyState
            icon={Camera}
            title="No plate reads yet"
            message="Start a camera from RTSP Cameras & ANPR. New reads appear here without a page reload."
          />
        ) : (
          <ul className="obs-scroll flex max-h-[188px] flex-wrap gap-2 overflow-y-auto pr-1">
            <AnimatePresence initial={false}>
              {livePlateReads.slice(0, 8).map((event) => {
                const isFresh =
                  Date.now() - new Date(event.eventTimestamp).getTime() < 30_000;
                return (
                  <motion.li
                    key={`${event.id}-${event.plateText}`}
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="flex items-center gap-2"
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        isFresh ? 'animate-pulse bg-[#e07a5f]' : 'bg-[#64748b]'
                      }`}
                    />
                    <PlateBadge
                      plate={event.plateText ?? ''}
                      confidence={event.confidence}
                      fresh={isFresh}
                      size="sm"
                      meta={
                        <>
                          <span className="max-w-[104px] truncate">
                            {event.cameraName || `CAM ${event.sourceCameraId}`}
                          </span>
                          <span className="mx-1 text-[#3a3f4b]">·</span>
                          {formatRelativeTime(event.eventTimestamp)}
                        </>
                      }
                    />
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </PanelCard>

      {/* Composition + trend */}
      <div className="grid gap-4 lg:grid-cols-3">
        <PanelCard
          title="Slot composition"
          subtitle="Live operational status"
          icon={Building2}
          action={
            <StatusPill tone={occupancyPercent >= 90 ? 'rose' : occupancyPercent >= 70 ? 'amber' : 'accent'}>
              {occupancyPercent}% engaged
            </StatusPill>
          }
        >
          {summary.totalSlots === 0 ? (
            <EmptyState
              icon={Building2}
              title="No slots registered"
              message="Ask a platform administrator to add zones and slots to populate this breakdown."
            />
          ) : (
            <div className="space-y-4">
              <div className="relative mx-auto h-[168px] w-full max-w-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={[{ value: 1 }]}
                      dataKey="value"
                      innerRadius={54}
                      outerRadius={76}
                      fill="#1a1e28"
                      stroke="#262932"
                      strokeWidth={1}
                      isAnimationActive={false}
                    />
                    <Pie
                      data={slotComposition}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={54}
                      outerRadius={76}
                      paddingAngle={2}
                      stroke="none"
                      isAnimationActive
                    >
                      {slotComposition.map((entry, index) => (
                        <Cell key={entry.name} fill={SLOT_COLORS[index % SLOT_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={
                        <ChartTooltip
                          valueFormatter={(value) => `${value} slots`}
                        />
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-mono text-2xl font-bold text-[#f8fafc] tabular-nums">
                    {summary.totalSlots}
                  </span>
                  <span className="text-[10px] uppercase tracking-[0.12em] text-[#64748b]">slots</span>
                </div>
              </div>
              <ul className="grid grid-cols-2 gap-2">
                {slotComposition.map((row, index) => (
                  <li key={row.name} className="flex items-center gap-2 text-[11px]">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: SLOT_COLORS[index % SLOT_COLORS.length] }}
                    />
                    <span className="text-[#94a3b8] truncate">{row.name}</span>
                    <span className="ml-auto font-mono text-[#f8fafc] tabular-nums">{row.value}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </PanelCard>

        <PanelCard
          className="lg:col-span-2"
          title="Revenue & demand trend"
          subtitle="Verified revenue and bookings created · last 14 days"
          icon={TrendingUp}
          action={
            analytics?.comparison?.revenuePercent !== undefined &&
            analytics?.comparison?.revenuePercent !== null ? (
              <StatusPill tone={(analytics.comparison.revenuePercent ?? 0) >= 0 ? 'accent' : 'rose'}>
                {trendLabel(analytics.comparison.revenuePercent) ?? 'No prior data'}
              </StatusPill>
            ) : null
          }
        >
          {dailySeries.length === 0 ? (
            <EmptyState
              icon={TrendingUp}
              title="No activity in this window"
              message="Revenue and booking trends appear once bookings are created for your facilities."
            />
          ) : (
            <>
              <div className="mb-3 grid grid-cols-3 gap-2">
                <MiniStat
                  label="30-day revenue"
                  value={analytics?.totals.revenueCents ?? 0}
                  formatValue={(n) => formatCurrency(Math.round(n))}
                  tone="accent"
                />
                <MiniStat label="Bookings" value={analytics?.totals.bookings ?? 0} />
                <MiniStat
                  label="Avg. rating"
                  value={
                    analytics?.totals.averageRating !== null &&
                    analytics?.totals.averageRating !== undefined
                      ? analytics.totals.averageRating
                      : '—'
                  }
                  formatValue={(n) => n.toFixed(1)}
                  tone="amber"
                  hint={`${analytics?.totals.peakHour ? `Peak ${analytics.totals.peakHour}` : 'No peak yet'}`}
                />
              </div>
              <div className="slotix-chart-frame h-[230px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={dailySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="managerRevenue" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#e07a5f" stopOpacity={0.42} />
                        <stop offset="100%" stopColor="#e07a5f" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1a1e28" vertical={false} />
                    <XAxis dataKey="label" {...chartAxisProps} interval="preserveStartEnd" />
                    <YAxis
                      yAxisId="revenue"
                      {...chartAxisProps}
                      width={56}
                      tickFormatter={(value: number) => formatCurrencyCompact(value * 100)}
                    />
                    <YAxis yAxisId="count" orientation="right" {...chartAxisProps} width={28} allowDecimals={false} />
                    <Tooltip
                      content={
                        <ChartTooltip
                          valueFormatter={(value, name) =>
                            name === 'Revenue' ? formatCurrency(Math.round(value * 100)) : String(value)
                          }
                        />
                      }
                    />
                    <Area
                      yAxisId="revenue"
                      type="monotone"
                      dataKey="Revenue"
                      stroke="#e07a5f"
                      strokeWidth={2}
                      fill="url(#managerRevenue)"
                      animationDuration={700}
                    />
                    <Line
                      yAxisId="count"
                      type="monotone"
                      dataKey="Bookings"
                      stroke="#f28c6b"
                      strokeWidth={1.6}
                      dot={false}
                      strokeDasharray="4 3"
                      animationDuration={700}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </PanelCard>
      </div>

      {/* Time alerts */}
      <PanelCard
        title="Time alerts"
        subtitle="Active sessions past their expected exit (15 min grace)"
        icon={AlertTriangle}
        action={
          <button
            type="button"
            onClick={() => onSelectSection('time')}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#e07a5f] hover:text-[#f28c6b] cursor-pointer"
          >
            Monitor <ChevronRight className="w-3 h-3" />
          </button>
        }
      >
        {overstayRows.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="No time alerts right now"
            message="Every active session is within its permitted parking window."
          />
        ) : (
          <ul className="divide-y divide-[#262932]/80">
            {overstayRows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-[#f8fafc]">{row.plateNumber}</span>
                    <StatusPill tone="rose">+{row.overstayMinutes} min</StatusPill>
                  </div>
                  <div className="truncate text-[11px] text-[#64748b]">
                    {row.locationName} · Slot {row.slotCode}
                    {row.customerName ? ' · ' + row.customerName : ''}
                  </div>
                </div>
                <div className="text-right text-[10.5px] text-[#64748b]">
                  Due {formatDateTime(row.expectedExitTime)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </PanelCard>

      {/* Facility performance + live activity */}
      <div className="space-y-4">
        <PanelCard
          title="Facility performance"
          subtitle="Occupancy by facility right now and 30-day utilisation"
          icon={Building2}
        >
          {locations.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="No facilities assigned"
              message="Ask a platform administrator to assign a parking facility to your manager profile."
            />
          ) : (
            <div className="space-y-4">
              {locations.map((loc) => {
                const util = utilization.find((u) => u.locationId === loc.id);
                const engaged = loc.occupiedSlots + loc.reservedSlots;
                return (
                  <div key={loc.id} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#f8fafc]">
                          <span className="font-mono text-[10px] text-[#e07a5f]">{loc.code}</span>
                          <span className="truncate">{loc.name}</span>
                        </div>
                        <div className="truncate text-[10.5px] text-[#64748b]">{loc.address}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusPill tone={loc.status === 'active' ? 'accent' : 'amber'}>
                          {loc.status}
                        </StatusPill>
                        <span className="font-mono text-[11px] text-[#cbd5e1] tabular-nums">
                          {engaged}/{loc.totalSlots}
                        </span>
                      </div>
                    </div>
                    <UsageMeter
                      label="Live occupancy"
                      value={engaged}
                      total={loc.totalSlots}
                      tone={engaged / Math.max(1, loc.totalSlots) >= 0.9 ? 'rose' : 'turquoise'}
                      hint={`${loc.availableSlots} free · ${loc.activeSessions} active sessions${
                        util ? ` · ${util.utilizationPercent}% 30-day utilisation` : ''
                      }`}
                    />
                  </div>
                );
              })}
              <div className="border-t border-[#262932] pt-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#cbd5e1]">Verified revenue by facility</span>
                  <span className="font-mono text-[11px] text-[#e07a5f] tabular-nums">
                    {formatCurrency(summary.totalVerifiedRevenueCents)}
                  </span>
                </div>
                <div className="h-[140px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={locations.map((loc) => ({
                        name: loc.code,
                        Revenue: Math.round(loc.verifiedRevenueCents / 100),
                      }))}
                      margin={{ top: 4, right: 4, left: -18, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#1a1e28" vertical={false} />
                      <XAxis dataKey="name" {...chartAxisProps} />
                      <YAxis
                        {...chartAxisProps}
                        width={52}
                        tickFormatter={(value: number) => formatCurrencyCompact(value * 100)}
                      />
                      <Tooltip
                        content={
                          <ChartTooltip
                            valueFormatter={(value) => formatCurrency(Math.round(value * 100))}
                          />
                        }
                      />
                      <Bar dataKey="Revenue" fill="#e07a5f" radius={[5, 5, 0, 0]} maxBarSize={48} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}
        </PanelCard>

      </div>

      <RoiPlateStrip
        detections={roiDetections}
        scanContextKey={`${selectedLocationId ?? 'all'}|${demo.demoMode ? 'demo' : 'live'}`}
      />

      <AnprActivityPanel onOpenSection={() => onSelectSection('cctv')} />
    </StaggerView>
  );
}
