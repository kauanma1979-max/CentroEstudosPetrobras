import React from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Flag,
} from 'lucide-react';
import type {
  AnalysisModuleId,
  Cesgranrio14QuestionAnalysis,
  QuestionStudyEntry,
  StudyStatus,
} from '../../types/cesgranrio14Analysis';
import {
  DEFAULT_STUDY_ENTRY,
  STUDY_STATUS_LABELS,
} from '../../utils/cesgranrio14Formulas';
import { FormulaDisplay } from './FormulaVisuals';

interface QuestionDetailCardProps {
  question: Cesgranrio14QuestionAnalysis;
  studyEntry?: QuestionStudyEntry;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onUpdateStudy: (patch: Partial<QuestionStudyEntry>) => void;
  onNavigateModule?: (moduleId: AnalysisModuleId) => void;
}

const STATUS_OPTIONS: StudyStatus[] = [
  'nao_estudada',
  'em_estudo',
  'revisada',
  'dominada',
  'reaprender',
];

const getStatusColorClass = (status: StudyStatus) => {
  switch (status) {
    case 'dominada':
      return 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)]';
    case 'revisada':
      return 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary-ink)]';
    case 'em_estudo':
      return 'border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] text-[var(--text-primary)]';
    case 'reaprender':
      return 'border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error)]';
    default:
      return 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]';
  }
};

