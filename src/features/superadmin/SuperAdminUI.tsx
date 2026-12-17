import React from 'react';

/** Shared surface and control styles for the Super Admin console. */
export const card = 'slotix-panel rounded-2xl border bg-[#13151b]';
export const innerCard =
  'slotix-tile rounded-xl border border-white/[0.08] bg-[#1a1e28] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_0_0_1px_rgba(224,122,95,0.05)]';
export const microLabel =
  'text-[10px] font-semibold uppercase tracking-widest text-[#64748b]';
export const inputClass =
  'w-full rounded-lg border border-white/[0.08] bg-[#090a0d] px-3 py-2 text-sm text-white placeholder:text-[#64748b] outline-none transition-colors focus:border-[#f28c6b]/50';
export const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-[#e07a5f] px-4 py-2 text-xs font-semibold text-[#140c09] transition-colors hover:bg-[#f28c6b] disabled:cursor-not-allowed disabled:opacity-50';
export const ghostBtn =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-white/[0.08] bg-[#1a1e28] px-4 py-2 text-xs font-semibold text-[#cbd5e1] transition-colors hover:border-[#f28c6b]/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-50';

type PillTone = 'mint' | 'rose' | 'amber' | 'slate' | 'blue';

const PILL_TONE: Record<PillTone, string> = {
  mint: 'border-[#f28c6b]/20 bg-[#f28c6b]/10 text-[#f28c6b]',
  rose: 'border-[#f43f5e]/25 bg-[#f43f5e]/10 text-[#f43f5e]',
  amber: 'border-amber-400/25 bg-amber-400/10 text-amber-300',
  slate: 'border-white/[0.08] bg-white/[0.04] text-[#94a3b8]',
  blue: 'border-[#e07a5f]/25 bg-[#e07a5f]/10 text-[#f28c6b]',
};

export function Pill({
  tone = 'mint',
  dot = false,
  children,
}: {
  tone?: PillTone;
  dot?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${PILL_TONE[tone]}`}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function CardHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        {subtitle && <p className="mt-0.5 text-[11px] text-[#64748b]">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function LoadingBlock({ label = 'Loading platform data…' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-2.5 p-4 sm:p-5">
      <div aria-hidden="true" className="slotix-skeleton h-4 w-40 rounded-md" />
      {[0, 1, 2, 3].map((key) => (
        <div key={key} aria-hidden="true" className="slotix-skeleton h-11 w-full rounded-xl" />
      ))}
    </div>
  );
}

export function EmptyBlock({
  title,
  hint,
  icon: Icon,
}: {
  title: string;
  hint?: string;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 p-10 text-center">
      {Icon && <Icon className="h-6 w-6 text-[#526074]" />}
      <p className="text-xs font-medium text-[#94a3b8]">{title}</p>
      {hint && <p className="max-w-sm text-[11px] text-[#526074]">{hint}</p>}
    </div>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className={microLabel}>{label}</span>
      {children}
      {hint && <span className="block text-[10px] text-[#526074]">{hint}</span>}
    </label>
  );
}

/** Formats an integer paise amount as an Indian rupee label. */
export function inr(cents: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format((cents || 0) / 100);
}

export function when(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
