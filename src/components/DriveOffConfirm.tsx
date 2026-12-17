import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check } from 'lucide-react';

interface DriveOffConfirmProps {
  bookingRef: string;
  slotCode: string;
  vehicleLabel?: string;
  /** Badge heading, for example "Booking Confirmed". */
  title?: string;
  /** Small line under the badge heading. */
  subtitle?: string;
  /** Label on the action capsule before it morphs. */
  pendingLabel?: string;
  /** Fires when the car has driven off and the badge is on screen. */
  onComplete?: () => void;
}

type Phase = 'capsule' | 'morph' | 'drive' | 'badge';

const EASE = [0.22, 1, 0.36, 1] as const;
const DRIVE_EASE = [0.42, 0, 0.2, 1] as const;
const CAR_WIDTH = 116;
const CAR_HEIGHT = 52;
const STAGE_HEIGHT = 176;
const DRIVE_DISTANCE_TIME = 580;

/**
 * Booking confirmation stage: the action capsule morphs into a copper car,
 * drives forward across the lane, then settles into a confirmation badge.
 * Total run is about 1.3–1.5s. Reduced motion shows the badge at once.
 */
export function DriveOffConfirm({
  bookingRef,
  slotCode,
  vehicleLabel,
  title = 'Booking Confirmed',
  subtitle = 'Slot reserved',
  pendingLabel = 'Confirming booking…',
  onComplete,
}: DriveOffConfirmProps) {
  const reducedMotion = useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageWidth, setStageWidth] = useState(360);
  const [phase, setPhase] = useState<Phase>(() => (reducedMotion ? 'badge' : 'capsule'));
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const finishedRef = useRef(Boolean(reducedMotion));

  // Track the stage width so the car stops at the right edge of the lane.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => setStageWidth(el.getBoundingClientRect().width || 360);
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Reduced motion: skip the drive and reveal the badge right away.
  useEffect(() => {
    if (!reducedMotion) return;
    finishedRef.current = true;
    setPhase('badge');
    onCompleteRef.current?.();
  }, [reducedMotion]);

  // Capsule -> morph -> drive -> badge timeline.
  useEffect(() => {
    if (reducedMotion) return;
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => {
      timers.push(
        window.setTimeout(() => {
          if (!finishedRef.current) fn();
        }, ms)
      );
    };
    finishedRef.current = false;
    setPhase('capsule');
    later(() => setPhase('morph'), 220);
    later(() => setPhase('drive'), 470);
    later(() => {
      finishedRef.current = true;
      setPhase('badge');
      onCompleteRef.current?.();
    }, 470 + DRIVE_DISTANCE_TIME + 20);
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [reducedMotion]);

  const finishEarly = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setPhase('badge');
    onCompleteRef.current?.();
  };

  const capsuleWidth = Math.max(180, Math.min(300, stageWidth - 48));
  const driveDistance = Math.max(0, stageWidth / 2 - CAR_WIDTH / 2 - 18);
  const onLane = phase === 'capsule' || phase === 'morph';
  const driving = phase === 'drive';

  return (
    <div
      ref={stageRef}
      onClick={phase !== 'badge' ? finishEarly : undefined}
      role="status"
      aria-live="polite"
      aria-label={phase === 'badge' ? `${title}. Slot ${slotCode}. ${bookingRef}` : pendingLabel}
      style={{ height: STAGE_HEIGHT, cursor: phase !== 'badge' ? 'pointer' : 'default' }}
      className="relative mx-auto flex w-full max-w-md items-center justify-center overflow-hidden rounded-2xl border border-[#e07a5f]/25 bg-[#090a0d]"
    >
      {/* Soft copper floor glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-8 bottom-3 h-16 rounded-full bg-[#e07a5f]/10 blur-2xl"
      />

      <AnimatePresence mode="wait" initial={false}>
        {phase !== 'badge' ? (
          <motion.div
            key="drive-stage"
            exit={reducedMotion ? undefined : { opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.16, ease: EASE }}
            className="absolute inset-0"
          >
            {/* Lane line and moving dashes */}
            <div
              aria-hidden="true"
              className="absolute inset-x-4 bottom-[36px] h-px bg-white/[0.07]"
            />
            <motion.div
              aria-hidden="true"
              className="absolute bottom-[35px] left-[-16px] h-[2px] rounded-full"
              style={{
                width: stageWidth + 32,
                backgroundImage:
                  'repeating-linear-gradient(90deg, rgba(242,140,107,0.5) 0 14px, transparent 14px 28px)',
              }}
              animate={driving ? { x: [0, -28], opacity: 1 } : { x: 0, opacity: 0.35 }}
              transition={
                driving
                  ? {
                      x: { repeat: Infinity, duration: 0.34, ease: 'linear' },
                      opacity: { duration: 0.15 },
                    }
                  : { duration: 0.2 }
              }
            />

            {/* Speed lines behind the car */}
            <AnimatePresence>
              {driving && (
                <motion.div
                  key="speed-lines"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="pointer-events-none absolute inset-0"
                  aria-hidden="true"
                >
                  {[0, 1, 2].map((index) => (
                    <motion.span
                      key={index}
                      className="absolute left-4 h-[2px] rounded-full bg-gradient-to-r from-transparent to-[#f28c6b]/70"
                      style={{ top: 58 + index * 14, width: 30 + index * 14 }}
                      animate={{ x: [0, 64], opacity: [0.1, 0.8, 0.1] }}
                      transition={{
                        duration: 0.4,
                        repeat: Infinity,
                        delay: index * 0.06,
                        ease: 'linear',
                      }}
                    />
                  ))}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Car wrapper: centered at rest, slides right along the lane */}
            <div className="absolute inset-x-0 bottom-[26px] flex justify-center">
              <motion.div
                className={`relative flex items-center justify-center ${
                  onLane ? 'overflow-hidden' : 'overflow-visible'
                }`}
                style={{
                  borderWidth: 1,
                  borderStyle: 'solid',
                }}
                animate={{
                  width: phase === 'capsule' ? capsuleWidth : CAR_WIDTH,
                  height: phase === 'capsule' ? 48 : CAR_HEIGHT,
                  borderRadius: phase === 'capsule' ? 14 : 12,
                  x: phase === 'drive' ? driveDistance : 0,
                  backgroundColor: phase === 'capsule' ? 'rgba(224,122,95,0.14)' : 'rgba(224,122,95,0)',
                  borderColor: phase === 'capsule' ? 'rgba(224,122,95,0.55)' : 'rgba(224,122,95,0)',
                  boxShadow:
                    phase === 'capsule'
                      ? '0 0 30px -10px rgba(224,122,95,0.75)'
                      : '0 0 0 0 rgba(224,122,95,0)',
                }}
                transition={{
                  width: { duration: 0.26, ease: EASE },
                  height: { duration: 0.26, ease: EASE },
                  borderRadius: { duration: 0.26, ease: EASE },
                  backgroundColor: { duration: 0.26, ease: EASE },
                  borderColor: { duration: 0.26, ease: EASE },
                  boxShadow: { duration: 0.26, ease: EASE },
                  x: driving
                    ? { duration: DRIVE_DISTANCE_TIME / 1000, ease: DRIVE_EASE }
                    : { duration: 0.01 },
                }}
              >
                {/* Capsule label (fades as the car forms) */}
                <motion.div
                  className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 whitespace-nowrap text-[11px] font-semibold text-[#f8fafc]"
                  initial={false}
                  animate={{
                    opacity: phase === 'capsule' ? 1 : 0,
                    scale: phase === 'capsule' ? 1 : 0.92,
                  }}
                  transition={{ duration: 0.14, ease: EASE }}
                  aria-hidden={phase !== 'capsule' ? true : undefined}
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#f28c6b] shadow-[0_0_8px_rgba(242,140,107,0.9)]" />
                  {pendingLabel}
                </motion.div>

                {/* Copper car, facing right */}
                <motion.div
                  className="pointer-events-none absolute flex items-center justify-center"
                  style={{ width: CAR_WIDTH, height: CAR_HEIGHT }}
                  initial={false}
                  animate={{
                    opacity: phase === 'capsule' ? 0 : 1,
                    scale: phase === 'capsule' ? 0.86 : 1,
                  }}
                  transition={{
                    duration: 0.2,
                    ease: EASE,
                    delay: phase === 'capsule' ? 0 : 0.05,
                  }}
                  aria-hidden={phase === 'capsule' ? true : undefined}
                >
                  {/* Cabin and windows */}
                  <div
                    className="absolute left-[26px] top-0 h-[25px] w-[62px] border border-b-0 border-[#e07a5f]/40 bg-[linear-gradient(180deg,#1c202a,#13151b)]"
                    style={{ clipPath: 'polygon(22% 0%, 80% 0%, 100% 100%, 0% 100%)' }}
                  >
                    <span className="absolute left-[15px] top-[5px] h-[12px] w-[18px] rounded-[3px] border border-[#e07a5f]/25 bg-[#090a0d]" />
                    <span className="absolute left-[38px] top-[5px] h-[12px] w-[14px] rounded-[3px] border border-[#e07a5f]/25 bg-[#090a0d]" />
                  </div>

                  {/* Body */}
                  <div className="absolute bottom-[10px] left-0 right-0 h-[26px] rounded-[12px] border border-[#e07a5f]/45 bg-[linear-gradient(180deg,#262a35_0%,#13151b_55%,#0c0d12_100%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_8px_20px_-10px_rgba(224,122,95,0.45)]">
                    <span className="absolute left-2 right-2 top-[9px] h-[1.5px] rounded-full bg-gradient-to-r from-[#e07a5f]/15 via-[#f28c6b]/70 to-[#e07a5f]/15" />
                    {/* Slot tag on the door */}
                    <span className="absolute left-[24px] top-[3px] max-w-[72px] truncate rounded-[4px] border border-[#f28c6b]/50 bg-[#090a0d]/85 px-1.5 py-[1px] font-mono text-[8px] font-bold leading-[10px] text-[#f28c6b] shadow-[0_0_10px_-2px_rgba(224,122,95,0.8)]">
                      {slotCode}
                    </span>
                  </div>

                  {/* Headlight and beam (front, right side) */}
                  <span className="absolute right-[2px] top-[25px] h-[7px] w-[8px] rounded-full bg-[#f7c9b3] shadow-[0_0_10px_2px_rgba(242,140,107,0.9)]" />
                  <motion.span
                    className="absolute right-[-46px] top-[20px] h-[16px] w-[48px] rounded-full bg-[linear-gradient(90deg,rgba(242,140,107,0.55),rgba(242,140,107,0))] blur-[4px]"
                    animate={{ opacity: phase === 'capsule' || phase === 'morph' ? 0 : driving ? 0.95 : 0.5 }}
                    transition={{ duration: 0.18 }}
                    aria-hidden="true"
                  />
                  {/* Taillight (rear, left side) */}
                  <span className="absolute left-[1px] top-[26px] h-[6px] w-[6px] rounded-full bg-[#e07a5f] shadow-[0_0_8px_1px_rgba(224,122,95,0.85)]" />

                  {/* Spinning wheels */}
                  {[22, 76].map((left) => (
                    <motion.div
                      key={left}
                      className="absolute bottom-0 h-[18px] w-[18px] rounded-full border-2 border-[#f28c6b]/80 bg-[#090a0d] shadow-[0_0_10px_-2px_rgba(224,122,95,0.75)]"
                      style={{ left }}
                      animate={driving ? { rotate: [0, 1080] } : { rotate: 0 }}
                      transition={driving ? { duration: DRIVE_DISTANCE_TIME / 1000, ease: 'linear' } : { duration: 0 }}
                    >
                      <span className="absolute inset-[4px] rounded-full border border-[#f28c6b]/50 bg-[#13151b]" />
                      <span className="absolute left-1/2 top-[2px] h-[10px] w-[2px] -translate-x-1/2 rounded-full bg-[#f28c6b]/70" />
                      <span className="absolute left-[2px] top-1/2 h-[2px] w-[10px] -translate-y-1/2 rounded-full bg-[#f28c6b]/70" />
                    </motion.div>
                  ))}
                </motion.div>
              </motion.div>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="confirm-badge"
            initial={reducedMotion ? false : { opacity: 0, scale: 0.88, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={
              reducedMotion
                ? { duration: 0 }
                : { type: 'spring', stiffness: 420, damping: 30, mass: 0.7 }
            }
            className="relative z-10 flex w-[calc(100%-28px)] max-w-sm flex-col items-center gap-2 rounded-2xl border border-[#e07a5f]/40 bg-[linear-gradient(180deg,rgba(255,238,228,0.10),rgba(224,122,95,0.05)),#0d0f14] px-4 py-3 text-center shadow-[inset_0_1px_0_rgba(255,240,232,0.3),0_18px_44px_-22px_rgba(224,122,95,0.8)]"
          >
            <motion.span
              initial={reducedMotion ? false : { scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { delay: 0.08, type: 'spring', stiffness: 500, damping: 22 }
              }
              className="grid h-9 w-9 place-items-center rounded-full border border-[#f28c6b]/60 bg-[#e07a5f]/15 text-[#f28c6b] shadow-[0_0_22px_-4px_rgba(242,140,107,0.85)]"
              aria-hidden="true"
            >
              <Check className="h-[18px] w-[18px]" strokeWidth={2.4} />
            </motion.span>
            <div>
              <div className="text-sm font-bold tracking-tight text-[#f8fafc]">{title}</div>
              {subtitle && <div className="mt-0.5 text-[11px] text-[#94a3b8]">{subtitle}</div>}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <span className="rounded-full border border-[#e07a5f]/40 bg-[#e07a5f]/12 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#f28c6b]">
                Slot {slotCode}
              </span>
              <span className="rounded-full border border-white/[0.1] bg-[#13151b] px-2.5 py-0.5 font-mono text-[10px] text-[#cbd5e1]">
                {bookingRef}
              </span>
              {vehicleLabel && (
                <span className="rounded-full border border-white/[0.1] bg-[#13151b] px-2.5 py-0.5 font-mono text-[10px] text-[#cbd5e1]">
                  {vehicleLabel}
                </span>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default DriveOffConfirm;
