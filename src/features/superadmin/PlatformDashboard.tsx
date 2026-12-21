import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Camera,
  Check,
  CircleAlert,
  IndianRupee,
  MapPin,
  Plus,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { SaLocation, SaOverview } from './types';
import {
  CardHeader,
  LoadingBlock,
  Pill,
  card,
  innerCard,
  inr,
  microLabel,
} from './SuperAdminUI';
import type { SuperAdminSection } from './SuperAdminLayout';
import { DashboardHeroArt } from '../dashboards/DashboardHeroArt';
import { useDemoSimulation } from '../../context/DemoSimulationContext';
import { DEMO_SA_LOCATIONS, DEMO_SA_OVERVIEW } from '../../lib/demoData';
import superAdminGlobe from '../../assets/super-admin-globe.jpg';
import { StaggerView } from '../../components/StaggerView';
import { MorphActionButton } from '../../components/MorphActionButton';
import { RefreshParkingLane, useRefreshAnimation } from '../../components/RefreshParkingLane';
import {
  AnimatedNumber,
  EqualizerBars,
  LocationRadar,
  PulseWave,
  RadialGauge,
  SegmentedBar,
} from '../../components/ui/SlotixUI';

interface PlatformDashboardProps {
  locationFilter: number | null;
  onNavigate: (section: SuperAdminSection) => void;
}

