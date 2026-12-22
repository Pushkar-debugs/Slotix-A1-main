import type { LucideIcon } from 'lucide-react';

interface RadarEmptyStateProps {
  title: string;
  subtitle?: string;
  tone?: 'copper' | 'emerald';
  icon?: LucideIcon;
  className?: string;
}

/**
 * Calm "All clear" empty state with faint concentric radar rings.
 * Rings animate transform + opacity only and stay static under reduced motion.
 */
export function RadarEmptyState({
  title,
  subtitle,
  tone = 'copper',
  icon: Icon,
  className = '',
}: RadarEmptyStateProps) {
  const iconColor = tone === 'emerald' ? 'text-emerald-400/85' : 'text-[#f28c6b]';
  const iconBg =
    tone === 'emerald'
      ? 'border-emerald-500/25 bg-emerald-500/10'
      : 'border-[#e07a5f]/30 bg-[#e07a5f]/10';

  return (
    <div
      data-tone={tone}
      className={`slotix-radar-empty flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#262932] bg-[#151820]/60 px-4 py-9 text-center ${className}`}
    >
      <div className="relative mb-1 grid h-16 w-16 place-items-center" aria-hidden="true">
        <span className="slotix-radar-ring" />
        <span className="slotix-radar-ring" />
        <span className="slotix-radar-ring" />
        <span
          className={`relative z-10 grid h-9 w-9 place-items-center rounded-full border ${iconBg} ${iconColor}`}
        >
          {Icon ? <Icon className="h-4 w-4" /> : null}
        </span>
      </div>
      <p className="text-xs font-semibold text-[#cbd5e1]">{title}</p>
      {subtitle && (
        <p className="max-w-sm text-[11px] leading-relaxed text-[#64748b]">{subtitle}</p>
      )}
    </div>
  );
}

export default RadarEmptyState;
