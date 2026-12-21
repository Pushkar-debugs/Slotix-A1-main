import { startTransition, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { BookOpen, Car, Cctv, KeyRound, Lock, RotateCcw, Save, ShieldCheck, UserCheck, UserRound } from 'lucide-react';
import { MorphActionButton } from '../../components/MorphActionButton';
import { apiRequest } from '../../services/api';
import { UserProfile } from '../../types/slotix';
import { AvatarEditor } from '../../components/ProfileAvatar';
import { StaggerView } from '../../components/StaggerView';
import { CropStorageSettingsCard } from '../logbook/CropStorageSettingsCard';
import {
  CardHeader,
  Field,
  Pill,
  card,
  inputClass,
} from './SuperAdminUI';

const PREF_KEY = 'slotix.superAdmin.preferences';

interface Preferences {
  notifyEmail: boolean;
  weeklyDigest: boolean;
  compactTables: boolean;
}

const DEFAULT_PREFERENCES: Preferences = {
  notifyEmail: true,
  weeklyDigest: false,
  compactTables: false,
};

type SettingsTab = 'profile' | 'password' | 'preferences' | 'logbook';

const SETTINGS_TABS: Array<{
  id: SettingsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'profile', label: 'Profile details', icon: UserRound },
  { id: 'password', label: 'Password', icon: KeyRound },
  { id: 'preferences', label: 'Preferences', icon: ShieldCheck },
  { id: 'logbook', label: 'Logbook & Crop Storage', icon: BookOpen },
];

