import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  LifeBuoy,
  RefreshCw,
  ShieldAlert,
  Star,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useToast } from '../../components/Toast';
import { MiniStat, ActionButton, SurfaceCard } from '../../components/ui/SlotixUI';
import { MorphActionButton } from '../../components/MorphActionButton';
import { GlassSelect } from '../../components/GlassSelect';
import { useDemoSimulation } from '../../context/DemoSimulationContext';
import { DEMO_MANAGER_FEEDBACK, DEMO_MANAGER_TICKETS } from '../../lib/demoData';
import { formatDateTime } from '../../utils/format';
import { StaggerView } from '../../components/StaggerView';

export interface ManagerLocationOption {
  id: number;
  code: string;
  name: string;
}

const inputClass =
  'w-full rounded-lg border border-[#2e323c] bg-[#13151b] px-3 py-2 text-xs text-[#f8fafc] outline-none focus:border-[#e07a5f]';

const STATUS_STYLES: Record<string, string> = {
  open: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  in_review: 'bg-[#e07a5f]/15 text-[#f28c6b] border-[#e07a5f]/30',
  resolved: 'bg-[#e07a5f]/15 text-[#f28c6b] border-[#e07a5f]/30',
  closed: 'bg-[#1a1e28] text-[#94a3b8] border-[#2e323c]',
};

