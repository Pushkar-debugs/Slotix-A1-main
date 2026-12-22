import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ShieldCheck } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DemoSimulationProvider } from './context/DemoSimulationContext';
import { ToastProvider, useToast } from './components/Toast';
import { AuthModal } from './components/AuthModal';
import { EntrySequence } from './components/EntrySequence';
import {
  AuthEntryTransition,
  clearEntryTransitionOrigin,
} from './components/AuthEntryTransition';
import { AppShell, ShellNavId } from './components/AppShell';
import { ActionButton, DashboardSkeleton, SurfaceCard } from './components/ui/SlotixUI';
import { SlotixPreloader } from './components/ui/SlotixPreloader';
import { ParkingDiscoveryView } from './features/maps/ParkingDiscoveryView';
import { UserSection, UserWorkspace } from './features/user/UserWorkspace';
import { ManagerSection, ManagerWorkspace } from './features/manager/ManagerWorkspace';
import { AdminSection, AdminWorkspace } from './features/admin/AdminWorkspace';
import { SuperAdminLayout } from './features/superadmin/SuperAdminLayout';
import { SuperAdminSignIn } from './features/superadmin/SuperAdminSignIn';
import {
  setPendingFeedbackLocation,
  setPendingReportLocation,
} from './features/support/reportIntent';
import { AppRole } from './types/slotix';
import { installSlotixClickSound } from './lib/soundEffects';
import { LivePlateToastHost } from './components/LivePlateToastHost';

const HASH_TO_NAV: Record<string, ShellNavId> = {
  '#book': 'discover',
  '#discover': 'discover',
  '#my-parking': 'my_parking',
  '#reservations': 'reservations',
  '#vehicles': 'vehicles',
  '#payments': 'payments',
  '#profile': 'profile',
  '#manager': 'manager',
  '#manager-cctv': 'manager_cctv',
  '#manager-time': 'manager_time',
  '#manager-logbook': 'manager_logbook',
  '#manager-feedback': 'manager_feedback',
  '#manager-settings': 'manager_settings',
  '#admin': 'admin_management',
  '#admin-users': 'admin_users',
  '#admin-managers': 'admin_managers',
  '#admin-finance': 'admin_finance',
  '#admin-reports': 'admin_reports',
  '#admin-logbook': 'admin_logbook',
  '#settings': 'admin_settings',
  '#admin-support': 'admin_support',
  '#admin-categories': 'admin_categories',
};

const NAV_TO_HASH: Record<ShellNavId, string> = {
  discover: '#discover',
  my_parking: '#my-parking',
  reservations: '#reservations',
  vehicles: '#vehicles',
  payments: '#payments',
  profile: '#profile',
  manager: '#manager',
  manager_cctv: '#manager-cctv',
  manager_time: '#manager-time',
  manager_logbook: '#manager-logbook',
  manager_feedback: '#manager-feedback',
  manager_settings: '#manager-settings',
  admin_management: '#admin',
  admin_users: '#admin-users',
  admin_managers: '#admin-managers',
  admin_finance: '#admin-finance',
  admin_reports: '#admin-reports',
  admin_logbook: '#admin-logbook',
  admin_settings: '#settings',
  admin_support: '#admin-support',
  admin_categories: '#admin-categories',
};

const USER_NAV_TO_SECTION: Partial<Record<ShellNavId, UserSection>> = {
  my_parking: 'overview',
  reservations: 'bookings',
  vehicles: 'vehicles',
  payments: 'payments',
  profile: 'profile_support',
};

const MANAGER_NAV_TO_SECTION: Partial<Record<ShellNavId, ManagerSection>> = {
  manager: 'dashboard',
  manager_cctv: 'cctv',
  manager_time: 'time',
  manager_logbook: 'logbook',
  manager_feedback: 'feedback',
  manager_settings: 'settings',
};

/** Reverse maps: dashboard quick actions jump to the owning workspace section. */
const USER_SECTION_TO_NAV: Record<UserSection, ShellNavId> = {
  overview: 'my_parking',
  bookings: 'reservations',
  vehicles: 'vehicles',
  payments: 'payments',
  profile_support: 'profile',
};

const MANAGER_SECTION_TO_NAV: Record<ManagerSection, ShellNavId> = {
  dashboard: 'manager',
  cctv: 'manager_cctv',
  time: 'manager_time',
  logbook: 'manager_logbook',
  feedback: 'manager_feedback',
  settings: 'manager_settings',
};

const ADMIN_SECTION_TO_NAV: Record<AdminSection, ShellNavId> = {
  dashboard: 'admin_management',
  users: 'admin_users',
  managers: 'admin_managers',
  finance: 'admin_finance',
  reports: 'admin_reports',
  logbook: 'admin_logbook',
  settings: 'admin_settings',
  support: 'admin_support',
  categories: 'admin_categories',
};

