import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  BookOpen,
  Building2,
  Check,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  LayoutDashboard,
  MapPin,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Tag,
  Trash2,
  UserCheck,
  UserCog,
  UserPlus,
  UserX,
  Users,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useToast } from '../../components/Toast';
import { useAuth } from '../../context/AuthContext';
import { useLiveLocationMetrics } from '../../hooks/useLiveLocationMetrics';
import {
  ChartTooltip,
  DashboardSkeleton,
  MetricCard,
  MiniStat,
  PanelCard,
  RadialGauge,
  StatusPill,
  chartAxisProps,
} from '../../components/ui/SlotixUI';
import { RollingNumber } from '../../components/RollingNumber';
import { HoldToDelete } from '../../components/HoldToDelete';
import { RadarEmptyState } from '../../components/RadarEmptyState';
import { RefreshParkingLane, useRefreshAnimation } from '../../components/RefreshParkingLane';
import { GlassSelect } from '../../components/GlassSelect';
import {
  PaymentRecord,
  SupportReport,
  SystemSetting,
  UserProfile,
} from '../../types/slotix';
import { formatCurrency, formatDateTime } from '../../utils/format';
import { AdminParkingConfigPanel } from './AdminConfigPanels';
import { AdminDashboardPanels } from '../dashboards/AdminDashboardPanels';
import { ReportsAnalyticsView } from '../reports/ReportsAnalyticsView';
import { CopperSkeleton } from '../../components/CopperSkeleton';
import { AvatarEditor } from '../../components/ProfileAvatar';
import { UpiSettingsForm } from '../../components/UpiSettingsForm';
import { VehicleEntryExitLogsPanel } from '../../components/VehicleEntryExitLogsPanel';
import { VehicleLogbookPanel } from '../logbook/VehicleLogbookPanel';
import { CropStorageSettingsCard } from '../logbook/CropStorageSettingsCard';
import { useDemoSimulation } from '../../context/DemoSimulationContext';
import { StaggerCard, StaggerView, TAB_CONTAINER_TRANSITION } from '../../components/StaggerView';
import { MorphActionButton } from '../../components/MorphActionButton';
import {
  DEMO_ADMIN_ASSIGNMENTS,
  DEMO_ADMIN_DASHBOARD,
  DEMO_ADMIN_FEEDBACK,
  DEMO_ADMIN_FINANCE,
  DEMO_ADMIN_LOCATIONS,
  DEMO_ADMIN_SUPPORT_REPORTS,
  DEMO_ADMIN_TRANSACTIONS,
  DEMO_ADMIN_USERS,
} from '../../lib/demoData';

const settingsInputClass =
  'w-full rounded-lg border border-white/[0.08] bg-[#0f1117] px-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b] outline-none transition-colors focus:border-[#e07a5f] focus:ring-2 focus:ring-[#e07a5f]/20';

type AdminIconType = React.ComponentType<{ className?: string }>;

