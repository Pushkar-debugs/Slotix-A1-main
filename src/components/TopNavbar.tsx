import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Building2,
  CarFront,
  ChevronDown,
  HelpCircle,
  LogIn,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  UserCircle2,
  Car,
  Zap,
} from 'lucide-react';
import { AppRole, AssignedLocationSummary, UserProfile } from '../types/slotix';
import { SlotixLogo } from './ui/SlotixUI';
import { useDemoSimulation } from '../context/DemoSimulationContext';
import type { ShellNavId } from './AppShell';
import { ProfileAvatar } from './ProfileAvatar';
import { CommandKeycap } from './optical/CommandSheet';
import { SoundToggle } from './SoundToggle';
import { GlassDropdown, type GlassDropdownItem } from './GlassSelect';

type HeaderMenu = 'facility' | 'workspace' | 'user' | null;

export interface TopNavbarProps {
  /** Active destination, used for the breadcrumb crossfade key and ops scoping. */
  activeNav: ShellNavId;
  /** Parent context, e.g. "Manager Ops". */
  parentLabel: string;
  /** Current page title in sentence case, e.g. "AI & CCTV monitoring". */
  currentTitle: string;
  profile: UserProfile | null;
  effectiveRole: AppRole;
  assignedLocations: AssignedLocationSummary[];
  authLoading: boolean;
  /** True when the scrolling content passed 8px; tightens the bottom hairline. */
  scrolled: boolean;
  /** Hides the compact brand mark while the welcome logo flies into place. */
  brandLogoHidden?: boolean;
  onOpenMobileMenu: () => void;
  onOpenPalette: () => void;
  onOpenAuthModal: () => void;
  onLogout: () => void;
  onSelectNav: (nav: ShellNavId) => void;
  onSwitchAdminRole: (role: AppRole) => void;
}

const EASE = [0.22, 1, 0.36, 1] as const;

const ROLE_LABEL: Record<AppRole, string> = {
  admin: 'Admin',
  parking_manager: 'Manager',
  normal_user: 'Customer',
  super_admin: 'Super Admin',
};

const WORKSPACE_OPTIONS: Array<{
  role: AppRole;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { role: 'admin', label: 'Admin Console', subtitle: 'Platform, users and audit', icon: ShieldCheck },
  { role: 'parking_manager', label: 'Manager Ops', subtitle: 'Live facility operations', icon: Building2 },
  { role: 'normal_user', label: 'My Parking', subtitle: 'Sessions, bookings and payments', icon: CarFront },
];

function formatClock(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('en-IN', { hour12: false });
}

/**
 * Sticky 56px top bar. Owns the breadcrumb, quick switcher, telemetry pills,
 * workspace switcher and the user profile menu. Popovers are mutually exclusive.
 */
