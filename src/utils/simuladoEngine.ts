import type {
  AnswerKeyStatus,
  QuestionEngineeringStudy,
  QuestionRecord,
  SpecificExamMetadata,
} from '../types/exam';
import type {
  ConsolidatedDisciplinePerformance,
  CorrelatedErrorGroup,
  QuestionSpecificityCheck,
  SimuladoAttemptComparison,
  SimuladoAttemptRecord,
  SimuladoCatalogStatus,
  SimuladoDisciplineBreakdown,
  SimuladoExamCatalogItem,
  SimuladoGradedResult,
  SimuladoQuestionGradeStatus,
  SimuladoQuestionOutcome,
  SimuladoTopicBreakdown,
} from '../types/simulado';
import {
  getQuestionAnswerKeyInfo,
  isAnswerMatchingGabarito,
} from './examIntelligence';
import { SPECIFIC_QUESTIONS_DATA } from '../data/cesgranrio14/specificQuestionsData';

export const LS_SIMULADO_ATTEMPTS = 'exam_intel_simulados_attempts_v1';

const BASIC_SUBJECT_PATTERNS = [
  'língua portuguesa',
  'português',
  'conhecimentos básicos',
  'conhecimentos gerais',
  'redação',
  'atualidades',
  'raciocínio lógico',
  'língua inglesa',
  'inglês',
];

const AMBIGUOUS_WITHOUT_SYLLABUS_LINK = [
  'matemática',
  'física',
  'química',
  'informática',
  'não classificado',
];

function isExplicitBasicLabel(value: string): boolean {
  const norm = value.trim().toLowerCase();
  if (!norm) return false;
  return BASIC_SUBJECT_PATTERNS.some((p) => norm === p || norm.includes(p));
}

function hasRegisteredSpecificSyllabusLink(q: QuestionRecord): boolean {
  const code = (q.codigoPrograma || '').trim();
  if (/^(B1|B2|B3|TP\d+|ANSA)/i.test(code)) return true;
  if (
    q.grupoEstudo &&
    q.grupoEstudo !== 'Não classificado' &&
    !isExplicitBasicLabel(q.grupoEstudo) &&
    !AMBIGUOUS_WITHOUT_SYLLABUS_LINK.includes(q.grupoEstudo.trim().toLowerCase())
  ) {
    return true;
  }
  return false;
}

/**
 * Classifies whether a question belongs strictly to Conhecimentos Específicos
 * based on exam metadata, registered flags, and structured block metadata —
 * never guessing from statement wording alone.
 */
export function classifyQuestionSpecificity(
  q: QuestionRecord,
  meta?: SpecificExamMetadata
): QuestionSpecificityCheck {
  if (q.basicSubjectsExcluded === false) {
    return 'basic';
  }

  if (
    isExplicitBasicLabel(q.areaOriginal) ||
    isExplicitBasicLabel(q.grupoEstudo)
  ) {
    return 'basic';
  }

  if (meta?.specific_questions_only) {
    const [minBasic, maxBasic] = meta.excluded_basic_question_range || [0, 0];
    if (
      maxBasic >= minBasic &&
      minBasic > 0 &&
      q.questao >= minBasic &&
      q.questao <= maxBasic
    ) {
      return 'basic';
    }

    const [minSpec, maxSpec] = meta.question_number_range || [0, 0];
    if (
      maxSpec >= minSpec &&
      minSpec > 0 &&
      q.questao >= minSpec &&
      q.questao <= maxSpec &&
      (q.basicSubjectsExcluded === true || q.examId === meta.exam_id)
    ) {
      return 'specific';
    }

    return 'doubtful';
  }

  if (q.basicSubjectsExcluded === true) {
    return 'specific';
  }

  const areaLower = (q.areaOriginal || '').trim().toLowerCase();
  const groupLower = (q.grupoEstudo || '').trim().toLowerCase();
  if (
    (!areaLower ||
      AMBIGUOUS_WITHOUT_SYLLABUS_LINK.includes(areaLower) ||
      !groupLower ||
      AMBIGUOUS_WITHOUT_SYLLABUS_LINK.includes(groupLower)) &&
    !hasRegisteredSpecificSyllabusLink(q)
  ) {
    return 'doubtful';
  }

  if (hasRegisteredSpecificSyllabusLink(q)) {
    return 'specific';
  }

  return 'doubtful';
}

export function getExamKeyForQuestion(q: QuestionRecord): string {
  return (q.examId || q.prova).trim();
}

export function getQuestionDisciplineLabel(q: QuestionRecord): string {
  const grupo = (q.grupoEstudo || '').trim();
  const area = (q.areaOriginal || '').trim();
  if (grupo && grupo !== 'Não classificado') return grupo;
  if (area && area !== 'Não classificado') return area;
  return 'Disciplina não classificada';
}