function AdminSettingsHeading({
  icon: Icon,
  title,
  subtitle,
  badge,
  badgeIcon: BadgeIcon,
}: {
  icon: AdminIconType;
  title: string;
  subtitle?: string;
  badge: string;
  badgeIcon: AdminIconType;
}) {
  return (
    <div className="relative flex items-start gap-3 pr-14">
      <span className="slotix-profile-icon">
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold text-[#f8fafc]">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs leading-relaxed text-[#94a3b8]">{subtitle}</p>}
      </div>
      <span className="slotix-profile-badge">
        <BadgeIcon className="h-3 w-3" />
        {badge}
      </span>
    </div>
  );
}

export type AdminSection =
  | 'dashboard'
  | 'users'
  | 'managers'
  | 'finance'
  | 'reports'
  | 'logbook'
  | 'settings'
  | 'support'
  | 'categories';

interface AdminDashboardData {
  kpis: {
    totalUsers: number;
    normalUsers: number;
    parkingManagers: number;
    admins: number;
    totalLocations: number;
    activeLocations: number;
    totalSlots: number;
    availableSlots: number;
    activeSessions: number;
    totalBookings: number;
    verifiedRevenueCents: number;
    refundedCents: number;
    openSupportReports: number;
    pendingCctvAlerts: number;
  };
  facilityPerformance: Array<{
    id: number;
    code: string;
    name: string;
    status: string;
    totalSlots: number;
    availableSlots: number;
    occupiedSlots: number;
    bookingsCount: number;
    revenueDollars: number;
  }>;
  integrationHealth?: {
    databaseConnected: boolean;
    googleMapsConfigured: boolean;
    localAnprWorkerRunning?: boolean;
    paymentSigningConfigured: boolean;
    qrSigningConfigured?: boolean;
    razorpayConfigured?: boolean;
    razorpayMode?: string;
    razorpayWebhookConfigured?: boolean;
    missingRequiredForProduction?: string[];
  };
}

interface AdminLocationRow {
  id: number;
  code: string;
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  hourlyRateCents: number;
  openingHours: string;
  status: string;
  totalSlots: number;
  availableSlots: number;
  cameraCount: number;
  isDemoData: boolean;
}

interface ManagerAssignmentRow {
  id: number;
  managerProfileId: number;
  locationId: number;
  managerName: string;
  managerEmail: string;
  managerRole: string;
  locationName: string;
  locationCode: string;
}

interface AdminFacility {
  id: number;
  code: string;
  name: string;
}

interface AdminWorkspaceProps {
  activeSection?: AdminSection;
  onDataMutated: () => void;
  onSelectSection?: (section: AdminSection) => void;
}

function FinancePanelSkeleton() {
  return (
    <div className="space-y-5" role="status" aria-label="Loading financial management">
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {[0, 1, 2, 3].map((key) => (
          <div key={key} className="rounded-2xl border border-white/[0.06] bg-[#13151b] p-4">
            <CopperSkeleton className="h-2.5 w-24 rounded" />
            <CopperSkeleton className="mt-3 h-7 w-32 rounded-lg" />
            <CopperSkeleton className="mt-4 h-2 w-full rounded-full" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-white/[0.06] bg-[#13151b] p-4 lg:col-span-2">
          <CopperSkeleton className="h-3.5 w-48 rounded" />
          <CopperSkeleton className="mt-2 h-2.5 w-64 max-w-full rounded" />
          <CopperSkeleton className="mt-4 h-[190px] w-full rounded-xl" />
        </div>
        <div className="rounded-2xl border border-white/[0.06] bg-[#13151b] p-4">
          <CopperSkeleton className="h-3.5 w-40 rounded" />
          <CopperSkeleton className="mt-2 h-2.5 w-32 rounded" />
          <div className="mt-4 grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((key) => (
              <CopperSkeleton key={key} className="h-[62px] rounded-lg" />
            ))}
          </div>
        </div>
      </div>
      <div className="rounded-2xl border border-white/[0.06] bg-[#13151b] p-4">
        <CopperSkeleton className="h-3.5 w-44 rounded" />
        <div className="mt-4 space-y-2">
          {[0, 1, 2, 3, 4, 5].map((key) => (
            <CopperSkeleton key={key} className="h-11 w-full rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function AdminWorkspace({
  activeSection = 'dashboard',
  onDataMutated,
  onSelectSection,
}: AdminWorkspaceProps) {
  const { notify } = useToast();
  const reducedMotion = useReducedMotion();
  const { profile, refreshProfile } = useAuth();
  const section: AdminSection = activeSection;
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const { demoMode } = useDemoSimulation();
  const [selectedLocId, setSelectedLocId] = useState<number | null>(() => {
    try {
      const stored = Number(window.localStorage.getItem('slotix.active-facility') || '');
      if (Number.isInteger(stored) && stored > 0) return stored;
    } catch {
      // Storage unavailable (private mode).
    }
    return null;
  });
  const [realDashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [realUsers, setUsers] = useState<UserProfile[]>([]);
  const [realAssignments, setAssignments] = useState<ManagerAssignmentRow[]>([]);
  const [managerFacility, setManagerFacility] = useState<AdminFacility | null>(null);
  const [realLocations, setLocations] = useState<AdminLocationRow[]>([]);
  const [realFinanceSummary, setFinanceSummary] = useState({
    verifiedGrossCents: 0,
    refundedCents: 0,
    pendingCents: 0,
    cashCents: 0,
    onlineCents: 0,
    totalTransactions: 0,
  });
  const [financeFilter, setFinanceFilter] = useState<'all' | 'cash' | 'online' | 'pending'>('all');
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [userPage, setUserPage] = useState(1);
  const [realTransactions, setTransactions] = useState<PaymentRecord[]>([]);
  const [realSupportReports, setSupportReports] = useState<SupportReport[]>([]);
  const [realFeedback, setFeedback] = useState<Array<{ id: number; rating: number; comment: string; createdAt: string; bookingRef?: string; customerName?: string; locationName?: string }>>([]);
  // Demo Mode swaps the whole console to read-only sample rows.
  const dashboard = demoMode ? DEMO_ADMIN_DASHBOARD : realDashboard;
  const users = demoMode ? DEMO_ADMIN_USERS : realUsers;
  const assignments = demoMode ? DEMO_ADMIN_ASSIGNMENTS : realAssignments;
  const locations = demoMode ? DEMO_ADMIN_LOCATIONS : realLocations;
  const financeSummary = demoMode ? DEMO_ADMIN_FINANCE : realFinanceSummary;
  const transactions = demoMode ? DEMO_ADMIN_TRANSACTIONS : realTransactions;
  const supportReports = demoMode ? DEMO_ADMIN_SUPPORT_REPORTS : realSupportReports;
  const feedback = demoMode ? DEMO_ADMIN_FEEDBACK : realFeedback;
  // Dashboard KPIs follow one selected facility within this admin's scope.
  const activeDashLocId =
    selectedLocId && locations.some((loc) => loc.id === selectedLocId)
      ? selectedLocId
      : locations[0]?.id ?? null;
  const { metrics: liveMetrics } = useLiveLocationMetrics(
    !demoMode && section === 'dashboard' ? activeDashLocId : null,
    { enabled: !demoMode && section === 'dashboard' }
  );
  const [resolutionDrafts, setResolutionDrafts] = useState<Record<number, string>>({});

  useEffect(() => {
    if (activeDashLocId !== null && selectedLocId !== activeDashLocId) {
      setSelectedLocId(activeDashLocId);
    }
  }, [activeDashLocId, selectedLocId]);

  // The top-bar facility switcher also updates the dashboard KPI location.
  useEffect(() => {
    const allowed = new Set(locations.map((loc) => loc.id));
    const handler = (event: Event) => {
      const locationId = Number((event as CustomEvent<{ locationId?: number }>).detail?.locationId);
      if (Number.isInteger(locationId) && locationId > 0 && (allowed.size === 0 || allowed.has(locationId))) {
        setSelectedLocId(locationId);
      }
    };
    window.addEventListener('slotix:select-facility', handler);
    return () => window.removeEventListener('slotix:select-facility', handler);
  }, [locations]);

  // Manager creation form (name + email + password)
  const [managerName, setManagerName] = useState('');
  const [managerEmail, setManagerEmail] = useState('');
  const [managerPassword, setManagerPassword] = useState('');
  const [showManagerPassword, setShowManagerPassword] = useState(false);
  const [createdManager, setCreatedManager] = useState<{
    fullName: string;
    email: string;
    password: string;
  } | null>(null);

  // Own profile & password
  const [profileForm, setProfileForm] = useState({ fullName: '', phone: '' });
  const [settingsTab, setSettingsTab] = useState<'profile' | 'password' | 'feedback' | 'upi' | 'logbook'>('profile');
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  // Feedback & report to the platform owner
  const [fbSubject, setFbSubject] = useState('');
  const [fbCategory, setFbCategory] = useState('platform_issue');
  const [fbPriority, setFbPriority] = useState('medium');
  const [fbDescription, setFbDescription] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dash, uRes, mRes, lRes, fRes, supRes, fbRes] = await Promise.all([
        apiRequest<AdminDashboardData>('/api/admin/dashboard'),
        apiRequest<{ users: UserProfile[] }>('/api/admin/users'),
        apiRequest<{
          candidates: UserProfile[];
          locations: AdminLocationRow[];
          facility: AdminFacility | null;
          assignments: ManagerAssignmentRow[];
        }>('/api/admin/managers'),
        apiRequest<{ locations: AdminLocationRow[] }>('/api/admin/locations'),
        apiRequest<{
          summary: {
            verifiedGrossCents: number;
            refundedCents: number;
            pendingCents: number;
            cashCents: number;
            onlineCents: number;
            totalTransactions: number;
          };
          transactions: PaymentRecord[];
        }>('/api/admin/finance'),
        apiRequest<{ reports: SupportReport[] }>('/api/admin/support-reports'),
        apiRequest<{ feedback: Array<{ id: number; rating: number; comment: string; createdAt: string; bookingRef?: string; customerName?: string; locationName?: string }> }>('/api/admin/feedback'),
      ]);

      setDashboard(dash);
      setUsers(uRes.users);
      setAssignments(mRes.assignments);
      setManagerFacility(mRes.facility ?? null);
      setLocations(lRes.locations);
      setFinanceSummary(fRes.summary);
      setTransactions(fRes.transactions);
      setSupportReports(supRes.reports);
      setFeedback(fbRes.feedback || []);

      const resDrafts: Record<number, string> = {};
      for (const r of supRes.reports) resDrafts[r.id] = r.resolutionNotes || '';
      setResolutionDrafts(resDrafts);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load admin console.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Refresh pending payments and verified revenue as soon as a facility
  // confirms a Pay Later payment or settles an overstay due.
  useEffect(() => {
    const onPaymentsChanged = () => {
      void loadAll();
    };
    window.addEventListener('slotix:payments-changed', onPaymentsChanged);
    return () => window.removeEventListener('slotix:payments-changed', onPaymentsChanged);
  }, [loadAll]);

  useEffect(() => {
    if (!profile) return;
    setProfileForm({ fullName: profile.fullName ?? '', phone: profile.phone ?? '' });
  }, [profile]);

  const handleUpdateUser = async (userId: number, patch: { status: string }) => {
    setBusyKey(`user-${userId}`);
    try {
      await apiRequest(`/api/admin/users/${userId}`, { method: 'PATCH', body: patch });
      notify('User account updated and logged.', 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update user.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const [profileSaved, setProfileSaved] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [feedbackSaved, setFeedbackSaved] = useState(false);
  const [supportSavedId, setSupportSavedId] = useState<number | null>(null);

  const handleCreateManager = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = managerEmail.trim().toLowerCase();
    if (managerName.trim().length < 2) {
      notify('Type the manager full name.', 'error');
      return;
    }
    if (!email) {
      notify('Type the manager email address.', 'error');
      return;
    }
    if (managerPassword.length < 6) {
      notify('The password must be at least 6 characters.', 'error');
      return;
    }
    setCreatedManager(null);
    setBusyKey('create-mgr');
    try {
      const res = await apiRequest<{
        manager: { id: number; fullName: string; email: string; role: string };
        facility: AdminFacility;
      }>('/api/admin/managers', {
        method: 'POST',
        body: { fullName: managerName.trim(), email, password: managerPassword },
      });
      setCreatedManager({
        fullName: res.manager.fullName,
        email: res.manager.email,
        password: managerPassword,
      });
      setManagerName('');
      setManagerEmail('');
      setManagerPassword('');
      setShowManagerPassword(false);
      notify(`Parking Manager created for ${res.facility.code}.`, 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create the parking manager.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRevokeAssignment = async (id: number) => {
    setBusyKey(`revoke-${id}`);
    try {
      await apiRequest(`/api/admin/managers/assignments/${id}`, { method: 'DELETE' });
      notify('Facility assignment revoked.', 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to revoke assignment.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaved(false);
    setBusyKey('profile');
    try {
      await apiRequest('/api/admin/profile', {
        method: 'PATCH',
        body: { fullName: profileForm.fullName, phone: profileForm.phone },
      });
      await refreshProfile();
      setProfileSaved(true);
      notify('Profile details saved.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save your profile.', 'error');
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
      await apiRequest('/api/admin/profile/password', {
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

  const handleSendSuperAdminFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackSaved(false);
    setBusyKey('superadmin-feedback');
    try {
      await apiRequest('/api/admin/superadmin-feedback', {
        method: 'POST',
        body: {
          subject: fbSubject,
          category: fbCategory,
          priority: fbPriority,
          description: fbDescription,
        },
      });
      setFeedbackSaved(true);
      notify('Feedback sent to the Super Admin inbox.', 'success');
      setFbSubject('');
      setFbDescription('');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to send feedback.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateSupportReport = async (
    reportId: number,
    status: string,
    resolutionNotes: string
  ) => {
    setSupportSavedId(null);
    setBusyKey(`sup-${reportId}`);
    try {
      await apiRequest(`/api/admin/support-reports/${reportId}`, {
        method: 'PATCH',
        body: { status, resolutionNotes },
      });
      setSupportSavedId(reportId);
      notify('Customer report updated.', 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update report.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSelectDashboardLocation = (locationId: number) => {
    if (!locations.some((loc) => loc.id === locationId)) return;
    setSelectedLocId(locationId);
    try {
      window.localStorage.setItem('slotix.active-facility', String(locationId));
    } catch {
      // Storage unavailable (private mode).
    }
  };

  const refreshLane = useRefreshAnimation();

  const sectionMeta: Record<
    AdminSection,
    { label: string; subtitle: string; icon: React.ComponentType<{ className?: string }> }
  > = {
    dashboard: {
      label: 'Main Dashboard',
      subtitle: 'Real-time facility utilization, staff oversight, revenue, and live ANPR telemetry',
      icon: LayoutDashboard,
    },
    users: {
      label: 'User Management',
      subtitle: 'Customer accounts, access controls, and active platform participation',
      icon: Users,
    },
    managers: {
      label: 'Parking Managers',
      subtitle: 'Create manager credentials and scope access across your assigned facilities',
      icon: UserCog,
    },
    finance: {
      label: 'Financial Management',
      subtitle: 'Payment mode breakdown, verified settlements, and transaction ledger',
      icon: CreditCard,
    },
    reports: {
      label: 'Reports & Analytics',
      subtitle: 'Vehicle entry–exit logs, traffic volume, and facility revenue analytics',
      icon: BarChart3,
    },
    logbook: {
      label: 'Vehicle Logbook',
      subtitle: 'Paired entry–exit register, plate crops, and stay durations across your facilities',
      icon: BookOpen,
    },
    settings: {
      label: 'Settings & Profile',
      subtitle: 'Slotix Ecosystem staff accounts, payments, locations, and crop storage policies',
      icon: Sliders,
    },
    support: {
      label: 'Customer Reports',
      subtitle: 'Track and resolve customer disputes, gate incidents, and billing reports',
      icon: HelpCircle,
    },
    categories: {
      label: 'Parking Configuration',
      subtitle: 'Configure zones, bays, operating hours, tariffs, and ANPR cameras',
      icon: Tag,
    },
  };
  const ActiveSectionIcon = sectionMeta[section].icon;

  const activeUsersCount = users.filter((u) => u.status === 'active').length;
  const suspendedUsersCount = users.filter((u) => u.status !== 'active').length;
  const normalizedUserQuery = userSearch.trim().toLowerCase();
  const filteredUsers = users.filter((u) => {
    if (userStatusFilter === 'active' && u.status !== 'active') return false;
    if (userStatusFilter === 'suspended' && u.status === 'active') return false;
    if (
      normalizedUserQuery &&
      !u.fullName.toLowerCase().includes(normalizedUserQuery) &&
      !u.email.toLowerCase().includes(normalizedUserQuery)
    ) {
      return false;
    }
    return true;
  });

  const USERS_PER_PAGE = 10;
  const totalUserPages = Math.max(1, Math.ceil(filteredUsers.length / USERS_PER_PAGE));
  const safeUserPage = Math.min(userPage, totalUserPages);
  const pagedUsers = filteredUsers.slice((safeUserPage - 1) * USERS_PER_PAGE, safeUserPage * USERS_PER_PAGE);

  const filteredTransactions = transactions.filter(
    (t) => financeFilter === 'all' || t.paymentMode === financeFilter
  );
  const totalFinanceVolumeCents =
    financeSummary.verifiedGrossCents + financeSummary.pendingCents;
  const netVerifiedCents = Math.max(
    0,
    financeSummary.verifiedGrossCents - financeSummary.refundedCents
  );
  const financeChartData = [
    {
      name: 'Cash',
      Amount: Math.round((financeSummary.cashCents ?? 0) / 100),
    },
    {
      name: 'Online',
      Amount: Math.round((financeSummary.onlineCents ?? 0) / 100),
    },
    {
      name: 'Pending',
      Amount: Math.round((financeSummary.pendingCents ?? 0) / 100),
    },
    {
      name: 'Refunded',
      Amount: Math.round((financeSummary.refundedCents ?? 0) / 100),
    },
  ];
  const activeFacilitiesCount = locations.filter((loc) => loc.status === 'active').length;

  return (
    <div className="flex-1 flex flex-col min-h-[calc(100vh-57px)] bg-transparent">
      {/* Main Content (Spacious full-width workspace — navigation consolidated in primary AppShell sidebar) */}
      <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <div>
        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <ActiveSectionIcon className="w-5 h-5 text-[#e07a5f] shrink-0" />
              <h1 className="text-xl lg:text-2xl font-bold text-[#f8fafc] truncate">
                {sectionMeta[section].label}
              </h1>
            </div>
            <p className="text-xs text-[#94a3b8] mt-1">
              {sectionMeta[section].subtitle}
            </p>
          </div>
          {/* Configuration panels own their own data load, so only one refresh control is shown. */}
          {section !== 'categories' && (
            <MorphActionButton
              type="button"
              variant="secondary"
              size="sm"
              label="Refresh"
              actionIcon={Check}
              loadingIcon={<RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />}
              loading={refreshLane.isRefreshing}
              onClick={() => void refreshLane.run(() => loadAll())}
              className="rounded-xl px-3 py-2"
            />
          )}
        </div>
        <RefreshParkingLane isRefreshing={refreshLane.isRefreshing && section !== 'categories'} />
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={section}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={TAB_CONTAINER_TRANSITION}
            className="space-y-6"
          >
        {/* 1. MAIN DASHBOARD */}
        {section === 'dashboard' && !dashboard && loading && <DashboardSkeleton />}

        {section === 'dashboard' && dashboard && (
          <AdminDashboardPanels
            kpis={dashboard.kpis}
            facilityPerformance={dashboard.facilityPerformance}
            integrationHealth={dashboard.integrationHealth}
            supportReports={supportReports}
            feedback={feedback}
            finance={financeSummary}
            transactions={transactions}
            locations={locations.map((loc) => ({ id: loc.id, code: loc.code, name: loc.name }))}
            selectedLocationId={activeDashLocId}
            onSelectLocation={handleSelectDashboardLocation}
            liveMetrics={liveMetrics}
            onSelectSection={(next) => onSelectSection?.(next)}
          />
        )}

        {/* 2. USER MANAGEMENT */}
        {section === 'users' && (
          <StaggerView className="space-y-5">
            <div className="slotix-stagger grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <MetricCard
                label="Total Accounts"
                icon={Users}
                accent="turquoise"
                value={<RollingNumber value={users.length} />}
                sublabel={`${activeUsersCount} active · ${suspendedUsersCount} suspended`}
                progress={users.length > 0 ? 100 : 0}
              />
              <MetricCard
                label="Active Users"
                icon={UserCheck}
                accent="emerald"
                value={<RollingNumber value={activeUsersCount} />}
                sublabel={`${users.length > 0 ? Math.round((activeUsersCount / users.length) * 100) : 0}% in good standing`}
                progress={users.length > 0 ? Math.round((activeUsersCount / users.length) * 100) : 0}
              />
              <MetricCard
                label="Suspended"
                icon={UserX}
                accent={suspendedUsersCount > 0 ? 'amber' : 'cyan'}
                value={<RollingNumber value={suspendedUsersCount} />}
                sublabel={suspendedUsersCount > 0 ? 'Access temporarily disabled' : 'Zero suspended accounts'}
                progress={users.length > 0 ? Math.round((suspendedUsersCount / users.length) * 100) : 0}
              />
              <MetricCard
                label="Assigned Staff"
                icon={UserCog}
                accent="cyan"
                value={<RollingNumber value={assignments.length} />}
                sublabel={`Across ${locations.length} facilit${locations.length === 1 ? 'y' : 'ies'}`}
                progress={
                  locations.length > 0
                    ? Math.min(100, Math.round((assignments.length / locations.length) * 100))
                    : 0
                }
              />
            </div>

            <div className="slotix-panel slotix-no-lift flex flex-wrap items-center gap-2.5 rounded-xl border border-white/[0.08] p-3">
              <div className="relative min-w-[210px] flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748b]"
                  aria-hidden="true"
                />
                <input
                  value={userSearch}
                  onChange={(event) => {
                    setUserSearch(event.target.value);
                    setUserPage(1);
                  }}
                  placeholder="Search user name or email"
                  aria-label="Search users"
                  className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#0f1117] pl-9 pr-3 text-xs text-[#f8fafc] placeholder:text-[#64748b] outline-none transition-colors focus:border-[#e07a5f] focus:ring-2 focus:ring-[#e07a5f]/20"
                />
              </div>
              <GlassSelect
                aria-label="Filter user status"
                value={userStatusFilter}
                onChange={(event) => {
                  setUserStatusFilter(event.target.value as 'all' | 'active' | 'suspended');
                  setUserPage(1);
                }}
                className="h-9 min-w-[140px] text-xs"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active Only</option>
                <option value="suspended">Suspended Only</option>
              </GlassSelect>
            </div>

            <PanelCard
              className="slotix-no-lift"
              title="Registered Accounts"
              subtitle="Update user access state across your facilities"
              icon={Users}
              action={
                <StatusPill tone={suspendedUsersCount > 0 ? 'amber' : 'emerald'}>
                  {filteredUsers.length} matching
                </StatusPill>
              }
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#262932] text-[#94a3b8]">
                    <tr>
                      <th className="py-3 px-4 font-medium">User</th>
                      <th className="py-3 px-4 font-medium">Email</th>
                      <th className="py-3 px-4 font-medium">Account Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262932]/70">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="py-8 text-center text-[#94a3b8]">
                          No registered user accounts match these filters.
                        </td>
                      </tr>
                    ) : (
                      pagedUsers.map((u) => (
                        <tr key={u.id} className="transition-colors hover:bg-[#e07a5f]/[0.05]">
                          <td className="py-3 px-4 font-medium text-white">{u.fullName}</td>
                          <td className="py-3 px-4 text-[#cbd5e1] font-mono">{u.email}</td>
                          <td className="py-3 px-4">
                            <GlassSelect
                              aria-label={`Status for ${u.fullName}`}
                              disabled={busyKey === `user-${u.id}`}
                              value={u.status}
                              onChange={(e) => void handleUpdateUser(u.id, { status: e.target.value })}
                              className="min-w-[130px] text-xs"
                            >
                              <option value="active">Active</option>
                              <option value="suspended">Suspended</option>
                            </GlassSelect>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#262932] pt-3 text-xs text-[#94a3b8]">
                <span className="font-mono tabular-nums">
                  Page {safeUserPage} of {totalUserPages} · {filteredUsers.length} users · Top {USERS_PER_PAGE} per page
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeUserPage <= 1}
                    onClick={() => setUserPage((prev) => Math.max(1, prev - 1))}
                    className="rounded-lg border border-[#2e323c] bg-[#13151b] px-3 py-1.5 font-medium text-[#f8fafc] disabled:opacity-40 disabled:cursor-not-allowed hover:border-[#e07a5f]/50 cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={safeUserPage >= totalUserPages}
                    onClick={() => setUserPage((prev) => Math.min(totalUserPages, prev + 1))}
                    className="rounded-lg border border-[#2e323c] bg-[#13151b] px-3 py-1.5 font-medium text-[#f8fafc] disabled:opacity-40 disabled:cursor-not-allowed hover:border-[#e07a5f]/50 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            </PanelCard>
          </StaggerView>
        )}

        {/* 5. PARKING CONFIGURATION */}
        {section === 'categories' && (
          <AdminParkingConfigPanel
            locations={locations.map((location) => ({
              id: location.id,
              name: location.name,
              code: location.code,
            }))}
          />
        )}



        {/* 3. PARKING MANAGER MANAGEMENT */}
        {section === 'managers' && (
          <StaggerView className="space-y-5">
            <div className="slotix-stagger grid grid-cols-2 lg:grid-cols-3 gap-3.5">
              <MetricCard
                label="Assigned Managers"
                icon={UserCog}
                accent="turquoise"
                value={<RollingNumber value={assignments.length} />}
                sublabel={managerFacility ? `Scoped to ${managerFacility.code}` : 'Facility assignments'}
                progress={
                  locations.length > 0
                    ? Math.min(100, Math.round((assignments.length / locations.length) * 100))
                    : assignments.length > 0
                      ? 100
                      : 0
                }
              />
              <MetricCard
                label="Facilities in Scope"
                icon={Building2}
                accent="emerald"
                value={<RollingNumber value={locations.length} />}
                sublabel={`${activeFacilitiesCount} active`}
                progress={
                  locations.length > 0 ? Math.round((activeFacilitiesCount / locations.length) * 100) : 0
                }
              />
              <MetricCard
                label="Primary Facility"
                icon={ShieldCheck}
                accent="amber"
                value={managerFacility ? managerFacility.code : 'Unlinked'}
                sublabel={managerFacility ? managerFacility.name : 'Link an admin facility first'}
                progress={managerFacility ? 100 : 0}
              />
            </div>

            <div className="grid lg:grid-cols-3 gap-6">
              <PanelCard
                title="Create a Parking Manager"
                subtitle="The manager signs in on the login screen and lands on the Parking Manager Panel for your facility."
                icon={UserPlus}
                className="slotix-no-lift h-fit"
              >
                <form onSubmit={handleCreateManager} className="space-y-3.5 text-xs">
                  <div className="rounded-lg border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-3 py-2">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#e07a5f]">
                      <Building2 className="w-3 h-3" /> Your facility
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[#cbd5e1]">
                      {managerFacility
                        ? `${managerFacility.code} · ${managerFacility.name}`
                        : 'No facility linked to this admin account yet'}
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-[#94a3b8]">Manager Full Name</span>
                    <input
                      required
                      minLength={2}
                      maxLength={100}
                      placeholder="Rohit Sharma"
                      value={managerName}
                      onChange={(e) => setManagerName(e.target.value)}
                      className={settingsInputClass}
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[#94a3b8]">Manager Email</span>
                    <input
                      type="email"
                      required
                      placeholder="manager@slotix.ai"
                      value={managerEmail}
                      onChange={(e) => setManagerEmail(e.target.value)}
                      className={`${settingsInputClass} font-mono`}
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[#94a3b8]">Set Password</span>
                    <div className="relative">
                      <input
                        type={showManagerPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        maxLength={128}
                        autoComplete="new-password"
                        placeholder="At least 6 characters"
                        value={managerPassword}
                        onChange={(e) => setManagerPassword(e.target.value)}
                        className={`${settingsInputClass} pr-9`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowManagerPassword((value) => !value)}
                        aria-label={showManagerPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#94a3b8] hover:text-white cursor-pointer"
                      >
                        {showManagerPassword ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </label>

                  <MorphActionButton
                    type="submit"
                    variant="copper"
                    label="Create Parking Manager"
                    actionIcon={UserPlus}
                    loading={busyKey === 'create-mgr'}
                    success={Boolean(createdManager) && busyKey !== 'create-mgr'}
                    disabled={!managerFacility}
                    className="w-full rounded-lg py-2.5"
                  />

                  {createdManager && (
                    <div className="rounded-lg border border-[#e07a5f]/30 bg-[#e07a5f]/10 p-3 space-y-1.5">
                      <div className="text-[11px] font-semibold text-[#f28c6b]">
                        Manager created. Share these sign-in details.
                      </div>
                      <div className="font-mono text-[11px] text-[#cbd5e1] break-all">
                        {createdManager.fullName}
                      </div>
                      <div className="font-mono text-[11px] text-[#cbd5e1] break-all">
                        Email: {createdManager.email}
                      </div>
                      <div className="font-mono text-[11px] text-[#cbd5e1] break-all">
                        Password: {createdManager.password}
                      </div>
                      <button
                        type="button"
                        onClick={() => setCreatedManager(null)}
                        className="text-[11px] text-[#94a3b8] hover:text-white cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </form>
              </PanelCard>

              <PanelCard
                className="lg:col-span-2 slotix-no-lift h-fit"
                title="Assigned Managers"
                subtitle={`${assignments.length} active location staff assignment${assignments.length === 1 ? '' : 's'}`}
                icon={Users}
                action={
                  managerFacility ? (
                    <StatusPill tone="emerald">{managerFacility.code}</StatusPill>
                  ) : undefined
                }
              >
                {assignments.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#94a3b8]">
                    No managers at {managerFacility ? managerFacility.name : 'your facility'} yet.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {assignments.map((a) => (
                      <div
                        key={a.id}
                        className="slotix-mini slotix-card-hover relative flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/[0.08] p-3.5"
                      >
                        <div className="relative z-10 flex min-w-0 items-center gap-3">
                          <span className="slotix-mini-icon h-8 w-8 shrink-0 rounded-lg">
                            <UserCog className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-white">{a.managerName}</div>
                            <div className="truncate text-xs text-[#94a3b8]">
                              {a.managerEmail} · Assigned to{' '}
                              <span className="text-[#e07a5f] font-mono">{a.locationCode}</span> (
                              {a.locationName})
                            </div>
                          </div>
                        </div>
                        <div className="relative z-10">
                          <HoldToDelete
                            onConfirm={() => void handleRevokeAssignment(a.id)}
                            busy={busyKey === `revoke-${a.id}`}
                            idleLabel="Hold to delete"
                            aria-label="Hold to delete manager assignment"
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/25 bg-rose-500/[0.06] px-2.5 py-1.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/15 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </HoldToDelete>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </PanelCard>
            </div>
          </StaggerView>
        )}

        {/* 5. FINANCIAL MANAGEMENT (NO Platform Commission Management) */}
        {section === 'finance' && (
          loading && !demoMode && transactions.length === 0 ? (
            <FinancePanelSkeleton />
          ) : (
          <StaggerView className="space-y-5">
            <div className="slotix-stagger grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <button
                type="button"
                onClick={() => setFinanceFilter('all')}
                aria-pressed={financeFilter === 'all'}
                className="w-full text-left rounded-2xl cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e07a5f]"
              >
                <MetricCard
                  label="Net Verified Revenue"
                  icon={CreditCard}
                  accent="emerald"
                  className={financeFilter === 'all' ? 'ring-1 ring-[#e07a5f]/70' : ''}
                  value={<RollingNumber value={Math.round(netVerifiedCents / 100)} format={(n) => formatCurrency(Math.round(n * 100))} />}
                  sublabel={`${formatCurrency(financeSummary.refundedCents)} refunded`}
                  aside={
                    <RadialGauge
                      value={
                        totalFinanceVolumeCents > 0
                          ? Math.round((netVerifiedCents / totalFinanceVolumeCents) * 100)
                          : 0
                      }
                      size={52}
                    />
                  }
                  progress={
                    totalFinanceVolumeCents > 0
                      ? Math.round((netVerifiedCents / totalFinanceVolumeCents) * 100)
                      : 0
                  }
                />
              </button>
              <button
                type="button"
                onClick={() => setFinanceFilter('cash')}
                aria-pressed={financeFilter === 'cash'}
                className="w-full text-left rounded-2xl cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e07a5f]"
              >
                <MetricCard
                  label="In Cash"
                  icon={Wallet}
                  accent="turquoise"
                  className={financeFilter === 'cash' ? 'ring-1 ring-[#e07a5f]/70' : ''}
                  value={<RollingNumber value={Math.round(financeSummary.cashCents / 100)} format={(n) => formatCurrency(Math.round(n * 100))} />}
                  sublabel="Walk-in cash collected"
                  progress={
                    totalFinanceVolumeCents > 0
                      ? Math.round((financeSummary.cashCents / totalFinanceVolumeCents) * 100)
                      : 0
                  }
                />
              </button>
              <button
                type="button"
                onClick={() => setFinanceFilter('online')}
                aria-pressed={financeFilter === 'online'}
                className="w-full text-left rounded-2xl cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e07a5f]"
              >
                <MetricCard
                  label="Online Payment"
                  icon={CreditCard}
                  accent="cyan"
                  className={financeFilter === 'online' ? 'ring-1 ring-[#e07a5f]/70' : ''}
                  value={<RollingNumber value={Math.round(financeSummary.onlineCents / 100)} format={(n) => formatCurrency(Math.round(n * 100))} />}
                  sublabel="UPI / gateway verified"
                  progress={
                    totalFinanceVolumeCents > 0
                      ? Math.round((financeSummary.onlineCents / totalFinanceVolumeCents) * 100)
                      : 0
                  }
                />
              </button>
              <button
                type="button"
                onClick={() => setFinanceFilter('pending')}
                aria-pressed={financeFilter === 'pending'}
                className="w-full text-left rounded-2xl cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e07a5f]"
              >
                <MetricCard
                  label="Pending Payment"
                  icon={Clock}
                  accent={financeSummary.pendingCents > 0 ? 'amber' : 'emerald'}
                  className={financeFilter === 'pending' ? 'ring-1 ring-[#e07a5f]/70' : ''}
                  value={<RollingNumber value={Math.round(financeSummary.pendingCents / 100)} format={(n) => formatCurrency(Math.round(n * 100))} />}
                  sublabel="Awaiting customer payment"
                  progress={
                    totalFinanceVolumeCents > 0
                      ? Math.round((financeSummary.pendingCents / totalFinanceVolumeCents) * 100)
                      : 0
                  }
                />
              </button>
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <PanelCard
                className="lg:col-span-2 slotix-no-lift"
                title="Collections by Payment Channel"
                subtitle="INR settlement breakdown across Cash, Online, Pending, and Refunds"
                icon={BarChart3}
              >
                <div className="slotix-chart-frame h-[190px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      key={`finance-chart-${financeFilter}-${financeSummary.totalTransactions}`}
                      data={financeChartData}
                      margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#1a1e28" vertical={false} />
                      <XAxis dataKey="name" {...chartAxisProps} />
                      <YAxis {...chartAxisProps} width={56} />
                      <Tooltip
                        content={
                          <ChartTooltip
                            valueFormatter={(value) => formatCurrency(Math.round(value * 100))}
                          />
                        }
                      />
                      <Bar
                        dataKey="Amount"
                        fill="#e07a5f"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={52}
                        isAnimationActive={!reducedMotion}
                        animationDuration={600}
                        animationEasing="ease-out"
                        animationBegin={0}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </PanelCard>

              <PanelCard
                className="slotix-no-lift"
                title="Settlement Summary"
                subtitle="Live transaction metrics"
                icon={Wallet}
              >
                <div className="grid grid-cols-2 gap-2">
                  <MiniStat
                    label="Transactions"
                    value={financeSummary.totalTransactions}
                    hint="total records"
                  />
                  <MiniStat
                    label="Gross Verified"
                    value={financeSummary.verifiedGrossCents}
                    formatValue={(n) => formatCurrency(Math.round(n))}
                    tone="emerald"
                  />
                  <MiniStat
                    label="Refunded"
                    value={financeSummary.refundedCents}
                    formatValue={(n) => formatCurrency(Math.round(n))}
                    tone="amber"
                  />
                  <MiniStat
                    label="Settled Share"
                    value={
                      totalFinanceVolumeCents > 0
                        ? Math.round((netVerifiedCents / totalFinanceVolumeCents) * 100)
                        : 0
                    }
                    formatValue={(n) => `${Math.round(n)}%`}
                    tone="accent"
                    progress={
                      totalFinanceVolumeCents > 0
                        ? Math.round((netVerifiedCents / totalFinanceVolumeCents) * 100)
                        : 0
                    }
                  />
                </div>
              </PanelCard>
            </div>

            <PanelCard
              className="slotix-no-lift"
              title="Transaction Ledger"
              subtitle={`Showing ${filteredTransactions.length} transaction${filteredTransactions.length === 1 ? '' : 's'}`}
              icon={CreditCard}
              action={
                <div className="flex flex-wrap items-center gap-1 rounded-full border border-white/[0.08] bg-[#0f1117] p-0.5">
                  {(
                    [
                      { id: 'all', label: 'All transactions' },
                      { id: 'cash', label: 'In Cash' },
                      { id: 'online', label: 'Online Payment' },
                      { id: 'pending', label: 'Pending Payment' },
                    ] as const
                  ).map((tab) => {
                    const active = financeFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFinanceFilter(tab.id)}
                        className={`relative rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                          active ? 'text-[#f8fafc]' : 'text-[#94a3b8] hover:text-[#f8fafc]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="admin-finance-filter-pill"
                            transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.7 }}
                            className="slotix-nav-active slotix-nav-pill pointer-events-none absolute inset-0 z-0 rounded-full border"
                            aria-hidden="true"
                          />
                        )}
                        <span className="relative z-10">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              }
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#262932] text-[#94a3b8]">
                    <tr>
                      <th className="py-3 px-4 font-medium">Provider Ref</th>
                    <th className="py-3 px-4 font-medium">Facility / Booking</th>
                    <th className="py-3 px-4 font-medium">Customer</th>
                    <th className="py-3 px-4 font-medium">Method</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#262932]/70">
                  {filteredTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-[#94a3b8]">
                        No payment records match this payment mode.
                      </td>
                    </tr>
                  ) : (
                    filteredTransactions.map((t) => (
                      <tr key={t.id} className="transition-colors hover:bg-[#e07a5f]/[0.05]">
                        <td className="py-3 px-4 font-mono text-[#cbd5e1]">
                          {t.providerReference}
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-white">{t.locationName}</div>
                          <div className="font-mono text-[11px] text-[#94a3b8]">{t.bookingRef}</div>
                        </td>
                        <td className="py-3 px-4 text-[#94a3b8]">{t.customerEmail}</td>
                        <td className="py-3 px-4">
                          {t.paymentMode === 'cash' ? (
                            <span className="inline-flex items-center rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/15 px-2 py-0.5 text-[10px] font-semibold text-[#f28c6b]">
                              Cash
                            </span>
                          ) : t.paymentMode === 'online' ? (
                            <span className="inline-flex items-center rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-2 py-0.5 text-[10px] font-semibold text-[#e07a5f]">
                              Online
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#64748b]">—</span>
                          )}
                        </td>
                        <td
                          className={`py-3 px-4 capitalize font-medium ${
                            t.status === 'verified'
                              ? 'text-[#f28c6b]'
                              : t.status === 'failed'
                                ? 'text-rose-400'
                                : t.status === 'refunded' || t.status === 'refund_pending' || t.status === 'pending'
                                  ? 'text-amber-400'
                                  : 'text-[#e07a5f]'
                          }`}
                        >
                          {t.status === 'verified'
                            ? 'Paid'
                            : t.status === 'pending'
                              ? 'Pending'
                              : t.status === 'failed'
                                ? 'Failed'
                                : t.status.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-white tabular-nums">
                          {formatCurrency(t.amountCents, t.currency)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </div>
            </PanelCard>
          </StaggerView>
          )
        )}

        {/* 5. REPORTS & ANALYTICS (admin only) */}
        {section === 'reports' && (
          <StaggerView className="space-y-5">
            <VehicleEntryExitLogsPanel />
            <ReportsAnalyticsView
              locations={locations.map((loc) => ({ id: loc.id, name: loc.name, code: loc.code }))}
            />
          </StaggerView>
        )}

        {/* 6. VEHICLE LOGBOOK */}
        {section === 'logbook' && (
          <VehicleLogbookPanel
            locations={locations.map((loc) => ({ id: loc.id, name: loc.name, code: loc.code }))}
          />
        )}

        {/* 7. SETTINGS & PROFILE */}
        {section === 'settings' && (
          <div className="space-y-5">
          <nav className="slotix-profile-tabs" aria-label="Admin settings sections">
            {([
              { id: 'profile', label: 'My Profile', icon: UserCog },
              { id: 'password', label: 'Change Password', icon: KeyRound },
              { id: 'upi', label: 'UPI & QR Settings', icon: QrCode },
              { id: 'feedback', label: 'Feedback & Report', icon: Send },
              { id: 'logbook', label: 'Logbook & Crop Storage', icon: BookOpen },
            ] as const).map((entry) => {
              const Icon = entry.icon;
              const active = settingsTab === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => React.startTransition(() => setSettingsTab(entry.id))}
                  aria-pressed={active}
                  className={`slotix-profile-tab ${active ? 'is-active' : ''}`}
                >
                  {active && (
                    <motion.span
                      layout
                      layoutId="admin-settings-pill"
                      transition={{ type: 'spring', stiffness: 520, damping: 30, mass: 0.65 }}
                      className="slotix-subtab-pill"
                      aria-hidden="true"
                    />
                  )}
                  <Icon className="w-3.5 h-3.5" />
                  <span>{entry.label}</span>
                </button>
              );
            })}
          </nav>

          <AnimatePresence mode="wait">
            <motion.div
              key={settingsTab}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={TAB_CONTAINER_TRANSITION}
            >
          {settingsTab === 'upi' && (
            <div className="max-w-xl">
              <UpiSettingsForm />
            </div>
          )}

          {settingsTab === 'logbook' && (
            <div className="max-w-2xl">
              <CropStorageSettingsCard />
            </div>
          )}

          {settingsTab === 'profile' && (
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <form
              onSubmit={handleSaveProfile}
              className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4 text-xs h-fit"
            >
              <AdminSettingsHeading
                icon={UserCog}
                title="My Profile"
                subtitle="These details appear on the admin console and in audit records."
                badge="Admin account"
                badgeIcon={ShieldCheck}
              />
              <AvatarEditor profile={profile} />
              <label className="block space-y-1 text-[11px] text-[#94a3b8]">
                <span>Full name</span>
                <input
                  required
                  minLength={2}
                  maxLength={100}
                  value={profileForm.fullName}
                  onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                  className={settingsInputClass}
                />
              </label>
              <label className="block space-y-1 text-[11px] text-[#94a3b8]">
                <span>Email</span>
                <input
                  readOnly
                  value={profile?.email ?? ''}
                  className={`${settingsInputClass} opacity-60 font-mono cursor-not-allowed`}
                />
              </label>
              <label className="block space-y-1 text-[11px] text-[#94a3b8]">
                <span>Phone</span>
                <input
                  maxLength={30}
                  placeholder="+91 98765 43210"
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                  className={settingsInputClass}
                />
              </label>
              <label className="block space-y-1 text-[11px] text-[#94a3b8]">
                <span>Role</span>
                <input
                  readOnly
                  value={profile?.role === 'admin' ? 'Admin' : (profile?.role ?? '')}
                  className={`${settingsInputClass} opacity-60 cursor-not-allowed`}
                />
              </label>
              <MorphActionButton
                type="submit"
                variant="copper"
                label="Save profile"
                actionIcon={Save}
                loadingIcon={<UserCheck className="h-4 w-4 animate-pulse" aria-hidden="true" />}
                loading={busyKey === 'profile'}
                success={profileSaved}
                holdMs={1400}
                className="w-full rounded-lg py-2.5"
              />
            </form>
          </div>
          )}

          {settingsTab === 'password' && (
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <form
              onSubmit={handleChangePassword}
              className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4 text-xs h-fit"
            >
              <AdminSettingsHeading
                icon={KeyRound}
                title="Change Password"
                subtitle="Use at least 8 characters. You stay signed in after the change."
                badge="Account security"
                badgeIcon={ShieldCheck}
              />
              <label className="block space-y-1 text-[11px] text-[#94a3b8]">
                <span>Current password</span>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={passwordForm.currentPassword}
                  onChange={(e) =>
                    setPasswordForm({ ...passwordForm, currentPassword: e.target.value })
                  }
                  className={settingsInputClass}
                />
                <span className="block text-[11px] text-[#64748b]">
                  Leave empty only if this account has no local password yet.
                </span>
              </label>
              <label className="block space-y-1 text-[11px] text-[#94a3b8]">
                <span>New password</span>
                <input
                  required
                  minLength={8}
                  maxLength={128}
                  type="password"
                  autoComplete="new-password"
                  value={passwordForm.newPassword}
                  onChange={(e) =>
                    setPasswordForm({ ...passwordForm, newPassword: e.target.value })
                  }
                  className={settingsInputClass}
                />
              </label>
              <label className="block space-y-1 text-[11px] text-[#94a3b8]">
                <span>Confirm new password</span>
                <input
                  required
                  minLength={8}
                  maxLength={128}
                  type="password"
                  autoComplete="new-password"
                  value={passwordForm.confirmPassword}
                  onChange={(e) =>
                    setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })
                  }
                  className={settingsInputClass}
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
            </form>
          </div>
          )}

          {settingsTab === 'feedback' && (
            <form
              onSubmit={handleSendSuperAdminFeedback}
              className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4 text-xs h-fit"
            >
              <AdminSettingsHeading
                icon={Send}
                title="Feedback & Report to Super Admin"
                subtitle="Send a report or feedback to the platform owner inbox. The Super Admin sees it in the owner console reports queue."
                badge="Owner inbox"
                badgeIcon={MapPin}
              />

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1 text-[11px] text-[#94a3b8]">
                  <span className="block">Category / Type</span>
                  <GlassSelect
                    aria-label="Category / Type"
                    value={fbCategory}
                    onChange={(e) => setFbCategory(e.target.value)}
                    className="w-full text-xs"
                  >
                    <option value="platform_issue">Platform issue</option>
                    <option value="payment_issue">Payment issue</option>
                    <option value="facility_issue">Facility issue</option>
                    <option value="account_issue">Account issue</option>
                    <option value="other">Other feedback</option>
                  </GlassSelect>
                </div>
                <div className="space-y-1 text-[11px] text-[#94a3b8]">
                  <span className="block">Priority</span>
                  <GlassSelect
                    aria-label="Priority"
                    value={fbPriority}
                    onChange={(e) => setFbPriority(e.target.value)}
                    className="w-full text-xs"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </GlassSelect>
                </div>
              </div>

              <label className="block space-y-1 text-[11px] text-[#94a3b8]">
                <span>Subject</span>
                <input
                  required
                  minLength={3}
                  maxLength={160}
                  placeholder="Short summary of the report"
                  value={fbSubject}
                  onChange={(e) => setFbSubject(e.target.value)}
                  className={settingsInputClass}
                />
              </label>

              <label className="block space-y-1 text-[11px] text-[#94a3b8]">
                <span>Description</span>
                <textarea
                  required
                  minLength={10}
                  maxLength={2000}
                  rows={5}
                  placeholder="Describe the issue or feedback in detail"
                  value={fbDescription}
                  onChange={(e) => setFbDescription(e.target.value)}
                  className={`${settingsInputClass} resize-y`}
                />
              </label>

              <MorphActionButton
                type="submit"
                variant="copper"
                label="Submit to Super Admin"
                actionIcon={Send}
                loading={busyKey === 'superadmin-feedback'}
                success={feedbackSaved}
                className="w-full rounded-lg py-2.5"
              />
            </form>
          )}
            </motion.div>
          </AnimatePresence>
          </div>
        )}

        {/* 7. CUSTOMER REPORTS & HELP REPORTS */}
        {section === 'support' && (
          <StaggerView className="space-y-4">
          <div className="slotix-panel slotix-no-lift rounded-xl bg-[#13151b] border border-[#262932] divide-y divide-[#262932]/80">
            {supportReports.length === 0 ? (
              <div className="p-3">
                <RadarEmptyState
                  tone="emerald"
                  title="All clear — no open customer reports"
                  subtitle="Customer reports and support tickets submitted from the help center appear here for resolution."
                />
              </div>
            ) : (
              supportReports.map((r) => (
                <div key={r.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-[#e07a5f]">{r.reportRef}</span>
                        <span className="text-[#64748b]">·</span>
                        <span className="capitalize text-amber-300">{r.priority} priority</span>
                        <span className="text-[#64748b]">·</span>
                        <span className="text-[#94a3b8]">{r.category.replace('_', ' ')}</span>
                      </div>
                      <div className="text-sm font-semibold text-white">{r.subject}</div>
                      <p className="text-xs text-[#cbd5e1] leading-relaxed">{r.description}</p>
                      <div className="text-[11px] text-[#64748b]">
                        Submitted by {r.customerName} ({r.customerEmail}) ·{' '}
                        {formatDateTime(r.createdAt)}
                      </div>
                    </div>

                    <GlassSelect
                      aria-label={`Support report status for ${r.reportRef}`}
                      disabled={busyKey === `sup-${r.id}`}
                      value={r.status}
                      onChange={(e) =>
                        void handleUpdateSupportReport(
                          r.id,
                          e.target.value,
                          resolutionDrafts[r.id] ||
                            (e.target.value === 'resolved'
                              ? 'Investigated and resolved by Slotix Ecosystem Admin.'
                              : '')
                        )
                      }
                      className="min-w-[140px] text-xs"
                    >
                      <option value="open">Open</option>
                      <option value="in_review">In Review</option>
                      <option value="resolved">Resolved</option>
                      <option value="closed">Closed</option>
                    </GlassSelect>
                  </div>

                  {/* Resolution Note Input */}
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={resolutionDrafts[r.id] ?? ''}
                      onChange={(e) =>
                        setResolutionDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                      placeholder="Add admin resolution note..."
                      className="flex-1 rounded-lg bg-[#13151b] border border-[#262932] px-3 py-1.5 text-xs text-[#cbd5e1] placeholder:text-[#64748b]"
                    />
                    <MorphActionButton
                      type="button"
                      variant="secondary"
                      size="sm"
                      label="Save Note"
                      actionIcon={Check}
                      loading={busyKey === `sup-${r.id}`}
                      success={supportSavedId === r.id}
                      onClick={() =>
                        void handleUpdateSupportReport(
                          r.id,
                          r.status,
                          resolutionDrafts[r.id] || ''
                        )
                      }
                      className="min-h-0 rounded-lg px-3 py-1.5 text-xs font-medium text-[#e07a5f]"
                    />
                  </div>
                </div>
              ))
            )}

            {/* 8. CUSTOMER RATINGS & FEEDBACK */}
            <div className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-[#f8fafc]">
                  Customer ratings &amp; feedback ({feedback.length})
                </h3>
                {feedback.length > 0 && (
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                    ★ {
                      Math.round(
                        (feedback.reduce((sum, row) => sum + row.rating, 0) / feedback.length) * 10
                      ) / 10
                    }{' '}
                    average
                  </span>
                )}
              </div>
              {feedback.length === 0 && (
                <p className="text-xs text-[#94a3b8]">No customer ratings submitted yet.</p>
              )}
              {feedback.map((f) => (
                  <div key={f.id} className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-amber-400">
                        {'★'.repeat(f.rating)}
                        {'☆'.repeat(5 - f.rating)}
                      </span>
                      <span className="text-xs text-[#cbd5e1]">{f.customerName}</span>
                      <span className="text-xs text-[#94a3b8]">
                        {f.locationName}
                        {f.bookingRef ? ` · ${f.bookingRef}` : ''}
                      </span>
                      <span className="ml-auto text-[11px] text-[#94a3b8]">
                        {formatDateTime(f.createdAt)}
                      </span>
                    </div>
                    {f.comment && <p className="text-xs text-[#cbd5e1]">{f.comment}</p>}
                  </div>
                ))}
            </div>
          </div>
          </StaggerView>
        )}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
