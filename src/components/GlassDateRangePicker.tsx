import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';

export interface DateRangeValue {
  /** Local date string, YYYY-MM-DD (or YYYY-MM-DDTHH:mm when includeTime is true), or empty when unset. */
  from: string;
  /** Local date string, YYYY-MM-DD (or YYYY-MM-DDTHH:mm when includeTime is true), or empty when unset. */
  to: string;
}

interface GlassDateRangePickerProps {
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
  /** Called when the user clicks Clear. */
  onClear?: () => void;
  /** Called when the user clicks Today. */
  onToday?: () => void;
  min?: string;
  max?: string;
  fromLabel?: string;
  toLabel?: string;
  compact?: boolean;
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

export function toTimeInput(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function toDateTimeInput(date: Date): string {
  return `${toDateInput(date)}T${toTimeInput(date)}`;
}

export function extractDatePart(value: string): string {
  const match = String(value || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

export function extractTimePart(value: string): string {
  const match = String(value || '').match(/T(\d{2}:\d{2})/);
  return match ? match[1] : '';
}

export function parseDateInput(value: string): Date | null {
  const datePart = extractDatePart(value);
  if (!datePart) return null;
  const [y, m, d] = datePart.split('-').map(Number);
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

export function formatDateTimeLabel(value: string): string {
  const dateLabel = formatDateLabel(value);
  if (!dateLabel) return '';
  const timePart = extractTimePart(value);
  return timePart ? `${dateLabel} · ${timePart}` : dateLabel;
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
  const width = Math.min(
    window.innerWidth - margin * 2,
    Math.max(panelWidth, trigger.width),
  );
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

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => pad(i));
const MINUTE_OPTIONS = Array.from({ length: 12 }, (_, i) => pad(i * 5));

function normalizeTimeValue(raw: string, fallback = '09:00'): string {
  const match = String(raw || '').trim().match(/^(\d{1,2}):(\d{1,2})$/);
  if (!match) return fallback;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return fallback;
  }
  return `${pad(h)}:${pad(m)}`;
}

interface CalendarDayGridProps {
  cells: CalendarCell[];
  anchorFrom: string;
  anchorTo: string;
  hasFrom: boolean;
  hasTo: boolean;
  minDate?: string;
  maxDate?: string;
  onSelectIso: (iso: string) => void;
}

function CalendarDayGrid({
  cells,
  anchorFrom,
  anchorTo,
  hasFrom,
  hasTo,
  minDate,
  maxDate,
  onSelectIso,
}: CalendarDayGridProps) {
  const lo = anchorFrom && anchorTo ? (anchorFrom <= anchorTo ? anchorFrom : anchorTo) : anchorFrom;
  const hi = anchorFrom && anchorTo ? (anchorFrom <= anchorTo ? anchorTo : anchorFrom) : anchorTo;

  return (
    <>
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
          const disabled =
            Boolean(minDate && cell.iso < minDate) || Boolean(maxDate && cell.iso > maxDate);
          const isStart = Boolean((hasFrom || hasTo) && lo && cell.iso === lo);
          const isEnd = Boolean((hasFrom || hasTo) && hi && cell.iso === hi && hi !== lo);
          const isEndpoint = isStart || isEnd;
          const isBetween =
            Boolean(hasFrom && hasTo && lo && hi && lo !== hi && cell.iso > lo && cell.iso < hi);

          return (
            <button
              key={cell.key}
              type="button"
              disabled={disabled}
              onClick={() => onSelectIso(cell.iso)}
              aria-label={`${cell.day} ${MONTHS[cell.date.getMonth()]} ${cell.date.getFullYear()}`}
              aria-pressed={Boolean(isEndpoint || isBetween)}
              className={`relative h-8 w-full rounded-lg text-[11px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#E07A5F]/70 ${
                disabled
                  ? 'cursor-not-allowed text-[#64748b]/40 opacity-30'
                  : isEndpoint
                    ? 'cursor-pointer bg-gradient-to-r from-[#E07A5F] to-[#F28C6B] font-semibold text-[#090A0D] shadow-[0_4px_14px_-4px_rgba(224,122,95,0.7)]'
                    : isBetween
                      ? 'cursor-pointer bg-[#E07A5F]/15 font-medium text-[#F4D5CC]'
                      : 'cursor-pointer font-medium text-[#cbd5e1] hover:bg-white/[0.06] hover:text-[#f8fafc]'
              } ${cell.inMonth || disabled ? '' : 'opacity-35'} ${
                cell.isToday && !isEndpoint && !disabled
                  ? 'ring-1 ring-[#E07A5F]/70 ring-inset'
                  : ''
              }`}
            >
              {cell.day}
              {cell.isToday && !isEndpoint && !disabled && (
                <span
                  className="pointer-events-none absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#F28C6B]"
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>
    </>
  );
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
  min,
  max,
  fromLabel = 'From Date',
  toLabel = 'To Date',
  compact = false,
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
  const [pos, setPos] = useState({ left: 0, top: 0, width: 336, above: false });
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const minDate = min ? extractDatePart(min) : undefined;
  const maxDate = max ? extractDatePart(max) : undefined;

  const place = useCallback(() => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPos(getViewportPosition(rect, 336, 388));
  }, []);

  useEffect(() => {
    if (!open) return;
    const anchor = parseDateInput(value.from) ?? parseDateInput(value.to) ?? new Date();
    setCursor(startOfMonth(anchor));
  }, [open, value.from, value.to]);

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

  const fromDatePart = extractDatePart(value.from);
  const toDatePart = extractDatePart(value.to);
  const hasFrom = Boolean(fromDatePart);
  const hasTo = Boolean(toDatePart);
  const anchorFrom = hasFrom ? fromDatePart : toDatePart;
  const anchorTo = hasTo ? toDatePart : fromDatePart;

  const pickDate = (iso: string) => {
    if (selecting === null) {
      onChange({ from: iso, to: '' });
      setSelecting('to');
      return;
    }
    if (selecting === 'from') {
      if (toDatePart && iso > toDatePart) {
        onChange({ from: toDatePart, to: iso });
      } else {
        onChange({ from: iso, to: toDatePart });
      }
      setSelecting('to');
      return;
    }
    if (fromDatePart && iso < fromDatePart) {
      onChange({ from: iso, to: fromDatePart });
    } else {
      onChange({ from: fromDatePart || iso, to: iso });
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
    if ((minDate && todayIso < minDate) || (maxDate && todayIso > maxDate)) return;
    onChange({ from: todayIso, to: todayIso });
    setSelecting(null);
    setCursor(startOfMonth(today));
    onToday?.();
    setOpen(false);
  };

  const triggerBase = compact
    ? 'flex h-8 w-full items-center justify-between gap-2 rounded-xl border px-2.5 text-left text-[11px] font-medium slotix-transition cursor-pointer focus-visible:outline-none focus-visible:border-[#E07A5F]/60'
    : 'flex h-10 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-[11px] font-medium slotix-transition cursor-pointer focus-visible:outline-none focus-visible:border-[#E07A5F]/60';
  const activeTrigger =
    'border-[#E07A5F]/55 bg-[#E07A5F]/10 text-[#f8fafc] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]';
  const idleTrigger =
    'border-[#2A2E39] bg-[#13151B]/90 text-[#cbd5e1] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] hover:border-[#E07A5F]/50 hover:text-[#f8fafc]';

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
          className="fixed z-[80] overflow-hidden rounded-2xl border border-[#E07A5F]/25 bg-[#0D0F14]/92 p-3.5 text-[#f8fafc] shadow-[0_24px_60px_rgba(0,0,0,0.68)] backdrop-blur-xl"
          style={{
            left: pos.left,
            top: pos.top,
            width: Math.max(pos.width, 336),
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
                className="grid h-7 w-7 place-items-center rounded-lg border border-[#E07A5F]/20 bg-[#13151b]/80 text-[#F28C6B] transition-colors hover:border-[#E07A5F]/50 hover:bg-[#E07A5F]/15 cursor-pointer focus-visible:outline-none"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setCursor((c) => addMonths(c, 1))}
                aria-label="Next month"
                className="grid h-7 w-7 place-items-center rounded-lg border border-[#E07A5F]/20 bg-[#13151b]/80 text-[#F28C6B] transition-colors hover:border-[#E07A5F]/50 hover:bg-[#E07A5F]/15 cursor-pointer focus-visible:outline-none"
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
                className="rounded-lg px-2 py-1 text-[10.5px] font-semibold text-[#94a3b8] transition-colors hover:bg-white/[0.05] hover:text-[#f8fafc] cursor-pointer focus-visible:outline-none"
              >
                Clear
              </button>
              <span className="h-3 w-px bg-white/10" aria-hidden="true" />
              <button
                type="button"
                onClick={selectToday}
                className="rounded-lg px-2 py-1 text-[10.5px] font-semibold text-[#F28C6B] transition-colors hover:bg-[#E07A5F]/15 cursor-pointer focus-visible:outline-none"
              >
                Today
              </button>
            </div>
          </div>

          <CalendarDayGrid
            cells={cells}
            anchorFrom={anchorFrom}
            anchorTo={anchorTo}
            hasFrom={hasFrom}
            hasTo={hasTo}
            minDate={minDate}
            maxDate={maxDate}
            onSelectIso={pickDate}
          />

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-[10px] text-[#64748b]">
            <span>
              {fromDatePart
                ? toDatePart
                  ? `${formatDateLabel(fromDatePart)} → ${formatDateLabel(toDatePart)}`
                  : `${formatDateLabel(fromDatePart)} → pick end date`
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
          {fromLabel && (
            <span className="block text-[10.5px] font-medium text-[#94a3b8]">{fromLabel}</span>
          )}
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={fromLabel || 'From date'}
            onClick={() => {
              setSelecting('from');
              setOpen(true);
            }}
            className={`${triggerBase} ${hasFrom || (open && selecting === 'from') ? activeTrigger : idleTrigger}`}
          >
            <span className="truncate tabular-nums">
              {hasFrom ? formatDateLabel(fromDatePart) : 'Select date'}
            </span>
            <CalendarDays
              className={`h-3.5 w-3.5 shrink-0 ${hasFrom ? 'text-[#F28C6B]' : 'text-[#64748b]'}`}
              aria-hidden="true"
            />
          </button>
        </div>
        <div className="space-y-1">
          {toLabel && (
            <span className="block text-[10.5px] font-medium text-[#94a3b8]">{toLabel}</span>
          )}
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={toLabel || 'To date'}
            onClick={() => {
              setSelecting('to');
              setOpen(true);
            }}
            className={`${triggerBase} ${hasTo || (open && selecting === 'to') ? activeTrigger : idleTrigger}`}
          >
            <span className="truncate tabular-nums">
              {hasTo ? formatDateLabel(toDatePart) : 'Select date'}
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

export interface GlassDatePickerProps {
  value: string;
  onChange: (next: string) => void;
  /** When true, accepts and emits `YYYY-MM-DDTHH:mm` with an integrated time bar. */
  includeTime?: boolean;
  /** Fallback HH:mm when picking a date for the first time in includeTime mode. */
  defaultTime?: string;
  min?: string;
  max?: string;
  /** Optional partner range bounds (YYYY-MM-DD or YYYY-MM-DDTHH:mm) to render copper in-range tint. */
  rangeFrom?: string;
  rangeTo?: string;
  allowClear?: boolean;
  compact?: boolean;
  disabled?: boolean;
  placeholder?: string;
  id?: string;
  'aria-label'?: string;
  className?: string;
}

/**
 * Shared dark-glass single date / date-time picker built on the exact same
 * frosted glass calendar panel, copper day pills, Today ring/dot, and viewport-aware portal.
 */
export function GlassDatePicker({
  value,
  onChange,
  includeTime = false,
  defaultTime,
  min,
  max,
  rangeFrom,
  rangeTo,
  allowClear = true,
  compact = false,
  disabled = false,
  placeholder,
  id,
  'aria-label': ariaLabel,
  className = '',
}: GlassDatePickerProps) {
  const reducedMotion = useReducedMotion();
  const today = useMemo(() => new Date(), []);
  const todayIso = toDateInput(today);
  const [open, setOpen] = useState(false);
  const [timeSection, setTimeSection] = useState<'hour' | 'minute' | null>(null);
  const datePart = extractDatePart(value);
  const timePart = extractTimePart(value) || normalizeTimeValue(defaultTime || '', toTimeInput(today));
  const [timeDraft, setTimeDraft] = useState(timePart);

  const [cursor, setCursor] = useState<Date>(() => {
    const anchor = parseDateInput(value) ?? today;
    return startOfMonth(anchor);
  });
  const [pos, setPos] = useState({ left: 0, top: 0, width: 320, above: false });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const minDate = min ? extractDatePart(min) : undefined;
  const maxDate = max ? extractDatePart(max) : undefined;

  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPos(getViewportPosition(rect, 326, includeTime ? 444 : 374));
  }, [includeTime]);

  useEffect(() => {
    if (!open) {
      setTimeSection(null);
      return;
    }
    setTimeDraft(timePart);
    const anchor = parseDateInput(value) ?? new Date();
    setCursor(startOfMonth(anchor));
  }, [open, value, timePart]);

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
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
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

  const partnerFrom = extractDatePart(rangeFrom || '');
  const partnerTo = extractDatePart(rangeTo || '');
  const anchorFrom = partnerFrom || datePart;
  const anchorTo = partnerTo || datePart;

  const commitDate = (iso: string, nextTime = timePart) => {
    if (!includeTime) {
      onChange(iso);
      setOpen(false);
      return;
    }
    onChange(`${iso}T${normalizeTimeValue(nextTime, '09:00')}`);
  };

  const commitTime = (nextHour: string, nextMinute: string) => {
    const baseDate = datePart || (minDate && todayIso < minDate ? minDate : todayIso);
    onChange(`${baseDate}T${nextHour}:${nextMinute}`);
  };

  const selectToday = () => {
    if ((minDate && todayIso < minDate) || (maxDate && todayIso > maxDate)) return;
    setCursor(startOfMonth(today));
    if (includeTime) {
      onChange(toDateTimeInput(new Date()));
    } else {
      onChange(todayIso);
      setOpen(false);
    }
  };

  const [currentHour, currentMinute] = normalizeTimeValue(timePart, '09:00').split(':');
  const displayLabel = includeTime ? formatDateTimeLabel(value) : formatDateLabel(value);
  const hasValue = Boolean(datePart);

  const panel = (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panelRef}
          key="glass-single-calendar"
          data-glass-layer="true"
          initial={reducedMotion ? false : { opacity: 0, y: pos.above ? 6 : -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: pos.above ? 6 : -6, scale: 0.98 }}
          transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.22, 1, 0.36, 1] }}
          role="dialog"
          aria-label={ariaLabel || (includeTime ? 'Choose date and time' : 'Choose date')}
          className="fixed z-[80] overflow-hidden rounded-2xl border border-[#E07A5F]/25 bg-[#0D0F14]/92 p-3.5 text-[#f8fafc] shadow-[0_24px_60px_rgba(0,0,0,0.68)] backdrop-blur-xl"
          style={{
            left: pos.left,
            top: pos.top,
            width: Math.max(pos.width, 326),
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
                className="grid h-7 w-7 place-items-center rounded-lg border border-[#E07A5F]/20 bg-[#13151b]/80 text-[#F28C6B] transition-colors hover:border-[#E07A5F]/50 hover:bg-[#E07A5F]/15 cursor-pointer focus-visible:outline-none"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setCursor((c) => addMonths(c, 1))}
                aria-label="Next month"
                className="grid h-7 w-7 place-items-center rounded-lg border border-[#E07A5F]/20 bg-[#13151b]/80 text-[#F28C6B] transition-colors hover:border-[#E07A5F]/50 hover:bg-[#E07A5F]/15 cursor-pointer focus-visible:outline-none"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="text-[12px] font-semibold tracking-wide text-[#f8fafc]">
              {monthLabel}
            </div>

            <div className="flex items-center gap-1">
              {allowClear && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onChange('');
                      setOpen(false);
                    }}
                    className="rounded-lg px-2 py-1 text-[10.5px] font-semibold text-[#94a3b8] transition-colors hover:bg-white/[0.05] hover:text-[#f8fafc] cursor-pointer focus-visible:outline-none"
                  >
                    Clear
                  </button>
                  <span className="h-3 w-px bg-white/10" aria-hidden="true" />
                </>
              )}
              <button
                type="button"
                onClick={selectToday}
                className="rounded-lg px-2 py-1 text-[10.5px] font-semibold text-[#F28C6B] transition-colors hover:bg-[#E07A5F]/15 cursor-pointer focus-visible:outline-none"
              >
                {includeTime ? 'Now' : 'Today'}
              </button>
            </div>
          </div>

          <CalendarDayGrid
            cells={cells}
            anchorFrom={anchorFrom}
            anchorTo={anchorTo}
            hasFrom={Boolean(anchorFrom)}
            hasTo={Boolean(anchorTo)}
            minDate={minDate}
            maxDate={maxDate}
            onSelectIso={(iso) => commitDate(iso)}
          />

          {includeTime && (
            <div className="mt-3 border-t border-white/[0.06] pt-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-[#94a3b8]">
                  <Clock className="h-3 w-3 text-[#F28C6B]" aria-hidden="true" />
                  Time
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Choose hour"
                    aria-pressed={timeSection === 'hour'}
                    onClick={() => setTimeSection((s) => (s === 'hour' ? null : 'hour'))}
                    className={`h-7 min-w-[36px] rounded-lg border px-2 font-mono text-[11px] tabular-nums transition-colors cursor-pointer focus-visible:outline-none ${
                      timeSection === 'hour'
                        ? 'border-[#E07A5F]/60 bg-[#E07A5F]/15 text-[#F28C6B]'
                        : 'border-[#2A2E39] bg-[#13151B] text-[#f8fafc] hover:border-[#E07A5F]/50'
                    }`}
                  >
                    {currentHour}
                  </button>
                  <span className="font-mono text-xs text-[#64748b]">:</span>
                  <button
                    type="button"
                    aria-label="Choose minute"
                    aria-pressed={timeSection === 'minute'}
                    onClick={() => setTimeSection((s) => (s === 'minute' ? null : 'minute'))}
                    className={`h-7 min-w-[36px] rounded-lg border px-2 font-mono text-[11px] tabular-nums transition-colors cursor-pointer focus-visible:outline-none ${
                      timeSection === 'minute'
                        ? 'border-[#E07A5F]/60 bg-[#E07A5F]/15 text-[#F28C6B]'
                        : 'border-[#2A2E39] bg-[#13151B] text-[#f8fafc] hover:border-[#E07A5F]/50'
                    }`}
                  >
                    {currentMinute}
                  </button>
                  <input
                    type="text"
                    value={timeDraft}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setTimeDraft(raw);
                      if (/^([01]?\d|2[0-3]):[0-5]\d$/.test(raw.trim())) {
                        const [hh, mm] = normalizeTimeValue(raw, timePart).split(':');
                        commitTime(hh, mm);
                      }
                    }}
                    onBlur={() => setTimeDraft(`${currentHour}:${currentMinute}`)}
                    placeholder="HH:mm"
                    aria-label="Type time HH:mm"
                    className="h-7 w-[58px] rounded-lg border border-[#2A2E39] bg-[#13151B] px-1.5 text-center font-mono text-[11px] text-[#f8fafc] focus:border-[#E07A5F]/60 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="h-7 rounded-lg bg-gradient-to-r from-[#E07A5F] to-[#F28C6B] px-2.5 text-[10.5px] font-semibold text-[#090A0D] shadow-[0_4px_14px_-4px_rgba(224,122,95,0.65)] hover:brightness-105 cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>

              {timeSection === 'hour' && (
                <div className="obs-scroll grid max-h-28 grid-cols-6 gap-1 overflow-y-auto rounded-xl border border-white/[0.06] bg-[#13151B]/90 p-1.5">
                  {HOUR_OPTIONS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => {
                        commitTime(h, currentMinute);
                        setTimeSection('minute');
                      }}
                      className={`rounded-md py-1 font-mono text-[10.5px] tabular-nums transition-colors cursor-pointer ${
                        h === currentHour
                          ? 'bg-gradient-to-r from-[#E07A5F] to-[#F28C6B] font-semibold text-[#090A0D]'
                          : 'text-[#cbd5e1] hover:bg-white/[0.06] hover:text-[#f8fafc]'
                      }`}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              )}

              {timeSection === 'minute' && (
                <div className="obs-scroll grid max-h-28 grid-cols-6 gap-1 overflow-y-auto rounded-xl border border-white/[0.06] bg-[#13151B]/90 p-1.5">
                  {[...MINUTE_OPTIONS, '59'].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        commitTime(currentHour, m);
                        setTimeSection(null);
                      }}
                      className={`rounded-md py-1 font-mono text-[10.5px] tabular-nums transition-colors cursor-pointer ${
                        m === currentMinute
                          ? 'bg-gradient-to-r from-[#E07A5F] to-[#F28C6B] font-semibold text-[#090A0D]'
                          : 'text-[#cbd5e1] hover:bg-white/[0.06] hover:text-[#f8fafc]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={`relative flex items-center justify-between gap-2 rounded-xl border text-left font-medium slotix-transition cursor-pointer focus-visible:outline-none focus-visible:border-[#E07A5F]/60 disabled:cursor-not-allowed disabled:opacity-45 ${
          compact ? 'h-8 px-2.5 text-[11px]' : 'h-10 px-3 text-xs'
        } ${
          hasValue || open
            ? 'border-[#E07A5F]/55 bg-[#13151B]/95 text-[#f8fafc] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
            : 'border-[#2A2E39] bg-[#13151B]/90 text-[#94a3b8] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] hover:border-[#E07A5F]/50 hover:text-[#f8fafc]'
        } ${className}`}
      >
        <span className="truncate tabular-nums">
          {displayLabel || placeholder || (includeTime ? 'Select date & time' : 'Select date')}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {allowClear && hasValue && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear date"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="grid h-4 w-4 place-items-center rounded text-[#64748b] hover:bg-white/[0.08] hover:text-[#f8fafc]"
            >
              <X className="h-3 w-3" />
            </span>
          )}
          <CalendarDays
            className={`h-3.5 w-3.5 shrink-0 ${hasValue || open ? 'text-[#F28C6B]' : 'text-[#64748b]'}`}
            aria-hidden="true"
          />
        </span>
      </button>
      {typeof document !== 'undefined' ? createPortal(panel, document.body) : null}
    </>
  );
}

export interface GlassTimePickerProps {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  compact?: boolean;
  placeholder?: string;
  id?: string;
  'aria-label'?: string;
  className?: string;
}

/**
 * Frosted dark-glass time selector (`HH:mm`), sharing the same portal, positioning,
 * and copper/titanium surface tokens as `GlassDateRangePicker`.
 */
export function GlassTimePicker({
  value,
  onChange,
  disabled = false,
  compact = false,
  placeholder = '09:00',
  id,
  'aria-label': ariaLabel,
  className = '',
}: GlassTimePickerProps) {
  const reducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => normalizeTimeValue(value, '09:00'));
  const [pos, setPos] = useState({ left: 0, top: 0, width: 224, above: false });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const normalized = normalizeTimeValue(value, '09:00');
  const [selectedHour, selectedMinute] = normalized.split(':');

  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPos(getViewportPosition(rect, 224, 290));
  }, []);

  useEffect(() => {
    if (!open) return;
    setDraft(normalized);
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, normalized, place]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const panel = (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panelRef}
          key="glass-time-popover"
          data-glass-layer="true"
          initial={reducedMotion ? false : { opacity: 0, y: pos.above ? 6 : -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: pos.above ? 6 : -6, scale: 0.98 }}
          transition={{ duration: reducedMotion ? 0 : 0.15, ease: [0.22, 1, 0.36, 1] }}
          role="dialog"
          aria-label={ariaLabel || 'Choose time'}
          className="fixed z-[80] overflow-hidden rounded-2xl border border-[#E07A5F]/25 bg-[#0D0F14]/92 p-3 text-[#f8fafc] shadow-[0_24px_60px_rgba(0,0,0,0.68)] backdrop-blur-xl"
          style={{
            left: pos.left,
            top: pos.top,
            width: Math.max(pos.width, 224),
            transformOrigin: pos.above ? 'bottom center' : 'top center',
          }}
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent"
            aria-hidden="true"
          />

          <div className="mb-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#64748b]">
            <span>Hour</span>
            <span>Min</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="obs-scroll max-h-44 space-y-0.5 overflow-y-auto pr-1">
              {HOUR_OPTIONS.map((hour) => {
                const active = hour === selectedHour;
                return (
                  <button
                    key={hour}
                    type="button"
                    onClick={() => {
                      const next = `${hour}:${selectedMinute}`;
                      setDraft(next);
                      onChange(next);
                    }}
                    className={`w-full rounded-lg py-1 font-mono text-[11px] tabular-nums transition-colors cursor-pointer focus-visible:outline-none ${
                      active
                        ? 'bg-gradient-to-r from-[#E07A5F] to-[#F28C6B] font-semibold text-[#090A0D]'
                        : 'text-[#cbd5e1] hover:bg-white/[0.06] hover:text-[#f8fafc]'
                    }`}
                  >
                    {hour}
                  </button>
                );
              })}
            </div>
            <div className="obs-scroll max-h-44 space-y-0.5 overflow-y-auto pr-1">
              {[...MINUTE_OPTIONS, '59'].map((minute) => {
                const active = minute === selectedMinute;
                return (
                  <button
                    key={minute}
                    type="button"
                    onClick={() => {
                      const next = `${selectedHour}:${minute}`;
                      setDraft(next);
                      onChange(next);
                    }}
                    className={`w-full rounded-lg py-1 font-mono text-[11px] tabular-nums transition-colors cursor-pointer focus-visible:outline-none ${
                      active
                        ? 'bg-gradient-to-r from-[#E07A5F] to-[#F28C6B] font-semibold text-[#090A0D]'
                        : 'text-[#cbd5e1] hover:bg-white/[0.06] hover:text-[#f8fafc]'
                    }`}
                  >
                    {minute}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-2.5 flex items-center gap-1.5 border-t border-white/[0.06] pt-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => {
                const raw = e.target.value;
                setDraft(raw);
                if (/^([01]?\d|2[0-3]):[0-5]\d$/.test(raw.trim())) {
                  onChange(normalizeTimeValue(raw, normalized));
                }
              }}
              onBlur={() => setDraft(normalized)}
              placeholder="HH:mm"
              aria-label="Exact time HH:mm"
              className="h-7 min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#13151B] px-2 font-mono text-[11px] text-[#f8fafc] focus:border-[#E07A5F]/60 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-7 rounded-lg bg-gradient-to-r from-[#E07A5F] to-[#F28C6B] px-2.5 text-[10.5px] font-semibold text-[#090A0D] cursor-pointer"
            >
              Done
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={`relative flex items-center justify-between gap-2 rounded-xl border border-[#2A2E39] bg-[#13151B]/90 text-left font-mono tabular-nums text-[#f8fafc] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] slotix-transition cursor-pointer hover:border-[#E07A5F]/50 focus-visible:outline-none focus-visible:border-[#E07A5F]/60 disabled:cursor-not-allowed disabled:opacity-45 ${
          compact ? 'h-8 px-2.5 text-[11px]' : 'h-10 px-3 text-xs'
        } ${open ? 'border-[#E07A5F]/60' : ''} ${className}`}
      >
        <span className="truncate">{value || placeholder}</span>
        <Clock
          className={`h-3.5 w-3.5 shrink-0 ${open ? 'text-[#F28C6B]' : 'text-[#64748b]'}`}
          aria-hidden="true"
        />
      </button>
      {typeof document !== 'undefined' ? createPortal(panel, document.body) : null}
    </>
  );
}

export default GlassDateRangePicker;
