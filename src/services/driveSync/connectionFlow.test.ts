import test from 'node:test';
import assert from 'node:assert/strict';
import { DriveAutoSyncEngine } from './autoSyncEngine';
import {
  DriveConnectionFlowController,
  SYNCHRONIZED_HEADLINE,
  getOrCreateDriveSyncRuntime,
  resetDriveSyncRuntimeForTest,
} from './connectionFlowController';
import { OFFICIAL_BACKUP_FILENAME, OFFICIAL_BACKUP_FILE_ID } from './driveConfig';
import { GoogleAuthError } from './googleAuth';
import { GooglePickerError } from './googlePicker';
import {
  buildOfficialBackupEnvelopeV1,
  createEmptyBackupDataPayload,
  writeOfficialProgressToStorage,
} from './syncMergeService';
import type { FetchLike } from './driveApi';
import type {
  BackupDataPayload,
  DriveFlowState,
  DriveSelectedFileMetadata,
  GoogleAuthSession,
  GoogleAuthStateSnapshot,
} from './types';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    entries() {
      return Array.from(store.entries());
    },
  };
}

function createSampleData(count: number, prefix = 'q'): BackupDataPayload {
  const base = createEmptyBackupDataPayload();
  for (let i = 1; i <= count; i += 1) {
    const id = `${prefix}-${i}`;
    base.performanceMap[id] = {
      status: 'acerto',
      minhaResposta: 'A',
      gabarito: 'A',
      answeredAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    };
  }
  return base;
}

async function createRemoteJson(data: BackupDataPayload, revision = 1): Promise<string> {
  const built = await buildOfficialBackupEnvelopeV1({
    fileId: OFFICIAL_BACKUP_FILE_ID,
    fileName: OFFICIAL_BACKUP_FILENAME,
    data,
    previousRevision: revision - 1,
    installationId: 'web-test-remote',
    nowIso: '2026-12-10T12:00:00.000Z',
  });
  return built.rawJsonText;
}

interface HttpCallLog {
  method: string;
  url: string;
}

