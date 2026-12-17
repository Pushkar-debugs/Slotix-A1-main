import { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  isSlotixSoundEnabled,
  onSlotixSoundPreference,
  playSlotixClick,
  setSlotixSoundEnabled,
} from '../lib/soundEffects';

interface SoundToggleProps {
  className?: string;
}

/** Compact Sound ON/OFF button for the top utility bar. */
export function SoundToggle({ className = '' }: SoundToggleProps) {
  const [enabled, setEnabled] = useState<boolean>(() => isSlotixSoundEnabled());

  useEffect(() => onSlotixSoundPreference(setEnabled), []);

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
      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium slotix-transition cursor-pointer ${
        enabled
          ? 'border-white/[0.08] bg-[#13151b] text-[#cbd5e1] hover:border-[rgba(224,122,95,0.35)] hover:text-[#f8fafc]'
          : 'border-white/[0.06] bg-[#13151b]/60 text-[#64748b] hover:border-white/[0.15] hover:text-[#94a3b8]'
      } ${className}`}
    >
      {enabled ? (
        <Volume2 className="h-3.5 w-3.5 shrink-0 text-[#e07a5f]" strokeWidth={1.75} />
      ) : (
        <VolumeX className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
      )}
      <span className="hidden sm:inline">{enabled ? 'Sound ON' : 'Sound OFF'}</span>
    </button>
  );
}

export default SoundToggle;
