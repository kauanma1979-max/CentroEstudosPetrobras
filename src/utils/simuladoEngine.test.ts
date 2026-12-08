import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildUnifiedDatabase,
  createRecordsFromNewExam,
  enrichDatabaseWithAnswerBank,
  mergeSpecificQuestionsDatabase,
} from './examIntelligence';
import {
  abandonSimuladoAttempt,
  buildConsolidatedDisciplinePerformance,
  buildCorrelatedErrorGroups,
  buildExamAttemptComparison,
  buildSimuladoExamCatalog,
  classifyQuestionSpecificity,
  createSimuladoAttempt,
  getRegisteredQuestionResolution,
  gradeSimuladoAttempt,
  resetSimuladoAttempt,
  updateAttemptAnswer,
} from './simuladoEngine';
import type {
  QuestionRecord,
  RawQuestionBankPayload,
  RawQuestionCorrelationPayload,
  SpecificExamMetadata,
  SpecificQuestionsPayload,
} from '../types/exam';

const paretoCsv = fs.readFileSync(
  path.resolve('public/assets/aistudio/Base_Questoes_Pareto_0ab26850.csv'),
  'utf-8'
);
const principalCsv = fs.readFileSync(
  path.resolve('public/assets/aistudio/Questoes_270_base_principal_8e6a3811.csv'),
  'utf-8'
);
const bankJson = JSON.parse(
  fs.readFileSync(
    path.resolve(
      'public/assets/aistudio/banco_questoes_operacao_dutos_app_63a3f59b.json'
    ),
    'utf-8'
  )
) as RawQuestionBankPayload;
const correlacaoJson = JSON.parse(
  fs.readFileSync(
    path.resolve('public/assets/aistudio/correlacao_questoes_app_53d7bc78.json'),
    'utf-8'
  )
) as RawQuestionCorrelationPayload;
const specificJson = JSON.parse(
  fs.readFileSync(
    path.resolve('public/data/questoes_especificas.min.json'),
    'utf-8'
  )
) as SpecificQuestionsPayload;
const provasJson = JSON.parse(
  fs.readFileSync(path.resolve('public/data/provas.json'), 'utf-8')
) as SpecificExamMetadata[];

function loadFullDb(): QuestionRecord[] {
  const unified = buildUnifiedDatabase(paretoCsv, principalCsv);
  const enriched = enrichDatabaseWithAnswerBank(
    unified,
    bankJson,
    correlacaoJson
  );
  return mergeSpecificQuestionsDatabase(enriched, specificJson, provasJson);
}

test('TESTE A: discovers all 6 registered exams individually and auto-detects newly added exams', () => {
  const db = loadFullDb();
  const catalog = buildSimuladoExamCatalog(db, provasJson, []);

  assert.equal(catalog.length, 6);
  const examIds = new Set(catalog.map((c) => c.examId));
  assert.equal(examIds.size, 6);
  assert.ok(examIds.has('TRANSPETRO_2026_3_DUTOS_TERMINAIS'));
  assert.ok(examIds.has('TRANSPETRO_2018_OPERACAO'));
  assert.ok(examIds.has('PETROBRAS_2023_1_OPERACAO'));
  assert.ok(examIds.has('PETROBRAS_2023_2_OPERACAO'));
  assert.ok(examIds.has('TRANSPETRO_2023_1_DUTOS_TERMINAIS'));
  assert.ok(examIds.has('ANSA_2026_OPERACAO'));

  // Simulate adding a new exam dynamically
  const added = createRecordsFromNewExam({
    prova: 'Petrobras 2027 — Teste Automático',
    banca: 'CESGRANRIO',
    empresa: 'Petrobras',
    ano: '2027',
    enfase: 'Operação',
    arquivoOrigem: '2027_operacao.pdf',
    questoes: [
      {
        questao: 21,
        paginaPdf: 2,
        areaOriginal: 'Equipamentos de processo',
        tema: 'Bombas centrífugas — NPSH',
        grupoEstudo: 'Equipamentos, Tubulações e Bombas',
        vinculo: 'Direto',
        codigoPrograma: 'B3.03',
        conteudosSecundarios: '',
        exigencia: 'Calcular NPSH disponível.',
      },
    ],
  });

  const expandedCatalog = buildSimuladoExamCatalog(
    [...db, ...added],
    provasJson,
    []
  );
  assert.equal(expandedCatalog.length, 7);
  const newItem = expandedCatalog.find(
    (c) => c.examName === 'Petrobras 2027 — Teste Automático'
  );
  assert.ok(newItem);
  assert.equal(newItem.specificCount, 1);
  assert.equal(newItem.status, 'pendente_gabarito');
});