function createHarness(options: {
  initialToken?: string | null;
  expiredSession?: boolean;
  initialLinkedFile?: DriveSelectedFileMetadata | null;
  localData?: BackupDataPayload;
  remoteRawText?: string;
  remoteMetadataOverride?: Partial<{
    id: string;
    name: string;
    mimeType: string;
    size: string;
    modifiedTime: string;
    trashed: boolean;
  }>;
  metadataStatus?: number;
  mediaStatus?: number;
  defaultAutoSyncEnabled?: boolean;
  metadataDelayMs?: number;
  isOnline?: () => boolean;
  requestAuthImpl?: () => Promise<GoogleAuthSession>;
  openPickerImpl?: (opts: { accessToken: string }) => Promise<DriveSelectedFileMetadata>;
}) {
  const storage = createMemoryStorage();
  let token: string | null = options.initialToken ?? null;
  let expired = options.expiredSession ?? false;
  let linkedFile: DriveSelectedFileMetadata | null = options.initialLinkedFile ?? null;
  let localData: BackupDataPayload = options.localData ?? createEmptyBackupDataPayload();
  writeOfficialProgressToStorage(storage, localData);

  const calls: HttpCallLog[] = [];
  const savedLinks: DriveSelectedFileMetadata[] = [];
  const stateHistory: DriveFlowState[] = [];
  let pickerCalls = 0;
  let authCalls = 0;
  let remoteRawText = options.remoteRawText ?? '{}';
  let metadataStatus = options.metadataStatus ?? 200;
  let mediaStatus = options.mediaStatus ?? 200;

  const fetchImpl: FetchLike = async (url, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ method, url });

    const isMedia = url.includes('alt=media');
    if (!isMedia && options.metadataDelayMs) {
      await new Promise((resolve) => setTimeout(resolve, options.metadataDelayMs));
    }

    const status = isMedia ? mediaStatus : metadataStatus;
    if (status !== 200) {
      return {
        ok: false,
        status,
        statusText: `HTTP ${status}`,
        json: async () => ({ error: { code: status } }),
        text: async () => `Error ${status}`,
      };
    }

    if (isMedia) {
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => JSON.parse(remoteRawText),
        text: async () => remoteRawText,
      };
    }

    const meta = {
      id: OFFICIAL_BACKUP_FILE_ID,
      name: OFFICIAL_BACKUP_FILENAME,
      mimeType: 'application/json',
      size: String(new TextEncoder().encode(remoteRawText).byteLength),
      modifiedTime: '2026-12-10T12:00:00.000Z',
      trashed: false,
      ...(options.remoteMetadataOverride ?? {}),
    };
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => meta,
      text: async () => JSON.stringify(meta),
    };
  };

  const getAuthSnapshot = (): GoogleAuthStateSnapshot => {
    if (token && !expired) {
      return {
        status: 'connected',
        connected: true,
        expired: false,
        remainingSeconds: 3500,
        expiresAt: Date.now() + 3_500_000,
        grantedAt: Date.now() - 100_000,
        scope: 'https://www.googleapis.com/auth/drive.file',
      };
    }
    if (expired) {
      return {
        status: 'expired',
        connected: false,
        expired: true,
        remainingSeconds: 0,
        expiresAt: Date.now() - 10_000,
        grantedAt: Date.now() - 3_610_000,
        scope: 'https://www.googleapis.com/auth/drive.file',
      };
    }
    return {
      status: 'disconnected',
      connected: false,
      expired: false,
      remainingSeconds: 0,
      expiresAt: null,
      grantedAt: null,
      scope: null,
    };
  };

  const engine = new DriveAutoSyncEngine({
    debounceMs: 20,
    defaultEnabled: options.defaultAutoSyncEnabled ?? false,
    authorizedFileId: OFFICIAL_BACKUP_FILE_ID,
    getAccessToken: () => (expired ? null : token),
    getLinkedFile: () => linkedFile,
    getLocalData: () => localData,
    applyLocalData: (next) => {
      localData = next;
    },
    isOnline: options.isOnline ?? (() => true),
    fetchImpl,
    storage,
  });

  const controller = new DriveConnectionFlowController({
    syncEngine: engine,
    authorizedFileId: OFFICIAL_BACKUP_FILE_ID,
    officialFileName: OFFICIAL_BACKUP_FILENAME,
    storage,
    fetchImpl,
    isOnline: options.isOnline ?? (() => true),
    requestAuth: async () => {
      authCalls += 1;
      if (options.requestAuthImpl) {
        const session = await options.requestAuthImpl();
        token = session.accessToken;
        expired = false;
        return session;
      }
      token = `mem-token-secret-${authCalls}`;
      expired = false;
      return {
        accessToken: token,
        grantedAt: Date.now(),
        expiresAt: Date.now() + 3_600_000,
        scope: 'https://www.googleapis.com/auth/drive.file',
      };
    },
    disconnectAuth: async () => {
      token = null;
      expired = false;
    },
    clearAuthSession: () => {
      token = null;
      expired = true;
    },
    getAccessToken: () => (expired ? null : token),
    getAuthSnapshot,
    openPicker: async (opts) => {
      pickerCalls += 1;
      if (options.openPickerImpl) {
        return options.openPickerImpl(opts);
      }
      return {
        fileId: OFFICIAL_BACKUP_FILE_ID,
        fileName: OFFICIAL_BACKUP_FILENAME,
        mimeType: 'application/json',
        linkedAt: '2026-12-11T10:00:00.000Z',
      };
    },
    readLinkedFile: () => linkedFile,
    saveLinkedFile: (meta) => {
      linkedFile = meta;
      savedLinks.push(meta);
    },
    clearLinkedFile: () => {
      linkedFile = null;
    },
  });

  controller.subscribe((snap) => {
    if (stateHistory[stateHistory.length - 1] !== snap.state) {
      stateHistory.push(snap.state);
    }
  });

  return {
    storage,
    engine,
    controller,
    calls,
    savedLinks,
    stateHistory,
    getPickerCalls: () => pickerCalls,
    getAuthCalls: () => authCalls,
    getLinkedFile: () => linkedFile,
    getLocalData: () => localData,
    setMetadataStatus: (s: number) => {
      metadataStatus = s;
    },
    setMediaStatus: (s: number) => {
      mediaStatus = s;
    },
    setRemoteRawText: (t: string) => {
      remoteRawText = t;
    },
    setTokenExpired: () => {
      expired = true;
    },
    assertNoWrites: () => {
      const writes = calls.filter(
        (c) => c.method === 'PATCH' || c.method === 'POST' || c.method === 'PUT' || c.method === 'DELETE'
      );
      assert.equal(writes.length, 0, `Expected 0 write calls, got: ${JSON.stringify(writes)}`);
    },
    assertNoTokenInStorage: () => {
      for (const [k, v] of storage.entries()) {
        assert.equal(
          v.includes('mem-token-secret'),
          false,
          `OAuth token leaked into storage key "${k}"`
        );
      }
    },
  };
}

