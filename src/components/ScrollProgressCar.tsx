import { useEffect, useState } from 'react';

/**
 * Side scroll-progress rail: a small copper car drives down the track with
 * the page scroll from 0% at the top to 100% at the bottom.
 */
export function ScrollProgressCar() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const next = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      setProgress((prev) => (Math.abs(prev - next) < 0.001 ? prev : next));
    };
    const request = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', request);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', request);
      window.removeEventListener('resize', request);
    };
  }, []);

  const pct = Math.round(progress * 100);

  return (
    <aside
      aria-label="Landing scroll progress"
      className="pointer-events-none fixed right-2 top-1/2 z-40 flex -translate-y-1/2 flex-col items-center sm:right-4"
    >
      <div className="relative h-[38vh] max-h-[300px] min-h-[190px] w-[30px] rounded-full border border-[#e07a5f]/25 bg-[#0b0c10]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_16px_40px_-22px_rgba(0,0,0,0.95)] backdrop-blur-xl">
        {/* Track line */}
        <span
          aria-hidden="true"
          className="absolute bottom-3 left-1/2 top-3 w-px -translate-x-1/2 bg-white/[0.08]"
        />
        {/* Copper fill behind the car */}
        <span
          aria-hidden="true"
          className="absolute left-1/2 top-[18px] w-[2px] -translate-x-1/2 rounded-full bg-gradient-to-b from-[#e07a5f]/25 to-[#f28c6b] shadow-[0_0_10px_rgba(224,122,95,0.6)]"
          style={{ height: `calc((100% - 36px) * ${progress})` }}
        />
        {/* Forward-facing car: nose pointed down along the travel direction */}
        <div
          className="absolute left-1/2 z-10"
          style={{
            top: `calc(18px + (100% - 36px) * ${progress})`,
            transform: 'translate(-50%, -50%) rotate(90deg)',
          }}
        >
          <MiniCar />
        </div>
      </div>

      {/* Percentage readout */}
      <div
        aria-hidden="true"
        className="mt-2 rounded-full border border-[#e07a5f]/30 bg-[#0b0c10]/85 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#f28c6b] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-md"
      >
        {pct}%
      </div>
      <span
        role="progressbar"
        aria-label="Scroll progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="sr-only"
      />
    </aside>
  );
}

/** Small copper car drawn facing right, before the rail rotates it downward. */
function MiniCar() {
  return (
    <svg
      width="26"
      height="13"
      viewBox="0 0 30 15"
      aria-hidden="true"
      className="block overflow-visible drop-shadow-[0_0_6px_rgba(224,122,95,0.55)]"
    >
      <defs>
        <linearGradient id="scroll-car-body" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f28c6b" />
          <stop offset="55%" stopColor="#e07a5f" />
          <stop offset="100%" stopColor="#b85a42" />
        </linearGradient>
      </defs>
      {/* Body with the nose on the right */}
      <path
        d="M2 10.2 Q2 7.5 4.5 7.2 L7.5 7.1 L9.2 4.4 Q9.8 3.4 11 3.4 L16.5 3.4 Q17.7 3.4 18.5 4.7 L19.6 7 L22.3 7.6 Q24 8 24 9.8 L24 11.2 Q24 12.2 23 12.2 L3 12.2 Q2 12.2 2 11.2 Z"
        fill="url(#scroll-car-body)"
      />
      {/* Cabin glass, raked toward the front */}
      <path
        d="M10.4 7 L11.6 4.7 Q11.9 4.2 12.5 4.2 L15.9 4.2 Q16.6 4.2 17 4.9 L17.9 7 Z"
        fill="#141821"
      />
      {/* Headlight and glow (front, right) */}
      <circle cx="23.2" cy="9.4" r="1.2" fill="#fff1e6" />
      <circle cx="27.4" cy="9.4" r="3.2" fill="#f28c6b" fillOpacity="0.28" />
      {/* Taillight (rear, left) */}
      <rect x="2" y="8.4" width="1.6" height="1.8" rx="0.6" fill="#e07a5f" />
      {/* Wheels */}
      <circle cx="7.8" cy="12.2" r="2.4" fill="#090a0d" stroke="#f28c6b" strokeWidth="0.8" />
      <circle cx="18.6" cy="12.2" r="2.4" fill="#090a0d" stroke="#f28c6b" strokeWidth="0.8" />
    </svg>
  );
}

export default ScrollProgressCar;
