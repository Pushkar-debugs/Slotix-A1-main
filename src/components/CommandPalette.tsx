import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  ArrowUpDown,
  Building2,
  CheckCircle2,
  CornerDownLeft,
  Hash,
  RefreshCw,
  Search,
  ShieldCheck,
  Shuffle,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { CctvEventRecord, LocationSummary } from '../types/slotix';
import { PlateBadge } from './PlateBadge';
import { CommandSheetBackdrop } from './optical/CommandSheet';

export interface PaletteDestination {
  id: string;
  label: string;
  group: string;
  icon: React.ComponentType<{ className?: string }>;
  locked?: boolean;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  destinations: PaletteDestination[];
  onSelectDestination: (id: string) => void;
  onSelectFacility?: (locationId: number) => void;
  canReadLiveData?: boolean;
}

type IconType = React.ComponentType<{ className?: string }>;

interface PaletteEntry {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon?: IconType;
  locked?: boolean;
  search: string;
  run: () => void;
  confirmLabel: string;
  tone?: 'emerald' | 'copper';
}

const GROUP_HEADING =
  'px-2 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#64748b]';

/**
 * Smoked optical glass "Command Sheet" quick switcher.
 * Morphs from the top-bar keycap into a multi-row slotix palette with a
 * gliding frosted copper/blue selection highlight and quick actions.
 */
