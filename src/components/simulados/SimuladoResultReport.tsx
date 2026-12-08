import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Clock,
  ExternalLink,
  FileWarning,
  Layers,
  MinusCircle,
  RotateCcw,
  Search,
  XCircle,
} from 'lucide-react';
import type {
  QuestionEngineeringStudy,
  QuestionRecord,
} from '../../types/exam';
import type {
  SimuladoAttemptRecord,
  SimuladoQuestionOutcome,
} from '../../types/simulado';
import {
  buildCorrelatedErrorGroups,
  formatDurationSeconds,
  getRegisteredQuestionResolution,
} from '../../utils/simuladoEngine';
import {
  CoverageDonutChart,
  HorizontalFrequencyBarChart,
} from '../DataVizCharts';
import { QuestionVisualAndPdfPanel } from '../QuestionVisualAndPdfPanel';

export type SimuladoTargetTab =
  | 'locator'
  | 'syllabus'
  | 'engineering'
  | 'exam-analysis-cg14'
  | 'original-bank';

interface SimuladoResultReportProps {
  attempt: SimuladoAttemptRecord;
  allQuestions: QuestionRecord[];
  studiesMap: Record<string, QuestionEngineeringStudy>;
  onBackToHub: () => void;
  onRetakeExam: (examKey: string) => void;
  onInspectQuestions: (
    title: string,
    subtitle: string,
    list: QuestionRecord[]
  ) => void;
  onNavigateToPlatformTab: (
    tab: SimuladoTargetTab,
    question?: QuestionRecord
  ) => void;
}

type ReviewFilterTab = 'wrong' | 'blank' | 'all';

const GRADE_STATUS_STYLE: Record<
  SimuladoQuestionOutcome['gradeStatus'],
  { label: string; dotClass: string; textClass: string }
> = {
  CORRETA: {
    label: 'Correta',
    dotClass: 'bg-[var(--status-success)]',
    textClass: 'text-[var(--status-success)]',
  },
  ERRADA: {
    label: 'Errada',
    dotClass: 'bg-[var(--status-error)]',
    textClass: 'text-[var(--status-error)]',
  },
  'NÃO RESPONDIDA': {
    label: 'Não respondida',
    dotClass: 'bg-slate-400',
    textClass: 'text-[var(--text-secondary)]',
  },
  'SEM GABARITO VALIDADO': {
    label: 'Sem gabarito validado',
    dotClass: 'bg-[var(--status-warning)]',
    textClass: 'text-[var(--status-warning)]',
  },
  ANULADA: {
    label: 'Anulada',
    dotClass: 'bg-slate-400',
    textClass: 'text-[var(--text-muted)]',
  },
};