export function getQuestionTopicMetadata(q: QuestionRecord): {
  topic: string;
  subtopic: string;
  isUnclassified: boolean;
} {
  const rawTema = (q.tema || '').trim();
  const rawTopico = (q.topico || '').trim();
  const rawSub = (q.subtopico || '').trim();

  if (
    (!rawTema || rawTema === 'Não classificado') &&
    (!rawTopico || rawTopico === 'Não classificado')
  ) {
    return {
      topic: 'Assunto não classificado — necessita de identificação.',
      subtopic: '',
      isUnclassified: true,
    };
  }

  return {
    topic: rawTopico || rawTema,
    subtopic: rawSub && rawSub !== 'Conceito geral' ? rawSub : '',
    isUnclassified: false,
  };
}

export function getExamAccuracyValue(attempt: SimuladoAttemptRecord): number {
  const res = attempt.gradedResult;
  if (!res) return -1;
  if (res.accuracyOverAnsweredPct !== null) return res.accuracyOverAnsweredPct;
  if (res.accuracyOverGradablePct !== null) return res.accuracyOverGradablePct;
  return -1;
}

function deriveAnswerKeyStatusForList(
  questions: QuestionRecord[],
  meta?: SpecificExamMetadata
): { status: AnswerKeyStatus | 'mixed'; label: string } {
  if (meta?.answer_key_status && meta.answer_key_status_label) {
    return {
      status: meta.answer_key_status,
      label: meta.answer_key_status_label,
    };
  }

  let withKey = 0;
  let preliminary = 0;
  let pending = 0;
  let annulled = 0;

  for (const q of questions) {
    const ak = getQuestionAnswerKeyInfo(q);
    if (ak.isAnnulled) {
      annulled++;
    } else if (!ak.hasOfficialKey) {
      pending++;
    } else if (ak.isPreliminary) {
      preliminary++;
      withKey++;
    } else {
      withKey++;
    }
  }

  if (questions.length === 0 || (withKey === 0 && annulled === 0)) {
    return {
      status: 'pending',
      label: 'Pendente de validação do gabarito',
    };
  }
  if (pending > 0) {
    return {
      status: 'mixed',
      label: `${withKey} com gabarito · ${pending} pendente(s)`,
    };
  }
  if (preliminary > 0 && preliminary === withKey) {
    return {
      status: 'official_preliminary',
      label: 'Gabarito oficial preliminar',
    };
  }
  return {
    status: 'official_final',
    label: 'Gabarito oficial validado',
  };
}

