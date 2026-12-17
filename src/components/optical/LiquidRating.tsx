import React, { useCallback, useEffect, useRef } from 'react';
import {
  AMBER,
  COPPER,
  COPPER_LIGHT,
  SpringState,
  clamp,
  fitCanvas,
  sdCapsuleH,
  sdCircle,
  smin,
  smoothstep,
  springTo,
} from './sdf';

interface LiquidRatingProps {
  /** Current rating from 1 to 5. */
  value: number;
  /** Called with the new rating while dragging, on keyboard change and on reset. */
  onChange: (rating: number) => void;
  label?: string;
}

const W = 360;
const H = 112;
const CY = 80;
const CAPSULE_HALF = 156;
const CAPSULE_R = 24;
const STAR_GAP = 56;
const STAR_OUTER = 13;
const STAR_INNER = 5.6;

const starPoints = (cx: number, cy: number, outer: number, inner: number): Array<[number, number]> => {
  const points: Array<[number, number]> = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return points;
};

/**
 * 60 FPS 2D SDF "Liquid Rating" 5-star scrubber.
 * Smoked-glass capsule + refractive dome (smin of capsule and circle) with a
 * copper-amber caustic wave. Compacts into an amber lens after release.
 */
export function LiquidRating({ value, onChange, label = 'Rating' }: LiquidRatingProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const phaseRef = useRef<'scrub' | 'rated'>('scrub');
  const ratedSpring = useRef<SpringState>({ value: 0, velocity: 0 });
  const liftSpring = useRef<SpringState>({ value: 0, velocity: 0 });
  const dragRef = useRef(false);
  const hoverIndexRef = useRef<number | null>(null);
  const activeIndexRef = useRef(Math.round(clamp(value, 1, 5)) - 1);
  const ratingRef = useRef(Math.round(clamp(value, 1, 5)));
  const lastEmitRef = useRef(value);
  const scalesRef = useRef<SpringState[]>(
    Array.from({ length: 5 }, () => ({ value: 1, velocity: 0 }))
  );

  onChangeRef.current = onChange;

  // Keep local rating in sync when the parent resets the value.
  useEffect(() => {
    const next = Math.round(clamp(value, 1, 5));
    if (next !== ratingRef.current) {
      ratingRef.current = next;
      activeIndexRef.current = next - 1;
      lastEmitRef.current = next;
    }
  }, [value]);

  const emit = useCallback((next: number) => {
    const rounded = clamp(Math.round(next), 1, 5);
    ratingRef.current = rounded;
    activeIndexRef.current = rounded - 1;
    if (lastEmitRef.current !== rounded) {
      lastEmitRef.current = rounded;
      onChangeRef.current(rounded);
    }
  }, []);

  const logicalX = useCallback((clientX: number): number => {
    const canvas = canvasRef.current;
    if (!canvas) return W / 2;
    const rect = canvas.getBoundingClientRect();
    return ((clientX - rect.left) / Math.max(1, rect.width)) * W;
  }, []);

  const ratingFromX = useCallback((x: number): number => {
    const first = W / 2 - STAR_GAP * 2;
    const index = Math.round((x - first) / STAR_GAP);
    return clamp(index + 1, 1, 5);
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const canvas = event.currentTarget;
    canvas.setPointerCapture?.(event.pointerId);
    if (phaseRef.current === 'rated') {
      // Tap the compact lens to re-open the scrubber.
      phaseRef.current = 'scrub';
      hoverIndexRef.current = null;
      return;
    }
    dragRef.current = true;
    const next = ratingFromX(logicalX(event.clientX));
    hoverIndexRef.current = next - 1;
    emit(next);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const x = logicalX(event.clientX);
    const next = ratingFromX(x);
    hoverIndexRef.current = next - 1;
    if (dragRef.current) {
      emit(next);
    }
  };

  const endDrag = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current) return;
    dragRef.current = false;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    // Release compacts the scrubber into the amber-copper rated lens.
    phaseRef.current = 'rated';
    hoverIndexRef.current = null;
  };

  const handlePointerLeave = () => {
    if (!dragRef.current) hoverIndexRef.current = null;
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      phaseRef.current = 'scrub';
      emit(ratingRef.current + 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      phaseRef.current = 'scrub';
      emit(ratingRef.current - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      phaseRef.current = 'scrub';
      emit(1);
    } else if (event.key === 'End') {
      event.preventDefault();
      phaseRef.current = 'scrub';
      emit(5);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      phaseRef.current = phaseRef.current === 'rated' ? 'scrub' : 'rated';
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let last = performance.now();
    let time = 0;

    const draw = (dt: number) => {
      time += dt;
      const rating = ratingRef.current;
      const rated = springTo(ratedSpring.current, phaseRef.current === 'rated' ? 1 : 0, dt, 300, 24);
      const hovering = hoverIndexRef.current !== null && !dragRef.current && phaseRef.current === 'scrub';
      const liftTarget = dragRef.current ? 1 : hovering ? 0.38 : 0;
      const lift = springTo(liftSpring.current, liftTarget, dt, 340, 24);
      const activeIndex = activeIndexRef.current;
      const activeX = W / 2 + (activeIndex - 2) * STAR_GAP;

      // Per-star spring scales with an overshoot.
      const scales = scalesRef.current;
      for (let i = 0; i < 5; i += 1) {
        const lit = i < rating ? 1 : 0;
        const focus = i === activeIndex && lift > 0.05 ? 1 : 0;
        const target = 1 + lit * 0.1 + focus * (0.3 * lift);
        springTo(scales[i], target, dt, 380, 16);
      }

      const scale = fitCanvas(canvas, W, H, 380);
      const pw = canvas.width;
      const ph = canvas.height;

      // --- Smoked optical glass background via SDF pixel pass ---
      const image = ctx.createImageData(pw, ph);
      const data = image.data;
      const aa = 1.35 / scale;
      const domeRadius = Math.max(0.001, 36 * lift);
      const domeCy = CY - 8 * lift;
      const domed = lift > 0.01;
      const compact = clamp(rated, 0, 1);

      // Geometry blends between the full capsule and the compact rated lens.
      const capCx = W / 2;
      const capHalf = CAPSULE_HALF - compact * 48;
      const capCy = CY;
      const waveSpeed = time * 2.6;
      const glowStrength = clamp(lift * 1.15 + compact * 0.35, 0, 1);

      for (let py = 0; py < ph; py += 1) {
        const y = ((py + 0.5) / ph) * H;
        for (let px = 0; px < pw; px += 1) {
          const x = ((px + 0.5) / pw) * W;
          const capsule = sdCapsuleH(x, y, capCx, capCy, capHalf, CAPSULE_R);
          let d = capsule;
          if (domed && compact < 0.9) {
            const dome = sdCircle(x, y, activeX, domeCy, domeRadius);
            const blended = smin(capsule, dome, 26);
            d = blended + (1 - lift) * 10;
          }

          const alpha = clamp(0.5 - d / aa, 0, 1);
          if (alpha <= 0) continue;

          // Base smoked glass gradient.
          const grad = clamp((y - (CY - CAPSULE_R)) / (CAPSULE_R * 2), 0, 1);
          let r = 24 - grad * 12;
          let g = 27 - grad * 13;
          let b = 36 - grad * 17;

          // Specular top hairline + copper inner rim.
          const rim = smoothstep(2.6, 0.0, Math.abs(d + 0.9));
          const topSheen = smoothstep(CY - 10, CY - CAPSULE_R, y) * (1 - compact * 0.6);
          r += rim * COPPER[0] * 0.62 + topSheen * 26;
          g += rim * COPPER[1] * 0.62 + topSheen * 26;
          b += rim * COPPER[2] * 0.62 + topSheen * 28;

          // Warm copper-amber caustic wave under the dome / across lit stars.
          const wave =
            0.5 +
            0.5 *
              Math.sin(x * 0.052 - waveSpeed + Math.sin(y * 0.09 + time * 1.4) * 1.2);
          const focusFalloff = domed
            ? Math.exp(-((x - activeX) * (x - activeX)) / (2 * 74 * 74))
            : 0;
          const caustic = glowStrength * wave * (0.22 + 0.78 * focusFalloff);
          const amberMix = 0.5 + 0.5 * Math.sin(x * 0.024 + time * 1.1);
          r += caustic * (COPPER[0] * (1 - amberMix) + AMBER[0] * amberMix) * 0.55;
          g += caustic * (COPPER[1] * (1 - amberMix) + AMBER[1] * amberMix) * 0.55;
          b += caustic * (COPPER[2] * (1 - amberMix) + AMBER[2] * amberMix) * 0.55;

          // Bright refracted core in the lifted dome.
          if (domed && lift > 0.05) {
            const core = smoothstep(domeRadius * 0.9, 0, Math.hypot(x - activeX, y - domeCy));
            r += core * COPPER_LIGHT[0] * 0.22 * lift;
            g += core * COPPER_LIGHT[1] * 0.22 * lift;
            b += core * COPPER_LIGHT[2] * 0.22 * lift;
          }

          const idx = (py * pw + px) * 4;
          data[idx] = clamp(r, 0, 255);
          data[idx + 1] = clamp(g, 0, 255);
          data[idx + 2] = clamp(b, 0, 255);
          data[idx + 3] = alpha * 255 * (0.9 - compact * 0.04);
        }
      }
      ctx.putImageData(image, 0, 0);

      // Scale the vector layer from the logical space.
      ctx.save();
      ctx.scale(scale, scale);

      if (compact > 0.55) {
        // Amber-copper rated lens text.
        const textAlpha = smoothstep(0.55, 0.95, compact);
        ctx.globalAlpha = textAlpha;
        ctx.fillStyle = '#fff4ec';
        ctx.font = '600 13px Inter, system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(224, 122, 95, 0.7)';
        ctx.shadowBlur = 10;
        ctx.fillText(`${rating}.0 · Rated`, W / 2 + 12, CY);
        ctx.shadowBlur = 0;
        // Small star badge beside the lens text.
        ctx.fillStyle = 'rgba(255, 244, 236, 0.95)';
        ctx.beginPath();
        const pts = starPoints(W / 2 - 42, CY, 7, 3.2);
        pts.forEach(([sx, sy], i) => (i === 0 ? ctx.moveTo(sx, sy) : ctx.lineTo(sx, sy)));
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        // Five crisp vector stars.
        const starFade = 1 - compact / 0.55;
        ctx.globalAlpha = clamp(starFade, 0, 1);
        for (let i = 0; i < 5; i += 1) {
          const cx = W / 2 + (i - 2) * STAR_GAP;
          const lit = i < rating;
          const active = i === activeIndex && lift > 0.05;
          const s = scales[i].value;
          ctx.save();
          ctx.translate(cx, CY - (active ? 2.5 * lift : 0));
          ctx.scale(s, s);
          ctx.beginPath();
          const pts = starPoints(0, 0, STAR_OUTER, STAR_INNER);
          pts.forEach(([sx, sy], index) => (index === 0 ? ctx.moveTo(sx, sy) : ctx.lineTo(sx, sy)));
          ctx.closePath();
          if (lit) {
            const gradient = ctx.createLinearGradient(0, -STAR_OUTER, 0, STAR_OUTER);
            gradient.addColorStop(0, '#ffd27a');
            gradient.addColorStop(0.5, '#f59e0b');
            gradient.addColorStop(1, '#e07a5f');
            ctx.fillStyle = gradient;
            ctx.shadowColor = 'rgba(245, 158, 11, 0.85)';
            ctx.shadowBlur = active ? 18 + 10 * lift : 10;
            ctx.fill();
            ctx.shadowBlur = 0;
            ctx.strokeStyle = 'rgba(255, 236, 214, 0.55)';
            ctx.lineWidth = 0.9;
            ctx.stroke();
          } else {
            ctx.fillStyle = '#252a36';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
            ctx.lineWidth = 0.9;
            ctx.stroke();
          }
          ctx.restore();
        }
        ctx.globalAlpha = 1;
      }

      ctx.restore();
    };

    const tick = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - last) / 1000));
      last = now;
      draw(dt);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);

    return () => window.cancelAnimationFrame(raf);
  }, []);

  const rounded = Math.round(clamp(value, 1, 5));

  return (
    <div ref={wrapRef} className="w-full max-w-[380px] select-none">
      <canvas
        ref={canvasRef}
        role="slider"
        tabIndex={0}
        aria-label={`${label}, out of 5 stars`}
        aria-valuemin={1}
        aria-valuemax={5}
        aria-valuenow={rounded}
        aria-valuetext={`${rounded} of 5 stars`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={handlePointerLeave}
        onKeyDown={handleKeyDown}
        className="block w-full cursor-ew-resize touch-none rounded-[18px] outline-none focus-visible:ring-2 focus-visible:ring-[#e07a5f]/50"
        style={{ aspectRatio: `${W} / ${H}`, height: 'auto' }}
      />
      <p className="mt-1 text-[10.5px] text-[#64748b]" aria-hidden="true">
        Drag across the stars to rate. Release to lock your rating.
      </p>
    </div>
  );
}

export default LiquidRating;
