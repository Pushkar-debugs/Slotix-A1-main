import React from 'react';
import { motion } from 'motion/react';
import { ArrowDownLeft, ArrowUpRight, Loader2 } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useToast } from '../../components/Toast';

interface GateLocation {
  id: number;
  name: string;
  code: string;
}

/**
 * Manual gate override. There is no barrier hardware API in this build, so the
 * server records the operator action as an audited gate-override event.
 */
export function ManagerGateControls({
  locations,
  defaultLocationId,
  onDone,
}: {
  locations: GateLocation[];
  defaultLocationId?: number | null;
  onDone?: () => void;
}) {
  const { notify } = useToast();
  const [locationId, setLocationId] = React.useState<number | null>(
    defaultLocationId ?? locations[0]?.id ?? null
  );
  const [busy, setBusy] = React.useState<'entry' | 'exit' | null>(null);
  const [lastAction, setLastAction] = React.useState<{
    gate: 'entry' | 'exit';
    at: string;
    locationName: string;
  } | null>(null);

  React.useEffect(() => {
    if (locationId === null && locations[0]) setLocationId(locations[0].id);
  }, [locations, locationId]);

  const trigger = async (gate: 'entry' | 'exit') => {
    if (!locationId) {
      notify('Select an assigned facility before opening a gate.', 'error');
      return;
    }
    const location = locations.find((row) => row.id === locationId);
    setBusy(gate);
    try {
      await apiRequest(`/api/manager/gates/${gate}`, {
        method: 'POST',
        body: { locationId, reason: `Manual ${gate} gate override from manager console` },
      });
      const at = new Date().toISOString();
      setLastAction({ gate, at, locationName: location?.name ?? 'facility' });
      notify(
        `${gate === 'entry' ? 'Entry' : 'Exit'} gate opened at ${location?.name ?? 'the facility'}. Override logged.`,
        'success'
      );
      onDone?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to open the gate.', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="rounded-xl border border-white/[0.07] bg-[#13151b] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#94a3b8]">
            Manual gate controls
          </h3>
          <p className="mt-1 text-[11px] text-[#64748b]">
            Opens the barrier for one vehicle. Each action is written to the audit log.
          </p>
        </div>
        {locations.length > 1 && (
          <select
            value={locationId ?? ''}
            onChange={(event) => setLocationId(Number(event.target.value))}
            aria-label="Facility for manual gate control"
            className="rounded-lg border border-[#262932] bg-[#090a0d] px-2.5 py-1.5 text-[11px] text-[#cbd5e1] focus:outline-none focus:border-[#e07a5f]"
          >
            {locations.map((row) => (
              <option key={row.id} value={row.id}>
                {row.code} · {row.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => void trigger('entry')}
          disabled={busy !== null || !locationId}
          className="slotix-press inline-flex items-center justify-center gap-2 rounded-lg border border-[#e07a5f]/35 bg-[#e07a5f]/[0.08] px-3 py-2.5 text-[11.5px] font-semibold text-[#e07a5f] hover:bg-[#e07a5f]/[0.14] disabled:opacity-45 cursor-pointer"
        >
          {busy === 'entry' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ArrowDownLeft className="h-3.5 w-3.5" />
          )}
          Open Entry Gate
        </motion.button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => void trigger('exit')}
          disabled={busy !== null || !locationId}
          className="slotix-press inline-flex items-center justify-center gap-2 rounded-lg border border-[#262932] bg-[#1a1e28] px-3 py-2.5 text-[11.5px] font-semibold text-[#cbd5e1] hover:border-white/[0.13] disabled:opacity-45 cursor-pointer"
        >
          {busy === 'exit' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ArrowUpRight className="h-3.5 w-3.5" />
          )}
          Open Exit Gate
        </motion.button>
      </div>

      {lastAction && (
        <p className="mt-2.5 font-mono text-[9.5px] tabular-nums text-[#64748b]">
          Last override: {lastAction.gate} · {lastAction.locationName} ·{' '}
          {new Date(lastAction.at).toLocaleTimeString('en-IN', { hour12: false })}
        </p>
      )}
    </section>
  );
}

export default ManagerGateControls;
