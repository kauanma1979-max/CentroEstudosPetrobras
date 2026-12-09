import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Grid3x3,
  Play,
  RotateCcw,
  Save,
  Send,
  Square,
} from 'lucide-react';
import type { QuestionRecord } from '../../types/exam';
import type { SimuladoAttemptRecord } from '../../types/simulado';
import {
  formatDurationSeconds,
  resetSimuladoAttempt,
} from '../../utils/simuladoEngine';
import { QuestionVisualAndPdfPanel } from '../QuestionVisualAndPdfPanel';

interface SimuladoExamExecutionProps {
  attempt: SimuladoAttemptRecord;
  questions: QuestionRecord[];
  isAlreadySaved: boolean;
  onSaveProgress: (attemptSnapshot: SimuladoAttemptRecord) => void;
  onFinalizeAndGrade: (attemptSnapshot: SimuladoAttemptRecord) => void;
  onExitWithoutSaving: () => void;
}

export const SimuladoExamExecution: React.FC<SimuladoExamExecutionProps> = ({
  attempt,
  questions,
  isAlreadySaved,
  onSaveProgress,
  onFinalizeAndGrade,
  onExitWithoutSaving,
}) => {
  const orderedQuestions = useMemo(() => {
    const map = new Map(questions.map((q) => [q.id, q]));
    return attempt.questionIds
      .map((id) => map.get(id))
      .filter((q): q is QuestionRecord => Boolean(q));
  }, [questions, attempt.questionIds]);

  const [currentIndex, setCurrentIndex] = useState<number>(() =>
    Math.min(
      Math.max(0, attempt.currentIndex || 0),
      Math.max(0, orderedQuestions.length - 1)
    )
  );
  const [answers, setAnswers] = useState<Record<string, string>>(
    () => ({ ...attempt.answers })
  );
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(
    () => attempt.elapsedSeconds || 0
  );
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(true);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(
    () => !isAlreadySaved
  );
  const [savedNotice, setSavedNotice] = useState<boolean>(false);

  const [showImageMap, setShowImageMap] = useState<Record<string, boolean>>({});
  const [showPdfMap, setShowPdfMap] = useState<Record<string, boolean>>({});
  const [mobileGridOpen, setMobileGridOpen] = useState(false);
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  // Active exam clock (runs only when user has it started/resumed)
  useEffect(() => {
    if (!isTimerRunning) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isTimerRunning]);

  const activeQuestion = orderedQuestions[currentIndex] || null;

  useEffect(() => {
    if (!activeQuestion) return;
    if (activeQuestion.mayNeedPdfFigure && activeQuestion.originalImagePath) {
      setShowImageMap((prev) =>
        prev[activeQuestion.id] === undefined
          ? { ...prev, [activeQuestion.id]: true }
          : prev
      );
    }
  }, [activeQuestion]);

  useEffect(() => {
    if (!confirmFinalizeOpen && !confirmResetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmFinalizeOpen(false);
        setConfirmResetOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmFinalizeOpen, confirmResetOpen]);

  useEffect(() => {
    if (!savedNotice) return;
    const t = window.setTimeout(() => setSavedNotice(false), 2400);
    return () => window.clearTimeout(t);
  }, [savedNotice]);

  const buildSnapshot = (
    nextAnswers: Record<string, string> = answers,
    nextIndex: number = currentIndex,
    nextElapsed: number = elapsedSeconds
  ): SimuladoAttemptRecord => ({
    ...attempt,
    answers: nextAnswers,
    currentIndex: nextIndex,
    elapsedSeconds: nextElapsed,
    updatedAt: new Date().toISOString(),
  });

  const handleSelectChoice = (questionId: string, choice: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: choice }));
    setHasUnsavedChanges(true);
    setSavedNotice(false);
  };

  const handleClearChoice = (questionId: string) => {
    if (!answers[questionId]) return;
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
    setHasUnsavedChanges(true);
    setSavedNotice(false);
  };

  const goToIndex = (idx: number) => {
    const bounded = Math.min(
      Math.max(0, idx),
      Math.max(0, orderedQuestions.length - 1)
    );
    setCurrentIndex(bounded);
  };

  const handleStartTimer = () => {
    setIsTimerRunning(true);
  };

  const handleStopTimer = () => {
    setIsTimerRunning(false);
  };

  const handlePerformReset = () => {
    const resetDraft = resetSimuladoAttempt(buildSnapshot());
    setAnswers(resetDraft.answers);
    setCurrentIndex(0);
    setElapsedSeconds(0);
    setIsTimerRunning(false);
    setHasUnsavedChanges(isAlreadySaved);
    setSavedNotice(false);
    setConfirmResetOpen(false);
  };

  const handleRequestReset = () => {
    if (Object.keys(answers).length === 0 && elapsedSeconds === 0) {
      handlePerformReset();
      return;
    }
    setConfirmResetOpen(true);
  };

  const handleExplicitSave = () => {
    onSaveProgress(buildSnapshot());
    setHasUnsavedChanges(false);
    setSavedNotice(true);
  };

  const answeredCount = useMemo(
    () =>
      orderedQuestions.filter((q) => Boolean(answers[q.id]?.trim())).length,
    [orderedQuestions, answers]
  );
  const pendingCount = orderedQuestions.length - answeredCount;
  const fillPct =
    orderedQuestions.length > 0
      ? (answeredCount / orderedQuestions.length) * 100
      : 0;

  if (!activeQuestion) {
    return (
      <div className="ui-card p-8 text-center">
        <h2 className="ui-section-title">
          Não foi possível carregar as questões deste simulado
        </h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Nenhuma questão de Conhecimentos Específicos foi encontrada para esta tentativa.
        </p>
        <button
          type="button"
          onClick={onExitWithoutSaving}
          className="ui-btn-secondary mt-4"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar sem salvar
        </button>
      </div>
    );
  }

  const isCebraspe =
    activeQuestion.questionType === 'true_false' ||
    activeQuestion.banca.toUpperCase().includes('CEBRASPE');

  const registeredAlternatives = activeQuestion.alternatives || [];
  const currentChoice = answers[activeQuestion.id] || '';
  const contextText = (
    activeQuestion.contextTextNormalized ||
    activeQuestion.contextText ||
    ''
  ).trim();
  const statementText = (
    activeQuestion.statementWithoutNumber ||
    activeQuestion.questionTextNormalized ||
    activeQuestion.questionText ||
    ''
  ).trim();
  const showContextFirst = activeQuestion.showContextFirst ?? Boolean(contextText);

  const renderChoiceButtons = () => {
    if (isCebraspe) {
      const options = [
        {
          label: 'Certo',
          text: 'Julgamento afirmativo conforme o comando do item.',
        },
        {
          label: 'Errado',
          text: 'Julgamento negativo conforme o comando do item.',
        },
      ];
      return (
        <div
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          role="radiogroup"
          aria-label={`Julgamento da questão ${activeQuestion.questao}`}
        >
          {options.map((opt) => {
            const isSelected = currentChoice === opt.label;
            return (
              <button
                key={opt.label}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleSelectChoice(activeQuestion.id, opt.label)}
                className={`group flex min-h-[58px] items-center gap-3.5 rounded-xl border px-4 py-3.5 text-left transition-all ${
                  isSelected
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] shadow-[var(--shadow-xs)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isSelected
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]'
                      : 'border-[var(--border-strong)] bg-white group-hover:border-slate-400'
                  }`}
                  aria-hidden="true"
                >
                  {isSelected && <span className="h-2 w-2 rounded-full bg-white" />}
                </span>
                <div className="min-w-0">
                  <div
                    className={`font-display text-sm font-bold ${
                      isSelected
                        ? 'text-[var(--brand-primary-ink)]'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {opt.text}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      );
    }

    if (registeredAlternatives.length > 0) {
      return (
        <div
          className="space-y-2.5"
          role="radiogroup"
          aria-label={`Alternativas da questão ${activeQuestion.questao}`}
        >
          {registeredAlternatives.map((alt) => {
            const isSelected = currentChoice === alt.label;
            return (
              <button
                key={alt.label}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleSelectChoice(activeQuestion.id, alt.label)}
                className={`group flex min-h-[52px] w-full items-start gap-3.5 rounded-xl border px-4 py-3.5 text-left transition-all ${
                  isSelected
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] shadow-[var(--shadow-xs)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold transition-colors ${
                    isSelected
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] group-hover:border-[var(--border-strong)] group-hover:text-[var(--text-primary)]'
                  }`}
                >
                  {alt.label}
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-line text-[14.5px] leading-relaxed text-[var(--text-primary)]">
                  {alt.text}
                </span>
              </button>
            );
          })}
        </div>
      );
    }

    return (
      <div className="space-y-3">
        <div className="flex items-start gap-2 border-l-2 border-[var(--border-strong)] pl-3.5 text-xs text-[var(--text-secondary)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          <span>
            As alternativas textuais desta prova customizada não estão digitalizadas. Consulte o caderno original e selecione a letra abaixo.
          </span>
        </div>
        <div
          className="flex flex-wrap gap-2"
          role="radiogroup"
          aria-label={`Opções da questão ${activeQuestion.questao}`}
        >
          {['A', 'B', 'C', 'D', 'E'].map((letter) => {
            const isSelected = currentChoice === letter;
            return (
              <button
                key={letter}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleSelectChoice(activeQuestion.id, letter)}
                className={`inline-flex min-h-[46px] min-w-[54px] items-center justify-center rounded-lg border font-mono text-sm font-bold transition-colors ${
                  isSelected
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                {letter}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderQuestionGrid = () => (
    <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-6 lg:grid-cols-5">
      {orderedQuestions.map((q, idx) => {
        const chosen = answers[q.id]?.trim();
        const isCurrent = idx === currentIndex;
        return (
          <button
            key={q.id}
            type="button"
            onClick={() => {
              goToIndex(idx);
              setMobileGridOpen(false);
            }}
            aria-label={`Ir para questão original ${q.questao} (${idx + 1} de ${orderedQuestions.length})${
              chosen ? `, respondida: ${chosen}` : ', em branco'
            }`}
            aria-current={isCurrent ? 'step' : undefined}
            className={`relative flex min-h-[42px] flex-col items-center justify-center rounded-lg border px-1 py-1 font-mono text-xs transition-all tabular-nums ${
              isCurrent
                ? 'border-[var(--brand-secondary)] bg-[var(--brand-secondary)] font-bold text-white shadow-[var(--shadow-xs)]'
                : chosen
                  ? 'border-[var(--brand-primary)]/45 bg-[var(--brand-primary-soft)] font-semibold text-[var(--brand-primary-ink)] hover:border-[var(--brand-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]'
            }`}
          >
            <span>{q.questao}</span>
            {chosen && (
              <span
                className={`text-[9px] leading-none font-bold ${
                  isCurrent ? 'text-cyan-200' : 'text-[var(--brand-primary-ink)]'
                }`}
              >
                {chosen === 'Certo' ? 'C' : chosen === 'Errado' ? 'E' : chosen}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Focused CBT Command Bar — Strict Secrecy, Explicit Session Controls */}
      <section
        className="ui-card exam-session-toolbar overflow-hidden"
        aria-label="Controles do simulado em execução"
      >
        <div className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          {/* Left: Return without saving + Exam Context */}
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onExitWithoutSaving}
                title="Voltar para a lista de simulados sem salvar alterações desta sessão"
                aria-label="Voltar sem salvar o simulado"
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                <span>Voltar sem salvar</span>
              </button>

              <span className="text-[11px] font-semibold tracking-wider uppercase text-[var(--brand-primary-ink)]">
                Conhecimentos Específicos
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                · {attempt.banca} · {attempt.empresa} ({attempt.ano})
              </span>
            </div>

            <h1 className="font-display text-lg font-bold tracking-tight text-[var(--text-primary)] sm:text-xl">
              {attempt.examName}
            </h1>
          </div>

          {/* Right: Timer Controls (Iniciar / Parar / Zerar) + Save + Finalize */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Timer & Session Playback Strip */}
            <div
              className="inline-flex items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)]/70 p-1"
              role="group"
              aria-label="Controles do cronômetro e reinício do simulado"
            >
              <div
                className="flex items-center gap-1.5 px-2.5 font-mono text-xs font-bold text-[var(--text-primary)] tabular-nums"
                title={
                  isTimerRunning
                    ? 'Cronômetro em andamento'
                    : 'Cronômetro parado'
                }
              >
                <Clock
                  className={`h-3.5 w-3.5 ${
                    isTimerRunning
                      ? 'text-[var(--brand-primary)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                />
                <span>{formatDurationSeconds(elapsedSeconds)}</span>
                <span className="hidden text-[10px] font-medium text-[var(--text-muted)] sm:inline">
                  {isTimerRunning ? '· Ativo' : '· Parado'}
                </span>
              </div>

              <div className="mx-1 h-5 w-px bg-[var(--border-strong)]" aria-hidden="true" />

              <button
                type="button"
                onClick={handleStartTimer}
                disabled={isTimerRunning}
                title="Iniciar / retomar cronômetro do simulado"
                aria-label="Iniciar simulado"
                className={`inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  isTimerRunning
                    ? 'bg-[var(--brand-primary-soft)] text-[var(--brand-primary-ink)] opacity-75 cursor-default'
                    : 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)] hover:bg-[var(--brand-primary)] hover:text-white'
                }`}
              >
                <Play className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Iniciar</span>
              </button>

              <button
                type="button"
                onClick={handleStopTimer}
                disabled={!isTimerRunning}
                title="Parar / pausar cronômetro do simulado"
                aria-label="Parar simulado"
                className={`ml-1 inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  !isTimerRunning
                    ? 'bg-[var(--bg-surface)] text-[var(--text-muted)] opacity-75 cursor-default'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Square className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Parar</span>
              </button>

              <button
                type="button"
                onClick={handleRequestReset}
                title="Zerar marcações e cronômetro do simulado"
                aria-label="Zerar simulado"
                className="ml-1 inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--status-error)]"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Zerar</span>
              </button>
            </div>

            {/* Save Progress Only When Needed */}
            <button
              type="button"
              onClick={handleExplicitSave}
              title="Salvar o andamento atual para continuar depois"
              aria-label="Salvar progresso do simulado"
              className={`ui-btn-secondary ${
                savedNotice
                  ? '!border-[var(--brand-primary)] !bg-[var(--brand-primary-soft)] !text-[var(--brand-primary-ink)]'
                  : ''
              }`}
            >
              {savedNotice ? (
                <>
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>Salvo</span>
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {hasUnsavedChanges ? 'Salvar progresso' : 'Progresso salvo'}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setConfirmFinalizeOpen(true)}
              className="ui-btn-primary exam-finalize-btn"
            >
              <Send className="h-3.5 w-3.5 shrink-0" />
              <span>FINALIZAR E CORRIGIR</span>
            </button>
          </div>
        </div>

        {/* Sleek Integrated Progress Strip */}
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/40 px-4 py-2.5 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2.5 font-mono tabular-nums">
              <span className="font-bold text-[var(--text-primary)]">
                Questão original: {activeQuestion.questao}
              </span>
              <span className="text-[var(--border-strong)]" aria-hidden="true">
                ·
              </span>
              <span className="font-semibold text-[var(--brand-primary-ink)]">
                Progresso: {currentIndex + 1} de {orderedQuestions.length}
              </span>
            </div>

            <div className="font-mono text-[var(--text-secondary)] tabular-nums">
              Respondidas:{' '}
              <strong className="text-[var(--text-primary)]">
                {answeredCount}
              </strong>{' '}
              de {orderedQuestions.length} · Pendentes:{' '}
              <strong className="text-[var(--text-primary)]">
                {pendingCount}
              </strong>
            </div>
          </div>

          <div
            className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={orderedQuestions.length}
            aria-valuenow={answeredCount}
            aria-label={`Preenchimento do simulado: ${answeredCount} de ${orderedQuestions.length} questões respondidas`}
          >
            <div
              className="exam-progress-fill h-full rounded-full transition-all duration-200"
              style={{ width: `${fillPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* Mobile Question Map Toggle */}
      <div className="lg:hidden">
        <button
          type="button"
          onClick={() => setMobileGridOpen((o) => !o)}
          className="ui-btn-secondary w-full justify-between"
          aria-expanded={mobileGridOpen}
        >
          <span className="inline-flex items-center gap-2">
            <Grid3x3 className="h-4 w-4 text-[var(--brand-primary-ink)]" />
            <span>
              Cartão de questões ({answeredCount}/{orderedQuestions.length}{' '}
              respondidas)
            </span>
          </span>
          <span className="font-mono text-xs text-[var(--text-muted)]">
            {mobileGridOpen ? 'Ocultar' : 'Expandir'}
          </span>
        </button>

        {mobileGridOpen && (
          <div className="ui-card mt-2.5 p-4">
            <div className="mb-3 flex flex-wrap items-center gap-4 text-[11px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[var(--brand-secondary)]" />
                Atual
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs border border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]" />
                Respondida
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs border border-[var(--border-subtle)] bg-white" />
                Em branco
              </span>
            </div>
            {renderQuestionGrid()}
          </div>
        )}
      </div>

      {/* Main Two-Zone Reading & Navigation Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Reading Canvas */}
        <article className="ui-card exam-reading-canvas flex flex-col justify-between p-5 sm:p-8 lg:col-span-8">
          <div className="max-w-[74ch] space-y-6">
            {/* Clean Question Eyebrow */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3.5">
              <div className="flex items-baseline gap-2.5">
                <h2 className="font-display text-base font-bold text-[var(--brand-secondary)] sm:text-lg">
                  Questão {activeQuestion.questao}
                </h2>
                <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
                  ({currentIndex + 1} de {orderedQuestions.length})
                </span>
              </div>

              <span
                className={`font-mono text-xs font-semibold ${
                  currentChoice
                    ? 'text-[var(--brand-primary-ink)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {currentChoice
                  ? `Opção selecionada: ${currentChoice}`
                  : 'Não respondida'}
              </span>
            </div>

            {/* Common Context (clean editorial quote rule — no nested bordered box) */}
            {showContextFirst && contextText && (
              <div className="border-l-2 border-[var(--border-strong)] pl-4">
                <div className="ui-kicker mb-1.5">Texto / Contexto Comum</div>
                <p className="whitespace-pre-line text-sm leading-[1.65] text-[var(--text-secondary)]">
                  {contextText}
                </p>
              </div>
            )}

            {/* Integral Question Statement */}
            <div className="whitespace-pre-line text-[15.5px] leading-[1.7] text-[var(--text-primary)]">
              {statementText ||
                (activeQuestion.exigencia
                  ? `Registro da Central de Provas (sem enunciado completo cadastrado): ${activeQuestion.exigencia}`
                  : 'Enunciado textual não disponível; utilize o recorte original ou PDF específico abaixo.')}
            </div>

            {!showContextFirst && contextText && (
              <div className="border-l-2 border-[var(--border-strong)] pl-4">
                <div className="ui-kicker mb-1.5">Contexto Complementar</div>
                <p className="whitespace-pre-line text-sm leading-[1.65] text-[var(--text-secondary)]">
                  {contextText}
                </p>
              </div>
            )}

            {/* Original Images, Reduced Specific PDF, Periodic Table PDF */}
            {(activeQuestion.originalImagePath ||
              activeQuestion.specificPdfPath ||
              activeQuestion.referenceMaterialPath) && (
              <QuestionVisualAndPdfPanel
                question={activeQuestion}
                showOriginalImage={Boolean(showImageMap[activeQuestion.id])}
                onToggleOriginalImage={() =>
                  setShowImageMap((prev) => ({
                    ...prev,
                    [activeQuestion.id]: !prev[activeQuestion.id],
                  }))
                }
                showSpecificPdf={Boolean(showPdfMap[activeQuestion.id])}
                onToggleSpecificPdf={() =>
                  setShowPdfMap((prev) => ({
                    ...prev,
                    [activeQuestion.id]: !prev[activeQuestion.id],
                  }))
                }
              />
            )}

            {/* Alternatives / Judgment Selection */}
            <div className="pt-1">
              <div className="ui-kicker mb-3">
                {isCebraspe ? 'Julgamento do Item' : 'Selecione uma alternativa'}
              </div>
              {renderChoiceButtons()}
            </div>
          </div>

          {/* Bottom Question Navigation Footer */}
          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={currentIndex <= 0}
                onClick={() => goToIndex(currentIndex - 1)}
                className="ui-btn-secondary"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>ANTERIOR</span>
              </button>

              <button
                type="button"
                disabled={!currentChoice}
                onClick={() => handleClearChoice(activeQuestion.id)}
                className="ui-btn-secondary"
              >
                <Eraser className="h-3.5 w-3.5" />
                <span>Limpar resposta</span>
              </button>
            </div>

            <div>
              {currentIndex < orderedQuestions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => goToIndex(currentIndex + 1)}
                  className="ui-btn-primary"
                >
                  <span>PRÓXIMA</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmFinalizeOpen(true)}
                  className="ui-btn-primary"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>FINALIZAR E CORRIGIR</span>
                </button>
              )}
            </div>
          </div>
        </article>

        {/* Desktop Sticky Navigator Rail */}
        <aside
          className="hidden lg:col-span-4 lg:block"
          aria-label="Cartão de navegação das questões"
        >
          <div className="ui-card sticky top-20 p-5">
            <div className="border-b border-[var(--border-subtle)] pb-3">
              <h2 className="ui-section-title">Cartão de Questões</h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Numeração original · Clique para navegar
              </p>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3.5 text-[11px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[var(--brand-secondary)]" />
                Atual
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs border border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]" />
                Respondida ({answeredCount})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs border border-[var(--border-subtle)] bg-white" />
                Pendente ({pendingCount})
              </span>
            </div>

            <div className="mt-4 max-h-[380px] overflow-y-auto pr-1">
              {renderQuestionGrid()}
            </div>

            <div className="mt-5 space-y-2 border-t border-[var(--border-subtle)] pt-4">
              <button
                type="button"
                onClick={() => setConfirmFinalizeOpen(true)}
                className="ui-btn-primary exam-finalize-btn w-full"
              >
                <Send className="h-3.5 w-3.5" />
                <span>FINALIZAR E CORRIGIR</span>
              </button>
              <button
                type="button"
                onClick={handleExplicitSave}
                className="ui-btn-secondary w-full"
              >
                <Save className="h-3.5 w-3.5" />
                <span>
                  {savedNotice ? 'Progresso salvo!' : 'Salvar progresso'}
                </span>
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Confirmation Modal: Finalize and Grade */}
      {confirmFinalizeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-finalize-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmFinalizeOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-xl">
            <h2
              id="confirm-finalize-title"
              className="font-display text-lg font-bold text-[var(--text-primary)]"
            >
              Finalizar e corrigir simulado?
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
              Após confirmar, a tentativa será encerrada definitivamente, salva no histórico e todas as questões serão corrigidas em conjunto.
            </p>

            <div className="mt-4 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] font-mono text-xs tabular-nums">
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[var(--text-secondary)]">
                  Questões totais
                </span>
                <strong className="text-[var(--text-primary)]">
                  {orderedQuestions.length}
                </strong>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[var(--text-secondary)]">
                  Questões respondidas
                </span>
                <strong className="text-[var(--brand-primary-ink)]">
                  {answeredCount}
                </strong>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[var(--text-secondary)]">
                  Questões não respondidas
                </span>
                <strong className="text-[var(--text-primary)]">
                  {pendingCount}
                </strong>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmFinalizeOpen(false)}
                className="ui-btn-secondary"
              >
                VOLTAR AO SIMULADO
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmFinalizeOpen(false);
                  onFinalizeAndGrade(buildSnapshot());
                }}
                className="ui-btn-primary"
              >
                CONFIRMAR FINALIZAÇÃO E CORREÇÃO
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Reset Simulado */}
      {confirmResetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-reset-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmResetOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-xl">
            <h2
              id="confirm-reset-title"
              className="font-display text-lg font-bold text-[var(--text-primary)]"
            >
              Zerar este simulado?
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
              Todas as alternativas marcadas nesta sessão serão limpas, o cronômetro voltará para 00:00 e você retornará à primeira questão. O histórico de tentativas anteriores concluídas será preservado.
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="ui-btn-secondary"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handlePerformReset}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-[var(--status-error)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Zerar simulado
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
