import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  CalendarCheck,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCheck,
  Filter,
  Image as ImageIcon,
  Loader2,
  MailCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Share2,
  ShieldCheck,
  Upload,
  UserCheck,
  Video,
  type LucideIcon,
} from 'lucide-react';

export type MorphButtonVariant = 'primary' | 'copper' | 'secondary' | 'ghost' | 'danger';
export type MorphButtonSize = 'sm' | 'md';

export interface MorphActionButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'onClick'> {
  /** Visible idle label. Also used to derive the default feedback icon. */
  label?: React.ReactNode;
  /** Optional custom idle content (for example an icon plus text). */
  children?: React.ReactNode;
  /** Icon shown during the success hold. */
  actionIcon?: LucideIcon;
  /** Optional custom loading icon. A small spinner is added when omitted. */
  loadingIcon?: React.ReactNode;
  variant?: MorphButtonVariant;
  size?: MorphButtonSize;
  /** How long the success icon stays visible before returning to the label. */
  holdMs?: number;
  /** Controlled loading state. Disables the button while true. */
  loading?: boolean;
  /** Controlled success pulse. Shows the action icon for holdMs. */
  success?: boolean;
  /** Async or sync action to run on click. Errors return to the label. */
  onAction?: () => void | Promise<unknown>;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
}

const DEFAULT_HOLD = 1300;

const coreType = (button: HTMLButtonElement) => (button.type || 'submit').toLowerCase();

const SIZE_CLASSES: Record<MorphButtonSize, string> = {
  sm: 'px-3 py-2 text-xs rounded-lg min-h-[36px]',
  md: 'px-4 py-2.5 text-xs rounded-xl min-h-[40px]',
};

export const MORPH_VARIANT_CLASSES: Record<MorphButtonVariant, string> = {
  primary:
    'bg-[#e07a5f] hover:bg-[#f28c6b] text-[#140c09] font-semibold disabled:bg-[#1a1e28] disabled:text-[#64748b]',
  copper:
    'bg-[#f28c6b] hover:bg-[#e07a5f] text-[#090a0d] font-bold disabled:bg-[#262932] disabled:text-[#64748b]',
  secondary:
    'bg-[#1a1e28] hover:bg-[#202430] hover:border-white/[0.13] text-[#f8fafc] border border-[#262932] font-semibold disabled:opacity-50',
  ghost:
    'bg-transparent hover:bg-[#1a1e28] text-[#94a3b8] hover:text-[#f8fafc] font-medium disabled:opacity-50',
  danger:
    'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 font-semibold disabled:opacity-50',
};

/** Picks a matching feedback icon from the action label. */
export function iconForAction(label: string): LucideIcon {
  const text = label.toLowerCase();
  if (/refresh|sync|reload/.test(text)) return Check;
  if (/download|export|csv|excel|report/.test(text)) return FileCheck;
  if (/upload|snapshot|photo|image/.test(text)) return ImageIcon;
  if (/camera|rtsp/.test(text)) return Check;
  if (/test|diagnostic|anpr/.test(text)) return CheckCircle2;
  if (/copy/.test(text)) return Copy;
  if (/invite/.test(text)) return MailCheck;
  if (/share/.test(text)) return Share2;
  if (/mail|send|submit/.test(text)) return Send;
  if (/filter/.test(text)) return Filter;
  if (/reset|clear/.test(text)) return RotateCcw;
  if (/create|add|new|manual|bulk/.test(text)) return Plus;
  if (/book|reserve/.test(text)) return CalendarCheck;
  if (/profile/.test(text)) return UserCheck;
  if (/password|security|shield/.test(text)) return ShieldCheck;
  if (/verify|check|confirm|validate/.test(text)) return Check;
  if (/file|document/.test(text)) return FileCheck;
  if (/save|update|apply|store/.test(text)) return Save;
  if (/notify/.test(text)) return MailCheck;
  if (/pricing|rules|facility|config|settings/.test(text)) return ShieldCheck;
  return Check;
}

