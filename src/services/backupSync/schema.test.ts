import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBackupEnvelope,
  parseBackupDocument,
} from './schema';
import {
  createEmptyBackupSyncData,
  type BackupSyncMetadata,
  type PreservedBackupFields,
} from './types';

const emptyFields: PreservedBackupFields = { data: {}, envelope: {} };

test('v2 backup round-trips known and unknown fields with a valid SHA-256', async () => {
  const source = createEmptyBackupSyncData();
  source.performanceMap['question-1'] = { status: 'acerto', updatedAt: '2026-01-02' };
  const extensions: PreservedBackupFields = {
    data: { futureDataset: { enabled: true } },
    envelope: { futureHeader: 'preserve-me' },
  };
  const envelope = await createBackupEnvelope(source, 4, 'install-test', extensions);

  const restored = await parseBackupDocument(
    JSON.stringify(envelope),
    [],
    createEmptyBackupSyncData()
  );

  assert.deepEqual(restored.data.performanceMap, source.performanceMap);
  assert.deepEqual(restored.preservedFields, extensions);
  assert.equal(restored.envelope.revision, 4);
  assert.equal(restored.isLegacy, false);
});

test('rejects a v2 backup whose data changed after hashing', async () => {
  const envelope = await createBackupEnvelope(
    createEmptyBackupSyncData(),
    1,
    'install-test'
  );
  envelope.data.performanceMap['question-1'] = {
    status: 'acerto',
    updatedAt: '2026-01-02',
  };

  await assert.rejects(
    parseBackupDocument(JSON.stringify(envelope), [], createEmptyBackupSyncData()),
    /SHA-256/
  );
});

test('rejects credential-shaped fields, including unknown envelope fields', async () => {
  const envelope = await createBackupEnvelope(
    createEmptyBackupSyncData(),
    1,
    'install-test',
    { data: {}, envelope: { accessToken: 'never-store-this' } }
  );

  await assert.rejects(
    parseBackupDocument(JSON.stringify(envelope), [], createEmptyBackupSyncData()),
    /campos de credenciais/
  );
});

test('migrates a v1 manual backup and keeps datasets absent from v1', async () => {
  const current = createEmptyBackupSyncData();
  current.simuladoAttempts = [
    {
      attemptId: 'sim-1',
      examKey: 'exam-1',
      examName: 'Prova',
      banca: 'CESGRANRIO',
      empresa: 'Petrobras',
      ano: '2026',
      enfase: 'Operação',
      startedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:10:00.000Z',
      elapsedSeconds: 600,
      questionIds: [],
      answers: {},
      currentIndex: 0,
      status: 'in_progress',
      answerKeyVersionSummary: 'v1',
    },
  ];
  current.cesgranrio14StudyMap[21] = {
    status: 'em_estudo',
    difficult: true,
    favorite: false,
    note: 'revisar',
    opened: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const legacy = {
    schema: 'central-inteligencia-provas-backup',
    version: 1,
    exportedAt: '2025-12-01T00:00:00.000Z',
    counts: {
      customQuestions: 0,
      performanceEntries: 0,
      studentAttempts: 0,
      reasoningOverrides: 0,
      distractorStudies: 0,
    },
    data: {
      customQuestions: [],
      performanceMap: {},
      studentAttempts: [],
      reasoningOverrides: {},
      studiesMap: {},
    },
  };

  const restored = await parseBackupDocument(
    JSON.stringify(legacy),
    [],
    current
  );

  assert.equal(restored.isLegacy, true);
  assert.deepEqual(restored.data.simuladoAttempts, current.simuladoAttempts);
  assert.deepEqual(
    restored.data.cesgranrio14StudyMap,
    current.cesgranrio14StudyMap
  );
  assert.equal(restored.preservedFields.envelope.schema, legacy.schema);
});