export function TopNavbar({
  activeNav,
  parentLabel,
  currentTitle,
  profile,
  effectiveRole,
  assignedLocations,
  authLoading,
  scrolled,
  brandLogoHidden = false,
  onOpenMobileMenu,
  onOpenPalette,
  onOpenAuthModal,
  onLogout,
  onSelectNav,
  onSwitchAdminRole,
}: TopNavbarProps) {
  const { enabled: demoEnabled, toggle: toggleDemoSimulation } = useDemoSimulation();
  const reducedMotion = useReducedMotion();
  const [openMenu, setOpenMenu] = useState<HeaderMenu>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // ANPR heartbeat: the manager workspace reports every successful poll.
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [syncPulse, setSyncPulse] = useState(false);
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Facility filter is limited to the signed-in account's assigned facilities.
  const facilities = useMemo(
    () =>
      assignedLocations.map((location) => ({
        id: location.locationId,
        code: location.code,
        name: location.name,
        status: 'active',
      })),
    [assignedLocations]
  );
  const [selectedFacilityId, setSelectedFacilityId] = useState<number | null>(null);

  const canReadLiveData =
    Boolean(profile) && (effectiveRole === 'admin' || effectiveRole === 'parking_manager');

  // Telemetry and facility controls belong to operational workspaces only.
  const isOpsWorkspace =
    activeNav === 'manager' ||
    activeNav.startsWith('manager_') ||
    activeNav.startsWith('admin_');

  useEffect(() => {
    const handler = () => {
      setLastSync(Date.now());
      setSyncPulse(true);
    };
    window.addEventListener('slotix:telemetry-sync', handler);
    return () => window.removeEventListener('slotix:telemetry-sync', handler);
  }, []);

  useEffect(() => {
    if (!syncPulse) return;
    const timer = window.setTimeout(() => setSyncPulse(false), 900);
    return () => window.clearTimeout(timer);
  }, [syncPulse]);

  // Default to the account's assigned facility; never keep another user's pick.
  useEffect(() => {
    if (facilities.length === 0) {
      setSelectedFacilityId(null);
      return;
    }
    const ids = facilities.map((facility) => facility.id);
    setSelectedFacilityId((prev) => {
      if (prev && ids.includes(prev)) return prev;
      let stored: number | null = null;
      try {
        const raw = Number(window.localStorage.getItem('slotix.active-facility') || '');
        if (Number.isInteger(raw) && raw > 0) stored = raw;
      } catch {
        // Storage unavailable (private mode).
      }
      const next = stored && ids.includes(stored) ? stored : ids[0];
      try {
        window.localStorage.setItem('slotix.active-facility', String(next));
      } catch {
        // Storage unavailable (private mode).
      }
      return next;
    });
  }, [facilities]);

  const selectedFacility = useMemo(
    () =>
      facilities.find((facility) => facility.id === selectedFacilityId) ??
      facilities[0] ??
      null,
    [facilities, selectedFacilityId]
  );

  const workspaceOptions = useMemo(
    () => (profile?.role === 'admin' ? WORKSPACE_OPTIONS : []),
    [profile?.role]
  );
  const activeWorkspace =
    WORKSPACE_OPTIONS.find((option) => option.role === effectiveRole) ?? WORKSPACE_OPTIONS[0];
  const WorkspaceIcon = activeWorkspace.icon;

  const goTo = (nav: ShellNavId) => {
    setOpenMenu(null);
    onSelectNav(nav);
  };

  const selectFacility = (locationId: number | null) => {
    setSelectedFacilityId(locationId);
    setOpenMenu(null);
    if (locationId !== null) {
      window.localStorage.setItem('slotix.active-facility', String(locationId));
      window.dispatchEvent(new CustomEvent('slotix:select-facility', { detail: { locationId } }));
    } else {
      window.localStorage.removeItem('slotix.active-facility');
    }
  };

  const facilityItems = useMemo<GlassDropdownItem[]>(() => {
    const list: GlassDropdownItem[] = [];
    if (facilities.length > 1) {
      list.push({
        id: 'facility-all',
        label: 'All assigned facilities',
        subtitle: 'Every facility in your scope',
        icon: Building2,
        active: selectedFacilityId === null,
        onSelect: () => selectFacility(null),
      });
    }
    facilities.forEach((facility, index) => {
      list.push({
        id: `facility-${facility.id}`,
        label: facility.name,
        subtitle: facility.code,
        icon: Building2,
        active: selectedFacilityId === facility.id,
        dividerBefore: facilities.length > 1 && index === 0,
        onSelect: () => selectFacility(facility.id),
      });
    });
    return list;
  }, [facilities, selectedFacilityId]);

  const workspaceItems = useMemo<GlassDropdownItem[]>(
    () =>
      workspaceOptions.map((option) => ({
        id: `workspace-${option.role}`,
        label: option.label,
        subtitle: option.subtitle,
        icon: option.icon,
        active: option.role === effectiveRole,
        onSelect: () => {
          if (option.role !== effectiveRole) onSwitchAdminRole(option.role);
        },
      })),
    [workspaceOptions, effectiveRole, onSwitchAdminRole],
  );

  const userMenuItems = useMemo<GlassDropdownItem[]>(
    () => [
      {
        id: 'nav-profile',
        label: 'Profile & Support',
        icon: UserCircle2,
        onSelect: () => goTo('profile'),
      },
      {
        id: 'nav-vehicles',
        label: 'My Vehicles',
        icon: Car,
        onSelect: () => goTo('vehicles'),
      },
      {
        id: 'nav-quick-switch',
        label: 'Quick switch',
        subtitle: '⌘K',
        icon: Search,
        onSelect: () => onOpenPalette(),
      },
    ],
    [onOpenPalette],
  );

  // The Live sonar ring runs only while the app is online, in live mode, and
  // (for ops workspaces) after at least one successful telemetry sync.
  const liveConnected =
    online && !demoEnabled && (!(isOpsWorkspace && canReadLiveData) || Boolean(lastSync));
  const chevronTransition = { duration: reducedMotion ? 0 : 0.15, ease: EASE };

  return (
    <header
      className={`slotix-print-hide sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b bg-[#090a0d]/88 px-3 backdrop-blur-md transition-colors duration-200 sm:gap-3 sm:px-4 lg:px-6 ${
        scrolled ? 'border-white/[0.11]' : 'border-white/[0.07]'
      }`}
    >
      <div ref={rootRef} className="contents">
        {/* Left zone: mobile trigger, compact brand, breadcrumb */}
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#94a3b8] hover:bg-[#1a1e28] hover:text-[#f8fafc] slotix-transition cursor-pointer lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </motion.button>
          <div className="flex shrink-0 items-center gap-2">
            <span data-slotix-brand-target="topbar" className="inline-flex shrink-0">
              <SlotixLogo className={`h-7 w-7 ${brandLogoHidden ? 'opacity-0' : ''}`} />
            </span>
            <span className="hidden whitespace-nowrap text-sm font-semibold tracking-[-0.01em] text-[#f8fafc] xl:inline">
              Slotix <span className="text-[#e07a5f]">Ecosystem</span>
            </span>
          </div>
          <span className="hidden h-4 w-px shrink-0 bg-white/[0.08] sm:block" aria-hidden="true" />
          <AnimatePresence mode="wait" initial={false}>
            {/* Breadcrumb, not a heading: each page renders the single <h1>. */}
            <motion.div
              key={activeNav}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -3 }}
              transition={{ duration: 0.16, ease: EASE }}
              className="flex min-w-0 items-center gap-1.5"
            >
              <span className="hidden shrink-0 truncate text-xs font-medium text-[#94a3b8] sm:block">
                {parentLabel}
              </span>
              <span
                className="hidden shrink-0 text-xs text-[#64748b] sm:block"
                aria-hidden="true"
              >
                ·
              </span>
              <span className="truncate text-sm font-semibold tracking-[-0.02em] text-[#f8fafc]">
                {currentTitle}
              </span>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Right zones: search, ops controls, workspace and profile */}
        <div className="flex shrink-0 items-center gap-2">
          {/* Global search / command palette: smoked-glass keycap trigger */}
          <CommandKeycap
            onOpen={() => {
              setOpenMenu(null);
              onOpenPalette();
            }}
          />

          {/* Facility switcher + ANPR heartbeat (ops workspaces only) */}
          {isOpsWorkspace && canReadLiveData && (
            <>
              <GlassDropdown
                open={openMenu === 'facility'}
                onOpenChange={(next) => setOpenMenu(next ? 'facility' : null)}
                items={facilityItems}
                searchable={facilities.length > 5}
                searchPlaceholder="Filter facilities..."
                emptyLabel="No assigned facilities yet."
                minMenuWidth={256}
                ariaLabel="Facility filter"
                className="hidden sm:block"
                trigger={({ open, toggle, onKeyDown }) => (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={toggle}
                    onKeyDown={onKeyDown}
                    aria-haspopup="menu"
                    aria-expanded={open}
                    title="Filter the workspace by facility"
                    className={`inline-flex h-8 max-w-[200px] items-center gap-1.5 rounded-xl border bg-[#13151B]/90 px-2.5 text-[11px] font-medium text-[#cbd5e1] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] hover:border-[#E07A5F]/50 hover:text-[#f8fafc] focus-visible:outline-none focus-visible:border-[#E07A5F]/60 slotix-transition cursor-pointer ${
                      open ? 'border-[#E07A5F]/60 text-[#f8fafc]' : 'border-[#2A2E39]'
                    }`}
                  >
                    <Building2 className={`h-3.5 w-3.5 shrink-0 ${open ? 'text-[#F28C6B]' : 'text-[#94a3b8]'}`} />
                    <span className="truncate">
                      {selectedFacility
                        ? selectedFacility.code
                        : facilities.length === 0
                          ? 'No facility'
                          : 'Select facility'}
                    </span>
                    <motion.span
                      animate={{ rotate: open ? 180 : 0 }}
                      transition={chevronTransition}
                      className="grid shrink-0 place-items-center"
                      aria-hidden="true"
                    >
                      <ChevronDown className={`h-3 w-3 ${open ? 'text-[#F28C6B]' : 'text-[#64748b]'}`} />
                    </motion.span>
                  </motion.button>
                )}
              />

              <span
                title="Time of the last ANPR telemetry poll"
                className={`hidden h-8 items-center gap-1.5 rounded-lg border bg-[#13151b] px-2.5 text-[10.5px] text-[#94a3b8] transition-colors duration-300 sm:inline-flex ${
                  syncPulse ? 'border-[rgba(224,122,95,0.35)]' : 'border-white/[0.08]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    lastSync ? 'bg-[#10b981] slotix-live-dot' : 'bg-[#64748b]'
                  }`}
                />
                <span className="obs-mono tabular-nums">
                  {lastSync ? formatClock(lastSync) : 'No sync'}
                </span>
              </span>
            </>
          )}

          {/* Interface sound toggle */}
          <span className="hidden sm:inline-flex">
            <SoundToggle />
          </span>

          {/* Environment badge */}
          <button
            type="button"
            onClick={toggleDemoSimulation}
            aria-pressed={demoEnabled}
            aria-label="Toggle demo simulation"
            title={
              demoEnabled
                ? 'Demo Mode is ON: sample data is shown. Double-click the sidebar logo or click here to turn it off.'
                : 'Live mode: real data only. Double-click the sidebar logo or click here to turn Demo Mode on.'
            }
            className={`hidden h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium slotix-transition cursor-pointer sm:inline-flex ${
              demoEnabled
                ? 'border-amber-500/25 bg-amber-500/10 text-amber-300'
                : 'border-white/[0.08] bg-[#13151b] text-[#94a3b8] hover:border-white/[0.15] hover:text-[#f8fafc]'
            }`}
          >
            <span
              aria-hidden="true"
              className="relative inline-flex h-1.5 w-1.5 shrink-0 items-center justify-center"
            >
              {liveConnected && <span className="slotix-sonar-ring" />}
              <span
                className={`relative h-1.5 w-1.5 rounded-full ${
                  demoEnabled ? 'bg-amber-400' : online ? 'bg-[#10b981]' : 'bg-[#64748b]'
                }`}
              />
            </span>
            {demoEnabled ? 'Demo ON' : 'Live'}
          </button>

          {/* Vertical hairline before identity controls */}
          {profile && (
            <span className="hidden h-5 w-px shrink-0 bg-white/[0.08] sm:block" aria-hidden="true" />
          )}

          {authLoading ? (
            <span className="whitespace-nowrap text-xs text-[#94a3b8]">Checking session…</span>
          ) : profile ? (
            <>
              {/* Workspace switcher (admins only) */}
              {workspaceOptions.length > 0 && (
                <GlassDropdown
                  open={openMenu === 'workspace'}
                  onOpenChange={(next) => setOpenMenu(next ? 'workspace' : null)}
                  items={workspaceItems}
                  minMenuWidth={256}
                  ariaLabel="Switch workspace"
                  className="hidden sm:block"
                  trigger={({ open, toggle, onKeyDown }) => (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      onClick={toggle}
                      onKeyDown={onKeyDown}
                      aria-haspopup="menu"
                      aria-expanded={open}
                      title="Switch workspace"
                      className={`inline-flex h-8 items-center gap-1.5 rounded-xl border bg-[#13151B]/90 px-2.5 text-xs font-medium text-[#e07a5f] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] hover:border-[#E07A5F]/50 focus-visible:outline-none focus-visible:border-[#E07A5F]/60 slotix-transition cursor-pointer ${
                        open ? 'border-[#E07A5F]/60' : 'border-[#2A2E39]'
                      }`}
                    >
                      <WorkspaceIcon className="h-3.5 w-3.5 shrink-0" />
                      <span className="max-w-[120px] truncate">{activeWorkspace.label}</span>
                      <motion.span
                        animate={{ rotate: open ? 180 : 0 }}
                        transition={chevronTransition}
                        className="grid shrink-0 place-items-center"
                        aria-hidden="true"
                      >
                        <ChevronDown className="h-3 w-3" />
                      </motion.span>
                    </motion.button>
                  )}
                />
              )}

              {/* User profile menu */}
              <GlassDropdown
                open={openMenu === 'user'}
                onOpenChange={(next) => setOpenMenu(next ? 'user' : null)}
                items={userMenuItems}
                minMenuWidth={244}
                ariaLabel="User menu"
                trigger={({ open, toggle, onKeyDown }) => (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={toggle}
                    onKeyDown={onKeyDown}
                    aria-haspopup="menu"
                    aria-expanded={open}
                    aria-label="Open user menu"
                    className={`inline-flex h-8 items-center gap-2 rounded-xl border bg-[#13151B]/90 px-1.5 text-xs font-medium text-[#f8fafc] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] hover:border-[#E07A5F]/50 focus-visible:outline-none focus-visible:border-[#E07A5F]/60 slotix-transition cursor-pointer sm:pr-2.5 ${
                      open ? 'border-[#E07A5F]/60' : 'border-[#2A2E39]'
                    }`}
                  >
                    <ProfileAvatar profile={profile} className="h-[22px] w-[22px] text-[10px]" />
                    <span className="hidden max-w-[120px] truncate sm:inline">
                      {profile.fullName.split(' ')[0]}
                    </span>
                    <motion.span
                      animate={{ rotate: open ? 180 : 0 }}
                      transition={chevronTransition}
                      className="hidden shrink-0 place-items-center sm:grid"
                      aria-hidden="true"
                    >
                      <ChevronDown className={`h-3 w-3 ${open ? 'text-[#F28C6B]' : 'text-[#64748b]'}`} />
                    </motion.span>
                  </motion.button>
                )}
                header={
                  <>
                    <div className="px-2.5 pb-2 pt-1.5">
                      <div className="truncate text-[12.5px] font-semibold text-[#f8fafc]">
                        {profile.fullName}
                      </div>
                      <div className="truncate text-[11px] text-[#94a3b8]">{profile.email}</div>
                      <div className="mt-2 flex items-center gap-1.5">
                        <span className="rounded-full border border-white/[0.08] bg-[#1a1e28] px-1.5 py-0.5 text-[10px] font-medium text-[#cbd5e1]">
                          {ROLE_LABEL[effectiveRole]}
                        </span>
                        <span className="flex items-center gap-1 text-[10px] text-[#64748b]">
                          <span
                            aria-hidden="true"
                            className="h-1 w-1 rounded-full bg-[#e07a5f]"
                          />
                          Session active
                        </span>
                      </div>
                    </div>
                    <div className="my-1 h-px bg-white/[0.07]" aria-hidden="true" />
                  </>
                }
                footer={
                  <>
                    {/* Narrow screens keep workspace and demo controls here */}
                    <div className="sm:hidden">
                      <div className="my-1 h-px bg-white/[0.07]" aria-hidden="true" />
                      <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748b]">
                        Environment
                      </div>
                      <button
                        type="button"
                        onClick={toggleDemoSimulation}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#cbd5e1] hover:bg-white/[0.04] hover:text-[#f8fafc] slotix-transition cursor-pointer"
                      >
                        <Zap
                          className={`h-3.5 w-3.5 shrink-0 ${
                            demoEnabled ? 'text-amber-300' : 'text-[#94a3b8]'
                          }`}
                        />
                        <span className="flex-1 truncate">
                          {demoEnabled ? 'Demo mode on' : 'Demo mode off'}
                        </span>
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full ${
                            demoEnabled ? 'bg-amber-400' : 'bg-[#64748b]'
                          }`}
                        />
                      </button>

                      {workspaceOptions.length > 1 && (
                        <>
                          <div className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748b]">
                            Workspace
                          </div>
                          {workspaceOptions.map((option) => {
                            const Icon = option.icon;
                            const active = option.role === effectiveRole;
                            return (
                              <button
                                key={option.role}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenu(null);
                                  if (option.role !== effectiveRole) onSwitchAdminRole(option.role);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left slotix-transition cursor-pointer hover:bg-white/[0.04]"
                              >
                                <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#F28C6B]' : 'text-[#94a3b8]'}`} />
                                <span className="min-w-0 flex-1">
                                  <span className={`block truncate text-[12px] font-medium ${active ? 'text-[#F28C6B]' : 'text-[#f8fafc]'}`}>
                                    {option.label}
                                  </span>
                                  <span className="block truncate text-[10.5px] text-[#64748b]">
                                    {option.subtitle}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </>
                      )}
                    </div>

                    <div className="my-1 h-px bg-white/[0.07]" aria-hidden="true" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenu(null);
                        onLogout();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] text-rose-300 hover:bg-rose-500/10 hover:text-rose-200 slotix-transition cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5 shrink-0" />
                      Sign out
                    </button>
                  </>
                }
              />
            </>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onOpenAuthModal}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#e07a5f] px-3 text-xs font-medium text-[#140c09] hover:bg-[#f28c6b] cursor-pointer"
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign in
            </motion.button>
          )}
        </div>
      </div>
    </header>
  );
}

export default TopNavbar;
