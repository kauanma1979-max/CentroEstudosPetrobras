import test from 'node:test';
import assert from 'node:assert/strict';
import { getApps } from 'firebase/app';
import {
  getCentralFirebaseAuth,
  getFirebaseMissingConfig,
  isFirebaseConfigured,
} from './firebaseClient';
import {
  clearDriveAccessToken,
  DRIVE_FILE_SCOPE,
  getDriveTokenExpiry,
  getValidDriveAccessToken,
  hasGoogleDriveOAuthConfig,
  requestDriveAccessToken,
} from './googleIdentity';
import { getMissingGoogleDriveFields, GOOGLE_DRIVE_INTEGRATION_CONFIG } from './driveIntegrationConfig';
import { pickOfficialBackupFile } from './googlePicker';
import {
  createOfficialBackupFile,
  DriveApiError,
  findOfficialBackupFiles,
  OFFICIAL_BACKUP_FILENAME,
  readDriveBackup,
} from './driveApi';
import {
  createBackupEnvelope,
  hashBackupData,
  parseBackupDocument,
} from './schema';
import {
  BACKUP_AUTOSAVE_ENABLED,
  BACKUP_AUTOSAVE_INTERVAL_MS,
  confirmPendingFileLink,
  createOrLinkOfficialBackupFile,
  executeSyncCycle,
  persistUserStoresAtomically,
  preparePendingFileLink,
  prepareSafeMerge,
  readRemoteSnapshot,
  USER_DATA_STORAGE_KEYS,
  writeBackupToDriveWithGuard,
  type StorageLike,
} from './syncController';
import {
  readSyncMetadata,
  writeSyncMetadata,
} from './backupStore';
import {
  createEmptyBackupSyncData,
  type BackupSyncData,
  type BackupSyncMetadata,
  type PreservedBackupFields,
} from './types';
import type { QuestionRecord } from '../../types/exam';

const EMPTY_FIELDS: PreservedBackupFields = { data: {}, envelope: {} };

interface MockDriveState {
  files: Array<{
    id: string;
    name: string;
    mimeType: string;
    content: string;
    trashed?: boolean;
    modifiedTime: string;
  }>;
  postCalls: number;
  patchCalls: Array<{ fileId: string; body: string }>;
  getCalls: number;
  forceErrorStatus: number | null;
  forceNetworkError: boolean;
}

