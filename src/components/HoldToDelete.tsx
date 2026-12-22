import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

interface HoldToDeleteProps {
  /** Runs only after the pointer is held for the full duration. */
  onConfirm: () => void;
  disabled?: boolean;
  busy?: boolean;
  idleLabel?: string;
  holdLabel?: string;
  busyLabel?: string;
  doneLabel?: string;
  /** Hold duration in milliseconds (default 900ms). */
  holdMs?: number;
  className?: string;
  title?: string;
  'aria-label'?: string;
  children?: React.ReactNode;
}

type HoldStatus = 'idle' | 'holding' | 'done';

/**
 * Destructive button that needs a steady hold instead of one click.
 * A crimson liquid fill sweeps left to right while holding; releasing early
 * springs it back. Works with mouse, trackpad, touch and keyboard hold.
 */
export function HoldToDelete({
  onConfirm,
  disabled = false,
  busy = false,
  idleLabel = 'Hold to delete',
  holdLabel = 'Keep holding…',
  busyLabel = 'Deleting…',
  doneLabel = 'Deleted',
  holdMs = 900,
  className = '',
  title,
  'aria-label': ariaLabel,
  children,
}: HoldToDeleteProps) {
  const reducedMotion = useReducedMotion();
  const [status, setStatus] = useState<HoldStatus>('idle');
  const [progress, setProgress] = useState(0);
  const [pulsing, setPulsing] = useState(false);
  const holdingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const startRef = useRef(0);
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopLoop();
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
        pulseTimerRef.current = null;
      }
    };
  }, [stopLoop]);

  // Fill bar is driven straight through the DOM so holding never re-renders per frame.
  const setFill = useCallback(
    (ratio: number, mode: 'hold' | 'reset' | 'idle') => {
      const fill = fillRef.current;
      if (!fill) return;
      if (mode === 'hold') {
        fill.style.transition = 'none';
        fill.style.transform = reducedMotion ? 'scaleX(1)' : `scaleX(${ratio})`;
        return;
      }
      if (mode === 'reset') {
        fill.style.transition = reducedMotion
          ? 'none'
          : 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)';
        fill.style.transform = 'scaleX(0)';
        return;
      }
      fill.style.transition = 'none';
      fill.style.transform = 'scaleX(0)';
    },
    [reducedMotion]
  );

  useEffect(() => {
    if (status !== 'idle') return;
    const fill = fillRef.current;
    if (fill && fill.style.transform !== 'scaleX(0)') setFill(0, 'reset');
  }, [status, setFill]);

  const beginHold = useCallback(() => {
    if (disabled || busy || holdingRef.current || status === 'done') return;
    holdingRef.current = true;
    startRef.current = performance.now();
    setStatus('holding');
    setProgress(0);
    setFill(0, 'hold');

    let lastPct = -1;
    const step = (now: number) => {
      if (!holdingRef.current) return;
      const ratio = Math.max(0, Math.min(1, (now - startRef.current) / holdMs));
      setFill(ratio, 'hold');
      const pct = Math.round(ratio * 100);
      if (pct !== lastPct) {
        lastPct = pct;
        setProgress(pct);
      }
      if (ratio >= 1) {
        holdingRef.current = false;
        rafRef.current = null;
        setProgress(100);
        setFill(1, 'hold');
        setStatus('done');
        if (reducedMotion) {
          onConfirmRef.current();
          return;
        }
        // Brief crimson confirmation pulse before the delete request fires.
        setPulsing(true);
        pulseTimerRef.current = window.setTimeout(() => {
          pulseTimerRef.current = null;
          setPulsing(false);
          onConfirmRef.current();
        }, 180);
        return;
      }
      rafRef.current = window.requestAnimationFrame(step);
    };
    rafRef.current = window.requestAnimationFrame(step);
  }, [busy, disabled, holdMs, setFill, status]);

  const cancelHold = useCallback(() => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    stopLoop();
    setFill(0, 'reset');
    setPulsing(false);
    setStatus('idle');
    setProgress(0);
  }, [setFill, stopLoop]);

  // After a finished hold, return to idle if the row stays on screen (for example on error).
  useEffect(() => {
    if (status !== 'done') return;
    if (busy) return;
    const timer = window.setTimeout(() => {
      setStatus('idle');
      setProgress(0);
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [status, busy]);

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // Capture so a small pointer drift or resize never cancels the hold early.
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture can fail on some touch browsers; hold still works.
    }
    beginHold();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (event.repeat) return;
    beginHold();
  };

  const handleKeyUp = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    cancelHold();
  };

  const isActive = status === 'holding';
  const pct = Math.round(progress);
  const label =
    status === 'done'
      ? doneLabel
      : isActive
        ? `${holdLabel} ${pct}%`
        : busy
          ? busyLabel
          : idleLabel;

  return (
    <button
      type="button"
      disabled={disabled || busy}
      title={title}
      aria-label={ariaLabel}
      aria-busy={busy || status === 'done'}
      onPointerDown={handlePointerDown}
      onPointerUp={cancelHold}
      onPointerCancel={cancelHold}
      onLostPointerCapture={cancelHold}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={cancelHold}
      style={{
        touchAction: 'none',
        color: isActive || status === 'done' ? '#fff7f2' : undefined,
        borderColor: isActive ? 'rgba(248, 113, 113, 0.75)' : undefined,
      }}
      className={`slotix-hold-delete relative select-none overflow-hidden transition-[transform,box-shadow,border-color] duration-150 ${
        pulsing ? 'slotix-hold-delete--pulse ' : ''
      }${
        isActive
          ? `${reducedMotion ? '' : 'scale-[0.98] '}shadow-[0_0_0_1px_rgba(239,68,68,0.35),0_0_22px_-8px_rgba(239,68,68,0.75)]`
          : pulsing
            ? 'shadow-[0_0_0_1px_rgba(239,68,68,0.55),0_0_26px_-6px_rgba(239,68,68,0.9)]'
          : reducedMotion
            ? ''
            : 'active:scale-[0.99]'
      } ${className}`}
    >
      <span
        aria-hidden="true"
        ref={fillRef}
        className="slotix-hold-delete__fill pointer-events-none absolute inset-0 z-0 origin-left rounded-[inherit]"
        style={{
          transform: 'scaleX(0)',
          transformOrigin: 'left center',
          willChange: 'transform',
        }}
      />
      {pulsing && !reducedMotion && (
        <span
          aria-hidden="true"
          className="slotix-hold-delete__pulse pointer-events-none absolute inset-0 z-[2] rounded-[inherit]"
        />
      )}
      {isActive && !reducedMotion && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1] rounded-[inherit] ring-1 ring-rose-400/50"
        />
      )}
      <span className="relative z-10 inline-flex items-center gap-1 whitespace-nowrap">
        {children}
        <span>{label}</span>
      </span>
    </button>
  );
}