const ADMIN_NAV_TO_SECTION: Partial<Record<ShellNavId, AdminSection>> = {
  admin_management: 'dashboard',
  admin_users: 'users',
  admin_managers: 'managers',
  admin_finance: 'finance',
  admin_reports: 'reports',
  admin_logbook: 'logbook',
  admin_settings: 'settings',
  admin_support: 'support',
  admin_categories: 'categories',
};

/** Landing workspace for a signed-in role: dashboard first, never the sign-in page. */
function roleHomeNav(role: AppRole): ShellNavId {
  if (role === 'admin' || role === 'super_admin') return 'admin_management';
  if (role === 'parking_manager') return 'manager';
  return 'discover';
}

function readInitialNavFromHash(): ShellNavId {
  if (typeof window === 'undefined') return 'discover';
  return HASH_TO_NAV[window.location.hash] || 'discover';
}

const ROLE_WELCOME_LABEL: Record<AppRole, string> = {
  normal_user: 'Customer',
  parking_manager: 'Manager',
  admin: 'Admin',
  super_admin: 'Super Admin',
};

function toTitleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** Full name from the profile, then the session display name, then the email local part. */
function resolveWelcomeName(
  fullName: string | null | undefined,
  displayName: string | null | undefined,
  email: string | null | undefined
): string {
  const fromProfile = fullName?.trim();
  if (fromProfile) return fromProfile;
  const fromSession = displayName?.trim();
  if (fromSession) return fromSession;
  const localPart = email?.split('@')[0]?.replace(/[._+-]+/g, ' ').trim();
  if (localPart) return toTitleCase(localPart);
  return 'Member';
}

