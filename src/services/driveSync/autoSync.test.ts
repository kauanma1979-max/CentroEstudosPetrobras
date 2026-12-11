import test from 'node:test';
import assert from 'node:assert/strict';
import { DriveAutoSyncEngine } from './autoSyncEngine';
import {
  buildOfficialBackupEnvelopeV1,
  createEmptyBackupDataPayload,
  readAndValidateOfficialProgressFromStorage,
  reconcileBackupData,
  sanitizeBackupDataForDrive,
} from './syncMergeService';
import { computeBackupDataSha256 } from './backupService';
import {
  OFFICIAL_BACKUP_FILENAME,
  OFFICIAL_BACKUP_FILE_ID,
} from './driveConfig';
import type { FetchLike } from './driveApi';
import type { BackupDataPayload, DriveSelectedFileMetadata } from './types';
import type { QuestionRecord, StudentAttemptRecord } from '../../types/exam';
import type { SimuladoAttemptRecord } from '../../types/simulado';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

function makeLinkedFile(
  fileId = OFFICIAL_BACKUP_FILE_ID,
  fileName = OFFICIAL_BACKUP_FILENAME
): DriveSelectedFileMetadata {
  return {
    fileId,
    fileName,
    mimeType: 'application/json',
    linkedAt: '2026-12-10T10:00:00.000Z',
  };
}

function makeAttempt(
  id: string,
  questionId: string,
  status: 'acerto' | 'erro',
  answeredAt: string
): StudentAttemptRecord {
  return {
    id,
    questionId,
    status,
    minhaResposta: 'A',
    gabarito: status === 'acerto' ? 'A' : 'B',
    confianca: 'media',
    dificuldade: 'media',
    revisaoNecessaria: status === 'erro',
    answeredAt,
  };
}

function makeCustomQuestion(id: string, tema: string): QuestionRecord {
  return {
    id,
    prova: 'CUSTOM_2026',
    questao: 1,
    tema,
    grupoEstudo: 'Química',
    isCustom: true,
  } as QuestionRecord;
}

function makeSimuladoAttempt(
  attemptId: string,
  updatedAt: string,
  answers: Record<string, string>,
  status: 'in_progress' | 'completed' = 'in_progress'
): SimuladoAttemptRecord {
  return {
    attemptId,
    examKey: 'petro-2023',
    examName: 'Petrobras 2023',
    banca: 'CEBRASPE',
    empresa: 'Petrobras',
    ano: '2023',
    enfase: 'Operação',
    startedAt: '2026-12-10T09:00:00.000Z',
    updatedAt,
    elapsedSeconds: 120,
    questionIds: ['Q1', 'Q2'],
    answers,
    currentIndex: Object.keys(answers).length,
    status,
    answerKeyVersionSummary: 'v1',
  };
}

