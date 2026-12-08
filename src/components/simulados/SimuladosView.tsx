import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  FileWarning,
  History,
  Play,
  RotateCcw,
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
  abandonSimuladoAttempt,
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
  const [mode, setMode] = useState<'hub' | 'executing' | 'report'>('hub');
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);

  useEffect(() => {
    saveSimuladoAttemptsToStorage(attempts);
  }, [attempts]);

  const catalog = useMemo(
    () => buildSimuladoExamCatalog(questions, provasMeta, attempts),
    [questions, provasMeta, attempts]
  );

  const activeAttempt = useMemo(
    () => attempts.find((a) => a.attemptId === activeAttemptId) || null,
    [attempts, activeAttemptId]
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

  const handleStartNewExam = (item: SimuladoExamCatalogItem) => {
    if (item.specificQuestions.length === 0) return;
    // If there is an existing in_progress attempt and user clicks "Nova tentativa",
    // preserve previous completed attempts and keep or abandon? Here we only offer
    // CONTINUAR SIMULADO when activeAttempt exists; starting fresh creates a new attempt!
    const created = createSimuladoAttempt(item);
    setAttempts((prev) => [created, ...prev]);
    setActiveAttemptId(created.attemptId);
    setMode('executing');
  };

  const handleResumeAttempt = (attemptId: string) => {
    setActiveAttemptId(attemptId);
    setMode('executing');
  };

  const handleViewReport = (attemptId: string) => {
    setActiveAttemptId(attemptId);
    setMode('report');
  };

  const handleUpdateExecutionAttempt = (updated: SimuladoAttemptRecord) => {
    upsertAttempt(updated);
  };

  const handleFinalizeAndGrade = (attemptSnapshot: SimuladoAttemptRecord) => {
    const graded = gradeSimuladoAttempt(
      attemptSnapshot,
      questions,
      attemptSnapshot.elapsedSeconds
    );
    upsertAttempt(graded);
    setActiveAttemptId(graded.attemptId);
    setMode('report');
  };

  const handleAbandonExecution = (attemptSnapshot: SimuladoAttemptRecord) => {
    const abandoned = abandonSimuladoAttempt(attemptSnapshot);
    upsertAttempt(abandoned);
    setActiveAttemptId(null);
    setMode('hub');
  };

  const handleExitExecutionToHub = (attemptSnapshot: SimuladoAttemptRecord) => {
    upsertAttempt(attemptSnapshot);
    setActiveAttemptId(null);
    setMode('hub');
  };

  const handleRetakeByExamKey = (examKey: string) => {
    const item = catalog.find((c) => c.examKey === examKey);
    if (!item) {
      setMode('hub');
      return;
    }
    if (item.activeAttempt) {
      handleResumeAttempt(item.activeAttempt.attemptId);
      return;
    }
    handleStartNewExam(item);
  };

  const handleDeleteAttempt = (attemptId: string) => {
    setAttempts((prev) => prev.filter((a) => a.attemptId !== attemptId));
    if (activeAttemptId === attemptId) {
      setActiveAttemptId(null);
      setMode('hub');
    }
  };

  if (mode === 'executing' && activeAttempt) {
    return (
      <SimuladoExamExecution
        attempt={activeAttempt}
        questions={questions}
        onUpdateAttempt={handleUpdateExecutionAttempt}
        onFinalizeAndGrade={handleFinalizeAndGrade}
        onAbandonAttempt={handleAbandonExecution}
        onExitToHub={handleExitExecutionToHub}
      />
    );
  }

  if (mode === 'report' && activeAttempt) {
    return (
      <SimuladoResultReport
        attempt={activeAttempt}
        allQuestions={questions}
        studiesMap={studiesMap}
        onBackToHub={() => {
          setActiveAttemptId(null);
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
  const completedAttemptsCount = attempts.filter(
    (a) => a.status === 'completed'
  ).length;

  const renderStatusIndicator = (item: SimuladoExamCatalogItem) => {
    if (item.status === 'em_andamento') {
      return (
        <span className="inline-flex items-center gap-1 rounded border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--brand-primary-ink)]">
          Situação: {item.statusLabel}
        </span>
      );
    }
    if (item.status === 'pendente_gabarito') {
      return (
        <span className="inline-flex items-center gap-1 rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--status-warning)]">
          Situação: {item.statusLabel}
        </span>
      );
    }
    if (item.status === 'concluido_nova_tentativa') {
      return (
        <span className="inline-flex items-center gap-1 rounded border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--status-success)]">
          <CheckCircle2 className="h-3 w-3" />
          Situação: {item.statusLabel}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
        Situação: {item.statusLabel}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Landing Header (§3 Exact Copy) */}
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
            Provas disponíveis ({catalog.length})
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
            <span>Histórico e Disciplinas ({attempts.length})</span>
          </button>
        </div>
      </div>

      {/* Quick KPI Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="ui-card p-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">
            Provas identificadas automaticamente
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {catalog.length}
          </div>
          <div className="mt-0.5 text-xs text-[var(--text-muted)]">
            {totalSpecificQuestions} questões de Conhecimentos Específicos
          </div>
        </div>

        <div className="ui-card p-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">
            Simulados em andamento
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[var(--brand-primary-ink)] tabular-nums">
            {inProgressCatalogItems.length}
          </div>
          <div className="mt-0.5 text-xs text-[var(--text-muted)]">
            Progresso salvo automaticamente no navegador
          </div>
        </div>

        <div className="ui-card p-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">
            Tentativas concluídas e corrigidas
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[var(--status-success)] tabular-nums">
            {completedAttemptsCount}
          </div>
          <div className="mt-0.5 text-xs text-[var(--text-muted)]">
            Histórico independente de revisões avulsas
          </div>
        </div>
      </div>

      {/* Resume Banner for Active In-Progress Attempts (§10) */}
      {hubSubTab === 'provas' && inProgressCatalogItems.length > 0 && (
        <section
          className="rounded-xl border border-[var(--status-info-border)] bg-[var(--status-info-bg)] p-4"
          aria-label="Simulados em andamento"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-bold text-[var(--brand-secondary)]">
                Você possui {inProgressCatalogItems.length} simulado(s) em andamento
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Retome exatamente de onde parou sem perder as alternativas já selecionadas.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {inProgressCatalogItems.map((item) => {
                const att = item.activeAttempt!;
                const answered = Object.keys(att.answers).length;
                return (
                  <button
                    key={att.attemptId}
                    type="button"
                    onClick={() => handleResumeAttempt(att.attemptId)}
                    className="ui-btn-primary"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>
                      CONTINUAR SIMULADO · {item.concursoCurto} ({answered}/
                      {att.questionIds.length})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Main Content Switch: Exams Catalog vs History & Disciplines */}
      {hubSubTab === 'historico' ? (
        <SimuladoHistorySection
          attempts={attempts}
          catalog={catalog}
          allQuestions={questions}
          onResumeAttempt={handleResumeAttempt}
          onViewReport={handleViewReport}
          onDeleteAttempt={handleDeleteAttempt}
          onInspectQuestions={onInspectQuestions}
        />
      ) : catalog.length === 0 ? (
        <div className="ui-card border-dashed p-8 text-center">
          <h2 className="ui-section-title">Nenhuma prova encontrada na base</h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Cadastre uma prova usando o botão "Adicionar prova" no topo para disponibilizá-la automaticamente aqui.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {catalog.map((item) => {
            const active = item.activeAttempt;
            const last = item.lastAttempt;
            const best = item.bestAttempt;
            const lastAcc = last ? getExamAccuracyValue(last) : -1;
            const bestAcc = best ? getExamAccuracyValue(best) : -1;
            const activeAnsweredCount = active
              ? Object.keys(active.answers).length
              : 0;

            return (
              <article
                key={item.examKey}
                className="ui-card flex flex-col justify-between p-5"
              >
                <div className="space-y-3">
                  {/* Top Metadata Row */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded bg-[var(--brand-secondary)] px-2 py-0.5 font-mono font-bold text-white">
                        {item.banca}
                      </span>
                      <span className="font-mono font-semibold text-[var(--text-secondary)]">
                        {item.empresa} · {item.ano}
                      </span>
                      {item.isCustom && (
                        <span className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                          Customizada
                        </span>
                      )}
                    </div>

                    {renderStatusIndicator(item)}
                  </div>

                  {/* Exam Name & Emphasis */}
                  <div>
                    <h2 className="font-display text-base font-bold leading-snug text-[var(--text-primary)]">
                      {item.examName}
                    </h2>
                    <div className="mt-1 text-xs text-[var(--text-secondary)]">
                      Conhecimentos Específicos · {item.enfase}
                    </div>
                  </div>

                  {/* Real Question & Answer Key Counts */}
                  <div className="ui-surface-subtle grid grid-cols-2 gap-3 p-3 text-xs">
                    <div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Questões específicas
                      </div>
                      <div className="mt-0.5 font-mono font-bold text-[var(--text-primary)] tabular-nums">
                        {item.specificCount} questões disponíveis
                      </div>
                      {item.excludedBasicCount > 0 && (
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {item.excludedBasicCount} básica(s) excluída(s)
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Gabarito e formato
                      </div>
                      <div className="mt-0.5 font-medium text-[var(--text-primary)]">
                        {item.questionType === 'true_false'
                          ? 'Certo / Errado'
                          : item.questionType === 'multiple_choice'
                            ? 'Múltipla escolha'
                            : 'Misto'}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {item.answerKeyStatusLabel}
                      </div>
                    </div>
                  </div>

                  {/* Doubtful / Pending / Missing Statements Warnings */}
                  {item.doubtfulCount > 0 && (
                    <div className="flex items-start gap-2 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-amber-950">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-warning)]" />
                      <span>
                        <strong>Pendência de classificação:</strong>{' '}
                        {item.doubtfulCount} questão(ões) não puderam ser confirmadas como Conhecimentos Específicos e não foram incluídas automaticamente.
                      </span>
                    </div>
                  )}

                  {item.pendingAnswerKeyCount > 0 &&
                    item.gradableCount > 0 && (
                      <div className="flex items-start gap-2 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-amber-950">
                        <FileWarning className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-warning)]" />
                        <span>
                          {item.pendingAnswerKeyCount} questão(ões) aguardam validação de gabarito.
                        </span>
                      </div>
                    )}

                  {/* History Summary on Card (Only real recorded attempts) */}
                  {(last || active) && (
                    <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-3 text-xs">
                      {active && (
                        <div className="flex items-center justify-between gap-2 text-[var(--brand-primary-ink)]">
                          <span className="font-semibold">
                            Tentativa em aberto:
                          </span>
                          <span className="font-mono font-bold tabular-nums">
                            {activeAnsweredCount} de {active.questionIds.length} respondidas
                          </span>
                        </div>
                      )}

                      {last && last.gradedResult && (
                        <div className="flex items-center justify-between gap-2 text-[var(--text-secondary)]">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            Última tentativa (
                            {new Date(
                              last.finishedAt || last.startedAt
                            ).toLocaleDateString('pt-BR')}
                            ):
                          </span>
                          <span className="font-mono font-bold text-[var(--text-primary)] tabular-nums">
                            {lastAcc >= 0 ? `${lastAcc.toFixed(1)}%` : '—'} (
                            {last.gradedResult.correctCount}/
                            {last.gradedResult.answeredGradableCount})
                          </span>
                        </div>
                      )}

                      {best && best.gradedResult && bestAcc >= 0 && (
                        <div className="flex items-center justify-between gap-2 text-[var(--text-secondary)]">
                          <span className="inline-flex items-center gap-1">
                            <Award className="h-3.5 w-3.5 text-[var(--status-success)]" />
                            Melhor aproveitamento ({item.completedAttempts.length} tentativa
                            {item.completedAttempts.length > 1 ? 's' : ''}):
                          </span>
                          <span className="font-mono font-bold text-[var(--status-success)] tabular-nums">
                            {bestAcc.toFixed(1)}%
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Card Action Buttons */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
                  {active ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleResumeAttempt(active.attemptId)}
                        className="ui-btn-primary flex-1"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>CONTINUAR SIMULADO</span>
                      </button>
                      {last && (
                        <button
                          type="button"
                          onClick={() => handleViewReport(last.attemptId)}
                          className="ui-btn-secondary"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Último relatório</span>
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
                      className="ui-btn-primary w-full"
                    >
                      <ClipboardCheck className="h-4 w-4" />
                      <span>INICIAR SIMULADO</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
