import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  LifeBuoy,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Star,
  Timer,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useToast } from '../../components/Toast';
import { SectionHeader, SurfaceCard, StatTile, MiniStat, ActionButton } from '../../components/ui/SlotixUI';
import { MorphActionButton } from '../../components/MorphActionButton';
import { GlassSelect } from '../../components/GlassSelect';
import { LiveOperationsClock } from '../dashboards/LiveOperationsClock';
import { useDemoSimulation } from '../../context/DemoSimulationContext';
import { DEMO_MANAGER_FEEDBACK, DEMO_MANAGER_TICKETS } from '../../lib/demoData';
import { formatDateTime } from '../../utils/format';
import { StaggerView } from '../../components/StaggerView';

export interface ManagerLocationOption {
  id: number;
  code: string;
  name: string;
}

const inputClass =
  'w-full rounded-lg border border-[#2e323c] bg-[#13151b] px-3 py-2 text-xs text-[#f8fafc] outline-none focus:border-[#e07a5f]';

const STATUS_STYLES: Record<string, string> = {
  open: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  in_review: 'bg-[#e07a5f]/15 text-[#f28c6b] border-[#e07a5f]/30',
  resolved: 'bg-[#e07a5f]/15 text-[#f28c6b] border-[#e07a5f]/30',
  closed: 'bg-[#1a1e28] text-[#94a3b8] border-[#2e323c]',
};