function createMockDriveFetch(state: MockDriveState): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method || 'GET').toUpperCase();

    if (state.forceNetworkError) {
      throw new TypeError('Failed to fetch (simulated offline/network error)');
    }
    if (state.forceErrorStatus) {
      return new Response(
        JSON.stringify({
          error: {
            message: 'Simulated HTTP ' + state.forceErrorStatus,
            errors: [{ reason: state.forceErrorStatus === 401 ? 'authError' : 'error' }],
          },
        }),
        { status: state.forceErrorStatus, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // List files (duplicate prevention query)
    if (method === 'GET' && url.includes('/drive/v3/files?q=')) {
      state.getCalls += 1;
      return new Response(
        JSON.stringify({
          files: state.files
            .filter((f) => !f.trashed)
            .map(({ id, name, mimeType, modifiedTime, trashed }) => ({
              id,
              name,
              mimeType,
              modifiedTime,
              trashed: Boolean(trashed),
            })),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Read file content (?alt=media)
    if (method === 'GET' && url.includes('alt=media')) {
      state.getCalls += 1;
      const match = url.match(/\/files\/([^/?]+)/);
      const fileId = match ? decodeURIComponent(match[1]) : '';
      const file = state.files.find((f) => f.id === fileId);
      if (!file) {
        return new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404 });
      }
      return new Response(file.content, { status: 200 });
    }

    // Read file metadata
    if (method === 'GET' && url.includes('/drive/v3/files/')) {
      state.getCalls += 1;
      const match = url.match(/\/files\/([^/?]+)/);
      const fileId = match ? decodeURIComponent(match[1]) : '';
      const file = state.files.find((f) => f.id === fileId);
      if (!file) {
        return new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404 });
      }
      return new Response(
        JSON.stringify({
          id: file.id,
          name: file.name,
          mimeType: file.mimeType,
          modifiedTime: file.modifiedTime,
          trashed: Boolean(file.trashed),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Create file (POST multipart)
    if (method === 'POST' && url.includes('/upload/drive/v3/files')) {
      state.postCalls += 1;
      const rawBody = String(init?.body || '');
      const parts = rawBody.split('\r\n\r\n');
      const jsonContent = (parts[2] || '').split('\r\n--')[0];
      const newId = 'drive-file-' + state.postCalls;
      const newFile = {
        id: newId,
        name: OFFICIAL_BACKUP_FILENAME,
        mimeType: 'application/json',
        content: jsonContent,
        modifiedTime: new Date().toISOString(),
      };
      state.files.push(newFile);
      return new Response(
        JSON.stringify({
          id: newFile.id,
          name: newFile.name,
          mimeType: newFile.mimeType,
          modifiedTime: newFile.modifiedTime,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Update file (PATCH uploadType=media)
    if (method === 'PATCH' && url.includes('/upload/drive/v3/files/')) {
      const match = url.match(/\/files\/([^/?]+)/);
      const fileId = match ? decodeURIComponent(match[1]) : '';
      const file = state.files.find((f) => f.id === fileId);
      if (!file) {
        return new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404 });
      }
      const body = String(init?.body || '');
      state.patchCalls.push({ fileId, body });
      file.content = body;
      file.modifiedTime = new Date().toISOString();
      return new Response(
        JSON.stringify({
          id: file.id,
          name: file.name,
          mimeType: file.mimeType,
          modifiedTime: file.modifiedTime,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response('Unhandled mock route: ' + method + ' ' + url, { status: 500 });
  };
}

function makeMemoryStorage(quotaLimitKeys?: Set<string>): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      if (quotaLimitKeys?.has(key)) {
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function makeBaseQuestion(id = 'TRANSPETRO_2026_3_DUTOS_TERMINAIS:21'): QuestionRecord {
  return {
    id,
    questionId: id,
    appLookupKey: id,
    prova: 'Transpetro 2026.3',
    concursoCurto: 'Transpetro 2026.3',
    empresa: 'Transpetro',
    banca: 'CESGRANRIO',
    ano: '2026',
    enfase: 'Dutos e Terminais',
    questao: 21,
    areaOriginal: 'Operação',
    tema: 'Mecânica dos Fluidos',
    topico: 'Escoamento em dutos',
    subtopico: 'Perda de carga',
    grupoEstudo: 'Operação de Dutos',
    vinculo: 'Direto',
    codigoPrograma: 'OP-01',
    conteudosSecundarios: [],
    exigencia: 'Média',
    observacaoClassificacao: '',
    observacaoAnalise: '',
    arquivoOrigem: 'base.csv',
    topicoEditalUnificado: 'Escoamento em dutos',
    paginaPdf: 7,
    isCustom: false,
  };
}

test('scenarios 1-5: initial link, single official file creation, File ID storage, multi-PC linking, and duplicate prevention', async () => {
  const driveState: MockDriveState = {
    files: [],
    postCalls: 0,
    patchCalls: [],
    getCalls: 0,
    forceErrorStatus: null,
    forceNetworkError: false,
  };
  const fetchFn = createMockDriveFetch(driveState);

  const pc1Data = createEmptyBackupSyncData();
  pc1Data.performanceMap['q1'] = { status: 'acerto', updatedAt: '2026-12-01T10:00:00.000Z' };
  let pc1Meta: BackupSyncMetadata = {
    fileId: null,
    installationId: 'pc-1',
    lastSyncedDataHash: null,
    lastSyncedRemoteHash: null,
    lastSyncedRevision: null,
    lastSyncedAt: null,
  };

  // Scenario 2 & 3: creates official file and stores File ID
  const created = await createOrLinkOfficialBackupFile({
    token: 'mem-token-pc1',
    data: pc1Data,
    preservedFields: EMPTY_FIELDS,
    baseQuestions: [makeBaseQuestion('q1')],
    metadata: pc1Meta,
    writeMetadata: (next) => {
      pc1Meta = next;
    },
    fetchFn,
  });

  assert.equal(created.created, true);
  assert.equal(created.syncState, 'in_sync');
  assert.equal(created.metadata.fileId, 'drive-file-1');
  assert.equal(driveState.postCalls, 1);
  assert.equal(driveState.files.length, 1);
  assert.equal(driveState.files[0].name, OFFICIAL_BACKUP_FILENAME);

  // Scenario 5: direct createOfficialBackupFile blocks duplicates when file exists
  await assert.rejects(
    createOfficialBackupFile('mem-token-pc1', '{}', fetchFn),
    (err: unknown) => err instanceof DriveApiError && err.status === 409
  );
  assert.equal(driveState.postCalls, 1);

  // Scenario 4 & 5: PC 2 finds existing file without duplicating and waits for explicit confirmation before persisting File ID
  let pc2Meta: BackupSyncMetadata = {
    fileId: null,
    installationId: 'pc-2',
    lastSyncedDataHash: null,
    lastSyncedRemoteHash: null,
    lastSyncedRevision: null,
    lastSyncedAt: null,
  };
  let pc2WriteCalls = 0;
  const foundPc2 = await createOrLinkOfficialBackupFile({
    token: 'mem-token-pc2',
    data: createEmptyBackupSyncData(),
    preservedFields: EMPTY_FIELDS,
    baseQuestions: [makeBaseQuestion('q1')],
    metadata: pc2Meta,
    writeMetadata: (next) => {
      pc2WriteCalls += 1;
      pc2Meta = next;
    },
    fetchFn,
  });

  assert.equal(foundPc2.created, false);
  assert.equal(foundPc2.requiresLinkConfirmation, true);
  assert.equal(foundPc2.pendingLink?.fileId, 'drive-file-1');
  assert.equal(foundPc2.metadata.fileId, null);
  assert.equal(pc2Meta.fileId, null);
  assert.equal(pc2WriteCalls, 0);
  assert.equal(foundPc2.syncState, 'remote_ahead');
  assert.equal(driveState.postCalls, 1);

  // Confirming link persists exact File ID without creating duplicate
  const confirmedPc2 = await confirmPendingFileLink({
    candidate: foundPc2.pendingLink!,
    decision: 'use_remote',
    token: 'mem-token-pc2',
    data: createEmptyBackupSyncData(),
    preservedFields: EMPTY_FIELDS,
    baseQuestions: [makeBaseQuestion('q1')],
    metadata: pc2Meta,
    applyRemoteData: async () => true,
    saveSnapshot: async () => ({ id: 'snap-pc2', createdAt: new Date().toISOString() }),
    writeMetadata: (next) => {
      pc2WriteCalls += 1;
      pc2Meta = next;
    },
    fetchFn,
  });

  assert.equal(confirmedPc2.applied, true);
  assert.equal(pc2Meta.fileId, 'drive-file-1');
  assert.equal(pc2WriteCalls, 1);
  assert.equal(driveState.postCalls, 1);
});

test('scenarios 6-8: skip upload when unchanged, PATCH on same File ID when changed, and 20-min autosave timer', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });

  const driveState: MockDriveState = {
    files: [],
    postCalls: 0,
    patchCalls: [],
    getCalls: 0,
    forceErrorStatus: null,
    forceNetworkError: false,
  };
  const fetchFn = createMockDriveFetch(driveState);
  const localData: BackupSyncData = createEmptyBackupSyncData();
  localData.performanceMap['q1'] = { status: 'acerto', updatedAt: '2026-12-01T10:00:00.000Z' };

  let metadata: BackupSyncMetadata = {
    fileId: null,
    installationId: 'pc-1',
    lastSyncedDataHash: null,
    lastSyncedRemoteHash: null,
    lastSyncedRevision: null,
    lastSyncedAt: null,
  };
  const snapshots: string[] = [];

  const created = await createOrLinkOfficialBackupFile({
    token: 'mem-token',
    data: localData,
    preservedFields: EMPTY_FIELDS,
    baseQuestions: [makeBaseQuestion('q1')],
    metadata,
    writeMetadata: (next) => {
      metadata = next;
    },
    fetchFn,
  });
  metadata = created.metadata;

  const deps = {
    getToken: () => 'mem-token',
    isOnline: () => true,
    readMetadata: () => metadata,
    writeMetadata: (next: BackupSyncMetadata) => {
      metadata = next;
    },
    saveSnapshot: async (_snap: unknown, reason: string) => {
      snapshots.push(reason);
      return { id: 'snap-' + snapshots.length, createdAt: new Date().toISOString() };
    },
    fetchFn,
  };

  // Scenario 6: Manual sync without changes performs zero PATCH uploads
  const noOp = await executeSyncCycle({
    data: localData,
    preservedFields: EMPTY_FIELDS,
    baseQuestions: [makeBaseQuestion('q1')],
    automatic: false,
    deps,
  });
  assert.equal(noOp.syncState, 'in_sync');
  assert.equal(noOp.uploaded, false);
  assert.equal(driveState.patchCalls.length, 0);

  // Scenario 7: Manual sync with change executes PATCH on the exact same File ID and bumps revision
  localData.cesgranrio14StudyMap[21] = {
    status: 'dominada',
    difficult: false,
    favorite: true,
    note: 'Revisado',
    opened: true,
    updatedAt: '2026-12-02T10:00:00.000Z',
  };
  const uploaded = await executeSyncCycle({
    data: localData,
    preservedFields: EMPTY_FIELDS,
    baseQuestions: [makeBaseQuestion('q1')],
    automatic: false,
    deps,
  });
  assert.equal(uploaded.syncState, 'in_sync');
  assert.equal(uploaded.uploaded, true);
  assert.equal(driveState.patchCalls.length, 1);
  assert.equal(driveState.patchCalls[0].fileId, 'drive-file-1');
  assert.equal(uploaded.metadata.lastSyncedRevision, 2);
  assert.equal(snapshots.length, 1);

  // Scenario 8: 20-minute autosave helper (when explicitly enabled in future stage) skips upload when unchanged, uploads when changed
  const AUTOSAVE_MS = BACKUP_AUTOSAVE_INTERVAL_MS;
  const enabledAutosaveDeps = { ...deps, autosaveEnabled: true };
  let intervalTicks = 0;
  let lastAutoSyncPromise: Promise<unknown> = Promise.resolve();
  const timerId = setInterval(() => {
    intervalTicks += 1;
    lastAutoSyncPromise = executeSyncCycle({
      data: localData,
      preservedFields: EMPTY_FIELDS,
      baseQuestions: [makeBaseQuestion('q1')],
      automatic: true,
      deps: enabledAutosaveDeps,
    });
  }, AUTOSAVE_MS);

  t.mock.timers.tick(AUTOSAVE_MS);
  await lastAutoSyncPromise;
  assert.equal(intervalTicks, 1);
  assert.equal(driveState.patchCalls.length, 1); // no change -> no upload

  localData.performanceMap['q1'] = { status: 'revisar', updatedAt: '2026-12-03T10:00:00.000Z' };
  t.mock.timers.tick(AUTOSAVE_MS);
  await lastAutoSyncPromise;
  assert.equal(intervalTicks, 2);
  assert.equal(driveState.patchCalls.length, 2); // real change -> PATCH sent
  clearInterval(timerId);
});

test('scenarios 9-11: restoration preserves base data, detects conflicts without auto-overwrite, and supports all 3 conflict resolutions', async () => {
  const baseQuestions = [makeBaseQuestion('q1'), makeBaseQuestion('q2')];
  const driveState: MockDriveState = {
    files: [],
    postCalls: 0,
    patchCalls: [],
    getCalls: 0,
    forceErrorStatus: null,
    forceNetworkError: false,
  };
  const fetchFn = createMockDriveFetch(driveState);

  const initial = createEmptyBackupSyncData();
  initial.performanceMap['q1'] = { status: 'acerto', updatedAt: '2026-12-01T10:00:00.000Z' };
  const initialEnv = await createBackupEnvelope(initial, 1, 'pc-1', EMPTY_FIELDS);
  driveState.files.push({
    id: 'drive-file-1',
    name: OFFICIAL_BACKUP_FILENAME,
    mimeType: 'application/json',
    content: JSON.stringify(initialEnv),
    modifiedTime: '2026-12-01T10:00:00.000Z',
  });

  const baselineHash = await hashBackupData(initial, EMPTY_FIELDS);
  let pc1Meta: BackupSyncMetadata = {
    fileId: 'drive-file-1',
    installationId: 'pc-1',
    lastSyncedDataHash: baselineHash,
    lastSyncedRemoteHash: initialEnv.sha256,
    lastSyncedRevision: 1,
    lastSyncedAt: '2026-12-01T10:00:00.000Z',
  };

  // Remote changed q2 while local changed q1 -> simultaneous edit conflict
  const remoteChanged = createEmptyBackupSyncData();
  remoteChanged.performanceMap['q1'] = { status: 'acerto', updatedAt: '2026-12-01T10:00:00.000Z' };
  remoteChanged.performanceMap['q2'] = { status: 'erro', updatedAt: '2026-12-02T11:00:00.000Z' };
  const remoteEnv = await createBackupEnvelope(remoteChanged, 2, 'pc-2', EMPTY_FIELDS);
  driveState.files[0].content = JSON.stringify(remoteEnv);

  const localChanged = createEmptyBackupSyncData();
  localChanged.performanceMap['q1'] = { status: 'revisar', updatedAt: '2026-12-02T12:00:00.000Z' };
  localChanged.reasoningOverrides['q1'] = 'calculo';

  const deps = {
    getToken: () => 'mem-token',
    isOnline: () => true,
    readMetadata: () => pc1Meta,
    writeMetadata: (next: BackupSyncMetadata) => {
      pc1Meta = next;
    },
    saveSnapshot: async () => ({ id: 'snap-conflict', createdAt: new Date().toISOString() }),
    fetchFn,
  };

  // Scenario 10: Detects conflict and does NOT upload
  const conflictOutcome = await executeSyncCycle({
    data: localChanged,
    preservedFields: EMPTY_FIELDS,
    baseQuestions,
    deps,
  });
  assert.equal(conflictOutcome.syncState, 'conflict');
  assert.equal(conflictOutcome.uploaded, false);
  assert.equal(driveState.patchCalls.length, 0);

  // Scenario 11A: Safe merge stops when same key (q1) has different values
  const mergeConflict = prepareSafeMerge(localChanged, EMPTY_FIELDS, conflictOutcome.remote!);
  assert.ok(mergeConflict.conflicts.includes('desempenho:q1'));

  // Scenario 11A-2: Safe merge succeeds cleanly when changes are disjoint
  const disjointLocal = createEmptyBackupSyncData();
  disjointLocal.performanceMap['q1'] = { status: 'acerto', updatedAt: '2026-12-01T10:00:00.000Z' };
  disjointLocal.reasoningOverrides['q1'] = 'conceitual';
  const mergeOk = prepareSafeMerge(disjointLocal, EMPTY_FIELDS, conflictOutcome.remote!);
  assert.deepEqual(mergeOk.conflicts, []);
  assert.equal(mergeOk.mergedData.performanceMap['q2']?.status, 'erro');
  assert.equal(mergeOk.mergedData.reasoningOverrides['q1'], 'conceitual');

  // Scenario 11B: Keep local writes local version to Drive safely
  const keepLocal = await writeBackupToDriveWithGuard({
    token: 'mem-token',
    baseSnapshot: conflictOutcome.remote!,
    localData: localChanged,
    localFields: EMPTY_FIELDS,
    dataToWrite: localChanged,
    fieldsToWrite: EMPTY_FIELDS,
    baseQuestions,
    metadata: pc1Meta,
    reason: 'manter local',
    deps,
  });
  assert.equal(keepLocal.ok, true);
  assert.equal(keepLocal.metadata.lastSyncedRevision, 3);

  // Scenario 9 & 11C: Use remote restores user data while baseQuestions remain untouched
  const baseBefore = JSON.stringify(baseQuestions);
  const remoteSnapshot = await readRemoteSnapshot(
    'drive-file-1',
    'mem-token',
    baseQuestions,
    createEmptyBackupSyncData(),
    fetchFn
  );
  assert.equal(remoteSnapshot.parsed.data.performanceMap['q1']?.status, 'revisar');
  assert.equal(JSON.stringify(baseQuestions), baseBefore);
});

test('scenarios 12-16: offline/network errors, expired token (401), SHA-256 tamper/invalid JSON, QuotaExceededError rollback, and manual JSON export/import', async () => {
  const baseQuestions = [makeBaseQuestion('q1')];
  const localData = createEmptyBackupSyncData();
  localData.performanceMap['q1'] = { status: 'acerto', updatedAt: '2026-12-01T10:00:00.000Z' };
  const driveState: MockDriveState = {
    files: [],
    postCalls: 0,
    patchCalls: [],
    getCalls: 0,
    forceErrorStatus: null,
    forceNetworkError: false,
  };
  const fetchFn = createMockDriveFetch(driveState);
  let meta: BackupSyncMetadata = {
    fileId: 'drive-file-1',
    installationId: 'pc-1',
    lastSyncedDataHash: null,
    lastSyncedRemoteHash: null,
    lastSyncedRevision: null,
    lastSyncedAt: null,
  };

  // Scenario 12: Offline preserves local data and reports offline
  const offlineOutcome = await executeSyncCycle({
    data: localData,
    preservedFields: EMPTY_FIELDS,
    baseQuestions,
    deps: {
      getToken: () => 'mem-token',
      isOnline: () => false,
      readMetadata: () => meta,
      writeMetadata: (m) => { meta = m; },
      saveSnapshot: async () => ({ id: 's', createdAt: '' }),
      fetchFn,
    },
  });
  assert.equal(offlineOutcome.syncState, 'offline');
  assert.equal(localData.performanceMap['q1']?.status, 'acerto');

  // Scenario 12b: Network fetch error preserves data
  driveState.forceNetworkError = true;
  const netErrOutcome = await executeSyncCycle({
    data: localData,
    preservedFields: EMPTY_FIELDS,
    baseQuestions,
    deps: {
      getToken: () => 'mem-token',
      isOnline: () => true,
      readMetadata: () => meta,
      writeMetadata: (m) => { meta = m; },
      saveSnapshot: async () => ({ id: 's', createdAt: '' }),
      fetchFn,
    },
  });
  assert.equal(netErrOutcome.syncState, 'error');
  assert.equal(localData.performanceMap['q1']?.status, 'acerto');
  driveState.forceNetworkError = false;

  // Scenario 13: Expired token (401 or null token) prompts re-authorization without data loss
  driveState.forceErrorStatus = 401;
  const expired401 = await executeSyncCycle({
    data: localData,
    preservedFields: EMPTY_FIELDS,
    baseQuestions,
    deps: {
      getToken: () => 'expired-token',
      isOnline: () => true,
      readMetadata: () => meta,
      writeMetadata: (m) => { meta = m; },
      saveSnapshot: async () => ({ id: 's', createdAt: '' }),
      fetchFn,
    },
  });
  assert.equal(expired401.syncState, 'authorization_expired');
  assert.equal(expired401.driveAuthorized, false);
  assert.equal(localData.performanceMap['q1']?.status, 'acerto');
  driveState.forceErrorStatus = null;

  // Scenario 14: Invalid JSON and SHA-256 corruption are rejected cleanly
  await assert.rejects(
    parseBackupDocument('{invalid json', baseQuestions, localData),
    /JSON válido/
  );
  const tampered = await createBackupEnvelope(localData, 1, 'pc-1', EMPTY_FIELDS);
  tampered.data.reasoningOverrides['q1'] = 'aplicacao';
  await assert.rejects(
    parseBackupDocument(JSON.stringify(tampered), baseQuestions, localData),
    /SHA-256/
  );

  // Scenario 15: QuotaExceededError rolls back atomically without corrupting existing storage
  const storage = makeMemoryStorage(new Set([USER_DATA_STORAGE_KEYS.studiesMap]));
  storage.store.set(USER_DATA_STORAGE_KEYS.performanceMap, '{"q1":{"status":"acerto"}}');
  storage.store.set(USER_DATA_STORAGE_KEYS.customQuestions, '[{"id":"old-q"}]');
  const incoming = createEmptyBackupSyncData();
  incoming.performanceMap['q1'] = { status: 'erro', updatedAt: '2026-12-04T00:00:00.000Z' };
  assert.throws(
    () => persistUserStoresAtomically(storage, incoming),
    /QuotaExceededError/
  );
  // Existing values rolled back intact
  assert.equal(storage.store.get(USER_DATA_STORAGE_KEYS.performanceMap), '{"q1":{"status":"acerto"}}');
  assert.equal(storage.store.get(USER_DATA_STORAGE_KEYS.customQuestions), '[{"id":"old-q"}]');

  // Verify writeSyncMetadata also surfaces friendly error on localStorage quota error
  const prevLocalStorage = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => null,
      setItem: () => {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      },
    },
  });
  try {
    assert.throws(() => writeSyncMetadata(meta), /espaço local/);
    assert.ok(readSyncMetadata().installationId);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: prevLocalStorage,
    });
  }

  // Scenario 16: Manual JSON export & import round-trip
  const exportedEnvelope = await createBackupEnvelope(localData, 1, 'manual', EMPTY_FIELDS);
  const imported = await parseBackupDocument(
    JSON.stringify(exportedEnvelope),
    baseQuestions,
    createEmptyBackupSyncData()
  );
  assert.deepEqual(imported.data.performanceMap, localData.performanceMap);
});

test('etapa 1.1 & 1.2: validates Firebase central-provas, GIS drive.file init, and Google Picker config', async () => {
  const missing = getFirebaseMissingConfig();
  assert.deepEqual(missing, []);
  assert.equal(isFirebaseConfigured(), true);

  const auth = await getCentralFirebaseAuth();
  assert.equal(auth.app.name, 'central-provas');
  assert.equal(auth.app.options.projectId, 'central-de-provas-petrobras');
  assert.equal(auth.app.options.authDomain, 'central-de-provas-petrobras.firebaseapp.com');
  assert.ok(getApps().some((appInstance) => appInstance.name === 'central-provas'));

  assert.deepEqual(getMissingGoogleDriveFields(), []);
  assert.equal(hasGoogleDriveOAuthConfig(), true);
  assert.equal(DRIVE_FILE_SCOPE, 'https://www.googleapis.com/auth/drive.file');

  // Verify GIS initTokenClient & Google Picker config using mocked window.google
  let capturedInitConfig: { client_id: string; scope: string } | null = null;
  let capturedPickerParams: { appId?: string; token?: string; developerKey?: string; title?: string } = {};
  const prevWindow = (globalThis as { window?: unknown }).window;

  const mockWindow = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    google: {
      accounts: {
        oauth2: {
          initTokenClient: (opts: {
            client_id: string;
            scope: string;
            callback: (res: { access_token?: string; expires_in?: number; scope?: string }) => void;
          }) => {
            capturedInitConfig = { client_id: opts.client_id, scope: opts.scope };
            return {
              requestAccessToken: () => {
                opts.callback({
                  access_token: 'mem-gis-token',
                  expires_in: 3600,
                  scope: DRIVE_FILE_SCOPE,
                });
              },
            };
          },
        },
      },
      picker: {
        Action: { PICKED: 'picked', CANCEL: 'cancel' },
        ViewId: { DOCS: 'docs' },
        DocsView: class {
          setMimeTypes() { return this; }
          setIncludeFolders() { return this; }
        },
        PickerBuilder: class {
          private cb?: (d: { action?: string; docs?: Array<{ id?: string; name?: string }> }) => void;
          setAppId(appId: string) { capturedPickerParams.appId = appId; return this; }
          setOAuthToken(token: string) { capturedPickerParams.token = token; return this; }
          setDeveloperKey(key: string) { capturedPickerParams.developerKey = key; return this; }
          setTitle(title: string) { capturedPickerParams.title = title; return this; }
          addView() { return this; }
          setCallback(cb: (d: { action?: string; docs?: Array<{ id?: string; name?: string }> }) => void) {
            this.cb = cb;
            return this;
          }
          build() {
            return {
              setVisible: () => {
                this.cb?.({
                  action: 'picked',
                  docs: [{ id: 'drive-file-1', name: OFFICIAL_BACKUP_FILENAME }],
                });
              },
            };
          }
        },
      },
    },
  };

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: mockWindow,
  });

  try {
    const token = await requestDriveAccessToken('kauanma.1979@gmail.com');
    assert.equal(token, 'mem-gis-token');
    assert.equal(getValidDriveAccessToken(), 'mem-gis-token');
    assert.ok((getDriveTokenExpiry() || 0) > Date.now());
    assert.deepEqual(capturedInitConfig, {
      client_id: GOOGLE_DRIVE_INTEGRATION_CONFIG.clientId,
      scope: 'https://www.googleapis.com/auth/drive.file',
    });

    const picked = await pickOfficialBackupFile(token);
    assert.deepEqual(picked, {
      id: 'drive-file-1',
      name: OFFICIAL_BACKUP_FILENAME,
      mimeType: undefined,
    });
    assert.equal(capturedPickerParams.appId, '663808272885');
    assert.equal(capturedPickerParams.developerKey, GOOGLE_DRIVE_INTEGRATION_CONFIG.pickerApiKey);
    assert.equal(capturedPickerParams.token, 'mem-gis-token');
  } finally {
    clearDriveAccessToken();
    assert.equal(getValidDriveAccessToken(), null);
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: prevWindow,
      });
    }
  }
});

