import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BarChart3,
  Building2,
  CalendarClock,
  Camera,
  Car,
  ChevronDown,
  ChevronLeft,
  CreditCard,
  HelpCircle,
  LifeBuoy,
  LayoutDashboard,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  ShieldCheck,
  Sliders,
  Tag,
  Timer,
  UserCircle2,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { AppRole, AssignedLocationSummary, UserProfile } from '../types/slotix';
import { SlotixLogo } from './ui/SlotixUI';
import { ROLE_HOME_NAV, ROLE_SECTION } from '../lib/roleAccess';
import { CommandPalette, PaletteDestination } from './CommandPalette';
import { TopNavbar } from './TopNavbar';
import { ProfileAvatar } from './ProfileAvatar';
import { useDemoSimulation } from '../context/DemoSimulationContext';

export type ShellNavId =
  | 'discover'
  // Customer Workspace ("My Parking" expandable group)
  | 'my_parking'
  | 'reservations'
  | 'vehicles'
  | 'payments'
  | 'profile'
  // Manager Console ("Manager Ops" expandable group)
  | 'manager'
  | 'manager_cctv'
  | 'manager_time'
  | 'manager_feedback'
  | 'manager_settings'
  // Platform Administration ("Admin Console" expandable group)
  | 'admin_management'
  | 'admin_users'
  | 'admin_managers'
  | 'admin_finance'
  | 'admin_reports'
  | 'admin_settings'
  | 'admin_support'
  | 'admin_categories';

type NavSectionId = 'customer' | 'manager' | 'admin';

/** Keeps product acronyms up and the rest of a label in sentence case. */
const LABEL_ACRONYMS = new Set(['AI', 'ANPR', 'CCTV', 'RTSP', 'QR', 'FPS', 'ID']);

function toSentenceCase(label: string): string {
  return label
    .split(' ')
    .map((word, index) => {
      const bare = word.replace(/[^A-Za-z]/g, '');
      if (bare.length > 1 && LABEL_ACRONYMS.has(bare.toUpperCase())) return word;
      if (index === 0 && bare.length > 1) {
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      }
      if (index === 0) return word;
      return word.toLowerCase();
    })
    .join(' ');
}

/** One sidebar row. Presentation is derived; this object is data only. */
export interface NavItem {
  id: ShellNavId;
  label: string;
  shortLabel: string;
  title: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  /** Optional subsection label rendered above the item (Operations, AI & Security…). */
  section?: string;
}

/** One sidebar group. `collapsible` groups get a header that opens and closes. */
export interface NavSection {
  id: NavSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  items: NavItem[];
}

interface AppShellProps {
  activeNav: ShellNavId;
  onSelectNav: (nav: ShellNavId) => void;
  profile: UserProfile | null;
  effectiveRole: AppRole;
  assignedLocations: AssignedLocationSummary[];
  authLoading: boolean;
  authError: string | null;
  mapsQuotaExceeded: boolean;
  onOpenAuthModal: () => void;
  onLogout: () => void;
  onSwitchAdminRole: (role: AppRole) => void;
  /** Hides the brand marks while the welcome logo glides into the sidebar slot. */
  brandSlotHidden?: boolean;
  /** Plays a short settle animation while the login overlay fades out. */
  entryReveal?: boolean;
  children: React.ReactNode;
}