test('TESTE B: excludes basic subjects and flags doubtful classification without auto-including', () => {
  const db = loadFullDb();
  const baseCatalog = buildSimuladoExamCatalog(db, provasJson, []);
  const totalSpecific = baseCatalog.reduce((s, c) => s + c.specificCount, 0);
  assert.equal(totalSpecific, 310);

  const sampleMeta = provasJson.find(
    (m) => m.exam_id === 'TRANSPETRO_2026_3_DUTOS_TERMINAIS'
  )!;

  const basicByFlag: QuestionRecord = {
    ...db[0],
    id: 'test-basic-flag',
    questao: 5,
    basicSubjectsExcluded: false,
  };
  assert.equal(classifyQuestionSpecificity(basicByFlag, sampleMeta), 'basic');

  const basicByArea: QuestionRecord = {
    ...db[0],
    id: 'test-basic-area',
    examId: undefined,
    basicSubjectsExcluded: undefined,
    areaOriginal: 'Língua Portuguesa',
    grupoEstudo: 'Conhecimentos Básicos',
  };
  assert.equal(classifyQuestionSpecificity(basicByArea), 'basic');

  // Ambiguous physics/math without registered specific provenance MUST be flagged as doubtful
  const doubtfulCustom: QuestionRecord = {
    ...db[0],
    id: 'test-doubtful',
    prova: 'Prova Experimental 2027',
    examId: undefined,
    questao: 12,
    areaOriginal: 'Matemática',
    grupoEstudo: 'Não classificado',
    codigoPrograma: '',
    basicSubjectsExcluded: undefined,
    isCustom: true,
  };
  assert.equal(classifyQuestionSpecificity(doubtfulCustom), 'doubtful');

  const mixedCatalog = buildSimuladoExamCatalog([doubtfulCustom, basicByArea], [], []);
  const customExam = mixedCatalog.find(
    (c) => c.examName === 'Prova Experimental 2027'
  );
  assert.ok(customExam);
  assert.equal(customExam.specificCount, 0);
  assert.equal(customExam.doubtfulCount, 1);
});

test('TESTE C: preserves original sequence, numbering, statements, alternatives, and references', () => {
  const db = loadFullDb();
  const catalog = buildSimuladoExamCatalog(db, provasJson, []);
  const tp2026 = catalog.find(
    (c) => c.examId === 'TRANSPETRO_2026_3_DUTOS_TERMINAIS'
  )!;

  assert.equal(tp2026.specificCount, 40);
  assert.equal(tp2026.specificQuestions[0].questao, 21);
  assert.equal(tp2026.specificQuestions[39].questao, 60);

  for (let i = 1; i < tp2026.specificQuestions.length; i++) {
    assert.ok(
      tp2026.specificQuestions[i].questao >
        tp2026.specificQuestions[i - 1].questao
    );
  }

  const q22 = tp2026.specificQuestions.find((q) => q.questao === 22)!;
  assert.equal(q22.alternatives?.length, 5);
  assert.deepEqual(
    q22.alternatives?.map((a) => a.label),
    ['A', 'B', 'C', 'D', 'E']
  );
  assert.ok(q22.originalImagePath);
  assert.ok(q22.specificPdfPath);
});