const STATUS_LABELS: Record<string, string> = {
  open: 'Open',
  in_review: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

function StatusChip({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
        STATUS_STYLES[status] || STATUS_STYLES.closed
      }`}
    >
      {STATUS_LABELS[status] || status.replace('_', ' ')}
    </span>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-[#262932] bg-[#13151b] p-5 text-xs text-[#94a3b8]">
      {text}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Time monitoring (live entry and duration tracking)
// ---------------------------------------------------------------------------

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
}

interface ActiveSessionRow {
  id: number;
  bookingRef: string;
  locationName: string;
  slotCode: string;
  zoneName: string;
  floor: string;
  plateNumber: string;
  vehicleLabel: string;
  customerName: string;
  entryTime: string;
  expectedExitTime: string;
}

interface AnprTimeEvent {
  id: number;
  plateText: string;
  eventType: string;
  confidence: number;
  eventTimestamp: string;
  cameraName?: string | null;
  locationName?: string | null;
  matchStatus?: string | null;
}

interface TimeRow {
  id: number;
  locationId: number;
  locationName: string;
  slotCode: string;
  zoneName: string;
  floor: string;
  plateNumber: string;
  vehicleLabel: string;
  customerName: string;
  customerEmail: string;
  entryTime: string;
  expectedExitTime: string;
  overstayMinutes: number;
}

export function ManagerTimePanel(_props: { locations: ManagerLocationOption[] }) {
  const { notify } = useToast();
  const [rows, setRows] = useState<TimeRow[]>([]);
  const [arrivals, setArrivals] = useState<PayLaterArrival[]>([]);
  const [sessions, setSessions] = useState<ActiveSessionRow[]>([]);
  const [anprEvents, setAnprEvents] = useState<AnprTimeEvent[]>([]);
  const [methodDraft, setMethodDraft] = useState<Record<number, 'cash' | 'online'>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [context, setContext] = useState({ activeSessions: 0, facilityCount: 0, graceMinutes: 15 });
  const [loading, setLoading] = useState(true);
  const [locationFilter, setLocationFilter] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const liveRef = useRef<number | null>(null);

  // Live summary derived from the ticking clock. The per-row time column,
  // the summary tiles, and the past-time count all reflect the current live
  // time rather than staying frozen at the server snapshot.
  const liveSummary = useMemo(() => {
    let count = 0;
    let totalSec = 0;
    let worstSec = 0;
    for (const row of rows) {
      const diffSec = Math.floor((now - new Date(row.expectedExitTime).getTime()) / 1000);
      const overstaySec = Math.max(0, diffSec - 15 * 60);
      if (overstaySec > 0) {
        count += 1;
        totalSec += overstaySec;
        if (overstaySec > worstSec) worstSec = overstaySec;
      }
    }
    return { count, totalSec, worstSec };
  }, [rows, now]);

  // Single shared one-second interval for the clock and every derived figure.
  // It is cleared on unmount, and re-syncs immediately when the tab becomes
  // visible again so a backgrounded tab never shows a stale clock.
  useEffect(() => {
    liveRef.current = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      // Ticking clock updates are low priority so tab clicks stay responsive.
      startTransition(() => setNow(Date.now()));
    }, 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') startTransition(() => setNow(Date.now()));
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      if (liveRef.current) {
        window.clearInterval(liveRef.current);
        liveRef.current = null;
      }
    };
  }, []);

  const loadBusyRef = useRef(false);
  const loadTokenRef = useRef(0);
  const load = useCallback(async (silent = false) => {
    if (silent && loadBusyRef.current) return;
    const token = ++loadTokenRef.current;
    loadBusyRef.current = true;
    if (!silent) setLoading(true);
    try {
      const [res, board, anpr] = await Promise.all([
        apiRequest<{
          overstays: TimeRow[];
          graceMinutes?: number;
          summary?: { activeSessions?: number; facilityCount?: number };
        }>('/api/manager/ops/overstay'),
        apiRequest<{ arrivals?: PayLaterArrival[]; sessions?: ActiveSessionRow[] }>(
          '/api/manager/ops/time-monitoring'
        ).catch(() => ({ arrivals: [], sessions: [] })),
        apiRequest<{ events?: AnprTimeEvent[] }>('/api/cctv-events?limit=25').catch(
          () => ({ events: [] })
        ),
      ]);
      if (token !== loadTokenRef.current) return;
      const apply = () => {
        setRows(res.overstays);
        setArrivals(board.arrivals ?? []);
        setSessions(board.sessions ?? []);
        setAnprEvents(anpr.events ?? []);
        setContext({
          activeSessions: res.summary?.activeSessions ?? res.overstays.length,
          facilityCount: res.summary?.facilityCount ?? 0,
          graceMinutes: res.graceMinutes ?? 15,
        });
      };
      // Silent 5-second refreshes never block the main thread or a tab switch.
      if (silent) startTransition(apply);
      else apply();
    } catch (error) {
      if (!silent) {
        notify(error instanceof Error ? error.message : 'Unable to load time data.', 'error');
      }
    } finally {
      if (token === loadTokenRef.current) {
        loadBusyRef.current = false;
        if (!silent) setLoading(false);
      }
    }
  }, [notify]);

  useEffect(() => {
    void load();
    // Keep detected IN / OUT plates and running timers fresh without a reload.
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [load]);

  /** Saves the money as paid and starts the slot timer. */
  const confirmPayLater = async (row: PayLaterArrival) => {
    const method = methodDraft[row.id] ?? 'cash';
    setBusy(`paylater-${row.id}`);
    try {
      await apiRequest(`/api/manager/ops/pay-later/${row.id}/confirm`, {
        method: 'POST',
        body: { method },
      });
      notify(`Payment confirmed in ${method}. Timer started for ${row.plateNumber}.`, 'success');
      await load();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to confirm the payment.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const worstLive =
    liveSummary.worstSec > 0
      ? liveSummary.worstSec % 60 > 0
        ? `${Math.floor(liveSummary.worstSec / 60)}m ${liveSummary.worstSec % 60}s`
        : `${Math.floor(liveSummary.worstSec / 60)} min`
      : '0 min';
  const totalLive =
    liveSummary.totalSec > 0
      ? liveSummary.totalSec % 60 > 0
        ? `${Math.floor(liveSummary.totalSec / 3600)}h ${Math.floor((liveSummary.totalSec % 3600) / 60)}m ${liveSummary.totalSec % 60}s`
        : liveSummary.totalSec >= 3600
          ? `${Math.floor(liveSummary.totalSec / 3600)}h ${Math.floor((liveSummary.totalSec % 3600) / 60)}m`
          : `${Math.floor(liveSummary.totalSec / 60)} min`
      : '0 min';

  const locations = useMemo(
    () => Array.from(new Map(rows.map((row) => [row.locationId, row.locationName])).entries()),
    [rows]
  );
  const visible = useMemo(
    () => (locationFilter ? rows.filter((row) => String(row.locationId) === locationFilter) : rows),
    [rows, locationFilter]
  );

  return (
    <StaggerView className="space-y-4">
      <SectionHeader
        subtitle="Active sessions whose elapsed time exceeds their permitted parking duration (15 minute grace)."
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

      {loading && rows.length === 0 && arrivals.length === 0 && sessions.length === 0 && (
        <div
          className="slotix-skeleton h-28 w-full rounded-xl"
          role="status"
          aria-label="Loading time monitoring"
        />
      )}

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <LiveOperationsClock
            nowMs={now}
            overstayCount={liveSummary.count}
            activeSessions={context.activeSessions}
            facilityCount={context.facilityCount}
            graceMinutes={context.graceMinutes}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <StatTile label="Vehicles past time" value={liveSummary.count} accent="rose" />
          <StatTile label="Longest delay" value={worstLive} accent="amber" />
          <StatTile label="Total delay time" value={totalLive} />
          <StatTile
            label="Active sessions"
            value={context.activeSessions}
            sublabel={`${context.facilityCount} facilit${context.facilityCount === 1 ? 'y' : 'ies'} in scope`}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MiniStat
          label="Time alert rate"
          value={
            context.activeSessions > 0
              ? Math.round((liveSummary.count / context.activeSessions) * 100)
              : 0
          }
          formatValue={(n) => `${Math.round(n)}%`}
          tone={liveSummary.count > 0 ? 'rose' : 'emerald'}
          hint="of active sessions"
        />
        <MiniStat
          label="Within grace"
          value={Math.max(0, context.activeSessions - liveSummary.count)}
          tone="emerald"
          hint="vehicles still compliant"
        />
        <MiniStat label="Facilities" value={context.facilityCount} hint="assigned to you" />
        <MiniStat
          label="Grace window"
          value={context.graceMinutes}
          formatValue={(n) => `${Math.round(n)} min`}
          hint="configured tolerance"
        />
      </div>

      {/* PAY LATER ARRIVALS: payment method + confirm + start timer */}
      <SurfaceCard className="slotix-panel overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262932] px-4 py-3">
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#f8fafc]">
              <Banknote className="h-3.5 w-3.5 text-amber-300" /> Pay Later arrivals
            </h3>
            <p className="text-[11px] text-[#94a3b8]">
              Take the cash or online payment, then the slot timer starts.
            </p>
          </div>
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
            {arrivals.length} awaiting payment
          </span>
        </div>
        {arrivals.length === 0 ? (
          <div className="px-4 py-5 text-xs text-[#94a3b8]">
            No Pay Later booking is waiting for payment.
          </div>
        ) : (
          <table className="w-full min-w-[920px] text-xs">
            <thead className="border-b border-[#262932] text-[#94a3b8]">
              <tr>
                <th className="p-3 text-left font-medium">Vehicle</th>
                <th className="p-3 text-left font-medium">Slot</th>
                <th className="p-3 text-left font-medium">Facility</th>
                <th className="p-3 text-left font-medium">Scheduled start</th>
                <th className="p-3 text-right font-medium">Amount</th>
                <th className="p-3 text-left font-medium">Payment method</th>
                <th className="p-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {arrivals.map((row) => (
                <tr key={row.id} className="border-b border-[#1a1e28] hover:bg-[#1a1e28]/40">
                  <td className="p-3">
                    <div className="font-mono font-semibold text-[#f8fafc]">{row.plateNumber}</div>
                    <div className="text-[11px] text-[#94a3b8]">
                      {row.vehicleLabel} · {row.customerName}
                    </div>
                  </td>
                  <td className="p-3 text-[#cbd5e1]">
                    {row.slotCode}
                    <div className="text-[11px] text-[#94a3b8]">
                      {row.zoneName} · {row.floor}
                    </div>
                  </td>
                  <td className="p-3 text-[#cbd5e1]">
                    {row.locationName}
                    <div className="font-mono text-[11px] text-[#94a3b8]">{row.bookingRef}</div>
                  </td>
                  <td className="p-3 text-[#cbd5e1]">{formatDateTime(row.startTime)}</td>
                  <td className="p-3 text-right font-mono text-[#f8fafc]">
                    ₹{(Number(row.amountCents || 0) / 100).toLocaleString('en-IN')}
                  </td>
                  <td className="p-3">
                    <GlassSelect
                      className="w-full max-w-[130px] text-xs"
                      value={methodDraft[row.id] ?? 'cash'}
                      disabled={busy === `paylater-${row.id}`}
                      onChange={(event) =>
                        setMethodDraft((previous) => ({
                          ...previous,
                          [row.id]: event.target.value as 'cash' | 'online',
                        }))
                      }
                      aria-label={`Payment method for ${row.plateNumber}`}
                    >
                      <option value="cash">Cash</option>
                      <option value="online">Online</option>
                    </GlassSelect>
                  </td>
                  <td className="p-3 text-right">
                    <ActionButton
                      size="sm"
                      disabled={busy === `paylater-${row.id}`}
                      onClick={() => void confirmPayLater(row)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {busy === `paylater-${row.id}`
                        ? 'Starting…'
                        : 'Confirm Payment & Start Timer'}
                    </ActionButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </SurfaceCard>

      {/* ACTIVE SESSIONS WITH LIVE TIMER */}
      <SurfaceCard className="slotix-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262932] px-4 py-3">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#f8fafc]">
            <Timer className="h-3.5 w-3.5 text-[#e07a5f]" /> Active parking timers
          </h3>
          <span className="rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-2 py-0.5 text-[10px] font-semibold text-[#e07a5f]">
            {sessions.length} running
          </span>
        </div>
        {sessions.length === 0 ? (
          <div className="px-4 py-5 text-xs text-[#94a3b8]">
            No parking timer is running right now.
          </div>
        ) : (
          <div className="divide-y divide-[#1a1e28]">
            {sessions.map((row) => (
              <div
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono font-semibold text-[#f8fafc]">{row.plateNumber}</div>
                  <div className="text-[11px] text-[#94a3b8]">
                    {row.slotCode} · {row.locationName} · {row.customerName}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-base font-bold tabular-nums text-[#e07a5f]">
                    {formatElapsed(row.entryTime, now)}
                  </div>
                  <div className="text-[10.5px] text-[#94a3b8]">
                    in {formatDateTime(row.entryTime)} · out {formatDateTime(row.expectedExitTime)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>

      {/* ANPR IN / OUT ACTIVITY: detected plates that feed the parking timers */}
      <SurfaceCard className="slotix-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262932] px-4 py-3">
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#f8fafc]">
              <Timer className="h-3.5 w-3.5 text-[#e07a5f]" /> ANPR entry / exit activity
            </h3>
            <p className="text-[11px] text-[#94a3b8]">
              Live plate reads from your cameras. An IN or OUT read opens or closes the matching parking timer automatically.
            </p>
          </div>
          <span className="rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-2 py-0.5 text-[10px] font-semibold text-[#e07a5f]">
            {anprEvents.length} recent
          </span>
        </div>
        {anprEvents.length === 0 ? (
          <div className="px-4 py-5 text-xs text-[#94a3b8]">
            No ANPR plate reads yet. Scan an RTSP camera or a video file to see IN / OUT events here.
          </div>
        ) : (
          <div className="divide-y divide-[#1a1e28] max-h-[320px] overflow-y-auto">
            {anprEvents.map((ev) => {
              const label =
                ev.eventType === 'vehicle_entry'
                  ? 'IN'
                  : ev.eventType === 'vehicle_exit'
                    ? 'OUT'
                    : 'READ';
              const tone =
                label === 'IN'
                  ? 'border-[#e07a5f]/30 bg-[#e07a5f]/10 text-[#f28c6b]'
                  : label === 'OUT'
                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                    : 'border-[#2e323c] bg-[#1a1e28] text-[#94a3b8]';
              return (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${tone}`}>
                      {label}
                    </span>
                    <span className="font-mono font-semibold text-[#f8fafc]">{ev.plateText}</span>
                    <span className="truncate text-[11px] text-[#94a3b8]">
                      {ev.cameraName || 'Camera'} · {ev.locationName || 'Facility'}
                    </span>
                  </div>
                  <div className="text-right text-[10.5px] text-[#94a3b8]">
                    <span className="font-mono text-[#cbd5e1]">
                      {Math.round((ev.confidence ?? 0) * 100)}%
                    </span>{' '}
                    · {formatDateTime(ev.eventTimestamp)}
                    {ev.matchStatus === 'session_open'
                      ? ' · timer started'
                      : ev.matchStatus === 'session_closed'
                        ? ' · timer closed'
                        : ''}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal className="w-4 h-4 text-[#94a3b8]" />
        <GlassSelect
          aria-label="Filter overstays by facility"
          className="w-full max-w-xs text-xs"
          value={locationFilter}
          onChange={(e) => setLocationFilter(e.target.value)}
        >
          <option value="">All assigned facilities</option>
          {locations.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </GlassSelect>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          text={
            loading
              ? 'Loading active parking sessions…'
              : 'No vehicles are past their permitted time right now. This list updates automatically from live session timestamps.'
          }
        />
      ) : (
        <SurfaceCard className="slotix-panel overflow-x-auto">
          <table className="w-full text-xs min-w-[860px]">
            <thead className="text-[#94a3b8] border-b border-[#262932]">
              <tr>
                <th className="text-left p-3 font-medium">Vehicle</th>
                <th className="text-left p-3 font-medium">Slot</th>
                <th className="text-left p-3 font-medium">Facility</th>
                <th className="text-left p-3 font-medium">Entry</th>
                <th className="text-left p-3 font-medium">Expected exit</th>
                <th className="text-right p-3 font-medium">Time past due</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-[#1a1e28] bg-rose-500/[0.04] hover:bg-rose-500/[0.08]"
                >
                  <td className="p-3">
                    <div className="font-mono font-semibold text-[#f8fafc]">{row.plateNumber}</div>
                    <div className="text-[11px] text-[#94a3b8]">
                      {row.vehicleLabel} · {row.customerName}
                    </div>
                  </td>
                  <td className="p-3 text-[#cbd5e1]">
                    {row.slotCode}
                    <div className="text-[11px] text-[#94a3b8]">
                      {row.zoneName} · {row.floor}
                    </div>
                  </td>
                  <td className="p-3 text-[#cbd5e1]">{row.locationName}</td>
                  <td className="p-3 text-[#94a3b8]">{formatDateTime(row.entryTime)}</td>
                  <td className="p-3 text-amber-300">{formatDateTime(row.expectedExitTime)}</td>
                  <td className="p-3 text-right">
                    <span className="inline-flex items-center gap-1 font-mono font-bold text-rose-300">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {formatTimePastDue(row, now)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </SurfaceCard>
      )}
    </StaggerView>
  );
}

