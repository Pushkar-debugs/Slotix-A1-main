import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';

export interface DateRangeValue {
  /** Local date string, YYYY-MM-DD, or empty when unset. */
  from: string;
  /** Local date string, YYYY-MM-DD, or empty when unset. */
  to: string;
}

interface GlassDateRangePickerProps {
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
  /** Called when the user clicks Clear. */
  onClear?: () => void;
  /** Called when the user clicks Today. */
  onToday?: () => void;
  className?: string;
}

export const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateInput(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDateInput(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (
    date.getFullYear() !== y ||
    date.getMonth() !== m - 1 ||
    date.getDate() !== d
  ) {
    return null;
  }
  return date;
}

export function formatDateLabel(value: string): string {
  const date = parseDateInput(value);
  if (!date) return '';
  const month = MONTHS[date.getMonth()].slice(0, 3);
  return `${pad(date.getDate())} ${month} ${date.getFullYear()}`;
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function addMonths(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1);
}

export interface CalendarCell {
  key: string;
  date: Date;
  iso: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
}

export function buildMonthCells(cursor: Date, todayIso: string): CalendarCell[] {
  const first = startOfMonth(cursor);
  const gridStart = new Date(first);
  gridStart.setDate(first.getDate() - first.getDay());
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + i);
    const iso = toDateInput(date);
    cells.push({
      key: `${iso}-${i}`,
      date,
      iso,
      day: date.getDate(),
      inMonth: date.getMonth() === cursor.getMonth() && date.getFullYear() === cursor.getFullYear(),
      isToday: iso === todayIso,
    });
  }
  return cells;
}

export function getViewportPosition(
  trigger: DOMRect,
  panelWidth: number,
  panelHeight: number,
) {
  const margin = 8;
  const gap = 6;
  const width = Math.max(panelWidth, Math.min(trigger.width, window.innerWidth - margin * 2));
  const spaceBelow = window.innerHeight - trigger.bottom;
  const spaceAbove = trigger.top;
  const above = spaceBelow < panelHeight + gap && spaceAbove > spaceBelow;
  const left = Math.max(
    margin,
    Math.min(trigger.left, window.innerWidth - width - margin),
  );
  const top = above
    ? Math.max(margin, trigger.top - panelHeight - gap)
    : Math.min(
        Math.max(margin, window.innerHeight - panelHeight - margin),
        trigger.bottom + gap,
      );
  return { left, top, width, above };
}

/**
 * Dark glassmorphism date-range control. Shows compact From/To trigger pills
 * and opens a calendar in a portal with smart upward/downward placement, so it
 * never clips inside modals or overlaps action buttons.
 */
