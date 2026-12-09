import React from 'react';
import { ArrowRight } from 'lucide-react';

export type MetricCardTone =
  | 'hero'
  | 'pastel-blue'
  | 'pastel-green'
  | 'pastel-amber'
  | 'pastel-lilac'
  | 'neutral';

interface DashboardMetricCardProps {
  label: string;
  value: React.ReactNode;
  subtitle?: React.ReactNode;
  tone?: MetricCardTone;
  icon?: React.ComponentType<{ className?: string }>;
  actionLabel?: string;
  onClick?: () => void;
  className?: string;
}

const TONE_MAP: Record<
  MetricCardTone,
  {
    container: string;
    label: string;
    value: string;
    subtitle: string;
    iconWrap: string;
    action: string;
  }
> = {
  hero: {
    container:
      'border-transparent bg-gradient-to-br from-[#2563EB] via-[#5156E8] to-[#7156E8] text-white shadow-[var(--shadow-sm)]',
    label: 'text-white/85',
    value: 'text-white',
    subtitle: 'text-white/80',
    iconWrap: 'bg-white/15 text-white',
    action:
      'inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-white/25',
  },
  'pastel-blue': {
    container: 'border-[#DCEAFE] bg-[#F2F7FF]',
    label: 'text-[#3B4A68]',
    value: 'text-[#141726]',
    subtitle: 'text-[#5A6680]',
    iconWrap: 'bg-[#DBEAFE] text-[#1D4ED8]',
    action: 'inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8]',
  },
  'pastel-green': {
    container: 'border-[#D1F5DF] bg-[#F1FBF4]',
    label: 'text-[#2B533C]',
    value: 'text-[#141726]',
    subtitle: 'text-[#4D6E59]',
    iconWrap: 'bg-[#BBF7D0] text-[#15803D]',
    action: 'inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]',
  },
  'pastel-amber': {
    container: 'border-[#FDE8B4] bg-[#FFFBEB]',
    label: 'text-[#6D4C12]',
    value: 'text-[#141726]',
    subtitle: 'text-[#7C602D]',
    iconWrap: 'bg-[#FEF3C7] text-[#B45309]',
    action: 'inline-flex items-center gap-1 text-xs font-semibold text-[#B45309]',
  },
  'pastel-lilac': {
    container: 'border-[#E6DDFF] bg-[#F6F3FF]',
    label: 'text-[#4C3B8B]',
    value: 'text-[#141726]',
    subtitle: 'text-[#645792]',
    iconWrap: 'bg-[#E9E2FF] text-[#5B43D6]',
    action: 'inline-flex items-center gap-1 text-xs font-semibold text-[#5B43D6]',
  },
  neutral: {
    container: 'border-[var(--border-subtle)] bg-[var(--bg-surface)]',
    label: 'text-[var(--text-muted)]',
    value: 'text-[var(--text-primary)]',
    subtitle: 'text-[var(--text-muted)]',
    iconWrap: 'bg-[var(--bg-surface-subtle)] text-[var(--brand-primary-ink)]',
    action:
      'inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-primary-ink)]',
  },
};

export const DashboardMetricCard: React.FC<DashboardMetricCardProps> = ({
  label,
  value,
  subtitle,
  tone = 'neutral',
  icon: Icon,
  actionLabel,
  onClick,
  className = '',
}) => {
  const styles = TONE_MAP[tone];
  const interactive = Boolean(onClick);

  const inner = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className={`text-xs font-semibold ${styles.label}`}>{label}</span>
        {Icon && (
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${styles.iconWrap}`}
            aria-hidden="true"
          >
            <Icon className="h-3.5 w-3.5" />
          </span>
        )}
      </div>

      <div
        className={`mt-2.5 font-mono text-2xl font-bold tracking-tight tabular-nums sm:text-[26px] ${styles.value}`}
      >
        {value}
      </div>

      <div className="mt-2 flex items-end justify-between gap-2">
        {subtitle && (
          <div className={`text-xs leading-snug ${styles.subtitle}`}>
            {subtitle}
          </div>
        )}
        {actionLabel && (
          <span className={`${styles.action} shrink-0`}>
            <span>{actionLabel}</span>
            <ArrowRight className="h-3 w-3" />
          </span>
        )}
      </div>
    </>
  );

  if (interactive) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`flex h-full flex-col justify-between rounded-2xl border p-5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[var(--shadow-sm)] ${styles.container} ${className}`}
      >
        {inner}
      </button>
    );
  }

  return (
    <div
      className={`flex h-full flex-col justify-between rounded-2xl border p-5 ${styles.container} ${className}`}
    >
      {inner}
    </div>
  );
};
