import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  Compass,
  Cpu,
  FlaskConical,
  Gauge,
  HelpCircle,
  Info,
  Layers,
  ListChecks,
  RotateCcw,
  Target,
  Wrench,
  Zap,
} from 'lucide-react';
import type {
  AnalysisModuleId,
  Cesgranrio14QuestionAnalysis,
  QuestionDiscipline,
  QuestionStudyEntry,
  QuestionStudyMap,
} from '../types/cesgranrio14Analysis';
import {
  ALL_CESGRANRIO14_QUESTIONS,
  CESGRANRIO_CORE_PILLARS,
  CHAPTER_SUMMARIES,
  COMBINATION_DIFFICULTY_EXAMPLES,
  CONFUSION_PAIRS_LIST,
  DETERMINING_CONDITIONS,
  DIFFICULTY_PROFILE_ROWS,
  DNA_CORE_THESIS,
  DNA_FIVE_MECHANISMS,
  DNA_TRADITIONAL_VS_FOUND,
  ESSENTIAL_15_SKILLS,
  EXAM_ANALYSIS_METADATA,
  ISA_51_LETTERS_TABLE,
  ISA_51_TAG_COMPARISON_TABLE,
  MULTIDISCIPLINARY_AREAS,
  NEXT_STEPS_RECOMMENDATIONS,
  SPECIFIC_BLOCKS_FOOTNOTE,
  SPECIFIC_BLOCKS_MAPPING,
  STRATEGY_CONTEXT_PAIRS,
  STUDY_PRIORITY_DISCLAIMER,
  STUDY_PRIORITY_TIERS,
} from '../data/cesgranrio14';
import {
  DEFAULT_STUDY_ENTRY,
  safeReadCesgranrio14StudyMap,
  safeWriteCesgranrio14StudyMap,
} from '../utils/cesgranrio14Formulas';
import {
  CoverageDonutChart,
  HorizontalFrequencyBarChart,
} from './DataVizCharts';
import {
  BeamFlexionDiagram,
  InclinedPlaneDiagram,
  PerpendicularVectorsDiagram,
  PulleyDrumDiagram,
} from './cesgranrio14/FormulaVisuals';
import {
  NpshAvailableSimulator,
  Transmitter4to20mASimulator,
} from './cesgranrio14/Cesgranrio14Simulators';
import { QuestionDetailCard } from './cesgranrio14/QuestionDetailCard';
import { QuestionsMapModule } from './cesgranrio14/QuestionsMapModule';

const MODULE_TABS: {
  id: AnalysisModuleId;
  order: string;
  label: string;
}[] = [
  { id: 'visao-geral', order: '01', label: 'Visão Geral' },
  { id: 'dna-cesgranrio', order: '02', label: 'DNA CESGRANRIO' },
  { id: 'mapa-40', order: '03', label: 'Mapa 40 Questões' },
  { id: 'quimica', order: '04', label: 'Química (21–33)' },
  { id: 'fisica-mecanica', order: '05', label: 'Física & Hidráulica (34–41)' },
  { id: 'instrumentacao', order: '06', label: 'Instrumentação (42–46)' },
  { id: 'metrologia-fluidos', order: '07', label: 'Metrologia & Fluidos (47–50)' },
  { id: 'eletricidade-radiacao', order: '08', label: 'Eletricidade & Radiação (51–56)' },
  { id: 'termo-bombas', order: '09', label: 'Termo, Escoamento & Bombas (57–60)' },
  { id: 'estrategia-diagnostico', order: '10', label: 'Estratégia & Diagnóstico' },
];

const DISCIPLINE_DISPLAY_CONFIG: {
  discipline: QuestionDiscipline;
  range: string;
  moduleId: AnalysisModuleId;
  color: string;
  icon: 'cobrado' | 'parcial' | 'aprofundamento' | 'neutral';
}[] = [
  {
    discipline: 'Química',
    range: 'Q21–Q33',
    moduleId: 'quimica',
    color: '#2563EB',
    icon: 'cobrado',
  },
  {
    discipline: 'Física, Mecânica e Hidráulica',
    range: 'Q34–Q41',
    moduleId: 'fisica-mecanica',
    color: '#14213D',
    icon: 'parcial',
  },
  {
    discipline: 'Eletricidade, Magnetismo e Radiação',
    range: 'Q51–Q56',
    moduleId: 'eletricidade-radiacao',
    color: '#06B6D4',
    icon: 'aprofundamento',
  },
  {
    discipline: 'Instrumentação e Controle',
    range: 'Q42–Q46',
    moduleId: 'instrumentacao',
    color: '#4338CA',
    icon: 'cobrado',
  },
  {
    discipline: 'Metrologia, Fluidos e Termodinâmica',
    range: 'Q47–Q50',
    moduleId: 'metrologia-fluidos',
    color: '#059669',
    icon: 'neutral',
  },
  {
    discipline: 'Termodinâmica, Escoamento e Bombas',
    range: 'Q57–Q60',
    moduleId: 'termo-bombas',
    color: '#D97706',
    icon: 'aprofundamento',
  },
];