export function CommandPalette({
  open,
  onOpenChange,
  destinations,
  onSelectDestination,
  onSelectFacility,
  canReadLiveData = false,
}: CommandPaletteProps) {
  const [query, setQuery] = React.useState('');
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [locations, setLocations] = React.useState<LocationSummary[]>([]);
  const [plates, setPlates] = React.useState<CctvEventRecord[]>([]);
  const [confirm, setConfirm] = React.useState<{
    label: string;
    tone: 'emerald' | 'copper';
  } | null>(null);
  const [contentReady, setContentReady] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const rowRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const confirmTimer = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setConfirm(null);
    setContentReady(false);
    const reveal = window.setTimeout(() => setContentReady(true), 110);
    const focus = window.setTimeout(() => inputRef.current?.focus(), 70);
    return () => {
      window.clearTimeout(reveal);
      window.clearTimeout(focus);
    };
  }, [open]);

  React.useEffect(
    () => () => {
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    },
    []
  );

  React.useEffect(() => {
    if (!open || !canReadLiveData) return;
    let cancelled = false;
    void apiRequest<{ locations: LocationSummary[] }>('/api/manager/dashboard')
      .then((res) => {
        if (!cancelled) setLocations(res.locations ?? []);
      })
      .catch(() => undefined);
    void apiRequest<{ events: CctvEventRecord[] }>('/api/cctv-events')
      .then((res) => {
        if (!cancelled) setPlates((res.events ?? []).filter((event) => event.plateText));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, canReadLiveData]);

  const switchFacility = React.useMemo(() => {
    if (locations.length === 0) return null;
    let current = 0;
    try {
      current = Number(window.localStorage.getItem('slotix.active-facility') || '');
    } catch {
      current = 0;
    }
    const index = locations.findIndex((loc) => loc.id === current);
    const next = locations[(index + 1 + locations.length) % locations.length];
    return next;
  }, [locations]);

  const entries: PaletteEntry[] = React.useMemo(() => {
    const list: PaletteEntry[] = [];

    for (const item of destinations) {
      list.push({
        id: `dest-${item.id}`,
        group: item.group,
        label: item.label,
        icon: item.icon,
        locked: item.locked,
        search: `${item.group} ${item.label} ${item.id}`,
        run: () => onSelectDestination(item.id),
        confirmLabel: 'Deployed live',
        tone: 'emerald',
      });
    }

    // Quick actions available from every panel.
    list.push({
      id: 'action-refresh-telemetry',
      group: 'Quick actions',
      label: 'Refresh Telemetry',
      hint: 'Live sync',
      icon: RefreshCw,
      search: 'quick actions refresh telemetry sync reload live',
      run: () => {
        window.dispatchEvent(new CustomEvent('slotix:telemetry-sync'));
      },
      confirmLabel: 'Telemetry refreshed',
      tone: 'emerald',
    });

    if (canReadLiveData && switchFacility) {
      const target = switchFacility;
      list.push({
        id: 'action-switch-facility',
        group: 'Quick actions',
        label: 'Switch Facility',
        hint: `${target.code} · ${target.name}`,
        icon: Shuffle,
        search: `quick actions switch facility ${target.code} ${target.name}`,
        run: () => {
          onSelectFacility?.(target.id);
        },
        confirmLabel: `${target.code} active`,
        tone: 'emerald',
      });
    }

    for (const loc of locations) {
      list.push({
        id: `loc-${loc.id}`,
        group: 'Assigned facilities',
        label: loc.name,
        hint: loc.code,
        icon: Building2,
        search: `facility ${loc.code} ${loc.name}`,
        run: () => {
          onSelectFacility?.(loc.id);
          onSelectDestination('manager');
        },
        confirmLabel: `${loc.code} active`,
        tone: 'emerald',
      });
    }

    for (const event of plates.slice(0, 8)) {
      const plate = event.plateText ?? '';
      list.push({
        id: `plate-${event.id}`,
        group: 'Recent plates',
        label: plate,
        hint: event.cameraName || `Camera ${event.sourceCameraId}`,
        icon: Hash,
        search: `plate ${plate} ${event.cameraName ?? ''}`,
        run: () => {
          void navigator.clipboard?.writeText(plate).catch(() => undefined);
        },
        confirmLabel: 'Plate copied',
        tone: 'copper',
      });
    }

    return list;
  }, [destinations, locations, plates, switchFacility, onSelectDestination, onSelectFacility, canReadLiveData]);

  const filtered = React.useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return entries;
    return entries.filter((entry) => tokens.every((token) => entry.search.toLowerCase().includes(token)));
  }, [entries, query]);

  const grouped = React.useMemo(() => {
    const groups: Array<[string, PaletteEntry[]]> = [];
    for (const entry of filtered) {
      const last = groups[groups.length - 1];
      if (last && last[0] === entry.group) last[1].push(entry);
      else groups.push([entry.group, [entry]]);
    }
    return groups;
  }, [filtered]);

  React.useEffect(() => {
    if (activeIndex >= filtered.length) setActiveIndex(filtered.length ? 0 : -1);
  }, [filtered.length, activeIndex]);

  React.useEffect(() => {
    if (activeIndex < 0) return;
    rowRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const runEntry = React.useCallback(
    (entry: PaletteEntry) => {
      if (confirm) return;
      setConfirm({ label: entry.confirmLabel, tone: entry.tone ?? 'emerald' });
      // Execute right away so navigation and actions land behind the capsule.
      entry.run();
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
      confirmTimer.current = window.setTimeout(() => {
        confirmTimer.current = null;
        onOpenChange(false);
      }, 760);
    },
    [confirm, onOpenChange]
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!confirm) onOpenChange(false);
      return;
    }
    if (confirm) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filtered.length) setActiveIndex((index) => (index + 1) % filtered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filtered.length)
        setActiveIndex((index) => (index - 1 + filtered.length) % filtered.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const entry = filtered[activeIndex];
      if (entry) runEntry(entry);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[11vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
        >
          <button
            type="button"
            aria-label="Close command palette"
            onClick={() => {
              if (!confirm) onOpenChange(false);
            }}
            className="absolute inset-0 cursor-default bg-[#090a0d]/68 backdrop-blur-[4px]"
          />
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.99 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onKeyDown={handleKeyDown}
            role="dialog"
            aria-modal="true"
            aria-label="Slotix command palette"
            className="relative w-full max-w-[600px] rounded-[22px]"
          >
            <CommandSheetBackdrop confirm={Boolean(confirm)} />

            <div
              className={`relative z-10 transition-all duration-150 ${
                contentReady && !confirm
                  ? 'translate-y-0 opacity-100'
                  : 'pointer-events-none translate-y-1 opacity-0'
              }`}
              aria-hidden={Boolean(confirm)}
            >
              <div className="flex items-center gap-2.5 px-4 pt-3">
                <Search className="h-4 w-4 shrink-0 text-[#94a3b8]" />
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActiveIndex(0);
                  }}
                  placeholder="Search views, facilities or plates…"
                  aria-label="Search commands"
                  className="h-9 w-full bg-transparent text-[13px] text-[#f8fafc] outline-none placeholder:text-[#64748b]"
                />
                <kbd className="rounded border border-white/[0.09] bg-[#1a1e28]/80 px-1.5 py-0.5 font-mono text-[10px] text-[#94a3b8]">
                  ESC
                </kbd>
              </div>
              <div className="mx-4 mt-2 h-px bg-gradient-to-r from-transparent via-white/[0.1] to-transparent" aria-hidden="true" />

              <div
                role="listbox"
                aria-label="Commands"
                className="obs-scroll max-h-[min(46vh,360px)] overflow-y-auto p-2"
              >
                {filtered.length === 0 ? (
                  <div className="px-3 py-8 text-center text-[12px] text-[#64748b]">
                    No matches. Try a view name, facility code or plate.
                  </div>
                ) : (
                  grouped.map(([group, items]) => (
                    <div key={group} role="group" aria-label={group}>
                      <div className={GROUP_HEADING}>{group}</div>
                      <div className="space-y-0.5">
                        {items.map((entry) => {
                          const index = filtered.indexOf(entry);
                          const active = index === activeIndex;
                          const Icon = entry.icon;
                          return (
                            <button
                              key={entry.id}
                              ref={(el) => {
                                rowRefs.current[index] = el;
                              }}
                              type="button"
                              role="option"
                              aria-selected={active}
                              onMouseEnter={() => setActiveIndex(index)}
                              onClick={() => runEntry(entry)}
                              className="relative flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[#cbd5e1]"
                            >
                              {active && (
                                <motion.span
                                  layout
                                  layoutId="command-sheet-highlight"
                                  transition={{
                                    type: 'spring',
                                    stiffness: 520,
                                    damping: 30,
                                    mass: 0.65,
                                  }}
                                  className="absolute inset-0 rounded-lg border border-[#e07a5f]/45 bg-[linear-gradient(180deg,rgba(255,238,228,0.14),transparent_45%),linear-gradient(120deg,rgba(242,140,107,0.2),rgba(224,122,95,0.1)_55%,rgba(242,140,107,0.16))] shadow-[inset_0_1px_0_rgba(255,236,226,0.3),0_6px_18px_-10px_rgba(224,122,95,0.6)] backdrop-blur-md"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="relative z-10 flex min-w-0 flex-1 items-center gap-2.5">
                                {Icon &&
                                  (entry.id.startsWith('plate-') ? (
                                    <PlateBadge
                                      plate={entry.label}
                                      showCopy={false}
                                      size="sm"
                                    />
                                  ) : (
                                    <Icon className="h-3.5 w-3.5 shrink-0 text-[#94a3b8]" />
                                  ))}
                                <span className="truncate text-[12.5px]">{entry.label}</span>
                                {entry.locked && (
                                  <ShieldCheck className="ml-auto h-3 w-3 shrink-0 text-[#64748b]" />
                                )}
                                {entry.hint && (
                                  <span className="ml-auto shrink-0 truncate text-[10.5px] text-[#64748b]">
                                    {entry.hint}
                                  </span>
                                )}
                                <ArrowRight
                                  className={`h-3 w-3 shrink-0 text-[#3a3f4b] ${
                                    entry.hint ? '' : 'ml-auto'
                                  }`}
                                />
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="mx-4 h-px bg-gradient-to-r from-transparent via-white/[0.09] to-transparent" aria-hidden="true" />
              <div className="flex items-center justify-between px-4 py-2.5 text-[10px] text-[#64748b]">
                <span className="flex items-center gap-1.5">
                  <kbd className="inline-flex items-center gap-0.5 rounded border border-white/[0.09] bg-[#1a1e28]/80 px-1 py-0.5 font-mono">
                    <ArrowUpDown className="h-2.5 w-2.5" />
                  </kbd>
                  navigate
                  <kbd className="ml-2 inline-flex items-center rounded border border-white/[0.09] bg-[#1a1e28]/80 px-1 py-0.5 font-mono">
                    <CornerDownLeft className="h-2.5 w-2.5" />
                  </kbd>
                  open
                </span>
                <span>Slotix Ecosystem · command sheet</span>
              </div>
            </div>

            {confirm && (
              <div className="absolute inset-0 z-20 flex items-center justify-center">
                <motion.div
                  initial={{ opacity: 0, scale: 0.86 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 460, damping: 30, mass: 0.7 }}
                  className={`inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-[12.5px] font-semibold shadow-[0_12px_30px_-14px_rgba(0,0,0,0.9)] backdrop-blur-md ${
                    confirm.tone === 'emerald'
                      ? 'border-emerald-300/50 bg-emerald-400/15 text-emerald-100'
                      : 'border-[#e07a5f]/50 bg-[#e07a5f]/15 text-[#fff4ec]'
                  }`}
                >
                  <CheckCircle2
                    className={`h-4 w-4 ${
                      confirm.tone === 'emerald' ? 'text-emerald-300' : 'text-[#f28c6b]'
                    }`}
                  />
                  {confirm.label}
                </motion.div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default CommandPalette;
