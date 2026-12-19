import React, { startTransition, useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  BellOff,
  BellRing,
  Car,
  CheckCircle2,
  LifeBuoy,
  Lock,
  MapPin,
  MessageSquare,
  ShieldAlert,
  Star,
  Ticket,
  Timer,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../components/Toast';
import { ActionButton, SurfaceCard } from '../../components/ui/SlotixUI';
import { GlassDatePicker } from '../../components/GlassDateRangePicker';
import { GlassSelect } from '../../components/GlassSelect';
import { BookingRecord } from '../../types/slotix';
import { formatDateTime } from '../../utils/format';
import { supabase } from '../../lib/supabase';
import { LiquidRating } from '../../components/optical/LiquidRating';
import { TAB_CONTAINER_TRANSITION } from '../../components/StaggerView';
import {
  consumePendingFeedbackLocation,
  consumePendingReportLocation,
} from '../support/reportIntent';

interface EmergencyContact {
  id: number;
  contactName: string;
  relationship: string;
  phone: string;
  alternatePhone: string | null;
  notes: string | null;
  updatedAt: string;
}

interface FeedbackRow {
  id: number;
  rating: number;
  comment: string | null;
  adminNotes: string | null;
  createdAt: string;
  locationName: string;
  bookingRef: string;
}

interface LocationOption {
  id: number;
  name: string;
}

interface SupportReportRow {
  id: number;
  reportRef: string;
  category: string;
  priority: string;
  issueLabel?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  subject: string;
  description: string;
  status: string;
  resolutionNotes: string | null;
  createdAt: string;
}

const ISSUE_LABELS = [
  'Payment Issue',
  'Slot Conflict',
  'ANPR / Gate Entry',
  'Overstay / Billing',
  'App Bug',
  'General Feedback',
] as const;

const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
] as const;

const PRIORITY_STYLES: Record<string, string> = {
  urgent: 'bg-rose-500/20 text-rose-200 border-rose-400/60',
  high: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
  medium: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  low: 'bg-[#1a1e28] text-[#94a3b8] border-[#2e323c]',
};

type TicketForm = {
  name: string;
  email: string;
  issueLabel: (typeof ISSUE_LABELS)[number];
  priority: (typeof PRIORITY_OPTIONS)[number]['value'];
  parkingLocationId: string;
  message: string;
};

interface SupportMessageRow {
  id: number;
  body: string;
  authorRole: string;
  authorName?: string;
  createdAt: string;
}

interface ModificationRow {
  id: number;
  bookingRef: string;
  locationName: string;
  requestedStartTime: string;
  requestedEndTime: string;
  reason: string | null;
  status: string;
  reviewNotes: string | null;
  createdAt: string;
}

interface NotificationRow {
  id: number;
  title: string;
  body: string;
  category: string;
  isRead: boolean;
  createdAt: string;
}

const STATUS_STYLES: Record<string, string> = {
  open: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  in_review: 'bg-[#e07a5f]/15 text-[#f28c6b] border-[#e07a5f]/30',
  investigating: 'bg-[#e07a5f]/15 text-[#f28c6b] border-[#e07a5f]/30',
  resolved: 'bg-[#e07a5f]/15 text-[#f28c6b] border-[#e07a5f]/30',
  approved: 'bg-[#e07a5f]/15 text-[#f28c6b] border-[#e07a5f]/30',
  closed: 'bg-[#1a1e28] text-[#94a3b8] border-[#2e323c]',
  rejected: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  pending: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
};