export function buildSimuladoExamCatalog(
  allQuestions: QuestionRecord[],
  provasMeta: SpecificExamMetadata[] = [],
  attempts: SimuladoAttemptRecord[] = []
): SimuladoExamCatalogItem[] {
  const metaByExamId = new Map<string, SpecificExamMetadata>();
  const metaByExamName = new Map<string, SpecificExamMetadata>();
  for (const m of provasMeta) {
    if (m.exam_id) metaByExamId.set(m.exam_id, m);
    if (m.exam_name) metaByExamName.set(m.exam_name, m);
  }

  const grouped = new Map<string, QuestionRecord[]>();
  for (const q of allQuestions) {
    const key = getExamKeyForQuestion(q);
    const list = grouped.get(key) || [];
    list.push(q);
    grouped.set(key, list);
  }

  const attemptsByExamKey = new Map<string, SimuladoAttemptRecord[]>();
  for (const att of attempts) {
    const arr = attemptsByExamKey.get(att.examKey) || [];
    arr.push(att);
    attemptsByExamKey.set(att.examKey, arr);
  }

  const items: SimuladoExamCatalogItem[] = [];

  for (const [examKey, rawQuestions] of grouped.entries()) {
    const sample = rawQuestions[0];
    if (!sample) continue;

    const meta =
      (sample.examId ? metaByExamId.get(sample.examId) : undefined) ||
      metaByExamName.get(sample.prova);

    const specific: QuestionRecord[] = [];
    const doubtful: QuestionRecord[] = [];
    let excludedBasicCount = 0;

    for (const q of rawQuestions) {
      const cls = classifyQuestionSpecificity(q, meta);
      if (cls === 'specific') {
        specific.push(q);
      } else if (cls === 'basic') {
        excludedBasicCount++;
      } else {
        doubtful.push(q);
      }
    }

    // Preserve exact original question sequence
    specific.sort((a, b) => a.questao - b.questao);
    doubtful.sort((a, b) => a.questao - b.questao);

    let gradableCount = 0;
    let annulledCount = 0;
    let pendingAnswerKeyCount = 0;
    let hasMissingStatements = false;
    let hasMc = false;
    let hasTf = false;

    for (const q of specific) {
      const ak = getQuestionAnswerKeyInfo(q);
      if (ak.isAnnulled) annulledCount++;
      else if (ak.hasOfficialKey) gradableCount++;
      else pendingAnswerKeyCount++;

      const hasText = Boolean(
        (q.statementWithoutNumber || q.questionTextNormalized || q.questionText || '').trim()
      );
      if (!hasText && !q.originalImagePath) {
        hasMissingStatements = true;
      }

      if (q.questionType === 'true_false' || q.banca.toUpperCase().includes('CEBRASPE')) {
        hasTf = true;
      } else {
        hasMc = true;
      }
    }

    const examAttempts = [...(attemptsByExamKey.get(examKey) || [])].sort((a, b) =>
      (b.updatedAt || b.startedAt).localeCompare(a.updatedAt || a.startedAt)
    );
    const activeAttempt =
      examAttempts.find((a) => a.status === 'in_progress') || null;
    const completedAttempts = examAttempts
      .filter((a) => a.status === 'completed')
      .sort((a, b) =>
        (b.finishedAt || b.updatedAt).localeCompare(a.finishedAt || a.updatedAt)
      );
    const abandonedAttemptsCount = examAttempts.filter(
      (a) => a.status === 'abandoned'
    ).length;

    const lastAttempt = completedAttempts[0] || null;
    const bestAttempt =
      completedAttempts.length > 0
        ? completedAttempts.reduce((best, cur) =>
            getExamAccuracyValue(cur) > getExamAccuracyValue(best) ? cur : best
          )
        : null;

    const akSummary = deriveAnswerKeyStatusForList(specific, meta);

    let status: SimuladoCatalogStatus = 'nao_iniciado';
    let statusLabel = 'Não iniciado';

    if (activeAttempt) {
      status = 'em_andamento';
      statusLabel = 'Em andamento';
    } else if (gradableCount === 0 || (specific.length > 0 && pendingAnswerKeyCount === specific.length)) {
      status = 'pendente_gabarito';
      statusLabel = 'Pendente de validação do gabarito';
    } else if (completedAttempts.length > 0) {
      status = 'concluido_nova_tentativa';
      statusLabel = 'Concluído · Disponível para nova tentativa';
    }

    const questionType: SimuladoExamCatalogItem['questionType'] =
      hasMc && hasTf ? 'mixed' : hasTf ? 'true_false' : 'multiple_choice';

    items.push({
      examKey,
      examId: meta?.exam_id || sample.examId,
      examName: meta?.exam_name || sample.prova,
      concursoCurto: sample.concursoCurto,
      empresa: meta?.company || sample.empresa,
      ano: meta ? String(meta.year) : sample.ano,
      banca: meta?.bank || sample.banca,
      enfase: meta?.emphasis || sample.enfase,
      questionType,
      specificQuestions: specific,
      specificCount: specific.length,
      excludedBasicCount,
      doubtfulQuestions: doubtful,
      doubtfulCount: doubtful.length,
      gradableCount,
      annulledCount,
      pendingAnswerKeyCount,
      answerKeyStatus: akSummary.status,
      answerKeyStatusLabel: akSummary.label,
      status,
      statusLabel,
      activeAttempt,
      completedAttempts,
      abandonedAttemptsCount,
      lastAttempt,
      bestAttempt,
      hasMissingStatements,
      isCustom: Boolean(sample.isCustom),
    });
  }

  return items.sort(
    (a, b) =>
      Number.parseFloat(b.ano || '0') - Number.parseFloat(a.ano || '0') ||
      a.examName.localeCompare(b.examName)
  );
}

