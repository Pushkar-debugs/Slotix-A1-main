import React, { useCallback, useEffect, useRef, useState } from 'react';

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
 * Shows a copper progress sweep from 0% to 100%; releasing early resets it.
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
  const [status, setStatus] = useState<HoldStatus>('idle');
  const [progress, setProgress] = useState(0);
  const holdingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef(0);
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => stopLoop();
  }, [stopLoop]);

  const beginHold = useCallback(() => {
    if (disabled || busy || holdingRef.current || status === 'done') return;
    holdingRef.current = true;
    startRef.current = performance.now();
    setStatus('holding');
    setProgress(0);

    const step = (now: number) => {
      if (!holdingRef.current) return;
      const ratio = Math.min(1, (now - startRef.current) / holdMs);
      setProgress(Math.round(ratio * 100));
      if (ratio >= 1) {
        holdingRef.current = false;
        rafRef.current = null;
        setProgress(100);
        setStatus('done');
        onConfirmRef.current();
        return;
      }
      rafRef.current = window.requestAnimationFrame(step);
    };
    rafRef.current = window.requestAnimationFrame(step);
  }, [busy, disabled, holdMs, status]);

  const cancelHold = useCallback(() => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    stopLoop();
    setStatus('idle');
    setProgress(0);
  }, [stopLoop]);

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
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={cancelHold}
      style={{
        touchAction: 'none',
        color: isActive || status === 'done' ? '#fff7f2' : undefined,
      }}
      className={`slotix-hold-delete relative select-none overflow-hidden transition-[transform,box-shadow,border-color] duration-200 ${
        isActive
          ? 'scale-[0.97] border-[#f28c6b]/70 shadow-[0_0_0_1px_rgba(224,122,95,0.45),0_0_24px_-6px_rgba(224,122,95,0.85)]'
          : 'active:scale-[0.99]'
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 origin-left rounded-[inherit] bg-[linear-gradient(90deg,rgba(224,122,95,0.35),rgba(224,122,95,0.78)_70%,rgba(242,140,107,0.92))]"
        style={{
          transform: `scaleX(${progress / 100})`,
          transition: isActive ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          boxShadow: isActive ? '0 0 20px rgba(224, 122, 95, 0.65)' : undefined,
        }}
      />
      {isActive && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 animate-pulse rounded-[inherit] ring-1 ring-[#f28c6b]/60"
        />
      )}
      <span className="relative z-10 inline-flex items-center gap-1 whitespace-nowrap">
        {children}
        <span>{label}</span>
      </span>
    </button>
  );
}
