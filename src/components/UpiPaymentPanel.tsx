import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Loader2, QrCode, ShieldCheck, Smartphone } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useToast } from './Toast';
import { formatCurrency } from '../utils/format';
import type { BookingRecord } from '../types/slotix';
import { DEFAULT_MERCHANT_UPI_ID } from '../lib/upiDefaults';
import { isMissingEndpointError } from '../lib/endpointFallback';
import { resolveLocalUpiSettingsForCheckout } from '../lib/upiSettingsStore';

interface UpiConfigResponse {
  merchantUpiId: string;
  payeeName?: string;
  currency?: string;
  configured?: boolean;
  isDefault?: boolean;
  ownerId?: number | null;
  locationId?: number | null;
  locationIds?: number[];
  hasCustomUpiId?: boolean;
}

interface UpiPaymentPanelProps {
  bookingId: number;
  paymentId?: number;
  locationId?: number;
  ownerId?: number | null;
  bookingRef: string;
  amountCents: number;
  onConfirmed: (booking: BookingRecord) => void;
  /** Called when the confirm API is missing (offline test mode). */
  onLocalConfirmed?: () => void;
  disabled?: boolean;
}

/** Exact rupee amount text for the UPI URI (for example 40). */
function formatUpiAmount(amountCents: number): string {
  const rupees = Math.max(0, amountCents) / 100;
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
}

