import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Check, Download, RefreshCw } from 'lucide-react';
import { MorphActionButton } from '../../components/MorphActionButton';
import { GlassDateRangePicker, type DateRangeValue } from '../../components/GlassDateRangePicker';
import { GlassSelect } from '../../components/GlassSelect';
import { apiRequest } from '../../services/api';
import { useToast } from '../../components/Toast';
import {
  AnimatedNumber,
  SectionHeader,
  SurfaceCard,
  StatTile,
} from '../../components/ui/SlotixUI';
import { formatCurrency } from '../../utils/format';
import type { ManagerLocationOption } from './ManagerOpsPanels';

interface DailyRow {
  key: string;
  label: string;
  bookings: number;
  entries: number;
  exits: number;
  revenueCents: number;
  overstays: number;
}

interface PeriodRow {
  key: string;
  label: string;
  bookings: number;
  entries: number;
  exits: number;
  revenueCents: number;
}

interface UtilRow {
  locationId: number;
  totalSlots: number;
  occupiedNow: number;
  sessions: number;
  utilizationPercent: number;
}

interface PeakRow {
  hour: number;
  label: string;
  sessions: number;
}

interface AnalyticsResponse {
  range: { from: string; to: string; days: number; locationId: number | null };
  totals: {
    bookings: number;
    entries: number;
    exits: number;
    completedSessions: number;
    activeSessions: number;
    revenueCents: number;
    averageDurationMinutes: number;
    averageRating: number | null;
    feedbackCount: number;
    overstaySessions: number;
    overstayMinutesTotal: number;
    peakHour: string | null;
  } | null;
  comparison: {
    bookingsPercent: number | null;
    entriesPercent: number | null;
    revenuePercent: number | null;
  } | null;
  daily: DailyRow[];
  weekly: PeriodRow[];
  monthly: PeriodRow[];
  peakHours: PeakRow[];
  entryExit: Array<{ date: string; entries: number; exits: number }>;
  utilization: UtilRow[];
  overstays: Array<{ sessionId: number; overstayMinutes: number }>;
  locations: Array<{ id: number; name: string; code: string }>;
  ratings: Array<{ locationId: number; locationName: string; average: number | null; count: number }>;
}

const CHART_COLORS = ['#e07a5f', '#f28c6b', '#f28c6b', '#f59e0b', '#f43f5e', '#f28c6b'];

function isoToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function percentLabel(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '—';
  return `${value > 0 ? '+' : ''}${value}%`;
}

