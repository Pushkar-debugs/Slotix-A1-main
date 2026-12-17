import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  LayoutGrid,
  LifeBuoy,
  Mail,
  ScanLine,
  ShieldCheck,
  SkipForward,
  Users,
  Zap,
} from 'lucide-react';
import { AuthModal } from './AuthModal';
import { SlotixLogo } from './ui/SlotixUI';
import { LandingTopNav } from './LandingTopNav';
import { ScrollProgressCar } from './ScrollProgressCar';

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

          {/* Car driving in along the lane into BAY B-12. Front (bonnet, raked
              windshield, headlight and bumper) is on the right and leads the
              left-to-right travel, so the nose never points backward. */}
          <motion.g
            initial={{ x: -200 }}
            animate={{ x: 452 }}
            transition={{ duration: 2.15, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* Speed streaks behind the car (fade once parked) */}
            <motion.g
              stroke="#f28c6b"
              strokeOpacity="0.35"
              strokeLinecap="round"
              animate={{ opacity: [1, 1, 0] }}
              transition={{ times: [0, 0.82, 1], duration: 2.15 }}
            >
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
            </motion.g>
            {/* Shadow */}
            <ellipse cx="70" cy="270" rx="66" ry="7" fill="#000000" fillOpacity="0.55" />
            {/* Body: rear hatch on the left, long bonnet and nose on the right */}
            <path
              d="M8 252 Q3 250 3 242 L5 236 Q7 230 15 228 L36 226 L52 206 Q56 200 66 200 L88 200 Q98 200 104 208 L116 228 L128 230 Q134 231 136 238 L136 248 Q136 258 126 258 L14 258 Q8 258 8 252 Z"
              fill="url(#slotix-car-body)"
            />
            {/* Roof highlight */}
            <path
              d="M62 202 L88 202"
              stroke="#fbd5c8"
              strokeOpacity="0.45"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            {/* Glasshouse: rear glass left, raked windshield facing right */}
            <path
              d="M40 226 L54 207 Q58 202 66 202 L88 202 Q96 202 101 209 L112 226 Z"
              fill="#141821"
            />
            <path
              d="M46 224 L57 208 Q60 204 66 204 L72 204 L72 224 Z"
              fill="#0c0d11"
              opacity="0.7"
            />
            <path
              d="M78 204 L88 204 Q94 204 98 210 L106 224 L78 224 Z"
              fill="#0c0d11"
              opacity="0.7"
            />
            <path
              d="M90 206 L103 223"
              stroke="#e2e8f0"
              strokeOpacity="0.22"
              strokeWidth="2"
              strokeLinecap="round"
            />
            {/* Door seam + handle */}
            <path
              d="M74 226 L74 256"
              stroke="#000000"
              strokeOpacity="0.2"
              strokeWidth="1"
            />
            <rect x="78" y="232" width="9" height="2.5" rx="1.25" fill="#090a0d" fillOpacity="0.55" />
            {/* Side mirror */}
            <path
              d="M106 220 L114 219 Q117 219 117 222 L116 225 L106 225 Z"
              fill="#e07a5f"
              stroke="#b85a42"
              strokeWidth="0.6"
            />
            {/* Front headlight + amber indicator (right/front) */}
            <rect x="123" y="233" width="13" height="8" rx="4" fill="#fef3c7" />
            <rect x="127" y="242" width="8" height="4" rx="2" fill="#f28c6b" />
            <path d="M137 236 L146 232 L146 246 L137 242 Z" fill="#fef3c7" fillOpacity="0.16" />
            {/* Front grille + bumper (right) */}
            <rect
              x="131"
              y="243"
              width="5"
              height="8"
              rx="2"
              fill="#090a0d"
              stroke="#64748b"
              strokeOpacity="0.5"
              strokeWidth="0.8"
            />
            <path
              d="M136 250 L136 255"
              stroke="#f28c6b"
              strokeOpacity="0.7"
              strokeWidth="2"
              strokeLinecap="round"
            />
            {/* Rear tail lamp (left) */}
            <rect x="2" y="235" width="9" height="8" rx="3" fill="#fb7185" />
            <rect x="4" y="245" width="5" height="4" rx="2" fill="#f28c6b" fillOpacity="0.8" />
            {/* Wheels: static tyre + clockwise spinning rim (forward roll) */}
            {[34, 106].map((cx) => (
              <g key={cx}>
                <circle cx={cx} cy="260" r="12" fill="#090a0d" stroke="#64748b" strokeWidth="3" />
                <motion.g
                  style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                  animate={{ rotate: 360 }}
                  transition={{ repeat: Infinity, duration: 0.55, ease: 'linear' }}
                >
                  <circle cx={cx} cy="260" r="6" fill="none" stroke="#94a3b8" strokeWidth="1.5" />
                  <line x1={cx - 5} y1="260" x2={cx + 5} y2="260" stroke="#94a3b8" strokeWidth="1.4" />
                  <line x1={cx} y1="255" x2={cx} y2="265" stroke="#94a3b8" strokeWidth="1.4" />
                </motion.g>
              </g>
            ))}
            {/* Side plate */}
            <rect x="60" y="242" width="36" height="11" rx="3" fill="#090a0d" stroke="#e07a5f" strokeOpacity="0.5" />
            <text
              x="78"
              y="250.5"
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

const LANDING_SECTION_SCROLL_MARGIN = 92;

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
      className="relative mx-auto flex min-h-screen w-full max-w-5xl flex-col pl-4 pr-12 pt-24 sm:pl-6 sm:pr-14 sm:pt-28 lg:px-6"
    >
      {/* HOME: hero / entry */}
      <section
        id="landing-home"
        style={{ scrollMarginTop: LANDING_SECTION_SCROLL_MARGIN }}
        className="relative flex min-h-[calc(100vh-8rem)] flex-col items-center justify-center text-center"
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
      </section>

      {/* ABOUT: platform / ANPR overview */}
      <section
        id="landing-about"
        style={{ scrollMarginTop: LANDING_SECTION_SCROLL_MARGIN }}
        className="relative border-t border-white/[0.06] py-16 sm:py-20"
      >
        <div className="flex flex-col items-center text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/[0.08] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#f28c6b]">
            <Camera className="h-3 w-3" />
            About the platform
          </span>
          <h2 className="mt-4 max-w-2xl text-2xl font-bold leading-tight tracking-tight text-[#f8fafc] sm:text-3xl">
            ANPR at the gate. Live bays across the facility.
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#94a3b8]">
            Slotix connects plate recognition, bay occupancy and booking operations in one control
            room, so every entry and exit is tracked from gate to bay.
          </p>
        </div>

        <div className="relative mt-8 grid w-full gap-3 sm:grid-cols-3">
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
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ delay: index * 0.05, duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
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

        <div className="mt-3 grid w-full gap-3 sm:grid-cols-3">
          {[
            {
              step: '01',
              title: 'Gate read',
              note: 'The ANPR camera reads the plate as the vehicle reaches the barrier.',
            },
            {
              step: '02',
              title: 'Bay match',
              note: 'Occupancy updates live and the held or booked bay is confirmed.',
            },
            {
              step: '03',
              title: 'Session sync',
              note: 'Entry, timer and payment status stay linked to the same booking.',
            },
          ].map((row, index) => (
            <motion.div
              key={row.step}
              initial={{ opacity: 0, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ delay: index * 0.05, duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="rounded-2xl border border-white/[0.07] bg-[#0f1117] p-4 text-left"
            >
              <div className="flex items-center gap-2 text-[11px] font-semibold text-[#f8fafc]">
                <span className="grid h-6 w-6 place-items-center rounded-lg border border-[#e07a5f]/30 bg-[#e07a5f]/10 font-mono text-[10px] text-[#f28c6b]">
                  {row.step}
                </span>
                {row.title}
              </div>
              <p className="mt-2 text-[11.5px] leading-relaxed text-[#94a3b8]">{row.note}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* CONTACT: support / team / inquiry details */}
      <section
        id="landing-contact"
        style={{ scrollMarginTop: LANDING_SECTION_SCROLL_MARGIN }}
        className="relative border-t border-white/[0.06] pb-12 pt-16 sm:pt-20"
      >
        <div className="flex flex-col items-center text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/[0.08] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#f28c6b]">
            <LifeBuoy className="h-3 w-3" />
            Contact &amp; support
          </span>
          <h2 className="mt-4 max-w-2xl text-2xl font-bold leading-tight tracking-tight text-[#f8fafc] sm:text-3xl">
            Reach the Slotix support and operations team.
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#94a3b8]">
            Get help with a live booking or talk to the team about bringing ANPR parking to your
            facility.
          </p>
        </div>

        <div className="mt-8 grid w-full gap-3 sm:grid-cols-3">
          {[
            {
              icon: LifeBuoy,
              title: 'Support desk',
              note: 'Help with bookings, UPI payments, gate passes and refunds.',
              meta: 'Available 24×7 inside the app',
            },
            {
              icon: Users,
              title: 'Operations team',
              note: 'ANPR camera setup, bay configuration and facility onboarding.',
              meta: 'Mon–Sat · 09:00–21:00 IST',
            },
            {
              icon: Mail,
              title: 'General inquiries',
              note: 'Partnerships, pricing and multi-facility deployments.',
              meta: 'Reply within one business day',
            },
          ].map((item, index) => (
            <motion.div
              key={item.title}
              initial={{ opacity: 0, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ delay: index * 0.05, duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col rounded-2xl border border-white/[0.07] bg-[#13151b] p-4 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#e07a5f]/30 bg-[#e07a5f]/10 text-[#f28c6b]">
                <item.icon className="h-4 w-4" />
              </span>
              <div className="mt-3 text-[12.5px] font-semibold text-[#f8fafc]">{item.title}</div>
              <p className="mt-1 flex-1 text-[11.5px] leading-relaxed text-[#94a3b8]">{item.note}</p>
              <div className="mt-3 border-t border-white/[0.06] pt-2.5 text-[10.5px] font-medium text-[#f28c6b]">
                {item.meta}
              </div>
            </motion.div>
          ))}
        </div>

        <p className="relative mt-10 text-center text-[10.5px] uppercase tracking-[0.16em] text-[#64748b]">
          Slotix Ecosystem · Basalt · Brushed titanium · Copper
        </p>
      </section>
    </motion.div>
  );
}

export function EntrySequence({ authError }: { authError: string | null }) {
  const [stage, setStage] = useState<EntryStage>('landing');
  const reducedMotion = useReducedMotion();

  const goAuth = useCallback(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    setStage('auth');
  }, []);
  const handleEnter = useCallback(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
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

      {stage === 'landing' && (
        <>
          <LandingTopNav />
          <ScrollProgressCar />
        </>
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
