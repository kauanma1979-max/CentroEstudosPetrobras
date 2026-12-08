import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronsDownUp,
  ChevronsUpDown,
  FilterX,
  Search,
} from 'lucide-react';
import type {
  AnalysisModuleId,
  Cesgranrio14QuestionAnalysis,
  QuestionStudyEntry,
  QuestionStudyMap,
  StudyStatus,
} from '../../types/cesgranrio14Analysis';
import {
  DEFAULT_STUDY_ENTRY,
  STUDY_STATUS_LABELS,
} from '../../utils/cesgranrio14Formulas';
import { QuestionDetailCard } from './QuestionDetailCard';

interface QuestionsMapModuleProps {
  questions: Cesgranrio14QuestionAnalysis[];
  studyMap: QuestionStudyMap;
  expandedIds: Record<number, boolean>;
  initialDisciplineFilter?: string;
  initialCoreFilter?: string;
  initialReasoningFilter?: string;
  initialCalcFilter?: 'all' | 'calc' | 'conceptual';
  initialQuickFilter?:
    | 'all'
    | 'review-needed'
    | 'difficult'
    | 'favorite'
    | 'alerts';
  onToggleExpand: (questionNumber: number) => void;
  onSetManyExpanded: (numbers: number[], expand: boolean) => void;
  onUpdateStudy: (
    questionNumber: number,
    patch: Partial<QuestionStudyEntry>
  ) => void;
  onNavigateModule: (moduleId: AnalysisModuleId) => void;
}

