import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CheckCircle2, Loader2 } from 'lucide-react';

export type PaymentMorphPhase = 'idle' | 'confirming' | 'confirmed';

const MORPH_EASE = [0.22, 1, 0.36, 1] as const;

function AnimatedCheck({ reducedMotion, strokeWidth = 2.8 }: { reducedMotion: boolean; strokeWidth?: number }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <motion.path
        d="M5 12.5l4.5 4.5L19 7"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: reducedMotion ? 1 : 0 }}
        animate={{ pathLength: 1 }}
        transition={{
          duration: reducedMotion ? 0 : 0.32,
          ease: 'easeOut',
          delay: reducedMotion ? 0 : 0.08,
        }}
      />
    </svg>
  );
}

/**
 * Copper-to-emerald state-morphing confirm button:
 * idle → confirming (inline spinner) → confirmed (check draw-in).
 */
export function PaymentMorphButton({
  phase,
  idleLabel,
  confirmingLabel = 'Confirming…',
  confirmedLabel = 'Confirmed',
  disabled = false,
  onClick,
  className = '',
}: {
  phase: PaymentMorphPhase;
  idleLabel: string;
  confirmingLabel?: string;
  confirmedLabel?: string;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}) {
  const reducedMotion = useReducedMotion();
  const confirmed = phase === 'confirmed';

  return (
    <motion.button
      type="button"
      disabled={disabled || phase !== 'idle'}
      onClick={onClick}
      initial={{ backgroundColor: '#e07a5f' }}
      animate={{ backgroundColor: confirmed ? '#10b981' : '#e07a5f' }}
      transition={{ duration: reducedMotion ? 0 : 0.45, ease: MORPH_EASE }}
      className={`inline-flex min-h-[36px] min-w-[208px] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-[#140c09] shadow-[inset_0_1px_0_rgba(255,240,232,0.4)] disabled:cursor-not-allowed disabled:opacity-80 ${className}`}
    >
      <span className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
        {phase === 'idle' && (
          <>
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {idleLabel}
          </>
        )}
        {phase === 'confirming' && (
          <>
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            {confirmingLabel}
          </>
        )}
        {phase === 'confirmed' && (
          <>
            <AnimatedCheck reducedMotion={Boolean(reducedMotion)} />
            {confirmedLabel}
          </>
        )}
      </span>
    </motion.button>
  );
}

/**
 * Full-screen copper-to-emerald checkmark morph shown right before the
 * driver QR gate pass appears.
 */
export function PaymentSuccessOverlay({
  show,
  label = 'Payment verified',
}: {
  show: boolean;
  label?: string;
}) {
  const reducedMotion = useReducedMotion();

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="payment-success-morph"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          className="fixed inset-0 z-[95] flex flex-col items-center justify-center gap-4 bg-black/60 backdrop-blur-sm"
          role="status"
          aria-live="polite"
        >
          <motion.div
            initial={{ backgroundColor: '#e07a5f', scale: reducedMotion ? 1 : 0.9 }}
            animate={{ backgroundColor: '#10b981', scale: 1 }}
            transition={{ duration: reducedMotion ? 0 : 0.45, ease: MORPH_EASE }}
            className="flex h-20 w-20 items-center justify-center rounded-full border border-white/20 text-[#140c09] shadow-[inset_0_1px_0_rgba(255,240,232,0.45),0_18px_44px_-16px_rgba(16,185,129,0.65)]"
          >
            <span className="text-[#140c09]">
              <svg viewBox="0 0 24 24" className="h-10 w-10" aria-hidden="true">
                <motion.path
                  d="M5 12.5l4.5 4.5L19 7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: reducedMotion ? 1 : 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{
                    duration: reducedMotion ? 0 : 0.34,
                    ease: 'easeOut',
                    delay: reducedMotion ? 0 : 0.14,
                  }}
                />
              </svg>
            </span>
          </motion.div>
          <p className="text-xs font-semibold text-[#f8fafc]">{label}</p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default PaymentMorphButton;
