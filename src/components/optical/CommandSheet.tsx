import React, { useEffect, useRef, useState } from 'react';
import {
  COPPER,
  COPPER_LIGHT,
  SpringState,
  clamp,
  fitCanvas,
  sdRoundBox,
  smoothstep,
  springTo,
} from './sdf';

interface CommandKeycapProps {
  onOpen: () => void;
  label?: string;
}

const KEY_W = 84;
const KEY_H = 34;

/**
 * Smoked-glass obsidian "⌘ K" keycap drawn with a 2D rounded-box SDF.
 * Depresses on press and glows on hover.
 */
export function CommandKeycap({ onOpen, label = 'Quick switch' }: CommandKeycapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pressedRef = useRef(false);
  const hoverRef = useRef(false);
  const pressSpring = useRef<SpringState>({ value: 0, velocity: 0 });
  const hoverSpring = useRef<SpringState>({ value: 0, velocity: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let last = performance.now();
    let drawn = false;

    const tick = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - last) / 1000));
      last = now;
      const pressTarget = pressedRef.current ? 1 : 0;
      const hoverTarget = hoverRef.current ? 1 : 0;
      const press = springTo(pressSpring.current, pressTarget, dt, 460, 26);
      const hover = springTo(hoverSpring.current, hoverTarget, dt, 300, 24);

      // Idle keycap: skip the expensive per-pixel SDF pass once springs settle.
      if (
        drawn &&
        Math.abs(press - pressTarget) < 0.001 &&
        Math.abs(hover - hoverTarget) < 0.001 &&
        Math.abs(pressSpring.current.velocity) < 0.001 &&
        Math.abs(hoverSpring.current.velocity) < 0.001
      ) {
        raf = window.requestAnimationFrame(tick);
        return;
      }
      drawn = true;

      const scale = fitCanvas(canvas, KEY_W, KEY_H, KEY_W);
      const pw = canvas.width;
      const ph = canvas.height;
      const image = ctx.createImageData(pw, ph);
      const data = image.data;
      const aa = 1.35 / scale;
      const cy = KEY_H / 2 + press * 1.4;
      const halfH = 12.5 - press * 1.2;
      const halfW = 36;

      for (let py = 0; py < ph; py += 1) {
        const y = ((py + 0.5) / ph) * KEY_H;
        for (let px = 0; px < pw; px += 1) {
          const x = ((px + 0.5) / pw) * KEY_W;
          // Keycap body + a soft inner dish.
          const body = sdRoundBox(x, y, KEY_W / 2, cy, halfW, halfH, 8);
          const dish = sdRoundBox(x, y, KEY_W / 2, cy - 1.2, halfW - 7, halfH - 5.5, 6);
          const d = Math.min(body, dish + 3.2);
          const alpha = clamp(0.5 - d / aa, 0, 1);
          if (alpha <= 0) continue;

          const grad = clamp((y - (cy - halfH)) / (halfH * 2), 0, 1);
          let r = 26 - grad * 13;
          let g = 29 - grad * 14;
          let b = 38 - grad * 17;

          // Copper rim + top lip glow; stronger on hover.
          const rim = smoothstep(2.4, 0.0, Math.abs(d + 0.8));
          const lip = smoothstep(cy - halfH + 3, cy - halfH - 1, y);
          r += rim * COPPER[0] * (0.5 + hover * 0.35) + lip * (18 + hover * 34);
          g += rim * COPPER[1] * (0.5 + hover * 0.35) + lip * (16 + hover * 26);
          b += rim * COPPER[2] * (0.5 + hover * 0.35) + lip * (16 + hover * 22);

          // Faint copper caustic pool when hovered.
          const pool = Math.exp(-((x - KEY_W / 2) ** 2) / 900) * hover * 0.28;
          r += pool * COPPER_LIGHT[0] * 0.5;
          g += pool * COPPER_LIGHT[1] * 0.5;
          b += pool * COPPER_LIGHT[2] * 0.5;

          const idx = (py * pw + px) * 4;
          data[idx] = clamp(r, 0, 255);
          data[idx + 1] = clamp(g, 0, 255);
          data[idx + 2] = clamp(b, 0, 255);
          data[idx + 3] = alpha * 255 * 0.94;
        }
      }
      ctx.putImageData(image, 0, 0);

      ctx.save();
      ctx.scale(scale, scale);
      ctx.globalAlpha = clamp(0.72 + hover * 0.28 + press * 0.2, 0, 1);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 11.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(224, 122, 95, 0.55)';
      ctx.shadowBlur = 6 + hover * 6;
      ctx.fillText('⌘ K', KEY_W / 2, cy + 0.5);
      ctx.restore();

      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  return (
    <button
      type="button"
      onClick={(event) => {
        pressedRef.current = false;
        event.currentTarget.blur();
        onOpen();
      }}
      onPointerDown={() => {
        pressedRef.current = true;
      }}
      onPointerUp={() => {
        pressedRef.current = false;
      }}
      onPointerLeave={() => {
        pressedRef.current = false;
        hoverRef.current = false;
      }}
      onPointerEnter={() => {
        hoverRef.current = true;
      }}
      aria-label="Open quick switcher. Shortcut: Control or Command plus K"
      className="inline-flex cursor-pointer items-center gap-2 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[#e07a5f]/50"
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="block shrink-0"
        style={{ width: KEY_W, height: KEY_H }}
      />
      <span className="hidden text-xs font-medium text-[#94a3b8] md:inline">{label}…</span>
    </button>
  );
}

