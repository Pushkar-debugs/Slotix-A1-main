import React from 'react';

type IconComponent = React.ComponentType<{ className?: string }>;

/**
 * Slotix Ecosystem brand mark — car + location-pin + radial scanner artwork.
 * Falls back to a compact copper monogram if the image cannot load.
 */
export function SlotixLogo({ className = 'w-8 h-8' }: { className?: string }) {
  const [failed, setFailed] = React.useState(false);
  if (!failed) {
    return (
      <span className={`slotix-logo-squircle ${className}`}>
        <img
          src="/slotix-logo.jpg"
          alt="Slotix Ecosystem logo"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
          draggable={false}
        />
      </span>
    );
  }
  return (
    <span className={`slotix-logo-squircle ${className}`}>
      <svg
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-full"
        aria-label="Slotix Ecosystem logo"
      >
        <rect x="0" y="0" width="36" height="36" fill="#13151B" />
        <path d="M12.5 25V11H19.4C22.4 11 24.4 12.8 24.4 15.6C24.4 18.4 22.4 20.2 19.4 20.2H16V25H12.5Z" fill="#E07A5F" />
        <path d="M16 14.1V17.1H19.1C20.3 17.1 21 16.5 21 15.6C21 14.7 20.3 14.1 19.1 14.1H16Z" fill="#090A0D" />
        <rect x="22" y="22.2" width="4.5" height="2.8" rx="1.4" fill="#f28c6b" />
      </svg>
    </span>
  );
}

interface SurfaceCardProps extends React.HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
  interactive?: boolean;
}

export function SurfaceCard({
  elevated = false,
  interactive = false,
  className = '',
  children,
  ...rest
}: SurfaceCardProps) {
  return (
    <div
      className={`relative rounded-2xl border border-[rgba(255,255,255,0.08)] ${
        elevated ? 'bg-[#1a1e28]' : 'bg-[#13151b]'
      } shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_16px_40px_-24px_rgba(0,0,0,0.9),0_0_0_1px_rgba(224,122,95,0.05)] ${
        interactive ? 'slotix-lift hover:bg-[#1a1e28]' : ''
      } ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

interface ActionButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}

export function ActionButton({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...rest
}: ActionButtonProps) {
  const sizeClasses =
    size === 'sm'
      ? 'px-3 py-2 text-xs rounded-lg min-h-[36px]'
      : 'px-4 py-2.5 text-xs rounded-xl min-h-[40px]';

  const variantClasses = {
    primary:
      'bg-[#e07a5f] hover:bg-[#f28c6b] text-[#140c09] font-semibold disabled:bg-[#1a1e28] disabled:text-[#64748b]',
    secondary:
      'bg-[#1a1e28] hover:bg-[#202430] hover:border-white/[0.13] text-[#f8fafc] border border-[#262932] font-semibold disabled:opacity-50',
    ghost:
      'bg-transparent hover:bg-[#1a1e28] text-[#94a3b8] hover:text-[#f8fafc] font-medium disabled:opacity-50',
    danger:
      'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 font-semibold disabled:opacity-50',
  }[variant];

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 slotix-transition slotix-press cursor-pointer disabled:cursor-not-allowed ${sizeClasses} ${variantClasses} ${className}`}
      {...rest}
    />
  );
}

interface StatTileProps {
  label: string;
  value: React.ReactNode;
  sublabel?: string;
  accent?: 'default' | 'turquoise' | 'amber' | 'rose';
}

export function StatTile({ label, value, sublabel, accent = 'default' }: StatTileProps) {
  const valueColor = {
    default: 'text-[#f8fafc]',
    turquoise: 'slotix-text-gradient',
    amber: 'text-amber-400',
    rose: 'text-rose-400',
  }[accent];

  return (
    <SurfaceCard className="slotix-panel slotix-lift p-4">
      <div className="text-xs text-[#94a3b8]">{label}</div>
      <div className={`font-mono text-2xl font-bold mt-1.5 tabular-nums ${valueColor}`}>
        {typeof value === 'number' ? <AnimatedNumber value={value} /> : value}
      </div>
      {sublabel && <div className="text-[11px] text-[#94a3b8] mt-1 tabular-nums">{sublabel}</div>}
    </SurfaceCard>
  );
}

