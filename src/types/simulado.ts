import type { AnswerKeyStatus, QuestionRecord } from './exam';

export type SimuladoCatalogStatus =
  | 'nao_iniciado'
  | 'em_andamento'
  | 'concluido_nova_tentativa'
  | 'pendente_gabarito';

export type SimuladoAttemptStatus = 'in_progress' | 'completed' | 'abandoned';

export type SimuladoQuestionGradeStatus =
  | 'CORRETA'
  | 'ERRADA'
  | 'NÃO RESPONDIDA'
  | 'SEM GABARITO VALIDADO'
  | 'ANULADA';

export type QuestionSpecificityCheck = 'specific' | 'basic' | 'doubtful';

export interface SimuladoExamCatalogItem {
  examKey: string;
  examId?: string;
  examName: string;
  concursoCurto: string;
  empresa: string;
  ano: string;
  banca: string;
  enfase: string;
  questionType: 'multiple_choice' | 'true_false' | 'mixed';
  specificQuestions: QuestionRecord[];
  specificCount: number;
  excludedBasicCount: number;
  doubtfulQuestions: QuestionRecord[];
  doubtfulCount: number;
  gradableCount: number;
  annulledCount: number;
  pendingAnswerKeyCount: number;
  answerKeyStatus: AnswerKeyStatus | 'mixed';
  answerKeyStatusLabel: string;
  status: SimuladoCatalogStatus;
  statusLabel: string;
  activeAttempt: SimuladoAttemptRecord | null;
  completedAttempts: SimuladoAttemptRecord[];
  abandonedAttemptsCount: number;
  lastAttempt: SimuladoAttemptRecord | null;
  bestAttempt: SimuladoAttemptRecord | null;
  hasMissingStatements: boolean;
  isCustom: boolean;
}

export interface SimuladoAnswerKeySnapshot {
  status: AnswerKeyStatus | 'none';
  statusLabel: string;
  expectedChoiceValue: string | null;
  shortAnswerLabel: string;
  isAnnulled: boolean;
  sourcePdf: string | null;
  sourcePage: number | null;
  previousValue: string | null;
}

export interface SimuladoQuestionOutcome {
  questionId: string;
  originalNumber: number;
  simuladoOrder: number;
  discipline: string;
  topic: string;
  subtopic: string;
  isUnclassifiedTopic: boolean;
  userAnswer: string | null;
  expectedAnswer: string | null;
  expectedDisplayLabel: string;
  gradeStatus: SimuladoQuestionGradeStatus;
  answerKeySnapshot: SimuladoAnswerKeySnapshot;
}

export interface SimuladoDisciplineBreakdown {
  discipline: string;
  total: number;
  answered: number;
  gradable: number;
  correct: number;
  wrong: number;
  blank: number;
  annulled: number;
  pendingKey: number;
  accuracyAnsweredPct: number | null;
  accuracyGradablePct: number | null;
  questionIds: string[];
  wrongQuestionIds: string[];
  correctQuestionIds: string[];
}

export interface SimuladoTopicBreakdown {
  topic: string;
  discipline: string;
  isUnclassified: boolean;
  total: number;
  answered: number;
  gradable: number;
  correct: number;
  wrong: number;
  blank: number;
  accuracyAnsweredPct: number | null;
  questionIds: string[];
  wrongQuestionIds: string[];
}

export interface SimuladoGradedResult {
  totalQuestions: number;
  answeredCount: number;
  gradableCount: number;
  answeredGradableCount: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  pendingKeyCount: number;
  annulledCount: number;
  accuracyOverAnsweredPct: number | null;
  accuracyOverGradablePct: number | null;
  hasPendingAnswerKeys: boolean;
  hasAnnulledQuestions: boolean;
  outcomes: SimuladoQuestionOutcome[];
  byDiscipline: SimuladoDisciplineBreakdown[];
  byTopic: SimuladoTopicBreakdown[];
  topErrorTopics: {
    topic: string;
    discipline: string;
    wrongCount: number;
    isUnclassified: boolean;
  }[];
  gradedAt: string;
}

export interface SimuladoAttemptRecord {
  attemptId: string;
  examKey: string;
  examId?: string;
  examName: string;
  banca: string;
  empresa: string;
  ano: string;
  enfase: string;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  elapsedSeconds: number;
  questionIds: string[];
  answers: Record<string, string>;
  currentIndex: number;
  status: SimuladoAttemptStatus;
  answerKeyVersionSummary: string;
  gradedResult?: SimuladoGradedResult;
}

export interface CorrelatedErrorGroup {
  groupKey: string;
  discipline: string;
  topic: string;
  subtopic: string;
  isUnclassified: boolean;
  wrongCount: number;
  wrongQuestions: {
    question: QuestionRecord;
    outcome: SimuladoQuestionOutcome;
  }[];
  relatedCodes: string[];
  unifiedSyllabusTopic: string;
  relatedBankQuestions: QuestionRecord[];
}

export interface SimuladoAttemptComparison {
  examKey: string;
  examName: string;
  totalCompleted: number;
  firstAttempt: SimuladoAttemptRecord;
  latestAttempt: SimuladoAttemptRecord;
  bestAttempt: SimuladoAttemptRecord;
  deltaPercentagePoints: number | null;
  improvedTopics: {
    topic: string;
    firstAccuracyPct: number;
    latestAccuracyPct: number;
    deltaPct: number;
  }[];
  persistentErrorTopics: {
    topic: string;
    latestWrongCount: number;
    occurrencesAcrossAttempts: number;
  }[];
}

export interface ConsolidatedDisciplinePerformance {
  discipline: string;
  totalAnsweredQuestions: number;
  totalQuestionsPresented: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  accuracyPct: number | null;
  attemptIds: string[];
  completedQuestionIds: string[];
  correctQuestionIds: string[];
  wrongQuestionIds: string[];
  topErrorTopics: {
    topic: string;
    wrongCount: number;
    isUnclassified: boolean;
  }[];
}
