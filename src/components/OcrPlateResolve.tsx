import React, { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

const OCR_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const RESOLVE_MS = 200;

/**
 * Character-resolve lock-in for a newly arrived ANPR plate read.
 *
 * Only runs once per event id while `isNew` is true. Historical rows simply
 * render the final plate. Fixed monospace width with tabular numerals keeps
 * the badge width stable during the scramble.
 */
export function OcrPlateResolve({
  plate,
  isNew = false,
  eventId,
  className = '',
}: {
  plate: string;
  isNew?: boolean;
  eventId?: string | number;
  className?: string;
}) {
  const reducedMotion = useReducedMotion();
  const finalText = (plate || '—').toUpperCase();
  const resolvedKey = eventId !== undefined ? String(eventId) : finalText;
  const animatedRef = useRef<Set<string>>(new Set());
  const [display, setDisplay] = useState(finalText);

  useEffect(() => {
    if (!isNew || reducedMotion || animatedRef.current.has(resolvedKey)) {
      setDisplay(finalText);
      return;
    }
    animatedRef.current.add(resolvedKey);

    const chars = Array.from(finalText);
    const start = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / RESOLVE_MS);
      const locked = Math.floor(progress * chars.length);
      const next = chars
        .map((ch, index) => {
          if (index < locked || ch === ' ' || ch === '—') return ch;
          return OCR_GLYPHS[Math.floor(Math.random() * OCR_GLYPHS.length)];
        })
        .join('');
      if (progress >= 1) {
        setDisplay(finalText);
        return;
      }
      setDisplay(next);
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [finalText, isNew, reducedMotion, resolvedKey]);

  return (
    <span
      className={`inline-block whitespace-pre font-mono tabular-nums ${className}`}
      style={{ minWidth: `${Math.max(1, Array.from(finalText).length)}ch` }}
    >
      {display}
    </span>
  );
}

export default OcrPlateResolve;