interface SectionHeaderProps {
  /** Optional: the workspace page already renders the primary <h1>. */
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
}

export function SectionHeader({ title, subtitle, action }: SectionHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        {title && (
          <h2 className="flex items-center gap-2.5 text-xl lg:text-2xl font-bold text-[#f8fafc]">
            <span
              aria-hidden="true"
              className="h-5 w-1 rounded-full bg-[linear-gradient(180deg,#e07a5f,#f28c6b)] shadow-[0_0_12px_rgba(224,122,95,0.6)]"
            />
            <span className="truncate">{title}</span>
          </h2>
        )}
        {subtitle && <p className="text-xs text-[#94a3b8] mt-1">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`slotix-skeleton rounded-xl ${className}`} />;
}

/** Layout-matched dashboard ghost: hero band, KPI row and two content panels. */
export function DashboardSkeleton({ className = '' }: { className?: string }) {
  return (
    <div
      role="status"
      aria-label="Loading dashboard data"
      className={`space-y-4 sm:space-y-5 ${className}`}
    >
      <SkeletonBlock className="h-[148px] w-full rounded-2xl" />
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {[0, 1, 2, 3].map((key) => (
          <SkeletonBlock key={key} className="h-[118px] rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-3.5 lg:grid-cols-3">
        <SkeletonBlock className="h-[230px] rounded-2xl lg:col-span-2" />
        <SkeletonBlock className="h-[230px] rounded-2xl" />
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Premium dashboard primitives
   -------------------------------------------------------------------------- */

export type MetricAccent = 'turquoise' | 'emerald' | 'cyan' | 'amber' | 'rose' | 'violet';

const ACCENT_HEX: Record<MetricAccent, string> = {
  turquoise: '#e07a5f',
  emerald: '#e07a5f',
  cyan: '#f28c6b',
  amber: '#fbbf24',
  rose: '#fb7185',
  violet: '#f28c6b',
};

/**
 * Counts a number up from 0 when it mounts, or from the previous value when it
 * changes. The target width is reserved so digits never push the layout.
 * Honours reduced-motion by jumping straight to the target value.
 */
export function AnimatedNumber({
  value,
  format = (n) => Math.round(n).toLocaleString('en-IN'),
  duration = 500,
  className = '',
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  className?: string;
}) {
  const target = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = React.useState(0);
  const displayRef = React.useRef(0);
  const mountedRef = React.useRef(false);

  React.useEffect(() => {
    const from = mountedRef.current ? displayRef.current : 0;
    mountedRef.current = true;
    const reduce =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduce || from === target) {
      displayRef.current = target;
      setDisplay(target);
      return;
    }

    let frame = 0;
    const startedAt = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / Math.max(1, duration));
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = from + (target - from) * eased;
      displayRef.current = next;
      setDisplay(next);
      if (progress < 1) {
        frame = requestAnimationFrame(step);
      } else {
        displayRef.current = target;
        setDisplay(target);
      }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);

  const finalText = format(target);
  return (
    <span
      className={`inline-grid align-baseline tabular-nums ${className}`}
      style={{ gridTemplateColumns: '1fr' }}
    >
      <span className="invisible col-start-1 row-start-1">{finalText}</span>
      <span className="col-start-1 row-start-1" aria-hidden="true">
        {format(display)}
      </span>
    </span>
  );
}

/* --------------------------------------------------------------------------
   Rich card visuals — crisp SVG gauges, segmented bars, equalizer meters,
   radar pins, copper trend sparklines and pulse waveforms. No chart library.
   -------------------------------------------------------------------------- */

export function RadialGauge({
  value,
  size = 64,
  stroke = 7,
  tone = '#e07a5f',
  label,
  className = '',
}: {
  value: number;
  size?: number;
  stroke?: number;
  tone?: string;
  label?: React.ReactNode;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const id = React.useId();
  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${Math.round(pct)} percent`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={tone} />
            <stop offset="100%" stopColor="#f28c6b" />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.07)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - pct / 100)}
          style={{
            transition: 'stroke-dashoffset 700ms cubic-bezier(0.22,1,0.36,1)',
            filter: 'drop-shadow(0 0 4px rgba(224,122,95,0.55))',
          }}
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center">
        {label ?? (
          <span className="font-mono text-[11px] font-bold text-[#f8fafc] tabular-nums">
            {Math.round(pct)}%
          </span>
        )}
      </span>
    </div>
  );
}

export function SegmentedBar({
  value,
  segments = 14,
  tone = '#e07a5f',
  className = '',
}: {
  value: number;
  segments?: number;
  tone?: string;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const filled = Math.round((pct / 100) * segments);
  return (
    <div
      className={`flex h-2 items-center gap-[3px] ${className}`}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {Array.from({ length: segments }, (_, index) => (
        <span
          key={index}
          className="h-full flex-1 rounded-[2px] transition-all duration-500"
          style={{
            background:
              index < filled
                ? `linear-gradient(180deg, #f28c6b, ${tone})`
                : 'rgba(255,255,255,0.08)',
            boxShadow: index < filled ? '0 0 6px rgba(224,122,95,0.35)' : 'none',
          }}
        />
      ))}
    </div>
  );
}