test('TESTE D, E, F, G: answer selection, strict secrecy before finalization, joint grading, blank/annulled/pending rules', () => {
  const db = loadFullDb();
  // Create a controlled mix using Transpetro 2018 (has Q36 annulled!) + 1 pending custom question
  const catalog = buildSimuladoExamCatalog(db, provasJson, []);
  const tp2018 = catalog.find((c) => c.examId === 'TRANSPETRO_2018_OPERACAO')!;

  const nonAnnulled = tp2018.specificQuestions.filter((q) => !q.isAnnulled);
  const annulledQ = tp2018.specificQuestions.find((q) => q.isAnnulled)!;

  const pendingQ: QuestionRecord = {
    ...nonAnnulled[0],
    id: `${tp2018.examName}::99`,
    questao: 99,
    answerKey: undefined,
    answerKeyStatus: 'pending',
    correctAnswer: null,
    correctOptionLabel: null,
    correctJudgment: null,
    isAnnulled: false,
    basicSubjectsExcluded: true,
  };

  const augmentedItem = {
    ...tp2018,
    specificQuestions: [
      ...nonAnnulled.slice(0, 4),
      annulledQ,
      pendingQ,
    ],
  };

  let attempt = createSimuladoAttempt(augmentedItem);
  assert.equal(attempt.status, 'in_progress');
  assert.equal(attempt.gradedResult, undefined);

  const q0 = augmentedItem.specificQuestions[0];
  const q1 = augmentedItem.specificQuestions[1];
  const q2 = augmentedItem.specificQuestions[2]; // left blank
  const q3 = augmentedItem.specificQuestions[3];
  const qAnnulled = augmentedItem.specificQuestions[4]; // Q36 annulled
  const qPending = augmentedItem.specificQuestions[5];

  // Select and change an answer
  attempt = updateAttemptAnswer(attempt, q0.id, 'A');
  assert.equal(attempt.answers[q0.id], 'A');
  attempt = updateAttemptAnswer(attempt, q0.id, q0.correctOptionLabel!);
  assert.equal(attempt.answers[q0.id], q0.correctOptionLabel);

  // Pick deliberately wrong answer on q1
  const wrongOpt = ['A', 'B', 'C', 'D', 'E'].find(
    (l) => l !== q1.correctOptionLabel
  )!;
  attempt = updateAttemptAnswer(attempt, q1.id, wrongOpt);

  // Select then clear q2 to leave blank
  attempt = updateAttemptAnswer(attempt, q2.id, 'B');
  attempt = updateAttemptAnswer(attempt, q2.id, null);
  assert.equal(attempt.answers[q2.id], undefined);

  // Correct on q3
  attempt = updateAttemptAnswer(attempt, q3.id, q3.correctOptionLabel!);
  // Answer annulled & pending
  attempt = updateAttemptAnswer(attempt, qAnnulled.id, 'C');
  attempt = updateAttemptAnswer(attempt, qPending.id, 'D');

  // Strict secrecy: still no gradedResult before finalizing
  assert.equal(attempt.gradedResult, undefined);

  // Finalize and grade jointly
  const gradedAttempt = gradeSimuladoAttempt(
    attempt,
    [...db, pendingQ],
    420
  );
  assert.equal(gradedAttempt.status, 'completed');
  assert.equal(gradedAttempt.elapsedSeconds, 420);

  // Completed attempt is locked against answer mutations
  const attemptedEdit = updateAttemptAnswer(gradedAttempt, q0.id, 'E');
  assert.equal(attemptedEdit.answers[q0.id], q0.correctOptionLabel);

  const res = gradedAttempt.gradedResult!;
  assert.equal(res.totalQuestions, 6);
  assert.equal(res.correctCount, 2);
  assert.equal(res.wrongCount, 1);
  assert.equal(res.blankCount, 1);
  assert.equal(res.annulledCount, 1);
  assert.equal(res.pendingKeyCount, 1);
  assert.equal(res.answeredGradableCount, 3); // q0, q1, q3
  assert.equal(res.gradableCount, 4); // q0, q1, q2, q3
  assert.ok(Math.abs((res.accuracyOverAnsweredPct ?? 0) - 66.6667) < 0.1);
  assert.equal(res.accuracyOverGradablePct, 50);

  const statusById = new Map(
    res.outcomes.map((o) => [o.questionId, o.gradeStatus])
  );
  assert.equal(statusById.get(q0.id), 'CORRETA');
  assert.equal(statusById.get(q1.id), 'ERRADA');
  assert.equal(statusById.get(q2.id), 'NÃO RESPONDIDA');
  assert.equal(statusById.get(qAnnulled.id), 'ANULADA');
  assert.equal(statusById.get(qPending.id), 'SEM GABARITO VALIDADO');
});