async function createMockDriveServer(initialData: BackupDataPayload, initialRevision = 1) {
  const initialBuilt = await buildOfficialBackupEnvelopeV1({
    fileId: OFFICIAL_BACKUP_FILE_ID,
    data: initialData,
    previousRevision: initialRevision - 1,
    installationId: 'seed-device',
    nowIso: '2026-12-10T10:00:00.000Z',
    existingRemoteRoot: {
      schema: 'central-inteligencia-provas-backup',
      version: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      counts: {},
    },
  });

  const state = {
    rawText: initialBuilt.rawJsonText,
    modifiedTime: '2026-12-10T10:00:00.000Z',
    calls: [] as Array<{ method: string; url: string; body?: string }>,
    failNextWithStatus: null as number | null,
    failNetwork: false,
    corruptNextPostWriteGet: false,
    patchDelayMs: 0,
    onPatchStart: null as (() => void) | null,
    writeCount: 0,
  };

  let postWriteGetPending = false;

  const fetchImpl: FetchLike = async (url, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : undefined;
    state.calls.push({ method, url, body });

    if (state.failNetwork) {
      throw new TypeError('Failed to fetch');
    }
    if (state.failNextWithStatus !== null) {
      const status = state.failNextWithStatus;
      state.failNextWithStatus = null;
      return {
        ok: false,
        status,
        statusText: `HTTP_${status}`,
        json: async () => ({ error: { code: status } }),
        text: async () => JSON.stringify({ error: { code: status } }),
      };
    }

    if (method === 'PATCH') {
      state.onPatchStart?.();
      if (state.patchDelayMs > 0) {
        await new Promise((r) => setTimeout(r, state.patchDelayMs));
      }
      state.rawText = body ?? '';
      state.writeCount++;
      state.modifiedTime = `2026-12-10T10:0${state.writeCount}:00.000Z`;
      postWriteGetPending = true;
      const meta = {
        id: OFFICIAL_BACKUP_FILE_ID,
        name: OFFICIAL_BACKUP_FILENAME,
        mimeType: 'application/json',
        size: String(new TextEncoder().encode(state.rawText).byteLength),
        modifiedTime: state.modifiedTime,
        trashed: false,
      };
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => meta,
        text: async () => JSON.stringify(meta),
      };
    }

    if (url.includes('alt=media')) {
      let text = state.rawText;
      if (postWriteGetPending && state.corruptNextPostWriteGet) {
        postWriteGetPending = false;
        state.corruptNextPostWriteGet = false;
        const parsed = JSON.parse(state.rawText) as Record<string, unknown>;
        parsed.sha256 = '0'.repeat(64);
        text = JSON.stringify(parsed);
      } else if (postWriteGetPending) {
        postWriteGetPending = false;
      }
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => JSON.parse(text),
        text: async () => text,
      };
    }

    const meta = {
      id: OFFICIAL_BACKUP_FILE_ID,
      name: OFFICIAL_BACKUP_FILENAME,
      mimeType: 'application/json',
      size: String(new TextEncoder().encode(state.rawText).byteLength),
      modifiedTime: state.modifiedTime,
      trashed: false,
    };
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => meta,
      text: async () => JSON.stringify(meta),
    };
  };

  return { state, fetchImpl };
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('auto-sync defaults to disabled and executes zero Drive calls until explicitly enabled', async () => {
  const drive = await createMockDriveServer(createEmptyBackupDataPayload());
  let local = createEmptyBackupDataPayload();
  const engine = new DriveAutoSyncEngine({
    debounceMs: 25,
    getAccessToken: () => 'valid-token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });

  assert.equal(engine.getSnapshot().enabled, false);
  assert.equal(engine.getSnapshot().status, 'disabled');
  await engine.primeLocalBaseline(local);

  local = {
    ...local,
    studentAttempts: [makeAttempt('a1', 'Q1', 'acerto', '2026-12-10T11:00:00.000Z')],
  };
  await engine.notifyLocalDataChanged(local);
  await wait(60);

  assert.equal(drive.state.calls.length, 0);
  assert.equal(engine.getSnapshot().status, 'disabled');
  assert.equal(engine.getSnapshot().hasPendingChanges, true);
  engine.dispose();
});

test('1 & 9 & 10. Local change never auto-PATCHes; explicit manual flush PATCHes existing File ID with pre-GET and post-GET SHA-256 verification (no POST)', async () => {
  const drive = await createMockDriveServer(createEmptyBackupDataPayload());
  let local = createEmptyBackupDataPayload();
  const engine = new DriveAutoSyncEngine({
    debounceMs: 30,
    defaultEnabled: true,
    getAccessToken: () => 'valid-token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });
  await engine.primeLocalBaseline(local);
  assert.equal(engine.getSnapshot().enabled, false);
  assert.equal(engine.getSnapshot().autoUploadMode, 'manual_only');

  const statuses: string[] = [];
  engine.subscribe((s) => statuses.push(s.status));

  local = {
    ...local,
    studentAttempts: [makeAttempt('a1', 'Q1', 'acerto', '2026-12-10T11:00:00.000Z')],
  };
  const scheduled = await engine.notifyLocalDataChanged(local);
  assert.equal(scheduled, false);
  assert.equal(engine.getSnapshot().hasPendingChanges, true);

  await wait(80);
  // Zero automatic Drive calls while awaiting explicit manual confirmation
  assert.equal(drive.state.calls.length, 0);

  // Unconfirmed flushNow() MUST also be a no-op
  await engine.flushNow({ forceEvenIfDisabled: true });
  assert.equal(drive.state.calls.length, 0);

  // Explicit manual confirmation executes pre-GET, PATCH (existing File ID), post-GET
  await engine.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });

  const methods = drive.state.calls.map((c) => c.method);
  assert.deepEqual(methods, ['GET', 'GET', 'PATCH', 'GET', 'GET']);
  assert.equal(drive.state.calls.some((c) => c.method === 'POST'), false);
  const patchCall = drive.state.calls.find((c) => c.method === 'PATCH')!;
  assert.ok(patchCall.url.includes(OFFICIAL_BACKUP_FILE_ID));
  assert.ok(patchCall.url.includes('uploadType=media'));
  assert.equal(engine.getSnapshot().status, 'synced');
  assert.equal(engine.getSnapshot().remoteRecordsCount, 1);
  assert.ok(statuses.indexOf('saving') < statuses.lastIndexOf('synced'));
  engine.dispose();
});

test('2. Multiple rapid local changes coalesce into a single grouped PATCH containing the latest state', async () => {
  const drive = await createMockDriveServer(createEmptyBackupDataPayload());
  let local = createEmptyBackupDataPayload();
  const engine = new DriveAutoSyncEngine({
    debounceMs: 45,
    defaultEnabled: true,
    getAccessToken: () => 'valid-token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });
  await engine.primeLocalBaseline(local);

  for (let i = 1; i <= 5; i++) {
    local = {
      ...local,
      studentAttempts: [
        ...local.studentAttempts,
        makeAttempt(`a${i}`, `Q${i}`, 'acerto', `2026-12-10T11:0${i}:00.000Z`),
      ],
    };
    await engine.notifyLocalDataChanged(local);
    await wait(10);
  }

  await wait(100);
  // Rapid local edits never trigger automatic upload
  assert.equal(drive.state.calls.length, 0);

  // Single confirmed manual upload persists the latest accumulated state (5 attempts)
  await engine.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });

  const patchCalls = drive.state.calls.filter((c) => c.method === 'PATCH');
  assert.equal(patchCalls.length, 1);
  const saved = JSON.parse(patchCalls[0].body!) as { data: BackupDataPayload };
  assert.equal(saved.data.studentAttempts.length, 5);
  assert.equal(engine.getSnapshot().status, 'synced');
  engine.dispose();
});

test('3. Unchanged content does not trigger PATCH', async () => {
  const initial: BackupDataPayload = {
    ...createEmptyBackupDataPayload(),
    studentAttempts: [makeAttempt('a1', 'Q1', 'acerto', '2026-12-10T11:00:00.000Z')],
  };
  const drive = await createMockDriveServer(initial);
  let local = structuredClone(initial);
  const engine = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: true,
    getAccessToken: () => 'valid-token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });
  await engine.primeLocalBaseline(local);

  // Clone with identical content
  const scheduled = await engine.notifyLocalDataChanged(structuredClone(local));
  assert.equal(scheduled, false);

  // Even forcing a manual flush performs GET comparison and skips PATCH when identical
  await engine.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });
  assert.equal(drive.state.calls.filter((c) => c.method === 'PATCH').length, 0);
  assert.equal(engine.getSnapshot().status, 'synced');
  engine.dispose();
});