test('1, 2, 6, 7, 8, 15. OAuth bem-sucedido verifica arquivo vinculado, dispara GET, compara e resulta em SYNCHRONIZED sem PATCH/POST nem ativação silenciosa', async () => {
  const shared = createSampleData(3);
  const remoteRawText = await createRemoteJson(shared, 4);
  const h = createHarness({
    initialLinkedFile: {
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-09T10:00:00.000Z',
    },
    localData: shared,
    remoteRawText,
    defaultAutoSyncEnabled: false,
  });

  // Preferência visual não interfere na comparação
  h.storage.setItem('exam_intel_sidebar_collapsed_v1', 'true');

  const result = await h.controller.connectAndRun();

  assert.equal(result.state, 'SYNCHRONIZED');
  assert.equal(result.headline, SYNCHRONIZED_HEADLINE);
  assert.equal(h.getAuthCalls(), 1);
  assert.equal(h.getPickerCalls(), 0);
  assert.equal(result.remoteRevision, 4);
  assert.ok(result.lastSuccessfulReadAt);
  assert.equal(result.steps.every((s) => s.status === 'done'), true);
  assert.deepEqual(
    h.stateHistory,
    [
      'DISCONNECTED',
      'AUTHENTICATING',
      'AUTHENTICATED',
      'CHECKING_SAVED_FILE',
      'READING_REMOTE_BACKUP',
      'VALIDATING_BACKUP',
      'COMPARING_LOCAL_REMOTE',
      'SYNCHRONIZED',
    ]
  );
  assert.equal(h.engine.getSnapshot().enabled, false);
  assert.ok(h.calls.some((c) => c.method === 'GET' && c.url.includes('fields=')));
  assert.ok(h.calls.some((c) => c.method === 'GET' && c.url.includes('alt=media')));
  h.assertNoWrites();
  h.assertNoTokenInStorage();
  h.controller.dispose();
  h.engine.dispose();
});

test('3 & 4. Sem arquivo vinculado, abre Google Picker automaticamente, salva vínculo e inicia GET → validação → comparação', async () => {
  const shared = createSampleData(2);
  const remoteRawText = await createRemoteJson(shared, 2);
  const h = createHarness({
    initialLinkedFile: null,
    localData: shared,
    remoteRawText,
  });

  const result = await h.controller.connectAndRun();

  assert.equal(h.getPickerCalls(), 1);
  assert.equal(h.savedLinks.length, 1);
  assert.equal(h.savedLinks[0].fileId, OFFICIAL_BACKUP_FILE_ID);
  assert.equal(h.savedLinks[0].fileName, OFFICIAL_BACKUP_FILENAME);
  assert.equal(result.state, 'SYNCHRONIZED');
  assert.ok(h.stateHistory.includes('PICKER_OPEN'));
  assert.ok(h.stateHistory.includes('READING_REMOTE_BACKUP'));
  h.assertNoWrites();
  h.assertNoTokenInStorage();
  h.controller.dispose();
  h.engine.dispose();
});