export function EqualizerBars({
  values,
  tone = '#e07a5f',
  className = '',
}: {
  values: number[];
  tone?: string;
  className?: string;
}) {
  const bars = values.length > 0 ? values : [0];
  const max = Math.max(...bars, 1);
  return (
    <div className={`flex h-7 w-full items-end gap-1 ${className}`} aria-hidden="true">
      {bars.map((raw, index) => {
        const height = Math.max(14, Math.round((raw / max) * 100));
        return (
          <span
            key={index}
            className="relative h-full flex-1 overflow-hidden rounded-[2px] bg-white/[0.07]"
          >
            <span
              className="absolute inset-x-0 bottom-0 rounded-[2px] transition-all duration-500"
              style={{
                height: `${height}%`,
                background: `linear-gradient(180deg, #f28c6b, ${tone})`,
                boxShadow: '0 0 8px rgba(224,122,95,0.35)',
              }}
            />
          </span>
        );
      })}
    </div>
  );
}

export function LocationRadar({
  active = true,
  className = 'h-11 w-11',
}: {
  active?: boolean;
  className?: string;
}) {
  const color = active ? '#f28c6b' : '#64748b';
  return (
    <svg viewBox="0 0 48 48" className={`shrink-0 ${className}`} aria-hidden="true">
      <circle cx="24" cy="24" r="21" fill="none" stroke="rgba(255,255,255,0.08)" />
      <circle cx="24" cy="24" r="14" fill="none" stroke="rgba(255,255,255,0.07)" />
      <circle cx="24" cy="24" r="7" fill="none" stroke="rgba(224,122,95,0.3)" />
      <line x1="24" y1="3" x2="24" y2="45" stroke="rgba(255,255,255,0.05)" />
      <line x1="3" y1="24" x2="45" y2="24" stroke="rgba(255,255,255,0.05)" />
      <path d="M24 24 L38 12 A19 19 0 0 1 43 24 Z" fill="rgba(224,122,95,0.16)" />
      <circle cx="24" cy="24" r="3" fill={color} />
      <circle cx="24" cy="24" r="8" fill="none" stroke={color} strokeOpacity="0.35" strokeDasharray="2 3" />
    </svg>
  );
}

