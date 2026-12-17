import type React from 'react';
import { useState } from 'react';
import { ArrowLeft, Crown, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Field, inputClass, primaryBtn } from './SuperAdminUI';
import { SlotixLogo } from '../../components/ui/SlotixUI';

/**
 * Dedicated Super Admin / Platform Owner sign-in screen for the
 * #super-admin route. The account role is re-checked server-side after the
 * password is accepted, so a non-owner account gets an explicit refusal.
 */
export function SuperAdminSignIn({ onExit }: { onExit: () => void }) {
  const { signInWithEmail } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Enter the owner email address and password.');
      return;
    }
    setBusy(true);
    try {
      await signInWithEmail(email.trim(), password, 'super_admin');
      // The AuthProvider reloads the profile; App renders the owner console.
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sign-in failed.';
      setError(
        /denied|not a super/i.test(message)
          ? 'Access denied. This account is not a Super Admin / Platform Owner account.'
          : message
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative isolate flex min-h-screen items-center justify-center overflow-hidden bg-[#090a0d] p-4">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.08]"
        style={{
          backgroundImage:
            'repeating-linear-gradient(90deg, rgba(255,255,255,0.5) 0 1px, transparent 1px 56px)',
        }}
      />
      <div className="slotix-panel relative w-full max-w-md rounded-2xl border bg-[#13151b] p-6">
        <div className="flex items-center gap-2.5">
          <SlotixLogo className="h-9 w-9" />
          <div>
            <div className="text-sm font-bold tracking-tight text-white">
              Slotix <span className="text-[#f28c6b]">Ecosystem</span>
            </div>
            <div className="text-[10px] uppercase tracking-widest text-[#64748b]">
              Super Admin / Platform Owner
            </div>
          </div>
        </div>

        <div className="mt-6">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#f28c6b]/20 bg-[#f28c6b]/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#f28c6b]">
            <Crown className="h-3 w-3" /> Platform owner access
          </span>
          <h1 className="mt-3 font-display text-xl font-bold leading-snug text-[#f8fafc]">
            Sign in to the <span className="text-[#f28c6b]">owner console</span>
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-[#94a3b8]">
            Every location, owner account, camera and dispute across the platform.
          </p>
        </div>

        <form onSubmit={submit} className="mt-5 space-y-3">
          <Field label="Owner email">
            <input
              className={inputClass}
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="owner@slotix.ai"
            />
          </Field>
          <Field label="Password">
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#526074]" />
              <input
                className={`${inputClass} pl-9`}
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
              />
            </div>
          </Field>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-[#f43f5e]/25 bg-[#f43f5e]/10 px-3 py-2 text-[11px] text-[#f43f5e]">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {error}
            </div>
          )}

          <button type="submit" disabled={busy} className={`${primaryBtn} w-full py-2.5`}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crown className="h-4 w-4" />}
            {busy ? 'Verifying owner role…' : 'Sign in as Super Admin'}
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between border-t border-white/[0.07] pt-4">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 text-[11px] text-[#64748b] transition-colors hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Standard sign-in
          </button>
          <span className="text-[10px] text-[#526074]">Server-verified role</span>
        </div>
      </div>
    </div>
  );
}