test('4. Network failure preserves local data and pending flag until reconnection succeeds', async () => {
  const drive = await createMockDriveServer(createEmptyBackupDataPayload());
  let local = createEmptyBackupDataPayload();
  let online = true;
  const engine = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: true,
    isOnline: () => online,
    getAccessToken: () => 'valid-token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });
  await engine.primeLocalBaseline(local);

  drive.state.failNetwork = true;
  local = {
    ...local,
    studentAttempts: [makeAttempt('a1', 'Q1', 'erro', '2026-12-10T11:00:00.000Z')],
  };
  await engine.notifyLocalDataChanged(local);
  await wait(60);
  assert.equal(drive.state.calls.length, 0);

  // Manual upload attempt while network fails maps to offline and preserves local data
  await engine.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });
  assert.equal(engine.getSnapshot().status, 'offline');
  assert.equal(engine.getSnapshot().hasPendingChanges, true);
  assert.equal(local.studentAttempts.length, 1);

  // Recover connection — still requires explicit manual confirmation to upload
  drive.state.failNetwork = false;
  online = true;
  await engine.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });
  assert.equal(engine.getSnapshot().status, 'synced');
  assert.equal(engine.getSnapshot().hasPendingChanges, false);
  assert.equal(drive.state.writeCount, 1);
  engine.dispose();
});

test('5. Expired OAuth token preserves pending queue and flushes after re-authentication', async () => {
  const drive = await createMockDriveServer(createEmptyBackupDataPayload());
  let local = createEmptyBackupDataPayload();
  let token: string | null = 'expired-token';
  let expiredNotified = 0;

  const engine = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: true,
    getAccessToken: () => token,
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    onAuthExpired: () => {
      expiredNotified++;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });
  await engine.primeLocalBaseline(local);

  drive.state.failNextWithStatus = 401;
  local = {
    ...local,
    studentAttempts: [makeAttempt('a1', 'Q1', 'acerto', '2026-12-10T11:00:00.000Z')],
  };
  await engine.notifyLocalDataChanged(local);
  await wait(60);
  assert.equal(drive.state.calls.length, 0);

  // Manual upload with expired token surfaces auth_expired without discarding local progress
  await engine.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });
  assert.equal(engine.getSnapshot().status, 'auth_expired');
  assert.equal(engine.getSnapshot().hasPendingChanges, true);
  assert.equal(expiredNotified, 1);
  assert.equal(local.studentAttempts.length, 1);

  // Reconnect with fresh token executes read-only GET check — NEVER auto-PATCHes
  token = 'fresh-token';
  await engine.notifyAuthConnected();
  assert.equal(drive.state.writeCount, 0);
  assert.equal(engine.getSnapshot().hasPendingChanges, true);

  // Explicit manual confirmation succeeds
  await engine.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });
  assert.equal(engine.getSnapshot().status, 'synced');
  assert.equal(engine.getSnapshot().hasPendingChanges, false);
  assert.equal(drive.state.writeCount, 1);
  engine.dispose();
});

test('6 & 7. Remote conflict stops silent overwrite and two devices reconcile cleanly without data loss', async () => {
  const base = createEmptyBackupDataPayload();
  const drive = await createMockDriveServer(base, 1);
  let deviceALocal = structuredClone(base);

  const engineA = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: true,
    getAccessToken: () => 'token-a',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => deviceALocal,
    applyLocalData: (next) => {
      deviceALocal = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });
  await engineA.primeLocalBaseline(deviceALocal);
  await engineA.checkRemoteOnConnect();

  // Device B updates the remote file first (revision 2)
  const deviceBData: BackupDataPayload = {
    ...createEmptyBackupDataPayload(),
    studentAttempts: [makeAttempt('b1', 'Q2', 'erro', '2026-12-10T11:05:00.000Z')],
    performanceMap: {
      Q2: { status: 'erro', updatedAt: '2026-12-10T11:05:00.000Z' },
    },
    simuladoAttempts: [makeSimuladoAttempt('sim-1', '2026-12-10T11:05:00.000Z', { Q2: 'C' })],
  };
  const builtB = await buildOfficialBackupEnvelopeV1({
    fileId: OFFICIAL_BACKUP_FILE_ID,
    data: deviceBData,
    previousRevision: 1,
    installationId: 'device-b',
  });
  drive.state.rawText = builtB.rawJsonText;

  // Device A edits a different question offline/concurrently
  deviceALocal = {
    ...deviceALocal,
    studentAttempts: [makeAttempt('a1', 'Q1', 'acerto', '2026-12-10T11:06:00.000Z')],
    performanceMap: {
      Q1: { status: 'acerto', updatedAt: '2026-12-10T11:06:00.000Z' },
    },
    simuladoAttempts: [makeSimuladoAttempt('sim-1', '2026-12-10T11:06:00.000Z', { Q1: 'A' })],
  };
  await engineA.notifyLocalDataChanged(deviceALocal);
  await wait(60);
  assert.equal(drive.state.writeCount, 0);

  // Attempted manual flush detects remote conflict before writing and blocks silent overwrite
  await engineA.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });
  assert.equal(drive.state.writeCount, 0);
  const conflictSnap = engineA.getSnapshot();
  assert.equal(conflictSnap.status, 'conflict');
  assert.ok(conflictSnap.pendingConflict);
  assert.equal(conflictSnap.pendingConflict.reconciliation.status, 'merged_safely');

  // Resolve with safe lossless merge
  await engineA.resolveConflictWithSafeMerge();
  assert.equal(drive.state.writeCount, 1);
  assert.equal(engineA.getSnapshot().status, 'synced');
  assert.equal(deviceALocal.studentAttempts.length, 2);
  assert.ok(deviceALocal.performanceMap.Q1);
  assert.ok(deviceALocal.performanceMap.Q2);
  assert.deepEqual(deviceALocal.simuladoAttempts[0].answers, { Q1: 'A', Q2: 'C' });

  const remoteAfter = JSON.parse(drive.state.rawText) as {
    revision: number;
    data: BackupDataPayload;
  };
  assert.equal(remoteAfter.revision, 3);
  assert.equal(remoteAfter.data.studentAttempts.length, 2);
  engineA.dispose();
});