test('3b. Arquivo vinculado inexistente (HTTP 404) encaminha para Picker sem criar novo arquivo', async () => {
  const shared = createSampleData(1);
  const remoteRawText = await createRemoteJson(shared, 1);
  let pickedOnce = false;
  const h = createHarness({
    initialLinkedFile: {
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-01T00:00:00.000Z',
    },
    localData: shared,
    remoteRawText,
    metadataStatus: 404,
    openPickerImpl: async () => {
      pickedOnce = true;
      h.setMetadataStatus(200);
      return {
        fileId: OFFICIAL_BACKUP_FILE_ID,
        fileName: OFFICIAL_BACKUP_FILENAME,
        linkedAt: '2026-12-11T10:00:00.000Z',
      };
    },
  });

  const result = await h.controller.connectAndRun();

  assert.equal(pickedOnce, true);
  assert.equal(h.getPickerCalls(), 1);
  assert.equal(result.state, 'SYNCHRONIZED');
  h.assertNoWrites();
  h.controller.dispose();
  h.engine.dispose();
});

test('5. Picker cancelado retorna para PICKER_REQUIRED, mantém conta conectada e não entra em loop automático', async () => {
  const h = createHarness({
    initialLinkedFile: null,
    openPickerImpl: async () => {
      throw new GooglePickerError('CANCELLED', 'Seleção cancelada.');
    },
  });

  const result = await h.controller.connectAndRun();

  assert.equal(result.state, 'PICKER_REQUIRED');
  assert.equal(result.pickerCancelled, true);
  assert.equal(result.authSnapshot.connected, true);
  assert.equal(h.getPickerCalls(), 1);
  assert.equal(h.calls.length, 0);
  assert.equal(result.autoPickerAttemptedForSession, true);
  assert.equal(result.steps.find((s) => s.id === 'connect_google')?.status, 'done');
  assert.equal(result.steps.find((s) => s.id === 'locate_backup')?.status, 'attention');
  assert.equal(result.steps.find((s) => s.id === 'read_remote_backup')?.status, 'pending');

  // Nova verificação sem clique explícito no Picker não reabre automaticamente em loop
  const second = await h.controller.readAndValidateLinkedFile({ allowAutoPicker: true });
  assert.equal(second.state, 'PICKER_REQUIRED');
  assert.equal(h.getPickerCalls(), 1);
  h.assertNoWrites();
  h.controller.dispose();
  h.engine.dispose();
});

test('9. Navegador vazio com Drive preenchido encaminha para RECOVERY_REQUIRED e conclui recuperação segura sem PATCH/POST', async () => {
  const remoteData = createSampleData(6, 'edge');
  const remoteRawText = await createRemoteJson(remoteData, 5);
  const h = createHarness({
    initialLinkedFile: {
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-10T10:00:00.000Z',
    },
    localData: createEmptyBackupDataPayload(),
    remoteRawText,
  });

  const flowResult = await h.controller.connectAndRun();
  assert.equal(flowResult.state, 'RECOVERY_REQUIRED');
  assert.equal(flowResult.localRecordsCount, 0);
  assert.equal(flowResult.remoteRecordsCount, 6);
  assert.ok(h.engine.getSnapshot().pendingRecovery);
  h.assertNoWrites();

  const recovered = await h.controller.runSafeRecovery();
  assert.ok(recovered);
  assert.equal(recovered.totalLocalRecordsBefore, 0);
  assert.equal(recovered.totalLocalRecordsAfter, 6);
  assert.equal(recovered.patchExecuted, false);
  assert.equal(recovered.postExecuted, false);
  assert.equal(h.controller.getSnapshot().state, 'SYNCHRONIZED');
  assert.equal(h.controller.getSnapshot().headline, SYNCHRONIZED_HEADLINE);
  assert.equal(h.engine.getSnapshot().enabled, false);
  h.assertNoWrites();
  h.controller.dispose();
  h.engine.dispose();
});

