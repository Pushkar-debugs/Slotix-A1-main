import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Timer } from 'lucide-react';
import {
  AMBER,
  COPPER,
  SpringState,
  clamp,
  fitCanvas,
  sdRoundBox,
  smin,
  smoothstep,
  springTo,
} from './sdf';

type FocusPhase = 'idle' | 'running' | 'paused' | 'done';

const W = 300;
const H = 236;
const CX = W / 2;

const PRESETS = [15, 25, 45] as const;

const formatClock = (totalSeconds: number): string => {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

/**
 * 60 FPS 2D SDF "Focus Hourglass" smoked optical glass timer.
 * The idle horizontal pill morphs into two rounded chambers joined by a
 * pinched waist via smin(smin(top, bot, k), waist, 14), drains copper-amber
 * fluid, then collapses into a "Session done" capsule.
 */
export function FocusHourglass() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [duration, setDuration] = useState<number>(25);
  const [phase, setPhase] = useState<FocusPhase>('idle');
  const [remaining, setRemaining] = useState<number>(25 * 60);
  const remainingRef = useRef<number>(25 * 60);
  const durationRef = useRef<number>(25 * 60);
  const phaseRef = useRef<FocusPhase>('idle');
  const endAtRef = useRef<number>(0);

  const hourglassSpring = useRef<SpringState>({ value: 0, velocity: 0 });
  const doneSpring = useRef<SpringState>({ value: 0, velocity: 0 });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const startSession = useCallback((minutes: number) => {
    const total = Math.max(1, Math.round(minutes)) * 60;
    durationRef.current = total;
    remainingRef.current = total;
    endAtRef.current = Date.now() + total * 1000;
    setRemaining(total);
    setPhase('running');
  }, []);

  const pauseSession = useCallback(() => {
    if (phaseRef.current !== 'running') return;
    remainingRef.current = Math.max(0, (endAtRef.current - Date.now()) / 1000);
    setRemaining(remainingRef.current);
    setPhase('paused');
  }, []);

  const resumeSession = useCallback(() => {
    if (phaseRef.current !== 'paused') return;
    endAtRef.current = Date.now() + remainingRef.current * 1000;
    setPhase('running');
  }, []);

  const resetSession = useCallback(() => {
    const total = duration * 60;
    durationRef.current = total;
    remainingRef.current = total;
    endAtRef.current = 0;
    setRemaining(total);
    setPhase('idle');
  }, [duration]);

  const choosePreset = useCallback((minutes: number) => {
    setDuration(minutes);
    durationRef.current = minutes * 60;
    remainingRef.current = minutes * 60;
    endAtRef.current = 0;
    setRemaining(minutes * 60);
    setPhase('idle');
  }, []);

  // Countdown ticker: one shared interval, cleared on unmount.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (phaseRef.current === 'running') {
        const next = Math.max(0, (endAtRef.current - Date.now()) / 1000);
        remainingRef.current = next;
        setRemaining(next);
        if (next <= 0) {
          endAtRef.current = 0;
          setPhase('done');
        }
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let last = performance.now();
    let time = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - last) / 1000));
      last = now;
      time += dt;

      const currentPhase = phaseRef.current;
      const hourT = clamp(
        springTo(hourglassSpring.current, currentPhase === 'idle' ? 0 : 1, dt, 260, 22),
        0,
        1.2
      );
      const doneT = clamp(
        springTo(doneSpring.current, currentPhase === 'done' ? 1 : 0, dt, 280, 24),
        0,
        1.15
      );
      const hg = clamp(hourT, 0, 1);
      const dn = clamp(doneT, 0, 1);

      // Progress of the fluid transfer (0 = full top, 1 = full bottom).
      const elapsed =
        currentPhase === 'idle'
          ? 0
          : clamp(1 - remainingRef.current / Math.max(1, durationRef.current), 0, 1);

      const scale = fitCanvas(canvas, W, H, 320);
      const pw = canvas.width;
      const ph = canvas.height;

      const image = ctx.createImageData(pw, ph);
      const data = image.data;
      const aa = 1.35 / scale;

      const topCy = 72;
      const botCy = 164;
      const chamberHx = 52;
      const chamberHy = 42;
      const chamberR = 26;
      const midY = (topCy + botCy) / 2;

      const topTop = topCy - chamberHy;
      const topBottom = topCy + chamberHy;
      const botTop = botCy - chamberHy;
      const botBottom = botCy + chamberHy;

      const upperFrac = 1 - elapsed;
      const lowerFrac = elapsed;
      const upperSurface = topBottom - chamberHy * 2 * upperFrac;
      const lowerSurface = botBottom - chamberHy * 2 * lowerFrac;

      const dripPulse = 0.5 + 0.5 * Math.sin(time * 6.2);
      const dripRadius = currentPhase === 'running' ? 3.4 + dripPulse * 1.6 : 2.4;

      for (let py = 0; py < ph; py += 1) {
        const y = ((py + 0.5) / ph) * H;
        for (let px = 0; px < pw; px += 1) {
          const x = ((px + 0.5) / pw) * W;

          // Idle horizontal pill.
          const pill = sdRoundBox(x, y, CX, midY, 108, 30, 30);
          // Hourglass: two vertical rounded chambers + pinched waist.
          const top = sdRoundBox(x, y, CX, topCy, chamberHx, chamberHy, chamberR);
          const bot = sdRoundBox(x, y, CX, botCy, chamberHx, chamberHy, chamberR);
          const waist = sdRoundBox(x, y, CX, midY, 9, 15, 9);
          const hourglass = smin(smin(top, bot, 28), waist, 14);
          // Done capsule.
          const doneCap = sdRoundBox(x, y, CX, midY, 112, 24, 24);

          let d = pill + (hourglass - pill) * hg;
          d = d + (doneCap - d) * dn;

          // Done capsule is always on top once it forms.
          const alpha = clamp(0.5 - d / aa, 0, 1);
          if (alpha <= 0) continue;

          // Fluid mask inside the hourglass chambers.
          let fluid = 0;
          if (hg > 0.05 && dn < 0.95) {
            const inTop = top < 0 && y >= upperSurface;
            const inBot = bot < 0 && y >= lowerSurface;
            if (inTop || inBot) {
              fluid = 1;
            }
            // Glowing drip core through the pinched waist.
            const dripDist = Math.hypot(x - CX, y - midY);
            if (dripDist < 16 && hg > 0.4 && dn < 0.5) {
              const drip = smoothstep(16, 0, dripDist) * (0.4 + 0.35 * dripPulse);
              fluid = Math.max(fluid, drip);
            }
          }
          fluid *= clamp(hg, 0, 1) * (1 - dn);

          // Smoked glass base.
          const grad = clamp((y - midY + 70) / 150, 0, 1);
          let r = 23 - grad * 11;
          let g = 26 - grad * 12;
          let b = 35 - grad * 16;

          // Copper rim + top specular sheen.
          const rim = smoothstep(2.6, 0.0, Math.abs(d + 0.9));
          const sheen = smoothstep(midY - 20, midY - 80, y) * 0.7;
          r += rim * COPPER[0] * 0.6 + sheen * 22;
          g += rim * COPPER[1] * 0.6 + sheen * 22;
          b += rim * COPPER[2] * 0.6 + sheen * 24;

          if (fluid > 0.001) {
            // Luminous copper-amber fluid with a warm surface meniscus.
            const wave = 0.5 + 0.5 * Math.sin(x * 0.09 + time * 3.1 + y * 0.06);
            const mix = 0.5 + 0.5 * Math.sin(x * 0.04 - time * 1.6);
            const fr = COPPER[0] * (1 - mix) + AMBER[0] * mix;
            const fg = COPPER[1] * (1 - mix) + AMBER[1] * mix;
            const fb = COPPER[2] * (1 - mix) + AMBER[2] * mix;
            const brightness = 0.78 + wave * 0.22;
            const blend = clamp(fluid, 0, 1) * 0.9;
            r = r * (1 - blend) + fr * brightness * blend;
            g = g * (1 - blend) + fg * brightness * blend;
            b = b * (1 - blend) + fb * brightness * blend;

            // Meniscus line on the fluid surface.
            const surfaceY = y < midY ? upperSurface : lowerSurface;
            const meniscus = smoothstep(3.2, 0, Math.abs(y - surfaceY)) * fluid;
            r += meniscus * 34;
            g += meniscus * 26;
            b += meniscus * 12;
          }

          // Drip core glow while draining.
          if (currentPhase === 'running' && hg > 0.5 && dn < 0.5) {
            const dist = Math.hypot(x - CX, y - midY);
            const glow = smoothstep(dripRadius * 3.4, 0, dist) * (0.5 + dripPulse * 0.4);
            r += glow * AMBER[0] * 0.42;
            g += glow * AMBER[1] * 0.42;
            b += glow * AMBER[2] * 0.42;
          }

          const idx = (py * pw + px) * 4;
          data[idx] = clamp(r, 0, 255);
          data[idx + 1] = clamp(g, 0, 255);
          data[idx + 2] = clamp(b, 0, 255);
          data[idx + 3] = alpha * 255 * 0.92;
        }
      }
      ctx.putImageData(image, 0, 0);

      // Vector layer: done capsule label.
      if (dn > 0.55) {
        ctx.save();
        ctx.scale(scale, scale);
        ctx.globalAlpha = smoothstep(0.55, 0.95, dn);
        ctx.fillStyle = '#fff4ec';
        ctx.font = '600 13px Inter, system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(224, 122, 95, 0.65)';
        ctx.shadowBlur = 10;
        ctx.fillText('Session done', CX, midY);
        ctx.restore();
      }

      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const isDone = phase === 'done';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="slotix-profile-icon">
            <Timer className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#f8fafc]">Focus hourglass</h3>
            <p className="mt-0.5 text-xs text-[#94a3b8]">
              Timed focus block for shift and gate monitoring. Fluid drains while the clock runs.
            </p>
          </div>
        </div>
        <span
          className={`slotix-profile-badge ${
            isDone ? '!border-emerald-400/40 !text-emerald-300' : ''
          }`}
        >
          {phase === 'running'
            ? 'Focus running'
            : phase === 'paused'
              ? 'Paused'
              : phase === 'done'
                ? 'Session done'
                : 'Ready'}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-4">
        <div className="text-center">
          <div className="font-mono text-3xl font-bold tabular-nums text-[#f8fafc]">
            {formatClock(phase === 'idle' ? duration * 60 : remaining)}
          </div>
          <div className="mt-0.5 text-[10.5px] uppercase tracking-[0.14em] text-[#64748b]">
            {phase === 'idle'
              ? 'Preset ready'
              : phase === 'running'
                ? 'Draining'
                : phase === 'paused'
                  ? 'Paused'
                  : 'Completed'}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((minutes) => {
            const active = duration === minutes;
            return (
              <button
                key={minutes}
                type="button"
                onClick={() => choosePreset(minutes)}
                aria-pressed={active}
                className={`rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-[#e07a5f]/45 bg-[#e07a5f]/15 text-[#f8fafc]'
                    : 'border-white/[0.08] bg-[#1a1e28]/60 text-[#94a3b8] hover:border-[#e07a5f]/30 hover:text-[#f8fafc]'
                }`}
              >
                {minutes}m
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              if (phase === 'idle' || phase === 'done') startSession(duration);
              else if (phase === 'running') pauseSession();
              else resumeSession();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#f28c6b] hover:bg-[#e07a5f] px-3 py-1.5 text-[11px] font-bold text-[#090a0d] transition-colors cursor-pointer"
          >
            {phase === 'running' ? (
              <Pause className="h-3 w-3" />
            ) : (
              <Play className="h-3 w-3" />
            )}
            {phase === 'idle' || phase === 'done'
              ? `Focus · ${duration}m`
              : phase === 'running'
                ? 'Pause'
                : 'Resume'}
          </button>
          <button
            type="button"
            onClick={resetSession}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#1a1e28] px-3 py-1.5 text-[11px] font-semibold text-[#cbd5e1] hover:border-[#e07a5f]/40 hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        </div>
      </div>

      <div className="flex justify-center">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Focus hourglass timer, ${formatClock(
            phase === 'idle' ? duration * 60 : remaining
          )} ${phase === 'running' ? 'running' : phase}`}
          className="block w-full max-w-[320px]"
          style={{ aspectRatio: `${W} / ${H}`, height: 'auto' }}
        />
      </div>
    </div>
  );
}

export default FocusHourglass;
