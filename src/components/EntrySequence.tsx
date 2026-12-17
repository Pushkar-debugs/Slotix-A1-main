import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  LayoutGrid,
  ScanLine,
  ShieldCheck,
  SkipForward,
  Zap,
} from 'lucide-react';
import { AuthModal } from './AuthModal';
import { SlotixLogo } from './ui/SlotixUI';

type EntryStage = 'landing' | 'drive' | 'auth';

/** Total time the drive-in scene plays before the sign-in card appears. */
const DRIVE_SEQUENCE_MS = 3300;

function DriveInScene({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onDone, DRIVE_SEQUENCE_MS);
    return () => window.clearTimeout(timer);
  }, [onDone]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.28 }}
      className="relative mx-auto flex min-h-screen w-full max-w-5xl flex-col items-center justify-center px-4 py-10 sm:px-6"
    >
      <div className="mb-5 flex items-center gap-2.5">
        <SlotixLogo className="h-9 w-9" />
        <span className="text-sm font-bold tracking-tight text-[#f8fafc]">
          Slotix <span className="text-[#e07a5f]">Ecosystem</span>
        </span>
      </div>

      <div className="relative w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c0d11] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_40px_120px_-60px_rgba(224,122,95,0.55)]">
        {/* Upper copper sheen */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#e07a5f]/70 to-transparent" />
        <div className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[70%] -translate-x-1/2 rounded-full bg-[#e07a5f]/10 blur-3xl" />

        <svg
          viewBox="0 0 640 340"
          className="block h-auto w-full"
          role="img"
          aria-label="Car drives into a Slotix parking bay"
        >
          <defs>
            <linearGradient id="slotix-bay-fill" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#e07a5f" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#13151b" stopOpacity="0.4" />
            </linearGradient>
            <linearGradient id="slotix-car-body" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#f28c6b" />
              <stop offset="55%" stopColor="#e07a5f" />
              <stop offset="100%" stopColor="#b85a42" />
            </linearGradient>
            <radialGradient id="slotix-floor-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#e07a5f" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#090a0d" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Floor */}
          <rect x="0" y="0" width="640" height="340" fill="#090a0d" />
          <ellipse cx="320" cy="230" rx="320" ry="140" fill="url(#slotix-floor-glow)" />
          <g stroke="#ffffff" strokeOpacity="0.04">
            {[60, 120, 180, 240, 300].map((y) => (
              <line key={y} x1="0" y1={y} x2="640" y2={y} />
            ))}
            {[80, 160, 240, 320, 400, 480, 560].map((x) => (
              <line key={x} x1={x} y1="0" x2={x} y2="340" />
            ))}
          </g>

          {/* Inactive bays on the upper row */}
          {[350, 440, 530].map((x, i) => (
            <g key={x} opacity="0.5">
              <rect
                x={x}
                y="76"
                width="78"
                height="86"
                rx="10"
                fill="#13151b"
                stroke="#ffffff"
                strokeOpacity="0.07"
              />
              <text
                x={x + 39}
                y="122"
                textAnchor="middle"
                fill="#64748b"
                fontSize="10"
                fontFamily="ui-monospace, monospace"
              >
                B-{9 + i}
              </text>
            </g>
          ))}

          {/* Entry lane */}
          <rect x="0" y="190" width="640" height="96" fill="#0b0d12" />
          <line x1="0" y1="190" x2="640" y2="190" stroke="#ffffff" strokeOpacity="0.06" />
          <line
            x1="0"
            y1="286"
            x2="640"
            y2="286"
            stroke="#e07a5f"
            strokeOpacity="0.18"
            strokeDasharray="16 14"
          />

          {/* ANPR gate */}
          <g>
            <rect x="112" y="150" width="10" height="110" rx="4" fill="#1a1e28" stroke="#ffffff" strokeOpacity="0.1" />
            <rect x="102" y="142" width="30" height="14" rx="5" fill="#13151b" stroke="#e07a5f" strokeOpacity="0.5" />
            <circle cx="117" cy="149" r="2.4" fill="#f28c6b" />
            <motion.rect
              x="122"
              y="184"
              width="86"
              height="6"
              rx="3"
              fill="#e07a5f"
              style={{ transformBox: 'fill-box', transformOrigin: 'left center' }}
              initial={{ rotate: 0 }}
              animate={{ rotate: -62 }}
              transition={{ delay: 0.55, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            />
            <motion.rect
              x="117"
              y="150"
              width="3"
              height="100"
              fill="#f28c6b"
              fillOpacity="0.35"
              initial={{ opacity: 0, scaleY: 0.2 }}
              animate={{ opacity: [0, 0.9, 0], scaleY: [0.2, 1, 0.2] }}
              transition={{ delay: 0.25, duration: 0.7, ease: 'easeInOut' }}
              style={{ transformBox: 'fill-box', transformOrigin: 'top center' }}
            />
          </g>

          {/* Highlighted parking bay */}
          <motion.g
            initial={{ opacity: 0.55 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1.4, duration: 0.5 }}
          >
            <rect
              x="410"
              y="188"
              width="204"
              height="100"
              rx="14"
              fill="url(#slotix-bay-fill)"
              stroke="#e07a5f"
              strokeOpacity="0.65"
              strokeWidth="1.5"
            />
            <rect
              x="420"
              y="198"
              width="184"
              height="80"
              rx="10"
              fill="none"
              stroke="#f28c6b"
              strokeOpacity="0.28"
              strokeDasharray="8 8"
            />
            <text
              x="610"
              y="180"
              textAnchor="end"
              fill="#f28c6b"
              fontSize="11"
              fontFamily="ui-monospace, monospace"
              letterSpacing="1.5"
            >
              BAY B-12
            </text>
          </motion.g>

          {/* Bay scan sweep once the car parks */}
          <motion.rect
            x="416"
            y="196"
            width="192"
            height="4"
            rx="2"
            fill="#f28c6b"
            fillOpacity="0.75"
            initial={{ opacity: 0, y: 0 }}
            animate={{ opacity: [0, 0.9, 0.9, 0], y: [0, 72, 72, 0] }}
            transition={{ delay: 2.0, duration: 0.9, ease: 'easeInOut' }}
          />

          {/* Car driving in along the lane into the bay */}
          <motion.g
            initial={{ x: -190, y: 0 }}
            animate={{ x: 446, y: 0 }}
            transition={{ duration: 2.15, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* Speed streaks behind the car */}
            <g stroke="#f28c6b" strokeOpacity="0.35" strokeLinecap="round">
              <motion.line
                x1="-34"
                y1="234"
                x2="-14"
                y2="234"
                strokeWidth="2"
                animate={{ opacity: [0.1, 0.7, 0.1], x: [8, -8, 8] }}
                transition={{ duration: 0.7, repeat: Infinity, ease: 'easeInOut' }}
              />
              <motion.line
                x1="-40"
                y1="248"
                x2="-12"
                y2="248"
                strokeWidth="2"
                animate={{ opacity: [0.6, 0.15, 0.6], x: [10, -6, 10] }}
                transition={{ duration: 0.55, repeat: Infinity, ease: 'easeInOut' }}
              />
              <motion.line
                x1="-30"
                y1="262"
                x2="-10"
                y2="262"
                strokeWidth="2"
                animate={{ opacity: [0.15, 0.6, 0.15], x: [6, -10, 6] }}
                transition={{ duration: 0.8, repeat: Infinity, ease: 'easeInOut' }}
              />
            </g>
            {/* Shadow */}
            <ellipse cx="66" cy="270" rx="60" ry="7" fill="#000000" fillOpacity="0.55" />
            {/* Rear body + roof (rear is on the left) */}
            <path
              d="M6 244 Q6 228 24 226 L46 226 L58 206 Q62 200 74 200 L92 200 Q104 200 110 212 L117 226 L122 230 Q128 234 128 242 L128 252 Q128 260 120 260 L14 260 Q6 260 6 252 Z"
              fill="url(#slotix-car-body)"
            />
            {/* Cabin glass: raked windshield on the right (front) */}
            <path d="M52 226 L62 208 Q65 204 73 204 L90 204 Q98 204 103 214 L107 226 Z" fill="#141821" />
            <path d="M56 224 L64 210 Q66 207 72 207 L79 207 L79 224 Z" fill="#0c0d11" opacity="0.65" />
            <path d="M83 207 L90 207 Q95 207 99 215 L102 224 L83 224 Z" fill="#0c0d11" opacity="0.65" />
            {/* Front headlight (right) + amber indicator */}
            <rect x="115" y="235" width="11" height="9" rx="4" fill="#fef3c7" />
            <rect x="116" y="246" width="7" height="5" rx="2.5" fill="#f28c6b" />
            {/* Rear tail lamp (left) */}
            <rect x="5" y="238" width="8" height="8" rx="3" fill="#fb7185" />
            {/* Wheels */}
            <circle cx="34" cy="260" r="11" fill="#090a0d" stroke="#64748b" strokeWidth="3" />
            <circle cx="102" cy="260" r="11" fill="#090a0d" stroke="#64748b" strokeWidth="3" />
            {/* Front plate */}
            <rect x="64" y="241" width="36" height="11" rx="3" fill="#090a0d" stroke="#e07a5f" strokeOpacity="0.5" />
            <text
              x="82"
              y="249.5"
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="6.5"
              fontFamily="ui-monospace, monospace"
              letterSpacing="0.5"
            >
              SLX 4821
            </text>
          </motion.g>
        </svg>

        {/* Parked confirmation capsule */}
        <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4">
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ delay: 2.4, duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="flex items-center gap-2 rounded-full border border-emerald-400/35 bg-[#0b1310]/90 px-3.5 py-1.5 text-[11px] font-semibold text-emerald-300 shadow-[0_12px_40px_-18px_rgba(16,185,129,0.8)] backdrop-blur-sm"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Bay B-12 locked
            <span className="text-emerald-200/60">·</span>
            <ScanLine className="h-3.5 w-3.5 text-[#f28c6b]" />
            ANPR scan confirmed
          </motion.div>
        </div>
      </div>

      <p className="mt-4 text-center text-xs text-[#94a3b8]">
        Opening your sign-in panel...
      </p>
    </motion.div>
  );
}

function LandingScreen({
  onEnter,
  onSkip,
}: {
  onEnter: () => void;
  onSkip: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="relative mx-auto flex min-h-screen w-full max-w-5xl flex-col items-center justify-center px-4 py-12 sm:px-6"
    >
      {/* Subtle upper copper radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[60vh] bg-[radial-gradient(60%_60%_at_50%_0%,rgba(224,122,95,0.16),transparent_70%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 h-px w-[68%] -translate-x-1/2 bg-gradient-to-r from-transparent via-[#e07a5f]/60 to-transparent"
      />

      <div className="relative flex flex-col items-center text-center">
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.05, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="relative"
        >
          <div className="absolute -inset-4 rounded-[2rem] bg-[#e07a5f]/15 blur-2xl" aria-hidden="true" />
          <SlotixLogo className="relative h-16 w-16 sm:h-20 sm:w-20" />
        </motion.div>

        <div className="mt-5 flex items-center gap-2 text-sm font-bold tracking-tight text-[#f8fafc]">
          Slotix <span className="text-[#e07a5f]">Ecosystem</span>
        </div>

        <span className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/[0.08] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#f28c6b]">
          <ShieldCheck className="h-3 w-3" />
          ANPR · Live bays · Instant operations
        </span>

        <h1 className="mt-5 max-w-2xl text-3xl font-bold leading-[1.1] tracking-tight text-[#f8fafc] sm:text-4xl lg:text-5xl">
          Every bay, plate and gate in one calm control room.
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-relaxed text-[#94a3b8]">
          Read plates at the gate, watch bay occupancy update live, and book or run parking
          operations without leaving the same screen.
        </p>

        <div className="mt-9 flex w-full max-w-sm flex-col items-center gap-3">
          <button
            type="button"
            onClick={onEnter}
            className="group inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl border border-[#f28c6b]/50 bg-[linear-gradient(135deg,#e07a5f,#f28c6b_60%,#e07a5f)] px-6 py-3 text-sm font-semibold text-[#140c09] shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_18px_50px_-18px_rgba(224,122,95,0.8)] transition-transform duration-200 hover:brightness-110 active:scale-[0.985] cursor-pointer"
          >
            Enter the Slotix Ecosystem
            <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
          </button>
          <button
            type="button"
            onClick={onSkip}
            className="text-xs font-medium text-[#94a3b8] underline-offset-4 transition-colors hover:text-[#f8fafc] hover:underline cursor-pointer"
          >
            Sign In directly
          </button>
        </div>
      </div>

      <div className="relative mt-12 grid w-full max-w-3xl gap-3 sm:grid-cols-3">
        {[
          {
            icon: Camera,
            title: 'ANPR camera intelligence',
            note: 'Plate reads at the gate with confidence, linked to every session.',
          },
          {
            icon: LayoutGrid,
            title: 'Live bay occupancy',
            note: 'See open, held and parked bays update as they happen.',
          },
          {
            icon: Zap,
            title: 'Instant booking & operations',
            note: 'Reserve a slot or manage a facility from one workspace.',
          },
        ].map((item, index) => (
          <motion.div
            key={item.title}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 + index * 0.07, duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="relative overflow-hidden rounded-2xl border border-white/[0.07] bg-[#13151b] p-4 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
          >
            <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#e07a5f]/50 to-transparent" />
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#e07a5f]/30 bg-[#e07a5f]/10 text-[#f28c6b]">
              <item.icon className="h-4 w-4" />
            </span>
            <div className="mt-3 text-[12.5px] font-semibold text-[#f8fafc]">{item.title}</div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#94a3b8]">{item.note}</p>
          </motion.div>
        ))}
      </div>

      <p className="relative mt-8 text-[10.5px] uppercase tracking-[0.16em] text-[#64748b]">
        Basalt · Brushed titanium · Copper
      </p>
    </motion.div>
  );
}

export function EntrySequence({ authError }: { authError: string | null }) {
  const [stage, setStage] = useState<EntryStage>('landing');
  const reducedMotion = useReducedMotion();

  const goAuth = useCallback(() => setStage('auth'), []);
  const handleEnter = useCallback(() => {
    if (reducedMotion) {
      setStage('auth');
      return;
    }
    setStage('drive');
  }, [reducedMotion]);

  return (
    <div className="relative isolate min-h-screen overflow-hidden bg-[#090a0d] text-[#f8fafc]">
      <div className="slotix-aurora" aria-hidden="true" />
      {authError && (
        <div className="fixed inset-x-0 top-0 z-[60] border-b border-rose-500/35 bg-rose-500/10 px-4 py-2 text-center text-xs text-rose-200">
          {authError}
        </div>
      )}

      <AnimatePresence mode="wait" initial={false}>
        {stage === 'landing' && (
          <LandingScreen key="landing" onEnter={handleEnter} onSkip={goAuth} />
        )}
        {stage === 'drive' && <DriveInScene key="drive" onDone={goAuth} />}
        {stage === 'auth' && (
          <motion.div
            key="auth"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3 }}
            className="min-h-screen"
          >
            <AuthModal standalone onClose={() => undefined} />
          </motion.div>
        )}
      </AnimatePresence>

      {stage === 'drive' && (
        <button
          type="button"
          onClick={goAuth}
          className="fixed right-4 top-4 z-[70] inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#13151b]/90 px-3 py-1.5 text-[11px] font-medium text-[#cbd5e1] backdrop-blur transition-colors hover:border-[#e07a5f]/45 hover:text-[#f8fafc] cursor-pointer sm:right-6 sm:top-6"
        >
          <SkipForward className="h-3.5 w-3.5" />
          Skip animation
        </button>
      )}
    </div>
  );
}