function downloadCsv(fileName: string, rows: Array<Record<string, string | number>>): void {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const escape = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
  const csv = [
    headers.join(','),
    ...rows.map((row) => headers.map((header) => escape(row[header] ?? '')).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function ManagerAnalyticsPanel({ locations }: { locations: ManagerLocationOption[] }) {
  const { notify } = useToast();
  const [from, setFrom] = useState(isoDaysAgo(29));
  const [to, setTo] = useState(isoToday());
  const [rangeDraft, setRangeDraft] = useState<DateRangeValue>(() => ({
    from: isoDaysAgo(29),
    to: isoToday(),
  }));
  const [locationId, setLocationId] = useState('');
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const query = new URLSearchParams({ from, to });
      if (locationId) query.set('locationId', locationId);
      const res = await apiRequest<AnalyticsResponse>(
        `/api/manager/ops/analytics?${query.toString()}`
      );
      setData(res);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to load analytics.', 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to, locationId, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = data?.totals;
  const busyPeak = useMemo(
    () => (data?.peakHours || []).filter((row) => row.sessions > 0),
    [data]
  );
  const overstayByDay = useMemo(
    () => (data?.daily || []).map((row) => ({ date: row.key, overstays: row.overstays })),
    [data]
  );

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Reports & analytics"
        subtitle="Daily, weekly, monthly, peak-hour, entry/exit, utilization and overstay reports from live database records."
        action={
          <MorphActionButton
            size="sm"
            variant="secondary"
            label="Refresh"
            actionIcon={Check}
            loadingIcon={<RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />}
            onAction={() => load()}
          />
        }
      />

      <SurfaceCard className="slotix-panel p-4">
        <div className="flex flex-wrap items-end gap-3">
          <GlassDateRangePicker
            compact
            fromLabel="From"
            toLabel="To"
            value={rangeDraft}
            onChange={(next) => {
              setRangeDraft(next);
              if (next.from && next.to) {
                setFrom(next.from);
                setTo(next.to);
              }
            }}
            onToday={() => {
              const today = isoToday();
              setRangeDraft({ from: today, to: today });
              setFrom(today);
              setTo(today);
            }}
            className="min-w-[270px]"
          />
          <div className="text-[11px] text-[#94a3b8]">
            <span className="block mb-1">Facility</span>
            <GlassSelect
              aria-label="Facility"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="h-8 min-w-[210px] text-xs"
            >
              <option value="">All assigned facilities</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name} ({location.code})
                </option>
              ))}
            </GlassSelect>
          </div>
          <div className="flex flex-wrap gap-2 ml-auto">
            {[
              { label: 'Last 7 days', days: 7 },
              { label: 'Last 30 days', days: 30 },
              { label: 'Last 90 days', days: 90 },
            ].map((preset) => (
              <button
                key={preset.days}
                type="button"
                onClick={() => {
                  const nextFrom = isoDaysAgo(preset.days - 1);
                  const nextTo = isoToday();
                  setRangeDraft({ from: nextFrom, to: nextTo });
                  setFrom(nextFrom);
                  setTo(nextTo);
                }}
                className="rounded-lg border border-[#2e323c] bg-[#13151b] px-3 py-2 text-[11px] text-[#cbd5e1] hover:border-[#e07a5f]/50 cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </SurfaceCard>

      {!totals ? (
        <SurfaceCard className="slotix-panel p-6 text-xs text-[#94a3b8]">
          {loading ? 'Building report from live parking records…' : 'No analytics data available for this selection.'}
        </SurfaceCard>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile
              label="Bookings"
              value={totals.bookings}
              sublabel={`vs previous period ${percentLabel(data?.comparison?.bookingsPercent ?? null)}`}
              accent="turquoise"
            />
            <StatTile
              label="Vehicle entries"
              value={totals.entries}
              sublabel={`vs previous period ${percentLabel(data?.comparison?.entriesPercent ?? null)}`}
            />
            <StatTile
              label="Verified revenue"
              value={
                <AnimatedNumber
                  value={totals.revenueCents}
                  format={(n) => formatCurrency(Math.round(n))}
                />
              }
              sublabel={`vs previous period ${percentLabel(data?.comparison?.revenuePercent ?? null)}`}
              accent="turquoise"
            />
            <StatTile
              label="Avg. parking duration"
              value={`${Math.floor(totals.averageDurationMinutes / 60)}h ${totals.averageDurationMinutes % 60}m`}
              sublabel={`${totals.completedSessions} completed sessions`}
            />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile
              label="Overstays"
              value={totals.overstaySessions}
              sublabel={`${totals.overstayMinutesTotal} total minutes`}
              accent="amber"
            />
            <StatTile
              label="Peak entry hour"
              value={totals.peakHour || '—'}
              sublabel="Busiest check-in hour"
            />
            <StatTile
              label="Average rating"
              value={
                totals.averageRating === null ? (
                  '—'
                ) : (
                  <>
                    <AnimatedNumber
                      value={totals.averageRating}
                      format={(n) => n.toFixed(1)}
                    />{' '}
                    / 5
                  </>
                )
              }
              sublabel={`${totals.feedbackCount} reviews`}
            />
            <StatTile
              label="Active sessions now"
              value={totals.activeSessions}
              sublabel={`Window: ${data?.range.days ?? 0} days`}
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <SurfaceCard className="slotix-panel p-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#f8fafc]">
                  <BarChart3 className="w-4 h-4 text-[#e07a5f]" /> Daily parking activity
                </h2>
                <MorphActionButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  label="CSV"
                  actionIcon={Download}
                  className="h-7 min-h-0 rounded-md px-2 py-1 text-[11px] text-[#e07a5f]"
                  onClick={() =>
                    downloadCsv(
                      `slotix-daily-report-${from}-to-${to}.csv`,
                      (data?.daily || []).map((row) => ({
                        date: row.key,
                        bookings: row.bookings,
                        entries: row.entries,
                        exits: row.exits,
                        revenue: (row.revenueCents / 100).toFixed(2),
                        overstays: row.overstays,
                      }))
                    )
                  }
                />
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.daily || []}>
                    <CartesianGrid stroke="#262932" strokeDasharray="3 3" />
                    <XAxis dataKey="key" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        background: '#13151b',
                        border: '1px solid #2e323c',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="bookings" name="Bookings" fill="#e07a5f" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="entries" name="Entries" fill="#f28c6b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SurfaceCard>

            <SurfaceCard className="slotix-panel p-4">
              <h2 className="text-sm font-semibold text-[#f8fafc] mb-3">Weekly parking trend</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data?.weekly || []}>
                    <CartesianGrid stroke="#262932" strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        background: '#13151b',
                        border: '1px solid #2e323c',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line
                      type="monotone"
                      dataKey="bookings"
                      name="Bookings"
                      stroke="#e07a5f"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="entries"
                      name="Entries"
                      stroke="#f59e0b"
                      strokeWidth={2}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </SurfaceCard>

            <SurfaceCard className="slotix-panel p-4">
              <h2 className="text-sm font-semibold text-[#f8fafc] mb-3">Monthly parking trend</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data?.monthly || []}>
                    <defs>
                      <linearGradient id="monthlyFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#e07a5f" stopOpacity={0.5} />
                        <stop offset="100%" stopColor="#e07a5f" stopOpacity={0.05} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#262932" strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        background: '#13151b',
                        border: '1px solid #2e323c',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="bookings"
                      name="Bookings"
                      stroke="#e07a5f"
                      fill="url(#monthlyFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </SurfaceCard>

            <SurfaceCard className="slotix-panel p-4">
              <h2 className="text-sm font-semibold text-[#f8fafc] mb-3">Peak-hour analysis</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={busyPeak}>
                    <CartesianGrid stroke="#262932" strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 9 }} interval={1} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        background: '#13151b',
                        border: '1px solid #2e323c',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="sessions" name="Entries" fill="#f28c6b" radius={[4, 4, 0, 0]}>
                      {busyPeak.map((row) => (
                        <Cell
                          key={row.hour}
                          fill={row.hour === busyPeak.reduce((best, item) => (item.sessions > best.sessions ? item : best), busyPeak[0]).hour ? '#e07a5f' : '#f28c6b'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SurfaceCard>

            <SurfaceCard className="slotix-panel p-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-semibold text-[#f8fafc]">
                  Vehicle entry / exit comparison
                </h2>
                <MorphActionButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  label="CSV"
                  actionIcon={Download}
                  className="h-7 min-h-0 rounded-md px-2 py-1 text-[11px] text-[#e07a5f]"
                  onClick={() =>
                    downloadCsv(
                      `slotix-entry-exit-${from}-to-${to}.csv`,
                      (data?.entryExit || []).map((row) => ({
                        date: row.date,
                        entries: row.entries,
                        exits: row.exits,
                      }))
                    )
                  }
                />
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.entryExit || []}>
                    <CartesianGrid stroke="#262932" strokeDasharray="3 3" />
                    <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 9 }} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        background: '#13151b',
                        border: '1px solid #2e323c',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="entries" name="Entries" fill="#e07a5f" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="exits" name="Exits" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SurfaceCard>

            <SurfaceCard className="slotix-panel p-4">
              <h2 className="text-sm font-semibold text-[#f8fafc] mb-3">Slot utilization</h2>
              <div className="h-64">
                {data && data.utilization.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.utilization}
                        dataKey="utilizationPercent"
                        nameKey="locationId"
                        innerRadius={50}
                        outerRadius={85}
                        paddingAngle={3}
                        label={({ value }) => `${value}%`}
                      >
                        {data.utilization.map((row, index) => (
                          <Cell key={row.locationId} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          background: '#13151b',
                          border: '1px solid #2e323c',
                          borderRadius: 12,
                          fontSize: 12,
                        }}
                        formatter={(value) => [`${value ?? 0}%`, 'Utilization']}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-xs text-[#94a3b8]">No slot utilization data in this range.</p>
                )}
              </div>
              <ul className="mt-2 space-y-1">
                {(data?.utilization || []).map((row) => {
                  const location = data?.locations.find((item) => item.id === row.locationId);
                  return (
                    <li key={row.locationId} className="flex justify-between text-[11px] text-[#94a3b8]">
                      <span>{location?.name || `Facility ${row.locationId}`}</span>
                      <span className="font-mono text-[#cbd5e1]">
                        {row.utilizationPercent}% · {row.occupiedNow}/{row.totalSlots} occupied now
                      </span>
                    </li>
                  );
                })}
              </ul>
            </SurfaceCard>

            <SurfaceCard className="slotix-panel p-4">
              <h2 className="text-sm font-semibold text-[#f8fafc] mb-3">Overstay report</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overstayByDay}>
                    <CartesianGrid stroke="#262932" strokeDasharray="3 3" />
                    <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 9 }} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        background: '#13151b',
                        border: '1px solid #2e323c',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="overstays" name="Sessions exited late" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[11px] text-[#94a3b8] mt-2">
                {data?.overstays.length ?? 0} vehicle(s) currently overstaying.{' '}
                {totals.overstaySessions} late exits completed in this range.
              </p>
            </SurfaceCard>

            <SurfaceCard className="slotix-panel p-4">
              <h2 className="text-sm font-semibold text-[#f8fafc] mb-3">Facility ratings</h2>
              {data && data.ratings.some((row) => row.count > 0) ? (
                <ul className="space-y-2">
                  {data.ratings.map((row) => (
                    <li key={row.locationId} className="flex items-center justify-between text-xs">
                      <span className="text-[#cbd5e1]">{row.locationName}</span>
                      <span className="text-[#94a3b8]">
                        {row.average === null ? 'No reviews' : `${row.average} / 5`} · {row.count} review(s)
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#94a3b8]">
                  No customer feedback has been submitted for these facilities yet.
                </p>
              )}
            </SurfaceCard>
          </div>
        </>
      )}
    </div>
  );
}
