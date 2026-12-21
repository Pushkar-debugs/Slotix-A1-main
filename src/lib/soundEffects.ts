/**
 * Slotix tactile UI sound: a short, low-gain click synthesized with the
 * Web Audio API. No audio files are loaded. Failures (blocked autoplay,
 * missing AudioContext) are ignored so interaction never breaks.
 */

const STORAGE_KEY = 'slotix.sound.enabled';
const PREFERENCE_EVENT = 'slotix:sound-preference';

export type SlotixSoundKind = 'click' | 'tab' | 'toggle';

let audioContext: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let enabledCache: boolean | null = null;

/** Reads the saved preference. Defaults to ON. */
export function isSlotixSoundEnabled(): boolean {
  if (enabledCache !== null) return enabledCache;
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    enabledCache = raw === null ? true : raw !== 'false';
  } catch {
    enabledCache = true;
  }
  return enabledCache;
}

/** Saves the preference and notifies every sound toggle in the app. */
export function setSlotixSoundEnabled(enabled: boolean): void {
  enabledCache = enabled;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Storage unavailable (private mode): keep the in-memory value.
  }
  window.dispatchEvent(
    new CustomEvent(PREFERENCE_EVENT, { detail: { enabled } })
  );
}

/** Subscribes to preference changes. Returns an unsubscribe function. */
export function onSlotixSoundPreference(
  listener: (enabled: boolean) => void
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<{ enabled?: boolean }>).detail;
    listener(typeof detail?.enabled === 'boolean' ? detail.enabled : isSlotixSoundEnabled());
  };
  window.addEventListener(PREFERENCE_EVENT, handler);
  return () => window.removeEventListener(PREFERENCE_EVENT, handler);
}

const SOUND_PULSE_EVENT = 'slotix:sound-pulse';

/** Pulses the top-bar Sound ON icon waves only when audio is currently enabled. */
export function triggerSlotixSoundWavePulse(): void {
  if (typeof window === 'undefined' || !isSlotixSoundEnabled()) return;
  try {
    window.dispatchEvent(new CustomEvent(SOUND_PULSE_EVENT, { detail: { ts: Date.now() } }));
  } catch {
    // CustomEvent unsupported.
  }
}

/** Subscribes to scoped live-detection wave pulse events. Returns unsubscribe. */
export function onSlotixSoundWavePulse(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = () => listener();
  window.addEventListener(SOUND_PULSE_EVENT, handler);
  return () => window.removeEventListener(SOUND_PULSE_EVENT, handler);
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (audioContext) return audioContext;
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioContext = new Ctor();
    return audioContext;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  if (noiseBuffer) return noiseBuffer;
  try {
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.024));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      // White noise shaped by a quick decay so the transient stays crisp.
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2);
    }
    noiseBuffer = buffer;
    return buffer;
  } catch {
    return null;
  }
}

interface ClickProfile {
  /** Soft body tone. */
  frequency: number;
  /** End frequency for the tiny pitch bend. */
  endFrequency: number;
  /** Body duration in seconds. */
  duration: number;
  /** Peak gain for the body tone (kept within 0.04–0.08). */
  gain: number;
  /** Filter centre for the transient tick. */
  noiseCenter: number;
  noiseGain: number;
}

const PROFILES: Record<SlotixSoundKind, ClickProfile> = {
  click: {
    frequency: 720,
    endFrequency: 540,
    duration: 0.034,
    gain: 0.055,
    noiseCenter: 2800,
    noiseGain: 0.032,
  },
  tab: {
    frequency: 860,
    endFrequency: 760,
    duration: 0.03,
    gain: 0.046,
    noiseCenter: 3400,
    noiseGain: 0.026,
  },
  toggle: {
    frequency: 480,
    endFrequency: 760,
    duration: 0.042,
    gain: 0.07,
    noiseCenter: 2200,
    noiseGain: 0.038,
  },
};

/**
 * Plays one short tactile click. Safe to call from any gesture handler:
 * it resumes a suspended context and silently ignores all errors.
 */
export function playSlotixClick(kind: SlotixSoundKind = 'click'): void {
  if (!isSlotixSoundEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const profile = PROFILES[kind] ?? PROFILES.click;
    const now = ctx.currentTime;
    const end = now + profile.duration;

    // Master gain for this click, faded out to avoid any tail pop.
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(profile.gain, now + 0.004);
    master.gain.exponentialRampToValueAtTime(0.0001, end);
    master.connect(ctx.destination);

    // Body: short sine/triangle tick with a tiny pitch drop.
    const osc = ctx.createOscillator();
    osc.type = kind === 'toggle' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(profile.frequency, now);
    osc.frequency.exponentialRampToValueAtTime(profile.endFrequency, end);
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(1, now);
    osc.connect(bodyGain);
    bodyGain.connect(master);
    osc.start(now);
    osc.stop(end + 0.01);

    // Transient: filtered noise burst for the crisp "tick" edge.
    const noise = getNoiseBuffer(ctx);
    if (noise) {
      const source = ctx.createBufferSource();
      source.buffer = noise;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(profile.noiseCenter, now);
      filter.Q.setValueAtTime(1.2, now);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(profile.noiseGain, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);
      source.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      source.start(now);
      source.stop(now + 0.03);
    }
  } catch {
    // Autoplay policy or audio device error: ignore.
  }
}

const INTERACTIVE_SELECTOR = [
  'button',
  '[role="button"]',
  '[role="tab"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="option"]',
  'a[href]',
  'summary',
].join(', ');

function soundKindFor(target: Element): SlotixSoundKind | 'off' {
  const marked =
    target.closest('[data-sound]') ?? target.closest('[data-sound-kind]');
  const marker =
    marked?.getAttribute('data-sound') ?? marked?.getAttribute('data-sound-kind');
  if (marker === 'off') return 'off';
  if (marker === 'toggle' || marker === 'tab') return marker;
  return 'click';
}

function triggerFor(target: Element): void {
  try {
    if (target.matches(':disabled, [aria-disabled="true"]')) return;
    const kind = soundKindFor(target);
    if (kind === 'off') return;
    playSlotixClick(kind);
  } catch {
    // Never let sound break an interaction.
  }
}

/**
 * Installs one delegated listener for interactive controls. Pointer presses
 * play immediately; Enter/Space activation on a focused control plays too.
 */
export function installSlotixClickSound(): () => void {
  if (typeof document === 'undefined') return () => undefined;

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target instanceof Element
      ? event.target.closest(INTERACTIVE_SELECTOR)
      : null;
    if (!target) return;
    triggerFor(target);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const active = document.activeElement;
    const target =
      active instanceof Element ? active.closest(INTERACTIVE_SELECTOR) : null;
    if (!target) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    triggerFor(target);
  };

  document.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
  document.addEventListener('keydown', onKeyDown, true);
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
  };
}
