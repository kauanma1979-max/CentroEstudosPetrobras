import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_CESGRANRIO14_QUESTIONS,
  CESGRANRIO14_QUESTION_BY_NUMBER,
  CONFUSION_PAIRS_LIST,
  DIFFICULTY_PROFILE_ROWS,
  DNA_FIVE_MECHANISMS,
  ESSENTIAL_15_SKILLS,
  EXAM_ANALYSIS_METADATA,
  ISA_51_TAG_COMPARISON_TABLE,
  SPECIFIC_BLOCKS_MAPPING,
  STUDY_PRIORITY_TIERS,
} from '../data/cesgranrio14';
import {
  calculateNpshAvailable,
  calculateTransmitter4to20mA,
} from './cesgranrio14Formulas';

test('contains strictly the 40 specific-knowledge questions (Q21 to Q60) with zero basic subjects', () => {
  assert.equal(ALL_CESGRANRIO14_QUESTIONS.length, 40);
  assert.equal(EXAM_ANALYSIS_METADATA.title, 'Análise da última prova Transpetro');

  for (let i = 1; i <= 20; i++) {
    assert.equal(
      CESGRANRIO14_QUESTION_BY_NUMBER[i],
      undefined,
      `Basic question Q${i} must not exist in specific-only analysis`
    );
  }

  for (let i = 21; i <= 60; i++) {
    const q = CESGRANRIO14_QUESTION_BY_NUMBER[i];
    assert.ok(q, `Missing specific question Q${i}`);
    assert.equal(q.number, i);
    assert.equal(q.code, `Q${i}`);
    assert.equal(q.blockGroup, 'Conhecimentos Específicos');
  }
});

test('Chapter 3 specific blocks sum strictly to 40 across 10 nuclei', () => {
  assert.equal(SPECIFIC_BLOCKS_MAPPING.length, 10);
  const totalSpecific = SPECIFIC_BLOCKS_MAPPING.reduce(
    (acc, b) => acc + b.quantity,
    0
  );
  assert.equal(totalSpecific, 40);
});

test('has zero raw {=tex} or LaTeX macro artifacts leaked into dataset', () => {
  const serialized = JSON.stringify(ALL_CESGRANRIO14_QUESTIONS);
  assert.equal(serialized.includes('{=tex}'), false);
  assert.equal(serialized.includes('\\boxed'), false);
  assert.equal(serialized.includes('\\frac'), false);
  assert.equal(serialized.includes('\\rightarrow'), false);
});

test('flags Q26 and Q29 explicitly with REVISAR / CONFERIR NO CADERNO ORIGINAL and validates official gabarito notes on all 40 questions', () => {
  const q26 = CESGRANRIO14_QUESTION_BY_NUMBER[26];
  const q29 = CESGRANRIO14_QUESTION_BY_NUMBER[29];
  assert.equal(q26.reviewAlert?.badge, 'REVISAR / CONFERIR NO CADERNO ORIGINAL');
  assert.equal(q29.reviewAlert?.badge, 'REVISAR / CONFERIR NO CADERNO ORIGINAL');

  const serialized = JSON.stringify(ALL_CESGRANRIO14_QUESTIONS);
  assert.equal(serialized.includes('sem gabarito oficial'), false);
  for (const q of ALL_CESGRANRIO14_QUESTIONS) {
    assert.ok(q.deducedOptionNote && q.deducedOptionNote.includes('Alternativa '), `Missing official answer note on ${q.code}`);
  }
});

test('uses explicit "Não detalhado na análise original" fallback when pageRef is absent from MD', () => {
  const q21 = CESGRANRIO14_QUESTION_BY_NUMBER[21];
  assert.equal(q21.pageRef, 'Não detalhado na análise original');
  const q57 = CESGRANRIO14_QUESTION_BY_NUMBER[57];
  assert.equal(q57.pageRef, 'Página 15');
  const q59 = CESGRANRIO14_QUESTION_BY_NUMBER[59];
  assert.equal(q59.pageRef, 'Página 16');
});

test('DNA mechanisms, difficulty rows, and strategy data reference only Q21–Q60', () => {
  assert.equal(DNA_FIVE_MECHANISMS.length, 5);
  for (const mech of DNA_FIVE_MECHANISMS) {
    for (const qNum of mech.exampleQuestions) {
      assert.ok(
        qNum >= 21 && qNum <= 60,
        `DNA mechanism ${mech.id} references non-specific question Q${qNum}`
      );
    }
  }

  assert.equal(DIFFICULTY_PROFILE_ROWS[0]?.questionsRange, '21–28');
  assert.equal(CONFUSION_PAIRS_LIST.length, 14);
  assert.equal(STUDY_PRIORITY_TIERS.length, 6);
  assert.equal(ESSENTIAL_15_SKILLS.length, 15);
  assert.equal(ISA_51_TAG_COMPARISON_TABLE.length, 6);
});

test('4-20 mA simulator reproduces Q44 (13.6 mA between 200 and 1200 kPa = 800 kPa)', () => {
  const res = calculateTransmitter4to20mA({
    currentMa: 13.6,
    lrv: 200,
    urv: 1200,
  });
  assert.ok(Math.abs(res.spanPct - 60) < 1e-6);
  assert.ok(Math.abs(res.pv - 800) < 1e-6);
});

test('NPSHa simulator implements exact formula and increases when suction head loss decreases', () => {
  const highLoss = calculateNpshAvailable({
    patmKpa: 101.3,
    pvKpa: 3.2,
    rhoKgM3: 1000,
    gravity: 9.81,
    elevationDiffM: 2,
    suctionHeadLossM: 3.0,
  });
  const lowLoss = calculateNpshAvailable({
    patmKpa: 101.3,
    pvKpa: 3.2,
    rhoKgM3: 1000,
    gravity: 9.81,
    elevationDiffM: 2,
    suctionHeadLossM: 1.0,
  });
  assert.ok(Math.abs(lowLoss.npshAvailable - highLoss.npshAvailable - 2.0) < 1e-9);
});
