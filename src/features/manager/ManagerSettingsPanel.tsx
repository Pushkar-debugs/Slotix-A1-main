import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Cctv, Database, KeyRound, Lock, QrCode, Save, ShieldCheck, Sliders, UserCheck, UserCircle2 } from 'lucide-react';
import { MorphActionButton } from '../../components/MorphActionButton';
import { apiRequest } from '../../services/api';
import { useToast } from '../../components/Toast';
import { useAuth } from '../../context/AuthContext';
import { AvatarEditor } from '../../components/ProfileAvatar';
import { UpiSettingsForm } from '../../components/UpiSettingsForm';
import { CropStorageSettingsCard } from '../logbook/CropStorageSettingsCard';
import { StaggerView, TAB_CONTAINER_TRANSITION } from '../../components/StaggerView';

const inputClass =
  'w-full rounded-lg border border-white/[0.08] bg-[#0f1117] px-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b] outline-none transition-colors focus:border-[#e07a5f] focus:ring-2 focus:ring-[#e07a5f]/20';

type SettingsTab = 'profile' | 'password' | 'upi' | 'logbook';

type IconType = React.ComponentType<{ className?: string }>;

function SettingsHeading({
  icon: Icon,
  title,
  subtitle,
  badge,
  badgeIcon: BadgeIcon,
}: {
  icon: IconType;
  title: string;
  subtitle: string;
  badge: string;
  badgeIcon: IconType;
}) {
  return (
    <div className="relative flex items-start gap-3 pr-14">
      <span className="slotix-profile-icon">
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold text-[#f8fafc]">{title}</h2>
        <p className="mt-0.5 text-xs leading-relaxed text-[#94a3b8]">{subtitle}</p>
      </div>
      <span className="slotix-profile-badge">
        <BadgeIcon className="h-3 w-3" />
        {badge}
      </span>
    </div>
  );
}

/** The signed-in manager's own profile details and password. */
export function ManagerSettingsPanel() {
  const { notify } = useToast();
  const { profile, refreshProfile } = useAuth();
  const reducedMotion = useReducedMotion();
  const [tab, setTab] = useState<SettingsTab>('profile');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [profileFeedback, setProfileFeedback] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [passwordSaved, setPasswordSaved] = useState(false);
  const feedbackTimer = useRef<number | null>(null);
  const [profileForm, setProfileForm] = useState({ fullName: '', phone: '' });
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  useEffect(() => {
    if (!profile) return;
    setProfileForm({ fullName: profile.fullName ?? '', phone: profile.phone ?? '' });
  }, [profile]);

  useEffect(
    () => () => {
      if (feedbackTimer.current) window.clearTimeout(feedbackTimer.current);
    },
    []
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (feedbackTimer.current) {
      window.clearTimeout(feedbackTimer.current);
      feedbackTimer.current = null;
    }
    setBusyKey('profile');
    setProfileFeedback('saving');
    try {
      await apiRequest('/api/manager/profile', {
        method: 'PATCH',
        body: { fullName: profileForm.fullName, phone: profileForm.phone },
      });
      await refreshProfile();
      notify('Profile details saved.', 'success');
      setProfileFeedback('saved');
      feedbackTimer.current = window.setTimeout(() => {
        feedbackTimer.current = null;
        setProfileFeedback('idle');
      }, 1400);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save your profile.', 'error');
      setProfileFeedback('idle');
    } finally {
      setBusyKey(null);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      notify('The new passwords do not match.', 'error');
      return;
    }
    setPasswordSaved(false);
    setBusyKey('password');
    try {
      await apiRequest('/api/manager/profile/password', {
        method: 'PATCH',
        body: {
          currentPassword: passwordForm.currentPassword || undefined,
          newPassword: passwordForm.newPassword,
        },
      });
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPasswordSaved(true);
      notify('Password updated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update the password.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <StaggerView className="space-y-5">
      {/* Sub-navigation: one section at a time */}
      <nav className="slotix-profile-tabs" aria-label="Manager settings sections">
        {([
          { id: 'profile', label: 'Profile details', icon: UserCircle2 },
          { id: 'password', label: 'Change password', icon: KeyRound },
          { id: 'upi', label: 'UPI & QR settings', icon: QrCode },
          { id: 'logbook', label: 'Logbook & Crop Storage', icon: Database },
        ] as const).map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => setTab(entry.id)}
              aria-pressed={active}
              className={`slotix-profile-tab ${active ? 'is-active' : ''}`}
            >
              {active && (
                <motion.span
                  layout
                  layoutId="manager-settings-pill"
                  transition={{ type: 'spring', stiffness: 520, damping: 30, mass: 0.65 }}
                  className="slotix-subtab-pill"
                  aria-hidden="true"
                />
              )}
              <Icon className="h-3.5 w-3.5" />
              <span>{entry.label}</span>
            </button>
          );
        })}
      </nav>

      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={TAB_CONTAINER_TRANSITION}
          className="grid items-start gap-5 lg:grid-cols-2"
        >
        {tab === 'profile' && (
          <form
            onSubmit={handleSaveProfile}
            className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4 text-xs"
          >
            <SettingsHeading
              icon={UserCircle2}
              title="Profile details"
              subtitle="These details appear on the facility operations screens and in audit records."
              badge="Manager account"
              badgeIcon={Cctv}
            />

            <AvatarEditor profile={profile} />

            <label className="block space-y-1 text-[11px] text-[#94a3b8]">
              <span>Full name</span>
              <input
                required
                minLength={2}
                maxLength={100}
                value={profileForm.fullName}
                onChange={(e) => setProfileForm((prev) => ({ ...prev, fullName: e.target.value }))}
                className={inputClass}
              />
            </label>

            <label className="block space-y-1 text-[11px] text-[#94a3b8]">
              <span>Email</span>
              <input
                value={profile?.email ?? ''}
                readOnly
                disabled
                className={`${inputClass} opacity-60 cursor-not-allowed`}
              />
            </label>

            <label className="block space-y-1 text-[11px] text-[#94a3b8]">
              <span>Phone</span>
              <input
                maxLength={30}
                value={profileForm.phone}
                onChange={(e) => setProfileForm((prev) => ({ ...prev, phone: e.target.value }))}
                placeholder="+91 90000 00000"
                className={inputClass}
              />
            </label>

            <MorphActionButton
              type="submit"
              variant="copper"
              label="Save profile"
              actionIcon={Save}
              loadingIcon={<UserCheck className="h-4 w-4 animate-pulse" aria-hidden="true" />}
              holdMs={1400}
              loading={profileFeedback === 'saving'}
              success={profileFeedback === 'saved'}
              aria-label={
                profileFeedback === 'saving'
                  ? 'Saving profile'
                  : profileFeedback === 'saved'
                    ? 'Profile saved'
                    : undefined
              }
              className="w-full rounded-lg py-2.5"
            />
          </form>
        )}

        {tab === 'password' && (
          <form
            onSubmit={handleChangePassword}
            className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4 text-xs h-fit"
          >
            <SettingsHeading
              icon={KeyRound}
              title="Change password"
              subtitle="Use at least 8 characters. You stay signed in after the change."
              badge="Account security"
              badgeIcon={Lock}
            />

            <label className="block space-y-1 text-[11px] text-[#94a3b8]">
              <span>Current password</span>
              <input
                type="password"
                autoComplete="current-password"
                value={passwordForm.currentPassword}
                onChange={(e) =>
                  setPasswordForm((prev) => ({ ...prev, currentPassword: e.target.value }))
                }
                className={inputClass}
              />
            </label>

            <label className="block space-y-1 text-[11px] text-[#94a3b8]">
              <span>New password</span>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={passwordForm.newPassword}
                onChange={(e) =>
                  setPasswordForm((prev) => ({ ...prev, newPassword: e.target.value }))
                }
                className={inputClass}
              />
            </label>

            <label className="block space-y-1 text-[11px] text-[#94a3b8]">
              <span>Confirm new password</span>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={passwordForm.confirmPassword}
                onChange={(e) =>
                  setPasswordForm((prev) => ({ ...prev, confirmPassword: e.target.value }))
                }
                className={inputClass}
              />
            </label>

            <MorphActionButton
              type="submit"
              variant="copper"
              label="Update password"
              actionIcon={ShieldCheck}
              loading={busyKey === 'password'}
              success={passwordSaved}
              className="w-full rounded-lg py-2.5"
            />

            <p className="flex items-center gap-1.5 text-[10.5px] text-[#64748b]">
              <Sliders className="w-3 h-3" /> Password changes are written to the audit log.
            </p>
          </form>
        )}

        {tab === 'upi' && (
          <div className="max-w-xl">
            <UpiSettingsForm />
          </div>
        )}

        {tab === 'logbook' && (
          <div className="max-w-xl">
            <CropStorageSettingsCard />
          </div>
        )}
        </motion.div>
      </AnimatePresence>
    </StaggerView>
  );
}
