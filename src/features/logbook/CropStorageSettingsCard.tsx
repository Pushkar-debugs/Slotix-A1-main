import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Database, Image as ImageIcon, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import { GlassSelect } from '../../components/GlassSelect';
import { apiRequest } from '../../services/api';
import { useToast } from '../../components/Toast';

interface CropSettingsResponse {
  enabled: boolean;
  retentionDays: number;
  retentionOptions: number[];
  savedCrops: number;
  approxBytes: number;
  storageConfigured: boolean;
  canEdit: boolean;
  bucket: string;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Shared "Logbook & Crop Storage" settings card for Manager, Admin and Super Admin. */
export function CropStorageSettingsCard() {
  const { notify } = useToast();
  const reducedMotion = useReducedMotion();
  const [data, setData] = useState<CropSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await apiRequest<CropSettingsResponse>('/api/vehicle-logbook/settings');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load crop storage settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const updateSetting = async (patch: { enabled?: boolean; retentionDays?: number }) => {
    if (!data || !data.canEdit || saving) return;
    setSaving(true);
    try {
      await apiRequest('/api/vehicle-logbook/settings', { method: 'PATCH', body: patch });
      setData((prev) =>
        prev
          ? {
              ...prev,
              enabled: patch.enabled ?? prev.enabled,
              retentionDays: patch.retentionDays ?? prev.retentionDays,
            }
          : prev
      );
      notify('Logbook crop settings saved.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const runCleanup = async () => {
    if (!data || !data.canEdit || cleaning) return;
    setCleaning(true);
    try {
      const res = await apiRequest<{
        rowsCleared: number;
        objectsDeleted: number;
        retentionDays: number;
      }>('/api/vehicle-logbook/cleanup', {
        method: 'POST',
        body: { retentionDays: data.retentionDays },
      });
      notify(
        `Cleared ${res.rowsCleared} expired crop${res.rowsCleared === 1 ? '' : 's'} from the last ${res.retentionDays} day window.`,
        'success'
      );
      setConfirmOpen(false);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to clean up expired crops.', 'error');
    } finally {
      setCleaning(false);
    }
  };

  const enabled = data?.enabled ?? false;
  const canEdit = data?.canEdit ?? false;
  const retentionOptions = data?.retentionOptions?.length ? data.retentionOptions : [7, 15, 30];

  return (
    <section className="slotix-panel slotix-profile-card p-5 sm:p-6 space-y-4 text-xs">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="slotix-profile-icon">
            <ImageIcon className="h-[18px] w-[18px]" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-[#f8fafc]">Logbook &amp; Crop Storage</h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[#94a3b8]">
              Small compressed plate crops for the Vehicle Logbook, stored in a private Supabase Storage bucket.
              Text logs stay in the database.
            </p>
          </div>
        </div>
        <span className="slotix-profile-badge">
          <Database className="h-3 w-3" />
          {data?.bucket || 'plate-crops'}
        </span>
      </div>

      {!canEdit && (
        <p className="flex items-start gap-1.5 rounded-lg border border-white/[0.07] bg-[#0f1117] px-3 py-2 text-[11px] leading-relaxed text-[#94a3b8]">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f28c6b]" />
          Read-only for Managers. Only an Admin or Super Admin can change crop storage settings or run cleanup.
        </p>
      )}

      {error && (
        <p className="rounded-lg border border-[#f43f5e]/25 bg-[#f43f5e]/10 px-3 py-2 text-[11px] text-[#f43f5e]">
          {error}
        </p>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-[11px] text-[#94a3b8]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          Loading crop storage settings…
        </div>
      ) : data ? (
        <>
          {!data.storageConfigured && (
            <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-300">
              Supabase Storage is not configured on the server. New crops are not uploaded until SUPABASE_URL and
              SUPABASE_SERVICE_ROLE_KEY are set.
            </p>
          )}

          <div className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#0f1117] px-3 py-3">
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-[#f8fafc]">Save plate crop images to Logbook</div>
              <div className="mt-0.5 text-[10.5px] text-[#64748b]">
                Off means new scans keep text only. Existing crops stay until cleanup.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="Save plate crop images to Logbook"
              disabled={!canEdit || saving}
              onClick={() => void updateSetting({ enabled: !enabled })}
              className={`relative h-5 w-9 shrink-0 rounded-full border border-white/[0.08] ${
                enabled ? 'bg-[#e07a5f]' : 'bg-white/[0.12]'
              } ${!canEdit || saving ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
            >
              <span
                className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-[#090a0d] transition-transform duration-150"
                style={{ transform: enabled ? 'translateX(16px)' : 'translateX(0)' }}
                aria-hidden="true"
              />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-white/[0.07] bg-[#0f1117] px-3 py-3">
              <div className="text-[11px] text-[#94a3b8]">Keep crops for</div>
              <GlassSelect
                aria-label="Crop retention days"
                value={String(data.retentionDays)}
                disabled={!canEdit || saving}
                onChange={(event) => void updateSetting({ retentionDays: Number(event.target.value) })}
                className="mt-1.5 w-full text-xs"
              >
                {retentionOptions.map((days) => (
                  <option key={days} value={String(days)}>
                    {days} days
                  </option>
                ))}
              </GlassSelect>
            </div>
            <div className="rounded-lg border border-white/[0.07] bg-[#0f1117] px-3 py-3">
              <div className="text-[11px] text-[#94a3b8]">Saved crops</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-lg font-semibold tabular-nums text-[#f8fafc]">
                  {data.savedCrops.toLocaleString('en-IN')}
                </span>
                <span className="text-[10.5px] text-[#64748b]">
                  approx. {formatBytes(data.approxBytes)} used
                </span>
              </div>
              <div className="mt-0.5 text-[10px] text-[#526074]">
                Estimate uses about 16 KB per compressed crop.
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3">
            <p className="text-[10.5px] leading-relaxed text-[#64748b]">
              Cleanup deletes crop files older than the retention window and clears their image path. Text logs stay.
            </p>
            {canEdit && (
              <button
                type="button"
                disabled={cleaning}
                onClick={() => setConfirmOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold ${
                  cleaning
                    ? 'cursor-not-allowed border-white/[0.07] text-[#526074]'
                    : 'cursor-pointer border-[#f43f5e]/35 bg-[#f43f5e]/10 text-rose-300 hover:border-[#f43f5e]/60'
                }`}
              >
                {cleaning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Clean Up Expired Crops
              </button>
            )}
          </div>

          <AnimatePresence>
            {canEdit && confirmOpen && (
              <motion.div
                key="cleanup-confirm"
                initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}
                className="rounded-lg border border-[#f43f5e]/30 bg-[#f43f5e]/[0.06] px-3 py-3"
                role="alertdialog"
                aria-label="Confirm expired crop cleanup"
              >
                <p className="text-[11px] leading-relaxed text-[#fecdd3]">
                  Delete crop images older than {data.retentionDays} days from Storage? Text logs are kept. This
                  cannot be undone.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={cleaning}
                    onClick={() => void runCleanup()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#e11d48] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#be123c] disabled:opacity-60 cursor-pointer"
                  >
                    {cleaning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Confirm clean up
                  </button>
                  <button
                    type="button"
                    disabled={cleaning}
                    onClick={() => setConfirmOpen(false)}
                    className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-[11px] font-medium text-[#cbd5e1] hover:border-white/20 disabled:opacity-60 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      ) : null}
    </section>
  );
}

export default CropStorageSettingsCard;