function SlotixShell() {
  const {
    firebaseUser,
    profile,
    effectiveRole,
    assignedLocations,
    loading,
    authError,
    signInEpoch,
    logout,
    refreshProfile,
    switchAdminRolePreview,
  } = useAuth();
  const { notify } = useToast();

  const [activeNav, setActiveNavState] = useState<ShellNavId>(readInitialNavFromHash);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [entryTransition, setEntryTransition] = useState<{
    id: number;
    name: string;
    roleLabel: string;
  } | null>(null);
  const [entryReveal, setEntryReveal] = useState(false);
  const handledSignInEpochRef = useRef(signInEpoch);
  // The owner console has its own shell, so it is tracked by hash, not by nav.
  const [superAdminRoute, setSuperAdminRoute] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.location.hash.startsWith('#super-admin') : false
  );

  const navigateTo = useCallback((nextNav: ShellNavId) => {
    // Sidebar clicks must update the active tab immediately. Keep this urgent so
    // background polling renders cannot delay or interrupt the switch.
    setActiveNavState(nextNav);
    const targetHash = NAV_TO_HASH[nextNav];
    if (typeof window !== 'undefined' && window.location.hash !== targetHash) {
      window.history.pushState(null, '', targetHash);
    }
  }, []);

  useEffect(() => {
    const syncSuperAdminRoute = () => {
      setSuperAdminRoute(window.location.hash.startsWith('#super-admin'));
    };
    window.addEventListener('hashchange', syncSuperAdminRoute);
    window.addEventListener('popstate', syncSuperAdminRoute);
    return () => {
      window.removeEventListener('hashchange', syncSuperAdminRoute);
      window.removeEventListener('popstate', syncSuperAdminRoute);
    };
  }, []);

  // Support browser back/forward navigation cleanly (including returning to root empty hash)
  useEffect(() => {
    const syncFromHash = () => {
      const hash = window.location.hash;
      const mapped: ShellNavId | undefined = hash ? HASH_TO_NAV[hash] : 'discover';
      if (mapped) {
        setActiveNavState(mapped);
      }
    };
    window.addEventListener('hashchange', syncFromHash);
    window.addEventListener('popstate', syncFromHash);
    return () => {
      window.removeEventListener('hashchange', syncFromHash);
      window.removeEventListener('popstate', syncFromHash);
    };
  }, []);

  // Listen to global Google Maps quota events (Tier 1 & Tier 2)
  useEffect(() => {
    const handler = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  const activeUserSection = USER_NAV_TO_SECTION[activeNav];
  const activeManagerSection = MANAGER_NAV_TO_SECTION[activeNav];
  const activeAdminSection = ADMIN_NAV_TO_SECTION[activeNav];

  const isUserNav = Boolean(activeUserSection);
  const isManagerNav = Boolean(activeManagerSection);
  const isAdminNav = Boolean(activeAdminSection);

  // A full admin session can open the manager workspace without switching role,
  // so the admin console on the left stays unlocked. The header's role-preview
  // select still narrows the session deliberately when an admin wants that.
  const canViewManagerWorkspace =
    effectiveRole === 'parking_manager' ||
    (effectiveRole === 'admin' && profile?.role === 'admin');

  // Enforce strict role routing boundaries once initial auth session check finishes
  useEffect(() => {
    if (loading) return;
    // The owner console has its own shell and hash space (#super-admin/...).
    if (effectiveRole === 'super_admin') return;
    if (isAdminNav && effectiveRole !== 'admin') {
      navigateTo(roleHomeNav(effectiveRole));
    } else if (isManagerNav && !canViewManagerWorkspace) {
      navigateTo(roleHomeNav(effectiveRole));
    } else if (isUserNav && !profile) {
      navigateTo('discover');
    }
  }, [
    isAdminNav,
    isManagerNav,
    isUserNav,
    canViewManagerWorkspace,
    effectiveRole,
    profile,
    loading,
    navigateTo,
  ]);

  // A freshly signed-in user lands on their workspace dashboard. An explicit
  // deep link into a workspace page (for example #manager-cctv) is left alone.
  const landedProfileIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!profile) {
      landedProfileIdRef.current = null;
      return;
    }
    if (landedProfileIdRef.current === profile.id) return;
    landedProfileIdRef.current = profile.id;
    if (activeNav === 'discover') {
      navigateTo(roleHomeNav(effectiveRole));
    }
  }, [profile, loading, effectiveRole, activeNav, navigateTo]);

  // Play the welcome transition once after each explicit sign-in (email, Google, register).
  useEffect(() => {
    if (signInEpoch === handledSignInEpochRef.current) return;
    if (loading || !profile) return;
    handledSignInEpochRef.current = signInEpoch;
    setEntryReveal(false);
    setEntryTransition({
      id: signInEpoch,
      name: resolveWelcomeName(profile.fullName, firebaseUser?.displayName, profile.email),
      roleLabel: ROLE_WELCOME_LABEL[effectiveRole] || 'Customer',
    });
  }, [signInEpoch, loading, profile, effectiveRole, firebaseUser]);

  const handleEntryReveal = useCallback(() => setEntryReveal(true), []);
  const handleEntryTransitionComplete = useCallback(() => {
    clearEntryTransitionOrigin();
    setEntryTransition(null);
    setEntryReveal(false);
  }, []);

  const handleOpenLiveLogbook = useCallback(() => {
    if (!profile) return;
    if (effectiveRole === 'super_admin') {
      window.dispatchEvent(new CustomEvent('slotix:open-logbook'));
      return;
    }
    if (effectiveRole === 'admin') {
      navigateTo(isManagerNav ? 'manager_logbook' : 'admin_logbook');
      return;
    }
    if (effectiveRole === 'parking_manager') {
      navigateTo('manager_logbook');
    }
  }, [profile, effectiveRole, isManagerNav, navigateTo]);

  const handleRoleViewChange = async (nextRole: AppRole) => {
    const ok = await switchAdminRolePreview(nextRole);
    if (!ok) {
      notify('Unable to switch workspace role view.', 'error');
      return;
    }
    if (nextRole === 'admin') navigateTo('admin_management');
    else if (nextRole === 'parking_manager') navigateTo('manager');
    else navigateTo('my_parking');
    notify(`Switched workspace view to ${nextRole.replace('_', ' ')}.`, 'info');
  };

  const handleLogout = async () => {
    clearEntryTransitionOrigin();
    setEntryTransition(null);
    setEntryReveal(false);
    await logout();
    setRefreshTrigger((n) => n + 1);
    navigateTo('discover');
    notify('Signed out cleanly.', 'info');
  };

  // The app is sign-in first: nothing but the auth screen is reachable without a session.
  if (loading) {
    return (
      <div className="min-h-screen bg-[#090a0d] p-4 sm:p-6 lg:p-8">
        <div className="mx-auto w-full max-w-6xl">
          <DashboardSkeleton />
        </div>
      </div>
    );
  }

  if (!profile) {
    if (superAdminRoute) {
      return (
        <SuperAdminSignIn
          onExit={() => {
            window.history.replaceState(null, '', '#discover');
            setSuperAdminRoute(false);
          }}
        />
      );
    }
    return <EntrySequence authError={authError} />;
  }

  const entryTransitionOverlay = entryTransition ? (
    <AuthEntryTransition
      key={entryTransition.id}
      name={entryTransition.name}
      roleLabel={entryTransition.roleLabel}
      onReveal={handleEntryReveal}
      onComplete={handleEntryTransitionComplete}
    />
  ) : null;

  // Platform owner console: its own sidebar and top bar, no shared shell.
  if (effectiveRole === 'super_admin') {
    return (
      <>
        <SuperAdminLayout
          profile={profile}
          brandSlotHidden={entryTransition !== null}
          onLogout={() => {
            void handleLogout();
          }}
          onProfileUpdated={refreshProfile}
        />
        <LivePlateToastHost onNavigateToLogbook={handleOpenLiveLogbook} />
        {entryTransitionOverlay}
      </>
    );
  }

  // Keep workspace mounted across internal sub-navigation to avoid re-fetching data on tab switch
  const workspaceViewKey = isUserNav
    ? 'user_workspace'
    : isManagerNav
      ? 'manager_workspace'
      : isAdminNav
        ? 'admin_workspace'
        : activeNav;

  return (
    <>
    <AppShell
      activeNav={activeNav}
      onSelectNav={navigateTo}
      profile={profile}
      effectiveRole={effectiveRole}
      assignedLocations={assignedLocations}
      authLoading={loading}
      authError={!authModalOpen ? authError : null}
      mapsQuotaExceeded={mapsQuotaExceeded}
      brandSlotHidden={entryTransition !== null}
      entryReveal={entryReveal}
      onOpenAuthModal={() => setAuthModalOpen(true)}
      onLogout={() => void handleLogout()}
      onSwitchAdminRole={(nextRole) => void handleRoleViewChange(nextRole)}
    >
      <AnimatePresence initial={false}>
        <motion.div
          key={workspaceViewKey}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          className="flex-1 min-w-0 min-h-0 flex flex-col"
        >
          {activeNav === 'discover' && (
            <ParkingDiscoveryView
              refreshTrigger={refreshTrigger}
              onReportLocation={(location) => {
                setPendingReportLocation(location);
                navigateTo('profile');
              }}
              onFeedbackLocation={(location) => {
                setPendingFeedbackLocation(location);
                navigateTo('profile');
              }}
            />
          )}

          {loading && (isUserNav || isManagerNav || isAdminNav) ? (
            <div className="p-4 sm:p-6 lg:p-8">
              <DashboardSkeleton />
            </div>
          ) : (
            <>
              {activeUserSection && profile && (
                <UserWorkspace
                  activeSection={activeUserSection}
                  onOpenDiscovery={() => navigateTo('discover')}
                  onDataMutated={() => setRefreshTrigger((n) => n + 1)}
                  onSelectSection={(nextSection) => navigateTo(USER_SECTION_TO_NAV[nextSection])}
                />
              )}

              {activeManagerSection && canViewManagerWorkspace && (
                <ManagerWorkspace
                  activeSection={activeManagerSection}
                  onDataMutated={() => setRefreshTrigger((n) => n + 1)}
                  onSelectSection={(nextSection) => navigateTo(MANAGER_SECTION_TO_NAV[nextSection])}
                />
              )}

              {activeAdminSection && effectiveRole === 'admin' && (
                <AdminWorkspace
                  activeSection={activeAdminSection}
                  onDataMutated={() => setRefreshTrigger((n) => n + 1)}
                  onSelectSection={(nextSection) => navigateTo(ADMIN_SECTION_TO_NAV[nextSection])}
                />
              )}

              {/* Role Access Restricted Fallback */}
              {((isAdminNav && effectiveRole !== 'admin') ||
                (isManagerNav && !canViewManagerWorkspace)) && (
                <div className="flex-1 flex items-center justify-center p-6 sm:p-8">
                  <SurfaceCard className="max-w-md p-6 text-center space-y-3">
                    <ShieldCheck className="w-8 h-8 text-rose-400 mx-auto" />
                    <h2 className="text-base font-bold text-[#f8fafc]">Role Access Restricted</h2>
                    <p className="text-xs text-[#94a3b8]">
                      Your current account role does not have permission to view this dashboard.
                    </p>
                    <ActionButton variant="primary" onClick={() => navigateTo('discover')}>
                      Return to Map Discovery
                    </ActionButton>
                  </SurfaceCard>
                </div>
              )}
            </>
          )}
        </motion.div>
      </AnimatePresence>

      {/* On-demand Authentication Modal */}
      <AnimatePresence>
        {authModalOpen && <AuthModal onClose={() => setAuthModalOpen(false)} />}
      </AnimatePresence>
    </AppShell>
    <LivePlateToastHost onNavigateToLogbook={handleOpenLiveLogbook} />
    {entryTransitionOverlay}
    </>
  );
}

function BootGate() {
  const { loading } = useAuth();
  const [done, setDone] = useState(false);
  const handleComplete = useCallback(() => setDone(true), []);
  if (done) return null;
  return <SlotixPreloader ready={!loading} onComplete={handleComplete} />;
}

export default function App() {
  // One delegated listener plays a subtle tactile click on UI controls.
  useEffect(() => installSlotixClickSound(), []);

  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <DemoSimulationProvider>
          <AuthProvider>
            <SlotixShell />
            <BootGate />
          </AuthProvider>
        </DemoSimulationProvider>
      </ToastProvider>
    </MotionConfig>
  );
}
