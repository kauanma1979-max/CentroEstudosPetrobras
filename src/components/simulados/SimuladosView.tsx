import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpenCheck,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  FileWarning,
  History,
  Play,
  RotateCcw,
  Save,
  Search,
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
} from '../../utils/simuladoEngine';
import { DashboardMetricCard } from '../ui/DashboardMetricCard';
import { ExamCard, PASTEL_SEQUENCE } from '../ui/ExamCard';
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
  attempts: SimuladoAttemptRecord[];
  setAttempts: React.Dispatch<React.SetStateAction<SimuladoAttemptRecord[]>>;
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

type SortOption = 'recent' | 'oldest' | 'questions_desc' | 'name_asc';

export const SimuladosView: React.FC<SimuladosViewProps> = ({
  questions,
  provasMeta,
  studiesMap,
  attempts,
  setAttempts,
  onInspectQuestions,
  onNavigateToPlatformTab,
}) => {
  const [hubSubTab, setHubSubTab] = useState<'provas' | 'historico'>('provas');
  const [boardFilter, setBoardFilter] = useState<string>('Todas');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortOption>('recent');
  const [mode, setMode] = useState<'hub' | 'executing' | 'report'>('hub');
  const [draftAttempt, setDraftAttempt] =
    useState<SimuladoAttemptRecord | null>(null);
  const [reportAttemptId, setReportAttemptId] = useState<string | null>(null);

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

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = catalog.filter((c) => {
      if (boardFilter !== 'Todas' && c.banca !== boardFilter) return false;
      if (!q) return true;
      return (
        c.examName.toLowerCase().includes(q) ||
        c.empresa.toLowerCase().includes(q) ||
        c.banca.toLowerCase().includes(q) ||
        c.enfase.toLowerCase().includes(q) ||
        c.ano.toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    if (sortBy === 'recent') {
      sorted.sort((a, b) => Number(b.ano) - Number(a.ano) || a.examName.localeCompare(b.examName));
    } else if (sortBy === 'oldest') {
      sorted.sort((a, b) => Number(a.ano) - Number(b.ano) || a.examName.localeCompare(b.examName));
    } else if (sortBy === 'questions_desc') {
      sorted.sort((a, b) => b.specificCount - a.specificCount || a.examName.localeCompare(b.examName));
    } else {
      sorted.sort((a, b) => a.examName.localeCompare(b.examName));
    }
    return sorted;
  }, [catalog, boardFilter, searchQuery, sortBy]);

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
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--brand-primary-ink)]">
          <span className="h-2 w-2 rounded-full bg-[var(--brand-primary)]" />
          Em andamento
        </span>
      );
    }
    if (item.status === 'pendente_gabarito') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--status-warning)]">
          <span className="h-2 w-2 rounded-full bg-[var(--status-warning)]" />
          Gabarito pendente
        </span>
      );
    }
    if (item.status === 'concluido_nova_tentativa') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--status-success)]">
          <span className="h-2 w-2 rounded-full bg-[var(--status-success)]" />
          Concluído
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
        <span className="h-2 w-2 rounded-full bg-slate-300" />
        Não iniciado
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header + Sub-Navigation */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="ui-page-title">SIMULADOS — CENTRAL DE PROVAS</h1>
          <p className="ui-page-subtitle">
            Realize provas anteriores de Conhecimentos Específicos em condições semelhantes às de um concurso real. Confira seu desempenho somente ao finalizar.
          </p>
        </div>

        <div
          className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
          role="tablist"
          aria-label="Navegação da aba Simulados"
        >
          <button
            type="button"
            role="tab"
            aria-selected={hubSubTab === 'provas'}
            onClick={() => setHubSubTab('provas')}
            className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              hubSubTab === 'provas'
                ? 'bg-[var(--brand-primary)] text-white shadow-[var(--shadow-xs)]'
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
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              hubSubTab === 'historico'
                ? 'bg-[var(--brand-primary)] text-white shadow-[var(--shadow-xs)]'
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

      {/* Cognify 3-Card Telemetry Strip */}
      <section
        className="grid grid-cols-1 gap-4 sm:grid-cols-3"
        aria-label="Resumo geral de simulados"
      >
        <DashboardMetricCard
          tone="pastel-blue"
          icon={BookOpenCheck}
          label="Provas disponíveis"
          value={catalog.length}
          subtitle={`${totalSpecificQuestions} questões específicas catalogadas`}
        />
        <DashboardMetricCard
          tone="pastel-lilac"
          icon={Save}
          label="Progresso salvo"
          value={inProgressCatalogItems.length}
          subtitle="Tentativa(s) em andamento salvas sob demanda"
        />
        <DashboardMetricCard
          tone="pastel-green"
          icon={CheckCircle2}
          label="Simulados concluídos"
          value={completedAttempts.length}
          subtitle="Tentativa(s) finalizadas e corrigidas"
        />
      </section>

      {/* Saved In-Progress Resume Strip */}
      {hubSubTab === 'provas' && inProgressCatalogItems.length > 0 && (
        <section
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DDD6FE] bg-[#F6F3FF] px-5 py-3.5"
          aria-label="Simulados salvos em andamento"
        >
          <div className="text-xs">
            <strong className="text-[var(--brand-primary-ink)]">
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
                  className="ui-btn-primary !min-h-[36px] !px-3.5 !py-1.5"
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
        <div className="space-y-5">
          {/* MindMarket Search + Board Filter + Sort Bar */}
          <div className="ui-card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
              <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar prova, empresa, ano ou ênfase..."
                  aria-label="Buscar simulado por nome, empresa, ano ou ênfase"
                  className="ui-input !min-h-[38px] pl-9 text-xs"
                />
              </div>

              {boards.length > 1 && (
                <div
                  className="inline-flex flex-wrap items-center gap-1.5"
                  role="group"
                  aria-label="Filtrar provas por banca"
                >
                  {['Todas', ...boards].map((b) => {
                    const active = boardFilter === b;
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setBoardFilter(b)}
                        className={`min-h-[36px] rounded-xl border px-3 py-1 text-xs font-semibold transition-colors ${
                          active
                            ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        {b}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
                {filteredCatalog.length}/{catalog.length} provas
              </span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Ordenar cadernos de prova"
                className="ui-select !min-h-[36px] !w-auto text-xs"
              >
                <option value="recent">Mais recentes</option>
                <option value="oldest">Mais antigas</option>
                <option value="questions_desc">Mais questões</option>
                <option value="name_asc">Ordem alfabética</option>
              </select>
            </div>
          </div>

          {filteredCatalog.length === 0 ? (
            <div className="ui-card border-dashed p-8 text-center">
              <h2 className="ui-section-title">
                Nenhuma prova encontrada para os filtros selecionados
              </h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Altere a busca ou o filtro de banca para visualizar os cadernos disponíveis.
              </p>
              {(boardFilter !== 'Todas' || searchQuery.trim() !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setBoardFilter('Todas');
                    setSearchQuery('');
                  }}
                  className="ui-btn-secondary mt-4"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          ) : (
            /* MindMarket Didactic Pastel Grid */
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {filteredCatalog.map((item, idx) => {
                const active = item.activeAttempt;
                const last = item.lastAttempt;
                const best = item.bestAttempt;
                const lastAcc = last ? getExamAccuracyValue(last) : -1;
                const bestAcc = best ? getExamAccuracyValue(best) : -1;
                const activeAnsweredCount = active
                  ? Object.keys(active.answers).length
                  : 0;
                const pastel = PASTEL_SEQUENCE[idx % PASTEL_SEQUENCE.length];

                const formatLabel =
                  item.questionType === 'true_false'
                    ? 'Certo / Errado'
                    : item.questionType === 'multiple_choice'
                      ? 'Múltipla escolha'
                      : 'Misto';

                const keyLabel =
                  item.answerKeyStatus === 'official_preliminary'
                    ? 'Gabarito preliminar'
                    : item.answerKeyStatus === 'pending'
                      ? 'Gabarito pendente'
                      : 'Gabarito validado';

                const progressCurrent = active
                  ? activeAnsweredCount
                  : item.completedAttempts.length > 0
                    ? best && bestAcc >= 0
                      ? Math.round(bestAcc)
                      : 100
                    : 0;

                const progressTotal = active
                  ? active.questionIds.length
                  : item.completedAttempts.length > 0
                    ? 100
                    : item.specificCount;

                const progressLabel = active
                  ? 'Progresso salvo'
                  : item.completedAttempts.length > 0
                    ? best && bestAcc >= 0
                      ? 'Melhor aproveitamento (%)'
                      : 'Simulado concluído'
                    : 'Não iniciado';

                return (
                  <ExamCard
                    key={item.examKey}
                    pastel={pastel}
                    bannerTitle={`${item.empresa} ${item.ano}`}
                    categoryTag={item.banca}
                    secondaryTag={item.isCustom ? 'Custom' : `${item.specificCount}q`}
                    metaLine={`${item.specificCount} específicas · ${formatLabel} · ${keyLabel}`}
                    statusIndicator={renderStatusIndicator(item)}
                    title={item.examName}
                    subtitle={`Conhecimentos Específicos · ${item.enfase}`}
                    progressCurrent={progressCurrent}
                    progressTotal={progressTotal}
                    progressLabel={progressLabel}
                    progressColor={active ? 'violet' : 'green'}
                    notices={
                      <>
                        {item.doubtfulCount > 0 && (
                          <div className="flex items-start gap-2 border-l-2 border-[var(--status-warning)] pl-2.5 text-[11px] text-[var(--status-warning)]">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                              {item.doubtfulCount} questão(ões) duvidosa(s) excluída(s).
                            </span>
                          </div>
                        )}
                        {item.pendingAnswerKeyCount > 0 &&
                          item.gradableCount > 0 && (
                            <div className="flex items-start gap-2 border-l-2 border-[var(--status-warning)] pl-2.5 text-[11px] text-[var(--status-warning)]">
                              <FileWarning className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>
                                {item.pendingAnswerKeyCount} questão(ões) aguardando gabarito.
                              </span>
                            </div>
                          )}
                      </>
                    }
                    extraStats={
                      last && last.gradedResult ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                          <span>
                            Última (
                            {new Date(
                              last.finishedAt || last.startedAt
                            ).toLocaleDateString('pt-BR')}
                            ):{' '}
                            <strong className="font-mono text-[var(--text-primary)] tabular-nums">
                              {lastAcc >= 0 ? `${lastAcc.toFixed(1)}%` : '—'}
                            </strong>
                          </span>
                          {best && bestAcc >= 0 && (
                            <span className="inline-flex items-center gap-1 font-mono font-bold text-[var(--status-success)] tabular-nums">
                              <Award className="h-3.5 w-3.5" />
                              Melhor: {bestAcc.toFixed(1)}%
                            </span>
                          )}
                        </div>
                      ) : null
                    }
                    footer={
                      active ? (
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
                      )
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
