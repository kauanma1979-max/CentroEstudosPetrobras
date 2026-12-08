import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Flag,
  Grid3x3,
  Send,
} from 'lucide-react';
import type { QuestionRecord } from '../../types/exam';
import type { SimuladoAttemptRecord } from '../../types/simulado';
import { formatDurationSeconds } from '../../utils/simuladoEngine';
import { QuestionVisualAndPdfPanel } from '../QuestionVisualAndPdfPanel';

interface SimuladoExamExecutionProps {
  attempt: SimuladoAttemptRecord;
  questions: QuestionRecord[];
  onUpdateAttempt: (updated: SimuladoAttemptRecord) => void;
  onFinalizeAndGrade: (attemptSnapshot: SimuladoAttemptRecord) => void;
  onAbandonAttempt: (attemptSnapshot: SimuladoAttemptRecord) => void;
  onExitToHub: (attemptSnapshot: SimuladoAttemptRecord) => void;
}

export const SimuladoExamExecution: React.FC<SimuladoExamExecutionProps> = ({
  attempt,
  questions,
  onUpdateAttempt,
  onFinalizeAndGrade,
  onAbandonAttempt,
  onExitToHub,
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
  const [showImageMap, setShowImageMap] = useState<Record<string, boolean>>({});
  const [showPdfMap, setShowPdfMap] = useState<Record<string, boolean>>({});
  const [mobileGridOpen, setMobileGridOpen] = useState(false);
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);
  const [confirmAbandonOpen, setConfirmAbandonOpen] = useState(false);

  // Active exam clock (increments every second while executing)
  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Periodic autosave snapshot every 5s
  useEffect(() => {
    const syncTimer = window.setInterval(() => {
      onUpdateAttempt({
        ...attempt,
        answers,
        currentIndex,
        elapsedSeconds,
        updatedAt: new Date().toISOString(),
      });
    }, 5000);
    return () => window.clearInterval(syncTimer);
  }, [attempt, answers, currentIndex, elapsedSeconds, onUpdateAttempt]);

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
    if (!confirmFinalizeOpen && !confirmAbandonOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmFinalizeOpen(false);
        setConfirmAbandonOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmFinalizeOpen, confirmAbandonOpen]);

  const buildSnapshot = (
    nextAnswers: Record<string, string> = answers,
    nextIndex: number = currentIndex
  ): SimuladoAttemptRecord => ({
    ...attempt,
    answers: nextAnswers,
    currentIndex: nextIndex,
    elapsedSeconds,
    updatedAt: new Date().toISOString(),
  });

  const handleSelectChoice = (questionId: string, choice: string) => {
    const nextAnswers = { ...answers, [questionId]: choice };
    setAnswers(nextAnswers);
    onUpdateAttempt(buildSnapshot(nextAnswers, currentIndex));
  };

  const handleClearChoice = (questionId: string) => {
    if (!answers[questionId]) return;
    const nextAnswers = { ...answers };
    delete nextAnswers[questionId];
    setAnswers(nextAnswers);
    onUpdateAttempt(buildSnapshot(nextAnswers, currentIndex));
  };

  const goToIndex = (idx: number) => {
    const bounded = Math.min(Math.max(0, idx), Math.max(0, orderedQuestions.length - 1));
    setCurrentIndex(bounded);
    onUpdateAttempt(buildSnapshot(answers, bounded));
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
          onClick={() => onExitToHub(buildSnapshot())}
          className="ui-btn-secondary mt-4"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar à lista de simulados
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
        { label: 'Certo', text: 'Item julgado como CERTO conforme o comando da questão.' },
        { label: 'Errado', text: 'Item julgado como ERRADO conforme o comando da questão.' },
      ];
      return (
        <div
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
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
                className={`flex min-h-[52px] items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${
                  isSelected
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary-ink)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isSelected
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]'
                      : 'border-[var(--border-strong)] bg-white'
                  }`}
                  aria-hidden="true"
                >
                  {isSelected && <span className="h-2 w-2 rounded-full bg-white" />}
                </span>
                <div className="min-w-0">
                  <div className="font-display text-sm font-bold">{opt.label}</div>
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
                className={`flex min-h-[48px] w-full items-start gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${
                  isSelected
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-bold transition-colors ${
                    isSelected
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {alt.label}
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-line text-sm leading-relaxed text-[var(--text-primary)]">
                  {alt.text}
                </span>
              </button>
            );
          })}
        </div>
      );
    }

    // Fallback when a custom exam has no digitized alternative texts yet
    return (
      <div className="space-y-3">
        <div className="ui-surface-subtle flex items-start gap-2 px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          <span>
            As alternativas textuais desta prova customizada não estão digitalizadas no cadastro. Consulte o caderno original e marque a letra desejada abaixo.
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
                className={`inline-flex min-h-[44px] min-w-[52px] items-center justify-center rounded-lg border font-mono text-sm font-bold transition-colors ${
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
    <div className="grid grid-cols-5 gap-2 sm:grid-cols-6 lg:grid-cols-5">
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
              chosen ? `, respondida: ${chosen}` : ', não respondida'
            }`}
            aria-current={isCurrent ? 'step' : undefined}
            className={`relative flex min-h-[42px] flex-col items-center justify-center rounded-lg border px-1 py-1 font-mono text-xs transition-colors tabular-nums ${
              isCurrent
                ? 'border-2 border-[var(--brand-secondary)] bg-[var(--brand-secondary)] font-bold text-white'
                : chosen
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] font-semibold text-[var(--brand-primary-ink)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]'
            }`}
          >
            <span>{q.questao}</span>
            {chosen && (
              <span
                className={`text-[9px] leading-none ${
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
      {/* Exam Mode Header — Strict Secrecy (Zero correctness/key indicators) */}
      <section className="ui-card p-4 sm:p-5" aria-label="Cabeçalho do simulado em andamento">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
              <button
                type="button"
                onClick={() => onExitToHub(buildSnapshot())}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Salvar e voltar
              </button>
              <span className="font-mono font-semibold uppercase tracking-wide text-[var(--brand-primary-ink)]">
                Conhecimentos Específicos
              </span>
              <span>·</span>
              <span>{attempt.banca}</span>
              <span>·</span>
              <span>
                {attempt.empresa} ({attempt.ano})
              </span>
            </div>

            <h1 className="ui-page-title">
              SIMULADO — {attempt.examName}
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              {attempt.enfase} · Modo prova real: gabarito e correção disponíveis apenas após a finalização.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3 font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums"
              title="Tempo decorrido nesta tentativa"
            >
              <Clock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span>{formatDurationSeconds(elapsedSeconds)}</span>
            </div>

            <button
              type="button"
              onClick={() => setConfirmAbandonOpen(true)}
              className="ui-btn-secondary"
            >
              <Flag className="h-3.5 w-3.5" />
              <span>Abandonar</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmFinalizeOpen(true)}
              className="ui-btn-primary"
            >
              <Send className="h-3.5 w-3.5" />
              <span>FINALIZAR E CORRIGIR</span>
            </button>
          </div>
        </div>

        {/* Neutral Progress Strip */}
        <div className="mt-4 border-t border-[var(--border-subtle)] pt-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
              <span className="font-semibold text-[var(--text-primary)]">
                Questão original: {activeQuestion.questao}
              </span>
              <span className="text-[var(--border-strong)]" aria-hidden="true">|</span>
              <span className="font-semibold text-[var(--brand-primary-ink)]">
                Progresso: {currentIndex + 1} de {orderedQuestions.length}
              </span>
            </div>

            <div className="font-mono text-[var(--text-secondary)] tabular-nums">
              Respondidas: <strong className="text-[var(--text-primary)]">{answeredCount}</strong> de{' '}
              {orderedQuestions.length} · Pendentes:{' '}
              <strong className="text-[var(--text-primary)]">{pendingCount}</strong>
            </div>
          </div>

          <div
            className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-subtle)]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={orderedQuestions.length}
            aria-valuenow={answeredCount}
            aria-label={`Preenchimento do simulado: ${answeredCount} de ${orderedQuestions.length} questões respondidas`}
          >
            <div
              className="h-full rounded-full bg-[var(--brand-primary)] transition-all duration-200"
              style={{ width: `${fillPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* Mobile Question Navigator Toggle */}
      <div className="lg:hidden">
        <button
          type="button"
          onClick={() => setMobileGridOpen((o) => !o)}
          className="ui-btn-secondary w-full justify-between"
          aria-expanded={mobileGridOpen}
        >
          <span className="inline-flex items-center gap-2">
            <Grid3x3 className="h-4 w-4 text-[var(--brand-primary-ink)]" />
            <span>Mapa de questões ({answeredCount}/{orderedQuestions.length} respondidas)</span>
          </span>
          <span className="font-mono text-xs text-[var(--text-muted)]">
            {mobileGridOpen ? 'Ocultar' : 'Abrir'}
          </span>
        </button>

        {mobileGridOpen && (
          <div className="ui-card mt-2.5 p-4">
            <div className="mb-3 flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs bg-[var(--brand-secondary)]" />
                Atual
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs border border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]" />
                Respondida
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs border border-[var(--border-subtle)] bg-white" />
                Não respondida
              </span>
            </div>
            {renderQuestionGrid()}
          </div>
        )}
      </div>

      {/* Main Two-Zone Exam Body */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Question Card */}
        <article className="ui-card flex flex-col justify-between p-5 sm:p-6 lg:col-span-8">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-md bg-[var(--brand-secondary)] px-2.5 py-1 font-mono text-xs font-bold text-white tabular-nums">
                  Questão {activeQuestion.questao}
                </span>
                <span className="font-mono text-xs font-semibold text-[var(--text-muted)] tabular-nums">
                  ({currentIndex + 1} de {orderedQuestions.length})
                </span>
              </div>

              <span
                className={`rounded-md border px-2.5 py-1 font-mono text-xs font-semibold ${
                  currentChoice
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary-ink)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]'
                }`}
              >
                {currentChoice ? `Marcada: ${currentChoice}` : 'Não respondida'}
              </span>
            </div>

            {/* Common Context (when shown before statement) */}
            {showContextFirst && contextText && (
              <div className="ui-surface-subtle p-4">
                <div className="ui-kicker mb-1.5">Texto / Contexto Comum</div>
                <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">
                  {contextText}
                </p>
              </div>
            )}

            {/* Integral Statement */}
            <div>
              {statementText ? (
                <div className="whitespace-pre-line text-[15px] leading-relaxed text-[var(--text-primary)]">
                  {statementText}
                </div>
              ) : (
                <div className="ui-surface-subtle p-4 text-xs text-[var(--text-secondary)]">
                  {activeQuestion.exigencia
                    ? `Registro da Central de Provas (sem enunciado completo cadastrado): ${activeQuestion.exigencia}`
                    : 'Enunciado textual não disponível; utilize o recorte original ou PDF específico abaixo.'}
                </div>
              )}
            </div>

            {!showContextFirst && contextText && (
              <div className="ui-surface-subtle p-4">
                <div className="ui-kicker mb-1.5">Contexto Complementar</div>
                <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">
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
              <div className="ui-kicker mb-2.5">
                {isCebraspe ? 'Julgamento do Item' : 'Alternativas'}
              </div>
              {renderChoiceButtons()}
            </div>
          </div>

          {/* Navigation Controls Footer */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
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

            <div className="flex flex-wrap items-center gap-2">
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

        {/* Desktop Question Number Panel */}
        <aside
          className="hidden lg:col-span-4 lg:block"
          aria-label="Painel de navegação das questões"
        >
          <div className="ui-card sticky top-20 p-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="ui-section-title">Navegação da Prova</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Numeração original de Conhecimentos Específicos
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs bg-[var(--brand-secondary)]" />
                Atual
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs border border-[var(--brand-primary)] bg-[var(--brand-primary-soft)]" />
                Respondida ({answeredCount})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs border border-[var(--border-subtle)] bg-white" />
                Não respondida ({pendingCount})
              </span>
            </div>

            <div className="mt-3.5 max-h-[380px] overflow-y-auto pr-1">
              {renderQuestionGrid()}
            </div>

            <div className="mt-4 border-t border-[var(--border-subtle)] pt-3.5">
              <button
                type="button"
                onClick={() => setConfirmFinalizeOpen(true)}
                className="ui-btn-primary w-full"
              >
                <Send className="h-3.5 w-3.5" />
                <span>FINALIZAR E CORRIGIR</span>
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
              Você está prestes a finalizar o simulado.
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
              Após confirmar, não será possível alterar as marcações desta tentativa e todas as questões serão corrigidas em conjunto.
            </p>

            <div className="ui-surface-subtle mt-4 space-y-2 p-4 font-mono text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Questões totais:</span>
                <strong className="text-[var(--text-primary)]">
                  {orderedQuestions.length}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Questões respondidas:</span>
                <strong className="text-[var(--brand-primary-ink)]">
                  {answeredCount}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Questões não respondidas:</span>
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

      {/* Confirmation Modal: Abandon Attempt */}
      {confirmAbandonOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-abandon-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmAbandonOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-xl">
            <h2
              id="confirm-abandon-title"
              className="font-display text-lg font-bold text-[var(--text-primary)]"
            >
              Abandonar esta tentativa?
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
              A tentativa será marcada como abandonada e não será contabilizada como erro nem como simulado corrigido. Tentativas anteriores concluídas permanecem preservadas.
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmAbandonOpen(false)}
                className="ui-btn-secondary"
              >
                Voltar ao simulado
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmAbandonOpen(false);
                  onAbandonAttempt(buildSnapshot());
                }}
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg bg-[var(--status-error)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
              >
                Confirmar abandono
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
