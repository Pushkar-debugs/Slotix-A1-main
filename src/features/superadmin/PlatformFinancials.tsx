import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, IndianRupee, Receipt, RefreshCw, TrendingUp } from 'lucide-react';
import { MorphActionButton } from '../../components/MorphActionButton';
import { RefreshParkingLane, useRefreshAnimation } from '../../components/RefreshParkingLane';
import { apiRequest } from '../../services/api';
import { SaFinance } from './types';
import {
  CardHeader,
  EmptyBlock,
  LoadingBlock,
  Pill,
  card,
  innerCard,
  inr,
  microLabel,
  when,
} from './SuperAdminUI';
import { AnimatedNumber } from '../../components/ui/SlotixUI';
import { useDemoSimulation } from '../../context/DemoSimulationContext';
import { DEMO_SA_FINANCE } from '../../lib/demoData';
import { StaggerView } from '../../components/StaggerView';

interface PlatformFinancialsProps {
  locationFilter: number | null;
}

export function PlatformFinancials({ locationFilter }: PlatformFinancialsProps) {
  const { demoMode } = useDemoSimulation();
  const [realData, setData] = useState<SaFinance | null>(null);
  const data = demoMode ? DEMO_SA_FINANCE : realData;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await apiRequest<SaFinance>('/api/super-admin/finance'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load platform financials.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const perLocation = useMemo(
    () =>
      data
        ? data.perLocation.filter((row) => !locationFilter || row.locationId === locationFilter)
        : [],
    [data, locationFilter]
  );

  const transactions = useMemo(
    () =>
      data
        ? data.transactions.filter(
            (tx) =>
              !locationFilter ||
              data.perLocation.find((l) => l.locationId === locationFilter)?.name === tx.locationName
          )
        : [],
    [data, locationFilter]
  );

  const refreshLane = useRefreshAnimation();

  return (
    <StaggerView className="space-y-4">
      <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#f8fafc]">Platform Financials</h1>
          <p className="mt-1 text-xs text-[#94a3b8]">
            Verified gross revenue and payment health across every location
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

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {[
          { label: 'Verified gross', cents: data?.summary.verifiedCents ?? 0, icon: IndianRupee },
          { label: 'Refunded', cents: data?.summary.refundedCents ?? 0, icon: Receipt },
          { label: 'Pending settlement', cents: data?.summary.pendingCents ?? 0, icon: TrendingUp },
        ].map((stat) => (
          <div key={stat.label} className={`${card} p-4`}>
            <div className="flex items-start justify-between">
              <div className={microLabel}>{stat.label}</div>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#f28c6b]/20 bg-[#f28c6b]/10 text-[#f28c6b]">
                <stat.icon className="h-3.5 w-3.5" />
              </span>
            </div>
            <div className="mt-2 text-2xl font-semibold tabular-nums text-white">
              <AnimatedNumber value={stat.cents} format={(n) => inr(Math.round(n))} />
            </div>
            <div className="mt-1 text-[11px] text-[#526074]">
              {data?.summary.transactions ?? 0} transactions lifetime
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
        <section className={`${card} overflow-hidden`}>
          <CardHeader
            title="Revenue by location"
            subtitle="Verified payments grouped per location"
            right={<Pill tone="slate">{perLocation.length} locations</Pill>}
          />
          {loading ? (
            <LoadingBlock />
          ) : perLocation.length === 0 ? (
            <EmptyBlock title="No revenue recorded yet" />
          ) : (
            <ul className="divide-y divide-white/[0.05]">
              {perLocation.map((row) => {
                const top = Math.max(1, ...perLocation.map((r) => r.revenueCents));
                return (
                  <li key={row.locationId} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="truncate text-xs text-[#f8fafc]">{row.name}</span>
                      <span className="shrink-0 tabular-nums text-xs font-semibold text-white">
                        {inr(row.revenueCents)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className="h-full rounded-full bg-[#f28c6b]"
                        style={{ width: `${Math.round((row.revenueCents / top) * 100)}%` }}
                      />
                    </div>
                    <div className="mt-1 text-[10px] text-[#526074]">{row.transactions} paid bookings</div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className={`${card} overflow-hidden`}>
          <CardHeader title="Recent transactions" subtitle="Latest 60 platform payments" />
          {loading ? (
            <LoadingBlock />
          ) : transactions.length === 0 ? (
            <EmptyBlock title="No transactions yet" />
          ) : (
            <div className={`${innerCard} m-3 max-h-[380px] overflow-auto`}>
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[#1a1e28]">
                  <tr className="border-b border-white/[0.06] text-[9px] uppercase tracking-wider text-[#64748b]">
                    <th className="px-3 py-2 font-medium">Booking</th>
                    <th className="px-2 py-2 font-medium">Location</th>
                    <th className="px-2 py-2 text-right font-medium">Amount</th>
                    <th className="px-3 py-2 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((tx) => (
                    <tr key={tx.id} className="border-b border-white/[0.04] last:border-0">
                      <td className="px-3 py-2 font-mono text-[10px] text-[#cbd5e1]">
                        {tx.bookingRef}
                        <div className="text-[9px] text-[#526074]">{when(tx.createdAt)}</div>
                      </td>
                      <td className="max-w-[120px] truncate px-2 py-2 text-[10px] text-[#94a3b8]">
                        {tx.locationName}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-[#f8fafc]">
                        {inr(tx.amountCents)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Pill tone={tx.status === 'verified' ? 'mint' : tx.status === 'refunded' ? 'rose' : 'amber'}>
                          {tx.status}
                        </Pill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </StaggerView>
  );
}