export function createSimuladoAttempt(
  catalogItem: SimuladoExamCatalogItem
): SimuladoAttemptRecord {
  const nowIso = new Date().toISOString();
  const attemptId = `sim-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    attemptId,
    examKey: catalogItem.examKey,
    examId: catalogItem.examId,
    examName: catalogItem.examName,
    banca: catalogItem.banca,
    empresa: catalogItem.empresa,
    ano: catalogItem.ano,
    enfase: catalogItem.enfase,
    startedAt: nowIso,
    updatedAt: nowIso,
    elapsedSeconds: 0,
    questionIds: catalogItem.specificQuestions.map((q) => q.id),
    answers: {},
    currentIndex: 0,
    status: 'in_progress',
    answerKeyVersionSummary: catalogItem.answerKeyStatusLabel,
  };
}

export function updateAttemptAnswer(
  attempt: SimuladoAttemptRecord,
  questionId: string,
  choice: string | null
): SimuladoAttemptRecord {
  if (attempt.status !== 'in_progress') {
    return attempt;
  }
  const nextAnswers = { ...attempt.answers };
  if (choice === null || choice.trim() === '') {
    delete nextAnswers[questionId];
  } else {
    nextAnswers[questionId] = choice;
  }
  return {
    ...attempt,
    answers: nextAnswers,
    updatedAt: new Date().toISOString(),
  };
}

export function resetSimuladoAttempt(
  attempt: SimuladoAttemptRecord
): SimuladoAttemptRecord {
  if (attempt.status !== 'in_progress') {
    return attempt;
  }
  const nowIso = new Date().toISOString();
  return {
    ...attempt,
    answers: {},
    currentIndex: 0,
    elapsedSeconds: 0,
    updatedAt: nowIso,
  };
}

export function abandonSimuladoAttempt(
  attempt: SimuladoAttemptRecord
): SimuladoAttemptRecord {
  if (attempt.status !== 'in_progress') return attempt;
  const nowIso = new Date().toISOString();
  return {
    ...attempt,
    status: 'abandoned',
    finishedAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Evaluates a completed simulado attempt strictly against registered official
 * answer keys without inventing or inferring missing keys.
 */
export function gradeSimuladoAttempt(
  attempt: SimuladoAttemptRecord,
  allQuestions: QuestionRecord[],
  finalElapsedSeconds?: number
): SimuladoAttemptRecord {
  if (attempt.status === 'completed' && attempt.gradedResult) {
    return attempt;
  }

  const qMap = new Map<string, QuestionRecord>();
  for (const q of allQuestions) {
    qMap.set(q.id, q);
  }

  const nowIso = new Date().toISOString();
  const outcomes: SimuladoQuestionOutcome[] = [];

  let answeredCount = 0;
  let gradableCount = 0;
  let answeredGradableCount = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;
  let pendingKeyCount = 0;
  let annulledCount = 0;

  const discMap = new Map<
    string,
    {
      total: number;
      answered: number;
      gradable: number;
      correct: number;
      wrong: number;
      blank: number;
      annulled: number;
      pendingKey: number;
      questionIds: string[];
      wrongQuestionIds: string[];
      correctQuestionIds: string[];
    }
  >();

  const topicMap = new Map<
    string,
    {
      topic: string;
      discipline: string;
      isUnclassified: boolean;
      total: number;
      answered: number;
      gradable: number;
      correct: number;
      wrong: number;
      blank: number;
      questionIds: string[];
      wrongQuestionIds: string[];
    }
  >();

  attempt.questionIds.forEach((qId, idx) => {
    const q = qMap.get(qId);
    if (!q) return;

    const ak = getQuestionAnswerKeyInfo(q);
    const rawUser = attempt.answers[q.id];
    const userAnswer = rawUser && rawUser.trim() ? rawUser.trim() : null;
    if (userAnswer !== null) {
      answeredCount++;
    }

    const discipline = getQuestionDisciplineLabel(q);
    const { topic, subtopic, isUnclassified } = getQuestionTopicMetadata(q);

    let gradeStatus: SimuladoQuestionGradeStatus;

    if (ak.isAnnulled) {
      gradeStatus = 'ANULADA';
      annulledCount++;
    } else if (!ak.hasOfficialKey || !ak.expectedChoiceValue) {
      gradeStatus = 'SEM GABARITO VALIDADO';
      pendingKeyCount++;
    } else {
      gradableCount++;
      if (userAnswer === null) {
        gradeStatus = 'NÃO RESPONDIDA';
        blankCount++;
      } else {
        answeredGradableCount++;
        const matched = isAnswerMatchingGabarito(
          userAnswer,
          ak.expectedChoiceValue,
          q
        );
        if (matched) {
          gradeStatus = 'CORRETA';
          correctCount++;
        } else {
          gradeStatus = 'ERRADA';
          wrongCount++;
        }
      }
    }

    outcomes.push({
      questionId: q.id,
      originalNumber: q.questao,
      simuladoOrder: idx + 1,
      discipline,
      topic,
      subtopic,
      isUnclassifiedTopic: isUnclassified,
      userAnswer,
      expectedAnswer: ak.expectedChoiceValue,
      expectedDisplayLabel: ak.isAnnulled
        ? 'ANULADA'
        : ak.shortAnswerLabel || 'Sem gabarito validado',
      gradeStatus,
      answerKeySnapshot: {
        status: q.answerKey?.status || q.answerKeyStatus || 'none',
        statusLabel: ak.statusBadgeLabel,
        expectedChoiceValue: ak.expectedChoiceValue,
        shortAnswerLabel: ak.shortAnswerLabel,
        isAnnulled: ak.isAnnulled,
        sourcePdf: ak.sourcePdf,
        sourcePage: ak.sourcePage,
        previousValue: ak.previousValue,
      },
    });

    // Discipline aggregation
    const dEntry = discMap.get(discipline) || {
      total: 0,
      answered: 0,
      gradable: 0,
      correct: 0,
      wrong: 0,
      blank: 0,
      annulled: 0,
      pendingKey: 0,
      questionIds: [],
      wrongQuestionIds: [],
      correctQuestionIds: [],
    };
    dEntry.total++;
    dEntry.questionIds.push(q.id);
    if (userAnswer !== null) dEntry.answered++;
    if (gradeStatus === 'CORRETA') {
      dEntry.gradable++;
      dEntry.correct++;
      dEntry.correctQuestionIds.push(q.id);
    } else if (gradeStatus === 'ERRADA') {
      dEntry.gradable++;
      dEntry.wrong++;
      dEntry.wrongQuestionIds.push(q.id);
    } else if (gradeStatus === 'NÃO RESPONDIDA') {
      dEntry.gradable++;
      dEntry.blank++;
    } else if (gradeStatus === 'ANULADA') {
      dEntry.annulled++;
    } else {
      dEntry.pendingKey++;
    }
    discMap.set(discipline, dEntry);

    // Topic aggregation
    const topicKey = `${discipline}::${topic}`;
    const tEntry = topicMap.get(topicKey) || {
      topic,
      discipline,
      isUnclassified,
      total: 0,
      answered: 0,
      gradable: 0,
      correct: 0,
      wrong: 0,
      blank: 0,
      questionIds: [],
      wrongQuestionIds: [],
    };
    tEntry.total++;
    tEntry.questionIds.push(q.id);
    if (userAnswer !== null) tEntry.answered++;
    if (gradeStatus === 'CORRETA') {
      tEntry.gradable++;
      tEntry.correct++;
    } else if (gradeStatus === 'ERRADA') {
      tEntry.gradable++;
      tEntry.wrong++;
      tEntry.wrongQuestionIds.push(q.id);
    } else if (gradeStatus === 'NÃO RESPONDIDA') {
      tEntry.gradable++;
      tEntry.blank++;
    }
    topicMap.set(topicKey, tEntry);
  });

  const byDiscipline: SimuladoDisciplineBreakdown[] = Array.from(discMap.entries())
    .map(([discipline, d]) => {
      const answeredGradable = d.correct + d.wrong;
      return {
        discipline,
        total: d.total,
        answered: d.answered,
        gradable: d.gradable,
        correct: d.correct,
        wrong: d.wrong,
        blank: d.blank,
        annulled: d.annulled,
        pendingKey: d.pendingKey,
        accuracyAnsweredPct:
          answeredGradable > 0 ? (d.correct / answeredGradable) * 100 : null,
        accuracyGradablePct:
          d.gradable > 0 ? (d.correct / d.gradable) * 100 : null,
        questionIds: d.questionIds,
        wrongQuestionIds: d.wrongQuestionIds,
        correctQuestionIds: d.correctQuestionIds,
      };
    })
    .sort((a, b) => b.wrong - a.wrong || b.total - a.total || a.discipline.localeCompare(b.discipline));

  const byTopic: SimuladoTopicBreakdown[] = Array.from(topicMap.values())
    .map((t) => {
      const answeredGradable = t.correct + t.wrong;
      return {
        topic: t.topic,
        discipline: t.discipline,
        isUnclassified: t.isUnclassified,
        total: t.total,
        answered: t.answered,
        gradable: t.gradable,
        correct: t.correct,
        wrong: t.wrong,
        blank: t.blank,
        accuracyAnsweredPct:
          answeredGradable > 0 ? (t.correct / answeredGradable) * 100 : null,
        questionIds: t.questionIds,
        wrongQuestionIds: t.wrongQuestionIds,
      };
    })
    .sort((a, b) => b.wrong - a.wrong || b.total - a.total || a.topic.localeCompare(b.topic));

  const topErrorTopics = byTopic
    .filter((t) => t.wrong > 0)
    .sort((a, b) => b.wrong - a.wrong || a.topic.localeCompare(b.topic))
    .slice(0, 8)
    .map((t) => ({
      topic: t.topic,
      discipline: t.discipline,
      wrongCount: t.wrong,
      isUnclassified: t.isUnclassified,
    }));

  const accuracyOverAnsweredPct =
    answeredGradableCount > 0 ? (correctCount / answeredGradableCount) * 100 : null;
  const accuracyOverGradablePct =
    gradableCount > 0 ? (correctCount / gradableCount) * 100 : null;

  const gradedResult: SimuladoGradedResult = {
    totalQuestions: outcomes.length,
    answeredCount,
    gradableCount,
    answeredGradableCount,
    correctCount,
    wrongCount,
    blankCount,
    pendingKeyCount,
    annulledCount,
    accuracyOverAnsweredPct,
    accuracyOverGradablePct,
    hasPendingAnswerKeys: pendingKeyCount > 0,
    hasAnnulledQuestions: annulledCount > 0,
    outcomes,
    byDiscipline,
    byTopic,
    topErrorTopics,
    gradedAt: nowIso,
  };

  return {
    ...attempt,
    status: 'completed',
    finishedAt: nowIso,
    updatedAt: nowIso,
    elapsedSeconds:
      typeof finalElapsedSeconds === 'number'
        ? finalElapsedSeconds
        : attempt.elapsedSeconds,
    gradedResult,
  };
}

/**
 * Resolves registered comment / resolution for a question without inventing explanations.
 */
export function getRegisteredQuestionResolution(
  q: QuestionRecord,
  studiesMap: Record<string, QuestionEngineeringStudy> = {}
): {
  hasRegisteredResolution: boolean;
  commentaryText: string;
  sourceLabel: string | null;
  whatItTested: string | null;
  commonTrap: string | null;
  studyTip: string | null;
} {
  const userStudy = studiesMap[q.id];
  if (userStudy?.analiseBanca?.trim()) {
    return {
      hasRegisteredResolution: true,
      commentaryText: userStudy.analiseBanca.trim(),
      sourceLabel: 'Estudo registrado em Engenharia e Distratores',
      whatItTested: q.exigencia?.trim() || null,
      commonTrap: null,
      studyTip: null,
    };
  }

  if (q.examId === 'TRANSPETRO_2026_3_DUTOS_TERMINAIS') {
    const cg14 = SPECIFIC_QUESTIONS_DATA.find((item) => item.number === q.questao);
    if (cg14 && cg14.stepByStepMethod.length > 0) {
      return {
        hasRegisteredResolution: true,
        commentaryText: cg14.stepByStepMethod.join('\n'),
        sourceLabel: 'Resolução técnica cadastrada (Análise CESGRANRIO 14)',
        whatItTested: cg14.whatBoardAssessed || q.exigencia?.trim() || null,
        commonTrap: cg14.commonTrap || null,
        studyTip: cg14.recommendedStudyStrategy || null,
      };
    }
  }

  const obsAnalise = (q.observacaoAnalise || '').trim();
  const obsClass = (q.observacaoClassificacao || '').trim();
  if (obsAnalise || obsClass) {
    return {
      hasRegisteredResolution: true,
      commentaryText: [obsAnalise, obsClass].filter(Boolean).join('\n'),
      sourceLabel: 'Observação registrada no cadastro da Central de Provas',
      whatItTested: q.exigencia?.trim() || null,
      commonTrap: null,
      studyTip: null,
    };
  }

  return {
    hasRegisteredResolution: false,
    commentaryText: 'Esta questão ainda não possui comentário ou resolução cadastrada.',
    sourceLabel: null,
    whatItTested: q.exigencia?.trim() || null,
    commonTrap: null,
    studyTip: null,
  };
}

/**
 * Groups wrong answers by registered discipline/topic/subtopic and finds
 * correlated questions already registered in the Central de Provas.
 * Never fabricates correlations for unclassified questions.
 */
export function buildCorrelatedErrorGroups(
  attempt: SimuladoAttemptRecord,
  allQuestions: QuestionRecord[]
): CorrelatedErrorGroup[] {
  const graded = attempt.gradedResult;
  if (!graded) return [];

  const qMap = new Map<string, QuestionRecord>();
  for (const q of allQuestions) {
    qMap.set(q.id, q);
  }

  const wrongOutcomes = graded.outcomes.filter((o) => o.gradeStatus === 'ERRADA');
  if (wrongOutcomes.length === 0) return [];

  const groups = new Map<
    string,
    {
      discipline: string;
      topic: string;
      subtopic: string;
      isUnclassified: boolean;
      wrongQuestions: { question: QuestionRecord; outcome: SimuladoQuestionOutcome }[];
      codes: Set<string>;
      unifiedTopics: Set<string>;
    }
  >();

  for (const outcome of wrongOutcomes) {
    const q = qMap.get(outcome.questionId);
    if (!q) continue;

    const groupKey = outcome.isUnclassifiedTopic
      ? '__UNCLASSIFIED__'
      : `${outcome.discipline}::${outcome.topic}`;

    const entry = groups.get(groupKey) || {
      discipline: outcome.discipline,
      topic: outcome.topic,
      subtopic: outcome.subtopic,
      isUnclassified: outcome.isUnclassifiedTopic,
      wrongQuestions: [],
      codes: new Set<string>(),
      unifiedTopics: new Set<string>(),
    };

    entry.wrongQuestions.push({ question: q, outcome });
    if (!outcome.isUnclassifiedTopic) {
      if (q.codigoPrograma) entry.codes.add(q.codigoPrograma.trim());
      for (const sec of q.conteudosSecundarios) {
        if (sec.trim()) entry.codes.add(sec.trim());
      }
      if (q.topicoEditalUnificado) entry.unifiedTopics.add(q.topicoEditalUnificado);
      if (outcome.subtopic && !entry.subtopic.includes(outcome.subtopic)) {
        entry.subtopic = entry.subtopic
          ? `${entry.subtopic} · ${outcome.subtopic}`
          : outcome.subtopic;
      }
    }

    groups.set(groupKey, entry);
  }

  const result: CorrelatedErrorGroup[] = [];

  for (const [groupKey, entry] of groups.entries()) {
    const wrongIds = new Set(entry.wrongQuestions.map((w) => w.question.id));
    const relatedBankQuestions = entry.isUnclassified
      ? []
      : allQuestions
          .filter((candidate) => {
            if (wrongIds.has(candidate.id)) return false;
            const sameUnified =
              candidate.topicoEditalUnificado &&
              entry.unifiedTopics.has(candidate.topicoEditalUnificado);
            const sameTopic =
              candidate.topico && candidate.topico === entry.topic;
            const sameCode =
              candidate.codigoPrograma &&
              entry.codes.has(candidate.codigoPrograma.trim());
            return Boolean(sameUnified || sameTopic || sameCode);
          })
          .slice(0, 8);

    result.push({
      groupKey,
      discipline: entry.discipline,
      topic: entry.topic,
      subtopic: entry.subtopic,
      isUnclassified: entry.isUnclassified,
      wrongCount: entry.wrongQuestions.length,
      wrongQuestions: entry.wrongQuestions,
      relatedCodes: Array.from(entry.codes).sort(),
      unifiedSyllabusTopic: Array.from(entry.unifiedTopics)[0] || '',
      relatedBankQuestions,
    });
  }

  return result.sort((a, b) => {
    if (a.isUnclassified !== b.isUnclassified) return a.isUnclassified ? 1 : -1;
    return b.wrongCount - a.wrongCount || a.topic.localeCompare(b.topic);
  });
}

export function buildExamAttemptComparison(
  attempts: SimuladoAttemptRecord[],
  examKey: string
): SimuladoAttemptComparison | null {
  const completed = attempts
    .filter((a) => a.examKey === examKey && a.status === 'completed' && a.gradedResult)
    .sort((a, b) =>
      (a.finishedAt || a.startedAt).localeCompare(b.finishedAt || b.startedAt)
    );

  if (completed.length < 2) return null;

  const firstAttempt = completed[0];
  const latestAttempt = completed[completed.length - 1];
  const bestAttempt = completed.reduce((best, cur) =>
    getExamAccuracyValue(cur) > getExamAccuracyValue(best) ? cur : best
  );

  const firstAcc = getExamAccuracyValue(firstAttempt);
  const latestAcc = getExamAccuracyValue(latestAttempt);
  const deltaPercentagePoints =
    firstAcc >= 0 && latestAcc >= 0 ? latestAcc - firstAcc : null;

  const firstTopics = new Map(
    (firstAttempt.gradedResult?.byTopic || []).map((t) => [t.topic, t])
  );
  const latestTopics = latestAttempt.gradedResult?.byTopic || [];

  const improvedTopics: SimuladoAttemptComparison['improvedTopics'] = [];
  for (const lt of latestTopics) {
    const ft = firstTopics.get(lt.topic);
    if (
      ft &&
      ft.accuracyAnsweredPct !== null &&
      lt.accuracyAnsweredPct !== null &&
      lt.accuracyAnsweredPct > ft.accuracyAnsweredPct
    ) {
      improvedTopics.push({
        topic: lt.topic,
        firstAccuracyPct: ft.accuracyAnsweredPct,
        latestAccuracyPct: lt.accuracyAnsweredPct,
        deltaPct: lt.accuracyAnsweredPct - ft.accuracyAnsweredPct,
      });
    }
  }
  improvedTopics.sort((a, b) => b.deltaPct - a.deltaPct);

  const errorOccurrences = new Map<string, number>();
  for (const att of completed) {
    for (const t of att.gradedResult?.byTopic || []) {
      if (t.wrong > 0) {
        errorOccurrences.set(t.topic, (errorOccurrences.get(t.topic) || 0) + 1);
      }
    }
  }

  const persistentErrorTopics = latestTopics
    .filter((t) => t.wrong > 0 && (errorOccurrences.get(t.topic) || 0) >= 2)
    .map((t) => ({
      topic: t.topic,
      latestWrongCount: t.wrong,
      occurrencesAcrossAttempts: errorOccurrences.get(t.topic) || 1,
    }))
    .sort(
      (a, b) =>
        b.occurrencesAcrossAttempts - a.occurrencesAcrossAttempts ||
        b.latestWrongCount - a.latestWrongCount
    );

  return {
    examKey,
    examName: latestAttempt.examName,
    totalCompleted: completed.length,
    firstAttempt,
    latestAttempt,
    bestAttempt,
    deltaPercentagePoints,
    improvedTopics,
    persistentErrorTopics,
  };
}

export function buildConsolidatedDisciplinePerformance(
  attempts: SimuladoAttemptRecord[]
): ConsolidatedDisciplinePerformance[] {
  const completed = attempts.filter(
    (a) => a.status === 'completed' && a.gradedResult
  );
  if (completed.length === 0) return [];

  const discMap = new Map<
    string,
    {
      totalPresented: number;
      correct: number;
      wrong: number;
      blank: number;
      attemptIds: Set<string>;
      completedQIds: Set<string>;
      correctQIds: Set<string>;
      wrongQIds: Set<string>;
      topicErrors: Map<string, { wrongCount: number; isUnclassified: boolean }>;
    }
  >();

  for (const att of completed) {
    const res = att.gradedResult!;
    for (const d of res.byDiscipline) {
      const entry = discMap.get(d.discipline) || {
        totalPresented: 0,
        correct: 0,
        wrong: 0,
        blank: 0,
        attemptIds: new Set<string>(),
        completedQIds: new Set<string>(),
        correctQIds: new Set<string>(),
        wrongQIds: new Set<string>(),
        topicErrors: new Map(),
      };
      entry.totalPresented += d.total;
      entry.correct += d.correct;
      entry.wrong += d.wrong;
      entry.blank += d.blank;
      entry.attemptIds.add(att.attemptId);
      d.questionIds.forEach((id) => entry.completedQIds.add(id));
      d.correctQuestionIds.forEach((id) => entry.correctQIds.add(id));
      d.wrongQuestionIds.forEach((id) => entry.wrongQIds.add(id));
      discMap.set(d.discipline, entry);
    }

    for (const t of res.byTopic) {
      if (t.wrong <= 0) continue;
      const entry = discMap.get(t.discipline);
      if (!entry) continue;
      const prev = entry.topicErrors.get(t.topic) || {
        wrongCount: 0,
        isUnclassified: t.isUnclassified,
      };
      entry.topicErrors.set(t.topic, {
        wrongCount: prev.wrongCount + t.wrong,
        isUnclassified: t.isUnclassified,
      });
    }
  }

  return Array.from(discMap.entries())
    .map(([discipline, d]) => {
      const answered = d.correct + d.wrong;
      return {
        discipline,
        totalAnsweredQuestions: answered,
        totalQuestionsPresented: d.totalPresented,
        correctCount: d.correct,
        wrongCount: d.wrong,
        blankCount: d.blank,
        accuracyPct: answered > 0 ? (d.correct / answered) * 100 : null,
        attemptIds: Array.from(d.attemptIds),
        completedQuestionIds: Array.from(d.completedQIds),
        correctQuestionIds: Array.from(d.correctQIds),
        wrongQuestionIds: Array.from(d.wrongQIds),
        topErrorTopics: Array.from(d.topicErrors.entries())
          .map(([topic, info]) => ({
            topic,
            wrongCount: info.wrongCount,
            isUnclassified: info.isUnclassified,
          }))
          .sort((a, b) => b.wrongCount - a.wrongCount),
      };
    })
    .sort((a, b) => b.totalQuestionsPresented - a.totalQuestionsPresented);
}

export function loadSimuladoAttemptsFromStorage(): SimuladoAttemptRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LS_SIMULADO_ATTEMPTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SimuladoAttemptRecord =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.attemptId === 'string' &&
        typeof item.examKey === 'string' &&
        Array.isArray(item.questionIds) &&
        typeof item.answers === 'object' &&
        item.answers !== null &&
        (item.status === 'in_progress' ||
          item.status === 'completed' ||
          item.status === 'abandoned')
    );
  } catch {
    return [];
  }
}

export function saveSimuladoAttemptsToStorage(
  attempts: SimuladoAttemptRecord[]
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LS_SIMULADO_ATTEMPTS, JSON.stringify(attempts));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function formatDurationSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  }
  return `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}