test('TESTE H: registered resolution fallback, correlated error grouping, and unclassified topic protection', () => {
  const db = loadFullDb();
  const catalog = buildSimuladoExamCatalog(db, provasJson, []);
  const tp2026 = catalog.find(
    (c) => c.examId === 'TRANSPETRO_2026_3_DUTOS_TERMINAIS'
  )!;

  const q22 = tp2026.specificQuestions.find((q) => q.questao === 22)!;
  const resQ22 = getRegisteredQuestionResolution(q22, {});
  assert.equal(resQ22.hasRegisteredResolution, true);

  // Unclassified question without commentary must return exact fallback message
  const unclassifiedQ: QuestionRecord = {
    ...q22,
    id: 'unclassified-test-q',
    examId: 'CUSTOM_TEST',
    tema: 'Não classificado',
    topico: 'Não classificado',
    subtopico: '',
    grupoEstudo: 'Não classificado',
    areaOriginal: '',
    observacaoAnalise: '',
    observacaoClassificacao: '',
    codigoPrograma: '',
    conteudosSecundarios: [],
    topicoEditalUnificado: '',
  };
  const noRes = getRegisteredQuestionResolution(unclassifiedQ, {});
  assert.equal(noRes.hasRegisteredResolution, false);
  assert.equal(
    noRes.commentaryText,
    'Esta questão ainda não possui comentário ou resolução cadastrada.'
  );

  let attempt = createSimuladoAttempt({
    ...tp2026,
    specificQuestions: [q22, unclassifiedQ],
  });
  const wrongForQ22 = ['A', 'B', 'C', 'D', 'E'].find(
    (l) => l !== q22.correctOptionLabel
  )!;
  attempt = updateAttemptAnswer(attempt, q22.id, wrongForQ22);
  attempt = updateAttemptAnswer(attempt, unclassifiedQ.id, wrongForQ22);
  const graded = gradeSimuladoAttempt(attempt, [...db, unclassifiedQ], 100);

  const groups = buildCorrelatedErrorGroups(graded, [...db, unclassifiedQ]);
  assert.equal(groups.length, 2);

  const classifiedGroup = groups.find((g) => !g.isUnclassified)!;
  assert.equal(classifiedGroup.wrongCount, 1);
  assert.ok(classifiedGroup.relatedBankQuestions.length > 0);

  const unclassifiedGroup = groups.find((g) => g.isUnclassified)!;
  assert.equal(
    unclassifiedGroup.topic,
    'Assunto não classificado — necessita de identificação.'
  );
  assert.equal(unclassifiedGroup.relatedBankQuestions.length, 0);
});