test('homologation safety 1-7: confirmation before linking, cancel safety, no duplicate, disabled autosave/pagehide, and manual sync', async () => {
  const driveState: MockDriveState = {
    files: [],
    postCalls: 0,
    patchCalls: [],
    getCalls: 0,
    forceErrorStatus: null,
    forceNetworkError: false,
  };
  const fetchFn = createMockDriveFetch(driveState);

  const remoteData = createEmptyBackupSyncData();
  remoteData.performanceMap['q1'] = { status: 'acerto', updatedAt: '2026-12-01T10:00:00.000Z' };
  const remoteEnv = await createBackupEnvelope(remoteData, 2, 'pc-remote', EMPTY_FIELDS);
  driveState.files.push({
    id: 'drive-file-existing',
    name: OFFICIAL_BACKUP_FILENAME,
    mimeType: 'application/json',
    content: JSON.stringify(remoteEnv),
    modifiedTime: '2026-12-01T10:00:00.000Z',
  });

  const localData = createEmptyBackupSyncData();
  localData.performanceMap['q2'] = { status: 'erro', updatedAt: '2026-12-02T10:00:00.000Z' };
  localData.cesgranrio14StudyMap[21] = {
    status: 'em_estudo',
    difficult: true,
    favorite: false,
    note: 'Progresso local preservado',
    opened: true,
    updatedAt: '2026-12-02T10:00:00.000Z',
  };
  const localSnapshotBefore = JSON.stringify(localData);

  const storage = makeMemoryStorage();
  persistUserStoresAtomically(storage, localData);
  const storageSnapshotBefore = new Map(storage.store);

  let meta: BackupSyncMetadata = {
    fileId: null,
    installationId: 'pc-local',
    lastSyncedDataHash: null,
    lastSyncedRemoteHash: null,
    lastSyncedRevision: null,
    lastSyncedAt: null,
  };
  let metaWrites = 0;

  // Test 1, 3, 7: Existing file found -> no duplicate, no fileId persisted, cancelling leaves local progress & storage untouched
  const pendingCreateCheck = await createOrLinkOfficialBackupFile({
    token: 'mem-token',
    data: localData,
    preservedFields: EMPTY_FIELDS,
    baseQuestions: [makeBaseQuestion('q1'), makeBaseQuestion('q2')],
    metadata: meta,
    writeMetadata: (next) => {
      metaWrites += 1;
      meta = next;
    },
    fetchFn,
  });

  assert.equal(pendingCreateCheck.created, false);
  assert.equal(pendingCreateCheck.requiresLinkConfirmation, true);
  assert.equal(driveState.postCalls, 0);
  assert.equal(driveState.files.length, 1);
  assert.equal(meta.fileId, null);
  assert.equal(metaWrites, 0);

  // Also test preparePendingFileLink (Picker path) before confirmation
  const pickerCandidate = await preparePendingFileLink({
    fileId: 'drive-file-existing',
    token: 'mem-token',
    data: localData,
    preservedFields: EMPTY_FIELDS,
    baseQuestions: [makeBaseQuestion('q1'), makeBaseQuestion('q2')],
    metadata: meta,
    fetchFn,
  });
  assert.equal(pickerCandidate.fileId, 'drive-file-existing');
  assert.equal(pickerCandidate.canSafeMerge, true);
  assert.equal(meta.fileId, null);
  assert.equal(metaWrites, 0);

  // Simulate user cancelling confirmation (or declining inside applyRemoteData)
  const cancelledConfirm = await confirmPendingFileLink({
    candidate: pickerCandidate,
    decision: 'use_remote',
    token: 'mem-token',
    data: localData,
    preservedFields: EMPTY_FIELDS,
    baseQuestions: [makeBaseQuestion('q1'), makeBaseQuestion('q2')],
    metadata: meta,
    applyRemoteData: async () => false,
    saveSnapshot: async () => ({ id: 'snap-cancel', createdAt: new Date().toISOString() }),
    writeMetadata: (next) => {
      metaWrites += 1;
      meta = next;
    },
    fetchFn,
  });
  assert.equal(cancelledConfirm.applied, false);
  assert.equal(meta.fileId, null);
  assert.equal(metaWrites, 0);
  assert.equal(JSON.stringify(localData), localSnapshotBefore);
  assert.deepEqual(Array.from(storage.store.entries()), Array.from(storageSnapshotBefore.entries()));

  // Test 2: Confirming link persists exact File ID
  const confirmed = await confirmPendingFileLink({
    candidate: pickerCandidate,
    decision: 'link_only',
    token: 'mem-token',
    data: localData,
    preservedFields: EMPTY_FIELDS,
    baseQuestions: [makeBaseQuestion('q1'), makeBaseQuestion('q2')],
    metadata: meta,
    applyRemoteData: async () => true,
    saveSnapshot: async () => ({ id: 'snap-link', createdAt: new Date().toISOString() }),
    writeMetadata: (next) => {
      metaWrites += 1;
      meta = next;
    },
    fetchFn,
  });
  assert.equal(confirmed.applied, true);
  assert.equal(meta.fileId, 'drive-file-existing');
  assert.equal(metaWrites, 1);

  // Test 4 & 5: Autosave stays disabled (timer / hidden / pagehide do not upload or read Drive)
  assert.equal(BACKUP_AUTOSAVE_ENABLED, false);
  const getsBeforeAuto = driveState.getCalls;
  const patchesBeforeAuto = driveState.patchCalls.length;

  const autoOutcome = await executeSyncCycle({
    data: localData,
    preservedFields: EMPTY_FIELDS,
    baseQuestions: [makeBaseQuestion('q1'), makeBaseQuestion('q2')],
    automatic: true,
    deps: {
      getToken: () => 'mem-token',
      isOnline: () => true,
      readMetadata: () => meta,
      writeMetadata: (next) => {
        meta = next;
      },
      saveSnapshot: async () => ({ id: 'snap-auto', createdAt: new Date().toISOString() }),
      fetchFn,
    },
  });
  assert.equal(autoOutcome.uploaded, false);
  assert.equal(driveState.getCalls, getsBeforeAuto);
  assert.equal(driveState.patchCalls.length, patchesBeforeAuto);

  // Simulate BackupSyncView visibilitychange / pagehide handler gated by BACKUP_AUTOSAVE_ENABLED
  let hiddenTriggered = false;
  let pageHideTriggered = false;
  const onVisibilityChange = (state: 'hidden' | 'visible') => {
    if (!BACKUP_AUTOSAVE_ENABLED) return;
    if (state === 'hidden') hiddenTriggered = true;
  };
  const onPageHide = () => {
    if (!BACKUP_AUTOSAVE_ENABLED) return;
    pageHideTriggered = true;
  };
  onVisibilityChange('hidden');
  onPageHide();
  assert.equal(hiddenTriggered, false);
  assert.equal(pageHideTriggered, false);

  // Test 6: Manual sync still works explicitly
  const merged = prepareSafeMerge(localData, EMPTY_FIELDS, pickerCandidate.remote);
  assert.deepEqual(merged.conflicts, []);
  const manualWrite = await writeBackupToDriveWithGuard({
    token: 'mem-token',
    baseSnapshot: pickerCandidate.remote,
    localData,
    localFields: EMPTY_FIELDS,
    dataToWrite: merged.mergedData,
    fieldsToWrite: merged.mergedFields,
    baseQuestions: [makeBaseQuestion('q1'), makeBaseQuestion('q2')],
    metadata: meta,
    reason: 'sincronização manual após vinculação',
    deps: {
      saveSnapshot: async () => ({ id: 'snap-manual', createdAt: new Date().toISOString() }),
      writeMetadata: (next) => {
        meta = next;
      },
      fetchFn,
    },
  });
  assert.equal(manualWrite.ok, true);
  assert.equal(manualWrite.syncState, 'in_sync');
  assert.equal(driveState.patchCalls.length, 1);
  assert.equal(driveState.patchCalls[0].fileId, 'drive-file-existing');
  assert.equal(meta.lastSyncedRevision, 3);
});

