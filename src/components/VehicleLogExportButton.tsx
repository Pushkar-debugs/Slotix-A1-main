import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CalendarDays, Download, FileCheck, X } from 'lucide-react';
import { MorphActionButton } from './MorphActionButton';
import { GlassDateRangePicker, toDateInput } from './GlassDateRangePicker';
import { useToast } from './Toast';
import {
  exportVehicleLogsToExcel,
  fetchVehicleLogs,
  type VehicleLogEvent,
} from '../lib/vehicleExport';

type Preset = 'all' | 'today' | 'yesterday' | '7d' | 'custom';

const PRESETS: Array<{ id: Exclude<Preset, 'custom'>; label: string }> = [
  { id: 'all', label: 'All Filtered' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7 Days' },
];

interface VehicleLogExportButtonProps {
  /** Active search text from the log view. */
  search?: string;
  /** Active From/To bounds from the log view, used by All Filtered. */
  fromIso?: string | null;
  toIso?: string | null;
  locationId?: number | null;
  cameraId?: number | null;
  /** Local rows for demo mode; when omitted the button fetches scoped events. */
  events?: VehicleLogEvent[];
  className?: string;
}

function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}
function endOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(23, 59, 59, 999);
  return next;
}

function presetBounds(preset: Exclude<Preset, 'custom'>, now = new Date()) {
  if (preset === 'today') {
    return { fromIso: startOfDay(now).toISOString(), toIso: endOfDay(now).toISOString() };
  }
  if (preset === 'yesterday') {
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    return {
      fromIso: startOfDay(yesterday).toISOString(),
      toIso: endOfDay(yesterday).toISOString(),
    };
  }
  if (preset === '7d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { fromIso: startOfDay(start).toISOString(), toIso: endOfDay(now).toISOString() };
  }
  return { fromIso: null as string | null, toIso: null as string | null };
}

/**
 * Opens a date-range popover and downloads a role-scoped Excel workbook of
 * vehicle entry/exit and time-lapse logs. Shows Download → FileCheck feedback.
 */
export function VehicleLogExportButton({
  search = '',
  fromIso = null,
  toIso = null,
  locationId = null,
  cameraId = null,
  events,
  className = '',
}: VehicleLogExportButtonProps) {
  const { notify } = useToast();
  const reducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<Preset>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const closeTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (closeTimer.current) window.clearTimeout(closeTimer.current);
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    setPreset('all');
    setFromDate('');
    setToDate('');
  }, [open]);

  const applyPreset = (next: Exclude<Preset, 'custom'>) => {
    setPreset(next);
    if (next === 'all') {
      setFromDate('');
      setToDate('');
      return;
    }
    const now = new Date();
    if (next === 'today') {
      setFromDate(toDateInput(now));
      setToDate(toDateInput(now));
      return;
    }
    if (next === 'yesterday') {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      setFromDate(toDateInput(yesterday));
      setToDate(toDateInput(yesterday));
      return;
    }
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    setFromDate(toDateInput(start));
    setToDate(toDateInput(now));
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const handleExport = async () => {
    let queryFrom = fromIso;
    let queryTo = toIso;

    if (preset !== 'all') {
      const now = new Date();
      if (preset === 'custom') {
        const fromMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : NaN;
        const toMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : NaN;
        if (Number.isFinite(fromMs) && Number.isFinite(toMs) && fromMs > toMs) {
          notify('From Date must be before or equal to To Date.', 'error');
          throw new Error('Invalid date range.');
        }
        queryFrom = Number.isFinite(fromMs)
          ? new Date(fromMs).toISOString()
          : presetBounds('all').fromIso;
        queryTo = Number.isFinite(toMs) ? new Date(toMs).toISOString() : null;
      } else {
        const bounds = presetBounds(preset, now);
        queryFrom = bounds.fromIso;
        queryTo = bounds.toIso;
      }
    }

    try {
      const rows = await fetchVehicleLogs({
        q: search,
        fromIso: queryFrom,
        toIso: queryTo,
        locationId,
        cameraId,
        events,
      });
      const result = exportVehicleLogsToExcel(rows);
      notify(
        `Downloaded ${result.count} vehicle log${result.count === 1 ? '' : 's'} to ${result.filename}.`,
        'success'
      );
      if (closeTimer.current) window.clearTimeout(closeTimer.current);
      closeTimer.current = window.setTimeout(() => {
        closeTimer.current = null;
        setOpen(false);
      }, 1150);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Unable to export vehicle logs.',
        'error'
      );
      throw err;
    }
  };

  return (
    <>
      <MorphActionButton
        type="button"
        variant="secondary"
        size="sm"
        label="Download Excel"
        loading={false}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={`h-8 min-h-0 rounded-lg px-2.5 text-[11px] font-medium ${className}`}
      >
        <Download className="h-3.5 w-3.5 text-[#f28c6b]" aria-hidden="true" />
        <span>Download Excel</span>
      </MorphActionButton>

      <AnimatePresence>
        {open && (
          <motion.div
            key="vehicle-export-modal"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.16 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label="Download vehicle entry and exit logs"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setOpen(false);
            }}
          >
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
              onMouseDown={(event) => event.stopPropagation()}
              className="obs-scroll max-h-[90vh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-white/[0.08] bg-[#13151b] p-5 text-[#f8fafc] shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#e07a5f]/30 bg-[#e07a5f]/10 text-[#f28c6b]">
                    <CalendarDays className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-[#f8fafc]">Download Excel</h2>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#94a3b8]">
                      Vehicle entry/exit &amp; time-lapse logs for your facility scope.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close export dialog"
                  className="rounded-lg p-1 text-[#64748b] transition-colors hover:bg-white/[0.05] hover:text-[#f8fafc] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b]">
                  Quick range
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {PRESETS.map((item) => {
                    const active = preset === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => applyPreset(item.id)}
                        aria-pressed={active}
                        className={`rounded-lg border px-3 py-2 text-[11px] font-semibold slotix-transition cursor-pointer ${
                          active
                            ? 'border-[#e07a5f]/60 bg-[#e07a5f]/15 text-[#f28c6b]'
                            : 'border-[#2e323c] bg-[#090a0d] text-[#94a3b8] hover:border-[#e07a5f]/40 hover:text-[#f8fafc]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4">
                <GlassDateRangePicker
                  value={{ from: fromDate, to: toDate }}
                  onChange={(next) => {
                    setFromDate(next.from);
                    setToDate(next.to);
                    if (!next.from && !next.to) {
                      setPreset('all');
                    } else {
                      setPreset('custom');
                    }
                  }}
                  onClear={() => setPreset('all')}
                />
              </div>

              <p className="mt-3 text-[10.5px] leading-relaxed text-[#64748b]">
                The file respects your role scope, selected facility, and active search filters.
                Columns include plate, vehicle type, facility, camera/gate, bay, entry/exit date
                and time, time-lapse, confidence, and status.
              </p>

              <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.07] pt-4">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg border border-[#2e323c] bg-[#13151b] px-3.5 py-2 text-[11px] font-medium text-[#cbd5e1] hover:border-[#e07a5f]/50 cursor-pointer"
                >
                  Cancel
                </button>
                <MorphActionButton
                  type="button"
                  variant="copper"
                  size="sm"
                  label="Download Excel"
                  actionIcon={FileCheck}
                  loadingIcon={<Download className="h-4 w-4 animate-pulse" aria-hidden="true" />}
                  holdMs={1200}
                  onAction={handleExport}
                  className="rounded-lg px-3.5 py-2"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download Excel</span>
                </MorphActionButton>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export default VehicleLogExportButton;