test('10. Divergência entre dados locais e remotos encaminha para CONFLICT_REQUIRES_ACTION sem sobrescrita automática', async () => {
  const localData = createSampleData(2, 'local');
  const remoteData = createSampleData(3, 'remote');
  const remoteRawText = await createRemoteJson(remoteData, 7);
  const h = createHarness({
    initialLinkedFile: {
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-10T10:00:00.000Z',
    },
    localData,
    remoteRawText,
  });

  const result = await h.controller.connectAndRun();
  assert.equal(result.state, 'CONFLICT_REQUIRES_ACTION');
  assert.equal(result.localOnlyPendingUpload, false);
  assert.ok(h.engine.getSnapshot().pendingConflict);
  assert.equal(Object.keys(h.getLocalData().performanceMap).length, 2);
  h.assertNoWrites();
  h.controller.dispose();
  h.engine.dispose();
});

test('11. Hash SHA-256 divergente interrompe o fluxo em ERROR preservando dados locais e remotos', async () => {
  const localData = createSampleData(2, 'safe');
  const remoteRaw = await createRemoteJson(createSampleData(4, 'corrupt'), 3);
  const tampered = JSON.parse(remoteRaw) as Record<string, unknown>;
  tampered.sha256 = '0'.repeat(64);

  const h = createHarness({
    initialLinkedFile: {
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-10T10:00:00.000Z',
    },
    localData,
    remoteRawText: JSON.stringify(tampered),
  });

  const result = await h.controller.connectAndRun();
  assert.equal(result.state, 'ERROR');
  assert.equal(result.error?.code, 'SHA256_MISMATCH');
  assert.equal(result.steps.find((s) => s.id === 'validate_integrity')?.status, 'error');
  assert.equal(result.steps.find((s) => s.id === 'compare_local_remote')?.status, 'pending');
  assert.equal(Object.keys(h.getLocalData().performanceMap).length, 2);
  h.assertNoWrites();
  h.controller.dispose();
  h.engine.dispose();
});

test('12. Token expirado (HTTP 401 e expiração em memória) solicita nova autorização em AUTH_REQUIRED', async () => {
  const h = createHarness({
    initialLinkedFile: {
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-10T10:00:00.000Z',
    },
    metadataStatus: 401,
  });

  const result = await h.controller.connectAndRun();
  assert.equal(result.state, 'AUTH_REQUIRED');
  assert.equal(result.error?.requiresReauth, true);
  assert.equal(result.error?.httpStatus, 401);
  h.assertNoWrites();

  // Simula inicialização com token já expirado em memória
  const hExpired = createHarness({
    initialToken: null,
    expiredSession: true,
  });
  const initSnap = await hExpired.controller.initializeOnAppOpen();
  assert.equal(initSnap.state, 'AUTH_REQUIRED');
  assert.equal(hExpired.calls.length, 0);

  h.controller.dispose();
  h.engine.dispose();
  hExpired.controller.dispose();
  hExpired.engine.dispose();
});

test('13. React StrictMode: chamadas duplicadas (simultâneas e sequenciais) de initializeOnAppOpen não duplicam GET', async () => {
  const shared = createSampleData(2);
  const remoteRawText = await createRemoteJson(shared, 2);
  const h = createHarness({
    initialToken: 'mem-token-secret-active',
    initialLinkedFile: {
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-10T10:00:00.000Z',
    },
    localData: shared,
    remoteRawText,
    metadataDelayMs: 15,
  });

  // Simula dupla montagem concorrente do StrictMode
  const [snapA, snapB] = await Promise.all([
    h.controller.initializeOnAppOpen(),
    h.controller.initializeOnAppOpen(),
  ]);
  // Simula terceira chamada sequencial após conclusão com o mesmo token
  const snapC = await h.controller.initializeOnAppOpen();

  assert.equal(snapA.state, 'SYNCHRONIZED');
  assert.equal(snapB.state, 'SYNCHRONIZED');
  assert.equal(snapC.state, 'SYNCHRONIZED');
  assert.equal(h.calls.length, 2, 'Deve executar exatamente 1 GET de metadados + 1 GET alt=media');
  h.assertNoWrites();
  h.controller.dispose();
  h.engine.dispose();
});

