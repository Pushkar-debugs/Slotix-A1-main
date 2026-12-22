/**
 * Delegated mouse-follow copper spotlight.
 *
 * Writes the cursor position to CSS custom properties (--spot-x / --spot-y)
 * directly on the hovered card. No React state is involved, so pointer moves
 * never trigger re-renders. Touch-only and reduced-motion sessions are skipped.
 */
const SPOT_SELECTOR =
  '.slotix-panel, .slotix-kpi, .obs-card, .reports-card, .slotix-mini, [data-spotlight]';

export function initCopperSpotlight(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const flag = '__slotixCopperSpotlight';
  const host = window as unknown as Record<string, boolean>;
  if (host[flag]) return;
  host[flag] = true;

  const fineHover = window.matchMedia('(hover: hover) and (pointer: fine)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let frame = 0;
  let pending: { element: HTMLElement; clientX: number; clientY: number } | null = null;

  const flush = () => {
    frame = 0;
    if (!pending) return;
    const { element, clientX, clientY } = pending;
    pending = null;
    if (!element.isConnected) return;
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    element.style.setProperty('--spot-x', `${Math.round(clientX - rect.left)}px`);
    element.style.setProperty('--spot-y', `${Math.round(clientY - rect.top)}px`);
  };

  document.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      if (!fineHover.matches || reducedMotion.matches) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const card = target.closest(SPOT_SELECTOR);
      if (!(card instanceof HTMLElement)) return;
      // Never illuminate inner table rows or cells.
      if (target.closest('table') && !card.matches(SPOT_SELECTOR)) return;
      pending = { element: card, clientX: event.clientX, clientY: event.clientY };
      if (!frame) frame = window.requestAnimationFrame(flush);
    },
    { passive: true }
  );
}
