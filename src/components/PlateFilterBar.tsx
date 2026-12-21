import React from 'react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { CalendarClock, Search, X } from 'lucide-react';
import type { PlateQueryState, PlateRangeKey } from '../lib/plateDetections';
import { VoiceSearchButton } from './SearchMotion';
import { GlassDatePicker } from './GlassDateRangePicker';

interface PlateFilterBarProps {
  value: PlateQueryState;
  onChange: (next: PlateQueryState) => void;
  resultCount?: number;
  totalCount?: number;
  /** Extra actions shown beside the result count (for example Excel export). */
  actions?: React.ReactNode;
  className?: string;
}

const RANGE_CHIPS: Array<{ key: PlateRangeKey; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'today', label: 'Today' },
  { key: '6h', label: 'Last 6h' },
  { key: '24h', label: 'Last 24h' },
];

/**
 * Search + From/To date-time filters with quick range chips for ANPR logs.
 * Shared by the Manager CCTV view, dashboard activity panel and Admin ops view.
 */
export function PlateFilterBar({
  value,
  onChange,
  resultCount,
  totalCount,
  actions,
  className = '',
}: PlateFilterBarProps) {
  const [focused, setFocused] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const reducedMotion = useReducedMotion();
  const pillGroupId = React.useId();

  const setRange = (range: PlateRangeKey) => {
    // A quick chip clears explicit From/To so the range stays predictable.
    onChange({ ...value, range, from: '', to: '' });
  };

  const hasFilters = Boolean(value.q || value.from || value.to || value.range !== 'all');

  return (
    <div
      className={`rounded-xl border border-[#262932] bg-[#13151b] p-3 space-y-2.5 ${className}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <motion.div
          animate={{
            boxShadow: focused
              ? '0 0 0 1px rgba(224,122,95,0.45), 0 0 24px -12px rgba(224,122,95,0.65)'
              : '0 0 0 1px rgba(0,0,0,0)',
          }}
          transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="relative flex min-w-[180px] flex-1 items-center gap-1.5 rounded-lg"
        >
          <div className="relative min-w-0 flex-1">
            <Search
              className={`pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 transition-colors duration-150 ${
                focused ? 'text-[#f28c6b]' : 'text-[#64748b]'
              }`}
            />
            <input
              ref={inputRef}
              type="text"
              value={value.q}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onChange={(e) => onChange({ ...value, q: e.target.value })}
              placeholder="Search plate, camera, gate, facility or bay…"
              aria-label="Search plate detections"
              className={`h-9 w-full rounded-lg border bg-[#090a0d] pl-9 pr-9 text-xs text-[#f8fafc] caret-[#e07a5f] placeholder:text-[#64748b] focus:outline-none transition-colors ${
                focused ? 'border-[#e07a5f]' : 'border-[#2e323c]'
              }`}
            />
            <AnimatePresence initial={false}>
              {value.q && (
                <motion.button
                  key="clear-plate-query"
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange({ ...value, q: '' });
                    inputRef.current?.focus();
                  }}
                  initial={reducedMotion ? false : { opacity: 0, x: 8, scale: 0.9 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 8, scale: 0.9 }}
                  transition={{ duration: reducedMotion ? 0 : 0.15, ease: [0.22, 1, 0.36, 1] }}
                  aria-label="Clear search"
                  title="Clear search"
                  className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-[#94a3b8] hover:bg-[#1a1e28] hover:text-[#f8fafc] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </motion.button>
              )}
            </AnimatePresence>
          </div>
          <VoiceSearchButton
            onResult={(text) => {
              onChange({ ...value, q: text });
              inputRef.current?.focus();
            }}
          />
        </motion.div>
        <LayoutGroup id={`plate-range-pills-${pillGroupId}`}>
          <div className="flex flex-wrap items-center gap-1">
            {RANGE_CHIPS.map((chip) => {
              const active = value.range === chip.key && !value.from && !value.to;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setRange(chip.key)}
                  aria-pressed={active}
                  className={`relative h-8 rounded-lg border px-2.5 text-[10.5px] font-semibold slotix-transition cursor-pointer ${
                    active
                      ? 'border-[#e07a5f]/60 text-[#f28c6b]'
                      : 'border-[#2e323c] bg-[#090a0d] text-[#94a3b8] hover:border-[#e07a5f]/40 hover:text-[#f8fafc]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="cctv-time-filter-pill"
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const }
                      }
                      className="pointer-events-none absolute inset-0 rounded-[7px] bg-[#e07a5f]/15"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{chip.label}</span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 text-[10px] font-medium text-[#94a3b8]">
          <CalendarClock className="h-3.5 w-3.5 text-[#e07a5f]" />
          <span>From</span>
          <GlassDatePicker
            includeTime
            compact
            defaultTime="00:00"
            value={value.from}
            rangeFrom={value.from}
            rangeTo={value.to}
            placeholder="Start date & time"
            aria-label="Filter detections from date and time"
            className="min-w-[165px]"
            onChange={(next) => onChange({ ...value, from: next, range: 'all' })}
          />
        </div>
        <div className="flex items-center gap-1.5 text-[10px] font-medium text-[#94a3b8]">
          <span>To</span>
          <GlassDatePicker
            includeTime
            compact
            defaultTime="23:59"
            value={value.to}
            rangeFrom={value.from}
            rangeTo={value.to}
            placeholder="End date & time"
            aria-label="Filter detections to date and time"
            className="min-w-[165px]"
            onChange={(next) => onChange({ ...value, to: next, range: 'all' })}
          />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {actions}
          {typeof resultCount === 'number' && (
            <span className="font-mono text-[10px] text-[#64748b]">
              {resultCount}
              {typeof totalCount === 'number' && totalCount !== resultCount ? ` / ${totalCount}` : ''}{' '}
              detections
            </span>
          )}
          {hasFilters && (
            <button
              type="button"
              onClick={() => onChange({ q: '', range: 'all', from: '', to: '' })}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#2e323c] bg-[#090a0d] px-2 text-[10px] font-semibold text-[#cbd5e1] hover:border-[#e07a5f] cursor-pointer"
            >
              <X className="h-3 w-3" /> Clear
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default PlateFilterBar;