test('6b. Ambiguous simultaneous reasoningOverrides edit without base requires manual intervention', async () => {
  const local: BackupDataPayload = {
    ...createEmptyBackupDataPayload(),
    reasoningOverrides: { Q10: 'calculo' },
  };
  const remote: BackupDataPayload = {
    ...createEmptyBackupDataPayload(),
    reasoningOverrides: { Q10: 'conceitual' },
  };

  const result = await reconcileBackupData({ local, remote, baseData: null });
  assert.equal(result.status, 'manual_required');
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].structure, 'reasoningOverrides');
  assert.equal(result.conflicts[0].itemKey, 'Q10');
});

test('8. Remote recovery on an empty browser restores progress without triggering a sync loop PATCH', async () => {
  const remoteData: BackupDataPayload = {
    ...createEmptyBackupDataPayload(),
    studentAttempts: [makeAttempt('r1', 'Q7', 'acerto', '2026-12-10T10:30:00.000Z')],
  };
  const drive = await createMockDriveServer(remoteData, 4);
  let local = createEmptyBackupDataPayload();
  let engineRef: DriveAutoSyncEngine | null = null;

  const engine = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: true,
    getAccessToken: () => 'token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (restored) => {
      local = restored;
      // Simulate React effect notifying engine asynchronously after state update
      queueMicrotask(() => {
        void engineRef?.notifyLocalDataChanged(local);
      });
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });
  engineRef = engine;

  await engine.primeLocalBaseline(local);
  await engine.checkRemoteOnConnect();

  assert.equal(engine.getSnapshot().pendingRecovery?.remoteSummary.totalItemsCount, 1);
  const recovery = await engine.executeSafeRemoteRecovery();
  await wait(70);

  assert.ok(recovery);
  assert.equal(recovery.sha256Match, true);
  assert.equal(recovery.totalsMatch, true);
  assert.equal(recovery.patchExecuted, false);
  assert.equal(recovery.postExecuted, false);
  assert.equal(local.studentAttempts.length, 1);
  assert.equal(drive.state.writeCount, 0);
  assert.equal(drive.state.calls.some((c) => c.method === 'PATCH' || c.method === 'POST'), false);
  assert.equal(engine.getSnapshot().status, 'synced');
  engine.dispose();
});

test('9b. Unauthorized File ID is strictly blocked from writing', async () => {
  const drive = await createMockDriveServer(createEmptyBackupDataPayload());
  let local: BackupDataPayload = {
    ...createEmptyBackupDataPayload(),
    studentAttempts: [makeAttempt('a1', 'Q1', 'acerto', '2026-12-10T11:00:00.000Z')],
  };
  const engine = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: true,
    getAccessToken: () => 'token',
    getLinkedFile: () => makeLinkedFile('WRONG_FILE_ID_123'),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });

  await engine.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });
  assert.equal(drive.state.calls.length, 0);
  assert.equal(engine.getSnapshot().status, 'error');
  assert.equal(engine.getSnapshot().lastErrorCode, 'UNAUTHORIZED_FILE_ID');
  engine.dispose();
});

test('10b. Corrupted post-write GET SHA-256 refuses to mark status as synced', async () => {
  const drive = await createMockDriveServer(createEmptyBackupDataPayload());
  drive.state.corruptNextPostWriteGet = true;
  let local = createEmptyBackupDataPayload();
  const engine = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: true,
    getAccessToken: () => 'token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });
  await engine.primeLocalBaseline(local);

  local = {
    ...local,
    studentAttempts: [makeAttempt('a1', 'Q1', 'acerto', '2026-12-10T11:00:00.000Z')],
  };
  await engine.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });

  assert.equal(engine.getSnapshot().status, 'error');
  assert.notEqual(engine.getSnapshot().status, 'synced');
  assert.equal(engine.getSnapshot().hasPendingChanges, true);
  assert.equal(engine.getSnapshot().lastSyncedAt, null);
  engine.dispose();
});