export function TrendSparkline({
  values,
  tone = '#e07a5f',
  className = 'h-9 w-full',
}: {
  values: number[];
  tone?: string;
  className?: string;
}) {
  const safe = values.map((value) => (Number.isFinite(value) ? value : 0));
  const points = safe.length > 1 ? safe : [0, ...safe, 0];
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const step = 100 / (points.length - 1);
  const coords = points.map((value, index) => ({
    x: index * step,
    y: 29 - ((value - min) / span) * 21,
  }));
  const line = coords
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)},${point.y.toFixed(2)}`)
    .join(' ');
  const area = `${line} L100,32 L0,32 Z`;
  const id = React.useId();
  const last = coords[coords.length - 1];
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={tone} stopOpacity="0.34" />
          <stop offset="100%" stopColor={tone} stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-line`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={tone} stopOpacity="0.6" />
          <stop offset="100%" stopColor="#f28c6b" />
        </linearGradient>
        <filter id={`${id}-glow`} x="-20%" y="-60%" width="140%" height="220%">
          <feGaussianBlur stdDeviation="1" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {[8, 16, 24].map((y) => (
        <line key={y} x1="0" y1={y} x2="100" y2={y} stroke="rgba(255,255,255,0.06)" strokeWidth="0.4" />
      ))}
      <path d={area} fill={`url(#${id}-fill)`} />
      <path
        d={line}
        fill="none"
        stroke={`url(#${id}-line)`}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        filter={`url(#${id}-glow)`}
      />
      <circle cx={last.x} cy={last.y} r="1.6" fill="#f28c6b" stroke="#13151b" strokeWidth="0.5" />
    </svg>
  );
}

export function PulseWave({
  active = true,
  tone = '#e07a5f',
  className = 'h-8 w-full',
}: {
  active?: boolean;
  tone?: string;
  className?: string;
}) {
  const id = React.useId();
  const path =
    'M0,16 L18,16 L23,10 L28,22 L33,4 L38,26 L43,16 L58,16 L63,12 L67,20 L71,8 L75,21 L79,16 L100,16';
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={tone} stopOpacity="0.2" />
          <stop offset="50%" stopColor="#f28c6b" />
          <stop offset="100%" stopColor={tone} stopOpacity="0.4" />
        </linearGradient>
      </defs>
      {[8, 16, 24].map((y) => (
        <line key={y} x1="0" y1={y} x2="100" y2={y} stroke="rgba(255,255,255,0.05)" strokeWidth="0.4" />
      ))}
      <path
        d={path}
        fill="none"
        stroke={active ? `url(#${id})` : 'rgba(148,163,184,0.4)'}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        style={active ? { filter: `drop-shadow(0 0 3px ${tone})` } : undefined}
      />
      {active && <circle cx="33" cy="4" r="1.5" fill="#f28c6b" />}
    </svg>
  );
}

interface MetricCardProps {
  label: string;
  icon?: IconComponent;
  value?: React.ReactNode;
  numericValue?: number;
  formatValue?: (n: number) => string;
  /** When set, the value counts up with this Intl number format. */
  numberFormat?: Intl.NumberFormatOptions;
  sublabel?: React.ReactNode;
  footer?: React.ReactNode;
  accent?: MetricAccent;
  className?: string;
  /** Visual placed next to the value (radial gauge, pulse, ring). */
  aside?: React.ReactNode;
  /** Smooth copper trend sparkline drawn from real data series. */
  trend?: number[];
  /** 0-100 segmented capacity bar. */
  progress?: number;
  /** Extra custom visual element (equalizer, radar, waveform). */
  visual?: React.ReactNode;
}

