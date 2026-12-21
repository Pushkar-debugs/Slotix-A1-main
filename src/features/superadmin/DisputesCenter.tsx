import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, LifeBuoy, RefreshCw, Send, X } from 'lucide-react';
import { MorphActionButton } from '../../components/MorphActionButton';
import { RefreshParkingLane, useRefreshAnimation } from '../../components/RefreshParkingLane';
import { GlassSelect } from '../../components/GlassSelect';
import { apiRequest } from '../../services/api';
import { useDemoSimulation } from '../../context/DemoSimulationContext';
import { DEMO_SA_CASES } from '../../lib/demoData';
import { SaCase } from './types';
import { StaggerView } from '../../components/StaggerView';
import {
  CardHeader,
  EmptyBlock,
  Field,
  LoadingBlock,
  Pill,
  card,
  inputClass,
  microLabel,
  when,
} from './SuperAdminUI';

type StatusFilter = 'all' | 'open' | 'in_review' | 'resolved';

const FILTERS: { id: StatusFilter; label: string; tone: 'mint' | 'rose' | 'amber' | 'slate' }[] = [
  { id: 'all', label: 'All', tone: 'slate' },
  { id: 'open', label: 'Open', tone: 'rose' },
  { id: 'in_review', label: 'In review', tone: 'amber' },
  { id: 'resolved', label: 'Resolved', tone: 'mint' },
];

const STATUS_TONE: Record<string, 'mint' | 'rose' | 'amber' | 'slate'> = {
  open: 'rose',
  in_review: 'amber',
  resolved: 'mint',
};

interface DisputesCenterProps {
  locationFilter: number | null;
}