test('TESTE I: preserves separate attempts, compares improvement across retakes, and ignores abandoned attempts in grading', () => {
  const db = loadFullDb();
  const catalog = buildSimuladoExamCatalog(db, provasJson, []);
  const tp2026 = catalog.find(
    (c) => c.examId === 'TRANSPETRO_2026_3_DUTOS_TERMINAIS'
  )!;
  const subsetItem = {
    ...tp2026,
    specificQuestions: tp2026.specificQuestions.slice(0, 4),
  };

  // Attempt 1: 1 right, 3 wrong (25%)
  let a1 = createSimuladoAttempt(subsetItem);
  a1.startedAt = '2026-12-01T10:00:00.000Z';
  subsetItem.specificQuestions.forEach((q, idx) => {
    const wrong = ['A', 'B', 'C', 'D', 'E'].find(
      (l) => l !== q.correctOptionLabel
    )!;
    a1 = updateAttemptAnswer(
      a1,
      q.id,
      idx === 0 ? q.correctOptionLabel! : wrong
    );
  });
  const c1 = gradeSimuladoAttempt(a1, db, 200);
  c1.finishedAt = '2026-12-01T10:05:00.000Z';

  // Attempt 2: abandoned (must NOT count in comparison or discipline consolidation)
  let aAbandoned = createSimuladoAttempt(subsetItem);
  aAbandoned.startedAt = '2026-12-02T10:00:00.000Z';
  aAbandoned = updateAttemptAnswer(
    aAbandoned,
    subsetItem.specificQuestions[0].id,
    'A'
  );
  const abandoned = abandonSimuladoAttempt(aAbandoned);
  assert.equal(abandoned.status, 'abandoned');
  assert.equal(abandoned.gradedResult, undefined);

  // Attempt 3: 3 right, 1 wrong (75%)
  let a2 = createSimuladoAttempt(subsetItem);
  a2.startedAt = '2026-12-03T10:00:00.000Z';
  subsetItem.specificQuestions.forEach((q, idx) => {
    const wrong = ['A', 'B', 'C', 'D', 'E'].find(
      (l) => l !== q.correctOptionLabel
    )!;
    a2 = updateAttemptAnswer(
      a2,
      q.id,
      idx < 3 ? q.correctOptionLabel! : wrong
    );
  });
  const c2 = gradeSimuladoAttempt(a2, db, 180);
  c2.finishedAt = '2026-12-03T10:03:00.000Z';

  const allAttempts = [c1, abandoned, c2];
  const comp = buildExamAttemptComparison(allAttempts, subsetItem.examKey)!;
  assert.equal(comp.totalCompleted, 2);
  assert.equal(comp.firstAttempt.attemptId, c1.attemptId);
  assert.equal(comp.latestAttempt.attemptId, c2.attemptId);
  assert.equal(comp.bestAttempt.attemptId, c2.attemptId);
  assert.equal(comp.deltaPercentagePoints, 50);

  const discPerf = buildConsolidatedDisciplinePerformance(allAttempts);
  const totalCorrect = discPerf.reduce((s, d) => s + d.correctCount, 0);
  const totalWrong = discPerf.reduce((s, d) => s + d.wrongCount, 0);
  assert.equal(totalCorrect, 4); // 1 + 3
  assert.equal(totalWrong, 4); // 3 + 1
});

test('resetSimuladoAttempt clears all marked answers, currentIndex, and elapsedSeconds cleanly', () => {
  const db = loadFullDb();
  const catalog = buildSimuladoExamCatalog(db, provasJson, []);
  const tp2026 = catalog.find(
    (c) => c.examId === 'TRANSPETRO_2026_3_DUTOS_TERMINAIS'
  )!;

  let draft = createSimuladoAttempt(tp2026);
  draft = updateAttemptAnswer(draft, tp2026.specificQuestions[0].id, 'A');
  draft = updateAttemptAnswer(draft, tp2026.specificQuestions[1].id, 'B');
  draft = { ...draft, currentIndex: 12, elapsedSeconds: 345 };

  const reset = resetSimuladoAttempt(draft);
  assert.equal(reset.status, 'in_progress');
  assert.deepEqual(reset.answers, {});
  assert.equal(reset.currentIndex, 0);
  assert.equal(reset.elapsedSeconds, 0);
  assert.equal(reset.attemptId, draft.attemptId);
});
