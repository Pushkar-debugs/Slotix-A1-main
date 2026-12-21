import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarClock,
  Car,
  Cctv,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  HelpCircle,
  LogIn,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Star,
  Timer,
  Trash2,
  User as UserIcon,
  UserCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { GlassDatePicker } from '../../components/GlassDateRangePicker';
import { GlassSelect } from '../../components/GlassSelect';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../components/Toast';
import {
  BookingRecord,
  PaymentRecord,
  SupportReport,
  Vehicle,
} from '../../types/slotix';
import { openRazorpayTestCheckout } from '../../lib/razorpayCheckout';
import { UserProfileExtras } from './UserProfileExtras';
import { AvatarEditor } from '../../components/ProfileAvatar';
import { UpiPaymentPanel } from '../../components/UpiPaymentPanel';
import { HoldToDelete } from '../../components/HoldToDelete';
import {
  PassCountdownRing,
  QrGatePassFrame,
  QrMetallicSheenLayer,
} from '../../components/QrGatePassVisuals';
import { RefreshParkingLane, useRefreshAnimation } from '../../components/RefreshParkingLane';
import { UserDashboardPanels, UserNotification } from '../dashboards/UserDashboardPanels';
import { useDemoSimulation } from '../../context/DemoSimulationContext';
import { StaggerCard, StaggerView, TAB_CONTAINER_TRANSITION } from '../../components/StaggerView';
import { MorphActionButton } from '../../components/MorphActionButton';
import {
  DEMO_USER_BOOKINGS,
  DEMO_USER_FEEDBACK,
  DEMO_USER_NOTIFICATIONS,
  DEMO_USER_PAYMENTS,
  DEMO_USER_REPORTS,
  DEMO_USER_VEHICLES,
} from '../../lib/demoData';
import {
  buildGoogleMapsNavigationUrl,
  formatCountdown,
  formatCurrency,
  formatDateTime,
  formatElapsed,
} from '../../utils/format';

export type UserSection = 'overview' | 'bookings' | 'vehicles' | 'payments' | 'profile_support';

interface UserWorkspaceProps {
  activeSection?: UserSection;
  onOpenDiscovery: () => void;
  onDataMutated: () => void;
  onSelectSection?: (section: UserSection) => void;
}

