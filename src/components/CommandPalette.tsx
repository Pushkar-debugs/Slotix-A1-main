import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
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
  X,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { CctvEventRecord, LocationSummary } from '../types/slotix';
import { PlateBadge } from './PlateBadge';
import { CommandSheetBackdrop } from './optical/CommandSheet';
import { HighlightMatch, VoiceSearchButton } from './SearchMotion';

const RECENT_KEY = 'slotix.recent-searches';

function readRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 5)
      : [];
  } catch {
    return [];
  }
}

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
  const [focused, setFocused] = React.useState(false);
  const [liveLoading, setLiveLoading] = React.useState(false);
  const [recentSearches, setRecentSearches] = React.useState<string[]>([]);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const rowRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const confirmTimer = React.useRef<number | null>(null);
  const reducedMotion = useReducedMotion();

  const rememberSearch = React.useCallback((term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
      try {
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // Storage unavailable (private mode).
      }
      return next;
    });
  }, []);

  React.useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setConfirm(null);
    setContentReady(true);
    setFocused(true);
    setRecentSearches(readRecentSearches());
    const focus = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(focus);
  }, [open]);

  React.useEffect(
    () => () => {
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
    },
    []
  );

  React.useEffect(() => {
    if (!open || !canReadLiveData) {
      setLiveLoading(false);
      return;
    }
    let cancelled = false;
    setLiveLoading(true);
    void Promise.allSettled([
      apiRequest<{ locations: LocationSummary[] }>('/api/manager/dashboard').then((res) => {
        if (!cancelled) setLocations(res.locations ?? []);
      }),
      apiRequest<{ events: CctvEventRecord[] }>('/api/cctv-events').then((res) => {
        if (!cancelled) setPlates((res.events ?? []).filter((event) => event.plateText));
      }),
    ]).finally(() => {
      if (!cancelled) setLiveLoading(false);
    });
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

  // Pair each entry with its flat index once so rows never call indexOf during render.
  const grouped = React.useMemo(() => {
    const groups: Array<[string, Array<{ entry: PaletteEntry; index: number }>]> = [];
    filtered.forEach((entry, index) => {
      const last = groups[groups.length - 1];
      if (last && last[0] === entry.group) last[1].push({ entry, index });
      else groups.push([entry.group, [{ entry, index }]]);
    });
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
      rememberSearch(query.trim() || entry.label);
      setConfirm({ label: entry.confirmLabel, tone: entry.tone ?? 'emerald' });
      // Execute right away so navigation and actions land behind the capsule.
      entry.run();
      if (confirmTimer.current) window.clearTimeout(confirmTimer.current);
      confirmTimer.current = window.setTimeout(() => {
        confirmTimer.current = null;
        onOpenChange(false);
      }, 760);
    },
    [confirm, onOpenChange, query, rememberSearch]
  );

  const quickChips = React.useMemo(() => {
    const list: string[] = [];
    const push = (value: string) => {
      const clean = value.trim();
      if (!clean) return;
      if (list.some((item) => item.toLowerCase() === clean.toLowerCase())) return;
      list.push(clean);
    };
    recentSearches.forEach(push);
    destinations.slice(0, 5).forEach((item) => push(item.label));
    return list.slice(0, 8);
  }, [recentSearches, destinations]);

  const clearQuery = () => {
    setQuery('');
    setActiveIndex(0);
    inputRef.current?.focus();
  };

  const closePalette = React.useCallback(() => {
    if (confirmTimer.current) {
      window.clearTimeout(confirmTimer.current);
      confirmTimer.current = null;
    }
    setConfirm(null);
    onOpenChange(false);
  }, [onOpenChange]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!confirm) closePalette();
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
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          onClick={closePalette}
        >
          <button
            type="button"
            aria-label="Close command palette"
            onClick={(event) => {
              event.stopPropagation();
              closePalette();
            }}
            className="absolute inset-0 cursor-default bg-[#090a0d]/72"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            onKeyDown={handleKeyDown}
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Slotix command palette"
            className="relative w-full max-w-[600px] rounded-[22px] will-change-transform"
          >
            <CommandSheetBackdrop confirm={Boolean(confirm)} />

            <div
              className={`relative z-10 transition-opacity duration-150 ${
                contentReady && !confirm
                  ? 'opacity-100'
                  : 'pointer-events-none opacity-0'
              }`}
              aria-hidden={Boolean(confirm)}
            >
              <motion.div
                animate={{
                  boxShadow: focused
                    ? '0 0 0 1px rgba(224,122,95,0.45), 0 0 26px -10px rgba(224,122,95,0.6)'
                    : '0 0 0 1px rgba(255,255,255,0.06)',
                  backgroundColor: focused ? 'rgba(9,10,13,0.62)' : 'rgba(9,10,13,0.25)',
                }}
                transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="mx-3 mt-3 flex items-center gap-2.5 rounded-xl border border-white/[0.08] px-3"
              >
                <Search
                  className={`h-4 w-4 shrink-0 transition-colors duration-150 ${
                    focused ? 'text-[#f28c6b]' : 'text-[#94a3b8]'
                  }`}
                />
                <input
                  ref={inputRef}
                  value={query}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActiveIndex(0);
                  }}
                  placeholder="Search views, facilities or plates…"
                  aria-label="Search commands"
                  className="h-10 min-w-0 flex-1 bg-transparent text-[13px] text-[#f8fafc] caret-[#e07a5f] outline-none placeholder:text-[#64748b]"
                />
                <VoiceSearchButton
                  onResult={(text) => {
                    setQuery(text);
                    setActiveIndex(0);
                    inputRef.current?.focus();
                  }}
                />
                <div className="relative flex h-7 w-[72px] shrink-0 items-center justify-end">
                  <AnimatePresence mode="wait" initial={false}>
                    {query ? (
                      <motion.button
                        key="clear"
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={clearQuery}
                        initial={{ opacity: 0, x: 10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: 10 }}
                        transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.22, 1, 0.36, 1] }}
                        aria-label="Clear search"
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#2e323c] bg-[#090a0d] px-2 text-[10px] font-semibold text-[#cbd5e1] hover:border-[#e07a5f]/50 hover:text-[#f8fafc] cursor-pointer"
                      >
                        <X className="h-3 w-3" /> Clear
                      </motion.button>
                    ) : focused ? (
                      <motion.button
                        key="cancel"
                        type="button"
                        onClick={() => {
                          setQuery('');
                          setFocused(false);
                          inputRef.current?.blur();
                        }}
                        initial={{ opacity: 0, x: 10 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: 10 }}
                        transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.22, 1, 0.36, 1] }}
                        className="h-7 rounded-lg px-2 text-[10.5px] font-semibold text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
                      >
                        Cancel
                      </motion.button>
                    ) : (
                      <motion.kbd
                        key="esc"
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -8 }}
                        transition={{ duration: reducedMotion ? 0 : 0.14 }}
                        className="rounded border border-white/[0.09] bg-[#1a1e28]/80 px-1.5 py-0.5 font-mono text-[10px] text-[#94a3b8]"
                      >
                        ESC
                      </motion.kbd>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
              <div className="mx-4 mt-2 h-px bg-gradient-to-r from-transparent via-white/[0.1] to-transparent" aria-hidden="true" />

              <div
                role="listbox"
                aria-label="Commands"
                className="obs-scroll max-h-[min(46vh,360px)] overflow-y-auto p-2"
              >
                <AnimatePresence initial={false}>
                  {liveLoading && (
                    <motion.div
                      key="palette-skeleton"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: reducedMotion ? 0 : 0.16 }}
                      className="space-y-1.5 px-2 pb-2"
                      aria-hidden="true"
                    >
                      {[0, 1, 2].map((row) => (
                        <div key={row} className="slotix-search-skeleton h-8 rounded-lg" />
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>

                {query.trim() === '' && quickChips.length > 0 && (
                  <div className="px-2 pb-2 pt-1">
                    <div className="pb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748b]">
                      {recentSearches.length > 0 ? 'Recent & quick searches' : 'Quick searches'}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {quickChips.map((chip, chipIndex) => (
                        <motion.button
                          key={chip}
                          type="button"
                          initial={reducedMotion ? false : { opacity: 0, y: 5, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          transition={{
                            duration: reducedMotion ? 0 : 0.16,
                            delay: reducedMotion ? 0 : Math.min(chipIndex, 7) * 0.04,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          onClick={() => {
                            setQuery(chip);
                            setActiveIndex(0);
                            inputRef.current?.focus();
                          }}
                          className="rounded-full border border-[#2e323c] bg-[#090a0d] px-2.5 py-1 text-[10.5px] font-medium text-[#cbd5e1] hover:border-[#e07a5f]/50 hover:text-[#f8fafc] cursor-pointer"
                        >
                          {chip}
                        </motion.button>
                      ))}
                    </div>
                  </div>
                )}

                {filtered.length === 0 ? (
                  <div className="px-3 py-8 text-center text-[12px] text-[#64748b]">
                    No matches. Try a view name, facility code or plate.
                  </div>
                ) : (
                  <motion.div
                    key={query.trim().toLowerCase()}
                    initial={reducedMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: reducedMotion ? 0 : 0.14 }}
                  >
                  {grouped.map(([group, items]) => (
                    <div key={group} role="group" aria-label={group}>
                      <div className={GROUP_HEADING}>{group}</div>
                      <div className="space-y-0.5">
                        {items.map(({ entry, index }) => {
                          const active = index === activeIndex;
                          const Icon = entry.icon;
                          return (
                            <motion.button
                              key={`${entry.id}-${query.trim().toLowerCase()}`}
                              ref={(el) => {
                                rowRefs.current[index] = el;
                              }}
                              type="button"
                              role="option"
                              aria-selected={active}
                              onMouseEnter={() => setActiveIndex(index)}
                              onClick={() => runEntry(entry)}
                              initial={reducedMotion ? false : { opacity: 0, y: 5 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{
                                duration: reducedMotion ? 0 : 0.16,
                                delay: reducedMotion ? 0 : Math.min(index, 9) * 0.035,
                                ease: [0.22, 1, 0.36, 1],
                              }}
                              className="slotix-command-row relative flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[#cbd5e1]"
                            >
                              {active && (
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-0 rounded-lg border border-[#e07a5f]/45 bg-[linear-gradient(180deg,rgba(255,238,228,0.14),transparent_45%),linear-gradient(120deg,rgba(242,140,107,0.2),rgba(224,122,95,0.1)_55%,rgba(242,140,107,0.16))]"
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
                                <span className="truncate text-[12.5px]">
                                  <HighlightMatch text={entry.label} query={query} />
                                </span>
                                {entry.locked && (
                                  <ShieldCheck className="ml-auto h-3 w-3 shrink-0 text-[#64748b]" />
                                )}
                                {entry.hint && (
                                  <span className="ml-auto shrink-0 truncate text-[10.5px] text-[#64748b]">
                                    <HighlightMatch text={entry.hint} query={query} />
                                  </span>
                                )}
                                <ArrowRight
                                  className={`h-3 w-3 shrink-0 text-[#3a3f4b] ${
                                    entry.hint ? '' : 'ml-auto'
                                  }`}
                                />
                              </span>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  </motion.div>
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
                  className={`inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-[12.5px] font-semibold shadow-[0_12px_30px_-14px_rgba(0,0,0,0.9)] ${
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
