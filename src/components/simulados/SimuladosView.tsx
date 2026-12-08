import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  ClipboardCheck,
  Eye,
  FileWarning,
  History,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  QuestionEngineeringStudy,
  QuestionRecord,
  SpecificExamMetadata,
} from '../../types/exam';
import type {
  SimuladoAttemptRecord,
  SimuladoExamCatalogItem,
} from '../../types/simulado';
import {
  buildSimuladoExamCatalog,
  createSimuladoAttempt,
  getExamAccuracyValue,
  gradeSimuladoAttempt,
  loadSimuladoAttemptsFromStorage,
  saveSimuladoAttemptsToStorage,
} from '../../utils/simuladoEngine';
import { SimuladoExamExecution } from './SimuladoExamExecution';
import { SimuladoHistorySection } from './SimuladoHistorySection';
import {
  SimuladoResultReport,
  type SimuladoTargetTab,
} from './SimuladoResultReport';

interface SimuladosViewProps {
  questions: QuestionRecord[];
  provasMeta: SpecificExamMetadata[];
  studiesMap: Record<string, QuestionEngineeringStudy>;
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

export const SimuladosView: React.FC<SimuladosViewProps> = ({
  questions,
  provasMeta,
  studiesMap,
  onInspectQuestions,
  onNavigateToPlatformTab,
}) => {
  const [attempts, setAttempts] = useState<SimuladoAttemptRecord[]>(() =>
    loadSimuladoAttemptsFromStorage()
  );
  const [hubSubTab, setHubSubTab] = useState<'provas' | 'historico'>('provas');
  const [boardFilter, setBoardFilter] = useState<string>('Todas');
  const [mode, setMode] = useState<'hub' | 'executing' | 'report'>('hub');
  const [draftAttempt, setDraftAttempt] =
    useState<SimuladoAttemptRecord | null>(null);
  const [reportAttemptId, setReportAttemptId] = useState<string | null>(null);

  useEffect(() => {
    saveSimuladoAttemptsToStorage(attempts);
  }, [attempts]);

  const catalog = useMemo(
    () => buildSimuladoExamCatalog(questions, provasMeta, attempts),
    [questions, provasMeta, attempts]
  );

  const boards = useMemo(
    () =>
      Array.from(new Set(catalog.map((c) => c.banca)))
        .filter(Boolean)
        .sort(),
    [catalog]
  );

  const filteredCatalog = useMemo(
    () =>
      boardFilter === 'Todas'
        ? catalog
        : catalog.filter((c) => c.banca === boardFilter),
    [catalog, boardFilter]
  );

  const reportAttempt = useMemo(
    () => attempts.find((a) => a.attemptId === reportAttemptId) || null,
    [attempts, reportAttemptId]
  );

  const upsertAttempt = (updated: SimuladoAttemptRecord) => {
    setAttempts((prev) => {
      const idx = prev.findIndex((a) => a.attemptId === updated.attemptId);
      if (idx === -1) return [updated, ...prev];
      const next = [...prev];
      next[idx] = updated;
      return next;
    });
  };

  // Start as in-memory draft — only persisted to localStorage if user explicitly saves or finalizes
  const handleStartNewExam = (item: SimuladoExamCatalogItem) => {
    if (item.specificQuestions.length === 0) return;
    const created = createSimuladoAttempt(item);
    setDraftAttempt(created);
    setMode('executing');
  };

  const handleResumeSavedAttempt = (attemptId: string) => {
    const existing = attempts.find((a) => a.attemptId === attemptId);
    if (!existing) return;
    setDraftAttempt(existing);
    setMode('executing');
  };

  const handleSaveProgress = (snapshot: SimuladoAttemptRecord) => {
    upsertAttempt(snapshot);
    setDraftAttempt(snapshot);
  };

  const handleExitWithoutSaving = () => {
    setDraftAttempt(null);
    setMode('hub');
  };

  const handleFinalizeAndGrade = (attemptSnapshot: SimuladoAttemptRecord) => {
    const graded = gradeSimuladoAttempt(
      attemptSnapshot,
      questions,
      attemptSnapshot.elapsedSeconds
    );
    upsertAttempt(graded);
    setDraftAttempt(null);
    setReportAttemptId(graded.attemptId);
    setMode('report');
  };

  const handleViewReport = (attemptId: string) => {
    setReportAttemptId(attemptId);
    setMode('report');
  };

  const handleRetakeByExamKey = (examKey: string) => {
    const item = catalog.find((c) => c.examKey === examKey);
    if (!item) {
      setMode('hub');
      return;
    }
    if (item.activeAttempt) {
      handleResumeSavedAttempt(item.activeAttempt.attemptId);
      return;
    }
    handleStartNewExam(item);
  };

  const handleDeleteAttempt = (attemptId: string) => {
    setAttempts((prev) => prev.filter((a) => a.attemptId !== attemptId));
    if (reportAttemptId === attemptId) {
      setReportAttemptId(null);
      setMode('hub');
    }
  };

  if (mode === 'executing' && draftAttempt) {
    const isAlreadySaved = attempts.some(
      (a) => a.attemptId === draftAttempt.attemptId
    );
    return (
      <SimuladoExamExecution
        attempt={draftAttempt}
        questions={questions}
        isAlreadySaved={isAlreadySaved}
        onSaveProgress={handleSaveProgress}
        onFinalizeAndGrade={handleFinalizeAndGrade}
        onExitWithoutSaving={handleExitWithoutSaving}
      />
    );
  }

  if (mode === 'report' && reportAttempt) {
    return (
      <SimuladoResultReport
        attempt={reportAttempt}
        allQuestions={questions}
        studiesMap={studiesMap}
        onBackToHub={() => {
          setReportAttemptId(null);
          setMode('hub');
        }}
        onRetakeExam={handleRetakeByExamKey}
        onInspectQuestions={onInspectQuestions}
        onNavigateToPlatformTab={onNavigateToPlatformTab}
      />
    );
  }

  const inProgressCatalogItems = catalog.filter((c) => Boolean(c.activeAttempt));
  const totalSpecificQuestions = catalog.reduce(
    (s, c) => s + c.specificCount,
    0
  );
  const completedAttempts = attempts.filter((a) => a.status === 'completed');

  const renderStatusIndicator = (item: SimuladoExamCatalogItem) => {
    if (item.status === 'em_andamento') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-primary-ink)]">
          <span className="h-2 w-2 rounded-full bg-[var(--brand-primary)]" />
          Em andamento
        </span>
      );
    }
    if (item.status === 'pendente_gabarito') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--status-warning)]">
          <span className="h-2 w-2 rounded-full bg-[var(--status-warning)]" />
          Gabarito pendente
        </span>
      );
    }
    if (item.status === 'concluido_nova_tentativa') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--status-success)]">
          <span className="h-2 w-2 rounded-full bg-[var(--status-success)]" />
          Concluído
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
        <span className="h-2 w-2 rounded-full bg-slate-300" />
        Não iniciado
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Editorial Header + Clean Sub-Navigation */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="ui-page-title">SIMULADOS — CENTRAL DE PROVAS</h1>
          <p className="ui-page-subtitle">
            Realize provas anteriores de Conhecimentos Específicos em condições semelhantes às de um concurso real. Responda todas as questões e confira seu desempenho somente ao finalizar.
          </p>
        </div>

        <div
          className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-1"
          role="tablist"
          aria-label="Navegação da aba Simulados"
        >
          <button
            type="button"
            role="tab"
            aria-selected={hubSubTab === 'provas'}
            onClick={() => setHubSubTab('provas')}
            className={`min-h-[36px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              hubSubTab === 'provas'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Cadernos de Prova ({catalog.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={hubSubTab === 'historico'}
            onClick={() => setHubSubTab('historico')}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              hubSubTab === 'historico'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>
              Histórico e Disciplinas (
              {attempts.filter((a) => a.status !== 'abandoned').length})
            </span>
          </button>
        </div>
      </div>

      {/* Unified Compact Telemetry Strip (Zero Card-Bloat) */}
      <section
        className="ui-card grid grid-cols-1 divide-y divide-[var(--border-subtle)] sm:grid-cols-3 sm:divide-x sm:divide-y-0"
        aria-label="Resumo geral de simulados"
      >
        <div className="px-5 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Provas disponíveis
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-xl font-bold text-[var(--text-primary)] tabular-nums">
              {catalog.length}
            </span>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              · {totalSpecificQuestions} questões específicas
            </span>
          </div>
        </div>

        <div className="px-5 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Progresso salvo
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-xl font-bold text-[var(--brand-primary-ink)] tabular-nums">
              {inProgressCatalogItems.length}
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              em andamento (salvos sob demanda)
            </span>
          </div>
        </div>

        <div className="px-5 py-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Simulados concluídos
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-xl font-bold text-[var(--status-success)] tabular-nums">
              {completedAttempts.length}
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              tentativa(s) corrigida(s)
            </span>
          </div>
        </div>
      </section>

      {/* Saved In-Progress Resume Strip (Only if user explicitly saved progress) */}
      {hubSubTab === 'provas' && inProgressCatalogItems.length > 0 && (
        <section
          className="ui-card flex flex-wrap items-center justify-between gap-3 border-[var(--status-info-border)] bg-[var(--status-info-bg)]/70 px-5 py-3.5"
          aria-label="Simulados salvos em andamento"
        >
          <div className="text-xs">
            <strong className="text-[var(--brand-secondary)]">
              {inProgressCatalogItems.length} simulado(s) salvo(s) em andamento
            </strong>
            <span className="ml-1.5 text-[var(--text-secondary)]">
              — retome do ponto exato em que parou.
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {inProgressCatalogItems.map((item) => {
              const att = item.activeAttempt!;
              const answered = Object.keys(att.answers).length;
              return (
                <button
                  key={att.attemptId}
                  type="button"
                  onClick={() => handleResumeSavedAttempt(att.attemptId)}
                  className="ui-btn-primary !min-h-[34px] !px-3 !py-1"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>
                    CONTINUAR · {item.concursoCurto} ({answered}/
                    {att.questionIds.length})
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {hubSubTab === 'historico' ? (
        <SimuladoHistorySection
          attempts={attempts.filter((a) => a.status !== 'abandoned')}
          catalog={catalog}
          allQuestions={questions}
          onResumeAttempt={handleResumeSavedAttempt}
          onViewReport={handleViewReport}
          onDeleteAttempt={handleDeleteAttempt}
          onInspectQuestions={onInspectQuestions}
        />
      ) : (
        <div className="space-y-4">
          {/* Clean Board Filter Strip */}
          {boards.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className="inline-flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Filtrar provas por banca"
              >
                <span className="mr-1 text-xs font-medium text-[var(--text-muted)]">
                  Banca:
                </span>
                {['Todas', ...boards].map((b) => {
                  const active = boardFilter === b;
                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setBoardFilter(b)}
                      className={`min-h-[32px] rounded-md border px-3 py-1 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[var(--brand-secondary)] bg-[var(--brand-secondary)] text-white'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                      }`}
                    >
                      {b}
                    </button>
                  );
                })}
              </div>
              <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
                Exibindo {filteredCatalog.length} de {catalog.length} prova(s)
              </span>
            </div>
          )}

          {filteredCatalog.length === 0 ? (
            <div className="ui-card border-dashed p-8 text-center">
              <h2 className="ui-section-title">
                Nenhuma prova encontrada para o filtro selecionado
              </h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Altere o filtro de banca ou cadastre uma nova prova em "Adicionar prova".
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredCatalog.map((item) => {
                const active = item.activeAttempt;
                const last = item.lastAttempt;
                const best = item.bestAttempt;
                const lastAcc = last ? getExamAccuracyValue(last) : -1;
                const bestAcc = best ? getExamAccuracyValue(best) : -1;
                const activeAnsweredCount = active
                  ? Object.keys(active.answers).length
                  : 0;
                const isCesgranrio = item.banca
                  .toUpperCase()
                  .includes('CESGRANRIO');

                return (
                  <article
                    key={item.examKey}
                    className="ui-card flex flex-col justify-between overflow-hidden transition-shadow hover:shadow-[var(--shadow-sm)]"
                  >
                    {/* Subtle Top Accent Rule */}
                    <div
                      className={`h-1 w-full ${
                        isCesgranrio
                          ? 'bg-[var(--brand-secondary)]'
                          : 'bg-[var(--brand-primary)]'
                      }`}
                    />

                    <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
                      <div className="space-y-4">
                        {/* Eyebrow + Clean Status Dot */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-mono text-[11px] font-bold tracking-wider uppercase text-[var(--text-muted)]">
                            <span className="text-[var(--brand-secondary)]">
                              {item.banca}
                            </span>
                            <span>·</span>
                            <span>{item.empresa}</span>
                            <span>·</span>
                            <span>{item.ano}</span>
                            {item.isCustom && (
                              <span className="text-[var(--brand-primary-ink)]">
                                · Customizada
                              </span>
                            )}
                          </div>

                          {renderStatusIndicator(item)}
                        </div>

                        {/* Title & Subtitle */}
                        <div>
                          <h2 className="font-display text-base font-bold leading-snug text-[var(--text-primary)] sm:text-[17px]">
                            {item.examName}
                          </h2>
                          <p className="mt-1 text-xs text-[var(--text-secondary)]">
                            Conhecimentos Específicos · {item.enfase}
                          </p>
                        </div>

                        {/* Hairline-separated Metrics Row (No nested bordered card!) */}
                        <div className="grid grid-cols-3 divide-x divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] py-2.5 text-xs">
                          <div className="pr-2">
                            <div className="text-[11px] text-[var(--text-muted)]">
                              Questões
                            </div>
                            <div className="mt-0.5 font-mono font-bold text-[var(--text-primary)] tabular-nums">
                              {item.specificCount} específicas
                            </div>
                          </div>

                          <div className="px-3">
                            <div className="text-[11px] text-[var(--text-muted)]">
                              Formato
                            </div>
                            <div className="mt-0.5 font-semibold text-[var(--text-primary)]">
                              {item.questionType === 'true_false'
                                ? 'Certo / Errado'
                                : item.questionType === 'multiple_choice'
                                  ? 'Múltipla escolha'
                                  : 'Misto'}
                            </div>
                          </div>

                          <div className="pl-3">
                            <div className="text-[11px] text-[var(--text-muted)]">
                              Gabarito
                            </div>
                            <div
                              className="mt-0.5 truncate font-medium text-[var(--text-secondary)]"
                              title={item.answerKeyStatusLabel}
                            >
                              {item.answerKeyStatus === 'official_preliminary'
                                ? 'Preliminar'
                                : item.answerKeyStatus === 'pending'
                                  ? 'Pendente'
                                  : 'Validado'}
                            </div>
                          </div>
                        </div>

                        {/* Notices (only when applicable) */}
                        {item.doubtfulCount > 0 && (
                          <div className="flex items-start gap-2 border-l-2 border-[var(--status-warning)] pl-3 text-xs text-[var(--status-warning)]">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                              {item.doubtfulCount} questão(ões) com classificação duvidosa não incluída(s) automaticamente.
                            </span>
                          </div>
                        )}

                        {item.pendingAnswerKeyCount > 0 &&
                          item.gradableCount > 0 && (
                            <div className="flex items-start gap-2 border-l-2 border-[var(--status-warning)] pl-3 text-xs text-[var(--status-warning)]">
                              <FileWarning className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>
                                {item.pendingAnswerKeyCount} questão(ões) aguardando validação de gabarito.
                              </span>
                            </div>
                          )}

                        {/* Compact Real Attempt Stats */}
                        {(active || last) && (
                          <div className="space-y-1 text-xs">
                            {active && (
                              <div className="flex items-center justify-between text-[var(--brand-primary-ink)]">
                                <span className="font-semibold">
                                  Progresso salvo:
                                </span>
                                <span className="font-mono font-bold tabular-nums">
                                  {activeAnsweredCount} de{' '}
                                  {active.questionIds.length} respondidas
                                </span>
                              </div>
                            )}

                            {last && last.gradedResult && (
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--text-secondary)]">
                                <span>
                                  Última (
                                  {new Date(
                                    last.finishedAt || last.startedAt
                                  ).toLocaleDateString('pt-BR')}
                                  ):{' '}
                                  <strong className="font-mono text-[var(--text-primary)] tabular-nums">
                                    {lastAcc >= 0
                                      ? `${lastAcc.toFixed(1)}%`
                                      : '—'}
                                  </strong>
                                </span>
                                {best && bestAcc >= 0 && (
                                  <span className="inline-flex items-center gap-1 font-mono font-bold text-[var(--status-success)] tabular-nums">
                                    <Award className="h-3.5 w-3.5" />
                                    Melhor: {bestAcc.toFixed(1)}%
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Clean Action Footer */}
                      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 pt-2">
                        {active ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleResumeSavedAttempt(active.attemptId)
                              }
                              className="ui-btn-primary flex-1"
                            >
                              <Play className="h-3.5 w-3.5" />
                              <span>CONTINUAR SIMULADO</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleDeleteAttempt(active.attemptId)
                              }
                              title="Descartar progresso salvo desta tentativa"
                              aria-label={`Descartar progresso salvo de ${item.examName}`}
                              className="ui-btn-secondary !px-3 text-[var(--text-muted)] hover:text-[var(--status-error)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                            {last && (
                              <button
                                type="button"
                                onClick={() => handleViewReport(last.attemptId)}
                                className="ui-btn-secondary"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                <span>Resultado</span>
                              </button>
                            )}
                          </>
                        ) : item.completedAttempts.length > 0 && last ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStartNewExam(item)}
                              disabled={item.specificCount === 0}
                              className="ui-btn-primary flex-1"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>REFAZER SIMULADO</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleViewReport(last.attemptId)}
                              className="ui-btn-secondary"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Ver resultado</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleStartNewExam(item)}
                            disabled={item.specificCount === 0}
                            className="ui-btn-primary w-full justify-between px-4"
                          >
                            <span className="inline-flex items-center gap-2">
                              <ClipboardCheck className="h-4 w-4" />
                              <span>INICIAR SIMULADO</span>
                            </span>
                            <ArrowRight className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
