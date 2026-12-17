import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronsRight, Loader2 } from 'lucide-react';

interface SlideToPayProps {
  /** Track label, for example "Slide to pay ₹120". */
  label: string;
  /** Called once when the thumb reaches the end of the track. */
  onConfirm: () => void;
  disabled?: boolean;
  /** True while the parent request is running. */
  busy?: boolean;
  busyLabel?: string;
  className?: string;
}

const TRACK_PAD = 4;
const THUMB_SIZE = 40;
const COMPLETE_RATIO = 0.85;

/**
 * Glass checkout track with a copper thumb. Dragging to the end confirms the
 * payment; releasing early snaps the thumb back to the start.
 */
export function SlideToPay({
  label,
  onConfirm,
  disabled = false,
  busy = false,
  busyLabel = 'Confirming payment…',
  className = '',
}: SlideToPayProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const offsetRef = useRef(0);
  const draggingRef = useRef(false);
  const processingRef = useRef(false);
  const sawBusyRef = useRef(false);
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  const getMaxOffset = useCallback(() => {
    const track = trackRef.current;
    if (!track) return 0;
    return Math.max(0, track.getBoundingClientRect().width - THUMB_SIZE - TRACK_PAD * 2);
  }, []);

  const setOffsetValue = useCallback((next: number) => {
    offsetRef.current = next;
    setOffset(next);
  }, []);

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      const max = Math.max(0, rect.width - THUMB_SIZE - TRACK_PAD * 2);
      const raw = clientX - rect.left - TRACK_PAD - THUMB_SIZE / 2;
      setOffsetValue(Math.min(max, Math.max(0, raw)));
    },
    [setOffsetValue]
  );

  const reset = useCallback(() => {
    setDragging(false);
    draggingRef.current = false;
    setProcessing(false);
    processingRef.current = false;
    sawBusyRef.current = false;
    setOffsetValue(0);
  }, [setOffsetValue]);

  const complete = useCallback(() => {
    if (processingRef.current) return;
    processingRef.current = true;
    setProcessing(true);
    setDragging(false);
    draggingRef.current = false;
    setOffsetValue(getMaxOffset());
    onConfirmRef.current();
  }, [getMaxOffset, setOffsetValue]);

  const beginDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || busy || processingRef.current) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    draggingRef.current = true;
    setDragging(true);
    updateFromClientX(event.clientX);
  };

  const handleMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClientX(event.clientX);
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const max = getMaxOffset();
    if (max > 0 && offsetRef.current >= max * COMPLETE_RATIO) {
      complete();
    } else {
      setOffsetValue(0);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || busy || processingRef.current) return;
    const max = getMaxOffset();
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = Math.min(max, offsetRef.current + max * 0.2);
      setOffsetValue(next);
      if (next >= max * COMPLETE_RATIO) complete();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      setOffsetValue(Math.max(0, offsetRef.current - max * 0.2));
    } else if (event.key === 'End') {
      event.preventDefault();
      complete();
    } else if (event.key === 'Home') {
      event.preventDefault();
      setOffsetValue(0);
    }
  };

  // Snap back if the request fails (busy returns to false while still mounted).
  useEffect(() => {
    if (!processing) return;
    if (busy) {
      sawBusyRef.current = true;
      return;
    }
    if (sawBusyRef.current) {
      reset();
      return;
    }
    const timer = window.setTimeout(() => {
      if (processingRef.current) reset();
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [processing, busy, reset]);

  // Keep the thumb inside the track when the container resizes.
  useEffect(() => {
    const onResize = () => {
      if (draggingRef.current || processingRef.current) return;
      setOffsetValue(0);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [setOffsetValue]);

  const maxOffset = getMaxOffset();
  const pct = maxOffset > 0 ? Math.round((offset / maxOffset) * 100) : 0;
  const isProcessing = processing || busy;
  const labelText = isProcessing ? busyLabel : label;

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled || busy ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(100, Math.max(0, pct))}
      aria-disabled={disabled || busy || undefined}
      onKeyDown={handleKeyDown}
      style={{ touchAction: 'none' }}
      className={`relative h-12 w-full select-none overflow-hidden rounded-xl border bg-[#090a0d] transition-[border-color,box-shadow] duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e07a5f] ${
        dragging
          ? 'border-[#f28c6b]/60 shadow-[0_0_28px_-8px_rgba(224,122,95,0.85)]'
          : 'border-[#e07a5f]/30'
      } ${disabled ? 'opacity-50' : ''} ${className}`}
    >
      {/* Copper fill that grows with the thumb */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 origin-left rounded-xl bg-[linear-gradient(90deg,rgba(224,122,95,0.10),rgba(224,122,95,0.42))]"
        style={{
          transform: `scaleX(${pct / 100})`,
          transition: dragging ? 'none' : 'transform 300ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />
      {/* Glow trail behind the thumb */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 h-8 w-20 rounded-full bg-[#e07a5f]/35 blur-xl"
        style={{
          left: TRACK_PAD,
          transform: `translateX(${offset}px) translateY(-50%)`,
          transition: dragging ? 'none' : 'transform 300ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />
      {/* Track label */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-12 text-center text-xs font-semibold tracking-wide text-[#f8fafc]"
        style={{
          opacity: dragging ? 0.4 : 1,
          transition: 'opacity 180ms ease',
        }}
      >
        {labelText}
      </span>
      {/* Copper thumb */}
      <div
        onPointerDown={beginDrag}
        onPointerMove={handleMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={() => {
          if (draggingRef.current) endDragFallback();
        }}
        className={`absolute top-1/2 z-20 grid h-10 w-10 place-items-center rounded-lg bg-[linear-gradient(135deg,#e07a5f,#f28c6b_60%,#e07a5f)] text-[#140c09] shadow-[0_8px_22px_-8px_rgba(224,122,95,0.95),inset_0_1px_0_rgba(255,255,255,0.35)] ${
          disabled ? 'cursor-not-allowed' : dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        style={{
          left: TRACK_PAD,
          transform: `translateX(${offset}px) translateY(-50%) scale(${dragging ? 1.06 : 1})`,
          transition: dragging
            ? 'none'
            : 'transform 340ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        {isProcessing ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <ChevronsRight className="h-4 w-4" strokeWidth={2.4} />
        )}
      </div>
    </div>
  );

  function endDragFallback() {
    draggingRef.current = false;
    setDragging(false);
    const max = getMaxOffset();
    if (max > 0 && offsetRef.current >= max * COMPLETE_RATIO) complete();
    else setOffsetValue(0);
  }
}
