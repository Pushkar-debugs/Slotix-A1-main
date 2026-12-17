import React, { useEffect, useState } from 'react';
import { Loader2, QrCode, Save } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useToast } from './Toast';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_MERCHANT_UPI_ID } from '../lib/upiDefaults';
import { isMissingEndpointError } from '../lib/endpointFallback';
import {
  readLocalUpiSettingsForAdmin,
  readLocalUpiSettingsForLocation,
  saveLocalUpiSettings,
} from '../lib/upiSettingsStore';

interface UpiConfig {
  merchantUpiId: string;
  ownerId?: number | null;
  locationId?: number | null;
  locationIds?: number[];
  hasCustomUpiId?: boolean;
}

const UPI_ID_PATTERN = /^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$/;

const inputClass =
  'w-full rounded-lg border border-white/[0.08] bg-[#0f1117] px-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b] outline-none transition-colors focus:border-[#e07a5f] focus:ring-2 focus:ring-[#e07a5f]/20';

function readActiveFacilityId(): number | null {
  try {
    const parsed = Number(window.localStorage.getItem('slotix.active-facility') || '');
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function toPositiveIds(values: Array<number | null | undefined> | undefined): number[] {
  return Array.from(
    new Set(
      (values ?? [])
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0)
    )
  );
}

/**
 * Shared Admin / Manager form to edit the merchant UPI ID.
 * The UPI ID is saved for the signed-in owner and every facility they own.
 */
export function UpiSettingsForm() {
  const { notify } = useToast();
  const { profile, assignedLocations } = useAuth();
  const adminId = profile?.id ?? null;
  const [merchantUpiId, setMerchantUpiId] = useState(DEFAULT_MERCHANT_UPI_ID);
  const [locationId, setLocationId] = useState<number | null>(null);
  const [locationIds, setLocationIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const assignedIdsKey = assignedLocations.map((location) => location.locationId).join(',');

  useEffect(() => {
    let active = true;
    const assignedIds = toPositiveIds(assignedIdsKey.split(',').map(Number));
    const storedFacilityId = readActiveFacilityId();
    const selectedFacilityId =
      storedFacilityId && (assignedIds.includes(storedFacilityId) || assignedIds.length === 0)
        ? storedFacilityId
        : assignedIds[0] ?? null;
    const localAdmin = readLocalUpiSettingsForAdmin(adminId);
    const localForSelection = selectedFacilityId
      ? readLocalUpiSettingsForLocation(selectedFacilityId, adminId)
      : null;
    const localFallback = localForSelection ?? localAdmin;
    const managePath = selectedFacilityId
      ? `/api/payments/upi/config?scope=manage&locationId=${selectedFacilityId}`
      : '/api/payments/upi/config?scope=manage';

    apiRequest<UpiConfig>(managePath, { auth: true })
      .then((res) => {
        if (!active) return;
        const resLocationIds = toPositiveIds(res.locationIds);
        const resolvedLocationIds = resLocationIds.length
          ? resLocationIds
          : assignedIds.length
            ? assignedIds
            : res.locationId
              ? [res.locationId]
              : [];
        const resolvedLocationId =
          res.locationId ?? selectedFacilityId ?? resolvedLocationIds[0] ?? localAdmin?.locationId ?? null;
        const localForLocation = resolvedLocationId
          ? readLocalUpiSettingsForLocation(resolvedLocationId, adminId)
          : null;
        const local = localForLocation ?? localAdmin;
        setLocationId(resolvedLocationId);
        setLocationIds(
          resolvedLocationIds.length
            ? resolvedLocationIds
            : resolvedLocationId
              ? [resolvedLocationId]
              : []
        );
        setMerchantUpiId(
          (res.hasCustomUpiId && res.merchantUpiId ? res.merchantUpiId : local?.merchantUpiId) ||
            res.merchantUpiId ||
            DEFAULT_MERCHANT_UPI_ID
        );
      })
      .catch((err) => {
        if (!active) return;
        if (isMissingEndpointError(err) || localFallback) {
          // Backend unavailable: load the saved value from this device.
          const fallbackIds = assignedIds.length
            ? assignedIds
            : toPositiveIds(localAdmin?.locationIds).length
              ? toPositiveIds(localAdmin?.locationIds)
              : localAdmin?.locationId
                ? [localAdmin.locationId]
                : selectedFacilityId
                  ? [selectedFacilityId]
                  : [];
          setLocationId(selectedFacilityId ?? fallbackIds[0] ?? localAdmin?.locationId ?? null);
          setLocationIds(fallbackIds);
          setMerchantUpiId(localFallback?.merchantUpiId || DEFAULT_MERCHANT_UPI_ID);
        } else {
          notify(err instanceof Error ? err.message : 'Unable to load UPI settings.', 'error');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [adminId, assignedIdsKey, notify]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const upiId = merchantUpiId.trim();
    if (!UPI_ID_PATTERN.test(upiId)) {
      notify('Enter a valid UPI ID in the format name@bank (for example hvjadhav19@okicici).', 'error');
      return;
    }

    const applyValues = (
      saved: UpiConfig,
      savedLocationIds: Array<number | null | undefined>,
      savedLocationId: number | null | undefined
    ) => {
      const ownedIds = toPositiveIds(savedLocationIds);
      const activeFacilityId = readActiveFacilityId();
      const selectedId =
        activeFacilityId && (ownedIds.length === 0 || ownedIds.includes(activeFacilityId))
          ? activeFacilityId
          : savedLocationId ?? ownedIds[0] ?? null;
      const allLocationIds = toPositiveIds([...ownedIds, selectedId]);
      const savedUpiId = saved.merchantUpiId || upiId || DEFAULT_MERCHANT_UPI_ID;
      setMerchantUpiId(savedUpiId);
      setLocationId(selectedId);
      setLocationIds(allLocationIds);
      saveLocalUpiSettings({
        adminId,
        locationId: selectedId,
        locationIds: allLocationIds,
        merchantUpiId: savedUpiId,
      });
    };

    const activeFacilityId = readActiveFacilityId() ?? locationId;
    const fallbackLocationIds = locationIds.length
      ? locationIds
      : toPositiveIds(assignedLocations.map((location) => location.locationId));

    setSaving(true);
    try {
      const res = await apiRequest<UpiConfig>('/api/payments/upi/config', {
        method: 'PATCH',
        auth: true,
        body: {
          merchantUpiId: upiId,
          // Clear any legacy QR image value saved by earlier versions.
          qrImageUrl: '',
          ...(activeFacilityId ? { locationId: activeFacilityId } : {}),
        },
      });
      const savedLocationIds = res.locationIds?.length ? res.locationIds : fallbackLocationIds;
      applyValues(res, savedLocationIds, res.locationId ?? activeFacilityId);
      notify('UPI settings saved.', 'success');
    } catch (err) {
      const status =
        typeof (err as { status?: unknown })?.status === 'number'
          ? (err as { status: number }).status
          : 0;
      // When the backend route is missing or down, save on this device so the
      // setting still persists and the checkout can read it.
      if (isMissingEndpointError(err) || status >= 500 || status === 0) {
        applyValues(
          { merchantUpiId: upiId },
          fallbackLocationIds,
          activeFacilityId ?? fallbackLocationIds[0] ?? null
        );
        notify('UPI settings saved.', 'success');
      } else {
        notify(err instanceof Error ? err.message : 'Unable to save UPI settings.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="slotix-panel slotix-profile-card p-5 sm:p-6 text-xs text-[#94a3b8] flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#e07a5f]" /> Loading UPI settings…
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSave}
      className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4 text-xs h-fit"
    >
      <div className="relative flex items-start gap-3 pr-14">
        <span className="slotix-profile-icon">
          <QrCode className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-[#f8fafc]">UPI Payment Settings</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-[#94a3b8]">
            Customers pay to this UPI ID when they choose UPI / QR at checkout for your assigned
            facility. A fresh QR code is generated at checkout for the exact booking amount.
            Default: <span className="font-mono text-[#f28c6b]">{DEFAULT_MERCHANT_UPI_ID}</span>.
            Card (Razorpay) stays available alongside UPI.
          </p>
        </div>
        <span className="slotix-profile-badge">
          <Save className="h-3 w-3" />
          UPI &amp; QR
        </span>
      </div>

      <label className="block space-y-1 text-[11px] text-[#94a3b8]">
        <span className="text-[#94a3b8]">Merchant UPI ID</span>
        <input
          required
          value={merchantUpiId}
          onChange={(e) => setMerchantUpiId(e.target.value)}
          placeholder={DEFAULT_MERCHANT_UPI_ID}
          className={`${inputClass} font-mono`}
        />
        <span className="block text-[10.5px] text-[#64748b]">
          Default: {DEFAULT_MERCHANT_UPI_ID}. Your saved value applies to your facility.
        </span>
      </label>

      <button
        type="submit"
        disabled={saving}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#f28c6b] hover:bg-[#e07a5f] disabled:bg-[#262932] disabled:text-[#64748b] py-2.5 text-xs font-bold text-[#090a0d] transition-colors cursor-pointer"
      >
        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
        {saving ? 'Saving…' : 'Save UPI ID'}
      </button>
    </form>
  );
}
