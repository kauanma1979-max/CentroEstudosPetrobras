import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart2,
  Clock,
  Eye,
  Minus,
  Play,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { QuestionRecord } from '../../types/exam';
import type {
  ConsolidatedDisciplinePerformance,
  SimuladoAttemptRecord,
  SimuladoExamCatalogItem,
} from '../../types/simulado';
import {
  buildConsolidatedDisciplinePerformance,
  buildExamAttemptComparison,
  formatDurationSeconds,
  getExamAccuracyValue,
} from '../../utils/simuladoEngine';

interface SimuladoHistorySectionProps {
  attempts: SimuladoAttemptRecord[];
  catalog: SimuladoExamCatalogItem[];
  allQuestions: QuestionRecord[];
  onResumeAttempt: (attemptId: string) => void;
  onViewReport: (attemptId: string) => void;
  onDeleteAttempt: (attemptId: string) => void;
  onInspectQuestions: (
    title: string,
    subtitle: string,
    list: QuestionRecord[]
  ) => void;
}

export const SimuladoHistorySection: React.FC<SimuladoHistorySectionProps> = ({
  attempts,
  catalog,
  allQuestions,
  onResumeAttempt,
  onViewReport,
  onDeleteAttempt,
  onInspectQuestions,
}) => {
  const [selectedComparisonExamKey, setSelectedComparisonExamKey] =
    useState<string>('');
  const [expandedDiscipline, setExpandedDiscipline] = useState<string | null>(
    null
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const visibleAttempts = useMemo(
    () => attempts.filter((a) => a.status !== 'abandoned'),
    [attempts]
  );

  const qMap = useMemo(
    () => new Map(allQuestions.map((q) => [q.id, q])),
    [allQuestions]
  );

  const orderedAttempts = useMemo(() => {
    const attemptNumberMap = new Map<string, number>();
    const perExamCounter = new Map<string, number>();
    const chronological = [...visibleAttempts].sort((a, b) =>
      a.startedAt.localeCompare(b.startedAt)
    );
    for (const att of chronological) {
      const nextNum = (perExamCounter.get(att.examKey) || 0) + 1;
      perExamCounter.set(att.examKey, nextNum);
      attemptNumberMap.set(att.attemptId, nextNum);
    }

    return [...visibleAttempts]
      .sort((a, b) =>
        (b.updatedAt || b.startedAt).localeCompare(a.updatedAt || a.startedAt)
      )
      .map((att) => ({
        attempt: att,
        attemptNumber: attemptNumberMap.get(att.attemptId) || 1,
      }));
  }, [visibleAttempts]);

  const comparableExams = useMemo(
    () => catalog.filter((ex) => ex.completedAttempts.length >= 2),
    [catalog]
  );

  const activeComparisonExamKey = useMemo(() => {
    if (
      selectedComparisonExamKey &&
      comparableExams.some((ex) => ex.examKey === selectedComparisonExamKey)
    ) {
      return selectedComparisonExamKey;
    }
    return comparableExams[0]?.examKey || '';
  }, [comparableExams, selectedComparisonExamKey]);

  const comparison = useMemo(
    () =>
      activeComparisonExamKey
        ? buildExamAttemptComparison(visibleAttempts, activeComparisonExamKey)
        : null,
    [visibleAttempts, activeComparisonExamKey]
  );

  const consolidatedDisciplines = useMemo(
    () => buildConsolidatedDisciplinePerformance(visibleAttempts),
    [visibleAttempts]
  );

  const resolveQuestionsByIds = (ids: string[]) =>
    ids.map((id) => qMap.get(id)).filter((q): q is QuestionRecord => Boolean(q));

  const renderStatusIndicator = (status: SimuladoAttemptRecord['status']) => {
    if (status === 'in_progress') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-primary-ink)]">
          <span className="h-2 w-2 rounded-full bg-[var(--brand-primary)]" />
          Em andamento
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--status-success)]">
        <span className="h-2 w-2 rounded-full bg-[var(--status-success)]" />
        Concluída
      </span>
    );
  };

  if (visibleAttempts.length === 0) {
    return (
      <section className="ui-card border-dashed p-8 text-center">
        <h2 className="ui-section-title">
          Nenhuma tentativa de simulado salva ainda
        </h2>
        <p className="mx-auto mt-1 max-w-lg text-xs text-[var(--text-muted)]">
          Escolha uma das provas disponíveis na aba Simulados para iniciar sua simulação. Tentativas finalizadas e progressos salvos manualmente ficam registrados aqui para comparação e análise por disciplina.
        </p>
      </section>
    );
  }

  const activeExpandedRow: ConsolidatedDisciplinePerformance | null =
    consolidatedDisciplines.find((d) => d.discipline === expandedDiscipline) ||
    null;

  return (
    <div className="space-y-6">
      {/* 1. Consolidated Performance by Discipline & Topic (§18) */}
      <section
        className="ui-card overflow-hidden"
        aria-label="Desempenho consolidado por disciplina e assunto nos simulados"
      >
        <div className="border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
          <h2 className="ui-section-title">
            Desempenho Consolidado por Disciplina (Simulados Concluídos)
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Clique em qualquer disciplina para inspecionar questões realizadas, corretas, erradas, tentativas e assuntos com maior incidência de erros.
          </p>
        </div>

        {consolidatedDisciplines.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--text-muted)]">
            Finalize e corrija pelo menos um simulado para consolidar estatísticas por disciplina.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/70 font-semibold text-[var(--text-secondary)]">
                  <th className="px-5 py-3 sm:px-6">Disciplina</th>
                  <th className="px-3 py-3 text-right">Questões</th>
                  <th className="px-3 py-3 text-right">Acertos</th>
                  <th className="px-3 py-3 text-right">Erros</th>
                  <th className="px-3 py-3 text-right">Em branco</th>
                  <th className="px-5 py-3 text-right sm:px-6">Aproveitamento</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {consolidatedDisciplines.map((row) => {
                  const isExpanded = expandedDiscipline === row.discipline;
                  return (
                    <tr
                      key={row.discipline}
                      onClick={() =>
                        setExpandedDiscipline(isExpanded ? null : row.discipline)
                      }
                      className={`cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)] ${
                        isExpanded ? 'bg-[var(--brand-primary-soft)]/50' : ''
                      }`}
                    >
                      <td className="px-5 py-3 font-semibold text-[var(--brand-primary-ink)] sm:px-6">
                        {row.discipline}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        {row.totalQuestionsPresented}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-[var(--status-success)] tabular-nums">
                        {row.correctCount}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-[var(--status-error)] tabular-nums">
                        {row.wrongCount}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-[var(--text-muted)] tabular-nums">
                        {row.blankCount}
                      </td>
                      <td className="min-w-[160px] px-5 py-3 text-right font-mono font-bold tabular-nums sm:px-6">
                        {row.accuracyPct !== null ? (
                          <div className="flex items-center justify-end gap-2.5">
                            <div className="h-2 w-24 overflow-hidden rounded-full bg-[var(--bg-surface-subtle)]">
                              <div
                                className={`h-full rounded-full ${
                                  row.accuracyPct >= 75
                                    ? 'bg-[#16A34A]'
                                    : row.accuracyPct >= 55
                                      ? 'bg-[#D97706]'
                                      : 'bg-[#DC2626]'
                                }`}
                                style={{ width: `${Math.max(4, row.accuracyPct)}%` }}
                              />
                            </div>
                            <span className="w-12 text-right">
                              {row.accuracyPct.toFixed(1)}%
                            </span>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Drilldown Panel for Selected Discipline (Clean Hairline Rows) */}
        {activeExpandedRow && (
          <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/35 p-5 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  Detalhamento — {activeExpandedRow.discipline}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Presente em {activeExpandedRow.attemptIds.length} tentativa(s) concluída(s) ·{' '}
                  {activeExpandedRow.completedQuestionIds.length} questão(ões) única(s)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onInspectQuestions(
                      `${activeExpandedRow.discipline} — Realizadas`,
                      `${activeExpandedRow.completedQuestionIds.length} questão(ões) desta disciplina`,
                      resolveQuestionsByIds(activeExpandedRow.completedQuestionIds)
                    )
                  }
                  className="ui-btn-secondary !min-h-[34px] !px-3 !py-1"
                >
                  Realizadas ({activeExpandedRow.completedQuestionIds.length})
                </button>
                <button
                  type="button"
                  disabled={activeExpandedRow.correctQuestionIds.length === 0}
                  onClick={() =>
                    onInspectQuestions(
                      `${activeExpandedRow.discipline} — Corretas`,
                      `${activeExpandedRow.correctQuestionIds.length} questão(ões) acertada(s)`,
                      resolveQuestionsByIds(activeExpandedRow.correctQuestionIds)
                    )
                  }
                  className="ui-btn-secondary !min-h-[34px] !px-3 !py-1 text-[var(--status-success)]"
                >
                  Corretas ({activeExpandedRow.correctQuestionIds.length})
                </button>
                <button
                  type="button"
                  disabled={activeExpandedRow.wrongQuestionIds.length === 0}
                  onClick={() =>
                    onInspectQuestions(
                      `${activeExpandedRow.discipline} — Erradas`,
                      `${activeExpandedRow.wrongQuestionIds.length} questão(ões) errada(s)`,
                      resolveQuestionsByIds(activeExpandedRow.wrongQuestionIds)
                    )
                  }
                  className="ui-btn-secondary !min-h-[34px] !px-3 !py-1 text-[var(--status-error)]"
                >
                  Erradas ({activeExpandedRow.wrongQuestionIds.length})
                </button>
              </div>
            </div>

            {activeExpandedRow.topErrorTopics.length > 0 ? (
              <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                <div className="ui-kicker mb-2">
                  Assuntos com Maior Incidência de Erros nesta Disciplina
                </div>
                <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {activeExpandedRow.topErrorTopics.slice(0, 6).map((t) => (
                    <div
                      key={t.topic}
                      className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] py-1.5 text-xs"
                    >
                      <span className="min-w-0 truncate font-medium text-[var(--text-primary)]">
                        {t.topic}
                      </span>
                      <span className="shrink-0 font-mono font-bold text-[var(--status-error)] tabular-nums">
                        {t.wrongCount} erro(s)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="mt-3 text-xs text-[var(--status-success)]">
                Nenhum erro registrado nesta disciplina nos simulados concluídos.
              </p>
            )}
          </div>
        )}
      </section>

      {/* 2. Attempt-to-Attempt Comparison for the Same Exam (§17) */}
      <section
        className="ui-card overflow-hidden"
        aria-label="Comparação entre tentativas da mesma prova"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
          <div>
            <h2 className="ui-section-title flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[var(--brand-primary)]" />
              Comparação Entre Tentativas da Mesma Prova
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Compare primeira tentativa, mais recente e melhor desempenho sem misturar provas diferentes.
            </p>
          </div>

          {comparableExams.length > 0 && (
            <select
              aria-label="Selecionar prova para comparar tentativas"
              value={activeComparisonExamKey}
              onChange={(e) => setSelectedComparisonExamKey(e.target.value)}
              className="ui-select !w-auto min-w-[260px] text-xs"
            >
              {comparableExams.map((ex) => (
                <option key={ex.examKey} value={ex.examKey}>
                  {ex.examName} ({ex.completedAttempts.length} tentativas)
                </option>
              ))}
            </select>
          )}
        </div>

        {!comparison ? (
          <div className="p-6 text-center text-xs text-[var(--text-muted)]">
            Conclua pelo menos 2 tentativas da mesma prova para desbloquear a comparação evolutiva entre tentativas.
          </div>
        ) : (
          <div>
            {/* Hairline-divided 4-column comparison strip */}
            <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)] sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
              <div className="px-5 py-4 sm:px-6">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Primeiro resultado
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-[var(--text-primary)] tabular-nums">
                  {getExamAccuracyValue(comparison.firstAttempt) >= 0
                    ? `${getExamAccuracyValue(comparison.firstAttempt).toFixed(1)}%`
                    : '—'}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  {comparison.firstAttempt.gradedResult?.correctCount} acertos ·{' '}
                  {new Date(
                    comparison.firstAttempt.finishedAt ||
                      comparison.firstAttempt.startedAt
                  ).toLocaleDateString('pt-BR')}
                </div>
              </div>

              <div className="px-5 py-4 sm:px-6">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Resultado mais recente
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-[var(--brand-primary-ink)] tabular-nums">
                  {getExamAccuracyValue(comparison.latestAttempt) >= 0
                    ? `${getExamAccuracyValue(comparison.latestAttempt).toFixed(1)}%`
                    : '—'}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  {comparison.latestAttempt.gradedResult?.correctCount} acertos ·{' '}
                  {new Date(
                    comparison.latestAttempt.finishedAt ||
                      comparison.latestAttempt.startedAt
                  ).toLocaleDateString('pt-BR')}
                </div>
              </div>

              <div className="px-5 py-4 sm:px-6">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Melhor resultado
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-[var(--status-success)] tabular-nums">
                  {getExamAccuracyValue(comparison.bestAttempt) >= 0
                    ? `${getExamAccuracyValue(comparison.bestAttempt).toFixed(1)}%`
                    : '—'}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  {comparison.bestAttempt.gradedResult?.correctCount} acertos ·{' '}
                  {comparison.totalCompleted} conclusões
                </div>
              </div>

              <div className="px-5 py-4 sm:px-6">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Evolução percentual
                </div>
                <div className="mt-1 flex items-center gap-1.5 font-mono text-xl font-bold tabular-nums">
                  {comparison.deltaPercentagePoints === null ? (
                    '—'
                  ) : comparison.deltaPercentagePoints > 0 ? (
                    <span className="inline-flex items-center gap-1 text-[var(--status-success)]">
                      <ArrowUpRight className="h-4 w-4" />+
                      {comparison.deltaPercentagePoints.toFixed(1)} pp
                    </span>
                  ) : comparison.deltaPercentagePoints < 0 ? (
                    <span className="inline-flex items-center gap-1 text-[var(--status-error)]">
                      <ArrowDownRight className="h-4 w-4" />
                      {comparison.deltaPercentagePoints.toFixed(1)} pp
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                      <Minus className="h-4 w-4" />
                      0.0 pp
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  1ª vs última tentativa
                </div>
              </div>
            </div>

            {/* Hairline-divided topic comparison */}
            <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
              <div className="p-5 sm:px-6">
                <div className="text-xs font-semibold text-[var(--status-success)]">
                  Assuntos em que houve melhora ({comparison.improvedTopics.length})
                </div>
                {comparison.improvedTopics.length === 0 ? (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    Ainda não há assuntos com evolução positiva entre a 1ª e a última tentativa.
                  </p>
                ) : (
                  <div className="mt-2.5 divide-y divide-[var(--border-subtle)]">
                    {comparison.improvedTopics.slice(0, 6).map((t) => (
                      <div
                        key={t.topic}
                        className="flex items-center justify-between gap-2 py-1.5 text-xs"
                      >
                        <span className="min-w-0 truncate text-[var(--text-primary)]">
                          {t.topic}
                        </span>
                        <span className="shrink-0 font-mono font-semibold text-[var(--status-success)] tabular-nums">
                          {t.firstAccuracyPct.toFixed(0)}% →{' '}
                          {t.latestAccuracyPct.toFixed(0)}% (+{t.deltaPct.toFixed(0)} pp)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-5 sm:px-6">
                <div className="text-xs font-semibold text-[var(--status-error)]">
                  Assuntos em que os erros continuam ({comparison.persistentErrorTopics.length})
                </div>
                {comparison.persistentErrorTopics.length === 0 ? (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    Nenhum assunto com erro reincidente entre as tentativas desta prova.
                  </p>
                ) : (
                  <div className="mt-2.5 divide-y divide-[var(--border-subtle)]">
                    {comparison.persistentErrorTopics.slice(0, 6).map((t) => (
                      <div
                        key={t.topic}
                        className="flex items-center justify-between gap-2 py-1.5 text-xs"
                      >
                        <span className="min-w-0 truncate text-[var(--text-primary)]">
                          {t.topic}
                        </span>
                        <span className="shrink-0 font-mono font-semibold text-[var(--status-error)] tabular-nums">
                          {t.latestWrongCount} erro(s) recentes ·{' '}
                          {t.occurrencesAcrossAttempts} tentativa(s)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 3. Full Attempt History Table (§17) */}
      <section
        className="ui-card overflow-hidden"
        aria-label="Histórico completo de tentativas de simulados"
      >
        <div className="border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
          <h2 className="ui-section-title flex items-center gap-2">
            <BarChart2 className="h-4 w-4 text-[var(--brand-primary)]" />
            Histórico de Tentativas ({orderedAttempts.length})
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Cada tentativa finalizada ou salva manualmente fica registrada separadamente para comparação evolutiva.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/70 font-semibold text-[var(--text-secondary)]">
                <th className="px-5 py-3 sm:px-6">Prova / Tentativa</th>
                <th className="px-3 py-3">Data</th>
                <th className="px-3 py-3 text-right">Questões</th>
                <th className="px-3 py-3 text-right">Acertos</th>
                <th className="px-3 py-3 text-right">Erros</th>
                <th className="px-3 py-3 text-right">Em branco</th>
                <th className="px-3 py-3 text-right">Aproveitamento</th>
                <th className="px-3 py-3">Temas com mais erros</th>
                <th className="px-3 py-3">Situação</th>
                <th className="px-5 py-3 text-right sm:px-6">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {orderedAttempts.map(({ attempt: att, attemptNumber }) => {
                const res = att.gradedResult;
                const answeredNow = Object.keys(att.answers).length;
                const acc = getExamAccuracyValue(att);
                const dateDisplay = new Date(
                  att.finishedAt || att.updatedAt || att.startedAt
                ).toLocaleString('pt-BR', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                });

                return (
                  <tr
                    key={att.attemptId}
                    className="transition-colors hover:bg-[var(--bg-surface-hover)]"
                  >
                    <td className="px-5 py-3 sm:px-6">
                      <div className="font-semibold text-[var(--text-primary)]">
                        {att.examName}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                        Tentativa #{attemptNumber} · {att.banca} ·{' '}
                        <Clock className="inline h-3 w-3" />{' '}
                        {formatDurationSeconds(att.elapsedSeconds)}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                      {dateDisplay}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      {att.questionIds.length}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold text-[var(--status-success)] tabular-nums">
                      {res ? res.correctCount : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold text-[var(--status-error)] tabular-nums">
                      {res ? res.wrongCount : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-[var(--text-muted)] tabular-nums">
                      {res
                        ? res.blankCount
                        : att.status === 'in_progress'
                          ? `${att.questionIds.length - answeredNow} pend.`
                          : '—'}
                    </td>
                    <td className="min-w-[145px] px-3 py-3 text-right font-mono font-bold text-[var(--brand-primary-ink)] tabular-nums">
                      {acc >= 0 ? (
                        <div className="flex items-center justify-end gap-2">
                          <div className="h-2 w-20 overflow-hidden rounded-full bg-[var(--bg-surface-subtle)]">
                            <div
                              className={`h-full rounded-full ${
                                acc >= 75
                                  ? 'bg-[#16A34A]'
                                  : acc >= 55
                                    ? 'bg-[#D97706]'
                                    : 'bg-[#DC2626]'
                              }`}
                              style={{ width: `${Math.max(4, acc)}%` }}
                            />
                          </div>
                          <span className="w-12 text-right">
                            {acc.toFixed(1)}%
                          </span>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="max-w-[220px] px-3 py-3">
                      {res && res.topErrorTopics.length > 0 ? (
                        <div className="space-y-0.5">
                          {res.topErrorTopics.slice(0, 2).map((t) => (
                            <div
                              key={t.topic}
                              className="truncate text-[11px] text-[var(--text-secondary)]"
                              title={`${t.topic} (${t.wrongCount} erro(s))`}
                            >
                              • {t.topic} ({t.wrongCount})
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          —
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {renderStatusIndicator(att.status)}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap sm:px-6">
                      <div className="inline-flex items-center gap-1.5">
                        {att.status === 'in_progress' && (
                          <button
                            type="button"
                            onClick={() => onResumeAttempt(att.attemptId)}
                            className="ui-btn-primary !min-h-[32px] !px-2.5 !py-1 text-[11px]"
                          >
                            <Play className="h-3 w-3" />
                            <span>CONTINUAR</span>
                          </button>
                        )}
                        {att.status === 'completed' && (
                          <button
                            type="button"
                            onClick={() => onViewReport(att.attemptId)}
                            className="ui-btn-secondary !min-h-[32px] !px-2.5 !py-1 text-[11px]"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Relatório</span>
                          </button>
                        )}
                        {confirmDeleteId === att.attemptId ? (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteAttempt(att.attemptId);
                              setConfirmDeleteId(null);
                            }}
                            className="inline-flex min-h-[32px] items-center rounded-md bg-[var(--status-error)] px-2 py-1 text-[11px] font-semibold text-white"
                          >
                            Confirmar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(att.attemptId)}
                            aria-label={`Remover tentativa ${attemptNumber} de ${att.examName}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--status-error-bg)] hover:text-[var(--status-error)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