function readPreferences(): Preferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(PREF_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    return { ...DEFAULT_PREFERENCES, ...(JSON.parse(raw) as Partial<Preferences>) };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

interface SettingsProfileProps {
  profile: UserProfile;
  onProfileUpdated?: () => Promise<boolean> | void;
}

export function SettingsProfile({ profile, onProfileUpdated }: SettingsProfileProps) {
  const [tab, setTab] = useState<SettingsTab>('profile');
  const [fullName, setFullName] = useState(profile.fullName);
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [preferences, setPreferences] = useState(readPreferences);

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  useEffect(() => {
    setFullName(profile.fullName);
    setPhone(profile.phone ?? '');
  }, [profile.fullName, profile.phone]);

  const togglePreference = (key: keyof Preferences) => {
    const next = { ...preferences, [key]: !preferences[key] };
    setPreferences(next);
    try {
      window.localStorage.setItem(PREF_KEY, JSON.stringify(next));
    } catch {
      // Preferences fall back to defaults on the next visit.
    }
  };

  const saveProfile = async () => {
    setError(null);
    setNotice(null);
    setProfileSaved(false);
    if (fullName.trim().length < 2) {
      setError('Enter your full name.');
      return;
    }
    setSavingProfile(true);
    try {
      await apiRequest('/api/super-admin/profile', {
        method: 'PATCH',
        body: { fullName: fullName.trim(), phone: phone.trim() },
      });
      await onProfileUpdated?.();
      setProfileSaved(true);
      setNotice('Profile saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async () => {
    setError(null);
    setNotice(null);
    setPasswordSaved(false);
    if (newPassword.length < 8) {
      setError('The new password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The new password and the confirmation do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest('/api/super-admin/profile/password', {
        method: 'PATCH',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSaved(true);
      setNotice('Password updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update the password.');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <StaggerView className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-bold tracking-tight text-[#f8fafc]">Settings &amp; Profile</h1>
        <p className="mt-1 text-xs text-[#94a3b8]">
          Your owner account details, password and console preferences
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-[#f43f5e]/25 bg-[#f43f5e]/10 px-4 py-3 text-xs text-[#f43f5e]">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-[#f28c6b]/25 bg-[#f28c6b]/10 px-4 py-3 text-xs text-[#f28c6b]">
          {notice}
        </div>
      )}

      {/* Sub-navigation: one section at a time */}
      <nav className="slotix-profile-tabs" aria-label="Super Admin settings sections">
        {SETTINGS_TABS.map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => startTransition(() => setTab(entry.id))}
              aria-pressed={active}
              className={`slotix-profile-tab ${active ? 'is-active' : ''}`}
            >
              {active && (
                <motion.span
                  layout
                  layoutId="superadmin-settings-pill"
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

      {tab === 'profile' && (
        <section className={`${card} slotix-profile-card slotix-tab-in max-w-2xl`}>
          <CardHeader
            title="Profile details"
            subtitle="Name, email, phone and avatar for this account"
            right={
              <div className="flex items-center gap-2">
                <span className="slotix-profile-badge">
                  <Car className="h-3 w-3" />
                  Owner account
                </span>
                <span className="slotix-profile-icon !h-8 !w-8">
                  <UserRound className="h-4 w-4" />
                </span>
              </div>
            }
          />
          <div className="space-y-4 p-5">
            <AvatarEditor profile={profile} />

            <Field label="Full name">
              <input
                className={inputClass}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Owner name"
              />
            </Field>
            <Field label="Email address" hint="Your sign-in identity. It cannot be changed here.">
              <input className={inputClass} value={profile.email} disabled readOnly />
            </Field>
            <Field label="Phone">
              <input
                className={inputClass}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98200 00000"
              />
            </Field>
            <div className="flex items-center justify-between gap-2">
              <Pill tone="mint">Super Admin</Pill>
              <MorphActionButton
                type="button"
                variant="primary"
                size="sm"
                label="Save profile"
                actionIcon={Save}
                loadingIcon={<UserCheck className="h-4 w-4 animate-pulse" aria-hidden="true" />}
                loading={savingProfile}
                success={profileSaved}
                onClick={(event) => {
                  event.preventDefault();
                  void saveProfile();
                }}
                className="rounded-lg px-4 py-2"
              />
            </div>
          </div>
        </section>
      )}

      {tab === 'password' && (
        <section className={`${card} slotix-profile-card slotix-tab-in max-w-2xl`}>
          <CardHeader
            title="Password"
            subtitle="Use at least 8 characters"
            right={
              <div className="flex items-center gap-2">
                <span className="slotix-profile-badge">
                  <Lock className="h-3 w-3" />
                  Account security
                </span>
                <span className="slotix-profile-icon !h-8 !w-8">
                  <KeyRound className="h-4 w-4" />
                </span>
              </div>
            }
          />
          <div className="space-y-3 p-5">
            <Field label="Current password" hint="Leave empty if this account never had one.">
              <input
                className={inputClass}
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>
            <Field label="New password">
              <input
                className={inputClass}
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>
            <Field label="Confirm new password">
              <input
                className={inputClass}
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>
            <div className="flex justify-end">
              <MorphActionButton
                type="button"
                variant="primary"
                size="sm"
                label="Update password"
                actionIcon={ShieldCheck}
                loading={savingPassword}
                success={passwordSaved}
                onClick={(event) => {
                  event.preventDefault();
                  void changePassword();
                }}
                className="rounded-lg px-4 py-2"
              />
            </div>
          </div>
        </section>
      )}

      {tab === 'logbook' && (
        <section className={`${card} slotix-profile-card slotix-tab-in max-w-2xl`}>
          <CropStorageSettingsCard />
        </section>
      )}

      {tab === 'preferences' && (
        <section className={`${card} slotix-profile-card slotix-tab-in max-w-2xl`}>
          <CardHeader
            title="Preferences"
            subtitle="Saved on this device"
            right={
              <div className="flex items-center gap-2">
                <span className="slotix-profile-badge">
                  <Cctv className="h-3 w-3" />
                  Console prefs
                </span>
                <span className="slotix-profile-icon !h-8 !w-8">
                  <ShieldCheck className="h-4 w-4" />
                </span>
              </div>
            }
          />
          <div className="divide-y divide-white/[0.05]">
            {(
              [
                ['notifyEmail', 'Email alerts', 'Send platform alerts to your inbox'],
                ['weeklyDigest', 'Weekly digest', 'One summary of platform activity each week'],
                ['compactTables', 'Compact tables', 'Show more rows on each screen'],
              ] as [keyof Preferences, string, string][]
            ).map(([key, label, hint]) => (
              <div key={key} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#f8fafc]">{label}</div>
                  <div className="text-[10px] text-[#526074]">{hint}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={preferences[key]}
                  onClick={() => togglePreference(key)}
                  className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                    preferences[key] ? 'bg-[#f28c6b]' : 'bg-white/[0.12]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full bg-[#090a0d] transition-all ${
                      preferences[key] ? 'left-[18px]' : 'left-0.5'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] px-5 py-3">
            <span className="text-[10px] text-[#526074]">
              Preferences stay in this browser only.
            </span>
            <MorphActionButton
              type="button"
              variant="secondary"
              size="sm"
              label="Reset"
              actionIcon={RotateCcw}
              onClick={() => {
                setPreferences(DEFAULT_PREFERENCES);
                try {
                  window.localStorage.setItem(PREF_KEY, JSON.stringify(DEFAULT_PREFERENCES));
                } catch {
                  // Nothing to store.
                }
              }}
            />
          </div>
        </section>
      )}
    </StaggerView>
  );
}