test('11 & 12. All seven official structures are preserved while UI preferences and Blob URLs are excluded', async () => {
  const dirtyPayload = {
    customQuestions: [
      {
        ...makeCustomQuestion('cq-1', 'Termodinâmica'),
        sourcePdfUrl: 'blob:https://example.com/temp-pdf-id',
      },
    ],
    performanceMap: {
      Q1: { status: 'acerto', updatedAt: '2026-12-10T10:00:00.000Z' },
    },
    studentAttempts: [makeAttempt('a1', 'Q1', 'acerto', '2026-12-10T10:00:00.000Z')],
    reasoningOverrides: { Q1: 'calculo' },
    studiesMap: {
      Q1: {
        questionId: 'Q1',
        bancaFormato: 'CESGRANRIO_AE',
        enunciadoOriginal: 'Enunciado',
        alternativasOuJulgamento: { A: '1', gabarito: 'A' },
        mecanismos: [],
        analiseBanca: 'Direta',
        updatedAt: '2026-12-10T10:00:00.000Z',
      },
    },
    simuladoAttempts: [makeSimuladoAttempt('sim-1', '2026-12-10T10:00:00.000Z', { Q1: 'A' })],
    cesgranrio14StudyMap: {
      21: {
        status: 'revisada',
        difficult: false,
        favorite: true,
        note: 'Fórmula revisada',
        opened: true,
        updatedAt: '2026-12-10T10:00:00.000Z',
      },
    },
    exam_intel_sidebar_collapsed_v1: true,
    sidebarCollapsed: true,
    attachedPdfs: { 'prova.pdf': 'blob:https://example.com/1234' },
  } as unknown as BackupDataPayload;

  const sanitized = sanitizeBackupDataForDrive(dirtyPayload);
  assert.deepEqual(Object.keys(sanitized).sort(), [
    'cesgranrio14StudyMap',
    'customQuestions',
    'performanceMap',
    'reasoningOverrides',
    'simuladoAttempts',
    'studentAttempts',
    'studiesMap',
  ]);

  const built = await buildOfficialBackupEnvelopeV1({
    fileId: OFFICIAL_BACKUP_FILE_ID,
    data: dirtyPayload,
    previousRevision: 1,
    installationId: 'inst-clean',
  });

  assert.equal(built.rawJsonText.includes('exam_intel_sidebar_collapsed_v1'), false);
  assert.equal(built.rawJsonText.includes('sidebarCollapsed'), false);
  assert.equal(built.rawJsonText.includes('blob:https://'), false);
  assert.equal(built.validation.valid, true);
  assert.equal(built.validation.sha256Status, 'verified');
  assert.equal(built.validation.summary.totalItemsCount, 7);
});

test('Single-flight queue drains changes arriving while a PATCH is already in flight', async () => {
  const drive = await createMockDriveServer(createEmptyBackupDataPayload());
  let local = createEmptyBackupDataPayload();
  let injectedSecondEdit = false;

  const engine = new DriveAutoSyncEngine({
    debounceMs: 15,
    defaultEnabled: true,
    getAccessToken: () => 'token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });
  await engine.primeLocalBaseline(local);

  drive.state.patchDelayMs = 40;
  drive.state.onPatchStart = () => {
    if (!injectedSecondEdit) {
      injectedSecondEdit = true;
      local = {
        ...local,
        studentAttempts: [
          ...local.studentAttempts,
          makeAttempt('a2', 'Q2', 'acerto', '2026-12-10T11:02:00.000Z'),
        ],
      };
      void engine.notifyLocalDataChanged(local);
    }
  };

  local = {
    ...local,
    studentAttempts: [makeAttempt('a1', 'Q1', 'acerto', '2026-12-10T11:01:00.000Z')],
  };
  await engine.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });
  await wait(140);

  // Edit arriving mid-flight MUST NOT trigger an automatic second PATCH
  assert.equal(drive.state.writeCount, 1);
  assert.equal(engine.getSnapshot().hasPendingChanges, true);

  // A second explicit manual confirmation sends the subsequent edit
  await engine.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });
  assert.equal(drive.state.writeCount, 2);
  const finalSaved = JSON.parse(drive.state.rawText) as { data: BackupDataPayload };
  assert.equal(finalSaved.data.studentAttempts.length, 2);
  assert.equal(engine.getSnapshot().status, 'synced');
  engine.dispose();
});

test('HTTP 409, 429, and 503 map cleanly without losing pending changes', async () => {
  for (const [httpStatus, expectedStatus, expectedCode] of [
    [409, 'conflict', 'CONFLICT'],
    [429, 'error', 'RATE_LIMITED'],
    [503, 'error', 'SERVER_ERROR'],
  ] as const) {
    const drive = await createMockDriveServer(createEmptyBackupDataPayload());
    drive.state.failNextWithStatus = httpStatus;
    let local: BackupDataPayload = {
      ...createEmptyBackupDataPayload(),
      studentAttempts: [makeAttempt('a1', 'Q1', 'acerto', '2026-12-10T11:00:00.000Z')],
    };
    const engine = new DriveAutoSyncEngine({
      debounceMs: 15,
      defaultEnabled: true,
      getAccessToken: () => 'token',
      getLinkedFile: () => makeLinkedFile(),
      getLocalData: () => local,
      applyLocalData: (next) => {
        local = next;
      },
      fetchImpl: drive.fetchImpl,
      storage: createMemoryStorage(),
    });
    await engine.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });
    const snap = engine.getSnapshot();
    assert.equal(snap.status, expectedStatus);
    assert.equal(snap.lastErrorCode, expectedCode);
    assert.equal(snap.lastHttpStatus, httpStatus);
    assert.equal(snap.hasPendingChanges, true);
    engine.dispose();
  }
});

