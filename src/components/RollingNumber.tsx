import React, { useEffect, useRef, useState } from 'react';
import './RollingNumber.css';

const ROLL_DURATION_MS = 340;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** One digit slot. Rolls old value out and new value in only when its char changes. */
function RollingChar({ char }: { char: string }) {
  const previousRef = useRef(char);
  const sequenceRef = useRef(0);
  const [roll, setRoll] = useState<{ from: string; to: string; id: number } | null>(null);

  useEffect(() => {
    if (previousRef.current === char) return;
    const from = previousRef.current;
    previousRef.current = char;
    if (prefersReducedMotion()) {
      setRoll(null);
      return;
    }
    sequenceRef.current += 1;
    setRoll({ from, to: char, id: sequenceRef.current });
    const timer = window.setTimeout(() => setRoll(null), ROLL_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [char]);

  return (
    <span className="rolling-digit" aria-hidden="true">
      {roll ? (
        <>
          <span key={`out-${roll.id}`} className="rolling-digit__cell rolling-digit__out">
            {roll.from}
          </span>
          <span key={`in-${roll.id}`} className="rolling-digit__cell rolling-digit__in">
            {roll.to}
          </span>
        </>
      ) : (
        <span className="rolling-digit__cell">{char}</span>
      )}
    </span>
  );
}

export interface RollingNumberProps {
  value: number;
  className?: string;
  /** Optional text formatter. Defaults to the plain rounded integer. */
  format?: (value: number) => string;
}

/**
 * Car-odometer style counter. Digits are aligned right to left, so only the
 * digits that change roll vertically. Mount shows the value with no motion.
 */
export function RollingNumber({ value, className = '', format }: RollingNumberProps) {
  const safeValue = Number.isFinite(value) ? Math.round(value) : 0;
  const text = format ? format(safeValue) : String(safeValue);
  const chars = Array.from(text);
  const total = chars.length;

  return (
    <span className={`rolling-number ${className}`}>
      <span className="sr-only">{text}</span>
      {chars.map((char, index) => (
        <RollingChar key={total - 1 - index} char={char} />
      ))}
    </span>
  );
}

export default RollingNumber;