export function AppShell({
  activeNav,
  onSelectNav,
  profile,
  effectiveRole,
  assignedLocations,
  authLoading,
  authError,
  mapsQuotaExceeded,
  onOpenAuthModal,
  onLogout,
  onSwitchAdminRole,
  brandSlotHidden = false,
  entryReveal = false,
  children,
}: AppShellProps) {
  // Auto-collapse sidebar on tablet (768px–1279px) and expand on desktop (1280px+)
  // A signed-out visitor sees every destination listed, so the rail must start
  // expanded (labels are what make the features discoverable).
  const [collapsed, setCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1280 && Boolean(profile) : false
  );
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
    setCollapsed((prev) => !prev);
  };
  useEffect(
    () => () => {
      if (sidebarToggleTimer.current) window.clearTimeout(sidebarToggleTimer.current);
    },
    []
  );
  const { demoMode, toggle: toggleDemoMode } = useDemoSimulation();
  const brandClickTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (brandClickTimer.current) window.clearTimeout(brandClickTimer.current);
    },
    []
  );
  // Single click navigates home after a short delay; double-click cancels it
  // and toggles Demo Mode instead.
  const handleBrandClick = () => {
    if (brandClickTimer.current) window.clearTimeout(brandClickTimer.current);
    brandClickTimer.current = window.setTimeout(() => {
      brandClickTimer.current = null;
      handleNavClick(homeNav);
    }, 220);
  };
  const handleBrandDoubleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (brandClickTimer.current) {
      window.clearTimeout(brandClickTimer.current);
      brandClickTimer.current = null;
    }
    toggleDemoMode();
  };
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Tooltip for a collapsed rail icon. Fixed positioned so the rail cannot clip it.
  const [railTooltip, setRailTooltip] = useState<{ id: ShellNavId; top: number } | null>(null);
  // The header border tightens once the content scrolls past 8px.
  const [scrolled, setScrolled] = useState(false);

  // <main> does not own scrolling, so listen in the capture phase and read the
  // scroll container that actually moved.
  useEffect(() => {
    const onScroll = (event: Event) => {
      const target = event.target;
      // Scrolling the rail or the drawer must not retune the header border.
      if (target instanceof HTMLElement && target.closest('aside')) return;
      const top = target instanceof HTMLElement ? target.scrollTop : window.scrollY;
      const next = top > 8;
      setScrolled((prev) => (prev === next ? prev : next));
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, true);
  }, []);

  // Ctrl+K / ⌘K opens the quick switcher from anywhere in the shell.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Track open state of expandable sidebar groups
  const [openGroups, setOpenGroups] = useState<Record<NavSectionId, boolean>>({
    customer: true,
    manager: true,
    admin: true,
  });

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 1024 && window.innerWidth < 1280) {
        setCollapsed(true);
      } else if (window.innerWidth >= 1280) {
        setCollapsed(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  // Core always-available destinations
  const primaryItems: NavItem[] = useMemo(
    () => [
      {
        id: 'discover',
        label: 'Discover Map',
        shortLabel: 'Map',
        title: 'Discover Parking',
        icon: MapPin,
      },
    ],
    []
  );

  // Expandable workspace navigation groups consolidated into the single primary sidebar
  const navGroups: NavSection[] = useMemo(() => {
    const groups: NavSection[] = [];

    {
      groups.push({
        id: 'customer',
        label: 'My Parking',
        icon: LayoutDashboard,
        items: [
          {
            id: 'my_parking',
            label: 'Dashboard & Sessions',
            shortLabel: 'Parking',
            title: 'My Parking · Dashboard & Sessions',
            icon: Timer,
          },
          {
            id: 'reservations',
            label: 'Bookings & History',
            shortLabel: 'Bookings',
            title: 'Overall Booking · Bookings & History',
            icon: CalendarClock,
          },
          {
            id: 'vehicles',
            label: 'Vehicles',
            shortLabel: 'Vehicles',
            title: 'My Parking · Vehicles',
            icon: Car,
          },
          {
            id: 'payments',
            label: 'Payments & Finance',
            shortLabel: 'Payments',
            title: 'My Parking · Payments & Finance',
            icon: CreditCard,
          },
          {
            id: 'profile',
            label: 'Profile & Support',
            shortLabel: 'Profile',
            title: 'Profile & Support',
            icon: UserCircle2,
          },
        ],
      });
    }

    {
      groups.push({
        id: 'manager',
        label: 'Manager Ops',
        icon: Building2,
        items: [
          {
            id: 'manager',
            label: 'Location Dashboard',
            shortLabel: 'Ops',
            title: 'Manager Ops · Location Dashboard',
            icon: LayoutDashboard,
            section: 'Operations',
          },
          {
            id: 'manager_cctv',
            label: 'AI & CCTV Monitoring',
            shortLabel: 'CCTV',
            title: 'Manager Ops · AI & CCTV Monitoring',
            icon: Camera,
            section: 'AI & Security',
          },
          {
            id: 'manager_time',
            label: 'Time Monitoring',
            shortLabel: 'Time',
            title: 'Manager Ops · Time Monitoring',
            icon: Timer,
            section: 'AI & Security',
          },
          {
            id: 'manager_feedback',
            label: 'Reports & Feedback',
            shortLabel: 'Reports',
            title: 'Manager Ops · Reports & Feedback',
            icon: LifeBuoy,
            section: 'Support',
          },
          {
            id: 'manager_settings',
            label: 'Settings & Profile',
            shortLabel: 'Settings',
            title: 'Manager Ops · Settings & Profile',
            icon: Sliders,
            section: 'Account',
          },
        ],
      });
    }

    {
      groups.push({
        id: 'admin',
        label: 'Admin Console',
        icon: ShieldCheck,
        items: [
          {
            id: 'admin_management',
            label: 'Main Dashboard',
            shortLabel: 'Admin',
            title: 'Admin Console · Main Dashboard',
            icon: LayoutDashboard,
          },
          {
            id: 'admin_users',
            label: 'User Management',
            shortLabel: 'Users',
            title: 'Admin Console · User Management',
            icon: Users,
          },
          {
            id: 'admin_managers',
            label: 'Parking Managers',
            shortLabel: 'Managers',
            title: 'Admin Console · Parking Managers',
            icon: UserCog,
          },
          {
            id: 'admin_finance',
            label: 'Financial Management',
            shortLabel: 'Finance',
            title: 'Admin Console · Financial Management',
            icon: CreditCard,
          },
          {
            id: 'admin_reports',
            label: 'Reports & Analytics',
            shortLabel: 'Reports',
            title: 'Admin Console · Reports & Analytics',
            icon: BarChart3,
          },
          {
            id: 'admin_settings',
            label: 'Settings & Profile',
            shortLabel: 'Settings',
            title: 'Admin Console · Settings & Profile',
            icon: Sliders,
          },
          {
            id: 'admin_categories',
            label: 'Parking Configuration',
            shortLabel: 'Config',
            title: 'Admin Console · Parking Configuration',
            icon: Tag,
          },
          {
            id: 'admin_support',
            label: 'Customer Reports',
            shortLabel: 'Support',
            title: 'Admin Console · Customer Reports',
            icon: HelpCircle,
          },
        ],
      });
    }

    return groups;
  }, []);

  // Strict RBAC: a role sees only its own section. The other two sections are
  // filtered out before render, so they never reach the DOM.
  const roleSection = ROLE_SECTION[effectiveRole];
  const homeNav = ROLE_HOME_NAV[effectiveRole] ?? 'my_parking';
  const visiblePrimaryItems = useMemo(
    () => (roleSection === 'customer' ? primaryItems : []),
    [primaryItems, roleSection]
  );
  const visibleGroups = useMemo(
    () => navGroups.filter((group) => group.id === roleSection),
    [navGroups, roleSection]
  );

  // Auto-open the parent group whenever activeNav changes to one of its children
  useEffect(() => {
    const ownerGroup = navGroups.find((g) => g.items.some((item) => item.id === activeNav));
    if (ownerGroup) {
      setOpenGroups((prev) => (prev[ownerGroup.id] ? prev : { ...prev, [ownerGroup.id]: true }));
    }
  }, [activeNav, navGroups]);

  const allDestinations = useMemo(
    () => [...visiblePrimaryItems, ...visibleGroups.flatMap((g) => g.items)],
    [visiblePrimaryItems, visibleGroups]
  );

  const currentDest = allDestinations.find((d) => d.id === activeNav) ?? allDestinations[0];
  const activeGroupLabel =
    visibleGroups.find((group) => group.items.some((item) => item.id === activeNav))?.label ??
    'Workspace';

  // Compact mobile bottom bar destinations: the role's own first four routes.
  const mobileBarDestinations: NavItem[] = useMemo(
    () => allDestinations.slice(0, 4),
    [allDestinations]
  );

  const handleNavClick = (id: ShellNavId) => {
    onSelectNav(id);
    setMobileMenuOpen(false);
  };

  const toggleGroup = (groupId: NavSectionId) => {
    setOpenGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const paletteDestinations: PaletteDestination[] = useMemo(
    () =>
      allDestinations.map((destination) => ({
        id: destination.id,
        label: destination.label,
        group:
          visibleGroups.find((group) => group.items.some((item) => item.id === destination.id))
            ?.label ?? 'Quick links',
        icon: destination.icon,
      })),
    [allDestinations, visibleGroups]
  );

  const reducedMotion = useReducedMotion();
  const sidebarEase = [0.22, 1, 0.36, 1] as const;
  // Labels only fade and slide: opacity/transform stay off the layout path.
  const labelTransition = reducedMotion
    ? { duration: 0 }
    : { duration: 0.14, ease: sidebarEase };
  // One persistent indicator glides across all items, including group rows.
  const navInnerRef = useRef<HTMLDivElement | null>(null);
  const navItemRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [navIndicator, setNavIndicator] = useState<{ top: number; height: number } | null>(null);
  const measureNavIndicator = useCallback(() => {
    const inner = navInnerRef.current;
    const activeEl = navItemRefs.current.get(activeNav);
    if (!inner || !activeEl || !activeEl.isConnected) return;
    if (activeEl.offsetWidth <= 0 || activeEl.offsetHeight <= 0) return;
    const next = { top: activeEl.offsetTop, height: activeEl.offsetHeight };
    setNavIndicator((prev) =>
      prev && Math.abs(prev.top - next.top) < 0.5 && Math.abs(prev.height - next.height) < 0.5
        ? prev
        : next
    );
  }, [activeNav]);
  useLayoutEffect(() => {
    measureNavIndicator();
  }, [measureNavIndicator, collapsed, openGroups, effectiveRole]);
  useEffect(() => {
    window.addEventListener('resize', measureNavIndicator);
    return () => window.removeEventListener('resize', measureNavIndicator);
  }, [measureNavIndicator]);

  // Fast leading pill (~220ms) plus a softer trail that stretches and catches up.
  const activeSpring = reducedMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 380, damping: 32, mass: 0.8 };
  const trailSpring = reducedMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 270, damping: 22, mass: 0.8 };

  /** One sidebar row. The shared layout ids glide the pill between sections. */
  const renderNavItem = (
    item: NavItem,
    compact: boolean,
    scope: 'desktop' | 'mobile',
    primary = false
  ) => {
    const Icon = item.icon;
    const active = activeNav === item.id;

    const showRailTip = (element: HTMLElement) => {
      if (!compact || scope !== 'desktop') return;
      const rect = element.getBoundingClientRect();
      setRailTooltip({ id: item.id, top: rect.top + rect.height / 2 });
    };

    return (
      <motion.button
        key={item.id}
        ref={(element) => {
          if (scope !== 'desktop') return;
          if (element) navItemRefs.current.set(item.id, element);
          else navItemRefs.current.delete(item.id);
        }}
        type="button"
        whileTap={reducedMotion ? undefined : { scale: 0.985 }}
        aria-current={active ? 'page' : undefined}
        aria-label={compact ? item.label : undefined}
        onClick={() => handleNavClick(item.id)}
        onMouseEnter={(event) => showRailTip(event.currentTarget)}
        onMouseLeave={() => setRailTooltip(null)}
        onFocus={(event) => showRailTip(event.currentTarget)}
        onBlur={() => setRailTooltip(null)}
        className={`slotix-nav-item group relative flex w-full items-center gap-3 overflow-hidden whitespace-nowrap rounded-lg pl-[15px] pr-3 font-medium cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e07a5f] ${
          primary || compact ? 'h-10' : 'h-9'
        } ${
          active
            ? 'text-[#f8fafc]'
            : 'text-[#94a3b8] hover:bg-[#1a1e28] hover:text-white'
        }`}
      >
        {active && scope === 'mobile' && (
          <>
            <motion.span
              layout
              layoutId={`sidebar-active-trail-${scope}`}
              transition={trailSpring}
              className="pointer-events-none absolute inset-0 rounded-lg bg-[#e07a5f]/20 blur-[5px]"
              aria-hidden="true"
            />
            <motion.span
              layout
              layoutId={`sidebar-active-bg-${scope}`}
              transition={activeSpring}
              className="slotix-nav-active slotix-nav-pill pointer-events-none absolute inset-0 rounded-lg border"
              aria-hidden="true"
            />
            <motion.span
              layoutId={`sidebar-active-bar-${scope}`}
              transition={activeSpring}
              className="pointer-events-none absolute inset-y-[7px] left-0 w-[3px] rounded-r-full bg-[#e07a5f] shadow-[0_0_10px_rgba(224,122,95,0.7)]"
              aria-hidden="true"
            />
          </>
        )}
        <Icon
          strokeWidth={active ? 2 : 1.75}
          className={`relative z-10 h-[18px] w-[18px] shrink-0 transition-transform duration-150 ${
            compact ? '' : 'group-hover:translate-x-[2px]'
          } ${active ? 'text-[#e07a5f]' : 'text-[#94a3b8] group-hover:text-white'}`}
        />
        <motion.span
          initial={false}
          animate={{ opacity: compact ? 0 : 1, x: compact ? -4 : 0 }}
          transition={labelTransition}
          aria-hidden={compact ? true : undefined}
          className="relative z-10 flex min-w-0 flex-1 items-center overflow-hidden whitespace-nowrap"
        >
          <span className="truncate">{item.label}</span>
        </motion.span>
      </motion.button>
    );
  };

  /** Group rows, with a guided subsection label (Operations, AI & Security…). */
  const renderGroupChildren = (
    items: NavItem[],
    scope: 'desktop' | 'mobile',
    compact = false
  ) => {
    let currentSection: string | undefined;
    return items.map((item) => {
      const heading =
        !compact && item.section && item.section !== currentSection ? item.section : null;
      if (item.section) currentSection = item.section;
      return (
        <React.Fragment key={item.id}>
          {heading && (
            <div
              className="relative pb-1 pl-3.5 pt-2.5 before:absolute before:inset-y-1.5 before:left-1.5 before:w-px before:bg-white/[0.08]"
              aria-hidden="true"
            >
              <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-[#64748b]">
                {heading}
              </span>
            </div>
          )}
          {renderNavItem(item, compact, scope)}
        </React.Fragment>
      );
    });
  };

  const renderNavigation = (compact: boolean, scope: 'desktop' | 'mobile') => (
    <nav
      className="obs-scroll flex-1 overflow-y-auto overflow-x-hidden px-3 py-3"
      aria-label="Main navigation"
    >
      <div
        ref={scope === 'desktop' ? navInnerRef : undefined}
        className="relative"
      >
      {/* Role-owned destinations only: other roles render nothing here. */}
      {visiblePrimaryItems.length > 0 && (
        <>
          <div className="space-y-0.5">
            {visiblePrimaryItems.map((item) => renderNavItem(item, compact, scope, true))}
          </div>
          <div
            className={`my-3 h-px bg-white/[0.07] ${compact ? 'mx-auto w-6' : 'w-full'}`}
            aria-hidden="true"
          />
        </>
      )}

      {visibleGroups.map((group) => {
        const GroupIcon = group.icon;
        const isGroupActive = group.items.some((i) => i.id === activeNav);
        const isExpanded = openGroups[group.id];

        return (
          <div key={group.id} className="mt-1">
            {/* Group header: full row when wide, hairline divider on the rail. */}
            {compact ? (
              <div className="mx-auto my-2 h-px w-6 bg-white/[0.07]" aria-hidden="true" />
            ) : (
              <button
                type="button"
                aria-expanded={isExpanded}
                aria-controls={`sidebar-section-${group.id}-${scope}`}
                onClick={() => toggleGroup(group.id)}
                className={`flex h-8 w-full items-center justify-between gap-2 rounded-lg px-2 text-[11px] font-semibold uppercase tracking-[0.08em] slotix-transition cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e07a5f] ${
                  isGroupActive ? 'text-[#e07a5f]' : 'text-[#94a3b8]/80 hover:text-[#f8fafc]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <GroupIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span className="truncate whitespace-nowrap">{group.label}</span>
                </span>
                <motion.span
                  animate={{ rotate: isExpanded ? 180 : 0 }}
                  transition={{ duration: 0.2, ease: sidebarEase }}
                  className="shrink-0"
                  aria-hidden="true"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </motion.span>
              </button>
            )}

            {(compact || isExpanded) && (
              <div id={`sidebar-section-${group.id}-${scope}`} className="overflow-hidden">
                <div className={`space-y-0.5 ${compact ? '' : 'pt-1'}`}>
                  {renderGroupChildren(group.items, scope, compact)}
                </div>
              </div>
            )}
          </div>
        );
      })}

      {/* Single persistent active indicator: glides between every sidebar row. */}
      {scope === 'desktop' && navIndicator && (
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
            layoutId="sidebar-active-glide"
            initial={false}
            animate={{ y: navIndicator.top, height: navIndicator.height }}
            transition={activeSpring}
            style={{ position: 'absolute', left: 0, right: 0, top: 0 }}
            className="slotix-nav-active slotix-nav-pill pointer-events-none z-[1] rounded-lg border"
          />
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{
              y: navIndicator.top + 7,
              height: Math.max(0, navIndicator.height - 14),
            }}
            transition={activeSpring}
            style={{ position: 'absolute', left: 0, width: 3, top: 0 }}
            className="pointer-events-none z-[2] rounded-r-full bg-[#e07a5f] shadow-[0_0_10px_rgba(224,122,95,0.7)]"
          />
        </>
      )}
      </div>
    </nav>
  );

  const roleLabel =
    effectiveRole === 'parking_manager'
      ? 'Manager'
      : effectiveRole === 'admin'
        ? 'Admin'
        : 'Customer';

  /** Pinned footer: identity, role pill and a quiet sign-out. */
  const renderAccountDock = (compact: boolean) => (
    <div className="shrink-0 border-t border-white/[0.07] bg-[#101218]/90 p-2.5">
      {profile ? (
        <>
          <div
            title={compact ? `${profile.fullName} · ${roleLabel}` : undefined}
            className={`flex items-center overflow-hidden ${compact ? 'justify-center' : ''}`}
          >
            <ProfileAvatar profile={profile} className="h-8 w-8 shrink-0 text-[11px]" />
            <motion.div
              initial={false}
              animate={{ opacity: compact ? 0 : 1, x: compact ? -4 : 0 }}
              transition={labelTransition}
              aria-hidden={compact ? true : undefined}
              className={`min-w-0 overflow-hidden ${compact ? 'w-0' : 'ml-2.5 flex-1'}`}
            >
              <div className="truncate whitespace-nowrap text-[12.5px] font-medium text-[#f8fafc]">
                {profile.fullName}
              </div>
              <span className="mt-0.5 inline-flex rounded-full border border-white/[0.08] bg-[#1a1e28] px-1.5 py-px text-[10px] font-medium whitespace-nowrap text-[#94a3b8]">
                {roleLabel}
              </span>
            </motion.div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            title={compact ? 'Sign out' : undefined}
            className={`mt-2 flex w-full items-center overflow-hidden rounded-lg py-1.5 text-[12px] font-medium text-[#94a3b8] hover:bg-rose-500/10 hover:text-rose-400 focus-visible:bg-rose-500/10 focus-visible:text-rose-400 cursor-pointer ${
              compact ? 'justify-center px-0' : 'gap-2 px-2'
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <motion.span
              initial={false}
              animate={{ opacity: compact ? 0 : 1, x: compact ? -4 : 0 }}
              transition={labelTransition}
              aria-hidden={compact ? true : undefined}
              className={`overflow-hidden whitespace-nowrap ${compact ? 'w-0' : ''}`}
            >
              Sign Out
            </motion.span>
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={onOpenAuthModal}
          title="Sign in"
          className={`flex h-9 w-full items-center justify-center overflow-hidden rounded-lg bg-[#e07a5f] text-xs font-medium text-[#140c09] hover:bg-[#f28c6b] slotix-press cursor-pointer ${
            compact ? 'gap-0 px-0' : 'gap-2 px-3'
          }`}
        >
          <LogIn className="h-4 w-4 shrink-0" />
          <motion.span
            initial={false}
            animate={{ opacity: compact ? 0 : 1, x: compact ? -4 : 0 }}
            transition={labelTransition}
            aria-hidden={compact ? true : undefined}
            className={`overflow-hidden whitespace-nowrap ${compact ? 'w-0' : ''}`}
          >
            Sign in
          </motion.span>
        </button>
      )}
    </div>
  );

  return (
    <div
      className={`min-h-screen flex bg-[#090a0d] text-[#f8fafc] overflow-x-clip ${
        entryReveal ? 'slotix-entry-reveal' : ''
      }`}
    >
      {/* Single Consolidated Primary Vertical Sidebar (Desktop & Tablet) */}
      <aside
        className={`slotix-sidebar slotix-sidebar-glass slotix-sidebar-anim ${
          sidebarToggling ? 'slotix-sidebar-toggling' : ''
        } sticky top-0 z-40 hidden h-screen shrink-0 flex-col overflow-hidden border-r border-white/[0.07] lg:flex ${
          collapsed ? 'w-[72px]' : 'w-[256px]'
        }`}
      >
        {/* Brand slot — same 56px height as the header hairline */}
        <div className="flex h-14 shrink-0 items-center gap-1 overflow-hidden border-b border-white/[0.07] px-1.5">
          <button
            type="button"
            onClick={handleBrandClick}
            onDoubleClick={handleBrandDoubleClick}
            title="Click to go home · Double-click to toggle Demo Mode"
            className="flex min-w-0 flex-1 items-center overflow-hidden rounded-lg cursor-pointer"
            aria-label="Slotix Ecosystem home. Double-click to toggle Demo Mode."
          >
            <span data-slotix-brand-target="sidebar" className="inline-flex shrink-0">
              <SlotixLogo
                className={`shrink-0 h-7 w-7 ${
                  brandSlotHidden ? 'opacity-0' : ''
                }`}
              />
            </span>
            <motion.span
              initial={false}
              animate={{ opacity: collapsed ? 0 : 1, x: collapsed ? -4 : 0 }}
              transition={labelTransition}
              aria-hidden={collapsed ? true : undefined}
              className="ml-2.5 block min-w-0 flex-1 overflow-hidden whitespace-nowrap text-[15px] font-semibold tracking-[-0.01em] text-[#f8fafc]"
            >
              Slotix <span className="text-[#e07a5f]">Ecosystem</span>
            </motion.span>
          </button>

          {demoMode && !collapsed && (
            <span
              title="Demo Mode is on: sample data is shown"
              className="shrink-0 rounded border border-[#e07a5f]/40 bg-[#e07a5f]/10 px-1 py-0.5 text-[8px] font-semibold uppercase tracking-wider text-[#f28c6b]"
            >
              Demo
            </span>
          )}

          <motion.button
            type="button"
            data-sound="toggle"
            onClick={toggleSidebar}
            whileTap={{ scale: 0.94 }}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-white/[0.07] text-[#94a3b8] hover:bg-[#1a1e28] hover:text-[#f8fafc] slotix-transition cursor-pointer"
          >
            <motion.span
              animate={{ rotate: collapsed ? 180 : 0 }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.22, ease: sidebarEase }}
              className="grid place-items-center"
              aria-hidden="true"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </motion.span>
          </motion.button>
        </div>

        {/* Consolidated Navigation */}
        {renderNavigation(collapsed, 'desktop')}

        {renderAccountDock(collapsed)}
      </aside>

      {/* Conditional slide-over drawer for tablet and mobile (<1024px) */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label="Navigation"
              initial={reducedMotion ? false : { x: '-100%' }}
              animate={{ x: 0 }}
              exit={reducedMotion ? undefined : { x: '-100%' }}
              transition={
                reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 360, damping: 34 }
              }
              className="slotix-sidebar-glass relative z-10 flex h-full w-[256px] max-w-[85vw] flex-col border-r border-white/[0.07] bg-[#0f1117]/80"
            >
              <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.07] px-3">
                <div className="flex items-center gap-2.5">
                  <SlotixLogo className="h-7 w-7" />
                  <span className="text-[15px] font-semibold text-[#f8fafc]">
                    Slotix <span className="text-[#e07a5f]">Ecosystem</span>
                  </span>
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="grid h-8 w-8 place-items-center rounded-lg text-[#94a3b8] hover:bg-[#1a1e28] hover:text-[#f8fafc] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </motion.button>
              </div>

              {renderNavigation(false, 'mobile')}

              {renderAccountDock(false)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Column */}
      <div className="relative isolate flex-1 min-w-0 flex flex-col min-h-screen bg-[#090a0d]">
        <div className="slotix-aurora" aria-hidden="true" />
        {/* Non-intrusive Google Maps Demo Quota Notice */}
        {mapsQuotaExceeded && (
          <div className="bg-amber-500/10 border-b border-amber-500/30 text-amber-200 px-4 py-2 text-xs md:text-sm text-center sticky top-0 z-50">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-100 hover:text-amber-50"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        <TopNavbar
          activeNav={activeNav}
          parentLabel={activeGroupLabel}
          currentTitle={toSentenceCase(currentDest.label)}
          profile={profile}
          effectiveRole={effectiveRole}
          assignedLocations={assignedLocations}
          authLoading={authLoading}
          scrolled={scrolled}
          brandLogoHidden={brandSlotHidden}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenAuthModal={onOpenAuthModal}
          onLogout={onLogout}
          onSelectNav={handleNavClick}
          onSwitchAdminRole={onSwitchAdminRole}
        />

        {authError && (
          <div className="bg-rose-500/10 border-b border-rose-500/35 px-4 py-2 text-xs text-rose-200 text-center">
            {authError}
          </div>
        )}

        {/* Active Workspace Viewport (padded bottom on mobile to clear bottom bar) */}
        <main className="relative z-10 flex-1 min-w-0 min-h-0 flex flex-col overflow-x-clip pb-14 md:pb-0">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (<768px) */}
      <nav
        aria-label="Mobile quick navigation"
        className="md:hidden fixed inset-x-0 bottom-0 z-40 h-14 bg-[#13151b]/95 backdrop-blur-md border-t border-[#262932] px-1 flex items-center justify-around slotix-safe-bottom"
      >
        {mobileBarDestinations.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex-1 flex flex-col items-center justify-center gap-0.5 h-12 rounded-xl text-[10px] font-medium slotix-transition cursor-pointer ${
                active ? 'text-[#f8fafc]' : 'text-[#94a3b8]'
              }`}
            >
              {active && (
                <>
                  <motion.span
                    layout
                    layoutId="slotix-mobile-active-trail"
                    transition={trailSpring}
                    className="pointer-events-none absolute inset-0 rounded-xl bg-[#e07a5f]/20 blur-[5px]"
                    aria-hidden="true"
                  />
                  <motion.span
                    layout
                    layoutId="slotix-mobile-active"
                    transition={activeSpring}
                    className="slotix-nav-active slotix-nav-pill pointer-events-none absolute inset-0 rounded-xl border"
                    aria-hidden="true"
                  />
                </>
              )}
              <Icon className={`relative z-10 w-4 h-4 shrink-0 ${active ? 'text-[#f28c6b]' : ''}`} />
              <span className="relative z-10 truncate max-w-[68px]">{item.shortLabel}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => (profile ? setMobileMenuOpen(true) : onOpenAuthModal())}
          className="flex-1 flex flex-col items-center justify-center gap-0.5 h-12 rounded-xl text-[10px] font-medium text-[#94a3b8] hover:text-[#f8fafc] slotix-transition cursor-pointer"
        >
          {profile ? (
            <>
              <Menu className="w-4 h-4 shrink-0" />
              <span>More</span>
            </>
          ) : (
            <>
              <LogIn className="w-4 h-4 shrink-0 text-[#e07a5f]" />
              <span className="text-[#e07a5f]">Sign In</span>
            </>
          )}
        </button>
      </nav>

      {/* Collapsed rail tooltip: fixed, so the scrolling nav cannot clip it. */}
      <AnimatePresence>
        {railTooltip && (
          <motion.span
            key={`rail-tip-${railTooltip.id}`}
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
            style={{ top: railTooltip.top, left: 80 }}
            className="pointer-events-none fixed z-[60] -translate-y-1/2 whitespace-nowrap rounded-md border border-white/[0.1] bg-[#1a1e28] px-2.5 py-1.5 text-xs text-[#f8fafc]"
            role="tooltip"
          >
            {allDestinations.find((d) => d.id === railTooltip.id)?.label ?? ''}
          </motion.span>
        )}
      </AnimatePresence>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        destinations={paletteDestinations}
        onSelectDestination={(id) => handleNavClick(id as ShellNavId)}
        onSelectFacility={(locationId) => {
          window.dispatchEvent(
            new CustomEvent('slotix:select-facility', { detail: { locationId } })
          );
        }}
        canReadLiveData={
          Boolean(profile) &&
          (effectiveRole === 'admin' || effectiveRole === 'parking_manager')
        }
      />
    </div>
  );
}