export const SimuladoResultReport: React.FC<SimuladoResultReportProps> = ({
  attempt,
  allQuestions,
  studiesMap,
  onBackToHub,
  onRetakeExam,
  onInspectQuestions,
  onNavigateToPlatformTab,
}) => {
  const graded = attempt.gradedResult;
  const [reviewFilter, setReviewFilter] = useState<ReviewFilterTab>(() =>
    graded && graded.wrongCount > 0 ? 'wrong' : 'all'
  );
  const [disciplineFilter, setDisciplineFilter] = useState<string>('Todas');
  const [showImageMap, setShowImageMap] = useState<Record<string, boolean>>({});
  const [showPdfMap, setShowPdfMap] = useState<Record<string, boolean>>({});

  const reviewSectionRef = useRef<HTMLElement>(null);
  const correlatedSectionRef = useRef<HTMLElement>(null);

  const qMap = useMemo(
    () => new Map(allQuestions.map((q) => [q.id, q])),
    [allQuestions]
  );

  const correlatedGroups = useMemo(
    () => buildCorrelatedErrorGroups(attempt, allQuestions),
    [attempt, allQuestions]
  );

  if (!graded) {
    return (
      <div className="ui-card p-8 text-center">
        <h2 className="ui-section-title">Resultado indisponível</h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Esta tentativa ainda não foi finalizada para correção.
        </p>
        <button
          type="button"
          onClick={onBackToHub}
          className="ui-btn-secondary mt-4"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar à aba Simulados
        </button>
      </div>
    );
  }

  const wrongOutcomes = graded.outcomes.filter(
    (o) => o.gradeStatus === 'ERRADA'
  );
  const blankOutcomes = graded.outcomes.filter(
    (o) => o.gradeStatus === 'NÃO RESPONDIDA'
  );

  const visibleOutcomes = graded.outcomes.filter((o) => {
    if (reviewFilter === 'wrong' && o.gradeStatus !== 'ERRADA') return false;
    if (reviewFilter === 'blank' && o.gradeStatus !== 'NÃO RESPONDIDA') {
      return false;
    }
    if (disciplineFilter !== 'Todas' && o.discipline !== disciplineFilter) {
      return false;
    }
    return true;
  });

  const scrollToReview = (tab: ReviewFilterTab, discipline: string = 'Todas') => {
    setReviewFilter(tab);
    setDisciplineFilter(discipline);
    reviewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const scrollToCorrelated = () => {
    correlatedSectionRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  const formattedDate = new Date(
    attempt.finishedAt || graded.gradedAt
  ).toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  const isPreliminary = attempt.answerKeyVersionSummary
    .toLowerCase()
    .includes('preliminar');

  const isCesgranrio = attempt.banca.toUpperCase().includes('CESGRANRIO');

  const donutSegments = [
    {
      id: 'corretas',
      label: 'Corretas',
      value: graded.correctCount,
      color: '#059669',
      icon: 'cobrado' as const,
    },
    {
      id: 'erradas',
      label: 'Erradas',
      value: graded.wrongCount,
      color: '#DC2626',
      icon: 'nao_identificado' as const,
    },
    {
      id: 'nao_respondidas',
      label: 'Não respondidas',
      value: graded.blankCount,
      color: '#64748B',
      icon: 'neutral' as const,
    },
    {
      id: 'anuladas',
      label: 'Anuladas / Sem gabarito',
      value: graded.annulledCount + graded.pendingKeyCount,
      color: '#D97706',
      icon: 'aprofundamento' as const,
    },
  ].filter((s) => s.value > 0);

  return (
    <div className="space-y-6">
      {/* Editorial Performance Report Header */}
      <section className="ui-card overflow-hidden">
        <div
          className={`h-1 w-full ${
            isCesgranrio
              ? 'bg-[var(--brand-secondary)]'
              : 'bg-[var(--brand-primary)]'
          }`}
        />

        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={onBackToHub}
                  className="ui-btn-secondary !min-h-[34px] !px-2.5 !py-1"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Voltar para Simulados</span>
                </button>

                <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--status-success)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--status-success)]" />
                  Simulado corrigido
                </span>

                <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  {attempt.banca} · {attempt.empresa} ({attempt.ano})
                </span>
              </div>

              <h1 className="ui-page-title">
                Relatório de Desempenho — {attempt.examName}
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                Conhecimentos Específicos · Realizado em {formattedDate} · Gabarito utilizado: {attempt.answerKeyVersionSummary}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onRetakeExam(attempt.examKey)}
              className="ui-btn-primary shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>REFAZER SIMULADO</span>
            </button>
          </div>

          {/* Quick Review Actions */}
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-4">
            <button
              type="button"
              onClick={() => scrollToReview('wrong')}
              className="ui-btn-secondary"
            >
              <XCircle className="h-3.5 w-3.5 text-[var(--status-error)]" />
              <span>REVISAR QUESTÕES ERRADAS ({graded.wrongCount})</span>
            </button>
            <button
              type="button"
              onClick={() => scrollToReview('blank')}
              className="ui-btn-secondary"
            >
              <MinusCircle className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span>REVISAR QUESTÕES NÃO RESPONDIDAS ({graded.blankCount})</span>
            </button>
            <button
              type="button"
              onClick={() => scrollToReview('all')}
              className="ui-btn-secondary"
            >
              <BookOpen className="h-3.5 w-3.5 text-[var(--brand-primary-ink)]" />
              <span>VER TODAS AS QUESTÕES ({graded.outcomes.length})</span>
            </button>
            {correlatedGroups.length > 0 && (
              <button
                type="button"
                onClick={scrollToCorrelated}
                className="ui-btn-secondary"
              >
                <Layers className="h-3.5 w-3.5 text-[var(--brand-accent)]" />
                <span>ESTUDAR TEMAS COM MAIOR NÚMERO DE ERROS</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Integrity Notices for Preliminary / Annulled / Pending Keys */}
      {(graded.hasPendingAnswerKeys ||
        graded.hasAnnulledQuestions ||
        isPreliminary) && (
        <div className="ui-card divide-y divide-[var(--border-subtle)] overflow-hidden">
          {graded.hasPendingAnswerKeys && (
            <div className="flex items-start gap-3 border-l-2 border-[var(--status-warning)] bg-[var(--status-warning-bg)]/50 px-5 py-3 text-xs text-amber-950">
              <FileWarning className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" />
              <div>
                <strong>Correção parcial por gabarito pendente:</strong>{' '}
                {graded.pendingKeyCount} questão(ões) ainda não possuem gabarito oficial validado e não receberam correção automática nem entraram no cálculo de aproveitamento.
              </div>
            </div>
          )}
          {graded.hasAnnulledQuestions && (
            <div className="flex items-start gap-3 border-l-2 border-[var(--border-strong)] bg-[var(--bg-surface-subtle)]/50 px-5 py-3 text-xs text-[var(--text-secondary)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              <div>
                <strong>Questões anuladas no gabarito oficial:</strong>{' '}
                {graded.annulledCount} questão(ões) constam como ANULADA na banca oficial e foram excluídas da base de questões válidas/corrigíveis (não contam como erro nem acerto).
              </div>
            </div>
          )}
          {isPreliminary && (
            <div className="flex items-start gap-3 border-l-2 border-[var(--brand-primary)] bg-[var(--status-info-bg)]/50 px-5 py-3 text-xs text-[var(--brand-secondary)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
              <div>
                <strong>Gabarito oficial preliminar:</strong> esta correção utilizou o gabarito preliminar cadastrado para esta prova ({attempt.answerKeyVersionSummary}).
              </div>
            </div>
          )}
        </div>
      )}

      {/* Unified Compact KPI Summary Strip (Hairline Divided) */}
      <section
        className="ui-card grid grid-cols-1 divide-y divide-[var(--border-subtle)] sm:grid-cols-2 lg:grid-cols-5 lg:divide-x lg:divide-y-0"
        aria-label="Indicadores de desempenho do simulado"
      >
        <div className="px-5 py-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Questões da prova
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {graded.totalQuestions}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
            {graded.gradableCount} válidas
            {graded.annulledCount > 0 ? ` · ${graded.annulledCount} anul.` : ''}
            {graded.pendingKeyCount > 0 ? ` · ${graded.pendingKeyCount} pend.` : ''}
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Respondidas / Branco
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {graded.answeredCount}
            <span className="ml-1.5 text-sm font-medium text-[var(--text-muted)]">
              / {graded.blankCount} branco
            </span>
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-muted)]">
            Em branco não conta como erro
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Acertos e Erros
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono text-2xl font-bold tabular-nums">
            <span className="text-[var(--status-success)]">
              {graded.correctCount}
            </span>
            <span className="text-xs font-normal text-[var(--text-muted)]">
              acertos ·
            </span>
            <span className="text-[var(--status-error)]">
              {graded.wrongCount}
            </span>
            <span className="text-xs font-normal text-[var(--text-muted)]">
              erros
            </span>
          </div>
          <div className="mt-1 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
            {graded.answeredGradableCount} corrigíveis respondidas
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Aproveitamento
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[var(--brand-primary-ink)] tabular-nums">
            {graded.accuracyOverAnsweredPct !== null
              ? `${graded.accuracyOverAnsweredPct.toFixed(1)}%`
              : '—'}
          </div>
          <div className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]">
            {graded.accuracyOverAnsweredPct !== null
              ? `das ${graded.answeredGradableCount} respondidas`
              : 'Sem questões respondidas'}
            {graded.accuracyOverGradablePct !== null &&
              graded.blankCount > 0 && (
                <span className="block font-mono tabular-nums">
                  ({graded.accuracyOverGradablePct.toFixed(1)}% de{' '}
                  {graded.gradableCount} válidas)
                </span>
              )}
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <Clock className="h-3.5 w-3.5" />
            Tempo de realização
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {formatDurationSeconds(attempt.elapsedSeconds)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
            {formattedDate}
          </div>
        </div>
      </section>

      {/* Real-Data Charts Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <CoverageDonutChart
            title="Distribuição Geral da Tentativa"
            subtitle="Balanço exato de acertos, erros e questões não respondidas."
            centerValue={
              graded.accuracyOverAnsweredPct !== null
                ? `${graded.accuracyOverAnsweredPct.toFixed(0)}%`
                : '—'
            }
            centerLabel="aproveitamento"
            segments={donutSegments}
          />
        </div>

        <div className="lg:col-span-7">
          <HorizontalFrequencyBarChart
            title="Desempenho por Disciplina (%)"
            subtitle="Clique em uma disciplina para filtrar as questões abaixo."
            valueUnit="%"
            maxItems={8}
            items={graded.byDiscipline
              .filter((d) => d.accuracyAnsweredPct !== null)
              .map((d) => ({
                id: d.discipline,
                label: d.discipline,
                sublabel: `${d.correct} acerto(s) · ${d.wrong} erro(s)${
                  d.blank > 0 ? ` · ${d.blank} branco` : ''
                }`,
                value: Math.round(d.accuracyAnsweredPct || 0),
                color:
                  (d.accuracyAnsweredPct || 0) >= 75
                    ? '#059669'
                    : (d.accuracyAnsweredPct || 0) >= 55
                      ? '#D97706'
                      : '#DC2626',
              }))}
            onSelectBar={(item) => scrollToReview('all', item.id)}
            emptyMessage="Responda questões corrigíveis para exibir o desempenho por disciplina."
          />
        </div>
      </div>

      {/* Topic Performance Charts */}
      {graded.byTopic.length > 0 && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <HorizontalFrequencyBarChart
            title="Assuntos com Maior Número de Erros"
            subtitle="Concentração de erros por assunto nesta tentativa."
            valueUnit=" erro(s)"
            maxItems={8}
            items={graded.byTopic
              .filter((t) => t.wrong > 0)
              .map((t) => ({
                id: `${t.discipline}::${t.topic}`,
                label: t.topic,
                sublabel: `${t.discipline} · ${t.wrong} erro(s) de ${t.answered} respondida(s)`,
                value: t.wrong,
                color: '#DC2626',
              }))}
            emptyMessage="Nenhum erro registrado nesta tentativa — excelente desempenho!"
          />

          <HorizontalFrequencyBarChart
            title="Aproveitamento por Assunto (%)"
            subtitle="Percentual de acerto nas questões respondidas por assunto."
            valueUnit="%"
            maxItems={8}
            items={graded.byTopic
              .filter((t) => t.accuracyAnsweredPct !== null)
              .sort(
                (a, b) =>
                  (a.accuracyAnsweredPct ?? 0) - (b.accuracyAnsweredPct ?? 0)
              )
              .map((t) => ({
                id: `${t.discipline}::${t.topic}`,
                label: t.topic,
                sublabel: `${t.discipline} · ${t.correct}/${t.correct + t.wrong} acerto(s)`,
                value: Math.round(t.accuracyAnsweredPct || 0),
                color:
                  (t.accuracyAnsweredPct || 0) >= 75
                    ? '#059669'
                    : (t.accuracyAnsweredPct || 0) >= 55
                      ? '#D97706'
                      : '#DC2626',
              }))}
            emptyMessage="Sem questões respondidas para calcular aproveitamento por assunto."
          />
        </div>
      )}

      {/* Correlated Topics Diagnosis Section (§15) — Clean Hairline Rows (Zero Nested Cards) */}
      <section
        ref={correlatedSectionRef}
        className="ui-card overflow-hidden"
        aria-label="Diagnóstico dos temas correlatos"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
          <div>
            <h2 className="ui-section-title">
              Diagnóstico dos Temas Correlatos e Plano de Revisão
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Agrupamento automático dos seus erros por disciplina, assunto e conteúdos cadastrados na Central de Provas.
            </p>
          </div>
          {correlatedGroups.length > 0 && (
            <span className="font-mono text-xs font-semibold text-[var(--status-error)] tabular-nums">
              {correlatedGroups.length} tema(s) com erro
            </span>
          )}
        </div>

        {correlatedGroups.length === 0 ? (
          <div className="px-5 py-6 text-xs text-[var(--status-success)] sm:px-6">
            Nenhum erro identificado nesta tentativa para agrupamento temático.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {correlatedGroups.map((group) => {
              const wrongQs = group.wrongQuestions.map((w) => w.question);
              const firstWrong = wrongQs[0];
              return (
                <div key={group.groupKey} className="p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--brand-secondary)]">
                          {group.discipline}
                        </span>
                        <span className="font-mono text-xs font-bold text-[var(--status-error)] tabular-nums">
                          · {group.wrongCount} erro{group.wrongCount > 1 ? 's' : ''}
                        </span>
                        {group.relatedCodes.length > 0 && (
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">
                            · Edital: {group.relatedCodes.join(', ')}
                          </span>
                        )}
                      </div>

                      <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                        {group.topic}
                      </h3>

                      {group.subtopic && (
                        <p className="text-xs text-[var(--text-secondary)]">
                          Subassunto(s): {group.subtopic}
                        </p>
                      )}

                      {group.unifiedSyllabusTopic && !group.isUnclassified && (
                        <p className="text-xs text-[var(--text-muted)]">
                          Conteúdo unificado do programa:{' '}
                          <strong className="text-[var(--text-secondary)]">
                            {group.unifiedSyllabusTopic}
                          </strong>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onInspectQuestions(
                            `Erros — ${group.topic}`,
                            `${group.wrongCount} questão(ões) errada(s) em ${group.discipline}`,
                            wrongQs
                          )
                        }
                        className="ui-btn-secondary !min-h-[34px] !px-3 !py-1"
                      >
                        Inspecionar erradas ({group.wrongCount})
                      </button>

                      {!group.isUnclassified && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigateToPlatformTab('locator', firstWrong)
                            }
                            className="ui-btn-secondary !min-h-[34px] !px-3 !py-1"
                          >
                            <Search className="h-3.5 w-3.5" />
                            <span>Localizador</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigateToPlatformTab('syllabus', firstWrong)
                            }
                            className="ui-btn-secondary !min-h-[34px] !px-3 !py-1"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>Mapa do Edital</span>
                          </button>
                          {attempt.examId ===
                            'TRANSPETRO_2026_3_DUTOS_TERMINAIS' && (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateToPlatformTab(
                                  'exam-analysis-cg14',
                                  firstWrong
                                )
                              }
                              className="ui-btn-secondary !min-h-[34px] !px-3 !py-1 text-[var(--brand-primary-ink)]"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>Análise Transpetro 2026.3</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Erradas neste tema */}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {group.wrongQuestions.map(({ question, outcome }) => (
                      <span
                        key={question.id}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)]/50 px-2.5 py-1 font-mono text-xs text-[var(--text-primary)] tabular-nums"
                      >
                        <strong>Q{question.questao}</strong>
                        <span className="text-[var(--status-error)]">
                          Marcou {outcome.userAnswer}
                        </span>
                        <span className="text-[var(--text-muted)]">·</span>
                        <span className="text-[var(--status-success)]">
                          Gab. {outcome.expectedDisplayLabel}
                        </span>
                      </span>
                    ))}
                  </div>

                  {/* Outras questões cadastradas no mesmo assunto */}
                  {!group.isUnclassified &&
                    group.relatedBankQuestions.length > 0 && (
                      <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text-secondary)]">
                            Outras questões cadastradas na Central sobre este assunto ({group.relatedBankQuestions.length}):
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onInspectQuestions(
                                `Questões relacionadas — ${group.topic}`,
                                'Acervo correlato na Central de Provas',
                                group.relatedBankQuestions
                              )
                            }
                            className="text-xs font-semibold text-[var(--brand-primary-ink)] hover:underline"
                          >
                            Abrir todas para praticar →
                          </button>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {group.relatedBankQuestions.map((relQ) => (
                            <button
                              key={relQ.id}
                              type="button"
                              onClick={() =>
                                onInspectQuestions(
                                  `${relQ.concursoCurto} — Questão ${relQ.questao}`,
                                  relQ.tema,
                                  [relQ]
                                )
                              }
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--brand-primary-ink)] transition-colors hover:border-[var(--brand-primary)] hover:bg-[var(--brand-primary-soft)]"
                            >
                              {relQ.concursoCurto} · Q{relQ.questao}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Detailed Question-by-Question Review Section (§14) */}
      <section
        ref={reviewSectionRef}
        className="space-y-4"
        aria-label="Revisão detalhada das questões"
      >
        <div className="ui-card flex flex-wrap items-center justify-between gap-3 p-4 sm:px-6 sm:py-4">
          <div
            className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-1"
            role="tablist"
            aria-label="Filtro de questões corrigidas"
          >
            <button
              type="button"
              role="tab"
              aria-selected={reviewFilter === 'wrong'}
              onClick={() => setReviewFilter('wrong')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                reviewFilter === 'wrong'
                  ? 'bg-[var(--bg-surface)] text-[var(--status-error)] shadow-[var(--shadow-xs)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              SUAS QUESTÕES ERRADAS ({wrongOutcomes.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={reviewFilter === 'blank'}
              onClick={() => setReviewFilter('blank')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                reviewFilter === 'blank'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              QUESTÕES NÃO RESPONDIDAS ({blankOutcomes.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={reviewFilter === 'all'}
              onClick={() => setReviewFilter('all')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                reviewFilter === 'all'
                  ? 'bg-[var(--bg-surface)] text-[var(--brand-primary-ink)] shadow-[var(--shadow-xs)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              TODAS AS QUESTÕES ({graded.outcomes.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="sim-review-disc"
              className="text-xs font-medium text-[var(--text-secondary)]"
            >
              Disciplina:
            </label>
            <select
              id="sim-review-disc"
              value={disciplineFilter}
              onChange={(e) => setDisciplineFilter(e.target.value)}
              className="ui-select !w-auto min-w-[200px] text-xs"
            >
              <option value="Todas">Todas as disciplinas</option>
              {graded.byDiscipline.map((d) => (
                <option key={d.discipline} value={d.discipline}>
                  {d.discipline} ({d.total})
                </option>
              ))}
            </select>
          </div>
        </div>

        {visibleOutcomes.length === 0 ? (
          <div className="ui-card p-8 text-center text-xs text-[var(--text-muted)]">
            Nenhuma questão encontrada para o filtro selecionado.
          </div>
        ) : (
          <div className="space-y-4">
            {visibleOutcomes.map((o) => {
              const q = qMap.get(o.questionId);
              if (!q) return null;

              const statusStyle = GRADE_STATUS_STYLE[o.gradeStatus];
              const resInfo = getRegisteredQuestionResolution(q, studiesMap);
              const contextText = (
                q.contextTextNormalized ||
                q.contextText ||
                ''
              ).trim();
              const statementText = (
                q.statementWithoutNumber ||
                q.questionTextNormalized ||
                q.questionText ||
                ''
              ).trim();
              const alternatives = q.alternatives || [];

              return (
                <article key={o.questionId} className="ui-card p-5 sm:p-7">
                  {/* Clean Question Review Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-sm font-bold text-[var(--brand-secondary)]">
                          QUESTÃO {o.originalNumber} — {o.discipline.toUpperCase()}
                        </span>
                        <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
                          ({o.simuladoOrder} de {graded.totalQuestions})
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 font-mono text-xs font-bold ${statusStyle.textClass}`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${statusStyle.dotClass}`}
                          />
                          {statusStyle.label}
                        </span>
                      </div>

                      <div className="text-xs text-[var(--text-secondary)]">
                        <strong>Prova:</strong> {q.prova} ·{' '}
                        <strong>Assunto:</strong> {o.topic}
                        {o.subtopic ? ` · Subassunto: ${o.subtopic}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center divide-x divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] py-1 font-mono text-xs tabular-nums">
                      <div className="pr-3">
                        <span className="text-[var(--text-muted)]">
                          Sua resposta:{' '}
                        </span>
                        <strong className="text-[var(--text-primary)]">
                          {o.userAnswer || 'Em branco'}
                        </strong>
                      </div>
                      <div className="pl-3">
                        <span className="text-[var(--text-muted)]">
                          Gabarito:{' '}
                        </span>
                        <strong className="text-[var(--brand-primary-ink)]">
                          {o.expectedDisplayLabel}
                        </strong>
                      </div>
                    </div>
                  </div>

                  {/* Statement & Context */}
                  <div className="mt-5 max-w-[78ch] space-y-4">
                    {contextText && (
                      <div className="border-l-2 border-[var(--border-strong)] pl-4">
                        <div className="ui-kicker mb-1">Contexto Comum</div>
                        <div className="whitespace-pre-line text-xs leading-relaxed text-[var(--text-secondary)]">
                          {contextText}
                        </div>
                      </div>
                    )}

                    <div className="whitespace-pre-line text-[15px] leading-[1.68] text-[var(--text-primary)]">
                      {statementText ||
                        q.exigencia ||
                        'Enunciado não cadastrado.'}
                    </div>

                    {/* Visual Crop & PDF Panel */}
                    {(q.originalImagePath ||
                      q.specificPdfPath ||
                      q.referenceMaterialPath) && (
                      <QuestionVisualAndPdfPanel
                        question={q}
                        showOriginalImage={Boolean(showImageMap[q.id])}
                        onToggleOriginalImage={() =>
                          setShowImageMap((prev) => ({
                            ...prev,
                            [q.id]: !prev[q.id],
                          }))
                        }
                        showSpecificPdf={Boolean(showPdfMap[q.id])}
                        onToggleSpecificPdf={() =>
                          setShowPdfMap((prev) => ({
                            ...prev,
                            [q.id]: !prev[q.id],
                          }))
                        }
                      />
                    )}

                    {/* Original Alternatives Highlighting User Choice vs Validated Key */}
                    {alternatives.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {alternatives.map((alt) => {
                          const isUserChoice = o.userAnswer === alt.label;
                          const isOfficialKey =
                            !o.answerKeySnapshot.isAnnulled &&
                            o.expectedAnswer === alt.label;
                          let rowCls =
                            'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]';
                          if (isOfficialKey) {
                            rowCls =
                              'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--text-primary)]';
                          } else if (isUserChoice && o.gradeStatus === 'ERRADA') {
                            rowCls =
                              'border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--text-primary)]';
                          }
                          return (
                            <div
                              key={alt.label}
                              className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${rowCls}`}
                            >
                              <span className="font-mono font-bold">
                                {alt.label})
                              </span>
                              <span className="min-w-0 flex-1 whitespace-pre-line leading-relaxed">
                                {alt.text}
                              </span>
                              <span className="shrink-0 font-mono text-[11px] font-semibold">
                                {isOfficialKey && isUserChoice
                                  ? '✓ Sua escolha (Gabarito)'
                                  : isOfficialKey
                                    ? '✓ Gabarito'
                                    : isUserChoice
                                      ? '✕ Sua escolha'
                                      : ''}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Clean Hairline-Divided Commentary + Original Reference Footer (Zero Nested Boxes) */}
                  <div className="mt-6 grid grid-cols-1 gap-5 border-t border-[var(--border-subtle)] pt-5 lg:grid-cols-12 lg:divide-x lg:divide-[var(--border-subtle)]">
                    <div className="text-xs lg:col-span-8 lg:pr-5">
                      <div className="ui-kicker">
                        Comentário / Resolução Cadastrada
                      </div>
                      {resInfo.sourceLabel && (
                        <div className="mt-0.5 text-[11px] font-semibold text-[var(--brand-primary-ink)]">
                          {resInfo.sourceLabel}
                        </div>
                      )}
                      <p className="mt-1.5 whitespace-pre-line leading-relaxed text-[var(--text-primary)]">
                        {resInfo.commentaryText}
                      </p>
                      {resInfo.whatItTested && (
                        <p className="mt-2.5 border-t border-[var(--border-subtle)] pt-2 text-[11px] text-[var(--text-secondary)]">
                          <strong>Tema / Exigência para revisão:</strong>{' '}
                          {resInfo.whatItTested}
                        </p>
                      )}
                      {resInfo.commonTrap && (
                        <p className="mt-1 text-[11px] text-[var(--status-warning)]">
                          <strong>Pegadinha da banca:</strong>{' '}
                          {resInfo.commonTrap}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col justify-between text-xs lg:col-span-4 lg:pl-5">
                      <div className="space-y-1.5">
                        <div className="ui-kicker">Referência Original</div>
                        <div className="font-mono text-[11px] text-[var(--text-primary)]">
                          ID: {q.questionId || q.appLookupKey || q.id}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          Arquivo: {q.arquivoOrigem || '—'} · Pág.{' '}
                          {q.sourcePdfPageOriginal ?? q.paginaPdf}
                        </div>
                        {q.codigoPrograma && (
                          <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                            Edital: {q.codigoPrograma}
                            {q.conteudosSecundarios.length > 0
                              ? ` (+${q.conteudosSecundarios.join(', ')})`
                              : ''}
                          </div>
                        )}
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {o.answerKeySnapshot.statusLabel}
                          {o.answerKeySnapshot.sourcePdf
                            ? ` · Fonte: ${o.answerKeySnapshot.sourcePdf} (pág. ${
                                o.answerKeySnapshot.sourcePage ?? '—'
                              })`
                            : ''}
                        </div>
                      </div>

                      <div className="mt-3">
                        <button
                          type="button"
                          onClick={() =>
                            onNavigateToPlatformTab('original-bank', q)
                          }
                          className="text-[11px] font-semibold text-[var(--brand-primary-ink)] hover:underline"
                        >
                          Abrir no Banco Original →
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