export const Cesgranrio14AnalysisView: React.FC = () => {
  const [activeModule, setActiveModule] = useState<AnalysisModuleId>('visao-geral');
  const [studyMap, setStudyMap] = useState<QuestionStudyMap>(() =>
    safeReadCesgranrio14StudyMap()
  );
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});
  const [expandedMechanismIds, setExpandedMechanismIds] = useState<Record<string, boolean>>({
    'reconhecimento-conceitos': true,
    'aplicacao-formulas': true,
    'interpretacao-diagramas': false,
    'raciocinio-multietapas': false,
    'decisao-operacional': true,
  });
  const [chemSubFilter, setChemSubFilter] = useState<'all' | '21-25' | '26-30' | '31-33'>('all');
  const [mapFilterOverrides, setMapFilterOverrides] = useState<{
    key: number;
    discipline?: string;
    core?: string;
    reasoning?: string;
    calcFilter?: 'all' | 'calc' | 'conceptual';
    quickFilter?: 'all' | 'review-needed' | 'difficult' | 'favorite' | 'alerts';
  }>({ key: 0 });
  const [confirmResetProgress, setConfirmResetProgress] = useState(false);

  useEffect(() => {
    safeWriteCesgranrio14StudyMap(studyMap);
  }, [studyMap]);

  // KPI counts computed dynamically from the 40 specific questions (Q21-Q60)
  const dynamicKpis = useMemo(() => {
    const total = ALL_CESGRANRIO14_QUESTIONS.length;
    const calcCount = ALL_CESGRANRIO14_QUESTIONS.filter((q) => q.hasCalculation).length;
    const conceptualCount = total - calcCount;
    const reviewAlertCount = ALL_CESGRANRIO14_QUESTIONS.filter((q) => Boolean(q.reviewAlert)).length;
    return { total, calcCount, conceptualCount, reviewAlertCount };
  }, []);

  // Discipline counts dynamically computed from the 40 specific questions
  const disciplineDistribution = useMemo(() => {
    return DISCIPLINE_DISPLAY_CONFIG.map((cfg) => {
      const count = ALL_CESGRANRIO14_QUESTIONS.filter(
        (q) => q.discipline === cfg.discipline
      ).length;
      const pct = dynamicKpis.total > 0 ? (count / dynamicKpis.total) * 100 : 0;
      return { ...cfg, count, pct };
    });
  }, [dynamicKpis.total]);

  // Study progress computed strictly from user actions
  const progressStats = useMemo(() => {
    let mastered = 0;
    let reviewed = 0;
    let studying = 0;
    let relearn = 0;
    let difficult = 0;
    let openedCount = 0;
    for (const q of ALL_CESGRANRIO14_QUESTIONS) {
      const entry = studyMap[q.number];
      if (!entry) continue;
      if (entry.opened) openedCount += 1;
      if (entry.difficult) difficult += 1;
      if (entry.status === 'dominada') mastered += 1;
      else if (entry.status === 'revisada') reviewed += 1;
      else if (entry.status === 'em_estudo') studying += 1;
      else if (entry.status === 'reaprender') relearn += 1;
    }
    const completed = mastered + reviewed;
    const pctCompleted =
      dynamicKpis.total > 0 ? (completed / dynamicKpis.total) * 100 : 0;
    return {
      mastered,
      reviewed,
      studying,
      relearn,
      difficult,
      openedCount,
      completed,
      pctCompleted,
    };
  }, [studyMap, dynamicKpis.total]);

  const handleToggleExpand = (questionNumber: number) => {
    setExpandedIds((prev) => {
      const nextOpen = !prev[questionNumber];
      if (nextOpen) {
        setStudyMap((prevMap) => {
          const existing = prevMap[questionNumber] || DEFAULT_STUDY_ENTRY;
          if (existing.opened) return prevMap;
          return {
            ...prevMap,
            [questionNumber]: {
              ...existing,
              opened: true,
              updatedAt: new Date().toISOString(),
            },
          };
        });
      }
      return { ...prev, [questionNumber]: nextOpen };
    });
  };

  const handleSetManyExpanded = (numbers: number[], expand: boolean) => {
    setExpandedIds((prev) => {
      const next = { ...prev };
      for (const n of numbers) {
        next[n] = expand;
      }
      return next;
    });
  };

  const handleUpdateStudy = (
    questionNumber: number,
    patch: Partial<QuestionStudyEntry>
  ) => {
    setStudyMap((prev) => {
      const existing = prev[questionNumber] || DEFAULT_STUDY_ENTRY;
      return {
        ...prev,
        [questionNumber]: {
          ...existing,
          ...patch,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  };

  const jumpToQuestionInMap = (questionNumber: number) => {
    setMapFilterOverrides((prev) => ({ key: prev.key + 1 }));
    setExpandedIds((prev) => ({ ...prev, [questionNumber]: true }));
    setStudyMap((prev) => {
      const existing = prev[questionNumber] || DEFAULT_STUDY_ENTRY;
      if (existing.opened) return prev;
      return {
        ...prev,
        [questionNumber]: { ...existing, opened: true, updatedAt: new Date().toISOString() },
      };
    });
    setActiveModule('mapa-40');
  };

  const openFilteredMap = (opts: {
    discipline?: string;
    core?: string;
    reasoning?: string;
    calcFilter?: 'all' | 'calc' | 'conceptual';
    quickFilter?: 'all' | 'review-needed' | 'difficult' | 'favorite' | 'alerts';
  }) => {
    setMapFilterOverrides((prev) => ({
      key: prev.key + 1,
      ...opts,
    }));
    setActiveModule('mapa-40');
  };

  const renderQuestionList = (list: Cesgranrio14QuestionAnalysis[]) => (
    <div className="space-y-3">
      {list.map((q) => (
        <QuestionDetailCard
          key={q.number}
          question={q}
          studyEntry={studyMap[q.number] || DEFAULT_STUDY_ENTRY}
          isExpanded={Boolean(expandedIds[q.number])}
          onToggleExpand={() => handleToggleExpand(q.number)}
          onUpdateStudy={(patch) => handleUpdateStudy(q.number, patch)}
          onNavigateModule={(mod) => setActiveModule(mod)}
        />
      ))}
    </div>
  );

  // Filtered subsets for the 6 specific thematic modules (Q21 to Q60)
  const quimicaQuestions = useMemo(() => {
    const all = ALL_CESGRANRIO14_QUESTIONS.filter((q) => q.number >= 21 && q.number <= 33);
    if (chemSubFilter === '21-25') return all.filter((q) => q.number <= 25);
    if (chemSubFilter === '26-30') return all.filter((q) => q.number >= 26 && q.number <= 30);
    if (chemSubFilter === '31-33') return all.filter((q) => q.number >= 31);
    return all;
  }, [chemSubFilter]);

  const fisicaQuestions = useMemo(
    () => ALL_CESGRANRIO14_QUESTIONS.filter((q) => q.number >= 34 && q.number <= 41),
    []
  );
  const instrumentacaoQuestions = useMemo(
    () => ALL_CESGRANRIO14_QUESTIONS.filter((q) => q.number >= 42 && q.number <= 46),
    []
  );
  const metrologiaQuestions = useMemo(
    () => ALL_CESGRANRIO14_QUESTIONS.filter((q) => q.number >= 47 && q.number <= 50),
    []
  );
  const eletricidadeQuestions = useMemo(
    () => ALL_CESGRANRIO14_QUESTIONS.filter((q) => q.number >= 51 && q.number <= 56),
    []
  );
  const termoBombasQuestions = useMemo(
    () => ALL_CESGRANRIO14_QUESTIONS.filter((q) => q.number >= 57 && q.number <= 60),
    []
  );

  return (
    <div className="space-y-6 ui-panel-enter">
      {/* =================================================================== */}
      {/* Page Header (Direto sobre --bg-canvas, padrão das demais abas)       */}
      {/* =================================================================== */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="ui-kicker flex items-center gap-1.5">
            <BookOpenCheck className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
            {EXAM_ANALYSIS_METADATA.emphasis} · {EXAM_ANALYSIS_METADATA.processName}
          </div>
          <h1 className="ui-page-title mt-1">
            {EXAM_ANALYSIS_METADATA.title}
          </h1>
          <p className="ui-page-subtitle">
            {EXAM_ANALYSIS_METADATA.subtitle} · Data indicada no caderno:{' '}
            {EXAM_ANALYSIS_METADATA.bookletDate}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {confirmResetProgress ? (
            <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-1.5">
              <span className="text-xs font-semibold text-[var(--status-error)]">
                Zerar estudo das 40 questões?
              </span>
              <button
                type="button"
                onClick={() => {
                  setStudyMap({});
                  setExpandedIds({});
                  setConfirmResetProgress(false);
                }}
                className="min-h-[34px] max-sm:min-h-[40px] whitespace-nowrap rounded-md bg-[var(--status-error)] px-2.5 py-1 text-xs font-semibold text-white hover:opacity-90"
              >
                Confirmar
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetProgress(false)}
                className="ui-btn-secondary !min-h-[34px] max-sm:!min-h-[40px] text-xs"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={Object.keys(studyMap).length === 0}
              onClick={() => setConfirmResetProgress(true)}
              className="ui-btn-secondary text-xs disabled:opacity-45 disabled:pointer-events-none"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              Zerar marcações de estudo
            </button>
          )}
        </div>
      </div>

      {/* =================================================================== */}
      {/* 4-Column Interactive KPI Strip (Padrão OverviewParetoView)          */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => openFilteredMap({})}
          className="ui-card p-4 text-left transition-colors hover:bg-[var(--bg-surface-hover)] sm:p-5"
        >
          <div className="text-xs font-medium text-[var(--text-muted)]">
            Questões específicas
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[var(--brand-primary-ink)] tabular-nums">
            {dynamicKpis.total}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
            Q21 a Q60 · 100% Conhecimentos Específicos
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveModule('visao-geral')}
          className="ui-card p-4 text-left transition-colors hover:bg-[var(--bg-surface-hover)] sm:p-5"
        >
          <div className="text-xs font-medium text-[var(--text-muted)]">
            Núcleos temáticos
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {SPECIFIC_BLOCKS_MAPPING.length} núcleos
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
            {disciplineDistribution.length} disciplinas específicas da Ênfase 4
          </div>
        </button>

        <button
          type="button"
          onClick={() => openFilteredMap({ calcFilter: 'calc' })}
          className="ui-card p-4 text-left transition-colors hover:bg-[var(--bg-surface-hover)] sm:p-5"
        >
          <div className="text-xs font-medium text-[var(--text-muted)]">
            Cálculo × Conceitual
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {dynamicKpis.calcCount} cálculo
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
            {dynamicKpis.conceptualCount} conceituais / interpretação técnica
          </div>
        </button>

        <button
          type="button"
          onClick={() => openFilteredMap({ quickFilter: 'review-needed' })}
          className="ui-card p-4 text-left transition-colors hover:bg-[var(--bg-surface-hover)] sm:p-5"
        >
          <div className="text-xs font-medium text-[var(--text-muted)]">
            Seu progresso de estudo
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[var(--status-success)] tabular-nums">
            {progressStats.completed}/{dynamicKpis.total}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
            {progressStats.relearn} reaprender · {progressStats.difficult} difíceis
          </div>
        </button>
      </div>

      {/* =================================================================== */}
      {/* Barra de Progresso Pessoal + Nota Metodológica Única                */}
      {/* =================================================================== */}
      <section className="ui-card space-y-3 px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[var(--text-primary)]">
            Progresso pessoal nos conhecimentos específicos (Q21–Q60)
          </span>
          <span className="font-mono text-[var(--text-secondary)] tabular-nums">
            {progressStats.completed}/{dynamicKpis.total} concluídas ({progressStats.mastered}{' '}
            dominadas · {progressStats.reviewed} revisadas · {progressStats.studying} em
            estudo · {progressStats.relearn} reaprender)
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-subtle)]">
          <div
            className="h-full bg-[var(--brand-primary)] transition-all duration-200"
            style={{ width: `${progressStats.pctCompleted}%` }}
          />
        </div>
        <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-secondary)] lg:flex-row lg:items-center lg:justify-between lg:gap-6">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-success)]" />
            <span>
              <strong className="text-[var(--text-primary)]">Gabarito oficial integrado:</strong>{' '}
              {EXAM_ANALYSIS_METADATA.answerKeyDisclaimer}
            </span>
          </div>
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" />
            <span>{EXAM_ANALYSIS_METADATA.emphasisNote}</span>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* Navegação Segmentada dos 10 Módulos Específicos                     */}
      {/* =================================================================== */}
      <nav aria-label="Módulos da Análise da última prova Transpetro">
        <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-1">
          {MODULE_TABS.map((m) => {
            const active = activeModule === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setActiveModule(m.id)}
                className={`inline-flex min-h-[38px] max-sm:min-h-[44px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="font-mono text-[11px] opacity-70">{m.order}.</span>
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* =================================================================== */}
      {/* MÓDULO 01 — VISÃO GERAL DAS ESPECÍFICAS                             */}
      {/* =================================================================== */}
      {activeModule === 'visao-geral' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <CoverageDonutChart
                title="Distribuição das 6 Disciplinas Específicas"
                subtitle="40 questões (Q21 a Q60). Clique em uma fatia para abrir o módulo."
                centerValue="40"
                centerLabel="específicas"
                segments={disciplineDistribution.map((d) => ({
                  id: d.moduleId,
                  label: `${d.discipline} (${d.range})`,
                  value: d.count,
                  color: d.color,
                  icon: d.icon,
                }))}
                onSelectSegment={(segId) =>
                  setActiveModule(segId as AnalysisModuleId)
                }
              />
            </div>

            <div className="lg:col-span-7">
              <HorizontalFrequencyBarChart
                title="Distribuição dos 10 Núcleos Específicos (Q21–Q60)"
                subtitle={`${SPECIFIC_BLOCKS_FOOTNOTE} Clique para abrir o módulo correspondente.`}
                maxItems={10}
                valueUnit="q"
                items={SPECIFIC_BLOCKS_MAPPING.map((b) => ({
                  id: b.id,
                  label: `${b.nucleus} (Q${b.questionsRange})`,
                  sublabel: `${b.percentageOfSpecific.toFixed(1)}% das específicas`,
                  value: b.quantity,
                  pct: b.percentageOfSpecific,
                }))}
                onSelectBar={(item) => {
                  const found = SPECIFIC_BLOCKS_MAPPING.find((b) => b.id === item.id);
                  if (found) setActiveModule(found.linkedModule);
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Tabela de Disciplinas Específicas */}
            <section className="ui-card p-5">
              <h2 className="ui-section-title">
                1. Peso por Disciplina Específica (Q21 a Q60)
              </h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                A banca não concentrou em um único tema, construindo uma avaliação multidisciplinar voltada à operação de dutos e terminais.
              </p>
              <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] font-semibold text-[var(--text-secondary)]">
                      <th className="px-3 py-2.5">Disciplina específica</th>
                      <th className="px-3 py-2.5">Questões</th>
                      <th className="px-3 py-2.5 text-right">Qtd. (% esp.)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {disciplineDistribution.map((d) => (
                      <tr
                        key={d.discipline}
                        onClick={() => setActiveModule(d.moduleId)}
                        className="cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                      >
                        <td className="px-3 py-2.5 font-medium text-[var(--brand-primary-ink)]">
                          {d.discipline}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[var(--text-secondary)]">
                          {d.range}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                          {d.count} ({d.pct.toFixed(1)}%)
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-[var(--bg-surface-subtle)]/60 font-bold">
                      <td className="px-3 py-2.5">Total específicas</td>
                      <td className="px-3 py-2.5 font-mono">Q21–Q60</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        40 (100,0%)
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <h3 className="mt-4 text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">
                Áreas em que o candidato precisa transitar
              </h3>
              <ul className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-xs text-[var(--text-secondary)]">
                {MULTIDISCIPLINARY_AREAS.map((area) => (
                  <li key={area} className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" />
                    <span>{area}</span>
                  </li>
                ))}
              </ul>
            </section>

            {/* Tabela 10 Blocos das 40 Específicas */}
            <section className="ui-card p-5">
              <h2 className="ui-section-title">
                2. Mapeamento dos 10 Núcleos Temáticos (Q21–Q60)
              </h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {SPECIFIC_BLOCKS_FOOTNOTE} A prova avança da Química e Física para aplicações industriais (instrumentação, controle, bombeamento e escoamento). Clique em qualquer linha para filtrar o mapa.
              </p>
              <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] font-semibold text-[var(--text-secondary)]">
                      <th className="px-3 py-2">Núcleo temático</th>
                      <th className="px-3 py-2">Questões</th>
                      <th className="px-3 py-2 text-right">Qtd.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {SPECIFIC_BLOCKS_MAPPING.map((row) => (
                      <tr
                        key={row.id}
                        className="cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                        onClick={() => openFilteredMap({ core: row.nucleus })}
                      >
                        <td className="px-3 py-2 font-medium text-[var(--brand-primary-ink)]">
                          {row.nucleus}
                        </td>
                        <td className="px-3 py-2 font-mono text-[var(--text-secondary)]">
                          Q{row.questionsRange}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-[var(--text-primary)] tabular-nums">
                          {row.quantity}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-[var(--bg-surface-subtle)]/60 font-bold">
                      <td className="px-3 py-2">Total específicas</td>
                      <td className="px-3 py-2 font-mono">Q21–Q60</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">40</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MÓDULO 02 — DNA DA CESGRANRIO                                       */}
      {/* =================================================================== */}
      {activeModule === 'dna-cesgranrio' && (
        <div className="space-y-5">
          <section className="ui-card space-y-4 p-5">
            <div className="border-b border-[var(--border-subtle)] pb-3">
              <div className="ui-kicker flex items-center gap-1.5">
                <Target className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                O cerne da CESGRANRIO nas questões específicas
              </div>
              <h2 className="ui-section-title mt-1">
                Conhecimentos científicos básicos aplicados a problemas industriais
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {DNA_CORE_THESIS.summary}
              </p>
              <div className="mt-2.5 rounded-lg bg-[var(--brand-primary-soft)]/70 px-3.5 py-2.5 text-xs font-semibold text-[var(--brand-primary-ink)]">
                {DNA_CORE_THESIS.highlight}
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] font-semibold text-[var(--text-secondary)]">
                    <th className="px-4 py-2.5">Cobrança tradicional</th>
                    <th className="px-4 py-2.5">Cobrança encontrada nas específicas (Q21–Q60)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {DNA_TRADITIONAL_VS_FOUND.map((pair, idx) => (
                    <tr key={idx}>
                      <td className="px-4 py-2.5 font-medium text-[var(--text-muted)]">
                        {pair.traditional}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-[var(--text-primary)]">
                        {pair.foundInExam}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-3">
            <div>
              <h2 className="ui-section-title">
                Os Cinco Mecanismos de Cobrança Identificados
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {DNA_CORE_THESIS.pedagogicalDisclaimer}
              </p>
            </div>

            {DNA_FIVE_MECHANISMS.map((mech) => {
              const open = Boolean(expandedMechanismIds[mech.id]);
              return (
                <article key={mech.id} className="ui-card overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() =>
                      setExpandedMechanismIds((prev) => ({
                        ...prev,
                        [mech.id]: !prev[mech.id],
                      }))
                    }
                    className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-[var(--bg-surface-hover)]"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[var(--brand-primary-ink)]">
                          Mecanismo {mech.order}
                        </span>
                        <span className="text-sm font-bold text-[var(--text-primary)]">
                          {mech.title}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        {mech.description}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-[var(--text-muted)] tabular-nums">
                      {mech.exampleQuestions.map((n) => `Q${n}`).join(', ')}
                    </span>
                  </button>

                  {open && (
                    <div className="border-t border-[var(--border-subtle)] text-xs">
                      <div className="space-y-2.5 bg-[var(--bg-surface-subtle)]/35 px-5 py-3.5">
                        <p className="leading-relaxed text-[var(--text-primary)]">
                          {mech.didacticExplanation}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-[var(--text-muted)]">
                            Questões-exemplo nas específicas:
                          </span>
                          {mech.exampleQuestions.map((qNum) => (
                            <button
                              key={qNum}
                              type="button"
                              onClick={() => jumpToQuestionInMap(qNum)}
                              className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[var(--brand-primary)]/40 bg-[var(--bg-surface)] px-2.5 py-0.5 font-mono font-bold text-[var(--brand-primary-ink)] hover:bg-[var(--brand-primary-soft)]"
                            >
                              Q{qNum}
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] md:grid-cols-3 md:divide-x md:divide-y-0">
                        <div className="p-4">
                          <div className="font-bold text-[var(--text-primary)]">
                            O que a CESGRANRIO avalia
                          </div>
                          <p className="mt-1 leading-relaxed text-[var(--text-secondary)]">
                            {mech.whatBoardAssesses}
                          </p>
                        </div>
                        <div className="p-4">
                          <div className="font-bold text-[var(--text-primary)]">
                            Como resolver
                          </div>
                          <ol className="mt-1 list-decimal space-y-1 pl-4 text-[var(--text-secondary)]">
                            {mech.howToSolve.map((s, idx) => (
                              <li key={idx}>{s}</li>
                            ))}
                          </ol>
                        </div>
                        <div className="bg-[var(--status-warning-bg)]/45 p-4">
                          <div className="font-bold text-[var(--status-warning)]">
                            Pegadinhas frequentes
                          </div>
                          <p className="mt-1 leading-relaxed text-[var(--text-primary)]">
                            {mech.commonTrap}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* MÓDULO 03 — MAPA DAS 40 QUESTÕES ESPECÍFICAS                        */}
      {/* =================================================================== */}
      {activeModule === 'mapa-40' && (
        <QuestionsMapModule
          key={mapFilterOverrides.key}
          questions={ALL_CESGRANRIO14_QUESTIONS}
          studyMap={studyMap}
          expandedIds={expandedIds}
          initialDisciplineFilter={mapFilterOverrides.discipline || 'all'}
          initialCoreFilter={mapFilterOverrides.core || 'all'}
          initialReasoningFilter={mapFilterOverrides.reasoning || 'all'}
          initialCalcFilter={mapFilterOverrides.calcFilter || 'all'}
          initialQuickFilter={mapFilterOverrides.quickFilter || 'all'}
          onToggleExpand={handleToggleExpand}
          onSetManyExpanded={handleSetManyExpanded}
          onUpdateStudy={handleUpdateStudy}
          onNavigateModule={(mod) => setActiveModule(mod)}
        />
      )}

      {/* =================================================================== */}
      {/* MÓDULO 04 — QUÍMICA (Q21 a Q33)                                     */}
      {/* =================================================================== */}
      {activeModule === 'quimica' && (
        <div className="space-y-5">
          <section className="ui-card space-y-3.5 p-5">
            <div className="border-b border-[var(--border-subtle)] pb-3">
              <div className="ui-kicker flex items-center gap-1.5">
                <FlaskConical className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                13 Questões Específicas (Q21 a Q33)
              </div>
              <h2 className="ui-section-title mt-1">
                Conhecimentos Específicos — Química (Q21 a Q33)
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {CHAPTER_SUMMARIES.quimica.overview}
              </p>
            </div>

            <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-1">
              {(
                [
                  { id: 'all', label: 'Todas de Química (21–33)' },
                  { id: '21-25', label: 'Q21–25 · Fundamentos e Soluções' },
                  { id: '26-30', label: 'Q26–30 · Estrutura, Orgânica e Gases' },
                  { id: '31-33', label: 'Q31–33 · Equilíbrio, Separação e Petróleo' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setChemSubFilter(tab.id)}
                  className={`min-h-[34px] max-sm:min-h-[40px] whitespace-nowrap shrink-0 rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                    chemSubFilter === tab.id
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-start gap-2.5 rounded-lg bg-[var(--status-warning-bg)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" />
              <div>
                <strong className="text-[var(--status-warning)]">
                  Atenção especial a Q26 e Q29 (REVISAR / CONFERIR NO CADERNO ORIGINAL):
                </strong>{' '}
                No gabarito oficial, a Q26 manteve a alternativa <strong>E</strong> (4º período, grupo 8), apesar da redação impressa ambígua entre isótopos e isótonos; na Q29, a alternativa <strong>D</strong> (15,7 atm) foi confirmada considerando o oxigênio residual em excesso na mistura gasosa.
              </div>
            </div>
          </section>

          {renderQuestionList(quimicaQuestions)}
        </div>
      )}

      {/* =================================================================== */}
      {/* MÓDULO 05 — FÍSICA, MECÂNICA E HIDRÁULICA (Q34 a Q41)               */}
      {/* =================================================================== */}
      {activeModule === 'fisica-mecanica' && (
        <div className="space-y-5">
          <section className="ui-card p-5">
            <div className="ui-kicker flex items-center gap-1.5">
              <Wrench className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
              8 Questões Específicas (Q34 a Q41)
            </div>
            <h2 className="ui-section-title mt-1">
              Física, Mecânica e Hidráulica (Q34 a Q41)
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {CHAPTER_SUMMARIES.fisicaMecanica.overview} Priorize compreender o fenômeno físico (cabos, pressões, decomposição de forças, fibras fletidas) e converter unidades antes de aplicar a fórmula.
            </p>
          </section>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <PulleyDrumDiagram />
            <InclinedPlaneDiagram />
            <PerpendicularVectorsDiagram />
            <BeamFlexionDiagram />
          </div>

          {renderQuestionList(fisicaQuestions)}
        </div>
      )}

      {/* =================================================================== */}
      {/* MÓDULO 06 — INSTRUMENTAÇÃO E CONTROLE INDUSTRIAL (Q42 a Q46)        */}
      {/* =================================================================== */}
      {activeModule === 'instrumentacao' && (
        <div className="space-y-5">
          <section className="ui-card space-y-4 p-5">
            <div className="border-b border-[var(--border-subtle)] pb-3">
              <div className="ui-kicker flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                5 Questões Específicas · Destaque Operacional (Q42 a Q46)
              </div>
              <h2 className="ui-section-title mt-1">
                Instrumentação e Controle Industrial (Q42 a Q46)
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {CHAPTER_SUMMARIES.instrumentacao.overview}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="lg:col-span-4 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3 py-2 text-xs font-bold text-[var(--text-primary)]">
                  Letras ANSI/ISA-5.1 da Prova
                </div>
                <table className="w-full border-collapse text-left text-xs">
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {ISA_51_LETTERS_TABLE.map((row) => (
                      <tr key={row.letter}>
                        <td className="px-3 py-2 font-mono font-bold text-[var(--brand-primary-ink)]">
                          {row.letter}
                        </td>
                        <td className="px-3 py-2 text-[var(--text-secondary)]">
                          {row.meaning}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="lg:col-span-8 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3 py-2 text-xs font-bold text-[var(--text-primary)]">
                  Comparação Prática: FIT × FIC × PIT × PIC × LIT × LIC
                </div>
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/60 font-semibold text-[var(--text-secondary)]">
                      <th className="px-3 py-2">TAG</th>
                      <th className="px-3 py-2">Variável</th>
                      <th className="px-3 py-2">Funções</th>
                      <th className="px-3 py-2">Papel na malha</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {ISA_51_TAG_COMPARISON_TABLE.map((row) => (
                      <tr key={row.tag}>
                        <td className="px-3 py-2 font-mono font-bold text-[var(--brand-primary-ink)]">
                          {row.tag}
                        </td>
                        <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                          {row.variable}
                        </td>
                        <td className="px-3 py-2 text-[var(--text-secondary)]">
                          {row.functions}
                        </td>
                        <td className="px-3 py-2 text-[var(--text-muted)]">
                          {row.role}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <Transmitter4to20mASimulator />

          {renderQuestionList(instrumentacaoQuestions)}
        </div>
      )}

      {/* =================================================================== */}
      {/* MÓDULO 07 — METROLOGIA, FLUIDOS E TERMODINÂMICA (Q47 a Q50)         */}
      {/* =================================================================== */}
      {activeModule === 'metrologia-fluidos' && (
        <div className="space-y-5">
          <section className="ui-card p-5">
            <div className="ui-kicker flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
              4 Questões Específicas (Q47 a Q50)
            </div>
            <h2 className="ui-section-title mt-1">
              Metrologia, Fluidos e Termodinâmica (Q47 a Q50)
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Cobre contagem de algarismos significativos (Q47), conversão de diferença de pressão barométrica em altura de coluna fluida (Q48), mecanismos de transferência de calor (Q49) e Primeira Lei da Termodinâmica com independência de caminho para ΔU (Q50).
            </p>
          </section>

          {renderQuestionList(metrologiaQuestions)}
        </div>
      )}

      {/* =================================================================== */}
      {/* MÓDULO 08 — ELETRICIDADE, MAGNETISMO E RADIAÇÃO (Q51 a Q56)         */}
      {/* =================================================================== */}
      {activeModule === 'eletricidade-radiacao' && (
        <div className="space-y-5">
          <section className="ui-card p-5">
            <div className="ui-kicker flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
              6 Questões Específicas (Q51 a Q56)
            </div>
            <h2 className="ui-section-title mt-1">
              Eletricidade, Magnetismo e Radiação (Q51 a Q56)
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {CHAPTER_SUMMARIES.eletricidade.overview} Reúne processos de eletrização (Q51), Lei de Ohm (Q52), critério químico na segregação de resíduos (Q53), corrente elétrica média (Q54), força magnética na AMAS (Q55) e raios X na inspeção de soldas (Q56).
            </p>
          </section>

          {renderQuestionList(eletricidadeQuestions)}
        </div>
      )}

      {/* =================================================================== */}
      {/* MÓDULO 09 — TERMODINÂMICA, ESCOAMENTO E BOMBAS (Q57 a Q60)          */}
      {/* =================================================================== */}
      {activeModule === 'termo-bombas' && (
        <div className="space-y-5">
          <section className="ui-card p-5">
            <div className="ui-kicker flex items-center gap-1.5">
              <Gauge className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
              4 Questões Específicas · Destaque para Dutos e Terminais (Q57 a Q60)
            </div>
            <h2 className="ui-section-title mt-1">
              Termodinâmica, Escoamento e Bombas (Q57 a Q60)
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {CHAPTER_SUMMARIES.termoBombas.overview} Inclui Ciclo de Carnot (Q57), diferenciação entre perda de carga distribuída e localizada em oleoduto e manifold (Q58), interpretação de diagrama P-V para ΔU (Q59) e diagnóstico operacional de cavitação e NPSH disponível (Q60).
            </p>
          </section>

          <NpshAvailableSimulator />

          {renderQuestionList(termoBombasQuestions)}
        </div>
      )}

      {/* =================================================================== */}
      {/* MÓDULO 10 — ESTRATÉGIA E DIAGNÓSTICO (Específicas)                  */}
      {/* =================================================================== */}
      {activeModule === 'estrategia-diagnostico' && (
        <div className="space-y-5">
          {/* Síntese do DNA da prova nas específicas */}
          <section className="ui-card overflow-hidden">
            <div className="space-y-2 border-b border-[var(--border-subtle)] bg-[var(--brand-primary-soft)]/35 p-5">
              <div className="ui-kicker flex items-center gap-1.5 text-[var(--brand-primary-ink)]">
                <Compass className="h-3.5 w-3.5" />
                Síntese do DNA das Específicas
              </div>
              <h2 className="text-lg font-bold tracking-tight text-[var(--brand-secondary)]">
                {CESGRANRIO_CORE_PILLARS.headline}
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                {CESGRANRIO_CORE_PILLARS.lead} O mesmo conceito aparece em contextos distintos (ex.:{' '}
                {CESGRANRIO_CORE_PILLARS.pressureExamples.join(' ')}).
              </p>
            </div>

            <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] sm:grid-cols-2 sm:divide-x lg:grid-cols-4 lg:divide-y-0">
              {CESGRANRIO_CORE_PILLARS.pillars.map((pillar) => (
                <div key={pillar.title} className="p-4">
                  <div className="text-xs font-bold text-[var(--brand-primary-ink)]">
                    {pillar.title}
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {pillar.description}
                  </p>
                </div>
              ))}
            </div>

            <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/50 px-5 py-3 text-xs font-bold text-[var(--text-primary)]">
              {CESGRANRIO_CORE_PILLARS.closingQuote}
            </div>
          </section>

          {/* Contexto Industrial + Condições Determinantes */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="ui-card p-5 lg:col-span-7">
              <h3 className="ui-section-title">
                1. Contexto Industrial vs Conhecimento Realmente Exigido
              </h3>
              <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] font-semibold text-[var(--text-secondary)]">
                      <th className="px-3 py-2">Contexto apresentado</th>
                      <th className="px-3 py-2">Conhecimento realmente exigido</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {STRATEGY_CONTEXT_PAIRS.map((pair) => (
                      <tr key={pair.industrialContext}>
                        <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                          {pair.industrialContext}
                        </td>
                        <td className="px-3 py-2 font-semibold text-[var(--brand-primary-ink)]">
                          {pair.requiredKnowledge}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="ui-card space-y-5 p-5 lg:col-span-5">
              <div>
                <h3 className="ui-section-title">
                  2. Condições Determinantes do Enunciado
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Sublinhe a condição operacional antes de selecionar fórmula ou conceito:
                </p>
                <div className="mt-3 divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)]">
                  {DETERMINING_CONDITIONS.map((item) => (
                    <button
                      key={item.question}
                      type="button"
                      onClick={() => jumpToQuestionInMap(item.question)}
                      className="flex min-h-[40px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--bg-surface-hover)]"
                    >
                      <span>
                        <strong className="font-mono text-[var(--brand-primary-ink)]">
                          Q{item.question}:
                        </strong>{' '}
                        <span className="text-[var(--text-primary)]">
                          {item.condition}
                        </span>
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-4">
                <h3 className="ui-section-title">
                  3. Combinações que Elevam a Dificuldade
                </h3>
                <ul className="mt-2 space-y-1.5 text-xs text-[var(--text-secondary)]">
                  {COMBINATION_DIFFICULTY_EXAMPLES.map((ex) => (
                    <li key={ex.question} className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={() => jumpToQuestionInMap(ex.question)}
                        className="shrink-0 font-mono font-bold text-[var(--brand-primary-ink)] hover:underline"
                      >
                        Q{ex.question}
                      </button>
                      <span>— {ex.combination}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          </div>

          {/* 14 Pares de Confusão Técnica */}
          <section className="ui-card p-5">
            <div className="border-b border-[var(--border-subtle)] pb-3">
              <h3 className="ui-section-title">
                4. Pares de Confusão Técnica Explorados pelos Distratores
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Os 14 contrastes conceituais das específicas que devem compor sua revisão recorrente.
              </p>
            </div>

            <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] font-semibold text-[var(--text-secondary)]">
                    <th className="px-3 py-2">Conceitos que precisam ser diferenciados</th>
                    <th className="px-3 py-2">Distinção essencial</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {CONFUSION_PAIRS_LIST.map((pair, idx) => (
                    <tr key={idx}>
                      <td className="whitespace-nowrap px-3 py-2 font-semibold text-[var(--text-primary)]">
                        {pair.conceptA} × {pair.conceptB}
                        {pair.additional ? ` × ${pair.additional}` : ''}
                      </td>
                      <td className="px-3 py-2 text-[var(--text-secondary)]">
                        {pair.tip}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Perfil Qualitativo de Dificuldade + 15 Habilidades */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="ui-card p-5 lg:col-span-5">
              <h3 className="ui-section-title">
                5. Perfil Qualitativo de Dificuldade (Q21–Q60)
              </h3>
              <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] font-semibold text-[var(--text-secondary)]">
                      <th className="px-3 py-2">Questões</th>
                      <th className="px-3 py-2">Característica predominante</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {DIFFICULTY_PROFILE_ROWS.map((row) => (
                      <tr key={row.questionsRange}>
                        <td className="px-3 py-2 font-mono font-bold text-[var(--brand-primary-ink)]">
                          Q{row.questionsRange}
                        </td>
                        <td className="px-3 py-2 text-[var(--text-secondary)]">
                          {row.characteristic}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="ui-card p-5 lg:col-span-7">
              <div className="flex items-center gap-2">
                <ListChecks className="h-4 w-4 text-[var(--brand-primary)]" />
                <h3 className="ui-section-title">
                  6. As 15 Habilidades Essenciais para Dominar as Específicas
                </h3>
              </div>
              <ol className="mt-3 grid grid-cols-1 divide-y divide-[var(--border-subtle)] text-xs text-[var(--text-secondary)] sm:grid-cols-2 sm:gap-x-6">
                {ESSENTIAL_15_SKILLS.map((skill, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 py-2">
                    <span className="font-mono font-bold text-[var(--brand-primary-ink)] tabular-nums">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <span className="text-[var(--text-primary)]">{skill}</span>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          {/* Plano de Estudos em 6 Prioridades (sem enxame de pílulas) */}
          <section className="ui-card space-y-4 p-5">
            <div>
              <h3 className="ui-section-title">
                7. Reorganização Estratégica dos Estudos (6 Níveis de Prioridade)
              </h3>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {STUDY_PRIORITY_DISCLAIMER}
              </p>
            </div>

            <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] md:grid-cols-2 md:divide-x lg:grid-cols-3">
              {STUDY_PRIORITY_TIERS.map((tier) => (
                <div key={tier.priority} className="space-y-2 p-4">
                  <div className="font-mono text-[11px] font-bold uppercase tracking-wide text-[var(--brand-primary-ink)]">
                    Prioridade {tier.priority}
                  </div>
                  <h4 className="text-sm font-bold text-[var(--text-primary)]">
                    {tier.title}
                  </h4>
                  <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                    {tier.rationale}
                  </p>
                  <ul className="list-disc space-y-0.5 pl-4 text-xs text-[var(--text-secondary)]">
                    {tier.topics.map((topic) => (
                      <li key={topic}>{topic}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          {/* Próximos Passos */}
          <section className="ui-card space-y-3 p-5">
            <div className="flex items-center gap-2">
              <HelpCircle className="h-4 w-4 text-[var(--brand-primary)]" />
              <h3 className="ui-section-title">
                8. Próximos Passos Recomendados para Transformar a Análise em Treino
              </h3>
            </div>
            <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] md:grid-cols-3 md:divide-x md:divide-y-0">
              {NEXT_STEPS_RECOMMENDATIONS.map((rec, idx) => (
                <div key={rec.title} className="p-4">
                  <div className="font-mono text-xs font-bold text-[var(--brand-primary-ink)]">
                    0{idx + 1}. {rec.title}
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {rec.description}
                  </p>
                </div>
              ))}
            </div>
            <p className="text-xs font-medium text-[var(--text-muted)]">
              A regra metodológica é não apenas reproduzir questões originais, mas reproduzir o raciocínio científico-industrial que a banca exige.
            </p>
          </section>
        </div>
      )}
    </div>
  );
};