const STATUS_LABELS: Record<string, string> = {
  open: 'Open',
  in_review: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

function StatusChip({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
        STATUS_STYLES[status] || STATUS_STYLES.closed
      }`}
    >
      {STATUS_LABELS[status] || status.replace('_', ' ')}
    </span>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-[#262932] bg-[#13151b] p-5 text-xs text-[#94a3b8]">
      {text}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Reports & feedback: customer tickets and session feedback
// ---------------------------------------------------------------------------

interface TicketRow {
  id: number;
  reportRef: string;
  subject: string;
  description: string;
  category: string;
  priority: string;
  issueLabel?: string;
  contactName?: string | null;
  contactEmail?: string | null;
  status: string;
  resolutionNotes: string | null;
  customerName: string;
  customerEmail: string;
  locationName: string | null;
  bookingRef: string | null;
  createdAt: string;
}

interface TicketMessageRow {
  id: number;
  body: string;
  authorRole: string;
  authorName: string;
  createdAt: string;
}

interface FeedbackRow {
  id: number;
  rating: number;
  comment: string | null;
  adminNotes?: string | null;
  createdAt: string;
  bookingRef?: string;
  customerName?: string;
  locationName?: string;
}

const PRIORITY_STYLES: Record<string, string> = {
  urgent: 'text-rose-200 border-rose-400/60 bg-rose-500/20',
  high: 'text-rose-300 border-rose-500/30 bg-rose-500/10',
  medium: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
  low: 'text-[#94a3b8] border-[#2e323c] bg-[#1a1e28]',
};

export function ManagerFeedbackPanel(_props: { locations: ManagerLocationOption[] }) {
  const { notify } = useToast();
  const { demoMode } = useDemoSimulation();
  const [realTickets, setTickets] = useState<TicketRow[]>([]);
  const [realFeedback, setFeedback] = useState<FeedbackRow[]>([]);
  const tickets = demoMode ? DEMO_MANAGER_TICKETS : realTickets;
  const feedback = demoMode ? DEMO_MANAGER_FEEDBACK : realFeedback;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'in_review' | 'resolved'>('all');
  const [openTicketId, setOpenTicketId] = useState<number | null>(null);
  const [messages, setMessages] = useState<TicketMessageRow[]>([]);
  const [reply, setReply] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ticketRes, fbRes] = await Promise.all([
        apiRequest<{ tickets: TicketRow[] }>('/api/manager/ops/support-tickets'),
        apiRequest<{ feedback: FeedbackRow[] }>('/api/manager/ops/feedback'),
      ]);
      setTickets(ticketRes.tickets);
      setFeedback(fbRes.feedback || []);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load reports and feedback.';
      setError(message);
      notify(message, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    if (demoMode) {
      setLoading(false);
      return;
    }
    void load();
  }, [load, demoMode]);

  const updateTicket = async (ticketId: number, status: string) => {
    setBusy(`ticket-${ticketId}`);
    try {
      await apiRequest(`/api/manager/ops/support-tickets/${ticketId}`, {
        method: 'PATCH',
        body: { status, resolutionNotes: notes[`ticket-${ticketId}`] || '' },
      });
      notify(`Report marked ${STATUS_LABELS[status] || status}.`, 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update the report.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const openTicket = async (ticketId: number) => {
    setOpenTicketId(ticketId);
    setMessages([]);
    try {
      const res = await apiRequest<{ messages: TicketMessageRow[] }>(
        `/api/manager/ops/support-tickets/${ticketId}/messages`
      );
      setMessages(res.messages);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load conversation.', 'error');
    }
  };

  const sendReply = async (ticketId: number) => {
    if (reply.trim().length < 2) return;
    setBusy(`ticket-reply-${ticketId}`);
    try {
      await apiRequest(`/api/manager/ops/support-tickets/${ticketId}/messages`, {
        method: 'POST',
        body: { body: reply },
      });
      setReply('');
      await openTicket(ticketId);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to reply.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const respondFeedback = async (row: FeedbackRow) => {
    setBusy(`feedback-${row.id}`);
    try {
      await apiRequest(`/api/manager/ops/feedback/${row.id}`, {
        method: 'PATCH',
        body: { response: notes[`feedback-${row.id}`] || '' },
      });
      notify('Response saved and the customer was notified.', 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save feedback response.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const visibleTickets =
    statusFilter === 'all' ? tickets : tickets.filter((ticket) => ticket.status === statusFilter);
  const openCount = tickets.filter((ticket) => ticket.status !== 'resolved' && ticket.status !== 'closed').length;
  const unifiedItems = useMemo(
    () =>
      [
        ...visibleTickets.map((ticket) => ({
          kind: 'report' as const,
          createdAt: ticket.createdAt,
          ticket,
        })),
        ...feedback.map((row) => ({
          kind: 'feedback' as const,
          createdAt: row.createdAt,
          feedback: row,
        })),
      ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [visibleTickets, feedback]
  );

  return (
    <StaggerView className="space-y-5">

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MiniStat label="Open reports" value={openCount} tone={openCount > 0 ? 'amber' : 'accent'} />
        <MiniStat
          label="High / urgent"
          value={tickets.filter((t) => t.priority === 'high' || t.priority === 'urgent').length}
          tone="rose"
        />
        <MiniStat label="Resolved" value={tickets.filter((t) => t.status === 'resolved').length} tone="accent" />
        <MiniStat
          label="Avg rating"
          value={
            feedback.length > 0
              ? Math.round(
                  (feedback.reduce((sum, row) => sum + row.rating, 0) / feedback.length) * 10
                ) / 10
              : 0
          }
        />
      </div>

      {loading && !demoMode && tickets.length === 0 && feedback.length === 0 && (
        <div
          className="slotix-skeleton h-24 w-full rounded-xl"
          role="status"
          aria-label="Loading reports and feedback"
        />
      )}

      {error && (
        <SurfaceCard className="slotix-panel p-4 border-rose-500/40 space-y-2">
          <p className="text-xs text-rose-200">Reports could not be loaded: {error}</p>
          <ActionButton size="sm" variant="secondary" onClick={() => void load()}>
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </ActionButton>
        </SurfaceCard>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <ShieldAlert className="w-4 h-4 text-[#94a3b8]" />
        <GlassSelect
          aria-label="Filter support reports by status"
          className="w-full max-w-xs text-xs"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
        >
          <option value="all">All statuses</option>
          <option value="open">Open</option>
          <option value="in_review">In Progress</option>
          <option value="resolved">Resolved</option>
        </GlassSelect>
        <span className="text-[11px] text-[#64748b]">
          {visibleTickets.length} report{visibleTickets.length === 1 ? '' : 's'} · {feedback.length} rating{feedback.length === 1 ? '' : 's'}
        </span>
        <MorphActionButton
          size="sm"
          variant="secondary"
          label="Refresh"
          actionIcon={Check}
          loadingIcon={<RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />}
          onAction={() => load()}
          className="ml-auto"
        />
      </div>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[#cbd5e1]">
          <LifeBuoy className="w-4 h-4 text-[#e07a5f]" /> Customer reports &amp; feedback ({unifiedItems.length})
        </h2>
        {unifiedItems.length === 0 ? (
          <EmptyState
            text={loading ? 'Loading reports and feedback…' : 'No customer reports or feedback for your facilities yet.'}
          />
        ) : (
          unifiedItems.map((item) =>
            item.kind === 'report' ? (
            <SurfaceCard key={`report-${item.ticket.id}`} className="slotix-panel p-4 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] text-[#e07a5f]">{item.ticket.reportRef}</span>
                <span className="text-xs font-medium text-[#f8fafc]">
                  {item.ticket.issueLabel || item.ticket.subject}
                </span>
                <StatusChip status={item.ticket.status} />
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium capitalize ${
                    PRIORITY_STYLES[item.ticket.priority] || PRIORITY_STYLES.low
                  }`}
                >
                  {item.ticket.priority} priority
                </span>
                <span className="ml-auto text-[11px] text-[#94a3b8]">
                  {formatDateTime(item.ticket.createdAt)}
                </span>
              </div>
              <p className="text-[11px] text-[#94a3b8]">
                {item.ticket.customerName} ({item.ticket.customerEmail}) · Issue:{' '}
                <span className="capitalize text-[#cbd5e1]">
                  {item.ticket.category.replace(/_/g, ' ')}
                </span>
                {item.ticket.locationName ? ` · ${item.ticket.locationName}` : ''}
                {item.ticket.bookingRef ? ` · ${item.ticket.bookingRef}` : ''}
              </p>
              <p className="text-xs text-[#cbd5e1]">{item.ticket.description}</p>
              {item.ticket.resolutionNotes && (
                <p className="text-xs text-[#f28c6b]">Current notes: {item.ticket.resolutionNotes}</p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <input
                  className={`${inputClass} flex-1 min-w-[220px]`}
                  placeholder="Resolution note (shared with the customer)"
                  value={notes[`ticket-${item.ticket.id}`] || ''}
                  onChange={(e) => setNotes({ ...notes, [`ticket-${item.ticket.id}`]: e.target.value })}
                />
                <GlassSelect
                  aria-label={`Status for report ${item.ticket.reportRef}`}
                  className="w-full max-w-[170px] text-xs"
                  value={item.ticket.status}
                  disabled={busy === `ticket-${item.ticket.id}`}
                  onChange={(e) => void updateTicket(item.ticket.id, e.target.value)}
                >
                  <option value="open">Open</option>
                  <option value="in_review">In Progress</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </GlassSelect>
              </div>

              <button
                type="button"
                onClick={() =>
                  openTicketId === item.ticket.id ? setOpenTicketId(null) : void openTicket(item.ticket.id)
                }
                className="text-[11px] text-[#e07a5f] cursor-pointer"
              >
                {openTicketId === item.ticket.id ? 'Hide conversation' : 'View conversation'}
              </button>
              {openTicketId === item.ticket.id && (
                <div className="space-y-2 border-t border-[#262932] pt-2">
                  {messages.length === 0 ? (
                    <p className="text-[11px] text-[#94a3b8]">No messages yet.</p>
                  ) : (
                    messages.map((message) => (
                      <div key={message.id} className="text-xs">
                        <span className="text-[#e07a5f] font-medium">{message.authorName}</span>
                        <span className="text-[#94a3b8]">
                          {' '}
                          ({message.authorRole.replace('_', ' ')}) ·{' '}
                          {formatDateTime(message.createdAt)}
                        </span>
                        <p className="text-[#cbd5e1]">{message.body}</p>
                      </div>
                    ))
                  )}
                  <div className="flex gap-2">
                    <input
                      className={inputClass}
                      placeholder="Reply to the customer…"
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                    />
                    <ActionButton
                      size="sm"
                      disabled={busy === `ticket-reply-${item.ticket.id}`}
                      onClick={() => void sendReply(item.ticket.id)}
                    >
                      Send
                    </ActionButton>
                  </div>
                </div>
              )}
            </SurfaceCard>
            ) : (
            <SurfaceCard key={`feedback-${item.feedback.id}`} className="slotix-panel p-4 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#e07a5f]">
                  <Star className="w-3 h-3 text-amber-400" />
                  {'★'.repeat(item.feedback.rating)}
                  {'☆'.repeat(5 - item.feedback.rating)}
                </span>
                <span className="text-xs text-[#cbd5e1]">{item.feedback.customerName}</span>
                <span className="text-xs text-[#94a3b8]">
                  {item.feedback.bookingRef ? `${item.feedback.bookingRef} · ` : ''}
                  {item.feedback.locationName}
                </span>
                <span className="ml-auto text-[11px] text-[#94a3b8]">
                  {formatDateTime(item.feedback.createdAt)}
                </span>
              </div>
              {item.feedback.comment && <p className="text-xs text-[#cbd5e1]">{item.feedback.comment}</p>}
              {item.feedback.adminNotes && (
                <p className="text-xs text-[#f28c6b]">Response sent: {item.feedback.adminNotes}</p>
              )}
              <textarea
                className={inputClass}
                rows={2}
                placeholder="Reply to the customer (visible in their profile)"
                value={notes[`feedback-${item.feedback.id}`] || ''}
                onChange={(e) => setNotes({ ...notes, [`feedback-${item.feedback.id}`]: e.target.value })}
              />
              <ActionButton
                size="sm"
                variant="secondary"
                disabled={busy === `feedback-${item.feedback.id}`}
                onClick={() => void respondFeedback(item.feedback)}
              >
                {busy === `feedback-${item.feedback.id}` ? 'Saving…' : 'Save response'}
              </ActionButton>
            </SurfaceCard>
            )
          )
        )}
      </section>
    </StaggerView>
  );
}
