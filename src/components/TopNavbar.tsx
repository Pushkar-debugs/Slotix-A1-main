import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Building2,
  CarFront,
  Check,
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
  const [openMenu, setOpenMenu] = useState<HeaderMenu>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // ANPR heartbeat: the manager workspace reports every successful poll.
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [syncPulse, setSyncPulse] = useState(false);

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

  // One popover at a time, closed by Escape or a click outside the bar.
  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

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

  const popoverTransition = { duration: 0.15, ease: EASE };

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
              <div className="relative hidden sm:block">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={() =>
                    setOpenMenu((prev) => (prev === 'facility' ? null : 'facility'))
                  }
                  aria-haspopup="menu"
                  aria-expanded={openMenu === 'facility'}
                  title="Filter the workspace by facility"
                  className="inline-flex h-8 max-w-[200px] items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#13151b] px-2.5 text-[11px] font-medium text-[#cbd5e1] hover:border-white/[0.15] hover:bg-[#1a1e28] slotix-transition cursor-pointer"
                >
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-[#94a3b8]" />
                  <span className="truncate">
                    {selectedFacility
                      ? selectedFacility.code
                      : facilities.length === 0
                        ? 'No facility'
                        : 'Select facility'}
                  </span>
                  <motion.span
                    animate={{ rotate: openMenu === 'facility' ? 180 : 0 }}
                    transition={{ duration: 0.15, ease: EASE }}
                    className="grid shrink-0 place-items-center"
                    aria-hidden="true"
                  >
                    <ChevronDown className="h-3 w-3 text-[#64748b]" />
                  </motion.span>
                </motion.button>

                <AnimatePresence>
                  {openMenu === 'facility' && (
                    <motion.div
                      role="menu"
                      aria-label="Facility filter"
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={popoverTransition}
                      className="obs-scroll absolute right-0 top-full z-50 mt-2 max-h-[280px] w-64 overflow-y-auto rounded-xl border border-white/[0.1] bg-[#13151b] p-1.5 shadow-2xl"
                    >
                      {facilities.length > 1 && (
                        <>
                          <PopoverItem
                            active={selectedFacilityId === null}
                            icon={Building2}
                            label="All assigned facilities"
                            subtitle="Every facility in your scope"
                            onClick={() => selectFacility(null)}
                          />
                          <div className="my-1 h-px bg-white/[0.07]" aria-hidden="true" />
                        </>
                      )}
                      {facilities.map((facility) => (
                        <PopoverItem
                          key={facility.id}
                          active={selectedFacilityId === facility.id}
                          icon={Building2}
                          label={facility.name}
                          subtitle={facility.code}
                          onClick={() => selectFacility(facility.id)}
                        />
                      ))}
                      {facilities.length === 0 && (
                        <div className="px-2.5 py-2 text-[11px] text-[#64748b]">
                          No assigned facilities yet.
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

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
              className={`h-1.5 w-1.5 rounded-full ${
                demoEnabled ? 'bg-amber-400' : 'bg-[#10b981]'
              }`}
            />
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
                <div className="relative hidden sm:block">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() =>
                      setOpenMenu((prev) => (prev === 'workspace' ? null : 'workspace'))
                    }
                    aria-haspopup="menu"
                    aria-expanded={openMenu === 'workspace'}
                    title="Switch workspace"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#13151b] px-2.5 text-xs font-medium text-[#e07a5f] hover:border-white/[0.15] hover:bg-[#1a1e28] slotix-transition cursor-pointer"
                  >
                    <WorkspaceIcon className="h-3.5 w-3.5 shrink-0" />
                    <span className="max-w-[120px] truncate">{activeWorkspace.label}</span>
                    <motion.span
                      animate={{ rotate: openMenu === 'workspace' ? 180 : 0 }}
                      transition={{ duration: 0.15, ease: EASE }}
                      className="grid shrink-0 place-items-center"
                      aria-hidden="true"
                    >
                      <ChevronDown className="h-3 w-3" />
                    </motion.span>
                  </motion.button>

                  <AnimatePresence>
                    {openMenu === 'workspace' && (
                      <motion.div
                        role="menu"
                        aria-label="Switch workspace"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={popoverTransition}
                        className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-white/[0.1] bg-[#13151b] p-1.5 shadow-2xl"
                      >
                        {workspaceOptions.map((option) => (
                          <PopoverItem
                            key={option.role}
                            active={option.role === effectiveRole}
                            icon={option.icon}
                            label={option.label}
                            subtitle={option.subtitle}
                            onClick={() => {
                              setOpenMenu(null);
                              if (option.role !== effectiveRole) onSwitchAdminRole(option.role);
                            }}
                          />
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {/* User profile menu */}
              <div className="relative">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={() => setOpenMenu((prev) => (prev === 'user' ? null : 'user'))}
                  aria-haspopup="menu"
                  aria-expanded={openMenu === 'user'}
                  aria-label="Open user menu"
                  className="inline-flex h-8 items-center gap-2 rounded-lg border border-white/[0.08] bg-[#13151b] px-1.5 text-xs font-medium text-[#f8fafc] hover:border-white/[0.15] hover:bg-[#1a1e28] slotix-transition cursor-pointer sm:pr-2.5"
                >
                  <ProfileAvatar profile={profile} className="h-[22px] w-[22px] text-[10px]" />
                  <span className="hidden max-w-[120px] truncate sm:inline">
                    {profile.fullName.split(' ')[0]}
                  </span>
                  <ChevronDown className="hidden h-3 w-3 text-[#64748b] sm:block" aria-hidden="true" />
                </motion.button>

                <AnimatePresence>
                  {openMenu === 'user' && (
                    <motion.div
                      role="menu"
                      aria-label="User menu"
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={popoverTransition}
                      className="absolute right-0 top-full z-50 mt-2 w-60 rounded-xl border border-white/[0.1] bg-[#13151b] p-1.5 shadow-2xl"
                    >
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

                      <PopoverItem
                        icon={UserCircle2}
                        label="Profile & Support"
                        onClick={() => goTo('profile')}
                      />
                      <PopoverItem
                        icon={Car}
                        label="My Vehicles"
                        onClick={() => goTo('vehicles')}
                      />
                      <PopoverItem
                        icon={Search}
                        label="Quick switch"
                        subtitle="⌘K"
                        onClick={() => {
                          setOpenMenu(null);
                          onOpenPalette();
                        }}
                      />

                      {/* Narrow screens keep workspace and demo controls here */}
                      <div className="sm:hidden">
                        <div className="my-1 h-px bg-white/[0.07]" aria-hidden="true" />
                        <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748b]">
                          Environment
                        </div>
                        <button
                          type="button"
                          onClick={toggleDemoSimulation}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#cbd5e1] hover:bg-[#1a1e28] hover:text-[#f8fafc] slotix-transition cursor-pointer"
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
                            {workspaceOptions.map((option) => (
                              <PopoverItem
                                key={option.role}
                                active={option.role === effectiveRole}
                                icon={option.icon}
                                label={option.label}
                                subtitle={option.subtitle}
                                onClick={() => {
                                  setOpenMenu(null);
                                  if (option.role !== effectiveRole) onSwitchAdminRole(option.role);
                                }}
                              />
                            ))}
                          </>
                        )}
                      </div>

                      <div className="my-1 h-px bg-white/[0.07]" aria-hidden="true" />
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          onLogout();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] text-rose-300 hover:bg-rose-500/10 hover:text-rose-200 slotix-transition cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5 shrink-0" />
                        Sign out
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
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

interface PopoverItemProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  subtitle?: string;
  active?: boolean;
  onClick: () => void;
}

/** One row inside a header popover: icon, label, optional line, active check. */
function PopoverItem({ icon: Icon, label, subtitle, active, onClick }: PopoverItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left slotix-transition cursor-pointer hover:bg-[#1a1e28]"
    >
      <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#e07a5f]' : 'text-[#94a3b8]'}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-medium text-[#f8fafc]">{label}</span>
        {subtitle && (
          <span className="block truncate text-[10.5px] text-[#64748b]">{subtitle}</span>
        )}
      </span>
      {active && <Check className="h-3.5 w-3.5 shrink-0 text-[#e07a5f]" aria-hidden="true" />}
    </button>
  );
}

export default TopNavbar;
