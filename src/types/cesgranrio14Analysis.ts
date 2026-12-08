export type AnalysisModuleId =
  | 'visao-geral'
  | 'dna-cesgranrio'
  | 'mapa-40'
  | 'quimica'
  | 'fisica-mecanica'
  | 'instrumentacao'
  | 'metrologia-fluidos'
  | 'eletricidade-radiacao'
  | 'termo-bombas'
  | 'estrategia-diagnostico';

export type QuestionDiscipline =
  | 'Química'
  | 'Física, Mecânica e Hidráulica'
  | 'Instrumentação e Controle'
  | 'Metrologia, Fluidos e Termodinâmica'
  | 'Eletricidade, Magnetismo e Radiação'
  | 'Termodinâmica, Escoamento e Bombas';

export type ReasoningMechanismId =
  | 'reconhecimento-conceitos'
  | 'aplicacao-formulas'
  | 'interpretacao-diagramas'
  | 'raciocinio-multietapas'
  | 'decisao-operacional';

export type StudyStatus =
  | 'nao_estudada'
  | 'em_estudo'
  | 'revisada'
  | 'dominada'
  | 'reaprender';

export interface QuestionStudyEntry {
  status: StudyStatus;
  difficult: boolean;
  favorite: boolean;
  note: string;
  opened: boolean;
  updatedAt: string;
}

export type QuestionStudyMap = Record<number, QuestionStudyEntry>;

/**
 * Structured formula segment so math & chemistry expressions render crisply
 * via React typography without static images or raw `{=tex}` artifacts.
 */
export interface FormulaBlock {
  id: string;
  label?: string;
  expression: string;
  boxedResult?: string;
  explanation?: string;
}

export interface ComparisonTable {
  caption?: string;
  headers: string[];
  rows: string[][];
}

export interface Cesgranrio14QuestionAnalysis {
  number: number; // 21..60 (exclusivamente Conhecimentos Específicos)
  code: string; // "Q21".."Q60"
  blockGroup: 'Conhecimentos Específicos';
  discipline: QuestionDiscipline;
  thematicCore: string;
  pageRef: string;
  title: string;
  subject: string;
  reasoningType: ReasoningMechanismId;
  reasoningLabel: string;
  hasCalculation: boolean;
  industrialContext: string;
  scientificConceptOrFormula: string;
  formulas: FormulaBlock[];
  givenData: string[];
  stepByStepMethod: string[];
  commonTrap: string;
  whatBoardAssessed: string;
  recommendedStudyStrategy: string;
  deducedOptionNote?: string;
  tables?: ComparisonTable[];
  memorizePoints?: string[];
  reviewAlert?: {
    badge: string;
    title: string;
    description: string;
  };
  linkedModule: AnalysisModuleId;
}

export interface SpecificBlockRow {
  id: string;
  nucleus: string;
  questionsRange: string;
  quantity: number;
  percentageOfSpecific: number;
  linkedModule: AnalysisModuleId;
}

export interface ChargingComparisonPair {
  traditional: string;
  foundInExam: string;
}

export interface DnaMechanismDetail {
  id: ReasoningMechanismId;
  order: string;
  title: string;
  description: string;
  didacticExplanation: string;
  exampleQuestions: number[];
  whatBoardAssesses: string;
  howToSolve: string[];
  commonTrap: string;
}

export interface StrategyContextPair {
  industrialContext: string;
  requiredKnowledge: string;
}

export interface ConfusionPair {
  conceptA: string;
  conceptB: string;
  additional?: string;
  tip: string;
}

export interface StudyPriorityTier {
  priority: number;
  title: string;
  topics: string[];
  rationale: string;
}

export interface DifficultyProfileRow {
  questionsRange: string;
  characteristic: string;
  multidisciplinaryExamples?: string[];
}
