import React from 'react';
import {
  Activity,
  Building2,
  Camera,
  Car,
  ChevronRight,
  CircleDollarSign,
  Clock,
  CreditCard,
  Grid3X3,
  MessageSquare,
  Server,
  Sliders,
  Star,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ActionButton,
  AnimatedNumber,
  ChartTooltip,
  EmptyState,
  EqualizerBars,
  LocationRadar,
  MetricCard,
  MiniStat,
  PanelCard,
  PulseWave,
  RadialGauge,
  StatusPill,
  TrendSparkline,
  UsageMeter,
  chartAxisProps,
} from '../../components/ui/SlotixUI';
import { GlassSelect } from '../../components/GlassSelect';
import { DashboardHeroArt } from './DashboardHeroArt';
import { PaymentRecord, SupportReport } from '../../types/slotix';
import { formatCurrency, formatCurrencyCompact, formatDateTime } from '../../utils/format';
import { StaggerView } from '../../components/StaggerView';
import { OccupancyArcGauge } from '../../components/OccupancyArcGauge';
import type { LiveLocationMetrics } from '../../hooks/useLiveLocationMetrics';

export interface AdminKpis {
  totalUsers: number;
  normalUsers: number;
  parkingManagers: number;
  admins: number;
  totalLocations: number;
  activeLocations: number;
  totalSlots: number;
  availableSlots: number;
  activeSessions: number;
  totalBookings: number;
  verifiedRevenueCents: number;
  refundedCents: number;
  openSupportReports: number;
  pendingCctvAlerts: number;
}

export interface AdminFacilityPerformance {
  id: number;
  code: string;
  name: string;
  status: string;
  totalSlots: number;
  availableSlots: number;
  occupiedSlots: number;
  bookingsCount: number;
  revenueDollars: number;
}

export interface AdminIntegrationHealth {
  databaseConnected: boolean;
  googleMapsConfigured: boolean;
  localAnprWorkerRunning?: boolean;
  paymentSigningConfigured?: boolean;
  qrSigningConfigured?: boolean;
  razorpayConfigured?: boolean;
  razorpayMode?: string;
  razorpayWebhookConfigured?: boolean;
}

export interface AdminFinanceSnapshot {
  verifiedGrossCents: number;
  refundedCents: number;
  pendingCents: number;
  cashCents?: number;
  onlineCents?: number;
  totalTransactions: number;
}