test('Safe recovery: empty browser (Edge) with 6 remote records performs GET-only 8-step recovery, preserves all 7 structures + UI preference, verifies SHA-256, and activates auto-sync with GET-only check', async () => {
  const remoteSix: BackupDataPayload = {
    customQuestions: [makeCustomQuestion('cq-1', 'Bombas')],
    performanceMap: {
      Q1: { status: 'acerto', updatedAt: '2026-12-10T10:00:00.000Z' },
    },
    studentAttempts: [makeAttempt('a1', 'Q1', 'acerto', '2026-12-10T10:00:00.000Z')],
    reasoningOverrides: { Q1: 'calculo' },
    studiesMap: {},
    simuladoAttempts: [makeSimuladoAttempt('sim-1', '2026-12-10T10:00:00.000Z', { Q1: 'A' })],
    cesgranrio14StudyMap: {
      21: {
        status: 'dominada',
        difficult: false,
        favorite: true,
        note: 'OK',
        opened: true,
        updatedAt: '2026-12-10T10:00:00.000Z',
      },
    },
  };
  const expectedSha = await computeBackupDataSha256(remoteSix);
  const drive = await createMockDriveServer(remoteSix, 3);
  const storage = createMemoryStorage();
  storage.setItem('exam_intel_sidebar_collapsed_v1', 'true');

  let local = createEmptyBackupDataPayload();
  let engineRef: DriveAutoSyncEngine | null = null;

  const engine = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: false,
    getAccessToken: () => 'edge-token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
      queueMicrotask(() => {
        void engineRef?.notifyLocalDataChanged(local);
      });
    },
    fetchImpl: drive.fetchImpl,
    storage,
  });
  engineRef = engine;

  await engine.primeLocalBaseline(local);
  await engine.checkRemoteOnConnect();

  const beforeSnap = engine.getSnapshot();
  assert.equal(beforeSnap.enabled, false);
  assert.ok(beforeSnap.pendingRecovery);
  assert.equal(beforeSnap.pendingRecovery.localSummary.totalItemsCount, 0);
  assert.equal(beforeSnap.pendingRecovery.remoteSummary.totalItemsCount, 6);
  assert.equal(beforeSnap.pendingRecovery.remoteSha256Status, 'verified');
  assert.equal(beforeSnap.pendingRecovery.structureRows.length, 7);

  // Execute verified safe recovery (must perform a fresh GET and ZERO PATCH/POST)
  const callsBefore = drive.state.calls.length;
  const result = await engine.executeSafeRemoteRecovery();
  await wait(60);

  assert.ok(result);
  assert.ok(drive.state.calls.length > callsBefore);
  assert.equal(result.totalLocalRecordsBefore, 0);
  assert.equal(result.totalLocalRecordsAfter, 6);
  assert.equal(result.totalRemoteRecords, 6);
  assert.equal(result.sha256Match, true);
  assert.equal(result.totalsMatch, true);
  assert.equal(result.localDataSha256After, expectedSha);
  assert.equal(result.remoteDataSha256, expectedSha);
  assert.equal(result.patchExecuted, false);
  assert.equal(result.postExecuted, false);
  assert.equal(result.steps.length, 8);
  assert.equal(result.steps.every((s) => s.status === 'done'), true);

  // Confirm all 7 localStorage keys exist and validate cleanly, UI preference untouched
  const storedCheck = readAndValidateOfficialProgressFromStorage(storage, {
    requireAllKeysPresent: true,
  });
  assert.equal(storedCheck.valid, true);
  assert.equal(storedCheck.totalRecords, 6);
  assert.equal(await computeBackupDataSha256(storedCheck.data), expectedSha);
  assert.equal(storage.getItem('exam_intel_sidebar_collapsed_v1'), 'true');

  // Post-recovery re-verification: read-only GET, auto-upload remains permanently disabled (manual_only)
  const snapAfterEnable = await engine.enableAutoSyncAfterRecovery();
  await wait(60);
  assert.equal(snapAfterEnable.enabled, false);
  assert.equal(snapAfterEnable.autoUploadMode, 'manual_only');
  assert.equal(snapAfterEnable.status, 'synced');
  assert.equal(snapAfterEnable.recoveryResult?.postRecoveryCheckCompleted, true);
  assert.equal(
    drive.state.calls.some((c) => c.method === 'PATCH' || c.method === 'POST'),
    false
  );
  engine.dispose();
});

test('Safe recovery: empty browser with empty Drive offers no recovery and executes no PATCH/POST', async () => {
  const drive = await createMockDriveServer(createEmptyBackupDataPayload(), 1);
  let local = createEmptyBackupDataPayload();
  const engine = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: false,
    getAccessToken: () => 'token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });

  await engine.primeLocalBaseline(local);
  const snap = await engine.checkRemoteOnConnect();

  assert.equal(snap.pendingRecovery, null);
  assert.equal(snap.pendingConflict, null);
  assert.equal(snap.localRecordsCount, 0);
  assert.equal(snap.remoteRecordsCount, 0);
  assert.equal(
    drive.state.calls.some((c) => c.method === 'PATCH' || c.method === 'POST'),
    false
  );
  engine.dispose();
});

test('Safe recovery: non-empty browser with populated Drive refuses destructive recovery and routes to reconciliation', async () => {
  const remoteData: BackupDataPayload = {
    ...createEmptyBackupDataPayload(),
    studentAttempts: [makeAttempt('r1', 'Q2', 'acerto', '2026-12-10T10:00:00.000Z')],
  };
  const drive = await createMockDriveServer(remoteData, 2);
  const storage = createMemoryStorage();
  let local = createEmptyBackupDataPayload();

  const engine = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: false,
    getAccessToken: () => 'token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage,
  });

  // Step 1: initially empty when checked
  await engine.checkRemoteOnConnect();
  assert.ok(engine.getSnapshot().pendingRecovery);

  // Step 2: student records a local attempt right before confirming recovery
  const localAttempt = makeAttempt('l1', 'Q1', 'erro', '2026-12-10T10:05:00.000Z');
  local = {
    ...createEmptyBackupDataPayload(),
    studentAttempts: [localAttempt],
  };
  storage.setItem('exam_intel_student_attempts_v1', JSON.stringify([localAttempt]));

  const result = await engine.executeSafeRemoteRecovery();
  assert.equal(result, null);
  const snap = engine.getSnapshot();
  assert.equal(snap.recoveryResult, null);
  assert.equal(snap.pendingRecovery, null);
  assert.ok(snap.pendingConflict);
  assert.equal(snap.status, 'conflict');
  // Local attempt MUST remain intact
  assert.equal(local.studentAttempts.length, 1);
  assert.equal(local.studentAttempts[0].id, 'l1');
  assert.equal(
    drive.state.calls.some((c) => c.method === 'PATCH' || c.method === 'POST'),
    false
  );
  engine.dispose();
});

