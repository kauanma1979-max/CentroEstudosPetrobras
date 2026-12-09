import React from 'react';

export type PastelPaletteKey =
  | 'blue'
  | 'green'
  | 'yellow'
  | 'pink'
  | 'lilac'
  | 'cyan';

const PASTEL_BANNER_STYLES: Record<
  PastelPaletteKey,
  { bg: string; tagBg: string; ink: string }
> = {
  blue: {
    bg: 'bg-[#A9C9FA]',
    tagBg: 'bg-white/65 text-[#172554]',
    ink: 'text-[#172554]',
  },
  green: {
    bg: 'bg-[#A9D8B5]',
    tagBg: 'bg-white/65 text-[#14532D]',
    ink: 'text-[#14532D]',
  },
  yellow: {
    bg: 'bg-[#F5EA9B]',
    tagBg: 'bg-white/70 text-[#422006]',
    ink: 'text-[#422006]',
  },
  pink: {
    bg: 'bg-[#F2B9DB]',
    tagBg: 'bg-white/65 text-[#500724]',
    ink: 'text-[#500724]',
  },
  lilac: {
    bg: 'bg-[#D6C5FA]',
    tagBg: 'bg-white/65 text-[#2E1065]',
    ink: 'text-[#2E1065]',
  },
  cyan: {
    bg: 'bg-[#A7E2E5]',
    tagBg: 'bg-white/65 text-[#164E63]',
    ink: 'text-[#164E63]',
  },
};

export const PASTEL_SEQUENCE: PastelPaletteKey[] = [
  'cyan',
  'blue',
  'yellow',
  'lilac',
  'pink',
  'green',
];

interface ExamCardProps {
  bannerTitle: string;
  categoryTag: string;
  secondaryTag?: string;
  pastel: PastelPaletteKey;
  title: string;
  subtitle: string;
  metaLine: string;
  statusIndicator?: React.ReactNode;
  progressCurrent?: number;
  progressTotal?: number;
  progressLabel?: string;
  progressColor?: 'violet' | 'green';
  notices?: React.ReactNode;
  extraStats?: React.ReactNode;
  footer: React.ReactNode;
}

export const ExamCard: React.FC<ExamCardProps> = ({
  bannerTitle,
  categoryTag,
  secondaryTag,
  pastel,
  title,
  subtitle,
  metaLine,
  statusIndicator,
  progressCurrent = 0,
  progressTotal = 0,
  progressLabel,
  progressColor = 'green',
  notices,
  extraStats,
  footer,
}) => {
  const tone = PASTEL_BANNER_STYLES[pastel];
  const pct =
    progressTotal > 0
      ? Math.min(100, Math.round((progressCurrent / progressTotal) * 100))
      : 0;

  return (
    <article className="ui-card flex flex-col justify-between p-4 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[var(--shadow-sm)] sm:p-5">
      <div>
        {/* MindMarket Pastel Visual Banner */}
        <div
          className={`relative flex min-h-[112px] flex-col items-center justify-center rounded-xl px-4 py-5 text-center ${tone.bg}`}
        >
          <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold tracking-wide uppercase ${tone.tagBg}`}
            >
              {categoryTag}
            </span>
            {secondaryTag && (
              <span
                className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${tone.tagBg}`}
              >
                {secondaryTag}
              </span>
            )}
          </div>

          <div
            className={`mt-2 font-display text-lg font-extrabold tracking-tight uppercase sm:text-xl ${tone.ink}`}
          >
            {bannerTitle}
          </div>
        </div>

        {/* Title, Subtitle & Clean Inline Metadata */}
        <div className="mt-4 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-medium text-[var(--text-muted)]">
              {metaLine}
            </span>
            {statusIndicator}
          </div>

          <h2 className="font-display text-base font-bold leading-snug text-[var(--text-primary)]">
            {title}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">{subtitle}</p>
        </div>

        {/* Discrete MindMarket Progress Bar */}
        {progressTotal > 0 && (
          <div className="mt-3.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--text-muted)]">
              <span>{progressLabel || 'Progresso'}</span>
              <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                {progressCurrent}/{progressTotal}
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-subtle)]">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  progressColor === 'violet'
                    ? 'bg-[var(--brand-primary)]'
                    : 'bg-[#22C55E]'
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        {notices && <div className="mt-3 space-y-1.5">{notices}</div>}
        {extraStats && <div className="mt-3">{extraStats}</div>}
      </div>

      {/* Footer Actions */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3.5">
        {footer}
      </div>
    </article>
  );
};
