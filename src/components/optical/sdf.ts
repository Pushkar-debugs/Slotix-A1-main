/** Small 2D signed-distance helpers shared by the smoked optical glass canvases. */

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Polynomial smooth minimum used to blend optical shapes without a hard seam. */
export const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

export const sdCircle = (x: number, y: number, cx: number, cy: number, r: number): number =>
  Math.hypot(x - cx, y - cy) - r;

export const sdRoundBox = (
  x: number,
  y: number,
  cx: number,
  cy: number,
  hx: number,
  hy: number,
  r: number
): number => {
  const qx = Math.abs(x - cx) - hx + r;
  const qy = Math.abs(y - cy) - hy + r;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
};

/** Horizontal capsule (half width `halfW`, end radius `r`). */
export const sdCapsuleH = (
  x: number,
  y: number,
  cx: number,
  cy: number,
  halfW: number,
  r: number
): number => sdRoundBox(x, y, cx, cy, halfW, r, r);

/** Critically-ish damped spring step for a single value. */
export interface SpringState {
  value: number;
  velocity: number;
}

export const springTo = (
  state: SpringState,
  target: number,
  dt: number,
  stiffness = 320,
  damping = 22
): number => {
  const force = (target - state.value) * stiffness;
  const damp = -state.velocity * damping;
  state.velocity += (force + damp) * dt;
  state.value += state.velocity * dt;
  return state.value;
};

/** Sizes a canvas for a fixed logical coordinate space and returns the pixel scale. */
export const fitCanvas = (
  canvas: HTMLCanvasElement,
  logicalW: number,
  logicalH: number,
  maxCssWidth: number
): number => {
  const dpr = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  const cssWidth = Math.min(maxCssWidth, logicalW);
  const pxWidth = Math.max(1, Math.round(cssWidth * dpr));
  const pxHeight = Math.max(1, Math.round((pxWidth * logicalH) / logicalW));
  if (canvas.width !== pxWidth || canvas.height !== pxHeight) {
    canvas.width = pxWidth;
    canvas.height = pxHeight;
  }
  return pxWidth / logicalW;
};

export const COPPER = [224, 122, 95] as const;
export const COPPER_LIGHT = [242, 140, 107] as const;
export const AMBER = [245, 158, 11] as const;