test('Safe recovery: blocks one-click recovery when remote sha256 field is absent', async () => {
  const remoteData: BackupDataPayload = {
    ...createEmptyBackupDataPayload(),
    studentAttempts: [makeAttempt('r1', 'Q1', 'acerto', '2026-12-10T10:00:00.000Z')],
  };
  const drive = await createMockDriveServer(remoteData, 2);
  const parsed = JSON.parse(drive.state.rawText) as Record<string, unknown>;
  delete parsed.sha256;
  drive.state.rawText = JSON.stringify(parsed);

  let local = createEmptyBackupDataPayload();
  const engine = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: false,
    getAccessToken: () => 'token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });

  const snap = await engine.checkRemoteOnConnect();
  assert.equal(snap.pendingRecovery, null);
  assert.equal(snap.status, 'error');
  assert.equal(snap.lastErrorCode, 'SHA256_UNVERIFIED');

  const recovery = await engine.executeSafeRemoteRecovery();
  assert.equal(recovery, null);
  assert.equal(local.studentAttempts.length, 0);
  engine.dispose();
});

test('Safe recovery: rolls back localStorage from in-memory snapshot if a storage write fails mid-recovery', async () => {
  const remoteData: BackupDataPayload = {
    customQuestions: [makeCustomQuestion('cq-1', 'Termo')],
    performanceMap: { Q1: { status: 'acerto', updatedAt: '2026-12-10T10:00:00.000Z' } },
    studentAttempts: [makeAttempt('a1', 'Q1', 'acerto', '2026-12-10T10:00:00.000Z')],
    reasoningOverrides: { Q1: 'calculo' },
    studiesMap: {},
    simuladoAttempts: [],
    cesgranrio14StudyMap: {},
  };
  const drive = await createMockDriveServer(remoteData, 2);
  const baseStorage = createMemoryStorage();
  let failOnKey = 'exam_intel_reasoning_overrides_v1';
  const flakyStorage = {
    getItem: (key: string) => baseStorage.getItem(key),
    setItem: (key: string, value: string) => {
      if (key === failOnKey) {
        throw new Error('QuotaExceededError');
      }
      baseStorage.setItem(key, value);
    },
    removeItem: (key: string) => baseStorage.removeItem(key),
  };

  let local = createEmptyBackupDataPayload();
  const engine = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: false,
    getAccessToken: () => 'token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: flakyStorage,
  });

  await engine.checkRemoteOnConnect();
  const result = await engine.executeSafeRemoteRecovery();
  assert.equal(result, null);
  assert.equal(engine.getSnapshot().recoveryResult, null);
  assert.ok(engine.getSnapshot().recoveryError?.includes('QuotaExceededError'));
  // Previously written keys must have been rolled back
  assert.equal(baseStorage.getItem('exam_intel_custom_questions_v1'), null);
  assert.equal(baseStorage.getItem('exam_intel_performance_v1'), null);
  assert.equal(baseStorage.getItem('exam_intel_student_attempts_v1'), null);
  engine.dispose();
});

test('Manual-only policy: answering a question saves locally and NEVER triggers PATCH/POST even after setEnabled(true)', async () => {
  const drive = await createMockDriveServer(createEmptyBackupDataPayload(), 2);
  const storage = createMemoryStorage();
  storage.setItem('exam_intel_drive_autosync_enabled_v1', 'true');
  let local = createEmptyBackupDataPayload();

  const engine = new DriveAutoSyncEngine({
    debounceMs: 15,
    defaultEnabled: true,
    getAccessToken: () => 'valid-token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage,
  });

  // Persisted legacy flag must be forced off
  assert.equal(engine.getSnapshot().enabled, false);
  assert.equal(storage.getItem('exam_intel_drive_autosync_enabled_v1'), 'false');

  // Calling setEnabled(true) cannot re-enable automatic uploads
  engine.setEnabled(true);
  assert.equal(engine.getSnapshot().enabled, false);

  await engine.primeLocalBaseline(local);
  await engine.checkRemoteOnConnect();

  // Simulate student answering a question and persisting to localStorage
  const attempt = makeAttempt('q-ans-1', 'Q42', 'acerto', '2026-12-11T12:00:00.000Z');
  local = {
    ...local,
    studentAttempts: [attempt],
    performanceMap: {
      Q42: { status: 'acerto', updatedAt: '2026-12-11T12:00:00.000Z' },
    },
  };
  storage.setItem('exam_intel_student_attempts_v1', JSON.stringify(local.studentAttempts));
  storage.setItem('exam_intel_performance_v1', JSON.stringify(local.performanceMap));

  const scheduled = await engine.notifyLocalDataChanged(local);
  assert.equal(scheduled, false);
  await wait(80);

  // GET reads are allowed; PATCH and POST MUST be zero
  assert.equal(drive.state.calls.some((c) => c.method === 'PATCH'), false);
  assert.equal(drive.state.calls.some((c) => c.method === 'POST'), false);
  assert.equal(engine.getSnapshot().hasPendingChanges, true);
  assert.equal(engine.getSnapshot().statusLabel, 'Divergência identificada — ação manual necessária');

  // Local progress remains intact in localStorage
  assert.equal(JSON.parse(storage.getItem('exam_intel_student_attempts_v1')!).length, 1);
  assert.equal(JSON.parse(storage.getItem('exam_intel_performance_v1')!).Q42.status, 'acerto');
  engine.dispose();
});

