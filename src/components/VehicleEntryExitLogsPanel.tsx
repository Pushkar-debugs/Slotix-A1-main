import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Car, Check, RefreshCw } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useToast } from './Toast';
import { SectionHeader, SurfaceCard } from './ui/SlotixUI';
import { PlateFilterBar } from './PlateFilterBar';
import { VehicleLogExportButton } from './VehicleLogExportButton';
import { MorphActionButton } from './MorphActionButton';
import {
  formatElapsedDuration,
  formatExactDetectionTime,
  matchesPlateFilters,
  plateQueryParams,
  resolvePlateBounds,
  type PlateQueryState,
} from '../lib/plateDetections';
import {
  buildVehicleLogRows,
  type VehicleLogEvent,
} from '../lib/vehicleExport';

interface VehicleEntryExitLogsPanelProps {
  /** Facility filter for the Super Admin header selector; null shows all. */
  locationId?: number | null;
  title?: string;
  className?: string;
}

/**
 * Role-scoped ANPR entry/exit log table with search, date range, and Excel export.
 * Server-side scoping limits Manager/Admin rows to their assigned/owned facilities.
 */
export function VehicleEntryExitLogsPanel({
  locationId = null,
  title = 'Vehicle Entry/Exit & Time-Lapse Logs',
  className = '',
}: VehicleEntryExitLogsPanelProps) {
  const { notify } = useToast();
  const [events, setEvents] = useState<VehicleLogEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<PlateQueryState>({
    q: '',
    range: 'all',
    from: '',
    to: '',
  });
  const [debouncedQ, setDebouncedQ] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(filters.q.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const apiBounds = useMemo(
    () => resolvePlateBounds({ ...filters, q: debouncedQ }),
    [filters.range, filters.from, filters.to, debouncedQ]
  );
  const clientBounds = useMemo(
    () => resolvePlateBounds(filters),
    [filters.q, filters.range, filters.from, filters.to]
  );
  const queryString = plateQueryParams(apiBounds);

  const load = useCallback(async () => {
    try {
      setError(null);
      const params = new URLSearchParams();
      params.set('limit', '100');
      if (locationId) params.set('locationId', String(locationId));
      if (queryString) {
        for (const [key, value] of new URLSearchParams(queryString)) {
          params.set(key, value);
        }
      }
      const res = await apiRequest<{ events: VehicleLogEvent[]; total?: number }>(
        `/api/cctv-events?${params.toString()}`
      );
      setEvents(res.events ?? []);
      setTotal(res.total ?? (res.events ?? []).length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load vehicle logs.');
    } finally {
      setLoading(false);
    }
  }, [locationId, queryString]);

  useEffect(() => {
    setLoading(true);
    const timer = window.setTimeout(() => void load(), 160);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (!error) return;
    // Error is already shown inline; keep the toast lightweight.
    notify(error, 'error');
  }, [error, notify]);

  const filtered = useMemo(
    () => events.filter((event) => matchesPlateFilters(event, clientBounds)),
    [events, clientBounds]
  );
  const rows = useMemo(() => buildVehicleLogRows(filtered, nowMs), [filtered, nowMs]);

  return (
    <div className={`space-y-4 ${className}`}>
      <SectionHeader
        title={title}
        subtitle="ANPR vehicle entries and exits with live time-lapse, scoped to your role and facilities."
        action={
          <MorphActionButton
            type="button"
            variant="secondary"
            size="sm"
            label="Refresh"
            actionIcon={Check}
            loadingIcon={<RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />}
            onAction={load}
          />
        }
      />

      <PlateFilterBar
        value={filters}
        onChange={setFilters}
        resultCount={rows.length}
        totalCount={total || events.length}
        actions={
          <VehicleLogExportButton
            search={filters.q}
            fromIso={clientBounds.fromIso}
            toIso={clientBounds.toIso}
            locationId={locationId}
          />
        }
      />

      {error && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-3 py-2 text-[11px] text-amber-200">
          {error}
        </div>
      )}

      <SurfaceCard className="slotix-panel overflow-x-auto">
        {loading && rows.length === 0 ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="slotix-skeleton h-10 w-full rounded-lg" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 p-8 text-center">
            <Car className="h-5 w-5 text-[#526074]" />
            <p className="text-xs font-semibold text-[#cbd5e1]">No vehicle logs in this view</p>
            <p className="text-[11px] text-[#64748b]">
              Entries and exits appear here after ANPR cameras record vehicles.
            </p>
          </div>
        ) : (
          <table className="w-full min-w-[980px] text-left text-xs">
            <thead className="border-b border-[#262932] text-[10px] uppercase tracking-wider text-[#64748b]">
              <tr>
                <th className="px-4 py-3 font-medium">Number Plate</th>
                <th className="px-3 py-3 font-medium">Vehicle</th>
                <th className="px-3 py-3 font-medium">Facility</th>
                <th className="px-3 py-3 font-medium">Camera / Gate</th>
                <th className="px-3 py-3 font-medium">Bay / Slot</th>
                <th className="px-3 py-3 font-medium">Entry</th>
                <th className="px-3 py-3 font-medium">Exit</th>
                <th className="px-3 py-3 font-medium">Time-Lapse</th>
                <th className="px-3 py-3 font-medium">Confidence</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {rows.slice(0, 100).map((row, index) => {
                const statusTone =
                  row.status === 'Exited'
                    ? 'border-[#f28c6b]/25 bg-[#f28c6b]/10 text-[#f28c6b]'
                    : row.status === 'Parked'
                      ? 'border-[#e07a5f]/25 bg-[#e07a5f]/10 text-[#f28c6b]'
                      : 'border-white/[0.08] bg-white/[0.04] text-[#cbd5e1]';
                return (
                  <tr
                    key={`${row.plate}-${row.entryIso ?? index}-${index}`}
                    className="hover:bg-white/[0.02]"
                  >
                    <td className="px-4 py-2.5 font-mono font-semibold text-[#f8fafc]">
                      {row.plate}
                    </td>
                    <td className="px-3 py-2.5 text-[#cbd5e1]">{row.vehicleType}</td>
                    <td className="px-3 py-2.5 text-[#cbd5e1]">{row.location}</td>
                    <td className="px-3 py-2.5 text-[#94a3b8]">{row.camera}</td>
                    <td className="px-3 py-2.5 text-[#94a3b8]">{row.bay}</td>
                    <td className="px-3 py-2.5 font-mono text-[10.5px] text-[#cbd5e1]">
                      {formatExactDetectionTime(row.entryIso)}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[10.5px] text-[#cbd5e1]">
                      {row.exitIso ? (
                        formatExactDetectionTime(row.exitIso)
                      ) : row.status === 'Parked' ? (
                        <span className="font-sans text-[#f28c6b]">Active / Parked</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[10.5px] text-[#f28c6b]">
                      {row.durationSeconds != null
                        ? formatElapsedDuration(row.durationSeconds)
                        : '—'}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-[#f8fafc]">
                      {row.confidence}%
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusTone}`}
                      >
                        {row.status}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {rows.length > 100 && (
          <div className="border-t border-[#262932] px-4 py-2 text-[10px] text-[#64748b]">
            Showing the newest 100 rows in the table. Download Excel to get every row in range.
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}

export default VehicleEntryExitLogsPanel;
