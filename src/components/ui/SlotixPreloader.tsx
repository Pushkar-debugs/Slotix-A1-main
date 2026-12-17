import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { SlotixLogo } from './SlotixUI';

/** Keep in sync with `.slotix-preloader__car` width in index.css. */
const CAR_WIDTH = 58;
const HOLD_AT = 90;
const MIN_DURATION_MS = 700;
const FADE_MS = 340;

interface SlotixPreloaderProps {
  /** True when auth and initial data are ready to show the app. */
  ready: boolean;
  onComplete?: () => void;
}

/**
 * Full-screen boot preloader. Progress eases toward 90% while loading, then
 * completes to 100% and fades out. The car rides the track from 0% to 100%.
 */
export function SlotixPreloader({ ready, onComplete }: SlotixPreloaderProps) {
  const [progress, setProgress] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const readyRef = useRef(ready);
  const onCompleteRef = useRef(onComplete);
  const progressRef = useRef(0);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    readyRef.current = ready;
  }, [ready]);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let startedAt: number | null = null;

    const tick = (now: number) => {
      if (startedAt === null) startedAt = now;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;

      const canFinish = readyRef.current && now - startedAt >= MIN_DURATION_MS;
      const target = canFinish ? 100 : HOLD_AT;
      let next = progressRef.current;

      if (next < target) {
        const rate = canFinish ? 9 : 3.2;
        next += (target - next) * (1 - Math.exp(-rate * dt));
        if (target - next < 0.08) next = target;
      }

      progressRef.current = next;
      setProgress(next);

      if (canFinish && next >= 100) {
        const leaveTimer = window.setTimeout(() => {
          setLeaving(true);
          const doneTimer = window.setTimeout(() => onCompleteRef.current?.(), FADE_MS);
          timersRef.current.push(doneTimer);
        }, 140);
        timersRef.current.push(leaveTimer);
        return;
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      timersRef.current = [];
    };
  }, []);

  const pct = Math.min(100, Math.max(0, Math.round(progress)));
  const complete = pct >= 100;
  const carLeft = `calc(${progress}% - ${(progress / 100) * CAR_WIDTH}px)`;

  return (
    <motion.div
      className="slotix-preloader"
      aria-label="Slotix Ecosystem is loading"
      initial={{ opacity: 1 }}
      animate={leaving ? { opacity: 0, scale: 1.012 } : { opacity: 1, scale: 1 }}
      transition={{ duration: FADE_MS / 1000, ease: [0.22, 1, 0.36, 1] }}
      style={{ pointerEvents: leaving ? 'none' : undefined }}
    >
      <div className="slotix-preloader__grid" aria-hidden="true" />
      <div className="slotix-preloader__glow" aria-hidden="true" />

      <div className="slotix-preloader__shell">
        <div className="slotix-preloader__brand">
          <div className="slotix-preloader__mark">
            <SlotixLogo className="relative h-[68px] w-[68px]" />
          </div>
          <div className="slotix-preloader__eyebrow">Smart Parking · ANPR · Access</div>
          <h1 className="slotix-preloader__title">
            Slotix <span>Ecosystem</span>
          </h1>
        </div>

        <div className="slotix-preloader__meter">
          <div className="slotix-preloader__readout">
            <span className="slotix-preloader__status" aria-live="polite">
              {complete ? 'Ready' : 'Loading workspace'}
            </span>
            <span className="slotix-preloader__percent" aria-hidden="true">
              {pct}
              <span>%</span>
            </span>
          </div>

          <div
            className="slotix-preloader__track"
            role="progressbar"
            aria-label="Loading progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
          >
            <div className="slotix-preloader__fill" style={{ width: `${progress}%` }} />
            <span
              className="slotix-preloader__head"
              aria-hidden="true"
              style={{ left: `${progress}%`, opacity: progress > 0.5 ? 1 : 0 }}
            />
            <div className="slotix-preloader__car" style={{ left: carLeft }} aria-hidden="true">
              <span className="slotix-preloader__trail" />
              <span className="slotix-preloader__headlight" />
              <svg viewBox="0 0 64 34" fill="none" xmlns="http://www.w3.org/2000/svg">
                {/* Artwork is mirrored so the nose and headlight face right (0% -> 100%). */}
                <g transform="translate(64 0) scale(-1 1)">
                <defs>
                  <linearGradient
                    id="slotix-car-body"
                    x1="8"
                    y1="8"
                    x2="58"
                    y2="27"
                    gradientUnits="userSpaceOnUse"
                  >
                    <stop stopColor="#F28C6B" />
                    <stop offset="0.52" stopColor="#E07A5F" />
                    <stop offset="1" stopColor="#B85C45" />
                  </linearGradient>
                  <linearGradient
                    id="slotix-car-glass"
                    x1="22"
                    y1="7"
                    x2="50"
                    y2="17"
                    gradientUnits="userSpaceOnUse"
                  >
                    <stop stopColor="#242A37" />
                    <stop offset="1" stopColor="#0A0C11" />
                  </linearGradient>
                </defs>
                <ellipse cx="32" cy="30.8" rx="25" ry="2.2" fill="rgba(0,0,0,0.55)" />
                <path
                  d="M5.5 22.5c0-2 1.4-3.4 3.4-3.8l6.4-1.2 6.6-6.6C23.6 9.1 26.4 8 29.5 8h9.2c4 0 7.7 1.7 10.2 4.7l3.3 4 3.3.9c1.8.5 3 2.1 3 4v1.6c0 1.7-1.4 3.1-3.1 3.1H8.6c-1.7 0-3.1-1.4-3.1-3.1v-.7Z"
                  fill="url(#slotix-car-body)"
                  stroke="#F7B29E"
                  strokeOpacity="0.55"
                  strokeWidth="0.7"
                />
                <path
                  d="M21.8 16.8l5.6-5.5c1-1 2.4-1.6 3.8-1.6h6.1c2.5 0 4.8 1.1 6.3 3l3 3.8-24.8.3Z"
                  fill="url(#slotix-car-glass)"
                />
                <path d="M33.6 10.2v6.4" stroke="#E07A5F" strokeOpacity="0.45" strokeWidth="1" />
                <path
                  d="M11 20.2h41"
                  stroke="#FFE0D4"
                  strokeOpacity="0.35"
                  strokeWidth="0.8"
                  strokeLinecap="round"
                />
                <rect x="4.4" y="18" width="3.6" height="2.2" rx="1.1" fill="#FFF3EA" />
                <rect x="56.2" y="19.4" width="2.8" height="2" rx="1" fill="#FF8E70" />
                <g className="slotix-loader-wheel">
                  <circle
                    cx="17.2"
                    cy="25.4"
                    r="5.1"
                    fill="#0B0C10"
                    stroke="#3A3F4B"
                    strokeWidth="1.6"
                  />
                  <circle
                    cx="17.2"
                    cy="25.4"
                    r="2"
                    fill="#1B1E26"
                    stroke="#F28C6B"
                    strokeWidth="0.8"
                  />
                  <path
                    d="M17.2 21.4v2.2M17.2 27.2v2.2M13.2 25.4h2.2M19 25.4h2.2"
                    stroke="#F28C6B"
                    strokeOpacity="0.8"
                    strokeWidth="0.9"
                    strokeLinecap="round"
                  />
                </g>
                <g className="slotix-loader-wheel">
                  <circle
                    cx="47.2"
                    cy="25.4"
                    r="5.1"
                    fill="#0B0C10"
                    stroke="#3A3F4B"
                    strokeWidth="1.6"
                  />
                  <circle
                    cx="47.2"
                    cy="25.4"
                    r="2"
                    fill="#1B1E26"
                    stroke="#F28C6B"
                    strokeWidth="0.8"
                  />
                  <path
                    d="M47.2 21.4v2.2M47.2 27.2v2.2M43.2 25.4h2.2M49 25.4h2.2"
                    stroke="#F28C6B"
                    strokeOpacity="0.8"
                    strokeWidth="0.9"
                    strokeLinecap="round"
                  />
                </g>
                </g>
              </svg>
            </div>
          </div>

          <div className="slotix-preloader__ticks" aria-hidden="true" />
        </div>

        <div className="slotix-preloader__foot">
          <span className="slotix-preloader__foot-dot" aria-hidden="true" />
          <span>Secure session check</span>
          <span className="slotix-preloader__foot-sep" aria-hidden="true">
            ·
          </span>
          <span>Live ANPR, occupancy &amp; access</span>
        </div>
      </div>
    </motion.div>
  );
}
