import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, SkipForward } from 'lucide-react';
import { SlotixLogo } from './ui/SlotixUI';

/** Auth card rect captured just before submit so the verified card starts in place. */
export interface EntryTransitionOrigin {
  left: number;
  top: number;
  width: number;
  height: number;
}

let pendingOrigin: EntryTransitionOrigin | null = null;

export function captureEntryTransitionOrigin(element: HTMLElement | null): void {
  if (!element || typeof window === 'undefined') {
    pendingOrigin = null;
    return;
  }
  const rect = element.getBoundingClientRect();
  pendingOrigin = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

export function clearEntryTransitionOrigin(): void {
  pendingOrigin = null;
}

/** Short verified check on the front face before the 3D flip. */
const VERIFIED_HOLD_MS = 560;
/** Time for the card to flip from the verified face to the greeting face. */
const FLIP_MS = 700;
/** Greeting hold before the logo morph + glide starts. */
const WELCOME_HOLD_MS = 980;
/** Time for the greeting card to collapse into the centered brand logo. */
const LOGO_MORPH_MS = 420;
/** Centered logo size before it scales into the sidebar slot. */
const LOGO_SIZE = 112;

type EntryPhase = 'verified' | 'flip' | 'welcome' | 'glide';

interface FlightTarget {
  x: number;
  y: number;
  scale: number;
}

interface AuthEntryTransitionProps {
  name: string;
  roleLabel: string;
  /** Called when the dashboard should start its reveal (glide start). */
  onReveal?: () => void;
  /** Called when the logo reaches its slot, or when the user skips. */
  onComplete: () => void;
}

/** First visible brand mark: sidebar slot on desktop, top bar logo on small screens. */
function findBrandTarget(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const targets = Array.from(
    document.querySelectorAll<HTMLElement>('[data-slotix-brand-target]')
  );
  for (const target of targets) {
    const rect = target.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return target;
  }
  return null;
}

export function AuthEntryTransition({
  name,
  roleLabel,
  onReveal,
  onComplete,
}: AuthEntryTransitionProps) {
  const reducedMotion = useReducedMotion();
  const [phase, setPhase] = useState<EntryPhase>('verified');
  const [flight, setFlight] = useState<FlightTarget | null>(null);
  const finishedRef = useRef(false);
  const morphTimerRef = useRef<number | null>(null);

  const origin = useMemo(() => {
    if (typeof window === 'undefined' || !pendingOrigin) return { x: 0, y: 0 };
    const centerX = pendingOrigin.left + pendingOrigin.width / 2;
    const centerY = pendingOrigin.top + pendingOrigin.height / 2;
    return { x: centerX - window.innerWidth / 2, y: centerY - window.innerHeight / 2 };
  }, []);

  const finish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (morphTimerRef.current) window.clearTimeout(morphTimerRef.current);
    clearEntryTransitionOrigin();
    onReveal?.();
    onComplete();
  }, [onComplete, onReveal]);

  // Reduced motion: skip the whole sequence.
  useEffect(() => {
    if (reducedMotion) finish();
  }, [reducedMotion, finish]);

  // Verified -> 3D flip.
  useEffect(() => {
    if (reducedMotion || phase !== 'verified') return;
    const timer = window.setTimeout(() => setPhase('flip'), VERIFIED_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [phase, reducedMotion]);

  // Flip settles -> greeting hold.
  useEffect(() => {
    if (reducedMotion || phase !== 'flip') return;
    const timer = window.setTimeout(() => setPhase('welcome'), FLIP_MS);
    return () => window.clearTimeout(timer);
  }, [phase, reducedMotion]);

  const startGlide = useCallback(() => {
    if (finishedRef.current) return;
    setFlight(null);
    setPhase((current) => (current === 'glide' ? current : 'glide'));
    onReveal?.();
    if (morphTimerRef.current) window.clearTimeout(morphTimerRef.current);
    morphTimerRef.current = window.setTimeout(() => {
      const target = findBrandTarget();
      if (!target) {
        finish();
        return;
      }
      const rect = target.getBoundingClientRect();
      setFlight({
        x: rect.left + rect.width / 2 - window.innerWidth / 2,
        y: rect.top + rect.height / 2 - window.innerHeight / 2,
        scale: rect.width / LOGO_SIZE,
      });
    }, LOGO_MORPH_MS);
  }, [finish, onReveal]);

  // Greeting hold -> morph + glide.
  useEffect(() => {
    if (reducedMotion || phase !== 'welcome') return;
    const timer = window.setTimeout(() => startGlide(), WELCOME_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [phase, reducedMotion, startGlide]);

  useEffect(() => {
    return () => {
      if (morphTimerRef.current) window.clearTimeout(morphTimerRef.current);
    };
  }, []);

  // Escape skips the intro so the user is never stuck.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finish();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [finish]);

  const flipped = phase !== 'verified';
  const showGreetingFace = phase === 'flip' || phase === 'welcome';

  return (
    <div
      className="fixed inset-0 z-[100] overflow-hidden"
      role="status"
      aria-live="polite"
      aria-label={`Hello, ${name}. Opening your workspace.`}
    >
      {/* Basalt backdrop, matching the standalone sign-in surface. Fades out on glide. */}
      <motion.div
        aria-hidden="true"
        initial={false}
        animate={{ opacity: phase === 'glide' ? 0 : 1 }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        className="absolute inset-0 bg-[#090a0d]"
      >
        <div className="slotix-aurora" />
        <div className="pointer-events-none absolute -left-24 -top-1/4 h-[150%] w-56 rotate-[26deg] bg-gradient-to-b from-transparent via-[#e07a5f]/[0.09] to-transparent blur-2xl" />
        <div className="pointer-events-none absolute left-1/3 -top-1/4 h-[150%] w-40 rotate-[26deg] bg-gradient-to-b from-transparent via-[#f28c6b]/[0.06] to-transparent blur-2xl" />
        <div className="pointer-events-none absolute -right-16 -top-1/4 h-[150%] w-64 rotate-[26deg] bg-gradient-to-b from-transparent via-[#e07a5f]/[0.07] to-transparent blur-2xl" />
      </motion.div>

      {/* Subtle skip control during verification, flip and greeting. */}
      {phase !== 'glide' && (
        <button
          type="button"
          onClick={finish}
          className="absolute right-4 top-4 z-30 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#13151b]/90 px-3 py-1.5 text-[11px] font-medium text-[#cbd5e1] backdrop-blur transition-colors hover:border-[#e07a5f]/45 hover:text-[#f8fafc] cursor-pointer sm:right-6 sm:top-6"
        >
          <SkipForward className="h-3.5 w-3.5" />
          Skip intro
        </button>
      )}

      {/* Verified front face -> 3D flip to the "Hello" greeting face */}
      <AnimatePresence>
        {phase !== 'glide' && (
          <motion.div
            key="auth-entry-card-stage"
            initial={false}
            exit={{ opacity: 0, scale: 0.92, y: 4 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0 z-10 flex items-center justify-center p-4"
          >
            <motion.div
              initial={false}
              animate={{
                x: phase === 'verified' ? origin.x : 0,
                y: phase === 'verified' ? origin.y : 0,
              }}
              transition={{ type: 'spring', stiffness: 260, damping: 30, mass: 0.9 }}
              style={{ perspective: '1100px' }}
              className="w-full max-w-md"
            >
              <motion.div
                initial={false}
                animate={{ rotateY: flipped ? 180 : 0 }}
                transition={{ type: 'spring', stiffness: 165, damping: 21, mass: 0.9 }}
                style={{
                  transformStyle: 'preserve-3d',
                  WebkitTransformStyle: 'preserve-3d',
                }}
                className="relative h-[276px] w-full"
              >
                {/* Front face: verified check (continues from the auth card). */}
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/[0.07] bg-[#13151b] p-6 shadow-[0_40px_120px_-50px_rgba(0,0,0,0.95)] sm:p-7"
                  style={{
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                  }}
                >
                  <div className="pointer-events-none absolute inset-0">
                    <div className="absolute -top-20 left-1/2 h-48 w-64 -translate-x-1/2 rounded-full bg-[#e07a5f]/12 blur-3xl" />
                    <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#e07a5f]/60 to-transparent" />
                  </div>
                  <div className="relative flex flex-col items-center text-center">
                    <SlotixLogo className="h-10 w-10" />
                    <div className="relative mt-4 grid h-12 w-12 place-items-center rounded-full border border-[#e07a5f]/45 bg-[#e07a5f]/10 text-[#f28c6b] shadow-[0_0_30px_-8px_rgba(224,122,95,0.75)]">
                      <motion.span
                        aria-hidden="true"
                        className="absolute inset-0 rounded-full border border-[#f28c6b]/50"
                        initial={{ scale: 0.7, opacity: 0.85 }}
                        animate={{ scale: 1.55, opacity: 0 }}
                        transition={{ duration: 0.75, ease: 'easeOut', delay: 0.1 }}
                      />
                      <motion.span
                        initial={{ scale: 0.4, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1], delay: 0.06 }}
                        className="grid place-items-center"
                      >
                        <Check className="h-6 w-6" strokeWidth={2.6} />
                      </motion.span>
                    </div>
                    <h2 className="mt-4 text-base font-bold text-[#f8fafc]">Verified</h2>
                    <p className="mt-1 text-xs text-[#94a3b8]">
                      Signing in as{' '}
                      <span className="font-medium text-[#cbd5e1]">{name}</span>
                    </p>
                  </div>
                </div>

                {/* Back face: greeting with the squircle emblem and copper glow. */}
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center overflow-hidden rounded-2xl border border-[#e07a5f]/25 bg-[#13151b] p-6 shadow-[0_40px_120px_-50px_rgba(0,0,0,0.95),0_0_60px_-24px_rgba(224,122,95,0.55)] sm:p-7"
                  style={{
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    transform: 'rotateY(180deg)',
                  }}
                >
                  <div className="pointer-events-none absolute inset-0">
                    <div className="absolute -top-16 left-1/2 h-48 w-64 -translate-x-1/2 rounded-full bg-[#e07a5f]/16 blur-3xl" />
                    <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#f28c6b]/70 to-transparent" />
                  </div>
                  <motion.div
                    initial={false}
                    animate={{ opacity: showGreetingFace ? 1 : 0.4, scale: showGreetingFace ? 1 : 0.97 }}
                    transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
                    className="relative flex flex-col items-center text-center"
                  >
                    <div className="relative">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute left-1/2 top-1/2 h-32 w-32 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#e07a5f]/25 blur-3xl"
                      />
                      <SlotixLogo className="relative h-16 w-16 shadow-[0_0_36px_-8px_rgba(224,122,95,0.85)]" />
                    </div>
                    <div className="mt-4 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#f28c6b]">
                      Slotix Ecosystem
                    </div>
                    <h2 className="mt-2 text-2xl font-bold leading-tight tracking-tight text-[#f8fafc]">
                      Hello, <span className="text-[#f28c6b]">{name}</span>
                    </h2>
                    <p className="mt-1.5 text-xs text-[#94a3b8]">
                      {roleLabel} workspace · Opening your dashboard…
                    </p>
                    <div className="mt-4 h-1 w-40 overflow-hidden rounded-full bg-white/[0.06]">
                      <motion.div
                        className="h-full rounded-full bg-[linear-gradient(90deg,#e07a5f,#f28c6b)] shadow-[0_0_14px_rgba(224,122,95,0.6)]"
                        initial={{ width: '8%' }}
                        animate={{ width: showGreetingFace ? '100%' : '8%' }}
                        transition={{
                          duration: (FLIP_MS + WELCOME_HOLD_MS) / 1000,
                          ease: 'linear',
                        }}
                      />
                    </div>
                  </motion.div>
                </div>
              </motion.div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Centered logo that morphs out of the greeting card and glides to the brand slot. */}
      {phase === 'glide' && (
        <motion.div
          key="entry-flying-logo"
          initial={{ opacity: 0, scale: 0.58 }}
          animate={
            flight
              ? { opacity: 1, x: flight.x, y: flight.y, scale: flight.scale }
              : { opacity: 1, x: 0, y: 0, scale: 1 }
          }
          transition={
            flight
              ? { type: 'spring', stiffness: 200, damping: 25, mass: 0.85 }
              : { duration: LOGO_MORPH_MS / 1000, ease: [0.16, 1, 0.3, 1] }
          }
          onAnimationComplete={() => {
            if (flight) finish();
          }}
          className="pointer-events-none absolute left-1/2 top-1/2 z-20"
          style={{
            width: LOGO_SIZE,
            height: LOGO_SIZE,
            marginLeft: -LOGO_SIZE / 2,
            marginTop: -LOGO_SIZE / 2,
          }}
        >
          <div
            aria-hidden="true"
            className="absolute -inset-5 rounded-[2.4rem] bg-[#e07a5f]/25 blur-2xl"
          />
          <SlotixLogo className="relative h-full w-full" />
        </motion.div>
      )}
    </div>
  );
}