interface AdminDashboardPanelsProps {
  kpis: AdminKpis;
  facilityPerformance: AdminFacilityPerformance[];
  integrationHealth?: AdminIntegrationHealth;
  supportReports: SupportReport[];
  feedback: Array<{ id: number; rating: number; createdAt: string; locationName?: string }>;
  finance: AdminFinanceSnapshot;
  transactions: PaymentRecord[];
  /** Facilities within this admin's scope, for the live KPI selector. */
  locations?: Array<{ id: number; code?: string; name: string }>;
  selectedLocationId?: number | null;
  onSelectLocation?: (locationId: number) => void;
  liveMetrics?: LiveLocationMetrics | null;
  onSelectSection: (
    section: 'users' | 'managers' | 'finance' | 'support' | 'categories' | 'settings'
  ) => void;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function AdminDashboardPanels({
  kpis,
  facilityPerformance,
  integrationHealth,
  supportReports,
  feedback,
  finance,
  transactions,
  locations,
  selectedLocationId,
  onSelectLocation,
  liveMetrics,
  onSelectSection,
}: AdminDashboardPanelsProps) {
  const utilizationPercent =
    kpis.totalSlots > 0
      ? Math.round(((kpis.totalSlots - kpis.availableSlots) / kpis.totalSlots) * 100)
      : 0;
  // Live metrics for the selected facility only. Fall back to the page-load
  // snapshot until the first live response arrives.
  const live =
    liveMetrics && (selectedLocationId == null || liveMetrics.locationId === selectedLocationId)
      ? liveMetrics
      : null;
  // Until live metrics arrive, only fall back to the page-load snapshot when it
  // describes one facility. With several facilities, show zeros instead of
  // mixed counts from other locations.
  const fallbackToSummary = selectedLocationId == null || (locations?.length ?? 0) <= 1;
  const liveTotal = live ? live.totalCapacity : fallbackToSummary ? kpis.totalSlots : 0;
  const fallbackOccupied = Math.max(0, kpis.totalSlots - kpis.availableSlots);
  const liveOccupied = live
    ? live.occupied
    : fallbackToSummary
      ? Math.min(liveTotal, fallbackOccupied)
      : 0;
  const liveAvailable = live
    ? live.available
    : fallbackToSummary
      ? Math.max(0, Math.min(liveTotal, kpis.availableSlots))
      : 0;
  const liveReserved = live ? live.reserved : 0;
  const liveAnprReads = live ? live.anprReads : 0;
  const livePercent = (value: number) =>
    liveTotal > 0 ? Math.max(0, Math.min(100, (value / liveTotal) * 100)) : 0;

  const revenueSeries = React.useMemo(() => {
    const days: Array<{ key: string; label: string; Revenue: number; Payments: number }> = [];
    const today = new Date();
    for (let offset = 13; offset >= 0; offset -= 1) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
      days.push({
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
        label: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
        Revenue: 0,
        Payments: 0,
      });
    }
    const index = new Map(days.map((day) => [day.key, day]));
    for (const payment of transactions) {
      if (payment.status !== 'verified') continue;
      const d = new Date(payment.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const bucket = index.get(key);
      if (!bucket) continue;
      bucket.Revenue += Math.round(payment.amountCents / 100);
      bucket.Payments += 1;
    }
    return days;
  }, [transactions]);

  const netSettledCents = Math.max(0, finance.verifiedGrossCents - finance.refundedCents);
  const pendingShare =
    finance.verifiedGrossCents + finance.pendingCents > 0
      ? Math.round(
          (finance.pendingCents / (finance.verifiedGrossCents + finance.pendingCents)) * 100
        )
      : 0;
  const activeFacilityShare =
    kpis.totalLocations > 0 ? (kpis.activeLocations / kpis.totalLocations) * 100 : 0;

  const openReports = supportReports.filter(
    (report) => report.status === 'open' || report.status === 'in_review'
  ).length;
  const resolvedReports = supportReports.filter(
    (report) => report.status === 'resolved' || report.status === 'closed'
  ).length;
  const averageRating =
    feedback.length > 0
      ? Math.round((feedback.reduce((sum, row) => sum + row.rating, 0) / feedback.length) * 10) / 10
      : null;

  const facilityRows = React.useMemo(
    () =>
      facilityPerformance
        .slice()
        .sort((a, b) => b.occupiedSlots - a.occupiedSlots)
        .slice(0, 6),
    [facilityPerformance]
  );

  const pendingPayments = React.useMemo(
    () => transactions.filter((row) => row.paymentMode === 'pending'),
    [transactions]
  );

  const integrations: Array<{ label: string; state: 'ok' | 'warn' | 'bad'; detail: string }> = [
    {
      label: 'Database',
      state: integrationHealth?.databaseConnected ? 'ok' : 'bad',
      detail: integrationHealth?.databaseConnected ? 'Connected' : 'Offline',
    },
    {
      label: 'Razorpay',
      state: integrationHealth?.razorpayConfigured ? 'ok' : 'warn',
      detail: integrationHealth?.razorpayConfigured
        ? integrationHealth.razorpayMode === 'live'
          ? 'Live keys'
          : 'Test mode ready'
        : 'Keys missing',
    },
    {
      label: 'QR signing',
      state: integrationHealth?.qrSigningConfigured ? 'ok' : 'warn',
      detail: integrationHealth?.qrSigningConfigured ? 'Secret configured' : 'Secret missing',
    },
    {
      label: 'Google Maps',
      state: integrationHealth?.googleMapsConfigured ? 'ok' : 'warn',
      detail: integrationHealth?.googleMapsConfigured ? 'Key configured' : 'Key missing',
    },
    {
      label: 'Local ANPR worker',
      state: integrationHealth?.localAnprWorkerRunning ? 'ok' : 'warn',
      detail: integrationHealth?.localAnprWorkerRunning
        ? 'Running · fast-alpr + OpenCV'
        : 'Not running (starts with the server)',
    },
  ];

  const quickActions: Array<{
    label: string;
    hint: string;
    icon: React.ComponentType<{ className?: string }>;
    onClick: () => void;
  }> = [
    {
      label: 'User management',
      hint: `${kpis.totalUsers} accounts`,
      icon: Users,
      onClick: () => onSelectSection('users'),
    },
    {
      label: 'Parking managers',
      hint: plural(kpis.parkingManagers, 'manager', 'managers'),
      icon: UserCog,
      onClick: () => onSelectSection('managers'),
    },
    {
      label: 'Parking configuration',
      hint: `${kpis.activeLocations} active facilities`,
      icon: Building2,
      onClick: () => onSelectSection('categories'),
    },
    {
      label: 'Financial management',
      hint: formatCurrency(netSettledCents),
      icon: CreditCard,
      onClick: () => onSelectSection('finance'),
    },
    {
      label: 'Customer reports',
      hint: `${kpis.openSupportReports} open`,
      icon: MessageSquare,
      onClick: () => onSelectSection('support'),
    },
    {
      label: 'Settings & profile',
      hint: 'Policies & feedback',
      icon: Sliders,
      onClick: () => onSelectSection('settings'),
    },
  ];

  return (
    <StaggerView className="space-y-5 sm:space-y-6">
      {/* Hero command card + 2x2 KPI grid */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)] lg:items-stretch">
        <section className="slotix-hero slotix-hero-luminous relative flex flex-col justify-center overflow-hidden p-5 sm:p-6 lg:p-7">
          <DashboardHeroArt />
          <div className="relative z-10 min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="slotix-live-pill">Platform online</span>
              <StatusPill tone={kpis.pendingCctvAlerts > 0 || kpis.openSupportReports > 0 ? 'amber' : 'emerald'}>
                {kpis.openSupportReports + kpis.pendingCctvAlerts} items need attention
              </StatusPill>
              <StatusPill>{kpis.activeLocations}/{kpis.totalLocations} facilities active</StatusPill>
            </div>
            <h2 className="text-2xl sm:text-[28px] font-extrabold leading-tight">
              Platform command <span className="slotix-text-gradient">centre</span>
            </h2>
            <p className="max-w-2xl text-xs sm:text-[13px] leading-relaxed text-[#cbd5e1]">
              {kpis.totalLocations} facilities and {kpis.totalSlots} slots serving {kpis.totalUsers}{' '}
              accounts. {kpis.activeSessions} vehicles are parked right now, {formatCurrency(kpis.verifiedRevenueCents)}{' '}
              has been verified and {kpis.pendingCctvAlerts} ANPR event
              {kpis.pendingCctvAlerts === 1 ? '' : 's'} await review.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <ActionButton onClick={() => onSelectSection('categories')}>
                <Building2 className="w-3.5 h-3.5" /> Parking configuration
              </ActionButton>
              <ActionButton variant="secondary" onClick={() => onSelectSection('support')}>
                <MessageSquare className="w-3.5 h-3.5" /> Customer reports
              </ActionButton>
              <ActionButton variant="secondary" onClick={() => onSelectSection('settings')}>
                <Sliders className="w-3.5 h-3.5" /> Settings &amp; profile
              </ActionButton>
            </div>
          </div>
        </section>

        <div className="grid grid-cols-2 gap-2.5 auto-rows-fr">
          <MiniStat
            label="Accounts"
            value={kpis.totalUsers}
            hint={plural(kpis.admins, 'admin', 'admins')}
            icon={Users}
            visual={
              <EqualizerBars
                values={[kpis.normalUsers, kpis.parkingManagers, kpis.admins]}
                className="h-5"
              />
            }
          />
          <MiniStat
            label="Facilities"
            value={kpis.totalLocations}
            tone="accent"
            hint={`${kpis.activeLocations} active`}
            icon={Building2}
            visual={
              <div className="flex items-center justify-between gap-2">
                <LocationRadar active={kpis.activeLocations > 0} className="h-7 w-7" />
                <StatusPill tone={kpis.activeLocations > 0 ? 'emerald' : 'amber'}>
                  {kpis.activeLocations > 0 ? 'active' : 'idle'}
                </StatusPill>
              </div>
            }
          />
          <MiniStat
            label="Utilisation"
            value={utilizationPercent}
            formatValue={(n) => `${Math.round(n)}%`}
            tone="emerald"
            hint={`${kpis.availableSlots} free slots`}
            icon={Activity}
            progress={utilizationPercent}
          />
          <MiniStat
            label="Bookings"
            value={kpis.totalBookings}
            hint="lifetime"
            icon={Clock}
            visual={
              <TrendSparkline
                values={revenueSeries.map((day) => day.Payments)}
                className="h-5 w-full"
              />
            }
          />
        </div>
      </div>

      {/* KPI grid */}
      <div className="slotix-stagger grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <MetricCard
          label="Total accounts"
          icon={Users}
          numericValue={kpis.totalUsers}
          accent="cyan"
          sublabel={`${plural(kpis.normalUsers, 'customer', 'customers')} · ${plural(kpis.parkingManagers, 'manager', 'managers')} · ${plural(kpis.admins, 'admin', 'admins')}`}
          visual={
            <EqualizerBars
              values={[kpis.normalUsers, kpis.parkingManagers, kpis.admins]}
              className="h-6"
            />
          }
        />
        <MetricCard
          label="Parking slots"
          icon={Grid3X3}
          numericValue={kpis.totalSlots}
          accent="turquoise"
          sublabel={`${kpis.availableSlots} available · ${utilizationPercent}% engaged`}
          aside={<RadialGauge value={utilizationPercent} size={58} />}
          progress={utilizationPercent}
        />
        <MetricCard
          label="Verified revenue"
          icon={CircleDollarSign}
          numericValue={kpis.verifiedRevenueCents / 100}
          formatValue={(n) => formatCurrency(Math.round(n * 100))}
          accent="emerald"
          sublabel={`${formatCurrency(kpis.refundedCents)} refunded · ${kpis.totalBookings} bookings`}
          trend={revenueSeries.map((day) => day.Revenue)}
        />
        <MetricCard
          label="Pending payments"
          icon={Wallet}
          numericValue={finance.pendingCents / 100}
          formatValue={(n) => formatCurrency(Math.round(n * 100))}
          accent={finance.pendingCents > 0 ? 'amber' : 'emerald'}
          sublabel={`${pendingPayments.length} unpaid ${pendingPayments.length === 1 ? 'dues' : 'dues'} · view all`}
          progress={pendingShare}
        />
      </div>

      {/* Live facility KPIs — shared API source of truth, scoped to the selected facility */}
      <PanelCard
        title="Live facility KPIs"
        subtitle="Live ANPR ENTRY/EXIT counts for the selected facility · updates without a reload"
        icon={Activity}
        action={
          locations && locations.length > 0 && onSelectLocation ? (
            <div className="flex items-center gap-2 text-[11px] text-[#94a3b8]">
              <span className="hidden sm:inline">Facility</span>
              <GlassSelect
                aria-label="Facility"
                value={selectedLocationId !== undefined && selectedLocationId !== null ? String(selectedLocationId) : ''}
                onChange={(event) => {
                  const nextId = Number(event.target.value);
                  if (Number.isInteger(nextId) && nextId > 0) onSelectLocation(nextId);
                }}
                className="min-w-[190px] text-xs"
              >
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.code ? `${location.code} — ${location.name}` : location.name}
                  </option>
                ))}
              </GlassSelect>
            </div>
          ) : undefined
        }
      >
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <MiniStat
            label="Occupied"
            value={liveOccupied}
            tone="rose"
            hint={`of ${liveTotal} slots`}
            icon={Car}
            progress={livePercent(liveOccupied)}
          />
          <MiniStat
            label="Available"
            value={liveAvailable}
            tone="accent"
            hint={live && live.full ? 'FULL' : 'ready to book'}
            icon={Activity}
            progress={livePercent(liveAvailable)}
          />
          <MiniStat
            label="Reserved"
            value={liveReserved}
            tone="accent"
            hint="active bookings"
            icon={Clock}
            progress={livePercent(liveReserved)}
          />
          <MiniStat
            label="ANPR reads"
            value={liveAnprReads}
            tone={liveAnprReads > 0 ? 'accent' : 'default'}
            hint="live plate reads"
            icon={Camera}
            visual={
              <EqualizerBars
                values={[liveOccupied, liveAvailable, liveReserved, liveAnprReads]}
                className="h-5"
              />
            }
          />
        </div>
        <div className="mt-4 border-t border-white/[0.06] pt-4">
          <OccupancyArcGauge
            occupied={liveOccupied}
            total={liveTotal}
            available={liveAvailable}
            label="Live facility occupancy"
          />
        </div>
      </PanelCard>

      {/* Pending payments */}
      <div className="grid gap-4 lg:grid-cols-3">
        <PanelCard
          className="lg:col-span-2"
          title="Pending payments"
          subtitle="Unpaid customer and facility dues"
          icon={Clock}
          action={
            <button
              type="button"
              onClick={() => onSelectSection('finance')}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#e07a5f] hover:text-[#f28c6b] cursor-pointer"
            >
              View all <ChevronRight className="w-3 h-3" />
            </button>
          }
        >
          {pendingPayments.length === 0 ? (
            <EmptyState
              icon={Wallet}
              title="No pending payments"
              message="Every recorded payment is settled or verified."
            />
          ) : (
            <ul className="divide-y divide-[#262932]/70">
              {pendingPayments.slice(0, 6).map((payment) => (
                <li key={payment.id} className="flex flex-wrap items-center gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-[11px] text-[#e07a5f]">
                      {payment.bookingRef || payment.providerReference}
                    </div>
                    <div className="truncate text-[10.5px] text-[#64748b]">
                      {payment.locationName} · {payment.customerEmail}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold text-[#f8fafc] tabular-nums">
                    {formatCurrency(payment.amountCents, payment.currency)}
                  </span>
                  <StatusPill tone="amber">{payment.status.replace('_', ' ')}</StatusPill>
                  <button
                    type="button"
                    onClick={() => onSelectSection('finance')}
                    className="text-[11px] font-semibold text-[#e07a5f] hover:text-[#f28c6b] cursor-pointer"
                  >
                    View
                  </button>
                </li>
              ))}
            </ul>
          )}
        </PanelCard>

        <PanelCard title="Payment mix" subtitle="All recorded transactions" icon={Wallet}>
          <div className="grid grid-cols-2 gap-2">
            <MiniStat label="In cash" value={finance.cashCents ?? 0} formatValue={(n) => formatCurrency(Math.round(n))} tone="emerald" />
            <MiniStat label="Online" value={finance.onlineCents ?? 0} formatValue={(n) => formatCurrency(Math.round(n))} tone="accent" />
            <MiniStat label="Pending" value={finance.pendingCents} formatValue={(n) => formatCurrency(Math.round(n))} tone={finance.pendingCents > 0 ? 'amber' : 'default'} />
            <MiniStat label="Transactions" value={finance.totalTransactions} hint="lifetime" />
          </div>
        </PanelCard>
      </div>

      {/* Revenue trend + health */}
      <div className="grid gap-4 lg:grid-cols-3">
        <PanelCard
          className="lg:col-span-2"
          title="Revenue & settlement trend"
          subtitle="Verified payments per day · last 14 days"
          icon={Activity}
          action={
            <StatusPill tone="emerald">{formatCurrency(netSettledCents)} net settled</StatusPill>
          }
        >
          <div className="mb-3 grid grid-cols-3 gap-2">
            <MiniStat label="Gross verified" value={finance.verifiedGrossCents} formatValue={(n) => formatCurrency(Math.round(n))} tone="emerald" />
            <MiniStat label="Refunded" value={finance.refundedCents} formatValue={(n) => formatCurrency(Math.round(n))} tone="amber" />
            <MiniStat label="Transactions" value={finance.totalTransactions} hint={`${formatCurrency(finance.pendingCents)} pending`} />
          </div>
          <div className="slotix-chart-frame h-[230px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={revenueSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="adminRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#e07a5f" stopOpacity={0.42} />
                    <stop offset="100%" stopColor="#e07a5f" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1a1e28" vertical={false} />
                <XAxis dataKey="label" {...chartAxisProps} interval="preserveStartEnd" />
                <YAxis
                  {...chartAxisProps}
                  width={56}
                  tickFormatter={(value: number) => formatCurrencyCompact(value * 100)}
                />
                <Tooltip
                  content={
                    <ChartTooltip
                      valueFormatter={(value, name) =>
                        name === 'Revenue' ? formatCurrency(Math.round(value * 100)) : `${value} payments`
                      }
                    />
                  }
                />
                <Area
                  type="monotone"
                  dataKey="Revenue"
                  stroke="#e07a5f"
                  strokeWidth={2}
                  fill="url(#adminRevenue)"
                  animationDuration={700}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </PanelCard>

        <PanelCard
          title="System health"
          subtitle="Live integration readiness"
          icon={Server}
          action={<StatusPill tone={integrations.every((i) => i.state === 'ok') ? 'emerald' : 'amber'}>Runtime</StatusPill>}
        >
          <ul className="space-y-2.5">
            {integrations.map((item) => (
              <li
                key={item.label}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#262932] bg-[#1a1e28]/70 px-2.5 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-medium text-[#cbd5e1]">{item.label}</div>
                  <div className="truncate text-[10px] text-[#64748b]">{item.detail}</div>
                </div>
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    item.state === 'ok'
                      ? 'bg-[#e07a5f] shadow-[0_0_8px_rgba(224,122,95,0.7)]'
                      : item.state === 'warn'
                        ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]'
                        : 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.7)]'
                  }`}
                  aria-label={item.state === 'ok' ? 'healthy' : item.state === 'warn' ? 'attention' : 'offline'}
                />
              </li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <MiniStat label="Active sessions" value={kpis.activeSessions} hint="parked now" icon={Car} />
            <MiniStat
              label="CCTV reviews"
              value={kpis.pendingCctvAlerts}
              tone={kpis.pendingCctvAlerts > 0 ? 'amber' : 'default'}
              hint="pending ANPR"
              icon={Camera}
              visual={
                <PulseWave
                  active={kpis.pendingCctvAlerts > 0}
                  tone={kpis.pendingCctvAlerts > 0 ? '#fbbf24' : '#e07a5f'}
                  className="h-5 w-full"
                />
              }
            />
          </div>
        </PanelCard>
      </div>

      {/* Facilities */}
      <div>
        <PanelCard
          title="Facility utilisation"
          subtitle="Occupied vs available slots across the network"
          icon={Building2}
          action={
            <button
              type="button"
              onClick={() => onSelectSection('categories')}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#e07a5f] hover:text-[#f28c6b] cursor-pointer"
            >
              Parking configuration <ChevronRight className="w-3 h-3" />
            </button>
          }
        >
          {facilityPerformance.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="No facilities configured"
              message="Create a parking facility to start collecting occupancy analytics."
            />
          ) : (
            <div className="space-y-4">
              <div className="slotix-chart-frame h-[190px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={facilityRows.map((row) => ({
                      name: row.code,
                      Occupied: row.occupiedSlots,
                      Available: row.availableSlots,
                    }))}
                    margin={{ top: 4, right: 4, left: -18, bottom: 0 }}
                    barGap={2}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1a1e28" vertical={false} />
                    <XAxis dataKey="name" {...chartAxisProps} />
                    <YAxis {...chartAxisProps} width={32} allowDecimals={false} />
                    <Tooltip
                      content={
                        <ChartTooltip valueFormatter={(value) => `${value} slots`} />
                      }
                    />
                    <Bar dataKey="Occupied" stackId="slots" fill="#e07a5f" radius={[0, 0, 0, 0]} maxBarSize={44} />
                    <Bar dataKey="Available" stackId="slots" fill="#f28c6b" radius={[5, 5, 0, 0]} maxBarSize={44} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-3">
                {facilityRows.slice(0, 4).map((row) => (
                  <div key={row.id} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2 text-[11px]">
                        <span className="font-mono text-[10px] text-[#e07a5f]">{row.code}</span>
                        <span className="truncate text-[#cbd5e1]">{row.name}</span>
                      </span>
                      <span className="font-mono text-[10.5px] text-[#64748b] tabular-nums">
                        {row.bookingsCount} bookings · {formatCurrency(Math.round(row.revenueDollars * 100))}
                      </span>
                    </div>
                    <UsageMeter
                      label="Occupied"
                      value={row.occupiedSlots}
                      total={row.totalSlots}
                      tone={row.totalSlots > 0 && row.occupiedSlots / row.totalSlots > 0.85 ? 'rose' : 'turquoise'}
                      hint={`${row.availableSlots} of ${row.totalSlots} slots available`}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </PanelCard>
      </div>

      {/* Support + quick actions */}
      <div className="grid gap-4 lg:grid-cols-3">
        <PanelCard
          title="Customer support"
          subtitle="Reports and satisfaction"
          icon={MessageSquare}
          action={
            <button
              type="button"
              onClick={() => onSelectSection('support')}
              className="text-[11px] font-semibold text-[#e07a5f] hover:text-[#f28c6b] cursor-pointer"
            >
              Open
            </button>
          }
        >
          <div className="grid grid-cols-2 gap-2">
            <MiniStat label="Open / in review" value={openReports} tone={openReports > 0 ? 'amber' : 'default'} />
            <MiniStat label="Resolved" value={resolvedReports} tone="emerald" />
          </div>
          <div className="mt-3 flex items-center gap-3 rounded-xl border border-[#262932] bg-[#1a1e28]/70 p-3">
            <div className="font-mono text-2xl font-bold text-amber-300 tabular-nums">
              {averageRating !== null ? (
                <AnimatedNumber value={averageRating} format={(n) => n.toFixed(1)} />
              ) : (
                '—'
              )}
            </div>
            <div>
              <div className="flex items-center gap-0.5 text-amber-300">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    className={`w-3 h-3 ${averageRating !== null && n <= Math.round(averageRating) ? 'fill-current' : 'text-[#4b5563]'}`}
                  />
                ))}
              </div>
              <p className="text-[10.5px] text-[#64748b]">{feedback.length} customer reviews</p>
            </div>
          </div>
          {supportReports.length > 0 && (
            <ul className="mt-3 space-y-2">
              {supportReports.slice(0, 2).map((report) => (
                <li key={report.id} className="rounded-lg border border-[#262932] bg-[#151820]/70 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[11px] font-medium text-[#cbd5e1]">{report.subject}</span>
                    <StatusPill
                      tone={
                        report.status === 'open'
                          ? 'amber'
                          : report.status === 'resolved' || report.status === 'closed'
                            ? 'emerald'
                            : 'neutral'
                      }
                    >
                      {report.status.replace('_', ' ')}
                    </StatusPill>
                  </div>
                  <div className="truncate text-[10px] text-[#64748b]">
                    {report.reportRef} · {formatDateTime(report.createdAt)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </PanelCard>

        <PanelCard
          className="lg:col-span-2"
          title="Quick administrative actions"
          subtitle="Every console area one tap away"
        >
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.label}
                  type="button"
                  onClick={action.onClick}
                  className="slotix-quick cursor-pointer"
                >
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#e07a5f]/20 bg-[#e07a5f]/10 text-[#e07a5f]">
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="mt-1 text-xs font-semibold text-[#f8fafc]">{action.label}</span>
                  <span className="truncate text-[10.5px] text-[#64748b]">{action.hint}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-[10.5px] text-[#64748b]">
            Metrics above are aggregated live from the platform database. No sample or estimated values are shown.
          </p>
        </PanelCard>
      </div>
    </StaggerView>
  );
}