export const QuestionDetailCard: React.FC<QuestionDetailCardProps> = ({
  question,
  studyEntry = DEFAULT_STUDY_ENTRY,
  isExpanded,
  onToggleExpand,
  onUpdateStudy,
  onNavigateModule,
}) => {
  const hasNote = studyEntry.note.trim().length > 0;

  return (
    <article
      id={`cg14-question-${question.number}`}
      className="ui-card overflow-hidden"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={isExpanded}
          className="flex min-w-0 flex-1 items-start gap-3 text-left transition-colors hover:opacity-90"
        >
          <span className="inline-flex h-10 min-w-[46px] shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] font-mono text-xs font-bold text-[var(--brand-secondary)] tabular-nums">
            {question.code}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)]">
              <span className="font-semibold text-[var(--brand-primary-ink)]">
                {question.discipline}
              </span>
              <span aria-hidden="true">·</span>
              <span>{question.thematicCore}</span>
              <span aria-hidden="true">·</span>
              <span>
                {question.hasCalculation ? 'Com cálculo' : 'Conceitual / Interpretação'}
              </span>
              {question.pageRef !== 'Não detalhado na análise original' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{question.pageRef}</span>
                </>
              )}
            </div>
            <h4 className="mt-0.5 text-sm font-semibold leading-snug text-[var(--text-primary)]">
              {question.title}
            </h4>
            {question.reviewAlert && (
              <div className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--status-warning)]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{question.reviewAlert.badge}</span>
              </div>
            )}
          </div>
          <span className="mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)]">
            {isExpanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </span>
        </button>

        {/* Quick Tracker Controls (WCAG touch target aligned) */}
        <div className="flex flex-wrap items-center gap-2 pl-0 sm:pl-2">
          <select
            aria-label={`Estado de estudo da ${question.code}`}
            value={studyEntry.status}
            onChange={(e) =>
              onUpdateStudy({ status: e.target.value as StudyStatus })
            }
            className={`min-h-[38px] max-sm:min-h-[44px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold outline-none focus:ring-2 focus:ring-[var(--brand-primary)] ${getStatusColorClass(
              studyEntry.status
            )}`}
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {STUDY_STATUS_LABELS[opt]}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onUpdateStudy({ difficult: !studyEntry.difficult })}
            aria-pressed={studyEntry.difficult}
            title="Marcar questão como difícil para revisão"
            className={`inline-flex min-h-[38px] max-sm:min-h-[44px] whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              studyEntry.difficult
                ? 'border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Flag className="h-3.5 w-3.5 shrink-0" />
            <span>Difícil</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateStudy({ favorite: !studyEntry.favorite })}
            aria-pressed={studyEntry.favorite}
            title="Favoritar questão"
            className={`inline-flex min-h-[38px] max-sm:min-h-[44px] whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              studyEntry.favorite
                ? 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-amber-950'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5 shrink-0" />
            <span>{studyEntry.favorite ? 'Favorita' : 'Favoritar'}</span>
          </button>
        </div>
      </div>

      {/* Expanded Content — Hairline dividers instead of nested cards */}
      {isExpanded && (
        <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/25">
          {question.reviewAlert && (
            <div className="bg-[var(--status-warning-bg)] px-4 py-3.5 text-xs text-amber-950 sm:px-5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" />
                <div>
                  <div className="font-bold">
                    {question.reviewAlert.badge} — {question.reviewAlert.title}
                  </div>
                  <p className="mt-1 leading-relaxed">
                    {question.reviewAlert.description}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Identificação + Contexto + Conceito */}
          <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] md:grid-cols-2 md:divide-x md:divide-y-0">
            <div className="p-4 sm:px-5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Identificação, Disciplina e Assunto
              </div>
              <dl className="mt-2 space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Questão / Página:</dt>
                  <dd className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                    {question.code} · {question.pageRef}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Disciplina:</dt>
                  <dd className="text-right font-semibold text-[var(--text-primary)]">
                    {question.discipline}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Assunto:</dt>
                  <dd className="text-right font-medium text-[var(--text-primary)]">
                    {question.subject}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Tipo de raciocínio:</dt>
                  <dd className="text-right font-medium text-[var(--brand-primary-ink)]">
                    {question.reasoningLabel}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="space-y-3 p-4 sm:px-5">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Contexto Industrial / Situação Apresentada
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-primary)]">
                  {question.industrialContext || 'Não detalhado na análise original'}
                </p>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Conhecimento Científico / Fórmula Exigida
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {question.scientificConceptOrFormula || 'Não detalhado na análise original'}
                </p>
              </div>
            </div>
          </div>

          {/* Fórmulas renderizadas */}
          {question.formulas.length > 0 && (
            <div className="space-y-2 p-4 sm:px-5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Fórmulas e Demonstração Matemática / Química
              </div>
              <div className="grid grid-cols-1 gap-2">
                {question.formulas.map((f) => (
                  <FormulaDisplay key={f.id} formula={f} />
                ))}
              </div>
            </div>
          )}

          {/* Dados fornecidos & Método passo a passo */}
          <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] md:grid-cols-2 md:divide-x md:divide-y-0">
            <div className="p-4 sm:px-5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Dados Fornecidos na Análise
              </div>
              {question.givenData.length > 0 ? (
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[var(--text-secondary)]">
                  {question.givenData.map((d, idx) => (
                    <li key={idx}>{d}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                  Não detalhado na análise original
                </p>
              )}
            </div>

            <div className="p-4 sm:px-5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Método / Raciocínio Passo a Passo
              </div>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-xs text-[var(--text-secondary)]">
                {question.stepByStepMethod.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
            </div>
          </div>

          {/* Tabelas didáticas associadas (se houver) */}
          {question.tables && question.tables.length > 0 && (
            <div className="space-y-3 p-4 sm:px-5">
              {question.tables.map((tbl, tIdx) => (
                <div
                  key={tIdx}
                  className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                >
                  {tbl.caption && (
                    <div className="border-b border-[var(--border-subtle)] px-3 py-2 text-[11px] font-semibold text-[var(--text-muted)]">
                      {tbl.caption}
                    </div>
                  )}
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[11px] font-semibold text-[var(--text-secondary)]">
                        {tbl.headers.map((h) => (
                          <th key={h} className="px-3 py-2">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {tbl.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-[var(--bg-surface-hover)]">
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={`px-3 py-2 ${
                                cIdx === 0
                                  ? 'font-semibold text-[var(--text-primary)]'
                                  : 'text-[var(--text-secondary)]'
                              }`}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}

          {/* Pontos de memorização */}
          {question.memorizePoints && question.memorizePoints.length > 0 && (
            <div className="p-4 sm:px-5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Memorize
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[var(--text-secondary)]">
                {question.memorizePoints.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Pegadinha / O que a banca avaliou / Estratégia */}
          <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] md:grid-cols-3 md:divide-x md:divide-y-0">
            <div className="bg-[var(--status-warning-bg)]/35 p-4 sm:px-5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-950">
                Pegadinha / Armadilha Comum
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-primary)]">
                {question.commonTrap || 'Não detalhado na análise original'}
              </p>
            </div>

            <div className="p-4 sm:px-5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                O que a Banca Avaliou
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {question.whatBoardAssessed || 'Não detalhado na análise original'}
              </p>
            </div>

            <div className="p-4 sm:px-5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Estratégia de Estudo
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {question.recommendedStudyStrategy || 'Não detalhado na análise original'}
              </p>
            </div>
          </div>

          {question.deducedOptionNote && (
            <div className="bg-[var(--bg-surface)] px-4 py-2.5 text-xs text-[var(--text-secondary)] sm:px-5">
              <strong className="text-[var(--text-primary)]">
                Gabarito oficial e resultado demonstrado:
              </strong>{' '}
              {question.deducedOptionNote}
            </div>
          )}

          {/* Anotações pessoais + Navegação para módulo */}
          <div className="p-4 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={`note-${question.number}`}
                className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]"
              >
                Suas Anotações e Diagnóstico Pessoal{' '}
                {hasNote ? '· salvo automaticamente' : ''}
              </label>
              {onNavigateModule && (
                <button
                  type="button"
                  onClick={() => onNavigateModule(question.linkedModule)}
                  className="inline-flex min-h-[32px] items-center gap-1 whitespace-nowrap text-xs font-semibold text-[var(--brand-primary-ink)] hover:underline"
                >
                  Abrir módulo temático
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <textarea
              id={`note-${question.number}`}
              rows={2}
              value={studyEntry.note}
              onChange={(e) => onUpdateStudy({ note: e.target.value })}
              placeholder="Registre aqui dúvidas, fórmulas para revisar ou pontos de atenção sobre esta questão..."
              className="ui-textarea mt-1.5 text-xs"
            />
          </div>
        </div>
      )}
    </article>
  );
};
