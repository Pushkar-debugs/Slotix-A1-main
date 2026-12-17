import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useAnimationControls, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  AtSign,
  Building2,
  CarFront,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from './Toast';
import { SlotixLogo } from './ui/SlotixUI';
import { captureEntryTransitionOrigin } from './AuthEntryTransition';

interface AuthModalProps {
  onClose: () => void;
  initialMode?: 'signin' | 'register';
  /**
   * Renders as the app's sign-in screen rather than a dismissible dialog: it is
   * the only thing on screen, so there is no close control and the backdrop,
   * Escape key and post-login close callback cannot leave the page blank.
   */
  standalone?: boolean;
}

export function AuthModal({ onClose, initialMode = 'signin', standalone = false }: AuthModalProps) {
  const { signInWithGoogle, signInWithEmail, registerWithEmail } = useAuth();
  const { notify } = useToast();

  const [mode, setMode] = useState<'signin' | 'register'>(initialMode);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [wipeKey, setWipeKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorPulse, setErrorPulse] = useState(false);
  const [missingField, setMissingField] = useState<'email' | 'password' | null>(null);
  const [dodgeX, setDodgeX] = useState(0);
  const [signedIn, setSignedIn] = useState(false);
  const passwordShake = useAnimationControls();
  const emailShake = useAnimationControls();
  const reducedMotion = useReducedMotion();
  const pulseTimerRef = useRef<number | null>(null);
  const fieldTimerRef = useRef<number | null>(null);
  const submitRowRef = useRef<HTMLDivElement | null>(null);
  const submitBtnRef = useRef<HTMLButtonElement | null>(null);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const passwordValid = password.length >= 8;
  const fieldsReady = emailValid && passwordValid;

  // Status line state: incomplete -> almost ready -> unlocked.
  const signInStatus = fieldsReady
    ? 'ready'
    : emailValid || passwordValid || email.length > 0 || password.length > 0
      ? 'almost'
      : 'incomplete';
  const statusText =
    signInStatus === 'ready'
      ? 'Unlocked — Sign In is ready'
      : signInStatus === 'almost'
        ? !emailValid
          ? 'Almost ready — add a valid email'
          : 'Almost ready — password needs 8+ characters'
        : 'Fill both fields to unlock Sign In';

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
      if (fieldTimerRef.current) window.clearTimeout(fieldTimerRef.current);
    };
  }, []);

  // Unlock the button as soon as both fields become valid; keep it centred.
  useEffect(() => {
    if (fieldsReady) setDodgeX(0);
  }, [fieldsReady]);

  const triggerFieldShake = (field: 'email' | 'password') => {
    setMissingField(field);
    const controls = field === 'email' ? emailShake : passwordShake;
    void controls.start({
      x: [0, -10, 10, -8, 8, -4, 4, 0],
      transition: { duration: 0.44, ease: 'easeInOut' },
    });
    if (fieldTimerRef.current) window.clearTimeout(fieldTimerRef.current);
    fieldTimerRef.current = window.setTimeout(() => setMissingField(null), 680);
  };

  const handleRowPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion || fieldsReady || mode !== 'signin' || submitting || signedIn) return;
    // Only dodge for hover-capable pointers; touch and keyboard keep normal tap/Enter.
    if (typeof window !== 'undefined' && window.matchMedia && !window.matchMedia('(hover: hover)').matches) {
      return;
    }
    const row = submitRowRef.current;
    const btn = submitBtnRef.current;
    if (!row || !btn) return;
    const rowRect = row.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const rowCenterY = rowRect.top + rowRect.height / 2;
    // Ignore pointers that are well above or below the action row.
    if (Math.abs(e.clientY - rowCenterY) > rowRect.height / 2 + 30) return;
    const btnCenter = btnRect.left + btnRect.width / 2;
    const dx = e.clientX - btnCenter;
    const approachRadius = btnRect.width / 2 + 56;
    if (Math.abs(dx) > approachRadius) return;
    const halfW = btnRect.width / 2;
    const maxShift = Math.max(0, (rowRect.width - btnRect.width) / 2 - 4);
    if (maxShift < 8) return;
    // Push the pill away from the cursor, clamped inside the row bounds.
    let direction = dx >= 0 ? -1 : 1;
    let desired = Math.min(maxShift, Math.abs(dx) + halfW + 42);
    // If the pill is already cornered on the away side, slip to the other side.
    const currentShift = btnCenter - (rowRect.left + rowRect.width / 2);
    if (Math.abs(currentShift) >= maxShift - 1 && Math.sign(currentShift) === direction) {
      direction = -direction;
      desired = Math.min(maxShift, halfW + 72);
    }
    setDodgeX(direction * Math.round(desired));
  };

  // Chrome can autofill a saved password into a freshly rendered sign-in form, which
  // makes it look like the app ships a ready-made password. The field is meant to
  // start empty, so drop anything the browser injected while the field is untouched.
  useEffect(() => {
    const input = passwordInputRef.current;
    if (input && input.value && !password) input.value = '';
  }, [mode, password]);

  useEffect(() => {
    if (standalone) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, standalone]);

  const triggerAuthError = (message: string) => {
    setErrorMsg(message);
    setErrorPulse(true);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => setErrorPulse(false), 680);
    void passwordShake.start({
      x: [0, -10, 10, -8, 8, -4, 4, 0],
      transition: { duration: 0.44, ease: 'easeInOut' },
    });
  };

  const clearAuthError = () => {
    if (errorMsg) setErrorMsg(null);
    if (errorPulse) setErrorPulse(false);
  };

  // Switch modes with a diagonal wipe; field values stay in state so nothing typed is lost.
  const switchMode = (next: 'signin' | 'register') => {
    if (next === mode) return;
    setDirection(next === 'register' ? 1 : -1);
    setWipeKey((n) => n + 1);
    setMode(next);
    setErrorMsg(null);
    setErrorPulse(false);
    setDodgeX(0);
    setMissingField(null);
    setSignedIn(false);
  };

  const waitForConfirmation = () =>
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, reducedMotion ? 0 : 650);
    });

  const handleGoogle = async () => {
    setErrorMsg(null);
    captureEntryTransitionOrigin(cardRef.current);
    setGoogleBusy(true);
    try {
      await signInWithGoogle();
      setSignedIn(true);
      notify('Signed in to Slotix Ecosystem.', 'success');
      await waitForConfirmation();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete Google sign-in.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!fieldsReady) {
      triggerFieldShake(!emailValid ? 'email' : 'password');
      return;
    }
    if (mode === 'register' && fullName.trim().length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    captureEntryTransitionOrigin(cardRef.current);
    setSubmitting(true);
    try {
      if (mode === 'signin') {
        // The server reads the account role from the profile and the app
        // redirects to that role's dashboard, so no role tab is needed.
        await signInWithEmail(email, password);
        setSignedIn(true);
        notify('Welcome back to Slotix Ecosystem.', 'success');
      } else {
        await registerWithEmail({
          fullName,
          username,
          email,
          password,
          phone,
          accountType: 'customer',
        });
        setSignedIn(true);
        notify('Account created and signed in.', 'success');
      }
      await waitForConfirmation();
      onClose();
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Authentication failed.';
      const friendly =
        mode === 'signin' && /invalid|credential|password/i.test(raw) && !/google/i.test(raw)
          ? 'Wrong password. Try again.'
          : raw;
      triggerAuthError(friendly);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={(e) => {
        if (!standalone && e.target === e.currentTarget) onClose();
      }}
      className={`fixed inset-0 z-50 flex items-center justify-center bg-[#090a0d]/80 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto ${
        standalone ? 'lg:p-8' : ''
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      {standalone && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          <div className="absolute -left-24 -top-1/4 h-[150%] w-56 rotate-[26deg] bg-gradient-to-b from-transparent via-[#e07a5f]/[0.09] to-transparent blur-2xl" />
          <div className="absolute left-1/3 -top-1/4 h-[150%] w-40 rotate-[26deg] bg-gradient-to-b from-transparent via-[#f28c6b]/[0.06] to-transparent blur-2xl" />
          <div className="absolute -right-16 -top-1/4 h-[150%] w-64 rotate-[26deg] bg-gradient-to-b from-transparent via-[#e07a5f]/[0.07] to-transparent blur-2xl" />
        </div>
      )}
      <div
        className={
          standalone
            ? 'relative z-10 my-auto grid w-full max-w-5xl gap-4 lg:grid-cols-[1.02fr_1fr] lg:items-stretch'
            : 'contents'
        }
      >
      {standalone && (
        <motion.aside
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
          className="slotix-auth-aside relative hidden overflow-hidden rounded-2xl border border-white/[0.07] bg-[#13151b] p-8 lg:flex lg:flex-col"
        >
          <div className="flex items-center gap-2.5">
            <SlotixLogo className="h-9 w-9" />
            <span className="text-base font-bold tracking-tight text-[#f8fafc]">
              Slotix <span className="text-[#e07a5f]">Ecosystem</span>
            </span>
          </div>

          <div className="relative mt-14 max-w-sm overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`aside-${mode}`}
                initial={{ opacity: 0, x: direction * 22, skewX: direction * -3 }}
                animate={{ opacity: 1, x: 0, skewX: 0 }}
                exit={{ opacity: 0, x: direction * -18, skewX: direction * 2 }}
                transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="obs-label">
                  {mode === 'signin' ? 'Welcome back' : 'Get started with Slotix'}
                </div>
                <h1 className="obs-display mt-3 text-[30px] font-bold leading-[1.15] text-[#f8fafc]">
                  {mode === 'signin'
                    ? 'Every bay, plate and gate in one calm control room.'
                    : 'Set up your account and open your parking workspace.'}
                </h1>
                <p className="mt-3 text-[12.5px] leading-relaxed text-[#94a3b8]">
                  {mode === 'signin'
                    ? 'Live ANPR reads, occupancy and revenue update as they happen. No reload, no guesswork.'
                    : 'Book bays, follow live ANPR reads and manage payments from one calm control room.'}
                </p>
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="mt-10 space-y-3 border-t border-white/[0.07] pt-6">
            {[
              { icon: CarFront, label: 'Live occupancy', note: 'Bay level, updated every 2 s' },
              { icon: Building2, label: 'Assigned facilities', note: 'Scoped to your own sites' },
              { icon: ShieldCheck, label: 'ANPR telemetry', note: 'Plate reads with confidence' },
            ].map((row) => (
              <div key={row.label} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-[#1a1e28] text-[#e07a5f]">
                  <row.icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-[#cbd5e1]">{row.label}</div>
                  <div className="text-[11px] text-[#64748b]">{row.note}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-auto pt-8 text-[10.5px] tracking-[0.06em] text-[#64748b]">
            ANPR · OCCUPANCY · REVENUE · ACCESS
          </div>

          {wipeKey > 0 && (
            <motion.div
              key={`aside-wipe-${wipeKey}`}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-2xl"
            >
              <motion.div
                initial={{ x: direction === 1 ? '-135%' : '135%' }}
                animate={{ x: direction === 1 ? '135%' : '-135%' }}
                transition={{ duration: 0.62, ease: [0.22, 1, 0.36, 1] }}
                className="absolute -inset-y-16 left-0 w-[70%] -skew-x-[20deg] bg-[linear-gradient(90deg,transparent_0%,rgba(9,10,13,0.55)_16%,rgba(224,122,95,0.16)_36%,rgba(224,122,95,0.5)_56%,rgba(242,140,107,0.85)_62%,rgba(224,122,95,0.22)_74%,transparent_100%)]"
              >
                <div className="absolute inset-y-0 right-[27%] w-[2px] bg-[#f28c6b] shadow-[0_0_18px_3px_rgba(224,122,95,0.75)]" />
              </motion.div>
            </motion.div>
          )}
        </motion.aside>
      )}

      <motion.div
        ref={cardRef}
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 6 }}
        whileHover={{ y: -2 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className={`slotix-auth-card w-full my-auto rounded-2xl bg-[#13151b] border border-white/[0.07] shadow-[0_40px_120px_-50px_rgba(0,0,0,0.95)] ${
          standalone ? 'mx-auto max-w-md' : 'max-w-md'
        }`}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-[#262932] flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <SlotixLogo className="w-9 h-9 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#94a3b8]">
                Slotix <span className="text-[#e07a5f]">Ecosystem</span>
              </div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`header-${mode}`}
                  initial={{ opacity: 0, x: direction * 14, skewX: direction * -2 }}
                  animate={{ opacity: 1, x: 0, skewX: 0 }}
                  exit={{ opacity: 0, x: direction * -12, skewX: direction * 2 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                >
                  <h2 id="auth-modal-title" className="text-base sm:text-lg font-bold text-[#f8fafc]">
                    {mode === 'signin' ? 'Sign In' : 'Create Account'}
                  </h2>
                  <p className="text-xs text-[#94a3b8] mt-0.5">
                    {mode === 'signin'
                      ? 'Enter your email and password. We open your workspace automatically.'
                      : 'Register a new customer account.'}
                  </p>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
          {!standalone && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sign in dialog"
              className="p-2 rounded-lg text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#1a1e28] slotix-transition cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="slotix-stagger p-5 sm:p-6 space-y-5">
          {/* Segmented Mode Switcher */}
          <div className="relative grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#151820] border border-[#262932]">
            {(['signin', 'register'] as const).map((value) => {
              const selected = mode === value;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => switchMode(value)}
                  className={`relative py-2.5 px-3 rounded-lg text-xs font-semibold slotix-transition whitespace-nowrap cursor-pointer ${
                    selected ? 'text-[#140c09]' : 'text-[#94a3b8] hover:text-[#f8fafc]'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId="slotix-auth-mode-pill"
                      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-0 rounded-lg bg-[linear-gradient(135deg,#e07a5f,#f28c6b_55%,#f28c6b)] shadow-[0_8px_22px_-12px_rgba(224,122,95,0.9)]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">
                    {value === 'signin' ? 'Sign In' : 'Create Account'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Primary Google Sign-In */}
          <button
            type="button"
            disabled={googleBusy || submitting}
            onClick={() => void handleGoogle()}
            className="w-full min-h-[44px] flex items-center justify-center gap-2.5 rounded-xl bg-[#1a1e28] hover:bg-[#202430] text-[#f8fafc] border border-[#e07a5f]/40 font-semibold text-sm py-2.5 px-4 slotix-transition slotix-press cursor-pointer disabled:opacity-60"
          >
            {googleBusy ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#f28c6b]" />
            ) : (
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285f4"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
                />
                <path
                  fill="#34a853"
                  d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.94H1.28v3.1A12 12 0 0 0 12 24Z"
                />
                <path
                  fill="#fbbc05"
                  d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4-3.1Z"
                />
                <path
                  fill="#ea4335"
                  d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0A12 12 0 0 0 1.28 6.6l4 3.1c.95-2.83 3.6-4.94 6.72-4.94Z"
                />
              </svg>
            )}
            <span>{googleBusy ? 'Connecting...' : 'Continue with Google'}</span>
          </button>

          <div className="flex items-center gap-3 text-[11px] text-[#94a3b8]">
            <div className="h-px flex-1 bg-[#262932]" />
            <span>or use email &amp; password</span>
            <div className="h-px flex-1 bg-[#262932]" />
          </div>

          <AnimatePresence initial={false}>
            {errorMsg && (
              <motion.div
                key="auth-error"
                initial={{ opacity: 0, y: -6, height: 0 }}
                animate={{ opacity: 1, y: 0, height: 'auto' }}
                exit={{ opacity: 0, y: -6, height: 0 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                role="alert"
                className="overflow-hidden"
              >
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Email / Password Form */}
          <form onSubmit={handleEmailSubmit} autoComplete="off" noValidate className="space-y-3.5">
            <AnimatePresence initial={false}>
              {mode === 'register' && (
                <motion.label
                  key="auth-fullname"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="block space-y-1 overflow-hidden"
                >
                  <span className="text-xs font-medium text-[#94a3b8]">Full Name</span>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        clearAuthError();
                      }}
                      placeholder="Jordan Taylor"
                      className="w-full min-h-[44px] rounded-xl bg-[#1a1e28] border border-[#2e323c] focus:border-[#e07a5f] focus:outline-none pl-9 pr-3 py-2.5 text-sm text-[#f8fafc] placeholder:text-[#94a3b8]/60"
                    />
                  </div>
                </motion.label>
              )}
            </AnimatePresence>

            <AnimatePresence initial={false}>
              {mode === 'register' && (
                <motion.label
                  key="auth-username"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="block space-y-1 overflow-hidden"
                >
                  <span className="text-xs font-medium text-[#94a3b8]">
                    Username <span className="opacity-65">(optional)</span>
                  </span>
                  <div className="relative">
                    <AtSign className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      autoComplete="off"
                      minLength={3}
                      maxLength={32}
                      pattern="[a-zA-Z0-9._-]{3,32}"
                      value={username}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        clearAuthError();
                      }}
                      placeholder="jordan.taylor"
                      className="w-full min-h-[44px] rounded-xl bg-[#1a1e28] border border-[#2e323c] focus:border-[#e07a5f] focus:outline-none pl-9 pr-3 py-2.5 text-sm text-[#f8fafc] placeholder:text-[#94a3b8]/60"
                    />
                  </div>
                </motion.label>
              )}
            </AnimatePresence>

            <motion.div animate={emailShake}>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#94a3b8]">Email Address</span>
                <div className="relative flex items-center">
                  <Mail
                    aria-hidden="true"
                    className="w-4 h-4 text-[#94a3b8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearAuthError();
                    }}
                    placeholder="Enter email"
                    className={`w-full min-h-[44px] rounded-xl bg-[#1a1e28] border focus:outline-none pl-10 pr-10 py-2.5 text-sm text-[#f8fafc] placeholder:text-[#94a3b8]/60 ${errorMsg || missingField === 'email' ? 'border-rose-500/60 focus:border-rose-400' : 'border-[#2e323c] focus:border-[#e07a5f]'} ${missingField === 'email' ? 'slotix-auth-error-pulse' : ''}`}
                  />
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
                    <AnimatePresence>
                      {emailValid && (
                        <motion.span
                          key="email-check"
                          aria-hidden="true"
                          initial={{ scale: 0, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0, opacity: 0 }}
                          transition={{ duration: 0.22, ease: [0.3, 1.6, 0.5, 1] }}
                          className="pointer-events-none flex h-5 w-5 items-center justify-center rounded-full bg-[#e07a5f]/20 text-[#f28c6b] shadow-[0_0_14px_-4px_rgba(224,122,95,0.8)]"
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={3} />
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </label>
            </motion.div>

            <motion.div animate={passwordShake}>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#94a3b8]">Password</span>
                <div className="relative flex items-center">
                  <Lock
                    aria-hidden="true"
                    className="w-4 h-4 text-[#94a3b8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    ref={passwordInputRef}
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    name="slotix-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearAuthError();
                    }}
                    placeholder="Enter password"
                    className={`w-full min-h-[44px] rounded-xl bg-[#1a1e28] border focus:outline-none pl-10 pr-[72px] py-2.5 text-sm text-[#f8fafc] placeholder:text-[#94a3b8]/60 ${errorMsg || missingField === 'password' ? 'border-rose-500/60 focus:border-rose-400' : 'border-[#2e323c] focus:border-[#e07a5f]'} ${errorPulse || missingField === 'password' ? 'slotix-auth-error-pulse' : ''}`}
                  />
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
                    <AnimatePresence>
                      {password.length > 0 && (
                        <motion.span
                          key="password-check"
                          aria-hidden="true"
                          initial={{ scale: 0, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0, opacity: 0 }}
                          transition={{ duration: 0.22, ease: [0.3, 1.6, 0.5, 1] }}
                          className={`pointer-events-none flex h-5 w-5 items-center justify-center rounded-full ${passwordValid ? 'bg-[#e07a5f]/20 text-[#f28c6b] shadow-[0_0_14px_-4px_rgba(224,122,95,0.8)]' : 'bg-white/[0.06] text-[#64748b]'}`}
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={3} />
                        </motion.span>
                      )}
                    </AnimatePresence>
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </label>
            </motion.div>

            <AnimatePresence initial={false}>
              {mode === 'register' && (
                <motion.label
                  key="auth-phone"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="block space-y-1 overflow-hidden"
                >
                  <span className="text-xs font-medium text-[#94a3b8]">
                    Phone Number <span className="opacity-65">(optional)</span>
                  </span>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        clearAuthError();
                      }}
                      placeholder="+1 (415) 555-0192"
                      className="w-full min-h-[44px] rounded-xl bg-[#1a1e28] border border-[#2e323c] focus:border-[#e07a5f] focus:outline-none pl-9 pr-3 py-2.5 text-sm text-[#f8fafc] placeholder:text-[#94a3b8]/60"
                    />
                  </div>
                </motion.label>
              )}
            </AnimatePresence>

            <div
              ref={submitRowRef}
              onPointerMove={handleRowPointerMove}
              className="relative flex h-14 items-center justify-center"
            >
              <motion.button
                ref={submitBtnRef}
                type="submit"
                disabled={submitting || googleBusy}
                aria-busy={submitting}
                animate={{ x: fieldsReady || reducedMotion ? 0 : dodgeX }}
                transition={{ duration: 0.35, ease: [0.3, 1.6, 0.5, 1] }}
                className={`relative min-h-[44px] min-w-[148px] overflow-hidden rounded-full px-7 py-3 text-sm font-semibold text-[#140c09] inline-flex items-center justify-center gap-2 outline-none focus-visible:ring-2 focus-visible:ring-[#f28c6b]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#13151b] ${
                  submitting
                    ? 'bg-[#e07a5f] cursor-wait shadow-[0_0_34px_-10px_rgba(224,122,95,0.95)]'
                    : signedIn
                      ? 'bg-[#f28c6b] cursor-default shadow-[0_0_34px_-8px_rgba(242,140,107,0.9)]'
                      : fieldsReady
                        ? 'bg-[linear-gradient(135deg,#e07a5f,#f28c6b)] hover:bg-[#f28c6b] cursor-pointer shadow-[0_0_30px_-6px_rgba(224,122,95,0.85)] ring-1 ring-[#f28c6b]/50'
                        : 'bg-[#e07a5f] hover:bg-[#f28c6b] cursor-pointer'
                }`}
              >
                {submitting && (
                  <motion.span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[linear-gradient(100deg,transparent_20%,rgba(255,255,255,0.42)_50%,transparent_80%)]"
                    initial={{ x: '-120%' }}
                    animate={{ x: '120%' }}
                    transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut' }}
                  />
                )}
                <span className="relative z-10 inline-flex items-center justify-center gap-2 whitespace-nowrap">
                  <AnimatePresence mode="wait" initial={false}>
                    {signedIn ? (
                      <motion.span
                        key="auth-submit-signed-in"
                        initial={{ opacity: 0, scale: 0.85 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.18, ease: [0.3, 1.6, 0.5, 1] }}
                        className="inline-flex items-center gap-2"
                      >
                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#140c09]/15">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                        {mode === 'signin' ? 'Signed in' : 'Account created'}
                      </motion.span>
                    ) : submitting ? (
                      <motion.span
                        key="auth-submit-busy"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.15 }}
                        className="inline-flex items-center gap-2"
                      >
                        <span
                          aria-hidden="true"
                          className="h-4 w-4 rounded-full border-2 border-[#140c09]/30 border-t-[#140c09] animate-spin"
                        />
                        {mode === 'signin' ? 'Taking you in...' : 'Creating account...'}
                      </motion.span>
                    ) : (
                      <motion.span
                        key="auth-submit-idle"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.15 }}
                      >
                        {mode === 'signin' ? 'Sign In' : 'Create Account'}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
              </motion.button>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              {mode === 'signin' && !signedIn && !submitting && (
                <motion.p
                  key={`auth-status-${signInStatus}`}
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.18 }}
                  className={`text-[11px] text-center inline-flex w-full items-center justify-center gap-1.5 ${
                    signInStatus === 'ready'
                      ? 'text-[#f28c6b]'
                      : signInStatus === 'almost'
                        ? 'text-[#cbd5e1]'
                        : 'text-[#94a3b8]'
                  }`}
                >
                  {signInStatus === 'ready' ? (
                    <Check className="h-3 w-3 shrink-0" strokeWidth={3} />
                  ) : (
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        signInStatus === 'almost' ? 'bg-[#e07a5f]' : 'bg-[#64748b]'
                      }`}
                    />
                  )}
                  {statusText}
                </motion.p>
              )}
            </AnimatePresence>
          </form>

          <div className="space-y-2 text-center">
            <button
              type="button"
              onClick={() => switchMode(mode === 'signin' ? 'register' : 'signin')}
              className="text-[11.5px] font-semibold text-[#f28c6b] hover:text-[#f8fafc] underline-offset-4 hover:underline cursor-pointer slotix-transition"
            >
              {mode === 'signin' ? 'Create an account' : 'Already have an account? Sign in'}
            </button>
            <p className="text-[11px] text-[#94a3b8] text-center leading-relaxed">
              Have a pending invite? Register or sign in with the exact invited email. The invite
              role and facility assignment will be applied automatically.
            </p>
          </div>
        </div>

        {/* Diagonal copper wipe blade on Sign In <-> Create Account switch */}
        {wipeKey > 0 && (
          <motion.div
            key={`card-wipe-${wipeKey}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 overflow-hidden rounded-2xl"
          >
            <motion.div
              initial={{ x: direction === 1 ? '-135%' : '135%' }}
              animate={{ x: direction === 1 ? '135%' : '-135%' }}
              transition={{ duration: 0.62, ease: [0.22, 1, 0.36, 1] }}
              className="absolute -inset-y-16 left-0 w-[70%] -skew-x-[20deg] bg-[linear-gradient(90deg,transparent_0%,rgba(9,10,13,0.55)_16%,rgba(224,122,95,0.16)_36%,rgba(224,122,95,0.5)_56%,rgba(242,140,107,0.85)_62%,rgba(224,122,95,0.22)_74%,transparent_100%)]"
            >
              <div className="absolute inset-y-0 right-[27%] w-[2px] bg-[#f28c6b] shadow-[0_0_18px_3px_rgba(224,122,95,0.75)]" />
            </motion.div>
          </motion.div>
        )}
      </motion.div>
      </div>
    </motion.div>
  );
}