test('14. Reabertura/remontagem da aplicação reutiliza a mesma instância única de syncEngine e flowController', () => {
  resetDriveSyncRuntimeForTest();
  const dataA = createSampleData(1);
  const dataB = createSampleData(2);

  const runtime1 = getOrCreateDriveSyncRuntime({
    getLocalData: () => dataA,
    applyLocalData: () => {},
  });
  const runtime2 = getOrCreateDriveSyncRuntime({
    getLocalData: () => dataB,
    applyLocalData: () => {},
  });

  assert.equal(runtime1, runtime2);
  assert.equal(runtime1.engine, runtime2.engine);
  assert.equal(runtime1.controller, runtime2.controller);

  resetDriveSyncRuntimeForTest();
});

test('15b. Leitura inicial com auto-sync já ativado, dados locais e Drive vazio NÃO dispara PATCH ou POST', async () => {
  const localData = createSampleData(3, 'unsynced');
  const remoteRawText = await createRemoteJson(createEmptyBackupDataPayload(), 1);
  const h = createHarness({
    initialToken: 'mem-token-secret-init',
    initialLinkedFile: {
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-10T10:00:00.000Z',
    },
    localData,
    remoteRawText,
    defaultAutoSyncEnabled: true,
  });

  const snap = await h.controller.initializeOnAppOpen();
  await new Promise((resolve) => setTimeout(resolve, 50));

  assert.equal(snap.state, 'CONFLICT_REQUIRES_ACTION');
  assert.equal(snap.stateLabel, 'Divergência identificada — ação manual necessária');
  assert.equal(snap.headline, 'Divergência identificada — ação manual necessária');
  assert.equal(snap.error, null);
  assert.equal(snap.localOnlyPendingUpload, true);
  assert.equal(h.engine.getSnapshot().enabled, false);
  assert.equal(h.engine.getSnapshot().autoUploadMode, 'manual_only');
  h.assertNoWrites();
  h.controller.dispose();
  h.engine.dispose();
});

test('16. Tratamento individual de erros: OAuth cancelado, File ID inválido, nome incorreto, HTTP 429, JSON inválido e schema incompatível', async () => {
  // OAuth cancelado
  const hCancelAuth = createHarness({
    requestAuthImpl: async () => {
      throw new GoogleAuthError('CANCELLED', 'Popup fechado.');
    },
  });
  const cancelSnap = await hCancelAuth.controller.connectAndRun();
  assert.equal(cancelSnap.state, 'DISCONNECTED');
  assert.equal(cancelSnap.error?.code, 'OAUTH_CANCELLED');
  hCancelAuth.controller.dispose();
  hCancelAuth.engine.dispose();

  // File ID diferente do oficial no Picker
  const hWrongId = createHarness({
    initialLinkedFile: null,
    openPickerImpl: async () => ({
      fileId: 'wrong-file-id-999',
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-11T10:00:00.000Z',
    }),
  });
  const wrongIdSnap = await hWrongId.controller.connectAndRun();
  assert.equal(wrongIdSnap.state, 'ERROR');
  assert.equal(wrongIdSnap.error?.code, 'INVALID_FILE_ID');
  assert.equal(hWrongId.savedLinks.length, 0);
  hWrongId.controller.dispose();
  hWrongId.engine.dispose();

  // Nome incorreto no Picker
  const hWrongName = createHarness({
    initialLinkedFile: null,
    openPickerImpl: async () => ({
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: 'OUTRO_ARQUIVO.json',
      linkedAt: '2026-12-11T10:00:00.000Z',
    }),
  });
  const wrongNameSnap = await hWrongName.controller.connectAndRun();
  assert.equal(wrongNameSnap.state, 'ERROR');
  assert.equal(wrongNameSnap.error?.code, 'INVALID_FILENAME');
  assert.equal(hWrongName.savedLinks.length, 0);
  hWrongName.controller.dispose();
  hWrongName.engine.dispose();

  // HTTP 429 (não abre Picker)
  const h429 = createHarness({
    initialLinkedFile: {
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-10T10:00:00.000Z',
    },
    metadataStatus: 429,
  });
  const snap429 = await h429.controller.connectAndRun();
  assert.equal(snap429.state, 'ERROR');
  assert.equal(snap429.error?.code, 'RATE_LIMITED');
  assert.equal(snap429.error?.httpStatus, 429);
  assert.equal(h429.getPickerCalls(), 0);
  h429.controller.dispose();
  h429.engine.dispose();

  // JSON inválido
  const hBadJson = createHarness({
    initialLinkedFile: {
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-10T10:00:00.000Z',
    },
    remoteRawText: '{json-quebrado',
  });
  const snapBadJson = await hBadJson.controller.connectAndRun();
  assert.equal(snapBadJson.state, 'ERROR');
  assert.equal(snapBadJson.error?.code, 'INVALID_JSON');
  hBadJson.controller.dispose();
  hBadJson.engine.dispose();

  // Schema incompatível
  const hBadSchema = createHarness({
    initialLinkedFile: {
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-10T10:00:00.000Z',
    },
    remoteRawText: JSON.stringify({ app: 'outro-app', schemaVersion: 99, data: {} }),
  });
  const snapBadSchema = await hBadSchema.controller.connectAndRun();
  assert.equal(snapBadSchema.state, 'ERROR');
  assert.equal(snapBadSchema.error?.code, 'INVALID_APP');
  assert.ok(snapBadSchema.compatibilityDiagnostic);
  hBadSchema.assertNoWrites();
  hBadSchema.controller.dispose();
  hBadSchema.engine.dispose();
});