interface CommandSheetBackdropProps {
  /** True while the confirmation capsule is visible. */
  confirm: boolean;
}

/**
 * Canvas layer for the morphing "Command Sheet" glass panel.
 * Rounded-box SDF grows from keycap half-extents (42x28) to the panel size,
 * then collapses into an emerald capsule on confirmation.
 */
export function CommandSheetBackdrop({ confirm }: CommandSheetBackdropProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef({ w: 600, h: 420 });
  const growSpring = useRef<SpringState>({ value: 0, velocity: 0 });
  const confirmSpring = useRef<SpringState>({ value: 0, velocity: 0 });
  const confirmRef = useRef(confirm);
  const settledRef = useRef(false);
  const [sizeTick, setSizeTick] = useState(0);

  confirmRef.current = confirm;
  useEffect(() => {
    settledRef.current = false;
  }, [confirm, sizeTick]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          const changed =
            Math.abs(width - sizeRef.current.w) > 1 || Math.abs(height - sizeRef.current.h) > 1;
          sizeRef.current = { w: width, h: height };
          if (changed) setSizeTick((value) => value + 1);
        }
      }
    });
    observer.observe(wrap);
    return () => observer.disconnect();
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

      const grow = clamp(springTo(growSpring.current, 1, dt, 300, 24), 0, 1.08);
      const em = clamp(springTo(confirmSpring.current, confirmRef.current ? 1 : 0, dt, 320, 24), 0, 1.08);

      if (settledRef.current) {
        raf = window.requestAnimationFrame(tick);
        return;
      }
      if (
        Math.abs(grow - 1) < 0.002 &&
        Math.abs(confirmSpring.current.velocity) < 0.002 &&
        Math.abs(em - (confirmRef.current ? 1 : 0)) < 0.002
      ) {
        settledRef.current = true;
      }

      const cssW = Math.max(1, sizeRef.current.w);
      const cssH = Math.max(1, sizeRef.current.h);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const maxPx = 720;
      const pxW = Math.max(1, Math.min(Math.round(cssW * dpr), maxPx));
      const pxH = Math.max(1, Math.round((pxW * cssH) / cssW));
      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
      }
      const scale = pxW / cssW;
      const image = ctx.createImageData(pxW, pxH);
      const data = image.data;
      const aa = 1.25 / scale;

      // Grow from keycap half-extents (42 x 28) to the full panel.
      const halfW = 42 + (cssW / 2 - 42) * grow;
      const halfH = 28 + (cssH / 2 - 28) * grow;
      // Confirmation collapses to an emerald capsule.
      const confirmHalfW = 112;
      const confirmHalfH = 24;
      const hx = halfW + (confirmHalfW - halfW) * em;
      const hy = halfH + (confirmHalfH - halfH) * em;
      const radius = 16 + 8 * grow + (24 - (16 + 8 * grow)) * em;

      const cx = cssW / 2;
      const cy = cssH / 2;
      const er = 16 + 18 * em;
      const edgeR = COPPER[0] * (1 - em) + er * em;
      const edgeG = COPPER[1] * (1 - em) + 211 * em;
      const edgeB = COPPER[2] * (1 - em) + 153 * em;

      for (let py = 0; py < pxH; py += 1) {
        const y = ((py + 0.5) / pxH) * cssH;
        for (let px = 0; px < pxW; px += 1) {
          const x = ((px + 0.5) / pxW) * cssW;
          const box = sdRoundBox(x, y, cx, cy, hx, hy, Math.min(radius, Math.min(hx, hy)));
          const alpha = clamp(0.5 - box / aa, 0, 1);
          if (alpha <= 0) continue;

          // Smoked optical glass with a faint copper/eal edge tint.
          const grad = clamp((y - (cy - hy)) / Math.max(1, hy * 2), 0, 1);
          let r = 21 - grad * 10;
          let g = 24 - grad * 11;
          let b = 33 - grad * 15;

          const rim = smoothstep(2.8, 0.0, Math.abs(box + 1.0));
          r += rim * edgeR * 0.68;
          g += rim * edgeG * 0.68;
          b += rim * edgeB * 0.68;

          // Top specular sheen.
          const sheen = smoothstep(cy - hy + 26, cy - hy - 2, y);
          r += sheen * (16 + em * 6);
          g += sheen * (15 + em * 20);
          b += sheen * (15 + em * 14);

          // Slow copper caustic wave inside the glass.
          const wave = 0.5 + 0.5 * Math.sin(x * 0.016 - time * 1.3 + y * 0.02);
          const caustic = wave * (0.06 + 0.05 * em);
          r += caustic * 224 * (1 - em) + caustic * 16 * em;
          g += caustic * 122 * (1 - em) + caustic * 185 * em;
          b += caustic * 95 * (1 - em) + caustic * 129 * em;

          const idx = (py * pxW + px) * 4;
          data[idx] = clamp(r, 0, 255);
          data[idx + 1] = clamp(g, 0, 255);
          data[idx + 2] = clamp(b, 0, 255);
          data[idx + 3] = alpha * 255 * 0.92;
        }
      }
      ctx.clearRect(0, 0, pxW, pxH);
      ctx.putImageData(image, 0, 0);

      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [sizeTick]);

  return (
    <div ref={wrapRef} className="pointer-events-none absolute inset-0" aria-hidden="true">
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        style={{ filter: 'drop-shadow(0 30px 60px rgba(0,0,0,0.65))' }}
      />
    </div>
  );
}

export default CommandKeycap;
