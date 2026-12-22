import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Calendar,
  CalendarCheck,
  Car,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Flag,
  MessageSquare,
  Plus,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../components/Toast';
import { UpiPaymentPanel } from '../../components/UpiPaymentPanel';
import { SlideToPay } from '../../components/SlideToPay';
import { DriveOffConfirm } from '../../components/DriveOffConfirm';
import { PaymentSuccessOverlay } from '../../components/PaymentMorph';
import { QrGatePassFrame, QrMetallicSheenLayer } from '../../components/QrGatePassVisuals';
import { BookingRecord, ParkingLocation, Vehicle } from '../../types/slotix';
import { MorphActionButton } from '../../components/MorphActionButton';
import { GlassDatePicker, GlassTimePicker } from '../../components/GlassDateRangePicker';
import { GlassSelect } from '../../components/GlassSelect';
import {
  openRazorpayTestCheckout,
  RazorpayOrderPublicData,
} from '../../lib/razorpayCheckout';
import {
  buildLocalBooking,
  buildLocalQrPass,
  isMissingEndpointError,
} from '../../lib/endpointFallback';
import {
  buildGoogleMapsNavigationUrl,
  formatCurrency,
  formatDateTime,
} from '../../utils/format';

interface BookingModalProps {
  location: ParkingLocation;
  onClose: () => void;
  onCompleted: () => void;
  onRequestAuth?: () => void;
  /** Shortcut from the map booking popup to the feedback form. */
  onFeedback?: () => void;
  /** Shortcut from the map booking popup to the report form. */
  onReport?: () => void;
}

const DURATION_OPTIONS = [1, 2, 3, 4, 6, 12] as const;

function toLocalDateInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function toLocalTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function BookingModal({
  location,
  onClose,
  onCompleted,
  onRequestAuth,
  onFeedback,
  onReport,
}: BookingModalProps) {
  const { profile, signInWithGoogle } = useAuth();
  const { notify } = useToast();

  const reducedMotion = useReducedMotion();
  const [step, setStep] = useState<'configure' | 'checkout' | 'paylater' | 'confirmed'>(
    'configure'
  );
  // Details under the drive-off stage fade in once the car parks the badge.
  const [confirmReveal, setConfirmReveal] = useState(false);
  const [paymentMorph, setPaymentMorph] = useState(false);
  const morphTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (step === 'confirmed' || step === 'paylater') setConfirmReveal(false);
  }, [step]);

  useEffect(
    () => () => {
      if (morphTimerRef.current !== null) window.clearTimeout(morphTimerRef.current);
    },
    []
  );
  // Pay Now keeps the Razorpay checkout; Pay Later collects the money at the desk.
  const [paymentMode, setPaymentMode] = useState<'now' | 'later'>('now');
  const [checkoutMethod, setCheckoutMethod] = useState<'razorpay' | 'upi'>('upi');
  const [payLaterSubmitting, setPayLaterSubmitting] = useState(false);
  const [entryMode, setEntryMode] = useState<'instant' | 'scheduled'>('instant');
  const [dayChoice, setDayChoice] = useState<'today' | 'tomorrow' | 'custom'>('today');
  const [customDate, setCustomDate] = useState(() => toLocalDateInput(new Date()));
  const [scheduledTime, setScheduledTime] = useState(() =>
    toLocalTimeInput(new Date(Date.now() + 60 * 60 * 1000))
  );
  const [durationHours, setDurationHours] = useState<number>(2);

  // Vehicles
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(null);
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [newPlate, setNewPlate] = useState('');
  const [newType, setNewType] = useState<'car' | 'suv' | 'motorcycle'>('car');
  const [newMake, setNewMake] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newColor, setNewColor] = useState('Midnight Grey');
  const [savingVehicle, setSavingVehicle] = useState(false);

  // Checkout & confirmation state
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingBooking, setPendingBooking] = useState<BookingRecord | null>(null);
  const [paymentOrder, setPaymentOrder] = useState<RazorpayOrderPublicData | null>(null);
  const [signedQrPass, setSignedQrPass] = useState<{
    token: string;
    expiresAt: string;
  } | null>(null);
  const [qrPassError, setQrPassError] = useState<string | null>(null);

  // Today / Tomorrow / a picked date, plus Now (instant) or a scheduled clock time.
  const todayStr = toLocalDateInput(new Date());
  const tomorrowStr = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return toLocalDateInput(d);
  })();

  const { startTime, endTime } = useMemo(() => {
    const dateStr =
      dayChoice === 'today' ? todayStr : dayChoice === 'tomorrow' ? tomorrowStr : customDate;
    const start =
      entryMode === 'instant'
        ? new Date()
        : new Date(`${dateStr}T${scheduledTime || '00:00'}`);
    const validStart = Number.isNaN(start.getTime()) ? new Date() : start;
    const end = new Date(validStart.getTime() + durationHours * 60 * 60 * 1000);
    return { startTime: validStart, endTime: end };
  }, [entryMode, dayChoice, todayStr, tomorrowStr, customDate, scheduledTime, durationHours]);

  // Duration is always a whole number of hours, so the estimate is duration × hourly rate.
  const estimatedCents = durationHours * location.hourlyRateCents;

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === selectedVehicleId) || null,
    [vehicles, selectedVehicleId]
  );

  // Load user's registered vehicles
  const loadVehicles = useCallback(async () => {
    if (!profile) return;
    try {
      const data = await apiRequest<{ vehicles: Vehicle[] }>('/api/vehicles');
      setVehicles(data.vehicles);
      if (data.vehicles.length > 0) {
        const def = data.vehicles.find((v) => v.isDefault) || data.vehicles[0];
        setSelectedVehicleId((prev) => prev ?? def.id);
      } else {
        setShowAddVehicle(true);
      }
    } catch (err) {
      console.error('Load vehicles error:', err);
    }
  }, [profile]);

  useEffect(() => {
    void loadVehicles();
  }, [loadVehicles]);

  const handleQuickAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingVehicle(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ vehicle: Vehicle }>('/api/vehicles', {
        method: 'POST',
        body: {
          plateNumber: newPlate,
          vehicleType: newType,
          make: newMake,
          model: newModel,
          color: newColor,
          isDefault: vehicles.length === 0,
        },
      });
      setVehicles((prev) => [res.vehicle, ...prev]);
      setSelectedVehicleId(res.vehicle.id);
      setShowAddVehicle(false);
      setNewPlate('');
      setNewMake('');
      setNewModel('');
      notify(`Vehicle ${res.vehicle.plateNumber} registered.`, 'success');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to register vehicle.');
    } finally {
      setSavingVehicle(false);
    }
  };

  const [cancellingHold, setCancellingHold] = useState(false);

  const handleCreateReservation = async () => {
    if (!selectedVehicleId) {
      setErrorMsg('Please select a registered vehicle.');
      return;
    }

    const effectiveStart = entryMode === 'instant' ? new Date() : startTime;
    const effectiveEnd =
      entryMode === 'instant'
        ? new Date(effectiveStart.getTime() + durationHours * 60 * 60 * 1000)
        : endTime;

    if (entryMode === 'scheduled' && effectiveStart.getTime() < Date.now() - 60_000) {
      setErrorMsg('Scheduled arrival time cannot be in the past.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        booking: BookingRecord;
        paymentOrder: RazorpayOrderPublicData;
      }>('/api/bookings', {
        method: 'POST',
        body: {
          locationId: location.id,
          vehicleId: selectedVehicleId,
          bookingType: entryMode === 'instant' ? 'instant' : 'advance',
          startTime: effectiveStart.toISOString(),
          endTime: effectiveEnd.toISOString(),
        },
      });
      setPendingBooking(res.booking);
      setPaymentOrder(res.paymentOrder);
      setSignedQrPass(null);
      setQrPassError(null);
      setCheckoutMethod('upi');
      setStep('checkout');
      onCompleted();
      // Pay Later: confirm the reservation now, collect the money at the facility.
      if (paymentMode === 'later') void confirmPayLater(res.booking.id);
    } catch (err) {
      if (isMissingEndpointError(err)) {
        // Offline test mode: the booking API is absent, so keep the checkout
        // flow working with a local reservation and advance to payment.
        const localBooking = buildLocalBooking({
          profileId: profile?.id ?? 0,
          vehicle: selectedVehicle,
          location,
          startTime: effectiveStart,
          endTime: effectiveEnd,
          totalAmountCents: estimatedCents,
        });
        setPendingBooking(localBooking);
        setPaymentOrder({
          paymentId: -1,
          bookingId: localBooking.id,
          bookingRef: localBooking.bookingRef,
          amountCents: localBooking.totalAmountCents,
          currency: 'INR',
          gateway: 'razorpay',
          mode: 'test',
          gatewayConfigured: false,
          razorpayOrderId: null,
          razorpayKeyId: null,
          gatewayError: 'Offline test mode',
        });
        setSignedQrPass(null);
        setQrPassError(null);
        setCheckoutMethod('upi');
        setStep('checkout');
        notify('Offline test mode: reservation created locally.', 'info');
        onCompleted();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Unable to lock slot reservation.');
    } finally {
      setSubmitting(false);
    }
  };

  /** Switches the held reservation to Pay Later (payment stays pending). */
  const confirmPayLater = async (bookingId: number) => {
    setPayLaterSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ booking: BookingRecord }>(
        `/api/bookings/${bookingId}/pay-later`,
        { method: 'POST', body: {} }
      );
      setPendingBooking(res.booking);
      setStep('paylater');
      notify('Booking confirmed. Pay at the facility desk before your timer starts.', 'success');
      onCompleted();
    } catch (err) {
      if (isMissingEndpointError(err) && pendingBooking) {
        const localConfirmed: BookingRecord = {
          ...pendingBooking,
          status: 'confirmed',
          paymentStatus: 'pending',
        };
        setPendingBooking(localConfirmed);
        setStep('paylater');
        notify('Booking confirmed. Pay at the facility desk before your timer starts.', 'success');
        onCompleted();
        return;
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to switch this booking to Pay Later.'
      );
    } finally {
      setPayLaterSubmitting(false);
    }
  };

  const handleCancelPendingHold = async () => {
    if (!pendingBooking || cancellingHold) return;
    setCancellingHold(true);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/bookings/${pendingBooking.id}/cancel`, {
        method: 'POST',
        body: { reason: 'Cancelled before completing payment' },
      });
      notify('Pending reservation cancelled and slot released.', 'info');
      setPendingBooking(null);
      setPaymentOrder(null);
      setStep('configure');
      onCompleted();
    } catch (err) {
      if (isMissingEndpointError(err)) {
        setPendingBooking(null);
        setPaymentOrder(null);
        setStep('configure');
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Unable to release pending hold.');
    } finally {
      setCancellingHold(false);
    }
  };

  const handleVerifyPayment = async () => {
    if (!paymentOrder) return;
    if (!paymentOrder.gatewayConfigured) {
      setErrorMsg(
        'Online payment is temporarily unavailable. Your slot is still held — please try again shortly or contact support.'
      );
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      let orderId = paymentOrder.razorpayOrderId;
      let keyId = paymentOrder.razorpayKeyId;

      if (!orderId || !keyId) {
        const orderRes = await apiRequest<{
          order: { razorpayOrderId: string; razorpayKeyId: string };
        }>('/api/payments/razorpay/order', {
          method: 'POST',
          body: { bookingId: paymentOrder.bookingId },
        });
        orderId = orderRes.order.razorpayOrderId;
        keyId = orderRes.order.razorpayKeyId;
      }

      const rzpResponse = await openRazorpayTestCheckout({
        keyId,
        orderId,
        amountSubunits: paymentOrder.amountCents,
        currency: paymentOrder.currency,
        bookingRef: paymentOrder.bookingRef,
        facilityName: location.name,
        customerEmail: profile?.email,
        customerName: profile?.fullName,
      });

      const res = await apiRequest<{ booking: BookingRecord }>('/api/payments/razorpay/verify', {
        method: 'POST',
        body: {
          bookingId: paymentOrder.bookingId,
          razorpayOrderId: rzpResponse.razorpay_order_id,
          razorpayPaymentId: rzpResponse.razorpay_payment_id,
          razorpaySignature: rzpResponse.razorpay_signature,
        },
      });
      setPendingBooking(res.booking);
      try {
        const qr = await apiRequest<{ token: string; expiresAt: string }>(
          `/api/bookings/${res.booking.id}/qr-pass?purpose=entry`
        );
        setSignedQrPass(qr);
      } catch (qrErr) {
        if (isMissingEndpointError(qrErr)) {
          setSignedQrPass(buildLocalQrPass(res.booking));
        } else {
          setQrPassError(
            qrErr instanceof Error ? qrErr.message : 'Server-signed QR pass is unavailable.'
          );
        }
      }
      notify('Payment verified — your reservation is confirmed.', 'success');
      onCompleted();
      if (reducedMotion) {
        setStep('confirmed');
      } else {
        setPaymentMorph(true);
        if (morphTimerRef.current !== null) window.clearTimeout(morphTimerRef.current);
        morphTimerRef.current = window.setTimeout(() => {
          morphTimerRef.current = null;
          setPaymentMorph(false);
          setStep('confirmed');
        }, 620);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Payment verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpiConfirmed = async (booking: BookingRecord) => {
    setPendingBooking(booking);
    setStep('confirmed');
    try {
      const qr = await apiRequest<{ token: string; expiresAt: string }>(
        `/api/bookings/${booking.id}/qr-pass?purpose=entry`
      );
      setSignedQrPass(qr);
    } catch (qrErr) {
      if (isMissingEndpointError(qrErr)) {
        setSignedQrPass(buildLocalQrPass(booking));
      } else {
        setQrPassError(
          qrErr instanceof Error ? qrErr.message : 'Server-signed QR pass is unavailable.'
        );
      }
    }
    onCompleted();
  };

  /** Offline test mode: confirm UPI locally when the confirm API is absent. */
  const handleLocalUpiConfirmed = () => {
    if (!pendingBooking) return;
    const confirmed: BookingRecord = {
      ...pendingBooking,
      status: 'confirmed',
      paymentStatus: 'paid',
    };
    setPendingBooking(confirmed);
    setSignedQrPass(buildLocalQrPass(confirmed));
    setQrPassError(null);
    setStep('confirmed');
    onCompleted();
  };

  // Portal to <body>: the map shell uses transformed ancestors, and a fixed popup
  // inside them would paint under the app header.
  return createPortal(
    <>
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.975 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.975 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#13151b] border border-[#2e323c]/90 shadow-2xl overflow-hidden my-auto"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#262932] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-xs font-mono text-[#e07a5f]">
              {location.code} · {formatCurrency(location.hourlyRateCents, location.currency)}/hr
            </div>
            <h2 className="text-lg font-bold text-white truncate mt-0.5">
              Book Slot at {location.name}
            </h2>
            <p className="text-xs text-[#94a3b8] truncate">{location.address}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className={`rounded-full border px-2 py-0.5 font-medium tabular-nums ${
                  location.availableSlots > 0
                    ? 'border-[#f28c6b]/30 bg-[#f28c6b]/10 text-[#f28c6b]'
                    : 'border-rose-400/30 bg-rose-400/10 text-rose-300'
                }`}
              >
                {location.availableSlots}/{location.totalSlots} slots free
              </span>
              {onFeedback && (
                <button
                  type="button"
                  onClick={onFeedback}
                  className="inline-flex items-center gap-1 rounded-full border border-[#2e323c] px-2 py-0.5 text-[#94a3b8] hover:border-[#e07a5f]/60 hover:text-[#e07a5f] transition-colors cursor-pointer"
                >
                  <MessageSquare className="w-3 h-3" />
                  Feedback
                </button>
              )}
              {onReport && (
                <button
                  type="button"
                  onClick={onReport}
                  className="inline-flex items-center gap-1 rounded-full border border-[#2e323c] px-2 py-0.5 text-[#94a3b8] hover:border-rose-400/60 hover:text-rose-300 transition-colors cursor-pointer"
                >
                  <Flag className="w-3 h-3" />
                  Report
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#94a3b8] hover:text-white hover:bg-[#262932] transition-colors cursor-pointer shrink-0"
            aria-label="Close booking modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Clean 3-Step Flow Indicator */}
        {profile && (
          <div className="px-6 py-2.5 bg-[#13151b] border-b border-[#262932]/80 flex items-center justify-between text-xs shrink-0">
            {(
              [
                { id: 'configure', label: '01. Slot & Vehicle' },
                { id: 'checkout', label: '02. Verified Checkout' },
                { id: 'confirmed', label: '03. QR Entry Pass' },
              ] as const
            ).map((item, idx) => {
              const stepOrder = ['configure', 'checkout', 'paylater', 'confirmed'];
              const currentIdx = stepOrder.indexOf(step);
              const isActive = item.id === step;
              const isDone = idx < currentIdx;
              return (
                <div
                  key={item.id}
                  className={`flex items-center gap-1.5 font-medium whitespace-nowrap ${
                    isActive
                      ? 'text-[#e07a5f]'
                      : isDone
                        ? 'text-[#f28c6b]'
                        : 'text-[#64748b]'
                  }`}
                >
                  <span>{item.label}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Auth Gate if not signed in */}
        {!profile ? (
          <div className="p-8 text-center space-y-4">
            <ShieldCheck className="w-10 h-10 text-[#e07a5f] mx-auto" />
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-white">Sign in to reserve a parking slot</h3>
              <p className="text-sm text-[#94a3b8] max-w-md mx-auto">
                Authenticate with your account to register vehicles, lock slots transactionally, and
                manage your parking entry pass.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {onRequestAuth ? (
                <button
                  type="button"
                  onClick={onRequestAuth}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#f28c6b] hover:bg-[#e07a5f] px-5 py-2.5 text-sm font-bold text-[#090a0d] transition-colors cursor-pointer"
                >
                  Sign In / Create Account
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#f28c6b] hover:bg-[#e07a5f] px-5 py-2.5 text-sm font-bold text-[#090a0d] transition-colors cursor-pointer"
                >
                  Sign in with Google
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="p-6 space-y-5 flex-1 min-h-0 overflow-y-auto">
            {errorMsg && (
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/40 px-4 py-3 text-xs text-rose-200 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* STEP 1: CONFIGURE */}
            {step === 'configure' && (
              <>
                {/* Date, Entry Time & Duration */}
                <div className="space-y-3">
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <span className="text-xs font-medium text-[#cbd5e1] flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[#e07a5f]" />
                        Date
                      </span>
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#13151b] border border-[#262932]">
                        {(
                          [
                            { id: 'today', label: 'Today' },
                            { id: 'tomorrow', label: 'Tomorrow' },
                            { id: 'custom', label: 'Pick date' },
                          ] as const
                        ).map((option) => (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => setDayChoice(option.id)}
                            className={`py-2 px-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              dayChoice === option.id
                                ? 'bg-[#f28c6b] text-[#090a0d]'
                                : 'text-[#94a3b8] hover:text-white'
                            }`}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                      {dayChoice === 'custom' && (
                        <GlassDatePicker
                          value={customDate}
                          min={todayStr}
                          allowClear={false}
                          aria-label="Booking custom date"
                          onChange={(next) => next && setCustomDate(next)}
                          className="w-full text-sm"
                        />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-xs font-medium text-[#cbd5e1] flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-[#e07a5f]" />
                        Entry Time
                      </span>
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#13151b] border border-[#262932]">
                        <button
                          type="button"
                          onClick={() => setEntryMode('instant')}
                          className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            entryMode === 'instant'
                              ? 'bg-[#f28c6b] text-[#090a0d]'
                              : 'text-[#94a3b8] hover:text-white'
                          }`}
                        >
                          Now (Instant)
                        </button>
                        <button
                          type="button"
                          onClick={() => setEntryMode('scheduled')}
                          className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            entryMode === 'scheduled'
                              ? 'bg-[#f28c6b] text-[#090a0d]'
                              : 'text-[#94a3b8] hover:text-white'
                          }`}
                        >
                          Scheduled
                        </button>
                      </div>
                      {entryMode === 'scheduled' && (
                        <GlassTimePicker
                          value={scheduledTime}
                          aria-label="Scheduled entry time"
                          onChange={(next) => setScheduledTime(next)}
                          className="w-full text-sm"
                        />
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-[#cbd5e1]">Duration</span>
                    <div className="grid grid-cols-6 gap-1.5">
                      {DURATION_OPTIONS.map((hrs) => (
                        <button
                          key={hrs}
                          type="button"
                          onClick={() => setDurationHours(hrs)}
                          className={`rounded-lg border py-2 text-xs font-semibold transition-colors cursor-pointer ${
                            durationHours === hrs
                              ? 'bg-[#f28c6b] border-[#e07a5f] text-[#090a0d]'
                              : 'bg-[#13151b] border-[#2e323c]/80 text-[#cbd5e1] hover:border-[#e07a5f]/70'
                          }`}
                        >
                          {hrs}h
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Vehicle Selection */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#cbd5e1] flex items-center gap-1.5">
                      <Car className="w-3.5 h-3.5 text-[#e07a5f]" />
                      Saved Vehicle
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAddVehicle((v) => !v)}
                      className="text-xs text-[#e07a5f] hover:text-[#e07a5f] flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {showAddVehicle ? 'Use Saved Vehicle' : 'Register New Vehicle'}
                    </button>
                  </div>

                  {showAddVehicle ? (
                    <form
                      onSubmit={handleQuickAddVehicle}
                      className="rounded-xl bg-[#13151b] border border-[#2e323c]/90 p-4 space-y-3"
                    >
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                        <input
                          required
                          placeholder="Plate (e.g. 8SLX429)"
                          value={newPlate}
                          onChange={(e) => setNewPlate(e.target.value)}
                          className="rounded-md bg-[#13151b] border border-[#2e323c] px-3 py-2 text-white uppercase font-mono"
                        />
                        <GlassSelect
                          aria-label="Vehicle type"
                          value={newType}
                          onChange={(e) =>
                            setNewType(e.target.value as 'car' | 'suv' | 'motorcycle')
                          }
                          className="w-full text-xs"
                        >
                          <option value="car">Car / Sedan</option>
                          <option value="suv">SUV</option>
                          <option value="motorcycle">Motorcycle</option>
                        </GlassSelect>
                        <input
                          required
                          placeholder="Make (e.g. Honda)"
                          value={newMake}
                          onChange={(e) => setNewMake(e.target.value)}
                          className="rounded-md bg-[#13151b] border border-[#2e323c] px-3 py-2 text-white"
                        />
                        <input
                          required
                          placeholder="Model (e.g. Civic)"
                          value={newModel}
                          onChange={(e) => setNewModel(e.target.value)}
                          className="rounded-md bg-[#13151b] border border-[#2e323c] px-3 py-2 text-white"
                        />
                        <input
                          required
                          placeholder="Color"
                          value={newColor}
                          onChange={(e) => setNewColor(e.target.value)}
                          className="rounded-md bg-[#13151b] border border-[#2e323c] px-3 py-2 text-white"
                        />
                        <MorphActionButton
                          type="submit"
                          variant="copper"
                          label="Save Vehicle"
                          actionIcon={Car}
                          loading={savingVehicle}
                          className="rounded-md px-3 py-2"
                        />
                      </div>
                    </form>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-2">
                      {vehicles.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setSelectedVehicleId(v.id)}
                          className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                            selectedVehicleId === v.id
                              ? 'bg-[#f28c6b]/15 border-[#e07a5f] text-white'
                              : 'bg-[#13151b] border-[#262932] text-[#cbd5e1] hover:border-[#3a3f4b]'
                          }`}
                        >
                          <div>
                            <div className="font-mono text-xs font-bold">{v.plateNumber}</div>
                            <div className="text-[11px] text-[#94a3b8]">
                              {v.make} {v.model} · {v.vehicleType.toUpperCase()}
                            </div>
                          </div>
                          {selectedVehicleId === v.id && (
                            <CheckCircle2 className="w-4 h-4 text-[#e07a5f] shrink-0" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Payment choice: Pay Now or Pay Later */}
                <div className="rounded-xl border border-[#262932] bg-[#13151b] p-3 space-y-2">
                  <span className="text-xs font-medium text-[#cbd5e1] flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-[#e07a5f]" /> Payment
                  </span>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#090a0d] border border-[#262932] p-1">
                    {(
                      [
                        { id: 'now', label: 'Pay Now', hint: 'UPI / QR or Card(Razorpay)' },
                        { id: 'later', label: 'Pay Later', hint: 'Cash or online at facility' },
                      ] as const
                    ).map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setPaymentMode(option.id)}
                        className={`rounded-md px-2 py-2 text-left transition-colors cursor-pointer ${
                          paymentMode === option.id
                            ? 'bg-[#f28c6b] text-[#090a0d]'
                            : 'text-[#94a3b8] hover:text-white'
                        }`}
                      >
                        <span className="block text-xs font-semibold">{option.label}</span>
                        <span
                          className={`block text-[10px] ${
                            paymentMode === option.id ? 'text-[#090a0d]/75' : 'text-[#64748b]'
                          }`}
                        >
                          {option.hint}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Price & Continue */}
                <div className="pt-3 border-t border-[#262932] flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs text-[#94a3b8]">
                      Estimated Total ({durationHours}h ·{' '}
                      {formatCurrency(location.hourlyRateCents, location.currency)}/hr)
                    </div>
                    <div className="font-mono text-xl font-bold text-white tabular-nums">
                      {formatCurrency(estimatedCents, location.currency)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-lg border border-[#2e323c] px-4 py-2.5 text-xs font-semibold text-[#cbd5e1] hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <MorphActionButton
                      type="button"
                      variant="copper"
                      label="Proceed to Pay"
                      actionIcon={CalendarCheck}
                      loading={submitting}
                      disabled={!selectedVehicleId}
                      onClick={() => void handleCreateReservation()}
                      className="rounded-lg px-5 py-2.5 text-sm whitespace-nowrap"
                    />
                  </div>
                </div>
              </>
            )}

            {/* STEP 2: RAZORPAY TEST MODE CHECKOUT */}
            {step === 'checkout' && pendingBooking && paymentOrder && (
              <div className="space-y-4">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-white">Verify &amp; Complete Payment</h3>
                  <p className="text-xs text-[#94a3b8]">
                    Check the details, then pay with UPI / QR or Card(Razorpay), or choose Pay Later.
                  </p>
                </div>

                <div className="rounded-xl bg-[#13151b] border border-[#262932] p-4 space-y-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[#94a3b8]">Booking Reference</span>
                    <span className="font-mono font-bold text-[#e07a5f]">
                      {pendingBooking.bookingRef}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#94a3b8]">Assigned Slot (auto)</span>
                    <span className="font-mono text-white">{pendingBooking.slotCode}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#94a3b8]">Vehicle</span>
                    <span className="font-mono text-white">
                      {selectedVehicle?.plateNumber} · {selectedVehicle?.make}{' '}
                      {selectedVehicle?.model}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#94a3b8]">Window</span>
                    <span className="text-[#cbd5e1] text-xs tabular-nums">
                      {formatDateTime(pendingBooking.startTime)} →{' '}
                      {formatDateTime(pendingBooking.endTime)}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-[#262932] flex items-center justify-between">
                    <span className="font-semibold text-white">Authoritative Total</span>
                    <span className="font-mono text-xl font-bold text-[#f28c6b] tabular-nums">
                      {formatCurrency(paymentOrder.amountCents, paymentOrder.currency)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCheckoutMethod('upi')}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      checkoutMethod === 'upi'
                        ? 'border-[#e07a5f] bg-[#e07a5f]/15 text-[#f28c6b]'
                        : 'border-[#262932] bg-[#13151b] text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    UPI / QR Instant Pay
                  </button>
                  <button
                    type="button"
                    onClick={() => setCheckoutMethod('razorpay')}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      checkoutMethod === 'razorpay'
                        ? 'border-[#e07a5f] bg-[#e07a5f]/15 text-[#f28c6b]'
                        : 'border-[#262932] bg-[#13151b] text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    Card(Razorpay)
                  </button>
                </div>

                {checkoutMethod === 'upi' ? (
                  <UpiPaymentPanel
                    bookingId={paymentOrder.bookingId}
                    paymentId={paymentOrder.paymentId}
                    locationId={location.id}
                    ownerId={location.ownerId ?? null}
                    bookingRef={paymentOrder.bookingRef}
                    amountCents={paymentOrder.amountCents}
                    disabled={submitting || cancellingHold || payLaterSubmitting}
                    onConfirmed={(booking) => void handleUpiConfirmed(booking)}
                    onLocalConfirmed={handleLocalUpiConfirmed}
                  />
                ) : (
                <div className="rounded-xl bg-[#13151b] border border-[#262932] p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#cbd5e1] flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-[#e07a5f]" />
                      Secure payment
                    </span>
                    {paymentOrder.mode !== 'live' && (
                      <span className="rounded-full border border-[#e07a5f]/25 bg-[#e07a5f]/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#e07a5f]">
                        Test mode
                      </span>
                    )}
                  </div>
                  {paymentOrder.gatewayConfigured ? (
                    <p className="text-[#94a3b8]">
                      You will complete card payment in Razorpay's secure window. Your slot is confirmed
                      only after the payment is verified on our server.
                    </p>
                  ) : (
                    <p className="text-amber-300">
                      Online payment is temporarily unavailable. Your slot stays held — please try
                      again shortly or contact support.
                    </p>
                  )}
                </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    disabled={submitting || cancellingHold}
                    onClick={() => void handleCancelPendingHold()}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 px-4 py-2.5 text-xs font-semibold text-rose-300 cursor-pointer disabled:opacity-50"
                  >
                    {cancellingHold ? 'Releasing...' : 'Cancel Hold'}
                  </button>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={submitting || cancellingHold || payLaterSubmitting}
                      onClick={() => void confirmPayLater(pendingBooking.id)}
                      className="rounded-lg border border-[#2e323c] px-4 py-2.5 text-xs font-semibold text-[#cbd5e1] hover:text-white cursor-pointer disabled:opacity-50"
                    >
                      {payLaterSubmitting ? 'Confirming…' : 'Pay Later'}
                    </button>
                    {checkoutMethod === 'razorpay' && (
                    <SlideToPay
                      label={`Slide to pay ${formatCurrency(
                        paymentOrder.amountCents,
                        paymentOrder.currency
                      )}`}
                      busyLabel="Verifying with Razorpay…"
                      busy={submitting}
                      disabled={submitting || cancellingHold || !paymentOrder.gatewayConfigured}
                      onConfirm={() => void handleVerifyPayment()}
                      className="w-full min-w-[240px] sm:w-64"
                    />
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2b: PAY LATER CONFIRMATION */}
            {step === 'paylater' && pendingBooking && (
              <div className="space-y-5 py-1">
                <DriveOffConfirm
                  bookingRef={pendingBooking.bookingRef}
                  slotCode={pendingBooking.slotCode}
                  vehicleLabel={selectedVehicle?.plateNumber}
                  title="Slot Reserved"
                  subtitle="Booking confirmed · Pay at facility"
                  pendingLabel="Reserving your slot…"
                  onComplete={() => setConfirmReveal(true)}
                />

                {confirmReveal && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-5"
                >
                <div className="text-center space-y-2">
                  <div className="inline-flex items-center gap-2 text-amber-300 font-semibold text-sm">
                    <Clock className="w-5 h-5" /> Booking Confirmed · Pay at Facility
                  </div>
                  <p className="text-xs text-[#94a3b8]">
                    Your slot is reserved. Payment status: <strong className="text-amber-300">pending</strong>.
                  </p>
                </div>

                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2 text-xs text-amber-100">
                  <p>
                    Pay <strong>cash or online</strong> at the {location.name} desk. The parking
                    manager confirms your payment, and then your live parking timer starts.
                  </p>
                  <p>
                    No money was taken online. Your timer does not run until the payment is
                    confirmed.
                  </p>
                </div>

                <div className="rounded-xl bg-[#13151b] border border-[#262932] p-4 space-y-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[#94a3b8]">Booking Reference</span>
                    <span className="font-mono font-bold text-[#e07a5f]">
                      {pendingBooking.bookingRef}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#94a3b8]">Assigned Slot</span>
                    <span className="font-mono text-white">{pendingBooking.slotCode}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#94a3b8]">Window</span>
                    <span className="text-[#cbd5e1] text-xs tabular-nums">
                      {formatDateTime(pendingBooking.startTime)} →{' '}
                      {formatDateTime(pendingBooking.endTime)}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-[#262932] flex items-center justify-between">
                    <span className="font-semibold text-white">Amount due at facility</span>
                    <span className="font-mono text-xl font-bold text-amber-300 tabular-nums">
                      {formatCurrency(pendingBooking.totalAmountCents, pendingBooking.currency)}
                    </span>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg bg-[#f28c6b] hover:bg-[#e07a5f] px-5 py-2.5 text-sm font-bold text-[#090a0d] cursor-pointer"
                  >
                    Done
                  </button>
                </div>
                </motion.div>
                )}
              </div>
            )}

            {/* STEP 3: CONFIRMED PASS */}
            {step === 'confirmed' && pendingBooking && (
              <div className="relative overflow-hidden rounded-xl text-center space-y-5 py-3 px-2">
                <QrMetallicSheenLayer />
                <div className="relative z-10">
                <DriveOffConfirm
                  bookingRef={pendingBooking.bookingRef}
                  slotCode={pendingBooking.slotCode}
                  vehicleLabel={selectedVehicle?.plateNumber}
                  title="Booking Confirmed"
                  subtitle="Slot reserved · Payment verified"
                  pendingLabel="Confirming booking…"
                  onComplete={() => setConfirmReveal(true)}
                />

                {confirmReveal && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-5 mt-5"
                >
                <div className="inline-flex items-center gap-2 text-[#f28c6b] font-semibold text-sm">
                  <CheckCircle2 className="w-5 h-5" />
                  Booking Confirmed &amp; Payment Verified
                </div>

                {signedQrPass ? (
                  <div className="space-y-2">
                    <QrGatePassFrame
                      token={signedQrPass.token}
                      size={160}
                      title="Gate Entry Pass"
                      startIso={pendingBooking.startTime}
                      endIso={pendingBooking.endTime}
                      tokenExpiresAt={signedQrPass.expiresAt}
                      bookingStatus={pendingBooking.status}
                    />
                    <p className="text-[11px] font-mono text-[#e07a5f]">
                      Server-signed gate token · Expires {formatDateTime(signedQrPass.expiresAt)} · for walk-in entry only — not a payment QR
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-200">
                    {qrPassError ||
                      'Your gate entry pass could not be generated right now. Your payment is confirmed — please reload this reservation to view the pass.'}
                  </div>
                )}

                <div className="space-y-1">
                  <div className="font-mono text-lg font-bold text-white">
                    {pendingBooking.bookingRef}
                  </div>
                  <p className="text-xs text-[#94a3b8]">
                    Slot {pendingBooking.slotCode} · {location.name} · Present your signed QR pass at
                    the parking gate.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <a
                    href={buildGoogleMapsNavigationUrl({
                      destinationLat: location.latitude,
                      destinationLng: location.longitude,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg border border-[#2e323c] bg-[#13151b] hover:border-[#e07a5f] px-4 py-2.5 text-xs font-semibold text-[#e07a5f]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Navigate in Google Maps
                  </a>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg bg-[#f28c6b] hover:bg-[#e07a5f] px-5 py-2.5 text-xs font-bold text-[#090a0d] cursor-pointer"
                  >
                    Done
                  </button>
                </div>
                </motion.div>
                )}
                </div>
              </div>
            )}
          </div>
        )}
      </motion.div>
    </motion.div>
    <PaymentSuccessOverlay show={paymentMorph} label="Payment verified — opening gate pass…" />
    </>,
    document.body
  );
}
