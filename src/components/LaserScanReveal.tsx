import React, { useEffect, useRef, useState } from 'react';
import './PlateScanMotion.css';

export interface LaserScanTrackingOptions<T extends { id: number | string }> {
  /** Current rows of the list. */
  events: T[];
  /** Changes when the list context changes (camera, filter, facility, demo mode). */
  contextKey: string;
  /** Only these new rows animate. Ineligible ids are still marked as seen. */
  isEligible?: (event: T) => boolean;
  /** True while the list loads. The first loaded snapshot seeds the baseline silently. */
  loading?: boolean;
  /** Short window after the baseline snapshot where stragglers are absorbed silently. */
  suppressMs?: number;
  /** How long a new row keeps its scan classes. */
  freshMs?: number;
}

/**
 * Tracks detection ids per list context and returns the ids that are brand new.
 * The first loaded snapshot of each context is absorbed silently, so initial
 * load, filter changes and camera switches never animate existing rows. Every
 * detection that arrives after that baseline gets the laser-scan entrance,
 * even when it arrives from the live poll, realtime updates or a resume.
 */
export function useLaserScanTracking<T extends { id: number | string }>({
  events,
  contextKey,
  isEligible,
  loading = false,
  suppressMs = 400,
  freshMs = 1800,
}: LaserScanTrackingOptions<T>): Set<string> {
  const seenRef = useRef<Set<string>>(new Set());
  const contextRef = useRef<string | null>(null);
  const seededRef = useRef(false);
  const absorbUntilRef = useRef(0);
  const timersRef = useRef<Map<string, number>>(new Map());
  const eligibleRef = useRef(isEligible);
  eligibleRef.current = isEligible;
  const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set());

  // A new context clears tracking. The next loaded snapshot becomes the
  // baseline, so rows from the previous camera or filter never scan.
  useEffect(() => {
    if (contextRef.current === contextKey) return;
    contextRef.current = contextKey;
    seenRef.current = new Set();
    seededRef.current = false;
    absorbUntilRef.current = 0;
    for (const timer of timersRef.current.values()) window.clearTimeout(timer);
    timersRef.current.clear();
    setFreshIds((prev) => (prev.size === 0 ? prev : new Set()));
  }, [contextKey]);

  useEffect(() => {
    if (loading) return;
    if (contextRef.current !== contextKey) return;

    // Seed the baseline once per context, as soon as data is loaded. It waits
    // for any duration of the fetch, so slow loads never animate old rows.
    if (!seededRef.current) {
      seededRef.current = true;
      absorbUntilRef.current = Date.now() + suppressMs;
      for (const ev of events) seenRef.current.add(String(ev.id));
      return;
    }

    const absorbing = Date.now() < absorbUntilRef.current;
    const check = eligibleRef.current;
    const incoming = absorbing
      ? []
      : events.filter(
          (ev) => !seenRef.current.has(String(ev.id)) && (!check || check(ev))
        );
    for (const ev of events) seenRef.current.add(String(ev.id));
    if (incoming.length === 0) return;
    const incomingIds = incoming.map((ev) => String(ev.id));
    setFreshIds((prev) => {
      const next = new Set(prev);
      for (const id of incomingIds) next.add(id);
      return next;
    });
    // Each row keeps its own timer, so rapid arrivals never share animation state.
    for (const id of incomingIds) {
      const existing = timersRef.current.get(id);
      if (existing !== undefined) window.clearTimeout(existing);
      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setFreshIds((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }, freshMs);
      timersRef.current.set(id, timer);
    }
  }, [events, contextKey, loading, suppressMs, freshMs]);

  useEffect(
    () => () => {
      for (const timer of timersRef.current.values()) window.clearTimeout(timer);
      timersRef.current.clear();
    },
    []
  );

  return freshIds;
}

export interface LaserScanPlateProps {
  /** True while this row is newly detected. */
  active: boolean;
  className?: string;
  children: React.ReactNode;
}

/**
 * Clipped plate-text wrapper. The copper laser beam sweeps only across its own
 * text, so badges and confidence labels beside it are never touched.
 */
export function LaserScanPlate({ active, className = '', children }: LaserScanPlateProps) {
  return (
    <span className={`relative inline-flex overflow-hidden rounded-[3px] px-0.5 ${className}`}>
      {children}
      {active && <span aria-hidden="true" className="scan-plate-beam" />}
    </span>
  );
}

export default LaserScanPlate;
