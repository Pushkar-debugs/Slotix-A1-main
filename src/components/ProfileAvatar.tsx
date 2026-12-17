import React, { useEffect, useRef, useState } from 'react';
import { Check, Upload, X } from 'lucide-react';
import { UserProfile } from '../types/slotix';

/** Avatar colours offered in every panel's profile editor. */
export const AVATAR_TONES = ['#e07a5f', '#f28c6b', '#f59e0b', '#f43f5e', '#f28c6b', '#f59e0b'];

const KEY_PREFIX = 'slotix.avatar.';
const LEGACY_SUPER_ADMIN_KEY = 'slotix.superAdmin.avatar';
const AVATAR_EVENT = 'slotix:avatar-changed';

export interface AvatarPrefs {
  color: string;
  image: string | null;
}

type AvatarSubject = Pick<UserProfile, 'role' | 'id' | 'uid' | 'fullName'> | null | undefined;

function storageKey(profile: AvatarSubject): string {
  if (!profile) return `${KEY_PREFIX}guest`;
  return `${KEY_PREFIX}${profile.role}.${profile.uid || profile.id}`;
}

function readPrefs(key: string): AvatarPrefs {
  const fallback: AvatarPrefs = { color: AVATAR_TONES[0], image: null };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AvatarPrefs>;
      return {
        color: typeof parsed.color === 'string' ? parsed.color : fallback.color,
        image: typeof parsed.image === 'string' && parsed.image ? parsed.image : null,
      };
    }
    // Keep the colour chosen before this module existed.
    const legacy = window.localStorage.getItem(LEGACY_SUPER_ADMIN_KEY);
    return legacy ? { ...fallback, color: legacy } : fallback;
  } catch {
    return fallback;
  }
}

function writePrefs(key: string, prefs: AvatarPrefs): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

/** Reads and saves the signed-in user's avatar colour and uploaded photo. */
export function useProfileAvatar(profile: AvatarSubject) {
  const key = storageKey(profile);
  const [prefs, setPrefs] = useState<AvatarPrefs>(() => readPrefs(key));

  useEffect(() => {
    setPrefs(readPrefs(key));
  }, [key]);

  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ key?: string }>).detail;
      if (!detail?.key || detail.key === key) setPrefs(readPrefs(key));
    };
    window.addEventListener(AVATAR_EVENT, onChange);
    return () => window.removeEventListener(AVATAR_EVENT, onChange);
  }, [key]);

  const commit = (next: AvatarPrefs): boolean => {
    setPrefs(next);
    const stored = writePrefs(key, next);
    window.dispatchEvent(new CustomEvent(AVATAR_EVENT, { detail: { key } }));
    return stored;
  };

  return {
    prefs,
    setColor: (color: string) => commit({ ...prefs, color }),
    /** Pass null to remove the uploaded photo and fall back to initials. */
    setImage: (image: string | null) => commit({ ...prefs, image }),
  };
}

function initialsOf(profile: AvatarSubject): string {
  return (profile?.fullName ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

/** Round avatar: the uploaded photo when set, otherwise initials in the chosen colour. */
export function ProfileAvatar({
  profile,
  className = 'h-8 w-8 text-[11px]',
  title,
}: {
  profile: AvatarSubject;
  className?: string;
  title?: string;
}) {
  const { prefs } = useProfileAvatar(profile);
  const initials = initialsOf(profile);

  return (
    <span
      title={title ?? profile?.fullName}
      aria-hidden={!profile}
      className={`grid shrink-0 place-items-center overflow-hidden rounded-full border ${className}`}
      style={{
        borderColor: `${prefs.color}55`,
        backgroundColor: prefs.image ? '#090a0d' : `${prefs.color}1f`,
        color: prefs.color,
      }}
    >
      {prefs.image ? (
        <img src={prefs.image} alt="" className="h-full w-full object-cover" />
      ) : (
        <span className="font-semibold">{initials || '?'}</span>
      )}
    </span>
  );
}

/** Shrinks the photo to a square thumbnail so it fits in local storage. */
function toAvatarDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read that image.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Unable to read that image.'));
      image.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Unable to prepare that image.'));
          return;
        }
        const shortest = Math.min(image.width, image.height);
        const sx = (image.width - shortest) / 2;
        const sy = (image.height - shortest) / 2;
        ctx.drawImage(image, sx, sy, shortest, shortest, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/** Colours plus an "Upload image" control, shared by every panel's profile view. */
export function AvatarEditor({
  profile,
  className = '',
}: {
  profile: AvatarSubject;
  className?: string;
}) {
  const { prefs, setColor, setImage } = useProfileAvatar(profile);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file.');
      return;
    }
    setBusy(true);
    try {
      const dataUrl = await toAvatarDataUrl(file);
      if (!setImage(dataUrl)) {
        setError('This browser could not store the photo. Try a smaller image.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to use that image.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`flex flex-wrap items-center gap-3.5 ${className}`}>
      <ProfileAvatar profile={profile} className="h-14 w-14 text-base" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-[#94a3b8]">
          Avatar
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {AVATAR_TONES.map((tone) => (
            <button
              key={tone}
              type="button"
              onClick={() => setColor(tone)}
              aria-label={`Use avatar colour ${tone}`}
              aria-pressed={prefs.color === tone}
              className="flex h-5 w-5 items-center justify-center rounded-full border border-white/20 transition-transform hover:scale-110 cursor-pointer"
              style={{ backgroundColor: tone }}
            >
              {prefs.color === tone && <Check className="h-3 w-3 text-[#140c09]" />}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2e323c] bg-[#13151b] px-2.5 py-1.5 text-[11px] font-medium text-[#cbd5e1] hover:border-[#e07a5f] disabled:opacity-60 cursor-pointer"
          >
            <Upload className="h-3 w-3" />
            {busy ? 'Reading…' : 'Upload image'}
          </button>
          {prefs.image && (
            <button
              type="button"
              onClick={() => {
                setImage(null);
                setError(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2e323c] bg-[#13151b] px-2.5 py-1.5 text-[11px] font-medium text-[#94a3b8] hover:border-rose-400/60 hover:text-rose-300 cursor-pointer"
            >
              <X className="h-3 w-3" />
              Remove photo
            </button>
          )}
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => void handleFile(event)}
          />
        </div>
        {error && <p className="text-[11px] text-rose-300">{error}</p>}
      </div>
    </div>
  );
}