export function DisputesCenter({ locationFilter }: DisputesCenterProps) {
  const { demoMode } = useDemoSimulation();
  const [realCases, setCases] = useState<SaCase[]>([]);
  const cases = demoMode ? DEMO_SA_CASES : realCases;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [active, setActive] = useState<SaCase | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ cases: SaCase[] }>('/api/super-admin/reports');
      setCases(data.cases);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load cases.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(
    () =>
      cases.filter((item) => {
        if (filter !== 'all' && item.status !== filter) return false;
        if (locationFilter && item.location_id !== locationFilter) return false;
        return true;
      }),
    [cases, filter, locationFilter]
  );

  const counts = useMemo(
    () => ({
      open: cases.filter((c) => c.status === 'open').length,
      in_review: cases.filter((c) => c.status === 'in_review').length,
      resolved: cases.filter((c) => c.status === 'resolved').length,
    }),
    [cases]
  );

  const applyUpdate = (updated: SaCase) => {
    setCases((list) => list.map((row) => (row.id === updated.id && row.type === updated.type ? updated : row)));
    setActive(null);
  };

  const refreshLane = useRefreshAnimation();

  return (
    <StaggerView className="space-y-4">
      <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#f8fafc]">Reports &amp; Disputes</h1>
          <p className="mt-1 text-xs text-[#94a3b8]">
            Driver problems, help requests and booking disputes handled at platform level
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

      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((item) => {
          const selected = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`rounded-full border px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider transition-colors ${
                selected
                  ? item.tone === 'rose'
                    ? 'border-[#f43f5e]/30 bg-[#f43f5e]/10 text-[#f43f5e]'
                    : item.tone === 'amber'
                      ? 'border-amber-400/30 bg-amber-400/10 text-amber-300'
                      : item.tone === 'mint'
                        ? 'border-[#f28c6b]/25 bg-[#f28c6b]/10 text-[#f28c6b]'
                        : 'border-white/[0.12] bg-white/[0.05] text-[#f8fafc]'
                  : 'border-white/[0.08] text-[#64748b] hover:text-[#cbd5e1]'
              }`}
            >
              {item.label}
              {item.id === 'open' && counts.open > 0 && ` (${counts.open})`}
              {item.id === 'in_review' && counts.in_review > 0 && ` (${counts.in_review})`}
              {item.id === 'resolved' && counts.resolved > 0 && ` (${counts.resolved})`}
            </button>
          );
        })}
      </div>

      <section className={`${card} overflow-hidden`}>
        <CardHeader
          title="Disputes & help requests queue"
          subtitle="Open a case to read the driver report and post resolution notes"
          right={<Pill tone="slate">{rows.length} cases</Pill>}
        />
        {loading && !demoMode ? (
          <LoadingBlock />
        ) : rows.length === 0 ? (
          <EmptyBlock icon={LifeBuoy} title="No cases in this view" hint="New driver reports appear here." />
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {rows.map((item) => (
              <li key={`${item.type}-${item.id}`}>
                <button
                  type="button"
                  onClick={() => setActive(item)}
                  className="flex w-full flex-wrap items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-white/[0.02]"
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      item.status === 'open'
                        ? 'bg-[#f43f5e]'
                        : item.status === 'in_review'
                          ? 'bg-amber-400'
                          : 'bg-[#f28c6b]'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-[#526074]">{item.reference_code}</span>
                      <span className="truncate text-xs font-medium text-white">{item.subject}</span>
                    </div>
                    <div className="truncate text-[10px] text-[#64748b]">
                      {item.user_name} · {item.location_name} · {item.category.replace(/_/g, ' ')}
                    </div>
                  </div>
                  <Pill tone={item.type === 'DISPUTE' ? 'amber' : 'slate'}>{item.type}</Pill>
                  <Pill tone={STATUS_TONE[item.status] ?? 'slate'}>{item.status.replace(/_/g, ' ')}</Pill>
                  <span className="w-24 shrink-0 text-right text-[10px] text-[#526074]">
                    {when(item.created_at)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {active && (
        <ResolutionDrawer item={active} onClose={() => setActive(null)} onUpdated={applyUpdate} />
      )}
    </StaggerView>
  );
}

function ResolutionDrawer({
  item,
  onClose,
  onUpdated,
}: {
  item: SaCase;
  onClose: () => void;
  onUpdated: (updated: SaCase) => void;
}) {
  const [status, setStatus] = useState(item.status);
  const [notes, setNotes] = useState(item.resolution_notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiRequest<{ ok: boolean; status: SaCase['status'] }>(
        `/api/super-admin/reports/${item.type.toLowerCase()}/${item.id}`,
        { method: 'PATCH', body: { status, resolutionNotes: notes } }
      );
      onUpdated({ ...item, status, resolution_notes: notes });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update the case.');
      throw err;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="slotix-drawer-backdrop fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="slotix-drawer-panel flex h-full w-full max-w-md flex-col border-l border-white/[0.08] bg-[#1a1e28]">
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Pill tone={item.type === 'DISPUTE' ? 'amber' : 'slate'}>{item.type}</Pill>
              <span className="font-mono text-[10px] text-[#526074]">{item.reference_code}</span>
            </div>
            <h3 className="mt-1 truncate text-sm font-semibold text-white">{item.subject}</h3>
            <p className="mt-0.5 text-[11px] text-[#64748b]">
              {item.user_name} · {item.user_email}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-[#64748b] hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <Info label="Location" value={item.location_name} />
            <Info label="Category" value={item.category.replace(/_/g, ' ')} />
            <Info label="Booking" value={item.booking_code || 'Not linked'} />
            {item.priority && <Info label="Priority" value={item.priority} />}
            <Info label="Raised" value={when(item.created_at)} />
            <Info label="Status" value={item.status.replace(/_/g, ' ')} />
          </div>

          <div>
            <div className={`${microLabel} mb-1.5`}>Driver report</div>
            <p className="rounded-xl border border-white/[0.08] bg-[#1a1e28] p-3 text-[11.5px] leading-relaxed text-[#cbd5e1]">
              {item.description || 'No description provided.'}
            </p>
          </div>

          <Field label="Status">
            <GlassSelect
              aria-label="Case status"
              className="w-full text-xs"
              value={status}
              onChange={(e) => setStatus(e.target.value as SaCase['status'])}
            >
              <option value="open">Open</option>
              <option value="in_review">In review</option>
              <option value="resolved">Resolved</option>
            </GlassSelect>
          </Field>

          <Field label="Resolution notes">
            <textarea
              className={`${inputClass} min-h-[110px] resize-y`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What did you check and what did you decide?"
            />
          </Field>

          {error && (
            <div className="rounded-lg border border-[#f43f5e]/25 bg-[#f43f5e]/10 px-3 py-2 text-[11px] text-[#f43f5e]">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] p-4">
          <span className={microLabel}>Audit logged</span>
          <MorphActionButton
            type="button"
            variant="primary"
            size="sm"
            label="Post resolution"
            actionIcon={Send}
            loading={busy}
            holdMs={1200}
            onClick={(event) => {
              event.preventDefault();
              void save().catch(() => undefined);
            }}
            className="rounded-lg px-4 py-2"
          />
        </div>
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/[0.06] bg-[#1a1e28] px-2.5 py-1.5">
      <div className="text-[9px] uppercase tracking-wider text-[#526074]">{label}</div>
      <div className="truncate capitalize text-[#cbd5e1]">{value}</div>
    </div>
  );
}
