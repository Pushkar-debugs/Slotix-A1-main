import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { SlotixLogo } from './ui/SlotixUI';

export type LandingSectionId = 'landing-home' | 'landing-about' | 'landing-contact';

const ITEMS: Array<{ id: LandingSectionId; label: string }> = [
  { id: 'landing-home', label: 'Home' },
  { id: 'landing-about', label: 'About' },
  { id: 'landing-contact', label: 'Contact' },
];

/**
 * Dark-glass top bar for the landing screen: brand on the left, text tabs on
 * the right with one copper liquid pill that glides to the active/hovered tab.
 */
export function LandingTopNav() {
  const [active, setActive] = useState<LandingSectionId>('landing-home');
  const [hovered, setHovered] = useState<LandingSectionId | null>(null);
  const reducedMotion = useReducedMotion();

  // Track which landing section sits under the upper third of the viewport.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const marker = window.innerHeight * 0.34;
      let current: LandingSectionId = ITEMS[0].id;
      for (const item of ITEMS) {
        const el = document.getElementById(item.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= marker) current = item.id;
      }
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      if (max > 0 && max - window.scrollY <= 4) current = ITEMS[ITEMS.length - 1].id;
      setActive((prev) => (prev === current ? prev : current));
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

  const goTo = (id: LandingSectionId) => {
    setActive(id);
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  const highlighted = hovered ?? active;

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-5 sm:pt-4">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#090a0d]/80 px-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.07),inset_0_-1px_0_rgba(224,122,95,0.08),0_22px_50px_-30px_rgba(0,0,0,0.95)] backdrop-blur-xl sm:px-4">
        <a
          href="#landing-home"
          onClick={(event) => {
            event.preventDefault();
            goTo('landing-home');
          }}
          aria-label="Slotix Ecosystem home"
          className="flex min-w-0 items-center gap-2.5 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e07a5f]"
        >
          <SlotixLogo className="h-8 w-8 shrink-0" />
          <span className="truncate text-sm font-bold tracking-[-0.01em] text-[#f8fafc]">
            Slotix <span className="text-[#e07a5f]">Ecosystem</span>
          </span>
        </a>

        <nav
          aria-label="Landing sections"
          className="relative flex shrink-0 items-center gap-0.5 rounded-full border border-white/[0.08] bg-[#13151b]/80 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-xl"
        >
          {ITEMS.map((item) => {
            const isActive = active === item.id;
            const isHighlighted = highlighted === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => goTo(item.id)}
                onMouseEnter={() => setHovered(item.id)}
                onMouseLeave={() => setHovered((prev) => (prev === item.id ? null : prev))}
                onFocus={() => setHovered(item.id)}
                onBlur={() => setHovered((prev) => (prev === item.id ? null : prev))}
                aria-current={isActive ? 'true' : undefined}
                className={`relative rounded-full px-3 py-1.5 text-xs font-medium slotix-transition cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e07a5f] sm:px-4 ${
                  isActive ? 'text-[#fff7ed]' : 'text-[#94a3b8] hover:text-[#f8fafc]'
                }`}
              >
                {isHighlighted && (
                  <motion.span
                    layoutId="landing-nav-pill"
                    transition={
                      reducedMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 520, damping: 32, mass: 0.65 }
                    }
                    className="slotix-nav-active slotix-nav-pill pointer-events-none absolute inset-0 rounded-full border"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10 whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

export default LandingTopNav;