function StatusChip({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${
        STATUS_STYLES[status] || STATUS_STYLES.closed
      }`}
    >
      {status === 'investigating' ? 'in review' : status.replace('_', ' ')}
    </span>
  );
}

function Stars({ value, onChange }: { value: number; onChange?: (rating: number) => void }) {
  return (
    <div className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          disabled={!onChange}
          onClick={() => onChange?.(star)}
          aria-label={`${star} star${star === 1 ? '' : 's'}`}
          className={onChange ? 'cursor-pointer' : 'cursor-default'}
        >
          <Star
            className={`w-4 h-4 ${
              star <= value ? 'fill-amber-400 text-amber-400' : 'text-[#526074]'
            }`}
          />
        </button>
      ))}
    </div>
  );
}

type IconType = React.ComponentType<{ className?: string }>;

function SectionHeading({
  icon: Icon,
  title,
  subtitle,
  badge,
  badgeIcon: BadgeIcon,
}: {
  icon: IconType;
  title: string;
  subtitle?: string;
  badge?: string;
  badgeIcon?: IconType;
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
      {badge && (
        <span className="slotix-profile-badge">
          {BadgeIcon && <BadgeIcon className="h-3 w-3" />}
          {badge}
        </span>
      )}
    </div>
  );
}

const inputClass =
  'w-full rounded-lg border border-white/[0.08] bg-[#0f1117] px-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b] outline-none transition-colors focus:border-[#e07a5f] focus:ring-2 focus:ring-[#e07a5f]/20';

const itemClass =
  'rounded-xl border border-white/[0.07] bg-[#1a1e28]/50 p-3 transition-colors hover:border-[#e07a5f]/25';

type ProfileTab = 'account' | 'emergency' | 'feedback' | 'help' | 'booking';

const PROFILE_TABS: Array<{
  id: ProfileTab;
  label: string;
  icon: IconType;
}> = [
  { id: 'account', label: 'Account & Password', icon: Lock },
  { id: 'emergency', label: 'Emergency Contact', icon: ShieldAlert },
  { id: 'feedback', label: 'Rate & Feedback', icon: Star },
  { id: 'help', label: 'Report / Help & Support', icon: LifeBuoy },
  { id: 'booking', label: 'Change Booking & Notifications', icon: Bell },
];

export function UserProfileExtras({
  bookings,
  accountPanel,
}: {
  bookings: BookingRecord[];
  accountPanel?: React.ReactNode;
}) {
  const [tab, setTab] = useState<ProfileTab>('account');
  const { profile } = useAuth();
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const [contact, setContact] = useState<EmergencyContact | null>(null);
  const [contactForm, setContactForm] = useState({
    contactName: '',
    relationship: 'Family',
    phone: '',
    alternatePhone: '',
    notes: '',
  });

  const [feedbackRows, setFeedbackRows] = useState<FeedbackRow[]>([]);
  // One parking location dropdown; the Discover map Feedback button pre-selects one.
  const [ratingLocationId, setRatingLocationId] = useState('');
  const [rating, setRating] = useState(5);
  const [ratingComment, setRatingComment] = useState('');

  const [reports, setReports] = useState<SupportReportRow[]>([]);
  const [locations, setLocations] = useState<LocationOption[]>([]);
  const [reportTargetName, setReportTargetName] = useState('');
  const [ticketForm, setTicketForm] = useState<TicketForm>({
    name: '',
    email: '',
    issueLabel: 'General Feedback',
    priority: 'medium',
    parkingLocationId: '',
    message: '',
  });
  const [openThreadId, setOpenThreadId] = useState<number | null>(null);
  const [threadMessages, setThreadMessages] = useState<SupportMessageRow[]>([]);
  const [replyBody, setReplyBody] = useState('');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const [modifications, setModifications] = useState<ModificationRow[]>([]);
  const [modForm, setModForm] = useState({
    bookingId: '',
    startTime: '',
    endTime: '',
    reason: '',
  });

  const [notifications, setNotifications] = useState<NotificationRow[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [contactRes, fbRes, reportRes, modRes, notifRes, locRes] =
        await Promise.all([
          apiRequest<{ contact: EmergencyContact | null }>('/api/me/emergency-contact'),
          apiRequest<{ feedback: FeedbackRow[] }>('/api/me/feedback'),
          apiRequest<{ reports: SupportReportRow[] }>('/api/support-reports'),
          apiRequest<{ requests: ModificationRow[] }>('/api/me/modification-requests'),
          apiRequest<{ notifications: NotificationRow[] }>('/api/notifications'),
          apiRequest<{ locations: LocationOption[] }>('/api/locations', { auth: false }),
        ]);

      setContact(contactRes.contact);
      if (contactRes.contact) {
        setContactForm({
          contactName: contactRes.contact.contactName,
          relationship: contactRes.contact.relationship,
          phone: contactRes.contact.phone,
          alternatePhone: contactRes.contact.alternatePhone || '',
          notes: contactRes.contact.notes || '',
        });
      }
      setFeedbackRows(fbRes.feedback);
      setReports(reportRes.reports);
      setModifications(modRes.requests);
      setNotifications(notifRes.notifications);
      setLocations(locRes.locations || []);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to load profile extras.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Prefill the reporter details from the signed-in account; both fields stay editable.
  useEffect(() => {
    setTicketForm((prev) => ({
      ...prev,
      name: prev.name || profile?.fullName || '',
      email: prev.email || profile?.email || '',
    }));
  }, [profile]);

  // A Feedback button on the Discover map sends the facility here, ready to rate.
  useEffect(() => {
    const intent = consumePendingFeedbackLocation();
    if (!intent) return;
    setTab('feedback');
    if (intent.id) {
      setRatingLocationId(String(intent.id));
    }
    const timer = window.setTimeout(() => {
      document
        .getElementById('user-feedback-card')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      document.getElementById('user-feedback-location')?.focus({ preventScroll: true });
    }, 150);
    return () => window.clearTimeout(timer);
  }, []);

  // A Report button on the Discover map sends the facility here, ready to report.
  useEffect(() => {
    const intent = consumePendingReportLocation();
    if (!intent) return;
    setTab('help');
    setTicketForm((prev) => ({
      ...prev,
      parkingLocationId: intent.id ? String(intent.id) : '',
    }));
    setReportTargetName(intent.name);
    const timer = window.setTimeout(() => {
      document
        .getElementById('support-report-form')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 150);
    return () => window.clearTimeout(timer);
  }, []);

  const saveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('contact');
    try {
      const res = await apiRequest<{ contact: EmergencyContact }>('/api/me/emergency-contact', {
        method: 'PUT',
        body: contactForm,
      });
      setContact(res.contact);
      notify('Emergency contact saved.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to save emergency contact.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const submitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ratingLocationId) {
      notify('Select a parking location to rate.', 'error');
      return;
    }
    const locationName =
      locations.find((row) => String(row.id) === ratingLocationId)?.name || 'this parking location';
    setBusy('feedback');
    try {
      // The server attaches a completed session in the background when one exists.
      await apiRequest('/api/feedback/location', {
        method: 'POST',
        body: {
          locationId: Number(ratingLocationId),
          rating,
          comment: ratingComment,
        },
      });
      notify(`Feedback submitted. Thank you for rating ${locationName}.`, 'success');
      setRatingLocationId('');
      setRatingComment('');
      setRating(5);
      await loadAll();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to submit feedback.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('ticket');
    try {
      await apiRequest('/api/support-reports', {
        method: 'POST',
        body: {
          name: ticketForm.name,
          email: ticketForm.email,
          issueLabel: ticketForm.issueLabel,
          priority: ticketForm.priority,
          parkingLocationId: ticketForm.parkingLocationId
            ? Number(ticketForm.parkingLocationId)
            : null,
          message: ticketForm.message,
        },
      });
      notify('Your report reached the parking manager.', 'success');
      setReportTargetName('');
      setTicketForm({
        name: profile?.fullName || '',
        email: profile?.email || '',
        issueLabel: 'General Feedback',
        priority: 'medium',
        parkingLocationId: '',
        message: '',
      });
      await loadAll();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to submit support ticket.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const openThread = async (reportId: number) => {
    setOpenThreadId(reportId);
    setThreadMessages([]);
    try {
      const res = await apiRequest<{ messages: SupportMessageRow[] }>(
        `/api/support-reports/${reportId}/messages`
      );
      setThreadMessages(res.messages);
      // Status may have changed on the owner or manager side; refresh the list.
      const reportRes = await apiRequest<{ reports: SupportReportRow[] }>(
        '/api/support-reports'
      );
      setReports(reportRes.reports);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to load ticket conversation.', 'error');
    }
  };

  const sendReply = async (reportId: number) => {
    if (replyBody.trim().length < 2) return;
    setBusy(`reply-${reportId}`);
    try {
      await apiRequest(`/api/support-reports/${reportId}/messages`, {
        method: 'POST',
        body: { body: replyBody },
      });
      setReplyBody('');
      await openThread(reportId);
      await loadAll();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to reply.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);
    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    const client = supabase;
    if (!client) {
      setPasswordError(
        'Password service is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
      );
      return;
    }
    setPasswordBusy(true);
    try {
      const { error } = await client.auth.updateUser({ password: newPassword });
      if (error) throw new Error(error.message);
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess('Password updated. Use the new password at your next sign-in.');
      notify('Password updated successfully.', 'success');
    } catch (error) {
      setPasswordError(
        error instanceof Error ? error.message : 'Unable to update password. Please try again.'
      );
    } finally {
      setPasswordBusy(false);
    }
  };

  const requestModification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modForm.bookingId) {
      notify('Select an eligible booking.', 'error');
      return;
    }
    const startDt = new Date(modForm.startTime);
    const endDt = new Date(modForm.endTime);
    if (!modForm.startTime || !modForm.endTime || Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime())) {
      notify('Select both new start and end date/time.', 'error');
      return;
    }
    if (endDt <= startDt) {
      notify('End time must be after start time.', 'error');
      return;
    }
    setBusy('mod');
    try {
      await apiRequest(`/api/bookings/${modForm.bookingId}/modification-requests`, {
        method: 'POST',
        body: {
          startTime: startDt.toISOString(),
          endTime: endDt.toISOString(),
          reason: modForm.reason,
        },
      });
      notify('Modification request sent to the facility manager.', 'success');
      setModForm({ bookingId: '', startTime: '', endTime: '', reason: '' });
      await loadAll();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to request modification.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const markAllRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'POST' });
      await loadAll();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to update notifications.', 'error');
    }
  };

  const eligibleBookings = bookings.filter((booking) =>
    ['pending_payment', 'confirmed'].includes(booking.status)
  );
  const unread = notifications.filter((row) => !row.isRead).length;

  return (
    <div className="space-y-5">
      {/* Sub-navigation: one section at a time */}
      <nav className="slotix-profile-tabs" aria-label="Profile sections">
        {PROFILE_TABS.map((entry) => {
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
                  layoutId="profile-subtab-pill"
                  transition={{ type: 'spring', stiffness: 520, damping: 30, mass: 0.65 }}
                  className="slotix-subtab-pill"
                  aria-hidden="true"
                />
              )}
              <Icon className="h-3.5 w-3.5" />
              <span>{entry.label}</span>
              {entry.id === 'booking' && unread > 0 && (
                <span className="slotix-profile-count">{unread}</span>
              )}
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
        >
      {/* Emergency contact */}
      {tab === 'emergency' && (
        <SurfaceCard className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4">
          <SectionHeading
            icon={ShieldAlert}
            title="Emergency contact"
            subtitle="Shared only with the managers of the facility where you are parked, and with platform admins."
            badge={contact ? `Updated ${formatDateTime(contact.updatedAt)}` : 'Not saved yet'}
            badgeIcon={Timer}
          />
          <form onSubmit={saveContact} className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-[11px] text-[#94a3b8]">
              <span>Contact name</span>
              <input
                className={inputClass}
                placeholder="Contact name"
                value={contactForm.contactName}
                onChange={(e) => setContactForm({ ...contactForm, contactName: e.target.value })}
                required
              />
            </label>
            <label className="space-y-1 text-[11px] text-[#94a3b8]">
              <span>Relationship</span>
              <input
                className={inputClass}
                placeholder="Relationship"
                value={contactForm.relationship}
                onChange={(e) => setContactForm({ ...contactForm, relationship: e.target.value })}
                required
              />
            </label>
            <label className="space-y-1 text-[11px] text-[#94a3b8]">
              <span>Phone number</span>
              <input
                className={inputClass}
                placeholder="Phone number"
                value={contactForm.phone}
                onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                required
              />
            </label>
            <label className="space-y-1 text-[11px] text-[#94a3b8]">
              <span>Alternate phone (optional)</span>
              <input
                className={inputClass}
                placeholder="Alternate phone (optional)"
                value={contactForm.alternatePhone}
                onChange={(e) =>
                  setContactForm({ ...contactForm, alternatePhone: e.target.value })
                }
              />
            </label>
            <label className="space-y-1 text-[11px] text-[#94a3b8] sm:col-span-2">
              <span>Medical notes or instructions (optional)</span>
              <textarea
                className={inputClass}
                placeholder="Medical notes or instructions (optional)"
                rows={2}
                value={contactForm.notes}
                onChange={(e) => setContactForm({ ...contactForm, notes: e.target.value })}
              />
            </label>
            <div className="sm:col-span-2">
              <ActionButton type="submit" size="sm" disabled={busy === 'contact'}>
                {busy === 'contact' ? 'Saving…' : contact ? 'Update contact' : 'Save contact'}
              </ActionButton>
            </div>
          </form>
        </SurfaceCard>
      )}

      {/* Feedback */}
      {tab === 'feedback' && (
        <div className="grid items-start gap-5 xl:grid-cols-[1.05fr_0.95fr]">
          <SurfaceCard
            id="user-feedback-card"
            className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4 scroll-mt-24"
          >
            <SectionHeading
              icon={Star}
              title="Rate & Feedback a Parking Location"
              subtitle="Your rating goes to the parking facility. A completed session is attached automatically."
              badge="Location review"
              badgeIcon={MapPin}
            />
            <form onSubmit={submitFeedback} className="space-y-3">
              <div className="space-y-1 text-[11px] text-[#94a3b8]">
                <span className="block">Parking location</span>
                <GlassSelect
                  id="user-feedback-location"
                  className="w-full text-xs"
                  value={ratingLocationId}
                  onChange={(e) => setRatingLocationId(e.target.value)}
                  disabled={locations.length === 0}
                  aria-label="Parking location to rate"
                >
                  <option value="">
                    {loading
                      ? 'Loading parking locations…'
                      : locations.length === 0
                        ? 'No active parking locations'
                        : 'Select a parking location…'}
                  </option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </GlassSelect>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <LiquidRating value={rating} onChange={setRating} label="Parking location rating" />
                <span className="text-xs text-[#94a3b8]">{rating} / 5</span>
              </div>
              <textarea
                className={inputClass}
                rows={3}
                maxLength={1000}
                placeholder="Tell us about your parking experience (optional)"
                value={ratingComment}
                onChange={(e) => setRatingComment(e.target.value)}
                aria-label="Feedback comment"
              />
              <ActionButton
                type="submit"
                size="sm"
                disabled={busy === 'feedback' || !ratingLocationId}
              >
                {busy === 'feedback' ? 'Submitting…' : 'Submit feedback'}
              </ActionButton>
            </form>
          </SurfaceCard>

          <SurfaceCard className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4">
            <SectionHeading
              icon={MessageSquare}
              title="Your previous feedback"
              badge={`${feedbackRows.length} review(s)`}
              badgeIcon={Star}
            />
            {feedbackRows.length === 0 ? (
              <p className="text-xs text-[#94a3b8]">No feedback submitted yet.</p>
            ) : (
              <ul className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {feedbackRows.map((row) => (
                  <li key={row.id} className={itemClass}>
                    <div className="flex items-center justify-between gap-2">
                      <Stars value={row.rating} />
                      <span className="text-[11px] text-[#94a3b8]">
                        {formatDateTime(row.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[#cbd5e1] mt-1 flex items-center gap-1.5">
                      <MapPin className="h-3 w-3 shrink-0 text-[#e07a5f]" />
                      {row.locationName}
                      {row.bookingRef ? ` · ${row.bookingRef}` : ''}
                    </p>
                    {row.comment && <p className="text-xs text-[#94a3b8] mt-1">{row.comment}</p>}
                    {row.adminNotes && (
                      <p className="text-xs text-[#f28c6b] mt-1.5">
                        <span className="font-semibold">Facility response:</span> {row.adminNotes}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </SurfaceCard>
        </div>
      )}

      {/* Account & password */}
      {tab === 'account' && (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {accountPanel}
          <SurfaceCard className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4">
            <SectionHeading
              icon={Lock}
              title="Change password"
              subtitle="Enter a new password of at least 6 characters. You will use it at your next sign-in."
              badge="Account security"
              badgeIcon={ShieldAlert}
            />
            <form onSubmit={changePassword} className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-[11px] text-[#94a3b8]">
                <span>New password</span>
                <input
                  className={inputClass}
                  type="password"
                  autoComplete="new-password"
                  minLength={6}
                  placeholder="At least 6 characters"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setPasswordError(null);
                    setPasswordSuccess(null);
                  }}
                  required
                />
              </label>
              <label className="space-y-1 text-[11px] text-[#94a3b8]">
                <span>Confirm new password</span>
                <input
                  className={inputClass}
                  type="password"
                  autoComplete="new-password"
                  minLength={6}
                  placeholder="Repeat the new password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setPasswordError(null);
                    setPasswordSuccess(null);
                  }}
                  required
                />
              </label>
              {passwordError && (
                <p className="sm:col-span-2 text-xs text-rose-300">{passwordError}</p>
              )}
              {passwordSuccess && (
                <p className="sm:col-span-2 text-xs text-[#f28c6b]">{passwordSuccess}</p>
              )}
              <div className="sm:col-span-2">
                <ActionButton type="submit" size="sm" disabled={passwordBusy}>
                  {passwordBusy ? 'Updating…' : 'Update password'}
                </ActionButton>
              </div>
            </form>
          </SurfaceCard>
        </div>
      )}

      {/* Support tickets */}
      {tab === 'help' && (
        <div className="grid items-start gap-5 xl:grid-cols-[1.05fr_0.95fr]">
          <SurfaceCard
            id="support-report-form"
            className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4 scroll-mt-24"
          >
            <SectionHeading
              icon={LifeBuoy}
              title="Report / Help & Support"
              subtitle="Describe the problem. Your report goes to the parking manager."
              badge={`${reports.length} ticket(s)`}
              badgeIcon={Ticket}
            />
            <form onSubmit={createTicket} className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-[11px] text-[#94a3b8]">
                <span>Name</span>
                <input
                  className={inputClass}
                  placeholder="Your name"
                  value={ticketForm.name}
                  onChange={(e) => setTicketForm({ ...ticketForm, name: e.target.value })}
                  maxLength={120}
                  required
                />
              </label>
              <label className="space-y-1 text-[11px] text-[#94a3b8]">
                <span>Email ID</span>
                <input
                  className={inputClass}
                  type="email"
                  placeholder="you@example.com"
                  value={ticketForm.email}
                  onChange={(e) => setTicketForm({ ...ticketForm, email: e.target.value })}
                  maxLength={200}
                  required
                />
              </label>
              <div className="space-y-1 text-[11px] text-[#94a3b8]">
                <span className="block">Issue / Problem Label</span>
                <GlassSelect
                  aria-label="Issue / Problem Label"
                  className="w-full text-xs"
                  value={ticketForm.issueLabel}
                  onChange={(e) =>
                    setTicketForm({
                      ...ticketForm,
                      issueLabel: e.target.value as TicketForm['issueLabel'],
                    })
                  }
                >
                  {ISSUE_LABELS.map((label) => (
                    <option key={label} value={label}>
                      {label}
                    </option>
                  ))}
                </GlassSelect>
              </div>
              <div className="space-y-1 text-[11px] text-[#94a3b8]">
                <span className="block">Priority</span>
                <GlassSelect
                  aria-label="Priority"
                  className="w-full text-xs"
                  value={ticketForm.priority}
                  onChange={(e) =>
                    setTicketForm({
                      ...ticketForm,
                      priority: e.target.value as TicketForm['priority'],
                    })
                  }
                >
                  {PRIORITY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </GlassSelect>
              </div>
              <div className="space-y-1 text-[11px] text-[#94a3b8] sm:col-span-2">
                <span className="block">Parking Location</span>
                <GlassSelect
                  className="w-full text-xs"
                  value={ticketForm.parkingLocationId}
                  onChange={(e) => {
                    setTicketForm({ ...ticketForm, parkingLocationId: e.target.value });
                    setReportTargetName('');
                  }}
                  aria-label="Parking location to report"
                >
                  <option value="">Select a parking location (optional)…</option>
                  {reportTargetName &&
                    ticketForm.parkingLocationId &&
                    !locations.some((loc) => String(loc.id) === ticketForm.parkingLocationId) && (
                      <option value={ticketForm.parkingLocationId}>{reportTargetName}</option>
                    )}
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </GlassSelect>
              </div>
              {reportTargetName && (
                <p className="sm:col-span-2 text-[11px] text-[#e07a5f] flex items-center gap-1.5">
                  <MapPin className="h-3 w-3" />
                  Reporting: {reportTargetName}
                </p>
              )}
              <label className="space-y-1 text-[11px] text-[#94a3b8] sm:col-span-2">
                <span>Description / Message</span>
                <textarea
                  className={inputClass}
                  rows={4}
                  maxLength={2000}
                  placeholder="Describe the issue or share your feedback in detail"
                  value={ticketForm.message}
                  onChange={(e) => setTicketForm({ ...ticketForm, message: e.target.value })}
                  required
                />
              </label>
              <div className="sm:col-span-2">
                <ActionButton type="submit" size="sm" disabled={busy === 'ticket'}>
                  {busy === 'ticket' ? 'Submitting…' : 'Submit report'}
                </ActionButton>
              </div>
            </form>
          </SurfaceCard>

          <SurfaceCard className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4">
            <SectionHeading
              icon={Ticket}
              title="Your tickets"
              subtitle="Follow each report and reply to the manager."
              badge={`${reports.length} total`}
              badgeIcon={MessageSquare}
            />
            {reports.length === 0 ? (
              <p className="text-xs text-[#94a3b8]">No support tickets yet.</p>
            ) : (
              <div className="space-y-2 max-h-[30rem] overflow-y-auto pr-1">
                {reports.map((report) => (
                  <div key={report.id} className={itemClass}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-[#e07a5f]">{report.reportRef}</span>
                      <span className="text-xs font-medium text-[#f8fafc]">
                        {report.issueLabel || report.subject}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${
                          PRIORITY_STYLES[report.priority] || PRIORITY_STYLES.low
                        }`}
                      >
                        {report.priority} priority
                      </span>
                      <StatusChip status={report.status} />
                      <span className="ml-auto text-[11px] text-[#94a3b8]">
                        {formatDateTime(report.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[#94a3b8] mt-1">{report.description}</p>
                    {report.resolutionNotes && (
                      <p className="text-xs text-[#f28c6b] mt-1">
                        Resolution: {report.resolutionNotes}
                      </p>
                    )}
                    <div className="mt-2">
                      <button
                        type="button"
                        onClick={() =>
                          openThreadId === report.id
                            ? setOpenThreadId(null)
                            : void openThread(report.id)
                        }
                        className="inline-flex items-center gap-1.5 text-[11px] text-[#e07a5f] cursor-pointer hover:text-[#f28c6b]"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        {openThreadId === report.id ? 'Hide conversation' : 'Conversation'}
                      </button>
                    </div>
                    {openThreadId === report.id && (
                      <div className="mt-2 space-y-2 border-t border-white/[0.08] pt-2">
                        {threadMessages.length === 0 ? (
                          <p className="text-[11px] text-[#94a3b8]">No replies yet.</p>
                        ) : (
                          threadMessages.map((message) => (
                            <div key={message.id} className="text-xs">
                              <span className="text-[#e07a5f] font-medium">{message.authorName}</span>
                              <span className="text-[#94a3b8]">
                                {' '}
                                · {formatDateTime(message.createdAt)}
                              </span>
                              <p className="text-[#cbd5e1]">{message.body}</p>
                            </div>
                          ))
                        )}
                        {report.status !== 'closed' && (
                          <div className="flex gap-2">
                            <input
                              className={inputClass}
                              placeholder="Write a reply…"
                              value={replyBody}
                              onChange={(e) => setReplyBody(e.target.value)}
                            />
                            <ActionButton
                              size="sm"
                              disabled={busy === `reply-${report.id}`}
                              onClick={() => void sendReply(report.id)}
                            >
                              Send
                            </ActionButton>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>
      )}

      {tab === 'booking' && (
        <div className="grid items-start gap-5 xl:grid-cols-2">
          {/* Modification requests */}
          <SurfaceCard className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4">
            <SectionHeading
              icon={Timer}
              title="Change a booking"
              subtitle="Upcoming and confirmed bookings can be changed. A manager validates availability before approving."
              badge="Booking change"
              badgeIcon={Car}
            />
            <form onSubmit={requestModification} className="space-y-3">
              <GlassSelect
                className="w-full text-xs"
                value={modForm.bookingId}
                onChange={(e) => setModForm({ ...modForm, bookingId: e.target.value })}
                aria-label="Booking to change"
              >
                <option value="">Select an upcoming booking…</option>
                {eligibleBookings.map((booking) => (
                  <option key={booking.id} value={booking.id}>
                    {booking.bookingRef} · {booking.locationName}
                  </option>
                ))}
              </GlassSelect>
              <div className="grid gap-3 sm:grid-cols-2">
                <GlassDatePicker
                  includeTime
                  defaultTime="09:00"
                  aria-label="Requested start date and time"
                  placeholder="New start date & time"
                  value={modForm.startTime}
                  rangeFrom={modForm.startTime}
                  rangeTo={modForm.endTime}
                  onChange={(next) => setModForm({ ...modForm, startTime: next })}
                  className="w-full text-xs"
                />
                <GlassDatePicker
                  includeTime
                  defaultTime="11:00"
                  aria-label="Requested end date and time"
                  placeholder="New end date & time"
                  value={modForm.endTime}
                  rangeFrom={modForm.startTime}
                  rangeTo={modForm.endTime}
                  onChange={(next) => setModForm({ ...modForm, endTime: next })}
                  className="w-full text-xs"
                />
              </div>
              <input
                className={inputClass}
                placeholder="Reason for the change (optional)"
                value={modForm.reason}
                onChange={(e) => setModForm({ ...modForm, reason: e.target.value })}
              />
              <ActionButton type="submit" size="sm" variant="secondary" disabled={busy === 'mod'}>
                Request change
              </ActionButton>
            </form>
            <div className="space-y-2">
              {modifications.length === 0 ? (
                <p className="text-xs text-[#94a3b8]">No change requests yet.</p>
              ) : (
                modifications.map((request) => (
                  <div key={request.id} className={`${itemClass} space-y-1`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-[#e07a5f]">
                        {request.bookingRef}
                      </span>
                      <StatusChip status={request.status} />
                      <span className="ml-auto text-[11px] text-[#94a3b8]">
                        {formatDateTime(request.requestedStartTime)} →{' '}
                        {formatDateTime(request.requestedEndTime)}
                      </span>
                    </div>
                    {request.reviewNotes && (
                      <p className="text-xs text-[#94a3b8]">Manager: {request.reviewNotes}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </SurfaceCard>

          {/* Notifications */}
          <SurfaceCard className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4">
            <div className="relative flex items-start gap-3 pr-14">
              <span className="slotix-profile-icon">
                {unread > 0 ? (
                  <BellRing className="h-[18px] w-[18px]" />
                ) : (
                  <BellOff className="h-[18px] w-[18px]" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold text-[#f8fafc]">Notifications</h2>
                <p className="mt-0.5 text-xs text-[#94a3b8]">
                  Booking updates, gate alerts and support replies.
                </p>
              </div>
              <span className="slotix-profile-badge">
                <Bell className="h-3 w-3" />
                {unread} unread
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#64748b]">
                {notifications.length} total notification(s)
              </span>
              {unread > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="text-[11px] font-medium text-[#e07a5f] cursor-pointer hover:text-[#f28c6b]"
                >
                  Mark all as read
                </button>
              )}
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs text-[#94a3b8]">No notifications yet.</p>
            ) : (
              <ul className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {notifications.map((row) => (
                  <li
                    key={row.id}
                    className={`rounded-xl border p-3 transition-colors ${
                      row.isRead
                        ? 'bg-[#1a1e28]/50 border-white/[0.07]'
                        : 'bg-[#e07a5f]/[0.06] border-[#e07a5f]/30 hover:border-[#e07a5f]/45'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <CheckCircle2
                        className={`w-3.5 h-3.5 ${row.isRead ? 'text-[#526074]' : 'text-[#e07a5f]'}`}
                      />
                      <span className="text-xs font-medium text-[#f8fafc]">{row.title}</span>
                      <span className="ml-auto text-[11px] text-[#94a3b8]">
                        {formatDateTime(row.createdAt)}
                      </span>
                    </div>
                    {row.body && <p className="text-xs text-[#94a3b8] mt-1 ml-5">{row.body}</p>}
                  </li>
                ))}
              </ul>
            )}
          </SurfaceCard>
        </div>
      )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