/** Glass KPI tile with an optional count-up value and accent hairline. */
export function MetricCard({
  label,
  icon: Icon,
  value,
  numericValue,
  formatValue,
  numberFormat,
  sublabel,
  footer,
  accent = 'turquoise',
  className = '',
  aside,
  trend,
  progress,
  visual,
}: MetricCardProps) {
  const accentHex = ACCENT_HEX[accent];
  const formatKey = numberFormat ? JSON.stringify(numberFormat) : '';
  const numberFormatter = React.useMemo(() => {
    if (!numberFormat) return undefined;
    const formatter = new Intl.NumberFormat('en-IN', numberFormat);
    return (n: number) => formatter.format(n);
    // The serialized format key keeps identity stable across inline literals.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formatKey]);
  return (
    <SurfaceCard
      className={`slotix-kpi slotix-lift p-4 sm:p-[1.1rem] ${className}`}
      style={
        {
          '--kpi-accent': accentHex,
          '--kpi-glow': `color-mix(in srgb, ${accentHex} 20%, transparent)`,
        } as React.CSSProperties
      }
    >
      <div className="relative z-10 flex items-start justify-between gap-3">
        <div className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-[#94a3b8] leading-tight">
          {label}
        </div>
        {Icon && (
          <span className="slotix-kpi-icon shrink-0">
            <Icon className="w-4 h-4" />
          </span>
        )}
      </div>
      <div className="relative z-10 mt-2.5 flex items-end justify-between gap-3">
        <div className="font-mono text-[26px] leading-none font-bold text-[#f8fafc] slotix-stat-value">
          {numericValue !== undefined ? (
            <AnimatedNumber
              value={numericValue}
              format={formatValue ?? numberFormatter}
            />
          ) : (
            value
          )}
        </div>
        {aside && <div className="shrink-0">{aside}</div>}
      </div>
      {sublabel && (
        <div className="relative z-10 mt-2 text-[11px] text-[#94a3b8] leading-snug">{sublabel}</div>
      )}
      {trend && trend.length > 0 && (
        <div className="relative z-10 mt-2">
          <TrendSparkline values={trend} tone={accentHex} className="h-9 w-full" />
        </div>
      )}
      {progress !== undefined && (
        <div className="relative z-10 mt-2.5">
          <SegmentedBar value={progress} tone={accentHex} />
        </div>
      )}
      {visual && <div className="relative z-10 mt-2.5">{visual}</div>}
      {footer && <div className="relative z-10 mt-2.5">{footer}</div>}
    </SurfaceCard>
  );
}

/** Titled content panel used across the dashboards. */
export function PanelCard({
  title,
  subtitle,
  icon: Icon,
  action,
  children,
  className = '',
  bodyClassName = '',
}: {
  title?: string;
  subtitle?: string;
  icon?: IconComponent;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <SurfaceCard className={`slotix-panel p-5 ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            {title && (
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#f8fafc]">
                {Icon && <Icon className="w-4 h-4 text-[#e07a5f] shrink-0" />}
                <span className="truncate">{title}</span>
              </h3>
            )}
            {subtitle && <p className="text-[11px] text-[#94a3b8] mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </SurfaceCard>
  );
}

export function UsageMeter({
  label,
  value,
  total,
  tone = 'turquoise',
  hint,
}: {
  label: string;
  value: number;
  total: number;
  tone?: 'turquoise' | 'emerald' | 'amber' | 'rose';
  hint?: React.ReactNode;
}) {
  const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((value / total) * 100))) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-[11px]">
        <span className="text-[#cbd5e1] truncate">{label}</span>
        <span className="font-mono text-[#f8fafc] tabular-nums shrink-0">{pct}%</span>
      </div>
      <div
        className="slotix-meter"
        role="progressbar"
        aria-label={label}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span style={{ width: `${pct}%` }} data-tone={tone} />
      </div>
      {hint && <div className="text-[10.5px] text-[#64748b] tabular-nums">{hint}</div>}
    </div>
  );
}

export function StatusPill({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: 'neutral' | 'accent' | 'emerald' | 'amber' | 'rose';
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={`slotix-chip ${className}`} data-tone={tone === 'neutral' ? undefined : tone}>
      {children}
    </span>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  message,
  action,
  className = '',
}: {
  icon?: IconComponent;
  title: string;
  message?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#262932] bg-[#151820]/60 px-4 py-8 text-center ${className}`}
    >
      {Icon && <Icon className="w-5 h-5 text-[#526074]" />}
      <p className="text-xs font-semibold text-[#cbd5e1]">{title}</p>
      {message && <p className="max-w-sm text-[11px] text-[#64748b] leading-relaxed">{message}</p>}
      {action}
    </div>
  );
}

/** Lightweight SVG trend line for KPI cards (no chart library needed). */
export function Sparkline({
  values,
  tone = '#e07a5f',
  className = 'h-8 w-full',
}: {
  values: number[];
  tone?: string;
  className?: string;
}) {
  const points = values.length > 1 ? values : [0, ...values];
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const step = 100 / (points.length - 1);
  const path = points
    .map((value, index) => {
      const x = index * step;
      const y = 30 - ((value - min) / span) * 26;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');
  const area = `${path} L100,32 L0,32 Z`;
  const id = React.useId();
  return (
    <svg
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={tone} stopOpacity="0.35" />
          <stop offset="100%" stopColor={tone} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={path} fill="none" stroke={tone} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Dark, rounded tooltip body shared by every Recharts panel. */
export function ChartTooltip({
  active,
  payload,
  label,
  valueFormatter,
  labelFormatter,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{
    name?: string | number;
    value?: number | string;
    color?: string;
    dataKey?: string | number;
  }>;
  label?: string | number;
  valueFormatter?: (value: number, name: string) => string;
  labelFormatter?: (label: string | number) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="slotix-recharts-tip">
      {label !== undefined && (
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#94a3b8]">
          {labelFormatter ? labelFormatter(label) : String(label)}
        </div>
      )}
      <div className="space-y-0.5">
        {payload.map((entry, index) => {
          const name = String(entry.name ?? entry.dataKey ?? '');
          const numeric = typeof entry.value === 'number' ? entry.value : Number(entry.value ?? 0);
          return (
            <div key={`${name}-${index}`} className="flex items-center gap-2 tabular-nums">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#e07a5f' }}
              />
              <span className="text-[#94a3b8]">{name}</span>
              <span className="ml-auto font-mono font-semibold text-[#f8fafc]">
                {valueFormatter ? valueFormatter(numeric, name) : numeric.toLocaleString('en-IN')}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Shared Recharts axis styling so every chart matches the dark theme. */
export const chartAxisProps = {
  stroke: '#526074',
  tick: { fill: '#94a3b8', fontSize: 10 },
  tickLine: false,
  axisLine: { stroke: '#262932' },
} as const;

/** Compact metric used inside panels (label, value, hint). */
export function MiniStat({
  label,
  value,
  hint,
  tone = 'default',
  icon: Icon,
  progress,
  visual,
  formatValue,
  duration,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: 'default' | 'emerald' | 'amber' | 'rose' | 'accent';
  icon?: IconComponent;
  progress?: number;
  visual?: React.ReactNode;
  formatValue?: (n: number) => string;
  duration?: number;
}) {
  const toneClass = {
    default: 'text-[#f8fafc]',
    emerald: 'text-[#f28c6b]',
    amber: 'text-amber-300',
    rose: 'text-rose-400',
    accent: 'text-[#e07a5f]',
  }[tone];
  return (
    <div className="slotix-mini relative overflow-hidden rounded-xl border border-white/[0.08] px-3 py-2.5">
      <div className="relative z-10 flex items-center justify-between gap-1.5">
        <div className="truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-[#64748b]">
          {label}
        </div>
        {Icon && (
          <span className="slotix-mini-icon shrink-0">
            <Icon className="w-3 h-3" />
          </span>
        )}
      </div>
      <div className={`relative z-10 mt-1 font-mono text-base font-bold tabular-nums ${toneClass}`}>
        {typeof value === 'number' ? (
          <AnimatedNumber value={value} format={formatValue} duration={duration} />
        ) : (
          value
        )}
      </div>
      {hint && (
        <div className="relative z-10 mt-0.5 text-[10px] text-[#64748b] tabular-nums">{hint}</div>
      )}
      {progress !== undefined && (
        <div className="relative z-10 mt-1.5">
          <SegmentedBar value={progress} segments={10} />
        </div>
      )}
      {visual && <div className="relative z-10 mt-1.5">{visual}</div>}
    </div>
  );
}