export function UserWorkspace({
  activeSection = 'overview',
  onOpenDiscovery,
  onDataMutated,
  onSelectSection,
}: UserWorkspaceProps) {
  const { profile, refreshProfile } = useAuth();
  const { notify } = useToast();

  const section: UserSection = activeSection;
  const { demoMode } = useDemoSimulation();
  const [realBookings, setBookings] = useState<BookingRecord[]>([]);
  const [realVehicles, setVehicles] = useState<Vehicle[]>([]);
  const [realPayments, setPayments] = useState<PaymentRecord[]>([]);
  const [realReports, setReports] = useState<SupportReport[]>([]);
  const [realNotifications, setNotifications] = useState<UserNotification[]>([]);
  const [realFeedbackMine, setFeedbackMine] = useState<
    Array<{ id: number; rating: number; comment: string; createdAt: string; locationName?: string; bookingRef?: string }>
  >([]);
  // Demo Mode swaps the view to read-only sample rows; real state is untouched.
  const bookings = demoMode ? DEMO_USER_BOOKINGS : realBookings;
  const vehicles = demoMode ? DEMO_USER_VEHICLES : realVehicles;
  const payments = demoMode ? DEMO_USER_PAYMENTS : realPayments;
  const reports = demoMode ? DEMO_USER_REPORTS : realReports;
  const notifications = demoMode ? DEMO_USER_NOTIFICATIONS : realNotifications;
  const feedbackMine = demoMode ? DEMO_USER_FEEDBACK : realFeedbackMine;
  const [loading, setLoading] = useState(true);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [vehicleSaved, setVehicleSaved] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);

  // Filters & modals
  const [bookingFilter, setBookingFilter] = useState<string>('all');
  const [qrBooking, setQrBooking] = useState<BookingRecord | null>(null);
  const [signedQrPass, setSignedQrPass] = useState<{
    token: string;
    purpose: 'entry' | 'exit';
    issuedAt: string;
    expiresAt: string;
  } | null>(null);
  const [loadingQrPass, setLoadingQrPass] = useState(false);
  const [qrPassError, setQrPassError] = useState<string | null>(null);
  const [modifyBooking, setModifyBooking] = useState<BookingRecord | null>(null);
  const [upiTarget, setUpiTarget] = useState<{
    bookingId: number;
    paymentId?: number;
    locationId?: number;
    bookingRef: string;
    amountCents: number;
  } | null>(null);
  const [modifyStart, setModifyStart] = useState('');
  const [modifyEnd, setModifyEnd] = useState('');

  // Add Vehicle form
  const [plateNumber, setPlateNumber] = useState('');
  const [vehicleType, setVehicleType] = useState<'car' | 'suv' | 'motorcycle'>('car');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [color, setColor] = useState('Obsidian Black');

  // Profile form
  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [phone, setPhone] = useState(profile?.phone || '');

  useEffect(() => {
    setFullName(profile?.fullName || '');
    setPhone(profile?.phone || '');
  }, [profile]);

  // Live 1-second timer tick synchronized with authoritative server clock offset
  // Minimal pomofocus-style clock: a single interval that recomputes nowMs from the
  // latest serverOffsetMs on every tick, so a stale-closure never freezes the countdown.
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs((prev) => {
        const offset = serverOffsetMs;
        const next = Date.now() + offset;
        return Number.isFinite(next) ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [serverOffsetMs]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [bRes, vRes, pRes, rRes, fMineRes, nRes] = await Promise.all([
        apiRequest<{ bookings: BookingRecord[]; serverTime: string }>('/api/bookings'),
        apiRequest<{ vehicles: Vehicle[] }>('/api/vehicles'),
        apiRequest<{ payments: PaymentRecord[] }>('/api/payments'),
        apiRequest<{ reports: SupportReport[] }>('/api/support-reports'),
        apiRequest<{ feedback: Array<{ id: number; rating: number; comment: string; createdAt: string; locationName?: string; bookingRef?: string }> }>(
          '/api/me/feedback'
        ),
        apiRequest<{ notifications: UserNotification[] }>('/api/notifications'),
      ]);
      setBookings(bRes.bookings);
      setVehicles(vRes.vehicles);
      setPayments(pRes.payments);
      setReports(rRes.reports);
      setFeedbackMine(fMineRes.feedback || []);
      setNotifications(nRes.notifications || []);
      if (bRes.serverTime) {
        const serverTsMs = new Date(bRes.serverTime).getTime();
        if (Number.isFinite(serverTsMs)) {
          setServerOffsetMs(serverTsMs - Date.now());
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load dashboard data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeBookings = bookings.filter((b) => b.status === 'active' && b.session);
  const confirmedBookings = bookings.filter((b) => b.status === 'confirmed');
  const pastBookings = bookings.filter(
    (b) => b.status === 'completed' || b.status === 'cancelled'
  );
  const sessionHistory = bookings
    .filter((b) => b.session)
    .slice()
    .sort(
      (a, z) =>
        new Date(z.session!.entryTime).getTime() - new Date(a.session!.entryTime).getTime()
    );
  const totalVerifiedSpendCents = payments
    .filter((p) => p.status === 'verified')
    .reduce((sum, p) => sum + p.amountCents, 0);

  const fetchQrPassForBooking = useCallback(async (booking: BookingRecord) => {
    const purpose: 'entry' | 'exit' = booking.status === 'active' ? 'exit' : 'entry';
    setLoadingQrPass(true);
    setQrPassError(null);
    setSignedQrPass(null);
    try {
      const res = await apiRequest<{
        token: string;
        purpose: 'entry' | 'exit';
        issuedAt: string;
        expiresAt: string;
      }>(`/api/bookings/${booking.id}/qr-pass?purpose=${purpose}`);
      setSignedQrPass(res);
    } catch (err) {
      setQrPassError(
        err instanceof Error ? err.message : 'Unable to issue server-signed QR pass.'
      );
    } finally {
      setLoadingQrPass(false);
    }
  }, []);

  useEffect(() => {
    if (qrBooking) {
      void fetchQrPassForBooking(qrBooking);
    } else {
      setSignedQrPass(null);
      setQrPassError(null);
    }
  }, [qrBooking, fetchQrPassForBooking]);

  const handleConfirmEntry = async (bookingId: number) => {
    setBusyId(`entry-${bookingId}`);
    try {
      const qr = await apiRequest<{ token: string }>(
        `/api/bookings/${bookingId}/qr-pass?purpose=entry`
      );
      await apiRequest(`/api/bookings/${bookingId}/entry`, {
        method: 'POST',
        body: { qrToken: qr.token },
      });
      notify('Signed QR pass verified on server. Active parking session started.', 'success');
      await loadAll();
      onDataMutated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Entry verification failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleExtendSession = async (sessionId: number, additionalMinutes: number) => {
    setBusyId(`extend-${sessionId}-${additionalMinutes}`);
    try {
      const res = await apiRequest<{
        approved: boolean;
        message: string;
        extension: { decisionReason: string };
      }>(`/api/sessions/${sessionId}/extensions`, {
        method: 'POST',
        body: { additionalMinutes },
      });
      if (res.approved) {
        notify(res.message, 'success');
      } else {
        notify(`Extension rejected: ${res.extension.decisionReason}`, 'error');
      }
      await loadAll();
      onDataMutated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Extension unavailable.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmExit = async (sessionId: number) => {
    setBusyId(`exit-${sessionId}`);
    try {
      const matchingBooking = bookings.find((b) => b.session?.id === sessionId);
      if (!matchingBooking) {
        throw new Error('Unable to locate matching booking for signed exit pass.');
      }
      const qr = await apiRequest<{ token: string }>(
        `/api/bookings/${matchingBooking.id}/qr-pass?purpose=exit`
      );
      const res = await apiRequest<{ overstayChargeCents: number }>(
        `/api/sessions/${sessionId}/exit`,
        { method: 'POST', body: { qrToken: qr.token } }
      );
      notify(
        res.overstayChargeCents > 0
          ? `Signed exit verified. Overstay balance recorded (${formatCurrency(res.overstayChargeCents)} pending settlement).`
          : 'Signed exit verified and parking slot released.',
        'success'
      );
      await loadAll();
      onDataMutated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to complete exit.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCompletePendingPayment = async (booking: BookingRecord) => {
    setBusyId(`pay-${booking.id}`);
    try {
      const orderRes = await apiRequest<{
        order: {
          bookingId: number;
          bookingRef: string;
          razorpayOrderId: string;
          razorpayKeyId: string;
          amountCents: number;
          currency: string;
        };
      }>('/api/payments/razorpay/order', {
        method: 'POST',
        body: { bookingId: booking.id },
      });

      const rzpResponse = await openRazorpayTestCheckout({
        keyId: orderRes.order.razorpayKeyId,
        orderId: orderRes.order.razorpayOrderId,
        amountSubunits: orderRes.order.amountCents,
        currency: orderRes.order.currency,
        bookingRef: orderRes.order.bookingRef,
        facilityName: booking.locationName,
        customerEmail: profile?.email,
        customerName: profile?.fullName,
        customerPhone: profile?.phone ?? undefined,
      });

      await apiRequest('/api/payments/razorpay/verify', {
        method: 'POST',
        body: {
          bookingId: booking.id,
          razorpayOrderId: rzpResponse.razorpay_order_id,
          razorpayPaymentId: rzpResponse.razorpay_payment_id,
          razorpaySignature: rzpResponse.razorpay_signature,
        },
      });

      notify(`Payment verified for ${booking.bookingRef}. Slot confirmed.`, 'success');
      await loadAll();
      onDataMutated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to complete Razorpay checkout.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSettlePaymentRow = async (paymentRow: PaymentRecord) => {
    setBusyId(`pay-row-${paymentRow.id}`);
    try {
      const orderRes = await apiRequest<{
        order: {
          bookingId: number;
          bookingRef: string;
          razorpayOrderId: string;
          razorpayKeyId: string;
          amountCents: number;
          currency: string;
        };
      }>('/api/payments/razorpay/order', {
        method: 'POST',
        body: { bookingId: paymentRow.bookingId, paymentId: paymentRow.id },
      });

      const rzpResponse = await openRazorpayTestCheckout({
        keyId: orderRes.order.razorpayKeyId,
        orderId: orderRes.order.razorpayOrderId,
        amountSubunits: orderRes.order.amountCents,
        currency: orderRes.order.currency,
        bookingRef: orderRes.order.bookingRef || paymentRow.bookingRef,
        facilityName: paymentRow.locationName || 'Slotix Parking',
        customerEmail: profile?.email,
        customerName: profile?.fullName,
        customerPhone: profile?.phone ?? undefined,
      });

      await apiRequest('/api/payments/razorpay/verify', {
        method: 'POST',
        body: {
          bookingId: paymentRow.bookingId,
          razorpayOrderId: rzpResponse.razorpay_order_id,
          razorpayPaymentId: rzpResponse.razorpay_payment_id,
          razorpaySignature: rzpResponse.razorpay_signature,
        },
      });

      notify(`Payment verified for ${paymentRow.bookingRef}.`, 'success');
      await loadAll();
      onDataMutated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to settle pending payment.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleExtendBooking = async (booking: BookingRecord, additionalMinutes: number) => {
    setBusyId(`extend-${booking.id}`);
    try {
      const res = await apiRequest<{
        booking: BookingRecord;
        additionalChargeCents: number;
        paymentId: number | null;
        message: string;
      }>(`/api/bookings/${booking.id}/extend`, {
        method: 'POST',
        body: { additionalMinutes },
      });
      notify(res.message, 'success');
      await loadAll();
      onDataMutated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to extend this reservation.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelBooking = async (bookingId: number) => {
    setBusyId(`cancel-${bookingId}`);
    try {
      const res = await apiRequest<{ refunded: boolean; refundPending?: boolean }>(
        `/api/bookings/${bookingId}/cancel`,
        {
          method: 'POST',
          body: { reason: 'Cancelled via customer dashboard' },
        }
      );
      notify(
        res.refundPending
          ? 'Booking cancelled. Paid charge marked refund_pending awaiting gateway settlement.'
          : res.refunded
            ? 'Booking cancelled and payment marked refunded.'
            : 'Booking cancelled and slot released.',
        'success'
      );
      await loadAll();
      onDataMutated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to cancel booking.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openModifyModal = (b: BookingRecord) => {
    const fmt = (iso: string) => {
      const d = new Date(iso);
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
        d.getHours()
      )}:${pad(d.getMinutes())}`;
    };
    setModifyBooking(b);
    setModifyStart(fmt(b.startTime));
    setModifyEnd(fmt(b.endTime));
  };

  const handleSaveModification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modifyBooking) return;
    const startDt = new Date(modifyStart);
    const endDt = new Date(modifyEnd);
    if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt <= startDt) {
      notify('End time must be after start time.', 'error');
      return;
    }
    setBusyId(`modify-${modifyBooking.id}`);
    try {
      await apiRequest(`/api/bookings/${modifyBooking.id}`, {
        method: 'PATCH',
        body: {
          startTime: startDt.toISOString(),
          endTime: endDt.toISOString(),
        },
      });
      notify('Booking schedule updated after slot overlap validation.', 'success');
      setModifyBooking(null);
      await loadAll();
      onDataMutated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to modify booking.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setVehicleSaved(false);
    setBusyId('add-vehicle');
    try {
      await apiRequest('/api/vehicles', {
        method: 'POST',
        body: { plateNumber, vehicleType, make, model, color, isDefault: vehicles.length === 0 },
      });
      setPlateNumber('');
      setMake('');
      setModel('');
      setVehicleSaved(true);
      notify('Vehicle registered on your account.', 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to register vehicle.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSetDefaultVehicle = async (id: number) => {
    setBusyId(`default-v-${id}`);
    try {
      await apiRequest(`/api/vehicles/${id}/default`, { method: 'PATCH' });
      notify('Default vehicle updated.', 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update default vehicle.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteVehicle = async (id: number) => {
    setBusyId(`del-v-${id}`);
    try {
      await apiRequest(`/api/vehicles/${id}`, { method: 'DELETE' });
      notify('Vehicle removed.', 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to remove vehicle.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaved(false);
    setBusyId('profile-save');
    try {
      await apiRequest('/api/me', { method: 'PATCH', body: { fullName, phone } });
      await refreshProfile();
      setProfileSaved(true);
      notify('Profile updated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update profile.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const filteredBookings = bookings.filter((b) =>
    bookingFilter === 'all' ? true : b.status === bookingFilter
  );

  const refreshLane = useRefreshAnimation();

  const sectionMeta: Record<UserSection, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
    overview: { label: 'Dashboard & Sessions', icon: Timer },
    bookings: { label: 'Bookings & History', icon: CalendarClock },
    vehicles: { label: 'Vehicles', icon: Car },
    payments: { label: 'Payments & Finance', icon: CreditCard },
    profile_support: { label: 'Profile & Support', icon: HelpCircle },
  };
  const ActiveSectionIcon = sectionMeta[section].icon;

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
            <p className="text-xs text-[#94a3b8] mt-1 truncate">
              Signed in as {profile?.fullName} · {profile?.email}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <MorphActionButton
              type="button"
              variant="primary"
              size="sm"
              label="Find Parking on Map"
              actionIcon={CalendarClock}
              onClick={onOpenDiscovery}
              className="rounded-xl px-3.5 py-2"
            />
            <MorphActionButton
              type="button"
              variant="secondary"
              size="sm"
              label="Refresh"
              actionIcon={Check}
              loading={refreshLane.isRefreshing}
              loadingIcon={<RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />}
              onClick={() => void refreshLane.run(() => loadAll())}
              className="rounded-xl px-3 py-2"
            />
          </div>
        </div>
        <RefreshParkingLane isRefreshing={refreshLane.isRefreshing} />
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
        {/* OVERVIEW & ACTIVE SESSIONS */}
        {section === 'overview' && (
          <StaggerView className="space-y-6">
            <UserDashboardPanels
              profileName={profile?.fullName || 'Driver'}
              vehiclesCount={vehicles.length}
              bookings={bookings}
              payments={payments}
              feedback={feedbackMine}
              reports={reports}
              notifications={notifications}
              onSelectSection={(next) => onSelectSection?.(next)}
              onOpenDiscovery={onOpenDiscovery}
            />

            {/* Active Parking Sessions with Authoritative Server Timer */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-[#cbd5e1]">Active Parking Sessions</h2>
              {activeBookings.length === 0 ? (
                <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-white/[0.07] bg-[#13151b] p-6 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-4">
                    <svg
                      viewBox="0 0 72 48"
                      className="h-12 w-[72px] shrink-0 text-[#e07a5f]/45"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.25"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="1" y="1" width="70" height="46" rx="4" />
                      <path d="M14 33h44" strokeDasharray="3 3" opacity="0.6" />
                      <path d="M20 33V24l4-7h24l4 7v9" />
                      <path d="M20 33h-2v-4h4M52 33h2v-4h-4" />
                      <circle cx="26" cy="33" r="2.4" />
                      <circle cx="46" cy="33" r="2.4" />
                      <path d="M24 24h24" opacity="0.6" />
                    </svg>
                    <div>
                      <p className="text-sm font-medium text-[#cbd5e1]">
                        No active parking session
                      </p>
                      <p className="mt-0.5 text-xs text-[#94a3b8]">
                        Confirm entry on an upcoming reservation or discover a nearby garage on
                        the map.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenDiscovery}
                    className="whitespace-nowrap rounded-lg bg-[#e07a5f] px-4 py-2 text-xs font-bold text-[#140c09] hover:brightness-110 cursor-pointer"
                  >
                    Discover Parking
                  </button>
                </div>
              ) : (
                <div className="grid gap-4">
                  {activeBookings.map((b) => {
                    const sess = b.session!;
                    const countdown = formatCountdown(sess.expectedExitTime, nowMs);
                    const elapsed = formatElapsed(sess.entryTime, nowMs);
                    return (
                      <div
                        key={b.id}
                        className="relative overflow-hidden rounded-xl bg-[#13151b] border border-[#e07a5f]/40 p-5 space-y-4"
                      >
                        <QrMetallicSheenLayer />
                        <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
                          <div>
                            <div className="text-xs font-mono text-[#f28c6b]">
                              ACTIVE SESSION · {b.bookingRef} · Slot {b.slotCode}
                            </div>
                            <h3 className="text-base font-bold text-white mt-0.5">
                              {b.locationName}
                            </h3>
                            <p className="text-xs text-[#94a3b8]">
                              {b.plateNumber} ({b.vehicleLabel}) · Entered{' '}
                              {formatDateTime(sess.entryTime)}
                            </p>
                          </div>

                          <div className="flex items-center gap-5">
                            <div className="text-right">
                              <div className="text-[11px] text-[#94a3b8]">Elapsed</div>
                              <div className="font-mono text-lg font-bold text-white tabular-nums">
                                {elapsed}
                              </div>
                            </div>
                            <div className="flex items-center gap-2.5 text-right">
                              <PassCountdownRing
                                startIso={sess.entryTime}
                                endIso={sess.expectedExitTime}
                                bookingStatus={b.status}
                                nowMs={nowMs}
                                showLabel={false}
                                size={32}
                              />
                              <div>
                                <div className="text-[11px] text-[#94a3b8]">
                                  {countdown.isOverdue ? 'Overstay' : 'Remaining'}
                                </div>
                                <div
                                  className={`font-mono text-lg font-bold tabular-nums ${
                                    countdown.isOverdue ? 'text-rose-400' : 'text-[#e07a5f]'
                                  }`}
                                >
                                  {countdown.label}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="relative z-10 pt-3 border-t border-[#262932] flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs text-[#94a3b8] mr-1">Extend stay:</span>
                            {[30, 60, 120].map((mins) => (
                              <button
                                key={mins}
                                type="button"
                                disabled={busyId === `extend-${sess.id}-${mins}`}
                                onClick={() => void handleExtendSession(sess.id, mins)}
                                className="rounded-lg border border-[#2e323c] bg-[#13151b] hover:border-[#e07a5f] px-3 py-1.5 text-xs font-mono text-[#e07a5f] transition-colors cursor-pointer disabled:opacity-50"
                              >
                                +{mins === 30 ? '30m' : `${mins / 60}h`}
                              </button>
                            ))}
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setQrBooking(b)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2e323c] bg-[#13151b] hover:text-white px-3 py-2 text-xs font-medium text-[#cbd5e1] cursor-pointer"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              Gate Pass
                            </button>
                            <button
                              type="button"
                              disabled={busyId === `exit-${sess.id}`}
                              onClick={() => void handleConfirmExit(sess.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 px-4 py-2 text-xs font-bold text-[#090a0d] transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              {busyId === `exit-${sess.id}` ? 'Settling...' : 'Confirm Exit'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Confirmed Bookings Ready for Entry */}
            {confirmedBookings.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-[#cbd5e1]">
                  Confirmed Reservations Ready for Entry
                </h2>
                <div className="grid gap-3">
                  {confirmedBookings.map((b) => {
                    const endClock = formatCountdown(b.endTime, nowMs);
                    const startClock = formatCountdown(b.startTime, nowMs);
                    const hasStarted = new Date(b.startTime).getTime() <= nowMs;
                    return (
                    <div
                      key={b.id}
                      className="rounded-xl bg-[#13151b] border border-[#262932] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="text-xs font-mono text-[#e07a5f]">
                          {b.bookingRef} · Slot {b.slotCode} ({b.floor})
                        </div>
                        <div className="text-sm font-semibold text-white">{b.locationName}</div>
                        <div className="text-xs text-[#94a3b8] tabular-nums">
                          {formatDateTime(b.startTime)} → {formatDateTime(b.endTime)} ·{' '}
                          {b.plateNumber}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-4">
                        <div className="flex items-center gap-2.5">
                          <PassCountdownRing
                            startIso={b.startTime}
                            endIso={b.endTime}
                            bookingStatus={b.status}
                            nowMs={nowMs}
                            showLabel={false}
                            size={30}
                          />
                          <div>
                            <div className="text-[11px] text-[#94a3b8]">
                              {hasStarted ? 'Window ends in' : 'Parking starts in'}
                            </div>
                            <div className="font-mono text-xl font-bold text-[#e07a5f] tabular-nums">
                              {hasStarted ? endClock.label : startClock.label}
                            </div>
                            <div className="text-[10px] text-[#94a3b8] tabular-nums">
                              Ends {formatDateTime(b.endTime)}
                            </div>
                          </div>
                        </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {b.locationLat && b.locationLng && (
                          <a
                            href={buildGoogleMapsNavigationUrl({
                              destinationLat: b.locationLat,
                              destinationLng: b.locationLng,
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2e323c] bg-[#13151b] hover:border-[#e07a5f] px-3 py-2 text-xs font-medium text-[#cbd5e1]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Directions
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setQrBooking(b)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#2e323c] bg-[#13151b] hover:text-white px-3 py-2 text-xs font-medium text-[#cbd5e1] cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          QR Pass
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `entry-${b.id}`}
                          onClick={() => void handleConfirmEntry(b.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#e07a5f] hover:bg-[#f28c6b] px-4 py-2 text-xs font-bold text-[#090a0d] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          {busyId === `entry-${b.id}` ? 'Checking In...' : 'Confirm Entry'}
                        </button>
                        <div className="flex items-center gap-1 rounded-lg border border-[#2e323c] bg-[#13151b] px-1.5 py-1">
                          <span className="px-1 text-[10px] uppercase tracking-wide text-[#94a3b8]">
                            Extend
                          </span>
                          {[30, 60, 120].map((mins) => (
                            <button
                              key={mins}
                              type="button"
                              disabled={busyId === `extend-${b.id}`}
                              onClick={() => void handleExtendBooking(b, mins)}
                              className="rounded px-2 py-1 text-[11px] font-semibold text-[#e07a5f] hover:bg-[#f28c6b]/20 disabled:opacity-50 cursor-pointer"
                            >
                              {busyId === `extend-${b.id}` ? '…' : mins < 60 ? `+${mins}m` : `+${mins / 60}h`}
                            </button>
                          ))}
                        </div>
                      </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Entry & Exit History */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-[#cbd5e1]">Entry &amp; Exit History</h2>
              {sessionHistory.length === 0 ? (
                <div className="rounded-xl bg-[#13151b] border border-[#262932] p-5 text-xs text-[#94a3b8]">
                  No gate activity yet. Entry and exit timestamps appear here after you check in with your
                  QR pass.
                </div>
              ) : (
                <div className="rounded-xl bg-[#13151b] border border-[#262932] overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#262932] text-[#94a3b8]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Booking</th>
                        <th className="py-2.5 px-4 font-medium">Facility / Slot</th>
                        <th className="py-2.5 px-4 font-medium">Vehicle</th>
                        <th className="py-2.5 px-4 font-medium">Entry</th>
                        <th className="py-2.5 px-4 font-medium">Exit</th>
                        <th className="py-2.5 px-4 font-medium text-right">Duration</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#262932]/80">
                      {sessionHistory.map((h) => {
                        const sess = h.session!;
                        const duration = sess.exitTime
                          ? formatElapsed(sess.entryTime, new Date(sess.exitTime).getTime())
                          : formatElapsed(sess.entryTime, nowMs);
                        return (
                          <tr key={sess.id}>
                            <td className="py-3 px-4 font-mono text-[#e07a5f]">{h.bookingRef}</td>
                            <td className="py-3 px-4 text-[#cbd5e1]">
                              {h.locationName} · {h.slotCode}
                            </td>
                            <td className="py-3 px-4 text-[#cbd5e1]">{h.plateNumber}</td>
                            <td className="py-3 px-4 text-[#94a3b8] tabular-nums">
                              {formatDateTime(sess.entryTime)}
                            </td>
                            <td className="py-3 px-4 tabular-nums">
                              {sess.exitTime ? (
                                <span className="text-[#94a3b8]">{formatDateTime(sess.exitTime)}</span>
                              ) : (
                                <span className="text-[#f28c6b] font-semibold">Still parked</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-white tabular-nums">
                              {duration}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </StaggerView>
        )}

        {/* BOOKINGS & HISTORY */}
        {section === 'bookings' && (
          <StaggerView className="space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[#cbd5e1]">Overall Booking</h2>
              <p className="mt-0.5 text-xs text-[#94a3b8]">
                Every booking on your account: active, upcoming and past.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-[#13151b] border border-[#262932] p-4">
                <div className="text-[11px] text-[#94a3b8]">Active</div>
                <div className="font-mono text-xl font-bold text-[#f28c6b] tabular-nums">
                  {activeBookings.length}
                </div>
              </div>
              <div className="rounded-xl bg-[#13151b] border border-[#262932] p-4">
                <div className="text-[11px] text-[#94a3b8]">Upcoming</div>
                <div className="font-mono text-xl font-bold text-[#e07a5f] tabular-nums">
                  {confirmedBookings.length}
                </div>
              </div>
              <div className="rounded-xl bg-[#13151b] border border-[#262932] p-4">
                <div className="text-[11px] text-[#94a3b8]">Past</div>
                <div className="font-mono text-xl font-bold text-[#cbd5e1] tabular-nums">
                  {pastBookings.length}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#13151b] border border-[#262932] rounded-lg w-fit">
              {['all', 'confirmed', 'active', 'completed', 'cancelled', 'pending_payment'].map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setBookingFilter(st)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer capitalize ${
                      bookingFilter === st
                        ? 'bg-[#f28c6b] text-[#090a0d] font-semibold'
                        : 'text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    {st === 'all' ? 'Overall Booking' : st.replace('_', ' ')}
                  </button>
                )
              )}
            </div>

            <div className="rounded-xl bg-[#13151b] border border-[#262932] overflow-hidden">
              {filteredBookings.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#94a3b8]">
                  No bookings match this filter.
                </div>
              ) : (
                <div className="divide-y divide-[#262932]/80">
                  {filteredBookings.map((b) => (
                    <div
                      key={b.id}
                      className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-[#e07a5f]">{b.bookingRef}</span>
                          <span className="text-[#64748b]">·</span>
                          <span
                            className={`font-semibold capitalize ${
                              b.status === 'active' || b.status === 'confirmed'
                                ? 'text-[#f28c6b]'
                                : b.status === 'cancelled'
                                  ? 'text-rose-400'
                                  : 'text-[#cbd5e1]'
                            }`}
                          >
                            {b.status.replace('_', ' ')}
                          </span>
                          <span className="text-[#64748b]">·</span>
                          <span className="text-[#94a3b8] capitalize">
                            Payment: {b.paymentStatus}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-white">
                          {b.locationName} — Slot {b.slotCode}
                        </div>
                        <div className="text-xs text-[#94a3b8] tabular-nums">
                          {formatDateTime(b.startTime)} → {formatDateTime(b.endTime)} ·{' '}
                          {b.plateNumber} ({b.vehicleLabel})
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-white tabular-nums mr-2">
                          {formatCurrency(b.totalAmountCents, b.currency)}
                        </span>
                        {b.status === 'pending_payment' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setUpiTarget({
                                  bookingId: b.id,
                                  locationId: b.locationId,
                                  bookingRef: b.bookingRef,
                                  amountCents: b.totalAmountCents,
                                })
                              }
                              className="rounded-lg bg-[#f28c6b] hover:bg-[#e07a5f] px-3 py-1.5 text-xs font-bold text-[#090a0d] cursor-pointer"
                            >
                              UPI / QR
                            </button>
                            <button
                              type="button"
                              disabled={busyId === `pay-${b.id}`}
                              onClick={() => void handleCompletePendingPayment(b)}
                              className="rounded-lg border border-[#e07a5f]/45 bg-[#e07a5f]/10 hover:bg-[#e07a5f]/20 px-3 py-1.5 text-xs font-semibold text-[#f28c6b] cursor-pointer disabled:opacity-50"
                            >
                              {busyId === `pay-${b.id}` ? 'Processing...' : 'Card(Razorpay)'}
                            </button>
                          </>
                        )}
                        {['confirmed', 'pending_payment'].includes(b.status) && (
                          <>
                            <button
                              type="button"
                              onClick={() => openModifyModal(b)}
                              className="rounded-lg border border-[#2e323c] bg-[#13151b] hover:border-[#e07a5f] px-3 py-1.5 text-xs font-medium text-[#cbd5e1] cursor-pointer"
                            >
                              Modify
                            </button>
                            <button
                              type="button"
                              disabled={busyId === `cancel-${b.id}`}
                              onClick={() => void handleCancelBooking(b.id)}
                              className="rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-300 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </StaggerView>
        )}

        {/* VEHICLES */}
        {section === 'vehicles' && (
          <StaggerView wrap={false} className="grid lg:grid-cols-3 gap-6">
            <StaggerCard>
            <form
              onSubmit={handleAddVehicle}
              className="rounded-xl bg-[#13151b] border border-[#262932] p-5 space-y-3.5 h-fit"
            >
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#e07a5f]" />
                Register Vehicle
              </h2>
              <label className="block space-y-1 text-xs">
                <span className="text-[#94a3b8]">License Plate</span>
                <input
                  required
                  value={plateNumber}
                  onChange={(e) => setPlateNumber(e.target.value)}
                  placeholder="e.g. 8SLX902"
                  className="w-full rounded-lg bg-[#13151b] border border-[#2e323c] px-3 py-2 text-white font-mono uppercase"
                />
              </label>
              <div className="space-y-1 text-xs">
                <span className="block text-[#94a3b8]">Vehicle Type</span>
                <GlassSelect
                  aria-label="Vehicle Type"
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as 'car' | 'suv' | 'motorcycle')}
                  className="w-full text-xs"
                >
                  <option value="car">Car / Sedan</option>
                  <option value="suv">SUV / Crossover</option>
                  <option value="motorcycle">Motorcycle</option>
                </GlassSelect>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="text-[#94a3b8]">Make</span>
                  <input
                    required
                    value={make}
                    onChange={(e) => setMake(e.target.value)}
                    placeholder="Honda"
                    className="w-full rounded-lg bg-[#13151b] border border-[#2e323c] px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#94a3b8]">Model</span>
                  <input
                    required
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="Civic"
                    className="w-full rounded-lg bg-[#13151b] border border-[#2e323c] px-3 py-2 text-white"
                  />
                </label>
              </div>
              <label className="block space-y-1 text-xs">
                <span className="text-[#94a3b8]">Color</span>
                <input
                  required
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-full rounded-lg bg-[#13151b] border border-[#2e323c] px-3 py-2 text-white"
                />
              </label>
              <MorphActionButton
                type="submit"
                variant="copper"
                label="Save Vehicle"
                actionIcon={Car}
                loading={busyId === 'add-vehicle'}
                success={vehicleSaved}
                className="w-full rounded-lg py-2.5"
              />
            </form>
            </StaggerCard>

            <StaggerCard className="lg:col-span-2 rounded-xl bg-[#13151b] border border-[#262932] divide-y divide-[#262932]/80 h-fit">
              {vehicles.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#94a3b8]">
                  No vehicles registered yet. Add your first vehicle to speed up parking bookings.
                </div>
              ) : (
                vehicles.map((v) => (
                  <div key={v.id} className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-bold text-white">
                          {v.plateNumber}
                        </span>
                        {v.isDefault && (
                          <span className="text-[11px] font-medium text-[#e07a5f]">· Default</span>
                        )}
                      </div>
                      <div className="text-xs text-[#94a3b8] mt-0.5">
                        {v.make} {v.model} · {v.color} · {v.vehicleType.toUpperCase()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {!v.isDefault && (
                        <button
                          type="button"
                          onClick={() => void handleSetDefaultVehicle(v.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#2e323c] px-2.5 py-1.5 text-xs text-[#cbd5e1] hover:border-[#e07a5f] hover:text-[#e07a5f] cursor-pointer"
                        >
                          <Star className="w-3.5 h-3.5" />
                          Set Default
                        </button>
                      )}
                      <HoldToDelete
                        onConfirm={() => void handleDeleteVehicle(v.id)}
                        idleLabel="Hold to delete"
                        aria-label="Hold to delete vehicle"
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/25 bg-rose-500/[0.06] px-2 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/15 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </HoldToDelete>
                    </div>
                  </div>
                ))
              )}
            </StaggerCard>
          </StaggerView>
        )}

        {/* PAYMENTS & FINANCE */}
        {section === 'payments' && (
          <StaggerView className="space-y-3">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#262932] bg-[#13151b] p-3 text-[11px] text-[#94a3b8]">
            <span>Pay with UPI / QR or Card(Razorpay) in INR (₹).</span>
            <span className="rounded-full border border-[#e07a5f]/25 bg-[#e07a5f]/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#e07a5f]">
              Test mode
            </span>
          </div>
          <div className="rounded-xl bg-[#13151b] border border-[#262932] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#262932] text-[#94a3b8]">
                <tr>
                  <th className="py-3 px-4 font-medium">Reference</th>
                  <th className="py-3 px-4 font-medium">Booking / Facility</th>
                  <th className="py-3 px-4 font-medium">Method</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                  <th className="py-3 px-4 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262932]/70">
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#94a3b8]">
                      No payment transactions recorded yet.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => (
                    <tr key={p.id} className="hover:bg-[#262932]/30">
                      <td className="py-3 px-4 font-mono text-[#cbd5e1]">{p.providerReference}</td>
                      <td className="py-3 px-4">
                        <div className="text-[#f8fafc] font-medium">{p.locationName}</div>
                        <div className="font-mono text-[11px] text-[#94a3b8]">{p.bookingRef}</div>
                      </td>
                      <td className="py-3 px-4 text-[#cbd5e1]">{p.paymentMethodLabel}</td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-medium capitalize ${
                              p.status === 'verified'
                                ? 'text-[#f28c6b]'
                                : p.status === 'failed'
                                  ? 'text-rose-400'
                                  : p.status === 'refunded' || p.status === 'refund_pending'
                                    ? 'text-amber-400'
                                    : 'text-amber-300'
                            }`}
                          >
                            {p.status.replace('_', ' ')}
                          </span>
                          {(p.status === 'pending' || p.status === 'failed') &&
                            p.amountCents > 0 &&
                            !bookings.some(
                              (b) => b.id === p.bookingId && b.status === 'cancelled'
                            ) && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setUpiTarget({
                                      bookingId: p.bookingId,
                                      paymentId: p.id,
                                      locationId: p.locationId,
                                      bookingRef: p.bookingRef,
                                      amountCents: p.amountCents,
                                    })
                                  }
                                  className="rounded bg-[#f28c6b]/20 border border-[#f28c6b]/40 px-2 py-0.5 text-[11px] font-medium text-[#e07a5f] hover:bg-[#f28c6b]/30 cursor-pointer"
                                >
                                  UPI / QR
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === `pay-row-${p.id}`}
                                  onClick={() => void handleSettlePaymentRow(p)}
                                  className="rounded bg-[#e07a5f]/10 border border-[#e07a5f]/40 px-2 py-0.5 text-[11px] font-medium text-[#f28c6b] hover:bg-[#e07a5f]/20 disabled:opacity-50 cursor-pointer"
                                >
                                  {busyId === `pay-row-${p.id}` ? 'Processing...' : 'Card(Razorpay)'}
                                </button>
                              </>
                            )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-white tabular-nums">
                        {formatCurrency(p.amountCents, p.currency)}
                      </td>
                      <td className="py-3 px-4 text-right text-[#94a3b8] tabular-nums">
                        {formatDateTime(p.createdAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          </StaggerView>
        )}

        {/* PROFILE & SUPPORT */}
        {section === 'profile_support' && (
          <UserProfileExtras
            bookings={bookings}
            accountPanel={
              <form
                onSubmit={handleSaveProfile}
                className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4 h-fit"
              >
                <div className="relative flex items-start gap-3 pr-14">
                  <span className="slotix-profile-icon">
                    <UserIcon className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-semibold text-[#f8fafc]">Account Profile</h2>
                    <p className="mt-0.5 text-xs text-[#94a3b8]">
                      Your name, phone and avatar appear on bookings and gate passes.
                    </p>
                  </div>
                  <span className="slotix-profile-badge">
                    <Cctv className="h-3 w-3" />
                    ANPR account
                  </span>
                </div>
                <AvatarEditor profile={profile} />
                <label className="block space-y-1 text-[11px] text-[#94a3b8]">
                  <span>Email</span>
                  <input
                    disabled
                    value={profile?.email || ''}
                    className="w-full rounded-lg bg-[#0f1117] border border-white/[0.08] px-3 py-2 text-[#64748b]"
                  />
                </label>
                <label className="block space-y-1 text-[11px] text-[#94a3b8]">
                  <span>Full Name</span>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-lg bg-[#0f1117] border border-white/[0.08] px-3 py-2 text-white outline-none transition-colors focus:border-[#e07a5f] focus:ring-2 focus:ring-[#e07a5f]/20"
                  />
                </label>
                <label className="block space-y-1 text-[11px] text-[#94a3b8]">
                  <span>Phone Number</span>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 (415) 555-0192"
                    className="w-full rounded-lg bg-[#0f1117] border border-white/[0.08] px-3 py-2 text-white outline-none transition-colors focus:border-[#e07a5f] focus:ring-2 focus:ring-[#e07a5f]/20"
                  />
                </label>
                <MorphActionButton
                  type="submit"
                  variant="copper"
                  label="Update Profile"
                  actionIcon={Save}
                  loadingIcon={<UserCheck className="h-4 w-4 animate-pulse" aria-hidden="true" />}
                  loading={busyId === 'profile-save'}
                  success={profileSaved}
                  className="rounded-lg px-4 py-2"
                />
              </form>
            }
          />
        )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* QR Pass Modal */}
      <AnimatePresence>
      {qrBooking && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#090a0d]/80 backdrop-blur-sm p-3.5 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQrBooking(null);
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-sm max-h-[90dvh] overflow-y-auto overflow-x-hidden rounded-2xl bg-[#13151b] border border-[#e07a5f]/35 p-5 sm:p-6 text-center space-y-4 shadow-2xl"
          >
            <QrMetallicSheenLayer />
            <div className="relative z-10 flex items-center justify-between">
              <span className="text-xs font-mono font-semibold text-[#e07a5f]">{qrBooking.bookingRef}</span>
              <button
                type="button"
                onClick={() => setQrBooking(null)}
                aria-label="Close QR pass"
                className="p-2 rounded-lg text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#1a1e28] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {loadingQrPass ? (
              <div className="relative z-10 py-10 text-xs text-[#94a3b8]">
                Generating cryptographically signed gate pass...
              </div>
            ) : signedQrPass ? (
              <div className="relative z-10 space-y-3">
                <QrGatePassFrame
                  token={signedQrPass.token}
                  size={180}
                  startIso={qrBooking.session?.entryTime ?? qrBooking.startTime}
                  endIso={qrBooking.session?.expectedExitTime ?? qrBooking.endTime}
                  tokenExpiresAt={signedQrPass.expiresAt}
                  bookingStatus={qrBooking.status}
                  nowMs={nowMs}
                />
                <div className="text-[11px] font-mono text-[#e07a5f]">
                  Signed {signedQrPass.purpose.toUpperCase()} Token · Expires{' '}
                  {formatDateTime(signedQrPass.expiresAt)}
                </div>
                <button
                  type="button"
                  onClick={() => void fetchQrPassForBooking(qrBooking)}
                  className="text-xs font-semibold text-[#94a3b8] hover:text-[#e07a5f] underline cursor-pointer"
                >
                  Refresh Signed Token
                </button>
              </div>
            ) : (
              <div className="relative z-10 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 text-xs text-amber-200 text-left">
                {qrPassError ||
                  'Unable to issue signed QR pass. Ensure QR_SIGNING_SECRET is configured on the server and booking payment is verified.'}
              </div>
            )}
            <div className="relative z-10 space-y-1">
              <div className="text-sm font-bold text-[#f8fafc]">{qrBooking.locationName}</div>
              <div className="text-xs text-[#94a3b8]">
                Slot {qrBooking.slotCode} · Plate {qrBooking.plateNumber}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* UPI / QR Payment Modal */}
      <AnimatePresence>
      {upiTarget && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#090a0d]/80 backdrop-blur-sm p-3.5 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setUpiTarget(null);
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.975 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.975 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-lg my-auto space-y-2"
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-mono font-semibold text-[#e07a5f]">
                {upiTarget.bookingRef}
              </span>
              <button
                type="button"
                onClick={() => setUpiTarget(null)}
                aria-label="Close UPI payment"
                className="p-2 rounded-lg text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#1a1e28] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <UpiPaymentPanel
              bookingId={upiTarget.bookingId}
              paymentId={upiTarget.paymentId}
              locationId={upiTarget.locationId}
              bookingRef={upiTarget.bookingRef}
              amountCents={upiTarget.amountCents}
              onConfirmed={() => {
                setUpiTarget(null);
                void loadAll();
                onDataMutated();
              }}
            />
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Modify Booking Schedule Modal */}
      <AnimatePresence>
      {modifyBooking && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#090a0d]/80 backdrop-blur-sm p-3.5 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModifyBooking(null);
          }}
        >
          <motion.form
            onSubmit={handleSaveModification}
            initial={{ opacity: 0, y: 12, scale: 0.975 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.975 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#13151b] border border-[#262932] p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#f8fafc]">
                Modify {modifyBooking.bookingRef}
              </h3>
              <button
                type="button"
                onClick={() => setModifyBooking(null)}
                aria-label="Close schedule editor"
                className="p-2 rounded-lg text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#1a1e28] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#94a3b8]">
              Slot availability is revalidated atomically inside PostgreSQL before applying your new
              schedule.
            </p>
            <div className="space-y-1 text-xs">
              <span className="block text-[#94a3b8]">Start Time</span>
              <GlassDatePicker
                includeTime
                allowClear={false}
                aria-label="Start Time"
                value={modifyStart}
                rangeFrom={modifyStart}
                rangeTo={modifyEnd}
                onChange={(next) => setModifyStart(next)}
                className="w-full min-h-[42px] text-xs"
              />
            </div>
            <div className="space-y-1 text-xs">
              <span className="block text-[#94a3b8]">End Time</span>
              <GlassDatePicker
                includeTime
                allowClear={false}
                aria-label="End Time"
                value={modifyEnd}
                rangeFrom={modifyStart}
                rangeTo={modifyEnd}
                onChange={(next) => setModifyEnd(next)}
                className="w-full min-h-[42px] text-xs"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModifyBooking(null)}
                className="min-h-[40px] rounded-xl border border-[#2e323c] bg-[#1a1e28] hover:bg-[#202430] px-4 py-2 text-xs font-semibold text-[#f8fafc] slotix-transition slotix-press cursor-pointer"
              >
                Cancel
              </button>
              <MorphActionButton
                type="submit"
                variant="primary"
                label="Save Schedule"
                actionIcon={Check}
                loading={busyId === `modify-${modifyBooking.id}`}
                className="min-h-[40px] rounded-xl px-4 py-2 font-bold"
              />
            </div>
          </motion.form>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