function formatElapsed(entryIso: string, nowMs: number): string {
  const seconds = Math.max(0, Math.floor((nowMs - new Date(entryIso).getTime()) / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function formatTimePastDue(row: TimeRow, nowMs: number): string {
  const now = new Date(nowMs);
  const expectedExitTime = new Date(row.expectedExitTime);
  const diffSeconds = Math.floor((now.getTime() - expectedExitTime.getTime()) / 1000);
  const liveSecondsPastGrace = Math.max(0, diffSeconds - 15 * 60);
  if (liveSecondsPastGrace === 0) return '0 min';
  const m = Math.floor(liveSecondsPastGrace / 60);
  const s = liveSecondsPastGrace % 60;
  return s > 0 ? `${m}m ${s}s` : `${m} min`;
}

// ---------------------------------------------------------------------------
// Reports & feedback: customer tickets and session feedback
// ---------------------------------------------------------------------------

interface TicketRow {
  id: number;
  reportRef: string;
  subject: string;
  description: string;
  category: string;
  priority: string;
  issueLabel?: string;
  contactName?: string | null;
  contactEmail?: string | null;
  status: string;
  resolutionNotes: string | null;
  customerName: string;
  customerEmail: string;
  locationName: string | null;
  bookingRef: string | null;
  createdAt: string;
}

interface TicketMessageRow {
  id: number;
  body: string;
  authorRole: string;
  authorName: string;
  createdAt: string;
}

interface FeedbackRow {
  id: number;
  rating: number;
  comment: string | null;
  adminNotes?: string | null;
  createdAt: string;
  bookingRef?: string;
  customerName?: string;
  locationName?: string;
}

const PRIORITY_STYLES: Record<string, string> = {
  urgent: 'text-rose-200 border-rose-400/60 bg-rose-500/20',
  high: 'text-rose-300 border-rose-500/30 bg-rose-500/10',
  medium: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
  low: 'text-[#94a3b8] border-[#2e323c] bg-[#1a1e28]',
};

export function ManagerFeedbackPanel(_props: { locations: ManagerLocationOption[] }) {
  const { notify } = useToast();
  const { demoMode } = useDemoSimulation();
  const [realTickets, setTickets] = useState<TicketRow[]>([]);
  const [realFeedback, setFeedback] = useState<FeedbackRow[]>([]);
  const tickets = demoMode ? DEMO_MANAGER_TICKETS : realTickets;
  const feedback = demoMode ? DEMO_MANAGER_FEEDBACK : realFeedback;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'in_review' | 'resolved'>('all');
  const [openTicketId, setOpenTicketId] = useState<number | null>(null);
  const [messages, setMessages] = useState<TicketMessageRow[]>([]);
  const [reply, setReply] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ticketRes, fbRes] = await Promise.all([
        apiRequest<{ tickets: TicketRow[] }>('/api/manager/ops/support-tickets'),
        apiRequest<{ feedback: FeedbackRow[] }>('/api/manager/ops/feedback'),
      ]);
      setTickets(ticketRes.tickets);
      setFeedback(fbRes.feedback || []);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load reports and feedback.';
      setError(message);
      notify(message, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    if (demoMode) {
      setLoading(false);
      return;
    }
    void load();
  }, [load, demoMode]);

  const updateTicket = async (ticketId: number, status: string) => {
    setBusy(`ticket-${ticketId}`);
    try {
      await apiRequest(`/api/manager/ops/support-tickets/${ticketId}`, {
        method: 'PATCH',
        body: { status, resolutionNotes: notes[`ticket-${ticketId}`] || '' },
      });
      notify(`Report marked ${STATUS_LABELS[status] || status}.`, 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update the report.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const openTicket = async (ticketId: number) => {
    setOpenTicketId(ticketId);
    setMessages([]);
    try {
      const res = await apiRequest<{ messages: TicketMessageRow[] }>(
        `/api/manager/ops/support-tickets/${ticketId}/messages`
      );
      setMessages(res.messages);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load conversation.', 'error');
    }
  };

  const sendReply = async (ticketId: number) => {
    if (reply.trim().length < 2) return;
    setBusy(`ticket-reply-${ticketId}`);
    try {
      await apiRequest(`/api/manager/ops/support-tickets/${ticketId}/messages`, {
        method: 'POST',
        body: { body: reply },
      });
      setReply('');
      await openTicket(ticketId);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to reply.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const respondFeedback = async (row: FeedbackRow) => {
    setBusy(`feedback-${row.id}`);
    try {
      await apiRequest(`/api/manager/ops/feedback/${row.id}`, {
        method: 'PATCH',
        body: { response: notes[`feedback-${row.id}`] || '' },
      });
      notify('Response saved and the customer was notified.', 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save feedback response.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const visibleTickets =
    statusFilter === 'all' ? tickets : tickets.filter((ticket) => ticket.status === statusFilter);
  const openCount = tickets.filter((ticket) => ticket.status !== 'resolved' && ticket.status !== 'closed').length;
  const unifiedItems = useMemo(
    () =>
      [
        ...visibleTickets.map((ticket) => ({
          kind: 'report' as const,
          createdAt: ticket.createdAt,
          ticket,
        })),
        ...feedback.map((row) => ({
          kind: 'feedback' as const,
          createdAt: row.createdAt,
          feedback: row,
        })),
      ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [visibleTickets, feedback]
  );

  return (
    <StaggerView className="space-y-5">

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MiniStat label="Open reports" value={openCount} tone={openCount > 0 ? 'amber' : 'accent'} />
        <MiniStat
          label="High / urgent"
          value={tickets.filter((t) => t.priority === 'high' || t.priority === 'urgent').length}
          tone="rose"
        />
        <MiniStat label="Resolved" value={tickets.filter((t) => t.status === 'resolved').length} tone="accent" />
        <MiniStat
          label="Avg rating"
          value={
            feedback.length > 0
              ? Math.round(
                  (feedback.reduce((sum, row) => sum + row.rating, 0) / feedback.length) * 10
                ) / 10
              : 0
          }
        />
      </div>

      {loading && !demoMode && tickets.length === 0 && feedback.length === 0 && (
        <div
          className="slotix-skeleton h-24 w-full rounded-xl"
          role="status"
          aria-label="Loading reports and feedback"
        />
      )}

      {error && (
        <SurfaceCard className="slotix-panel p-4 border-rose-500/40 space-y-2">
          <p className="text-xs text-rose-200">Reports could not be loaded: {error}</p>
          <ActionButton size="sm" variant="secondary" onClick={() => void load()}>
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </ActionButton>
        </SurfaceCard>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <ShieldAlert className="w-4 h-4 text-[#94a3b8]" />
        <GlassSelect
          aria-label="Filter support reports by status"
          className="w-full max-w-xs text-xs"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
        >
          <option value="all">All statuses</option>
          <option value="open">Open</option>
          <option value="in_review">In Progress</option>
          <option value="resolved">Resolved</option>
        </GlassSelect>
        <span className="text-[11px] text-[#64748b]">
          {visibleTickets.length} report{visibleTickets.length === 1 ? '' : 's'} · {feedback.length} rating{feedback.length === 1 ? '' : 's'}
        </span>
        <MorphActionButton
          size="sm"
          variant="secondary"
          label="Refresh"
          actionIcon={Check}
          loadingIcon={<RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />}
          onAction={() => load()}
          className="ml-auto"
        />
      </div>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[#cbd5e1]">
          <LifeBuoy className="w-4 h-4 text-[#e07a5f]" /> Customer reports &amp; feedback ({unifiedItems.length})
        </h2>
        {unifiedItems.length === 0 ? (
          <EmptyState
            text={loading ? 'Loading reports and feedback…' : 'No customer reports or feedback for your facilities yet.'}
          />
        ) : (
          unifiedItems.map((item) =>
            item.kind === 'report' ? (
            <SurfaceCard key={`report-${item.ticket.id}`} className="slotix-panel p-4 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] text-[#e07a5f]">{item.ticket.reportRef}</span>
                <span className="text-xs font-medium text-[#f8fafc]">
                  {item.ticket.issueLabel || item.ticket.subject}
                </span>
                <StatusChip status={item.ticket.status} />
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium capitalize ${
                    PRIORITY_STYLES[item.ticket.priority] || PRIORITY_STYLES.low
                  }`}
                >
                  {item.ticket.priority} priority
                </span>
                <span className="ml-auto text-[11px] text-[#94a3b8]">
                  {formatDateTime(item.ticket.createdAt)}
                </span>
              </div>
              <p className="text-[11px] text-[#94a3b8]">
                {item.ticket.customerName} ({item.ticket.customerEmail}) · Issue:{' '}
                <span className="capitalize text-[#cbd5e1]">
                  {item.ticket.category.replace(/_/g, ' ')}
                </span>
                {item.ticket.locationName ? ` · ${item.ticket.locationName}` : ''}
                {item.ticket.bookingRef ? ` · ${item.ticket.bookingRef}` : ''}
              </p>
              <p className="text-xs text-[#cbd5e1]">{item.ticket.description}</p>
              {item.ticket.resolutionNotes && (
                <p className="text-xs text-[#f28c6b]">Current notes: {item.ticket.resolutionNotes}</p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <input
                  className={`${inputClass} flex-1 min-w-[220px]`}
                  placeholder="Resolution note (shared with the customer)"
                  value={notes[`ticket-${item.ticket.id}`] || ''}
                  onChange={(e) => setNotes({ ...notes, [`ticket-${item.ticket.id}`]: e.target.value })}
                />
                <GlassSelect
                  aria-label={`Status for report ${item.ticket.reportRef}`}
                  className="w-full max-w-[170px] text-xs"
                  value={item.ticket.status}
                  disabled={busy === `ticket-${item.ticket.id}`}
                  onChange={(e) => void updateTicket(item.ticket.id, e.target.value)}
                >
                  <option value="open">Open</option>
                  <option value="in_review">In Progress</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </GlassSelect>
              </div>

              <button
                type="button"
                onClick={() =>
                  openTicketId === item.ticket.id ? setOpenTicketId(null) : void openTicket(item.ticket.id)
                }
                className="text-[11px] text-[#e07a5f] cursor-pointer"
              >
                {openTicketId === item.ticket.id ? 'Hide conversation' : 'View conversation'}
              </button>
              {openTicketId === item.ticket.id && (
                <div className="space-y-2 border-t border-[#262932] pt-2">
                  {messages.length === 0 ? (
                    <p className="text-[11px] text-[#94a3b8]">No messages yet.</p>
                  ) : (
                    messages.map((message) => (
                      <div key={message.id} className="text-xs">
                        <span className="text-[#e07a5f] font-medium">{message.authorName}</span>
                        <span className="text-[#94a3b8]">
                          {' '}
                          ({message.authorRole.replace('_', ' ')}) ·{' '}
                          {formatDateTime(message.createdAt)}
                        </span>
                        <p className="text-[#cbd5e1]">{message.body}</p>
                      </div>
                    ))
                  )}
                  <div className="flex gap-2">
                    <input
                      className={inputClass}
                      placeholder="Reply to the customer…"
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                    />
                    <ActionButton
                      size="sm"
                      disabled={busy === `ticket-reply-${item.ticket.id}`}
                      onClick={() => void sendReply(item.ticket.id)}
                    >
                      Send
                    </ActionButton>
                  </div>
                </div>
              )}
            </SurfaceCard>
            ) : (
            <SurfaceCard key={`feedback-${item.feedback.id}`} className="slotix-panel p-4 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#e07a5f]">
                  <Star className="w-3 h-3 text-amber-400" />
                  {'★'.repeat(item.feedback.rating)}
                  {'☆'.repeat(5 - item.feedback.rating)}
                </span>
                <span className="text-xs text-[#cbd5e1]">{item.feedback.customerName}</span>
                <span className="text-xs text-[#94a3b8]">
                  {item.feedback.bookingRef ? `${item.feedback.bookingRef} · ` : ''}
                  {item.feedback.locationName}
                </span>
                <span className="ml-auto text-[11px] text-[#94a3b8]">
                  {formatDateTime(item.feedback.createdAt)}
                </span>
              </div>
              {item.feedback.comment && <p className="text-xs text-[#cbd5e1]">{item.feedback.comment}</p>}
              {item.feedback.adminNotes && (
                <p className="text-xs text-[#f28c6b]">Response sent: {item.feedback.adminNotes}</p>
              )}
              <textarea
                className={inputClass}
                rows={2}
                placeholder="Reply to the customer (visible in their profile)"
                value={notes[`feedback-${item.feedback.id}`] || ''}
                onChange={(e) => setNotes({ ...notes, [`feedback-${item.feedback.id}`]: e.target.value })}
              />
              <ActionButton
                size="sm"
                variant="secondary"
                disabled={busy === `feedback-${item.feedback.id}`}
                onClick={() => void respondFeedback(item.feedback)}
              >
                {busy === `feedback-${item.feedback.id}` ? 'Saving…' : 'Save response'}
              </ActionButton>
            </SurfaceCard>
            )
          )
        )}
      </section>
    </StaggerView>
  );
}