test('Manual-only policy: two-phase prepareManualUpload → confirmManualUpload preserves previous remote JSON, requires overwrite ack, blocks remote drift, and maintains File ID', async () => {
  const initialRemote: BackupDataPayload = {
    ...createEmptyBackupDataPayload(),
    studentAttempts: [makeAttempt('r1', 'Q1', 'acerto', '2026-12-11T10:00:00.000Z')],
  };
  const drive = await createMockDriveServer(initialRemote, 4);
  const originalRemoteRaw = drive.state.rawText;
  let local: BackupDataPayload = {
    ...createEmptyBackupDataPayload(),
    studentAttempts: [
      makeAttempt('r1', 'Q1', 'acerto', '2026-12-11T10:00:00.000Z'),
      makeAttempt('l2', 'Q2', 'erro', '2026-12-11T11:00:00.000Z'),
    ],
  };

  const engine = new DriveAutoSyncEngine({
    debounceMs: 15,
    getAccessToken: () => 'valid-token',
    getLinkedFile: () => makeLinkedFile(),
    getLocalData: () => local,
    applyLocalData: (next) => {
      local = next;
    },
    fetchImpl: drive.fetchImpl,
    storage: createMemoryStorage(),
  });

  // Step 1: prepareManualUpload performs GET-only preview (0 PATCH / 0 POST)
  const preview = await engine.prepareManualUpload();
  assert.ok(preview);
  assert.equal(preview.fileId, OFFICIAL_BACKUP_FILE_ID);
  assert.equal(preview.fileName, OFFICIAL_BACKUP_FILENAME);
  assert.equal(preview.remoteRevision, 4);
  assert.equal(preview.localSummary.totalItemsCount, 2);
  assert.equal(preview.remoteSummary.totalItemsCount, 1);
  assert.equal(preview.structureRows.length, 7);
  assert.equal(preview.isRemoteNewerOrDivergent, true);
  assert.equal(preview.previousRemoteRawText, originalRemoteRaw);
  assert.equal(drive.state.calls.some((c) => c.method === 'PATCH' || c.method === 'POST'), false);

  // Step 2: confirmManualUpload refuses to overwrite when acknowledgeRemoteOverwrite is false
  const refused = await engine.confirmManualUpload({
    expectedRemoteRevision: preview.remoteRevision,
    expectedRemoteDataSha256: preview.remoteDataSha256,
    acknowledgeRemoteOverwrite: false,
  });
  assert.equal(refused, null);
  assert.equal(drive.state.writeCount, 0);

  // Step 3: Remote changes concurrently between preview and confirmation → abort without PATCH
  const newerRemote = await buildOfficialBackupEnvelopeV1({
    fileId: OFFICIAL_BACKUP_FILE_ID,
    data: {
      ...initialRemote,
      studentAttempts: [
        ...initialRemote.studentAttempts,
        makeAttempt('r-new', 'Q9', 'acerto', '2026-12-11T11:30:00.000Z'),
      ],
    },
    previousRevision: 4,
    installationId: 'other-browser',
  });
  drive.state.rawText = newerRemote.rawJsonText;

  const abortedOnDrift = await engine.confirmManualUpload({
    expectedRemoteRevision: preview.remoteRevision,
    expectedRemoteDataSha256: preview.remoteDataSha256,
    acknowledgeRemoteOverwrite: true,
  });
  assert.equal(abortedOnDrift, null);
  assert.equal(drive.state.writeCount, 0);
  assert.equal(drive.state.rawText, newerRemote.rawJsonText);

  // Step 4: Fresh prepare + explicit confirmation succeeds on the exact official File ID (0 POST)
  const freshPreview = await engine.prepareManualUpload();
  assert.ok(freshPreview);
  assert.equal(freshPreview.remoteRevision, 5);
  assert.equal(freshPreview.previousRemoteRawText, newerRemote.rawJsonText);

  const result = await engine.confirmManualUpload({
    expectedRemoteRevision: freshPreview.remoteRevision,
    expectedRemoteDataSha256: freshPreview.remoteDataSha256,
    acknowledgeRemoteOverwrite: true,
  });
  assert.ok(result);
  assert.equal(result.fileId, OFFICIAL_BACKUP_FILE_ID);
  assert.equal(result.revisionBefore, 5);
  assert.equal(result.revisionAfter, 6);
  assert.equal(result.previousRemoteRawText, newerRemote.rawJsonText);
  assert.equal(result.postCreated, false);
  assert.equal(result.manualConfirmed, true);
  assert.equal(result.postWriteGetVerified, true);
  assert.equal(drive.state.writeCount, 1);
  assert.equal(drive.state.calls.some((c) => c.method === 'POST'), false);
  const patchCall = drive.state.calls.find((c) => c.method === 'PATCH')!;
  assert.ok(patchCall.url.includes(OFFICIAL_BACKUP_FILE_ID));
  assert.equal(engine.getSnapshot().status, 'synced');
  engine.dispose();
});


