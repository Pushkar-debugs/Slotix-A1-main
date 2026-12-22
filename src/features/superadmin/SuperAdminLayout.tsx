import type React from 'react';
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import {
  BarChart3,
  BookOpen,
  Building2,
  ChevronDown,
  ChevronLeft,
  FileSpreadsheet,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  MapPin,
  Search,
  Settings,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { UserProfile } from '../../types/slotix';
import { SaLocation } from './types';
import { PlatformDashboard } from './PlatformDashboard';
import { InfrastructureManager } from './InfrastructureManager';
import { UserRoleAdmin } from './UserRoleAdmin';
import { SettingsProfile } from './SettingsProfile';
import { ProfileAvatar } from '../../components/ProfileAvatar';
import { SlotixLogo } from '../../components/ui/SlotixUI';
import { DisputesCenter } from './DisputesCenter';
import { PlatformFinancials } from './PlatformFinancials';
import { VehicleEntryExitLogsPanel } from '../../components/VehicleEntryExitLogsPanel';
import { VehicleLogbookPanel } from '../logbook/VehicleLogbookPanel';
import { SoundToggle } from '../../components/SoundToggle';
import { useDemoSimulation } from '../../context/DemoSimulationContext';
import { StaggerView, TAB_CONTAINER_TRANSITION } from '../../components/StaggerView';
import { GlassDropdown, GlassSelect } from '../../components/GlassSelect';

export type SuperAdminSection =
  | 'dashboard'
  | 'infrastructure'
  | 'users'
  | 'disputes'
  | 'finance'
  | 'logs'
  | 'logbook'
  | 'settings';

interface NavEntry {
  id: SuperAdminSection;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

const NAV_GROUPS: { label: string; items: NavEntry[] }[] = [
  {
    label: 'Platform overview',
    items: [
      { id: 'dashboard', label: 'Platform Dashboard', icon: LayoutDashboard },
      { id: 'infrastructure', label: 'Infrastructure & Map', icon: MapPin },
    ],
  },
  {
    label: 'Access & governance',
    items: [
      { id: 'users', label: 'Users, Owners & Staff', icon: Users },
    ],
  },
  {
    label: 'Support & operations',
    items: [
      { id: 'disputes', label: 'Reports & Disputes', icon: LifeBuoy },
      { id: 'finance', label: 'Platform Financials', icon: BarChart3 },
      { id: 'logs', label: 'Vehicle Logs', icon: FileSpreadsheet },
      { id: 'logbook', label: 'Vehicle Logbook', icon: BookOpen },
    ],
  },
  {
    label: 'Account',
    items: [{ id: 'settings', label: 'Settings & Profile', icon: Settings }],
  },
];

const SECTION_LABEL: Record<SuperAdminSection, string> = {
  dashboard: 'Platform Dashboard',
  infrastructure: 'Infrastructure & Map',
  users: 'Users, Owners & Staff',
  disputes: 'Reports & Disputes',
  finance: 'Platform Financials',
  logs: 'Vehicle Logs',
  logbook: 'Vehicle Logbook',
  settings: 'Settings & Profile',
};

function readSectionFromHash(): SuperAdminSection {
  const hash = typeof window === 'undefined' ? '' : window.location.hash;
  const match = Object.entries(SECTION_LABEL).find(([, label]) => {
    const slug = label.toLowerCase().replace(/[^a-z]+/g, '-');
    return hash === `#super-admin/${slug}`;
  });
  return (match?.[0] as SuperAdminSection) || 'dashboard';
}

interface SuperAdminLayoutProps {
  profile: UserProfile;
  onLogout: () => void;
  onProfileUpdated?: () => Promise<boolean> | void;
  /** Hides the sidebar brand mark while the welcome logo glides into place. */
  brandSlotHidden?: boolean;
}

export function SuperAdminLayout({
  profile,
  onLogout,
  onProfileUpdated,
  brandSlotHidden = false,
}: SuperAdminLayoutProps) {
  const { demoMode, toggle: toggleDemoMode } = useDemoSimulation();
  const [section, setSection] = useState<SuperAdminSection>(readSectionFromHash);
  const [collapsed, setCollapsed] = useState(false);
  // will-change is applied only while the width transition is running.
  const [sidebarToggling, setSidebarToggling] = useState(false);
  const sidebarToggleTimer = useRef<number | null>(null);
  const toggleSidebar = () => {
    setSidebarToggling(true);
    if (sidebarToggleTimer.current) window.clearTimeout(sidebarToggleTimer.current);
    sidebarToggleTimer.current = window.setTimeout(() => {
      setSidebarToggling(false);
      sidebarToggleTimer.current = null;
    }, 240);
    setCollapsed((value) => !value);
  };
  useEffect(
    () => () => {
      if (sidebarToggleTimer.current) window.clearTimeout(sidebarToggleTimer.current);
    },
    []
  );
  const [search, setSearch] = useState('');
  const [locationFilter, setLocationFilter] = useState<number | null>(null);
  const [locations, setLocations] = useState<SaLocation[]>([]);
  const [syncedAt, setSyncedAt] = useState<Date>(new Date());
  const [profileOpen, setProfileOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const reducedMotion = useReducedMotion();
  const sidebarEase = [0.22, 1, 0.36, 1] as const;
  // Labels only fade and slide: opacity/transform stay off the layout path.
  const labelTransition = reducedMotion
    ? { duration: 0 }
    : { duration: 0.14, ease: sidebarEase };

  // One persistent indicator glides between every sidebar row.
  const navInnerRef = useRef<HTMLDivElement | null>(null);
  const navItemRefs = useRef<Map<SuperAdminSection, HTMLElement>>(new Map());
  const [navIndicator, setNavIndicator] = useState<{ top: number; height: number } | null>(null);
  const measureNavIndicator = useCallback(() => {
    const inner = navInnerRef.current;
    const activeEl = navItemRefs.current.get(section);
    if (!inner || !activeEl || !activeEl.isConnected) return;
    if (activeEl.offsetWidth <= 0 || activeEl.offsetHeight <= 0) return;
    const next = { top: activeEl.offsetTop, height: activeEl.offsetHeight };
    setNavIndicator((prev) =>
      prev && Math.abs(prev.top - next.top) < 0.5 && Math.abs(prev.height - next.height) < 0.5
        ? prev
        : next
    );
  }, [section]);
  useLayoutEffect(() => {
    measureNavIndicator();
  }, [measureNavIndicator, collapsed, search]);
  useEffect(() => {
    window.addEventListener('resize', measureNavIndicator);
    return () => window.removeEventListener('resize', measureNavIndicator);
  }, [measureNavIndicator]);

  const glideSpring = reducedMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 420, damping: 34, mass: 0.75 };
  const trailSpring = reducedMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 270, damping: 22, mass: 0.8 };

  useEffect(() => {
    void apiRequest<{ locations: SaLocation[] }>('/api/super-admin/locations')
      .then((data) => {
        setLocations(data.locations);
        setSyncedAt(new Date());
      })
      .catch(() => undefined);
  }, [section]);

  // ⌘K / Ctrl+K focuses the quick switch field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = useCallback((next: SuperAdminSection) => {
    startTransition(() => setSection(next));
    const slug = SECTION_LABEL[next].toLowerCase().replace(/[^a-z]+/g, '-');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#super-admin/${slug}`);
    }
  }, []);

  // Broadcast active Super Admin facility scope to global live plate toasts
  // and handle click-to-open navigation back into Vehicle Logbook.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('slotix:superadmin-location', {
        detail: {
          locationId: locationFilter,
          locations: locations.map((loc) => ({ id: loc.id, name: loc.name, code: loc.code })),
        },
      })
    );
  }, [locationFilter, locations]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOpenLogbook = () => go('logbook');
    window.addEventListener('slotix:open-logbook', onOpenLogbook);
    return () => window.removeEventListener('slotix:open-logbook', onOpenLogbook);
  }, [go]);

  const visibleGroups = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return NAV_GROUPS;
    return NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => item.label.toLowerCase().includes(term)),
    })).filter((group) => group.items.length > 0);
  }, [search]);

  const page = (() => {
    switch (section) {
      case 'infrastructure':
        return <InfrastructureManager locationFilter={locationFilter} />;
      case 'users':
        return <UserRoleAdmin locationFilter={locationFilter} />;
      case 'settings':
        return <SettingsProfile profile={profile} onProfileUpdated={onProfileUpdated} />;
      case 'disputes':
        return <DisputesCenter locationFilter={locationFilter} />;
      case 'finance':
        return <PlatformFinancials locationFilter={locationFilter} />;
      case 'logs':
        return <VehicleEntryExitLogsPanel locationId={locationFilter} />;
      case 'logbook':
        return (
          <VehicleLogbookPanel
            locations={locations.map((loc) => ({ id: loc.id, name: loc.name, code: loc.code }))}
            showOwnerColumn
          />
        );
      default:
        return <PlatformDashboard locationFilter={locationFilter} onNavigate={go} />;
    }
  })();

  return (
    <div className="flex min-h-screen bg-[#090a0d] text-[#f8fafc]">
      {/* Sidebar */}
      <aside
        className={`slotix-sidebar slotix-sidebar-glass slotix-sidebar-anim ${
          sidebarToggling ? 'slotix-sidebar-toggling' : ''
        } sticky top-0 z-40 hidden h-screen shrink-0 flex-col overflow-hidden border-r border-white/[0.07] lg:flex ${
          collapsed ? 'w-[72px]' : 'w-[256px]'
        }`}
      >
        <div
          className={`flex shrink-0 items-center overflow-hidden border-b border-white/[0.07] ${
            collapsed ? 'gap-1 px-1.5 py-2.5' : 'gap-3 px-4 py-3.5'
          }`}
        >
          <span
            data-slotix-brand-target="superadmin-sidebar"
            onDoubleClick={(event) => {
              event.preventDefault();
              toggleDemoMode();
            }}
            title="Double-click to toggle Demo Mode"
            className="inline-flex shrink-0 cursor-pointer select-none rounded-lg"
          >
            <SlotixLogo className={`h-8 w-8 ${brandSlotHidden ? 'opacity-0' : ''}`} />
          </span>
          <motion.span
            initial={false}
            animate={{ opacity: collapsed ? 0 : 1, x: collapsed ? -4 : 0 }}
            transition={labelTransition}
            aria-hidden={collapsed ? true : undefined}
            className="block shrink-0 overflow-hidden whitespace-nowrap text-[15px] font-semibold tracking-[-0.01em] text-[#f8fafc]"
          >
            Slotix <span className="ml-1 tracking-[0.01em] text-[#e07a5f]">Ecosystem</span>
          </motion.span>
          <button
            type="button"
            data-sound="toggle"
            onClick={toggleSidebar}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/[0.07] bg-[#13151b] text-[#94a3b8] hover:border-white/[0.15] hover:bg-[#1a1e28] hover:text-[#f8fafc] slotix-transition cursor-pointer"
          >
            <motion.span
              animate={{ rotate: collapsed ? 180 : 0 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: sidebarEase }}
              className="grid place-items-center"
              aria-hidden="true"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </motion.span>
          </button>
        </div>

        <LayoutGroup id="slotix-superadmin-sidebar">
        <nav
          className="obs-scroll flex-1 overflow-y-auto overflow-x-hidden px-3 py-3"
          aria-label="Super admin navigation"
        >
          <div ref={navInnerRef} className="relative space-y-3">
          {visibleGroups.map((group) => (
            <div key={group.label}>
              {!collapsed && (
                <div className="flex h-8 items-center whitespace-nowrap px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#94a3b8]/80">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = section === item.id;
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      ref={(element) => {
                        if (element) navItemRefs.current.set(item.id, element);
                        else navItemRefs.current.delete(item.id);
                      }}
                      type="button"
                      onClick={() => go(item.id)}
                      title={collapsed ? item.label : undefined}
                      aria-label={collapsed ? item.label : undefined}
                      aria-current={active ? 'page' : undefined}
                      className={`slotix-nav-item group relative flex h-9 w-full items-center overflow-hidden whitespace-nowrap rounded-lg border border-transparent text-left font-medium cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e07a5f] ${
                        collapsed ? 'justify-center px-0' : 'gap-3 pl-[15px] pr-3'
                      } ${
                        active
                          ? 'text-[#f8fafc]'
                          : 'text-[#94a3b8] hover:bg-[#1a1e28] hover:text-white'
                      }`}
                    >
                      <Icon
                        strokeWidth={active ? 2 : 1.75}
                        className={`relative z-10 h-[18px] w-[18px] shrink-0 transition-transform duration-150 ${
                          collapsed ? '' : 'group-hover:translate-x-[2px]'
                        } ${active ? 'text-[#e07a5f]' : 'text-[#94a3b8] group-hover:text-white'}`}
                      />
                      <motion.span
                        initial={false}
                        animate={{ opacity: collapsed ? 0 : 1, x: collapsed ? -4 : 0 }}
                        transition={labelTransition}
                        aria-hidden={collapsed ? true : undefined}
                        className={`relative z-10 overflow-hidden whitespace-nowrap ${
                          collapsed ? 'w-0 flex-none' : 'min-w-0 flex-1'
                        }`}
                      >
                        <span className="block truncate">{item.label}</span>
                      </motion.span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Single persistent active indicator: glides between every row. */}
          {navIndicator && (
            <>
              <motion.span
                aria-hidden="true"
                initial={false}
                animate={{ y: navIndicator.top, height: navIndicator.height }}
                transition={trailSpring}
                style={{ position: 'absolute', left: 0, right: 0, top: 0 }}
                className="pointer-events-none z-[1] rounded-lg bg-[#e07a5f]/20 blur-[5px]"
              />
              <motion.span
                aria-hidden="true"
                layoutId="superadmin-active-glide"
                initial={false}
                animate={{ y: navIndicator.top, height: navIndicator.height }}
                transition={glideSpring}
                style={{ position: 'absolute', left: 0, right: 0, top: 0 }}
                className="slotix-nav-active slotix-nav-pill pointer-events-none z-[1] rounded-lg border"
              />
              <motion.span
                aria-hidden="true"
                layoutId="superadmin-active-rail"
                initial={false}
                animate={{ y: navIndicator.top + 7, height: Math.max(8, navIndicator.height - 14) }}
                transition={glideSpring}
                style={{ position: 'absolute', left: 0, top: 0 }}
                className="pointer-events-none z-[2] w-[3px] rounded-r-full bg-[linear-gradient(180deg,#e07a5f,#f28c6b)] shadow-[0_0_10px_rgba(224,122,95,0.7)]"
              />
            </>
          )}
          </div>
        </nav>
        </LayoutGroup>

        <div className="shrink-0 border-t border-white/[0.07] bg-[#101218]/90 p-2.5">
          <div
            title={collapsed ? `${profile.fullName} · Super Admin` : undefined}
            className={`flex items-center overflow-hidden ${
              collapsed ? 'justify-center' : ''
            }`}
          >
            <ProfileAvatar profile={profile} className="h-8 w-8 shrink-0 text-[11px]" />
            <motion.div
              initial={false}
              animate={{ opacity: collapsed ? 0 : 1, x: collapsed ? -4 : 0 }}
              transition={labelTransition}
              aria-hidden={collapsed ? true : undefined}
              className={`min-w-0 overflow-hidden ${collapsed ? 'w-0' : 'ml-2.5 flex-1'}`}
            >
              <div className="truncate whitespace-nowrap text-[12.5px] font-medium text-[#f8fafc]">
                {profile.fullName}
              </div>
              <span className="mt-0.5 inline-flex whitespace-nowrap rounded-full border border-white/[0.08] bg-[#1a1e28] px-1.5 py-px text-[10px] font-medium uppercase text-[#94a3b8]">
                Super Admin
              </span>
            </motion.div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            title={collapsed ? 'Sign out' : undefined}
            className={`mt-2 flex w-full items-center overflow-hidden rounded-lg py-1.5 text-[12px] font-medium text-[#94a3b8] hover:bg-rose-500/10 hover:text-rose-400 focus-visible:bg-rose-500/10 focus-visible:text-rose-400 cursor-pointer ${
              collapsed ? 'justify-center px-0' : 'gap-2 px-2'
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <motion.span
              initial={false}
              animate={{ opacity: collapsed ? 0 : 1, x: collapsed ? -4 : 0 }}
              transition={labelTransition}
              aria-hidden={collapsed ? true : undefined}
              className={`overflow-hidden whitespace-nowrap ${collapsed ? 'w-0' : ''}`}
            >
              Sign Out
            </motion.span>
          </button>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="slotix-print-hide flex h-14 shrink-0 items-center gap-2 border-b border-white/[0.07] bg-[#090a0d] px-4 sm:gap-3 lg:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto sm:gap-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="relative hidden w-56 shrink-0 items-center lg:flex">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#526074]" />
              <input
                ref={searchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Quick switch…"
                className="h-8 w-full rounded-lg border border-white/[0.08] bg-[#13151b] pl-8 pr-12 text-xs text-[#f8fafc] placeholder:text-[#64748b] outline-none focus:border-[#f28c6b]/40"
              />
              <span className="pointer-events-none absolute right-2 rounded border border-white/[0.08] px-1 text-[9px] text-[#526074]">
                ⌘K
              </span>
            </div>

            <div className="shrink-0">
              <GlassSelect
                value={locationFilter !== null ? String(locationFilter) : ''}
                onChange={(event) =>
                  setLocationFilter(event.target.value ? Number(event.target.value) : null)
                }
                aria-label="Filter by location"
                className="h-8 min-w-[155px] max-w-[200px] text-xs font-medium"
              >
                <option value="">All locations</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </GlassSelect>
            </div>

            <span className="hidden h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.08] bg-[#13151b] px-2.5 text-[10.5px] text-[#94a3b8] xl:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-[#f28c6b]" />
              Synced {syncedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
            </span>
            <span className="slotix-live-pill h-8 shrink-0 whitespace-nowrap">Live</span>

            <span className="hidden shrink-0 sm:inline-flex">
              <SoundToggle />
            </span>

            <button
              type="button"
              onClick={toggleDemoMode}
              aria-pressed={demoMode}
              title={
                demoMode
                  ? 'Demo Mode is ON: sample data is shown. Double-click the sidebar logo or click here to turn it off.'
                  : 'Live mode: real data only. Double-click the sidebar logo or click here to turn Demo Mode on.'
              }
              className={`hidden h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[11px] font-medium slotix-transition cursor-pointer sm:inline-flex ${
                demoMode
                  ? 'border-[#e07a5f]/45 bg-[#e07a5f]/12 text-[#f28c6b]'
                  : 'border-white/[0.08] bg-[#13151b] text-[#94a3b8] hover:border-white/[0.15] hover:text-[#f8fafc]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  demoMode ? 'bg-[#f28c6b]' : 'bg-emerald-400'
                }`}
              />
              {demoMode ? 'Demo ON' : 'Live'}
            </button>

            <GlassDropdown
              open={profileOpen}
              onOpenChange={setProfileOpen}
              minMenuWidth={240}
              ariaLabel="Super Admin menu"
              className="shrink-0"
              trigger={({ open, toggle, onKeyDown }) => (
                <button
                  type="button"
                  onClick={toggle}
                  onKeyDown={onKeyDown}
                  aria-haspopup="menu"
                  aria-expanded={open}
                  className={`inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-xl border bg-[#13151B]/90 px-1.5 text-left text-xs font-medium text-[#f8fafc] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] hover:border-[#E07A5F]/50 focus-visible:outline-none focus-visible:border-[#E07A5F]/60 slotix-transition cursor-pointer sm:pr-2.5 ${
                    open ? 'border-[#E07A5F]/60' : 'border-[#2A2E39]'
                  }`}
                >
                  <ProfileAvatar profile={profile} className="h-[22px] w-[22px] text-[10px]" />
                  <span className="hidden max-w-[120px] truncate sm:inline">Super Admin</span>
                  <motion.span
                    animate={{ rotate: open ? 180 : 0 }}
                    transition={{ duration: reducedMotion ? 0 : 0.15, ease: sidebarEase }}
                    className="hidden shrink-0 place-items-center sm:grid"
                    aria-hidden="true"
                  >
                    <ChevronDown className={`h-3 w-3 ${open ? 'text-[#F28C6B]' : 'text-[#64748b]'}`} />
                  </motion.span>
                </button>
              )}
              header={
                <>
                  <div className="px-2.5 pb-2 pt-1.5">
                    <div className="truncate text-[12.5px] font-semibold text-[#f8fafc]">
                      {profile.fullName}
                    </div>
                    <div className="truncate text-[11px] text-[#94a3b8]">{profile.email}</div>
                  </div>
                  <div className="my-1 h-px bg-white/[0.07]" aria-hidden="true" />
                </>
              }
              items={[
                {
                  id: 'sa-settings',
                  label: 'Settings & Profile',
                  icon: Settings,
                  active: section === 'settings',
                  onSelect: () => go('settings'),
                },
                {
                  id: 'sa-logout',
                  label: 'Sign out',
                  icon: LogOut,
                  tone: 'danger',
                  dividerBefore: true,
                  onSelect: onLogout,
                },
              ]}
            />
          </div>
        </header>

        {/* Small-screen section picker */}
        <div className="flex gap-1 overflow-x-auto border-b border-white/[0.07] bg-[#090a0d] px-3 py-2 lg:hidden">
          {NAV_GROUPS.flatMap((group) => group.items).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => go(item.id)}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider ${
                section === item.id
                  ? 'bg-[#f28c6b]/10 text-[#f28c6b]'
                  : 'text-[#64748b] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={section}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={TAB_CONTAINER_TRANSITION}
              className="mx-auto max-w-[1400px]"
            >
              <StaggerView>{page}</StaggerView>
            </motion.div>
          </AnimatePresence>
        </main>

        <footer className="flex items-center gap-3 border-t border-white/[0.07] px-5 py-2.5 text-[10px] text-[#526074]">
          <Building2 className="h-3 w-3" />
          Slotix Ecosystem · Platform Owner Console
          <span className="ml-auto flex items-center gap-3">
            <span className="flex items-center gap-1">
              <ShieldCheck className="h-3 w-3" /> RBAC enforced server-side
            </span>
            <span className="flex items-center gap-1">
              <Wallet className="h-3 w-3" /> INR
            </span>
          </span>
        </footer>
      </div>
    </div>
  );
}
