import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Image as ImageIcon, Upload, X } from 'lucide-react';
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

const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

/** Shrinks the photo to a square thumbnail so it fits in local storage. */
function toAvatarDataUrl(
  file: File,
  onProgress?: (pct: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(4 + Math.round((event.loaded / event.total) * 50));
      }
    };
    reader.onerror = () => reject(new Error('Unable to read that image.'));
    reader.onload = () => {
      onProgress?.(60);
      const image = new Image();
      image.onerror = () => reject(new Error('Unable to read that image.'));
      image.onload = () => {
        onProgress?.(78);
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
        const output = canvas.toDataURL('image/jpeg', 0.86);
        onProgress?.(96);
        resolve(output);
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
  const reducedMotion = useReducedMotion();
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<'idle' | 'uploading' | 'success'>('idle');
  const [progress, setProgress] = useState(0);
  const [pulse, setPulse] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const successTimer = useRef<number | null>(null);
  const rafRef = useRef(0);
  const busy = phase === 'uploading';

  useEffect(
    () => () => {
      if (successTimer.current) window.clearTimeout(successTimer.current);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    },
    []
  );

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    if (successTimer.current) {
      window.clearTimeout(successTimer.current);
      successTimer.current = null;
    }
    const allowedType =
      AVATAR_TYPES.includes(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name);
    if (!allowedType) {
      setError('Choose a JPG, PNG or WebP image.');
      return;
    }
    if (file.size > AVATAR_MAX_BYTES) {
      setError('Image must be 5 MB or smaller.');
      return;
    }

    const reduced = Boolean(reducedMotion);
    setPhase('uploading');
    setProgress(reduced ? 100 : 0);
    const startedAt = performance.now();
    const minMs = reduced ? 0 : 700;

    if (!reduced) {
      const tick = (now: number) => {
        const pct = Math.min(94, Math.round(((now - startedAt) / minMs) * 94));
        setProgress((prev) => Math.max(prev, pct));
        if (now - startedAt < minMs) rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    }

    try {
      const dataUrl = await toAvatarDataUrl(file, (pct) =>
        setProgress((prev) => Math.max(prev, Math.min(97, Math.round(pct))))
      );
      const remaining = minMs - (performance.now() - startedAt);
      if (remaining > 0) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, remaining));
      }
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      setProgress(100);
      if (!setImage(dataUrl)) {
        throw new Error('This browser could not store the photo. Try a smaller image.');
      }
      setPulse((value) => value + 1);
      setPhase('success');
      successTimer.current = window.setTimeout(() => {
        successTimer.current = null;
        setPhase('idle');
        setProgress(0);
      }, reduced ? 1200 : 1500);
    } catch (err) {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      setPhase('idle');
      setProgress(0);
      setError(err instanceof Error ? err.message : 'Unable to use that image.');
    }
  };

  const swapDuration = reducedMotion ? 0 : 0.18;
  const swapEase = [0.22, 1, 0.36, 1] as const;
  const enter = reducedMotion ? { opacity: 0 } : { opacity: 0, y: 5, scale: 0.94 };
  const exit = reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.94 };

  return (
    <div className={`flex flex-wrap items-center gap-3.5 ${className}`}>
      <motion.div
        key={pulse}
        initial={pulse === 0 || reducedMotion ? false : { scale: 0.92, opacity: 0.7 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: reducedMotion ? 0 : 0.34, ease: [0.22, 1, 0.36, 1] }}
        className={`rounded-full transition-shadow ${
          phase === 'success'
            ? 'ring-2 ring-[#f28c6b]/70 shadow-[0_0_24px_-4px_rgba(242,140,107,0.85)]'
            : ''
        }`}
      >
        <ProfileAvatar profile={profile} className="h-14 w-14 text-base" />
      </motion.div>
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
            disabled={phase !== 'idle'}
            aria-busy={busy || undefined}
            className={`relative inline-flex min-h-[32px] min-w-[140px] items-center justify-center overflow-hidden rounded-lg border px-2.5 py-1.5 text-[11px] font-medium slotix-transition disabled:cursor-wait cursor-pointer ${
              phase === 'success'
                ? 'border-[#f28c6b]/60 bg-[#e07a5f]/15 text-[#f8fafc] shadow-[0_0_20px_-8px_rgba(242,140,107,0.85)]'
                : phase === 'uploading'
                  ? 'border-[#e07a5f]/50 bg-[#13151b] text-[#f8fafc]'
                  : 'border-[#2e323c] bg-[#13151b] text-[#cbd5e1] hover:border-[#e07a5f]'
            }`}
          >
            {phase === 'uploading' && !reducedMotion && (
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 bg-[linear-gradient(90deg,#E07A5F,#F28C6B)] transition-[width] duration-150 ease-out"
                style={{ width: `${progress}%` }}
              />
            )}
            {phase === 'uploading' && (
              <span
                aria-hidden="true"
                className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.22),rgba(255,255,255,0)_55%)]"
              />
            )}
            <span className="relative z-10 inline-grid place-items-center">
              <span
                aria-hidden="true"
                className="invisible col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Upload image</span>
              </span>
              <span className="col-start-1 row-start-1 inline-flex items-center justify-center">
                <AnimatePresence mode="wait" initial={false}>
                  {phase === 'uploading' ? (
                    <motion.span
                      key="uploading"
                      initial={enter}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={exit}
                      transition={{ duration: swapDuration, ease: swapEase }}
                      className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                        progress > 72 ? 'text-[#090a0d]' : 'text-[#f8fafc]'
                      }`}
                    >
                      <motion.span
                        className="inline-flex"
                        animate={
                          reducedMotion ? undefined : { y: [0, -3, 0], opacity: [0.85, 1, 0.85] }
                        }
                        transition={
                          reducedMotion
                            ? { duration: 0 }
                            : { duration: 1.05, repeat: Infinity, ease: 'easeInOut' }
                        }
                      >
                        <Upload className="h-3.5 w-3.5" />
                      </motion.span>
                      <span>Uploading</span>
                    </motion.span>
                  ) : phase === 'success' ? (
                    <motion.span
                      key="success"
                      initial={enter}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={exit}
                      transition={{ duration: swapDuration, ease: swapEase }}
                      className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-[#f8fafc]"
                    >
                      <ImageIcon
                        className="h-3.5 w-3.5 text-[#f8b8a2]"
                        style={{ filter: 'drop-shadow(0 0 5px rgba(242,140,107,0.95))' }}
                      />
                      <span>Uploaded</span>
                    </motion.span>
                  ) : (
                    <motion.span
                      key="idle"
                      initial={enter}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={exit}
                      transition={{ duration: swapDuration, ease: swapEase }}
                      className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload image</span>
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
            </span>
            <span className="sr-only" role="status">
              {phase === 'uploading'
                ? `Uploading ${Math.round(progress)}%`
                : phase === 'success'
                  ? 'Image uploaded'
                  : ''}
            </span>
          </button>
          {prefs.image && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (successTimer.current) {
                  window.clearTimeout(successTimer.current);
                  successTimer.current = null;
                }
                setPhase('idle');
                setProgress(0);
                setImage(null);
                setError(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2e323c] bg-[#13151b] px-2.5 py-1.5 text-[11px] font-medium text-[#94a3b8] hover:border-rose-400/60 hover:text-rose-300 disabled:opacity-50 cursor-pointer"
            >
              <X className="h-3 w-3" />
              Remove photo
            </button>
          )}
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(event) => void handleFile(event)}
          />
        </div>
        {error && <p className="text-[11px] text-rose-300">{error}</p>}
      </div>
    </div>
  );
}
