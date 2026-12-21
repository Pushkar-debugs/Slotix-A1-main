import { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  isSlotixSoundEnabled,
  onSlotixSoundPreference,
  onSlotixSoundWavePulse,
  playSlotixClick,
  setSlotixSoundEnabled,
} from '../lib/soundEffects';

interface SoundToggleProps {
  className?: string;
}

/** Compact Sound ON/OFF button for the top utility bar. */
export function SoundToggle({ className = '' }: SoundToggleProps) {
  const [enabled, setEnabled] = useState<boolean>(() => isSlotixSoundEnabled());
  const [pulseKey, setPulseKey] = useState<number>(0);

  useEffect(() => onSlotixSoundPreference(setEnabled), []);

  useEffect(() => {
    if (!enabled) {
      setPulseKey(0);
      return;
    }
    let clearTimer: ReturnType<typeof setTimeout> | null = null;
    const unsub = onSlotixSoundWavePulse(() => {
      setPulseKey((k) => k + 1);
      if (clearTimer) clearTimeout(clearTimer);
      clearTimer = setTimeout(() => {
        setPulseKey(0);
      }, 820);
    });
    return () => {
      unsub();
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, [enabled]);

  const toggle = () => {
    const next = !enabled;
    setSlotixSoundEnabled(next);
    if (next) {
      // Confirm that sound is back on with one gentle tick. The delegated
      // global listener ignores this button so the click never doubles.
      playSlotixClick('toggle');
    }
  };

  return (
    <button
      type="button"
      data-sound="off"
      onClick={toggle}
      aria-pressed={enabled}
      aria-label={enabled ? 'Sound on. Click to mute interface sounds.' : 'Sound off. Click to enable interface sounds.'}
      title={enabled ? 'Sound ON' : 'Sound OFF'}
      className={`relative overflow-hidden inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium slotix-transition cursor-pointer ${
        enabled
          ? 'border-white/[0.08] bg-[#13151b] text-[#cbd5e1] hover:border-[rgba(224,122,95,0.35)] hover:text-[#f8fafc]'
          : 'border-white/[0.06] bg-[#13151b]/60 text-[#64748b] hover:border-white/[0.15] hover:text-[#94a3b8]'
      } ${className}`}
    >
      <span className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center">
        {enabled && pulseKey > 0 && (
          <span key={pulseKey} aria-hidden="true" className="pointer-events-none absolute inset-0">
            <span className="slotix-sound-wave-arc" />
            <span className="slotix-sound-wave-arc is-delayed" />
          </span>
        )}
        {enabled ? (
          <Volume2 className="relative z-10 h-3.5 w-3.5 shrink-0 text-[#e07a5f]" strokeWidth={1.75} />
        ) : (
          <VolumeX className="relative z-10 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
        )}
      </span>
      <span className="relative z-10 hidden sm:inline">{enabled ? 'Sound ON' : 'Sound OFF'}</span>
    </button>
  );
}

export default SoundToggle;