export function GlassDateRangePicker({
  value,
  onChange,
  onClear,
  onToday,
  className = '',
}: GlassDateRangePickerProps) {
  const reducedMotion = useReducedMotion();
  const today = useMemo(() => new Date(), []);
  const todayIso = toDateInput(today);
  const [open, setOpen] = useState(false);
  const [selecting, setSelecting] = useState<'from' | 'to' | null>(null);
  const [cursor, setCursor] = useState<Date>(() => {
    const anchor = parseDateInput(value.from) ?? parseDateInput(value.to) ?? today;
    return startOfMonth(anchor);
  });
  const [pos, setPos] = useState({ left: 0, top: 0, width: 330, above: false });
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPos(getViewportPosition(rect, 336, 380));
  }, []);

  useEffect(() => {
    if (!open) return;
    const anchor = parseDateInput(value.from) ?? parseDateInput(value.to) ?? new Date();
    setCursor(startOfMonth(anchor));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
      setSelecting(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        setSelecting(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const cells = useMemo(() => buildMonthCells(cursor, todayIso), [cursor, todayIso]);
  const monthLabel = `${MONTHS[cursor.getMonth()]} ${cursor.getFullYear()}`;

  const hasFrom = Boolean(value.from);
  const hasTo = Boolean(value.to);
  const anchorFrom = hasFrom ? value.from : value.to;
  const anchorTo = hasTo ? value.to : value.from;

  const pickDate = (iso: string) => {
    if (selecting === null) {
      onChange({ from: iso, to: '' });
      setSelecting('to');
      return;
    }
    if (selecting === 'from') {
      if (value.to && iso > value.to) {
        onChange({ from: value.to, to: iso });
      } else {
        onChange({ from: iso, to: value.to });
      }
      setSelecting(null);
      return;
    }
    // selecting === 'to'
    if (value.from && iso < value.from) {
      onChange({ from: iso, to: value.from });
    } else {
      onChange({ from: value.from || iso, to: iso });
    }
    setSelecting(null);
    setOpen(false);
  };

  const clearRange = () => {
    onChange({ from: '', to: '' });
    setSelecting(null);
    onClear?.();
  };

  const selectToday = () => {
    onChange({ from: todayIso, to: todayIso });
    setSelecting(null);
    setCursor(startOfMonth(today));
    onToday?.();
    setOpen(false);
  };

  const triggerBase =
    'flex h-10 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-[11px] font-medium slotix-transition cursor-pointer';
  const activeTrigger =
    'border-[#E07A5F]/55 bg-[#E07A5F]/10 text-[#f8fafc] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]';
  const idleTrigger =
    'border-white/[0.08] bg-[#090A0D]/80 text-[#94a3b8] hover:border-[#E07A5F]/40 hover:text-[#f8fafc]';

  const calendarPanel = (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panelRef}
          key="glass-date-calendar"
          data-glass-layer="true"
          initial={reducedMotion ? false : { opacity: 0, y: pos.above ? 6 : -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: pos.above ? 6 : -6, scale: 0.98 }}
          transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.22, 1, 0.36, 1] }}
          role="dialog"
          aria-label="Choose a date range"
          className="fixed z-50 overflow-hidden rounded-2xl border border-[#E07A5F]/25 bg-[#0D0F14]/92 p-3.5 text-[#f8fafc] shadow-[0_24px_60px_rgba(0,0,0,0.68)] backdrop-blur-xl"
          style={{
            left: pos.left,
            top: pos.top,
            width: pos.width,
            transformOrigin: pos.above ? 'bottom center' : 'top center',
          }}
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent"
            aria-hidden="true"
          />

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCursor((c) => addMonths(c, -1))}
                aria-label="Previous month"
                className="grid h-7 w-7 place-items-center rounded-lg border border-[#E07A5F]/20 bg-[#13151b]/80 text-[#F28C6B] transition-colors hover:border-[#E07A5F]/50 hover:bg-[#E07A5F]/15 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setCursor((c) => addMonths(c, 1))}
                aria-label="Next month"
                className="grid h-7 w-7 place-items-center rounded-lg border border-[#E07A5F]/20 bg-[#13151b]/80 text-[#F28C6B] transition-colors hover:border-[#E07A5F]/50 hover:bg-[#E07A5F]/15 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="text-[12px] font-semibold tracking-wide text-[#f8fafc]">
              {monthLabel}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={clearRange}
                className="rounded-lg px-2 py-1 text-[10.5px] font-semibold text-[#94a3b8] transition-colors hover:bg-white/[0.05] hover:text-[#f8fafc] cursor-pointer"
              >
                Clear
              </button>
              <span className="h-3 w-px bg-white/10" aria-hidden="true" />
              <button
                type="button"
                onClick={selectToday}
                className="rounded-lg px-2 py-1 text-[10.5px] font-semibold text-[#F28C6B] transition-colors hover:bg-[#E07A5F]/15 cursor-pointer"
              >
                Today
              </button>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-7 gap-1">
            {WEEKDAYS.map((day) => (
              <div
                key={day}
                className="grid h-6 place-items-center text-[9.5px] font-semibold uppercase tracking-wider text-[#64748b]"
              >
                {day}
              </div>
            ))}
          </div>

          <div className="mt-0.5 grid grid-cols-7 gap-1">
            {cells.map((cell) => {
              const isStart = cell.iso === anchorFrom && (hasFrom || hasTo);
              const isEnd = cell.iso === anchorTo && (hasFrom || hasTo) && anchorFrom !== anchorTo;
              const isEndpoint = isStart || isEnd;
              const isBetween =
                hasFrom &&
                hasTo &&
                value.from !== value.to &&
                cell.iso > value.from &&
                cell.iso < value.to;

              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => pickDate(cell.iso)}
                  aria-label={`${cell.day} ${MONTHS[cell.date.getMonth()]} ${cell.date.getFullYear()}`}
                  aria-pressed={Boolean(isEndpoint || isBetween)}
                  className={`relative h-8 w-full rounded-lg text-[11px] tabular-nums transition-colors cursor-pointer ${
                    isEndpoint
                      ? 'bg-gradient-to-r from-[#E07A5F] to-[#F28C6B] font-semibold text-[#090A0D] shadow-[0_4px_14px_-4px_rgba(224,122,95,0.7)]'
                      : isBetween
                        ? 'bg-[#E07A5F]/15 font-medium text-[#F4D5CC]'
                        : 'font-medium text-[#cbd5e1] hover:bg-white/[0.06] hover:text-[#f8fafc]'
                  } ${cell.inMonth ? '' : 'opacity-35'} ${
                    cell.isToday && !isEndpoint ? 'ring-1 ring-[#E07A5F]/70 ring-inset' : ''
                  }`}
                >
                  {cell.day}
                  {cell.isToday && !isEndpoint && (
                    <span
                      className="pointer-events-none absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#F28C6B]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-[10px] text-[#64748b]">
            <span>
              {value.from
                ? value.to
                  ? `${formatDateLabel(value.from)} → ${formatDateLabel(value.to)}`
                  : `${formatDateLabel(value.from)} → pick end date`
                : 'Pick a start date'}
            </span>
            {open && (
              <span className="text-[#F28C6B]/80">
                {selecting ? (selecting === 'to' ? 'Picking end' : 'Picking start') : 'Range set'}
              </span>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <span className="block text-[10.5px] font-medium text-[#94a3b8]">From Date</span>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => {
              setSelecting('from');
              setOpen(true);
            }}
            className={`${triggerBase} ${hasFrom || (open && selecting === 'from') ? activeTrigger : idleTrigger}`}
          >
            <span className="truncate tabular-nums">
              {hasFrom ? formatDateLabel(value.from) : 'Select date'}
            </span>
            <CalendarDays
              className={`h-3.5 w-3.5 shrink-0 ${hasFrom ? 'text-[#F28C6B]' : 'text-[#64748b]'}`}
              aria-hidden="true"
            />
          </button>
        </div>
        <div className="space-y-1">
          <span className="block text-[10.5px] font-medium text-[#94a3b8]">To Date</span>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => {
              setSelecting('to');
              setOpen(true);
            }}
            className={`${triggerBase} ${hasTo || (open && selecting === 'to') ? activeTrigger : idleTrigger}`}
          >
            <span className="truncate tabular-nums">
              {hasTo ? formatDateLabel(value.to) : 'Select date'}
            </span>
            <CalendarDays
              className={`h-3.5 w-3.5 shrink-0 ${hasTo ? 'text-[#F28C6B]' : 'text-[#64748b]'}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {typeof document !== 'undefined' ? createPortal(calendarPanel, document.body) : null}
    </div>
  );
}

export default GlassDateRangePicker;