export function PlatformDashboard({ locationFilter, onNavigate }: PlatformDashboardProps) {
  const { demoMode } = useDemoSimulation();
  const [data, setData] = useState<SaOverview | null>(null);
  const [realLocations, setLocations] = useState<SaLocation[]>([]);
  const locations = demoMode ? DEMO_SA_LOCATIONS : realLocations;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [overview, locationRes] = await Promise.all([
        apiRequest<SaOverview>('/api/super-admin/overview'),
        apiRequest<{ locations: SaLocation[] }>('/api/super-admin/locations').catch(() => ({
          locations: [],
        })),
      ]);
      setData(overview);
      setLocations(locationRes.locations ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load the platform overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const overview = demoMode ? DEMO_SA_OVERVIEW : data;
  const summary = overview?.summary;
  const cameras = overview?.cameras;
  const occupancyPercent =
    summary && summary.totalSlots > 0
      ? Math.round((summary.occupiedSlots / summary.totalSlots) * 100)
      : 0;
  const alerts = overview?.alerts ?? [];
  const filtered = Boolean(locationFilter);

  const refreshLane = useRefreshAnimation();

  return (
    <StaggerView className="space-y-4">
      <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#f8fafc]">Platform Dashboard</h1>
          <p className="mt-1 text-xs text-[#94a3b8]">
            Global platform telemetry across all registered parking locations
          </p>
        </div>
        <MorphActionButton
          type="button"
          variant="secondary"
          size="sm"
          label="Refresh"
          actionIcon={Check}
          loading={refreshLane.isRefreshing}
          loadingIcon={<RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />}
          onClick={() => void refreshLane.run(() => load())}
        />
      </div>
      <RefreshParkingLane isRefreshing={refreshLane.isRefreshing} />
      </div>

      {error && (
        <div className="rounded-xl border border-[#f43f5e]/25 bg-[#f43f5e]/10 px-4 py-3 text-xs text-[#f43f5e]">
          {error}
        </div>
      )}

      {/* Hero command card + 2x2 KPI grid */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)] lg:items-stretch">
        <section className="slotix-hero slotix-hero-luminous relative flex flex-col justify-center overflow-hidden p-5 sm:p-6 lg:p-7">
          <DashboardHeroArt />
          {/* Copper network globe: right-side visual layer with dark edge masking. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-[1] w-full sm:w-[68%] lg:w-[58%]"
          >
            <div className="absolute right-[10%] top-1/2 h-[72%] w-[62%] max-w-[340px] -translate-y-1/2 rounded-full bg-[#e07a5f]/25 blur-3xl" />
            <img
              src={superAdminGlobe}
              alt=""
              draggable={false}
              className="absolute inset-y-0 right-0 h-full w-full object-cover object-center opacity-35 mix-blend-screen sm:opacity-80 lg:opacity-95"
              style={{
                WebkitMaskImage:
                  'linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.5) 26%, #000 56%), linear-gradient(180deg, transparent 0%, #000 14%, #000 86%, transparent 100%)',
                WebkitMaskComposite: 'source-in',
                maskImage:
                  'linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.5) 26%, #000 56%), linear-gradient(180deg, transparent 0%, #000 14%, #000 86%, transparent 100%)',
                maskComposite: 'intersect',
              }}
            />
            <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(9,10,13,0.94)_0%,rgba(9,10,13,0.62)_40%,rgba(9,10,13,0.06)_76%)]" />
          </div>
          <div className="relative z-10">
            <div className="flex flex-wrap items-center gap-2">
              <span className="slotix-live-pill">Live platform feed</span>
              <Pill tone="slate">{(summary?.activeLocations ?? 0)} active locations</Pill>
              {filtered && <Pill tone="amber">Filtered by location</Pill>}
            </div>
            <h2 className="mt-4 font-display text-[26px] font-bold leading-tight text-[#f8fafc] sm:text-[30px]">
              Live Smart City &amp; ANPR <span className="text-[#f28c6b]">Command Deck</span>
            </h2>
            <p className="mt-2 max-w-xl text-xs leading-relaxed text-[#cbd5e1] sm:text-[13px]">
              Every gate, camera, location, owner and customer case in one control room. Live occupancy,
              verified revenue and abnormal activity update as they happen.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <MorphActionButton
                type="button"
                variant="primary"
                size="sm"
                label="Onboard New Location"
                actionIcon={Plus}
                onClick={() => onNavigate('infrastructure')}
                className="rounded-lg px-4 py-2"
              />
              <MorphActionButton
                type="button"
                variant="secondary"
                size="sm"
                label="Add User or Staff"
                actionIcon={UserPlus}
                onClick={() => onNavigate('users')}
                className="rounded-lg px-4 py-2"
              />
              <MorphActionButton
                type="button"
                variant="secondary"
                size="sm"
                label="Settings & Profile"
                actionIcon={ShieldAlert}
                onClick={() => onNavigate('settings')}
                className="rounded-lg px-4 py-2"
              />
            </div>
          </div>
        </section>

        <div className="grid grid-cols-2 gap-3 auto-rows-fr">
          {[
            {
              label: 'Total capacity',
              value: (
                <span className="inline-flex items-baseline gap-0.5">
                  <AnimatedNumber value={summary?.occupiedSlots ?? 0} />
                  <span className="text-[#64748b]">/</span>
                  <AnimatedNumber value={summary?.totalSlots ?? 0} />
                </span>
              ),
              note: 'Occupied vs total slots',
              visual: <RadialGauge value={occupancyPercent} size={42} stroke={5} />,
            },
            {
              label: 'Active owners',
              value: <AnimatedNumber value={summary?.activeOwners ?? 0} />,
              note: `${summary?.managers ?? 0} managers assigned`,
              visual: (
                <EqualizerBars
                  values={[summary?.activeOwners ?? 0, summary?.managers ?? 0]}
                  className="h-5"
                />
              ),
            },
            {
              label: 'Total accounts',
              value: <AnimatedNumber value={summary?.totalUsers ?? 0} />,
              note: 'Across every role',
              visual: (
                <EqualizerBars
                  values={[
                    summary?.totalUsers ?? 0,
                    summary?.activeOwners ?? 0,
                    summary?.managers ?? 0,
                  ]}
                  className="h-5"
                />
              ),
            },
            {
              label: 'Camera health',
              value: (
                <span className="inline-flex items-baseline gap-0.5">
                  <AnimatedNumber value={cameras?.online ?? 0} />
                  <span className="text-[#64748b]">/</span>
                  <AnimatedNumber value={cameras?.total ?? 0} />
                </span>
              ),
              note: `${cameras?.offline ?? 0} offline`,
              visual: (
                <PulseWave
                  active={(cameras?.online ?? 0) > 0}
                  tone={(cameras?.offline ?? 0) > 0 ? '#fbbf24' : '#e07a5f'}
                  className="h-5 w-full"
                />
              ),
            },
          ].map((stat) => (
            <div key={stat.label} className={`${innerCard} flex flex-col p-3.5`}>
              <div className="flex items-start justify-between gap-2">
                <div className={microLabel}>{stat.label}</div>
                {stat.label === 'Total capacity' && <div className="-mt-1">{stat.visual}</div>}
              </div>
              <div className="mt-1.5 text-xl font-semibold tabular-nums text-white">
                {stat.value}
              </div>
              <div className="mt-0.5 text-[10px] text-[#64748b]">{stat.note}</div>
              {stat.label !== 'Total capacity' && <div className="mt-1.5">{stat.visual}</div>}
            </div>
          ))}
        </div>
      </div>

      {/* Live Gate & Camera Feed strip */}
      <section className={`${card} overflow-hidden`}>
        <CardHeader
          title="Live Gate & Camera Feed"
          subtitle="Gate and ANPR camera status across registered parking facilities"
          right={
            <div className="flex items-center gap-2">
              <span className="slotix-live-pill">Live</span>
              <Pill tone="slate">
                {cameras?.online ?? 0}/{cameras?.total ?? 0} online
              </Pill>
            </div>
          }
        />
        <div className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-4">
          {[
            {
              label: 'Gates monitored',
              value: <AnimatedNumber value={summary?.totalLocations ?? 0} />,
              note: `${summary?.activeLocations ?? 0} active`,
              visual: (
                <LocationRadar
                  active={(summary?.activeLocations ?? 0) > 0}
                  className="h-8 w-8"
                />
              ),
            },
            {
              label: 'Cameras online',
              value: <AnimatedNumber value={cameras?.online ?? 0} />,
              note: `${cameras?.offline ?? 0} offline`,
              visual: (
                <PulseWave
                  active={(cameras?.online ?? 0) > 0}
                  tone={(cameras?.offline ?? 0) > 0 ? '#fbbf24' : '#e07a5f'}
                  className="h-6 w-full"
                />
              ),
            },
            {
              label: 'ANPR scanning',
              value: <AnimatedNumber value={cameras?.scanning ?? 0} />,
              note: 'active streams',
              visual: (
                <SegmentedBar
                  value={
                    cameras && cameras.total > 0 ? (cameras.scanning / cameras.total) * 100 : 0
                  }
                  segments={12}
                />
              ),
            },
            {
              label: 'Open cases',
              value: <AnimatedNumber value={summary?.openReports ?? 0} />,
              note: 'reports & disputes',
              visual: (
                <PulseWave
                  active={(summary?.openReports ?? 0) > 0}
                  tone={(summary?.openReports ?? 0) > 0 ? '#fb7185' : '#e07a5f'}
                  className="h-6 w-full"
                />
              ),
            },
          ].map((stat) => (
            <div key={stat.label} className={`${innerCard} p-3.5`}>
              <div className="flex items-start justify-between gap-2">
                <div className={microLabel}>{stat.label}</div>
                {stat.label === 'Gates monitored' && stat.visual}
              </div>
              <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[#f8fafc]">
                {stat.value}
              </div>
              <div className="mt-0.5 text-[10px] text-[#64748b]">{stat.note}</div>
              {stat.label !== 'Gates monitored' && <div className="mt-2">{stat.visual}</div>}
            </div>
          ))}
        </div>
        {locations.length > 0 && (
          <div className="flex gap-2 overflow-x-auto border-t border-white/[0.06] px-4 py-3">
            {locations.map((location) => {
              const allOnline = location.cameraCount > 0 && location.camerasOnline >= location.cameraCount;
              return (
                <div
                  key={location.id}
                  className="flex shrink-0 items-center gap-2 rounded-lg border border-[rgba(224,122,95,0.18)] bg-[#1a1e28] px-2.5 py-1.5 text-[10.5px] text-[#cbd5e1]"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      allOnline
                        ? 'bg-[#10b981]'
                        : location.camerasOnline > 0
                          ? 'bg-amber-400'
                          : 'bg-[#475569]'
                    }`}
                  />
                  <span className="font-mono text-[#f28c6b]">{location.code}</span>
                  <span className="max-w-[140px] truncate">{location.name}</span>
                  <span className="font-mono text-[#94a3b8]">
                    {location.camerasOnline}/{location.cameraCount}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* KPI row */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Live occupancy"
          value={<AnimatedNumber value={occupancyPercent} format={(n) => `${Math.round(n)}%`} />}
          note={`${summary?.occupiedSlots ?? 0} of ${summary?.totalSlots ?? 0} slots engaged`}
          icon={TrendingUp}
          visual={<SegmentedBar value={occupancyPercent} segments={16} />}
        />
        <KpiCard
          label="Active locations"
          value={<AnimatedNumber value={summary?.activeLocations ?? 0} />}
          note={`${summary?.inactiveLocations ?? 0} inactive locations`}
          icon={MapPin}
          visual={
            <div className="mt-2 flex items-center gap-2">
              <LocationRadar
                active={(summary?.activeLocations ?? 0) > 0}
                className="h-7 w-7"
              />
              <SegmentedBar
                className="flex-1"
                value={
                  summary && summary.totalLocations > 0
                    ? (summary.activeLocations / summary.totalLocations) * 100
                    : 0
                }
              />
            </div>
          }
        />
        <KpiCard
          label="Platform revenue"
          value={
            <AnimatedNumber
              value={summary?.verifiedRevenueCents ?? 0}
              format={(n) => inr(Math.round(n))}
            />
          }
          note={`Verified lifetime ${inr(summary?.verifiedRevenueCents ?? 0)}`}
          icon={IndianRupee}
          visual={
            <PulseWave
              active={(summary?.verifiedRevenueCents ?? 0) > 0}
              className="h-6 w-full"
            />
          }
        />
        <KpiCard
          label="System & camera alerts"
          value={<AnimatedNumber value={(cameras?.offline ?? 0) + (summary?.openReports ?? 0)} />}
          note={
            (cameras?.offline ?? 0) + (summary?.openReports ?? 0) === 0
              ? 'All cameras & services nominal'
              : `${cameras?.offline ?? 0} offline cameras · ${summary?.openReports ?? 0} open cases`
          }
          icon={CircleAlert}
          tone={(cameras?.offline ?? 0) + (summary?.openReports ?? 0) > 0 ? 'rose' : 'mint'}
          visual={
            <PulseWave
              active={(cameras?.offline ?? 0) + (summary?.openReports ?? 0) > 0}
              tone={
                (cameras?.offline ?? 0) + (summary?.openReports ?? 0) > 0
                  ? '#fb7185'
                  : '#e07a5f'
              }
              className="h-6 w-full"
            />
          }
        />
      </div>

      {/* Live abnormal activity feed */}
      <section className={card}>
        <CardHeader
          title="System Health & Abnormal Activity Monitor"
          subtitle="Offline cameras, service failures and abnormal platform events"
          right={
            <div className="flex items-center gap-2">
              <span className="slotix-live-pill">Live</span>
              <Pill tone={alerts.length > 0 ? 'rose' : 'slate'}>{alerts.length} alerts</Pill>
            </div>
          }
        />
        {loading && !demoMode ? (
          <LoadingBlock />
        ) : alerts.length === 0 ? (
          <div className="flex items-center justify-between gap-3 px-5 py-6">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#f28c6b]/20 bg-[#f28c6b]/10 text-[#f28c6b]">
                <ShieldAlert className="h-4 w-4" />
              </span>
              <div>
                <p className="text-xs font-medium text-[#cbd5e1]">No abnormal activity right now</p>
                <p className="text-[11px] text-[#526074]">
                  Cameras and platform services report healthy.
                </p>
              </div>
            </div>
            <span className="text-[10px] uppercase tracking-widest text-[#526074]">● Idle</span>
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {alerts.map((alert) => (
              <li key={alert.id} className="flex items-center gap-3 px-5 py-3">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    alert.tone === 'critical'
                      ? 'bg-[#f43f5e]'
                      : alert.tone === 'warn'
                        ? 'bg-amber-400'
                        : 'bg-[#f28c6b]'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-[#f8fafc]">{alert.title}</p>
                  <p className="truncate text-[11px] text-[#526074]">{alert.detail}</p>
                </div>
                <span
                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${
                    alert.tone === 'critical'
                      ? 'border-[#f43f5e]/25 bg-[#f43f5e]/10 text-[#f43f5e]'
                      : 'border-amber-400/25 bg-amber-400/10 text-amber-300'
                  }`}
                >
                  {alert.tone === 'critical' ? 'Critical' : 'Attention'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <button
          type="button"
          onClick={() => onNavigate('infrastructure')}
          className={`${card} flex items-center justify-between p-5 text-left transition-colors hover:border-[#f28c6b]/30`}
        >
          <div>
            <div className={microLabel}>Infrastructure</div>
            <div className="mt-1 text-sm font-semibold text-white">
              Manage locations and map pins
            </div>
          </div>
          <Building2 className="h-5 w-5 text-[#f28c6b]" />
        </button>
        <button
          type="button"
          onClick={() => onNavigate('users')}
          className={`${card} flex items-center justify-between p-5 text-left transition-colors hover:border-[#f28c6b]/30`}
        >
          <div>
            <div className={microLabel}>Access</div>
            <div className="mt-1 text-sm font-semibold text-white">
              Users, owners, managers and staff
            </div>
          </div>
          <Users className="h-5 w-5 text-[#f28c6b]" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-[10px] text-[#526074]">
        <span className="flex items-center gap-1.5">
          <Users className="h-3 w-3" /> {summary?.activeOwners ?? 0} owners
        </span>
        <span className="flex items-center gap-1.5">
          <Building2 className="h-3 w-3" /> {summary?.totalLocations ?? 0} locations
        </span>
        <span className="flex items-center gap-1.5">
          <Camera className="h-3 w-3" /> {cameras?.scanning ?? 0} cameras scanning
        </span>
      </div>
    </StaggerView>
  );
}

function KpiCard({
  label,
  value,
  note,
  icon: Icon,
  footer,
  visual,
  tone = 'mint',
}: {
  label: string;
  value: React.ReactNode;
  note: string;
  icon: React.ComponentType<{ className?: string }>;
  footer?: React.ReactNode;
  visual?: React.ReactNode;
  tone?: 'mint' | 'rose';
}) {
  return (
    <div className={`${card} p-4`}>
      <div className="flex items-start justify-between gap-2">
        <div className={microLabel}>{label}</div>
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
            tone === 'rose'
              ? 'border-[#f43f5e]/30 bg-[#f43f5e]/10 text-[#f43f5e]'
              : 'border-[#e07a5f]/35 bg-[#e07a5f]/10 text-[#f28c6b]'
          } shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_0_16px_-8px_rgba(224,122,95,0.6)]`}
        >
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums text-white">{value}</div>
      <div className="mt-1 text-[11px] text-[#64748b]">{note}</div>
      {visual && <div className="mt-2.5">{visual}</div>}
      {footer}
    </div>
  );
}