export const QuestionsMapModule: React.FC<QuestionsMapModuleProps> = ({
  questions,
  studyMap,
  expandedIds,
  initialDisciplineFilter = 'all',
  initialCoreFilter = 'all',
  initialReasoningFilter = 'all',
  initialCalcFilter = 'all',
  initialQuickFilter = 'all',
  onToggleExpand,
  onSetManyExpanded,
  onUpdateStudy,
  onNavigateModule,
}) => {
  const [search, setSearch] = useState('');
  const [disciplineFilter, setDisciplineFilter] = useState<string>(
    initialDisciplineFilter
  );
  const [coreFilter, setCoreFilter] = useState<string>(initialCoreFilter);
  const [reasoningFilter, setReasoningFilter] = useState<string>(
    initialReasoningFilter
  );
  const [calcFilter, setCalcFilter] = useState<'all' | 'calc' | 'conceptual'>(
    initialCalcFilter
  );
  const [statusFilter, setStatusFilter] = useState<'all' | StudyStatus>('all');
  const [quickFilter, setQuickFilter] = useState<
    'all' | 'review-needed' | 'difficult' | 'favorite' | 'alerts'
  >(initialQuickFilter);

  const disciplines = useMemo(
    () => Array.from(new Set(questions.map((q) => q.discipline))),
    [questions]
  );

  const thematicCores = useMemo(
    () => Array.from(new Set(questions.map((q) => q.thematicCore))),
    [questions]
  );

  const reasoningOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const q of questions) {
      map.set(q.reasoningType, q.reasoningLabel);
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [questions]);

  const stats = useMemo(() => {
    const counts = {
      nao_estudada: 0,
      em_estudo: 0,
      revisada: 0,
      dominada: 0,
      reaprender: 0,
      difficult: 0,
      favorite: 0,
    };
    for (const q of questions) {
      const entry = studyMap[q.number] || DEFAULT_STUDY_ENTRY;
      counts[entry.status] += 1;
      if (entry.difficult) counts.difficult += 1;
      if (entry.favorite) counts.favorite += 1;
    }
    return counts;
  }, [questions, studyMap]);

  const filteredQuestions = useMemo(() => {
    const term = search.trim().toLowerCase();
    return questions.filter((q) => {
      const entry = studyMap[q.number] || DEFAULT_STUDY_ENTRY;

      if (disciplineFilter !== 'all' && q.discipline !== disciplineFilter) {
        return false;
      }
      if (coreFilter !== 'all' && q.thematicCore !== coreFilter) {
        return false;
      }
      if (reasoningFilter !== 'all' && q.reasoningType !== reasoningFilter) {
        return false;
      }
      if (calcFilter === 'calc' && !q.hasCalculation) return false;
      if (calcFilter === 'conceptual' && q.hasCalculation) return false;
      if (statusFilter !== 'all' && entry.status !== statusFilter) return false;

      if (quickFilter === 'review-needed') {
        if (!entry.difficult && entry.status !== 'reaprender') return false;
      } else if (quickFilter === 'difficult' && !entry.difficult) {
        return false;
      } else if (quickFilter === 'favorite' && !entry.favorite) {
        return false;
      } else if (quickFilter === 'alerts' && !q.reviewAlert) {
        return false;
      }

      if (term) {
        const hay = [
          q.code,
          String(q.number),
          q.title,
          q.subject,
          q.discipline,
          q.thematicCore,
          q.industrialContext,
          q.scientificConceptOrFormula,
          q.commonTrap,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(term)) return false;
      }

      return true;
    });
  }, [
    questions,
    studyMap,
    search,
    disciplineFilter,
    coreFilter,
    reasoningFilter,
    calcFilter,
    statusFilter,
    quickFilter,
  ]);

  const clearAllFilters = () => {
    setSearch('');
    setDisciplineFilter('all');
    setCoreFilter('all');
    setReasoningFilter('all');
    setCalcFilter('all');
    setStatusFilter('all');
    setQuickFilter('all');
  };

  const hasActiveFilters =
    search !== '' ||
    disciplineFilter !== 'all' ||
    coreFilter !== 'all' ||
    reasoningFilter !== 'all' ||
    calcFilter !== 'all' ||
    statusFilter !== 'all' ||
    quickFilter !== 'all';

  return (
    <div className="space-y-4">
      {/* Compact Study Status Bar */}
      <div className="ui-card grid grid-cols-2 divide-x divide-y divide-[var(--border-subtle)] sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
        <div className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">Não estudadas</div>
          <div className="mt-0.5 font-mono text-xl font-bold text-[var(--text-primary)] tabular-nums">
            {stats.nao_estudada}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">Em estudo</div>
          <div className="mt-0.5 font-mono text-xl font-bold text-[var(--text-primary)] tabular-nums">
            {stats.em_estudo}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">Revisadas</div>
          <div className="mt-0.5 font-mono text-xl font-bold text-[var(--brand-primary-ink)] tabular-nums">
            {stats.revisada}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">Dominadas</div>
          <div className="mt-0.5 font-mono text-xl font-bold text-[var(--status-success)] tabular-nums">
            {stats.dominada}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">Precisa reaprender</div>
          <div className="mt-0.5 font-mono text-xl font-bold text-[var(--status-error)] tabular-nums">
            {stats.reaprender}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-xs text-[var(--text-muted)]">Difíceis · Favoritas</div>
          <div className="mt-0.5 font-mono text-xl font-bold text-[var(--brand-accent)] tabular-nums">
            {stats.difficult} · {stats.favorite}
          </div>
        </div>
      </div>

      {/* Filters Panel */}
      <section className="ui-card space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="ui-section-title">
              Mapa das 40 Questões Específicas (Q21 a Q60)
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Exibindo <strong className="font-mono tabular-nums">{filteredQuestions.length}</strong> de{' '}
              <strong className="font-mono tabular-nums">{questions.length}</strong> questões específicas. Abrir uma questão não a marca automaticamente como revisada ou errada.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onSetManyExpanded(
                  filteredQuestions.map((q) => q.number),
                  true
                )
              }
              className="ui-btn-secondary text-xs"
            >
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0" />
              Expandir filtradas
            </button>
            <button
              type="button"
              onClick={() =>
                onSetManyExpanded(
                  filteredQuestions.map((q) => q.number),
                  false
                )
              }
              className="ui-btn-secondary text-xs"
            >
              <ChevronsDownUp className="h-3.5 w-3.5 shrink-0" />
              Recolher
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="ui-btn-secondary text-xs text-[var(--status-error)]"
              >
                <FilterX className="h-3.5 w-3.5 shrink-0" />
                Limpar filtros
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nº (ex: 44), assunto ou fórmula..."
              aria-label="Buscar no mapa das 40 questões específicas"
              className="ui-input pl-8"
            />
          </div>

          <select
            aria-label="Filtrar por disciplina"
            value={disciplineFilter}
            onChange={(e) => setDisciplineFilter(e.target.value)}
            className="ui-select"
          >
            <option value="all">Todas as disciplinas específicas</option>
            {disciplines.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por núcleo temático"
            value={coreFilter}
            onChange={(e) => setCoreFilter(e.target.value)}
            className="ui-select"
          >
            <option value="all">Todos os assuntos / núcleos</option>
            {thematicCores.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por tipo de raciocínio"
            value={reasoningFilter}
            onChange={(e) => setReasoningFilter(e.target.value)}
            className="ui-select"
          >
            <option value="all">Todos os tipos de raciocínio</option>
            {reasoningOptions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-1">
            {(
              [
                { id: 'all', label: 'Todas' },
                { id: 'review-needed', label: 'Para revisar (Difíceis + Reaprender)' },
                { id: 'difficult', label: 'Difíceis' },
                { id: 'favorite', label: 'Favoritas' },
                { id: 'alerts', label: 'Alertas (Q26/Q29)' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setQuickFilter(btn.id)}
                className={`min-h-[32px] whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  quickFilter === btn.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {btn.id === 'alerts' && (
                  <AlertTriangle className="mr-1 inline h-3 w-3 text-[var(--status-warning)]" />
                )}
                {btn.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar entre cálculo e conceitual"
              value={calcFilter}
              onChange={(e) =>
                setCalcFilter(e.target.value as 'all' | 'calc' | 'conceptual')
              }
              className="ui-select !w-auto min-w-[175px]"
            >
              <option value="all">Cálculo e Conceituais</option>
              <option value="calc">Exige cálculo</option>
              <option value="conceptual">Conceitual / Interpretação</option>
            </select>

            <select
              aria-label="Filtrar por estado de estudo"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | StudyStatus)
              }
              className="ui-select !w-auto min-w-[170px]"
            >
              <option value="all">Todos os estados</option>
              {(Object.keys(STUDY_STATUS_LABELS) as StudyStatus[]).map((st) => (
                <option key={st} value={st}>
                  {STUDY_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Questions List */}
      {filteredQuestions.length === 0 ? (
        <div className="ui-card border-dashed p-8 text-center">
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            Nenhuma questão específica encontrada com os filtros atuais
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Limpe os filtros ou ajuste a busca para visualizar as 40 questões específicas (Q21 a Q60).
          </p>
          <button
            type="button"
            onClick={clearAllFilters}
            className="ui-btn-secondary mt-3 text-xs"
          >
            Mostrar todas as 40 questões específicas
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredQuestions.map((q) => (
            <QuestionDetailCard
              key={q.number}
              question={q}
              studyEntry={studyMap[q.number] || DEFAULT_STUDY_ENTRY}
              isExpanded={Boolean(expandedIds[q.number])}
              onToggleExpand={() => onToggleExpand(q.number)}
              onUpdateStudy={(patch) => onUpdateStudy(q.number, patch)}
              onNavigateModule={onNavigateModule}
            />
          ))}
        </div>
      )}
    </div>
  );
};