/** Built-in dark-copper "UPI / QR Instant Pay" checkout panel. */
export function UpiPaymentPanel({
  bookingId,
  paymentId,
  locationId,
  ownerId,
  bookingRef,
  amountCents,
  onConfirmed,
  onLocalConfirmed,
  disabled = false,
}: UpiPaymentPanelProps) {
  const { notify } = useToast();
  const [merchantUpiId, setMerchantUpiId] = useState(DEFAULT_MERCHANT_UPI_ID);
  const [payeeName, setPayeeName] = useState('Slotix Ecosystem');
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [utr, setUtr] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams();
    query.set('bookingId', String(bookingId));
    if (paymentId) query.set('paymentId', String(paymentId));
    if (locationId) query.set('locationId', String(locationId));
    if (ownerId) query.set('ownerId', String(ownerId));
    apiRequest<UpiConfigResponse>(`/api/payments/upi/config?${query.toString()}`, { auth: true })
      .then((res) => {
        if (!active) return;
        const resolvedLocationId = res.locationId ?? locationId ?? null;
        const resolvedOwnerId = res.ownerId ?? ownerId ?? null;
        const local = resolveLocalUpiSettingsForCheckout(resolvedLocationId, resolvedOwnerId);
        setMerchantUpiId(
          (res.hasCustomUpiId && res.merchantUpiId ? res.merchantUpiId : local?.merchantUpiId) ||
            res.merchantUpiId ||
            DEFAULT_MERCHANT_UPI_ID
        );
        if (res.payeeName) setPayeeName(res.payeeName);
      })
      .catch(() => {
        // Backend unavailable: use the UPI ID saved on this device, else the default.
        if (!active) return;
        const local = resolveLocalUpiSettingsForCheckout(locationId ?? null, ownerId ?? null);
        if (local?.merchantUpiId) setMerchantUpiId(local.merchantUpiId);
      })
      .finally(() => {
        if (active) setLoadingConfig(false);
      });
    return () => {
      active = false;
    };
  }, [bookingId, paymentId, locationId, ownerId]);

  const amountText = formatUpiAmount(amountCents);
  const upiUri = `upi://pay?pa=${merchantUpiId.trim()}&pn=Slotix%20Ecosystem&am=${amountText}&cu=INR`;

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(merchantUpiId);
      } else {
        const input = document.createElement('textarea');
        input.value = merchantUpiId;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopied(true);
      notify('UPI ID copied.', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      notify('Unable to copy automatically. Select and copy the UPI ID manually.', 'error');
    }
  };

  const handleConfirm = async () => {
    if (confirming || disabled) return;
    setConfirming(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ booking: BookingRecord }>('/api/payments/upi/confirm', {
        method: 'POST',
        body: {
          bookingId,
          ...(paymentId ? { paymentId } : {}),
          utr: utr.trim() || undefined,
        },
      });
      notify('UPI payment confirmed — your booking is confirmed.', 'success');
      onConfirmed(res.booking);
    } catch (err) {
      if (onLocalConfirmed && isMissingEndpointError(err)) {
        notify('UPI payment confirmed (offline test mode).', 'success');
        onLocalConfirmed();
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to confirm UPI payment.');
      }
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="rounded-xl bg-[#090a0d] border border-[#e07a5f]/30 p-4 space-y-3.5 text-xs shadow-[0_18px_44px_-28px_rgba(224,122,95,0.55)]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-[#f8fafc] flex items-center gap-1.5">
          <QrCode className="w-3.5 h-3.5 text-[#e07a5f]" />
          UPI / QR Instant Pay
        </span>
        <span className="rounded-full border border-[#e07a5f]/30 bg-[#e07a5f]/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#f28c6b]">
          INR · ₹
        </span>
      </div>

      {loadingConfig ? (
        <div className="flex items-center gap-2 text-[#94a3b8] py-6 justify-center">
          <Loader2 className="w-4 h-4 animate-spin text-[#e07a5f]" /> Loading UPI details…
        </div>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="shrink-0 space-y-2 text-center mx-auto sm:mx-0">
              <div className="inline-block rounded-xl bg-white p-2.5 border border-[#e07a5f]/35">
                <QRCodeSVG
                  value={upiUri}
                  size={176}
                  level="M"
                  marginSize={0}
                  title={`Pay ${formatCurrency(amountCents, 'INR')} to ${merchantUpiId}`}
                />
              </div>
              <div className="text-[10px] font-mono text-[#f28c6b]">
                {merchantUpiId} · {formatCurrency(amountCents, 'INR')}
              </div>
            </div>

            <div className="flex-1 space-y-2.5 min-w-0">
              <div className="rounded-lg bg-[#13151b] border border-[#262932] p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#94a3b8]">Amount</span>
                  <span className="font-mono text-lg font-bold text-[#f28c6b] tabular-nums">
                    {formatCurrency(amountCents, 'INR')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#94a3b8]">Booking</span>
                  <span className="font-mono text-[#f8fafc] truncate">{bookingRef}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#94a3b8]">Payee</span>
                  <span className="text-[#f8fafc]">{payeeName || 'Slotix Ecosystem'}</span>
                </div>
              </div>

              <div className="rounded-lg bg-[#13151b] border border-[#262932] p-3 space-y-2">
                <div className="text-[11px] text-[#94a3b8] flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-[#e07a5f]" /> Merchant UPI ID
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 min-w-0 truncate rounded-md bg-[#090a0d] border border-white/[0.08] px-2.5 py-2 font-mono text-[12px] text-[#f28c6b]">
                    {merchantUpiId}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#e07a5f]/40 bg-[#e07a5f]/10 hover:bg-[#e07a5f]/20 px-2.5 py-2 font-semibold text-[#f28c6b] cursor-pointer shrink-0"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy UPI ID'}
                  </button>
                </div>
                <p className="text-[11px] text-[#94a3b8] leading-relaxed">
                  Scan the QR with any UPI app to pay{' '}
                  <span className="font-semibold text-[#f28c6b]">
                    {formatCurrency(amountCents, 'INR')}
                  </span>{' '}
                  to this UPI ID and amount. The QR and UPI ID belong to the selected facility.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-[#262932] bg-[#13151b] p-3 space-y-2">
            <p className="text-[11px] text-[#94a3b8] leading-relaxed">
              After paying, confirm here to complete your booking. A UTR / reference number is
              optional.
            </p>
            <label className="block space-y-1">
              <span className="text-[#94a3b8]">UTR / Reference number (optional)</span>
              <input
                value={utr}
                onChange={(e) => setUtr(e.target.value)}
                maxLength={64}
                placeholder="e.g. 429812398771"
                className="w-full rounded-lg bg-[#090a0d] border border-[#2e323c] focus:border-[#e07a5f] px-3 py-2 font-mono text-[#f8fafc] placeholder:text-[#64748b] outline-none"
              />
            </label>
          </div>

          {errorMsg && (
            <div className="rounded-lg bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-rose-200">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            disabled={confirming || disabled}
            onClick={() => void handleConfirm()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#e07a5f] hover:bg-[#f28c6b] disabled:opacity-50 px-4 py-2.5 text-sm font-bold text-[#090a0d] transition-colors cursor-pointer"
          >
            {confirming ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Confirming UPI payment…
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" /> I have paid{' '}
                {formatCurrency(amountCents, 'INR')} — Confirm booking
              </>
            )}
          </button>
        </>
      )}
    </div>
  );
}