test('official backup filename standardization: locates and enforces CENTRAL_DE_PROVAS_BACKUP.json only', async () => {
  assert.equal(OFFICIAL_BACKUP_FILENAME, 'CENTRAL_DE_PROVAS_BACKUP.json');

  const capturedQueries: string[] = [];
  const fakeFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/drive/v3/files?q=')) {
      capturedQueries.push(decodeURIComponent(url));
      return new Response(
        JSON.stringify({
          files: [
            {
              id: 'legacy-1',
              name: 'central-provas-backup.json',
              mimeType: 'application/json',
              trashed: false,
            },
            {
              id: 'official-1',
              name: 'CENTRAL_DE_PROVAS_BACKUP.json',
              mimeType: 'application/json',
              trashed: false,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/drive/v3/files/legacy-1')) {
      return new Response(
        JSON.stringify({
          id: 'legacy-1',
          name: 'central-provas-backup.json',
          mimeType: 'application/json',
          trashed: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  };

  const found = await findOfficialBackupFiles('mem-token', fakeFetch);
  assert.equal(found.length, 1);
  assert.equal(found[0].id, 'official-1');
  assert.equal(found[0].name, 'CENTRAL_DE_PROVAS_BACKUP.json');
  assert.ok(capturedQueries[0].includes("name = 'CENTRAL_DE_PROVAS_BACKUP.json' and trashed = false"));

  await assert.rejects(
    readDriveBackup('mem-token', 'legacy-1', fakeFetch),
    /CENTRAL_DE_PROVAS_BACKUP\.json/
  );
});