test('17. Divergência 18 local / 0 Drive na inicialização e na releitura GET não dispara PATCH/POST, não marca erro e preserva todos os registros locais', async () => {
  const local18 = createSampleData(18, 'local18');
  const remoteEmptyRaw = await createRemoteJson(createEmptyBackupDataPayload(), 2);
  const h = createHarness({
    initialToken: 'mem-token-secret-18',
    initialLinkedFile: {
      fileId: OFFICIAL_BACKUP_FILE_ID,
      fileName: OFFICIAL_BACKUP_FILENAME,
      linkedAt: '2026-12-10T10:00:00.000Z',
    },
    localData: local18,
    remoteRawText: remoteEmptyRaw,
    defaultAutoSyncEnabled: true,
  });

  // Inicialização automática executa apenas GET
  const initSnap = await h.controller.initializeOnAppOpen();
  assert.equal(initSnap.state, 'CONFLICT_REQUIRES_ACTION');
  assert.equal(initSnap.stateLabel, 'Divergência identificada — ação manual necessária');
  assert.equal(initSnap.headline, 'Divergência identificada — ação manual necessária');
  assert.equal(initSnap.error, null, 'Divergência local × Drive não deve ser tratada como erro');
  assert.equal(initSnap.localRecordsCount, 18);
  assert.equal(initSnap.remoteRecordsCount, 0);
  assert.equal(initSnap.localOnlyPendingUpload, true);
  assert.equal(Object.keys(h.getLocalData().performanceMap).length, 18);
  h.assertNoWrites();

  // Nova leitura GET explícita também não dispara PATCH nem POST
  const rereadSnap = await h.controller.readAndValidateLinkedFile({ allowAutoPicker: false });
  assert.equal(rereadSnap.state, 'CONFLICT_REQUIRES_ACTION');
  assert.equal(rereadSnap.error, null);
  assert.equal(rereadSnap.localRecordsCount, 18);
  assert.equal(rereadSnap.remoteRecordsCount, 0);
  assert.equal(h.calls.some((c) => c.method === 'PATCH'), false);
  assert.equal(h.calls.some((c) => c.method === 'POST'), false);
  assert.equal(Object.keys(h.getLocalData().performanceMap).length, 18);

  h.controller.dispose();
  h.engine.dispose();
});