function textFromNode(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textFromNode).filter(Boolean).join(' ');
  return '';
}

/**
 * Button with a compact Click → Icon → Label morph transition.
 * The label reserves its width so the button size never shifts during the swap.
 * Animates only opacity and transform, and swaps instantly for reduced motion.
 */
export const MorphActionButton = React.forwardRef<HTMLButtonElement, MorphActionButtonProps>(
  function MorphActionButton(
    {
      label,
      children,
      actionIcon,
      loadingIcon,
      variant = 'primary',
      size = 'md',
      holdMs = DEFAULT_HOLD,
      loading,
      success,
      onAction,
      onClick,
      disabled = false,
      className = '',
      type = 'button',
      onPointerDown,
      onPointerEnter,
      onPointerLeave,
      ...rest
    },
    ref
  ) {
    const reducedMotion = useReducedMotion();
    const idleContent = children ?? label;
    const idleText = textFromNode(label ?? children);
    const SuccessIcon = actionIcon ?? iconForAction(idleText);
    const controlled = loading !== undefined || success !== undefined;

    const [phase, setPhase] = useState<'idle' | 'loading' | 'success'>('idle');
    const [ripples, setRipples] = useState<Array<{ id: number; x: number; y: number; size: number }>>([]);
    const [hoverRings, setHoverRings] = useState<Array<{ id: number; x: number; y: number; size: number }>>([]);
    const rippleId = useRef(0);
    const hoverTimer = useRef<number | null>(null);
    const hoverDims = useRef({ x: 0, y: 0, size: 0 });
    const holdTimer = useRef<number | null>(null);
    const mountedRef = useRef(true);

    const stopHoverRings = () => {
      if (hoverTimer.current) {
        window.clearInterval(hoverTimer.current);
        hoverTimer.current = null;
      }
    };

    const spawnHoverRing = () => {
      const { x, y, size } = hoverDims.current;
      if (!size) return;
      rippleId.current += 1;
      const id = rippleId.current;
      setHoverRings((prev) => [...prev.slice(-4), { id, x, y, size }]);
    };

    const spawnRipple = (event: React.PointerEvent<HTMLButtonElement>) => {
      if (reducedMotion || disabled || loading || phase === 'loading') return;
      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX > 0 || event.clientY > 0 ? event.clientX - rect.left : rect.width / 2;
      const y = event.clientX > 0 || event.clientY > 0 ? event.clientY - rect.top : rect.height / 2;
      const size = Math.max(rect.width, rect.height) * 1.15;
      rippleId.current += 1;
      const id = rippleId.current;
      setRipples((prev) => [...prev.slice(-3), { id, x, y, size }]);
    };

    const removeRipple = (id: number) => {
      setRipples((prev) => prev.filter((ripple) => ripple.id !== id));
      setHoverRings((prev) => prev.filter((ring) => ring.id !== id));
    };

    const clearHold = () => {
      if (holdTimer.current) {
        window.clearTimeout(holdTimer.current);
        holdTimer.current = null;
      }
    };

    const startHold = () => {
      clearHold();
      holdTimer.current = window.setTimeout(() => {
        holdTimer.current = null;
        if (mountedRef.current) setPhase('idle');
      }, Math.max(0, holdMs));
    };

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
        clearHold();
        stopHoverRings();
      };
    }, []);

    useEffect(() => {
      if (disabled || loading) stopHoverRings();
    }, [disabled, loading]);

    useEffect(() => {
      if (!controlled) return;
      if (loading) {
        clearHold();
        setPhase('loading');
        return;
      }
      if (success) {
        setPhase('success');
        startHold();
        return;
      }
      setPhase((current) => (current === 'loading' ? 'idle' : current));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [controlled, loading, success, holdMs]);

    const triggerFeedback = () => {
      if (reducedMotion) {
        setPhase('success');
        startHold();
        return;
      }
      setPhase('success');
      startHold();
    };

    const handlePointerDown: React.PointerEventHandler<HTMLButtonElement> = (event) => {
      onPointerDown?.(event);
      if (event.defaultPrevented) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      spawnRipple(event);
    };

    const handlePointerEnter: React.PointerEventHandler<HTMLButtonElement> = (event) => {
      onPointerEnter?.(event);
      if (event.defaultPrevented || reducedMotion || disabled || loading) return;
      if (event.pointerType === 'touch') return;
      const rect = event.currentTarget.getBoundingClientRect();
      // Base size spans the long side so rings stay visible on wide buttons too.
      const size = Math.max(rect.width, rect.height) * 1.15;
      hoverDims.current = { x: rect.width / 2 - size / 2, y: rect.height / 2 - size / 2, size };
      stopHoverRings();
      spawnHoverRing();
      hoverTimer.current = window.setInterval(spawnHoverRing, 600);
    };

    const handlePointerLeave: React.PointerEventHandler<HTMLButtonElement> = (event) => {
      onPointerLeave?.(event);
      stopHoverRings();
    };

    const handleClick: React.MouseEventHandler<HTMLButtonElement> = (event) => {
      onClick?.(event);
      if (event.defaultPrevented || disabled) return;
      // Keyboard activations (Enter/Space) for buttons bubble a click with detail 0
      // and no pointerdown, so spawn a centered ripple here.
      if (event.detail === 0 && !reducedMotion && !loading && phase !== 'loading') {
        const rect = event.currentTarget.getBoundingClientRect();
        rippleId.current += 1;
        const id = rippleId.current;
        setRipples((prev) => [
          ...prev.slice(-3),
          { id, x: rect.width / 2, y: rect.height / 2, size: Math.max(rect.width, rect.height) * 1.15 },
        ]);
      }
      if (coreType(event.currentTarget) === 'submit') {
        const form = event.currentTarget.form;
        if (form && !form.checkValidity()) return;
      }
      if (controlled) return;
      if (onAction) {
        clearHold();
        setPhase('loading');
        Promise.resolve()
          .then(onAction)
          .then(() => {
            if (!mountedRef.current) return;
            setPhase('success');
            startHold();
          })
          .catch(() => {
            if (!mountedRef.current) return;
            setPhase('idle');
          });
        return;
      }
      triggerFeedback();
    };

    const isBusy = Boolean(loading) || phase === 'loading' || disabled;
    const showSuccess = phase === 'success';
    const showLoading = phase === 'loading' && !showSuccess;
    const refreshLabel = /refresh|sync|reload/i.test(idleText);
    const cameraLabel = /camera|rtsp/i.test(idleText);
    const testLabel = /test|diagnostic|anpr/i.test(idleText);
    const profileLabel = /profile|details/i.test(idleText);
    const defaultLoading =
      refreshLabel ? (
        <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : cameraLabel ? (
        <Video className="h-4 w-4 animate-pulse" aria-hidden="true" />
      ) : testLabel ? (
        <Activity className="h-4 w-4 animate-pulse" aria-hidden="true" />
      ) : profileLabel ? (
        <UserCheck className="h-4 w-4 animate-pulse" aria-hidden="true" />
      ) : (
        <>
          <SuccessIcon className="h-4 w-4" aria-hidden="true" />
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        </>
      );

    const motionDuration = reducedMotion ? 0 : 0.18;
    const enter = reducedMotion ? { opacity: 0 } : { opacity: 0, y: 5, scale: 0.92 };
    const exit = reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.92 };
    const transition = { duration: motionDuration, ease: [0.22, 1, 0.36, 1] as const };

    return (
      <button
        {...rest}
        ref={ref}
        type={type}
        disabled={disabled || Boolean(loading)}
        aria-busy={phase === 'loading' || Boolean(loading) || undefined}
        onPointerDown={handlePointerDown}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onClick={handleClick}
        data-hover-ripple-count={import.meta.env.DEV ? hoverRings.length : undefined}
        className={`relative isolate inline-flex items-center justify-center overflow-hidden whitespace-nowrap shrink-0 slotix-transition slotix-press cursor-pointer disabled:cursor-not-allowed ${SIZE_CLASSES[size]} ${MORPH_VARIANT_CLASSES[variant]} ${className}`}
      >
        {/* Ripple layer sits above the button fill and below the label content. */}
        <span className="pointer-events-none absolute inset-0 z-[1] overflow-hidden rounded-[inherit]">
          {hoverRings.map((ring) => (
            <motion.span
              key={`hover-${ring.id}`}
              aria-hidden="true"
              initial={reducedMotion ? false : { scale: 0.35, opacity: 0.65 }}
              animate={{ scale: 2.45, opacity: 0 }}
              transition={{ duration: 1.35, ease: [0.22, 1, 0.36, 1] }}
              onAnimationComplete={() => removeRipple(ring.id)}
              className="pointer-events-none absolute rounded-full"
              style={{
                left: ring.x,
                top: ring.y,
                width: ring.size,
                height: ring.size,
                border:
                  variant === 'primary' || variant === 'copper'
                    ? '1.5px solid rgba(255, 244, 238, 0.7)'
                    : '1.5px solid rgba(242, 140, 107, 0.75)',
                background:
                  variant === 'primary' || variant === 'copper'
                    ? 'radial-gradient(circle, rgba(255, 244, 238, 0) 55%, rgba(255, 244, 238, 0.14) 100%)'
                    : 'radial-gradient(circle, rgba(242, 140, 107, 0) 50%, rgba(242, 140, 107, 0.18) 100%)',
                boxShadow:
                  variant === 'primary' || variant === 'copper'
                    ? '0 0 12px rgba(255, 244, 238, 0.35), inset 0 0 8px rgba(255, 244, 238, 0.22)'
                    : '0 0 14px rgba(242, 140, 107, 0.45), inset 0 0 10px rgba(242, 140, 107, 0.26)',
              }}
            />
          ))}
          {ripples.map((ripple) => (
            <motion.span
              key={ripple.id}
              aria-hidden="true"
              initial={{ scale: 0, opacity: 0.55 }}
              animate={{ scale: 2.6, opacity: 0 }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              onAnimationComplete={() => removeRipple(ripple.id)}
              className="pointer-events-none absolute rounded-full"
              style={{
                left: ripple.x - ripple.size / 2,
                top: ripple.y - ripple.size / 2,
                width: ripple.size,
                height: ripple.size,
                background:
                  'radial-gradient(circle, rgba(242, 140, 107, 0.45) 0%, rgba(224, 122, 95, 0.22) 42%, rgba(224, 122, 95, 0) 70%)',
              }}
            />
          ))}
        </span>
        <span className="relative z-10 inline-grid place-items-center">
          {/* Invisible idle copy reserves the stable button width. */}
          <span
            aria-hidden="true"
            className="invisible col-start-1 row-start-1 inline-flex items-center justify-center gap-2"
          >
            {idleContent}
          </span>

          <span className="col-start-1 row-start-1 inline-flex items-center justify-center">
            <AnimatePresence mode="wait" initial={false}>
              {showSuccess ? (
                <motion.span
                  key="success"
                  initial={enter}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={exit}
                  transition={transition}
                  className="inline-flex items-center justify-center"
                >
                  <SuccessIcon className="h-4 w-4" aria-hidden="true" />
                </motion.span>
              ) : showLoading ? (
                <motion.span
                  key="loading"
                  initial={enter}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={exit}
                  transition={transition}
                  className="inline-flex items-center justify-center gap-1.5"
                >
                  {loadingIcon ?? defaultLoading}
                </motion.span>
              ) : (
                <motion.span
                  key="idle"
                  initial={enter}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={exit}
                  transition={transition}
                  className="inline-flex items-center justify-center gap-2"
                >
                  {idleContent}
                </motion.span>
              )}
            </AnimatePresence>
          </span>
        </span>
      </button>
    );
  }
);

export default MorphActionButton;
