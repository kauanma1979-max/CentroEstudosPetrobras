import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GOOGLE_DRIVE_CONFIG,
  OFFICIAL_BACKUP_FILENAME,
  OFFICIAL_DRIVE_SCOPE,
  getMissingDriveConfigFields,
  hasCompleteDriveConfig,
  hasGoogleOAuthConfig,
  hasGooglePickerConfig,
} from './driveConfig';
import {
  clearInMemoryAuthSession,
  disconnectGoogleDrive,
  getAccessTokenRemainingSeconds,
  getActiveAccessToken,
  getAuthStateSnapshot,
  hasGrantedDriveScope,
  isAccessTokenValid,
  requestGoogleDriveAuthorization,
  setInMemoryAuthSessionForTest,
} from './googleAuth';
import {
  GooglePickerError,
  openOfficialBackupPicker,
  validateSelectedJsonBackupFile,
  validateSelectedOfficialFile,
} from './googlePicker';
import {
  DriveApiError,
  executeAuthorizedEmptyLegacyRegularization,
  executeSafeBackupRenameAndVerify,
  inspectBackupCandidateForRename,
  readOfficialBackupFromDrive,
  type FetchLike,
} from './driveApi';
import {
  AUTHORIZED_EMPTY_LEGACY_FILE_ID,
  BackupValidationError,
  auditLocalVsDriveBackup,
  buildRegularizedEmptyLegacyBackupJson,
  canonicalJsonStringify,
  computeBackupDataSha256,
  createInitialDriveOperationState,
  diagnoseIncompatibleBackup,
  inspectLocalProgressStorage,
  resolveBackupSyncStageCopy,
  validateAndSummarizeBackup,
} from './backupService';
import type { BackupDataPayload } from './types';

function makeValidBackupData(): BackupDataPayload {
  return {
    customQuestions: [],
    performanceMap: {
      'ANSA 2026::96': {
        status: 'acerto',
        minhaResposta: 'CERTO',
        gabarito: 'CERTO',
        updatedAt: '2026-12-10T10:00:00.000Z',
      },
    },
    studentAttempts: [
      {
        id: 'att-1',
        questionId: 'ANSA 2026::96',
        minhaResposta: 'CERTO',
        gabarito: 'CERTO',
        status: 'acerto',
        confianca: 'alta',
        dificuldade: 'media',
        revisaoNecessaria: false,
        answeredAt: '2026-12-10T10:00:00.000Z',
      },
    ],
    reasoningOverrides: {
      'ANSA 2026::96': 'aplicacao',
    },
    studiesMap: {},
    simuladoAttempts: [],
    cesgranrio14StudyMap: {
      21: {
        status: 'dominada',
        difficult: false,
        favorite: true,
        note: 'Revisar NPSH.',
        opened: true,
        updatedAt: '2026-12-10T10:00:00.000Z',
      },
    },
  };
}

const EMPTY_CONFIG = {
  clientId: '',
  pickerApiKey: '',
  projectNumber: '',
  driveScope: OFFICIAL_DRIVE_SCOPE,
  officialFileName: OFFICIAL_BACKUP_FILENAME,
};

test('driveConfig enforces official filename, drive.file scope, and validates configured credentials', () => {
  assert.equal(OFFICIAL_BACKUP_FILENAME, 'CENTRAL_DE_PROVAS_BACKUP.json');
  assert.equal(OFFICIAL_DRIVE_SCOPE, 'https://www.googleapis.com/auth/drive.file');

  assert.equal(hasGoogleOAuthConfig(EMPTY_CONFIG), false);
  assert.equal(hasGooglePickerConfig(EMPTY_CONFIG), false);
  assert.equal(hasCompleteDriveConfig(EMPTY_CONFIG), false);
  assert.equal(getMissingDriveConfigFields(EMPTY_CONFIG).length, 3);

  assert.equal(hasGoogleOAuthConfig(GOOGLE_DRIVE_CONFIG), true);
  assert.equal(hasGooglePickerConfig(GOOGLE_DRIVE_CONFIG), true);
  assert.equal(hasCompleteDriveConfig(GOOGLE_DRIVE_CONFIG), true);
  assert.deepEqual(getMissingDriveConfigFields(GOOGLE_DRIVE_CONFIG), []);
  assert.ok(
    GOOGLE_DRIVE_CONFIG.clientId.startsWith(`${GOOGLE_DRIVE_CONFIG.projectNumber}-`)
  );
});

test('googleAuth keeps tokens strictly in memory, checks expiration, and refuses unconfigured authorization', async () => {
  clearInMemoryAuthSession();

  assert.equal(getAuthStateSnapshot(1000, EMPTY_CONFIG).status, 'unconfigured');
  assert.equal(getAuthStateSnapshot(1000, GOOGLE_DRIVE_CONFIG).status, 'disconnected');

  await assert.rejects(
    () => requestGoogleDriveAuthorization({ config: EMPTY_CONFIG }),
    (err: unknown) => (err as { code?: string }).code === 'UNCONFIGURED'
  );

  const now = 1_700_000_000_000;
  setInMemoryAuthSessionForTest({
    accessToken: 'mem-token-abc',
    grantedAt: now,
    expiresAt: now + 3600_000,
    scope: OFFICIAL_DRIVE_SCOPE,
  });

  assert.equal(getActiveAccessToken(now + 1000), 'mem-token-abc');
  assert.equal(
    isAccessTokenValid(
      {
        accessToken: 'mem-token-abc',
        grantedAt: now,
        expiresAt: now + 3600_000,
        scope: OFFICIAL_DRIVE_SCOPE,
      },
      now + 1000
    ),
    true
  );
  assert.equal(
    getAccessTokenRemainingSeconds(
      {
        accessToken: 'mem-token-abc',
        grantedAt: now,
        expiresAt: now + 120_000,
        scope: OFFICIAL_DRIVE_SCOPE,
      },
      now
    ),
    120
  );

  // Within safety buffer (< 60s), token is treated as expired
  assert.equal(getActiveAccessToken(now + 3560_000), null);
  assert.equal(getAuthStateSnapshot(now + 3560_000, GOOGLE_DRIVE_CONFIG).status, 'expired');

  assert.equal(hasGrantedDriveScope(OFFICIAL_DRIVE_SCOPE), true);
  assert.equal(hasGrantedDriveScope('https://www.googleapis.com/auth/userinfo.email'), false);

  await disconnectGoogleDrive(false);
  assert.equal(getActiveAccessToken(now + 1000), null);
  assert.equal(getAuthStateSnapshot(now + 1000, GOOGLE_DRIVE_CONFIG).status, 'disconnected');
});

test('googlePicker accepts exact CENTRAL_DE_PROVAS_BACKUP.json and rejects any different filename', () => {
  const accepted = validateSelectedOfficialFile({
    id: 'drive-file-123',
    name: 'CENTRAL_DE_PROVAS_BACKUP.json',
    mimeType: 'application/json',
  });
  assert.equal(accepted.fileId, 'drive-file-123');
  assert.equal(accepted.fileName, 'CENTRAL_DE_PROVAS_BACKUP.json');

  assert.throws(
    () =>
      validateSelectedOfficialFile({
        id: 'drive-file-999',
        name: 'outro_arquivo.json',
      }),
    (err: unknown) => (err as { code?: string }).code === 'INVALID_FILENAME'
  );

  assert.throws(
    () =>
      validateSelectedOfficialFile({
        id: 'drive-file-999',
        name: 'CENTRAL_DE_PROVAS_BACKUP (1).json',
      }),
    (err: unknown) => (err as { code?: string }).code === 'INVALID_FILENAME'
  );

  assert.throws(
    () => validateSelectedOfficialFile(null),
    (err: unknown) => (err as { code?: string }).code === 'INVALID_SELECTION'
  );
});

test('openOfficialBackupPicker configures PickerBuilder with setOrigin, setSize, handles error, timeout cleanup, and cross-origin iframe block', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const recorded: {
    viewId?: string;
    includeFolders?: boolean;
    selectFolderEnabled?: boolean;
    query?: string;
    token?: string;
    developerKey?: string;
    appId?: string;
    origin?: string;
    size?: { width: number; height: number };
    shown?: boolean;
    hiddenOnCleanup?: boolean;
    disposedOnCleanup?: boolean;
  } = {};

  let callbackFn: ((data: Record<string, unknown>) => void) | null = null;
  let nextAction: 'picked' | 'error' | 'hang' = 'picked';

  class FakeDocsView {
    constructor(viewId?: string) {
      recorded.viewId = viewId;
    }
    setIncludeFolders(include: boolean) {
      recorded.includeFolders = include;
      return this;
    }
    setSelectFolderEnabled(enable: boolean) {
      recorded.selectFolderEnabled = enable;
      return this;
    }
    setQuery(query: string) {
      recorded.query = query;
      return this;
    }
  }

  class FakePickerBuilder {
    addView() {
      return this;
    }
    setOAuthToken(token: string) {
      recorded.token = token;
      return this;
    }
    setDeveloperKey(apiKey: string) {
      recorded.developerKey = apiKey;
      return this;
    }
    setAppId(appId: string) {
      recorded.appId = appId;
      return this;
    }
    setOrigin(origin: string) {
      recorded.origin = origin;
      return this;
    }
    setSize(width: number, height: number) {
      recorded.size = { width, height };
      return this;
    }
    setTitle() {
      return this;
    }
    setCallback(cb: (data: Record<string, unknown>) => void) {
      callbackFn = cb;
      return this;
    }
    build() {
      return {
        setVisible(visible: boolean) {
          if (visible) {
            recorded.shown = true;
            if (nextAction === 'picked') {
              callbackFn?.({ action: 'loaded' });
              callbackFn?.({
                action: 'picked',
                docs: [
                  {
                    id: 'drive-file-official-id',
                    name: OFFICIAL_BACKUP_FILENAME,
                    mimeType: 'application/json',
                  },
                ],
              });
            } else if (nextAction === 'error') {
              callbackFn?.({ action: 'error' });
            }
          } else {
            recorded.hiddenOnCleanup = true;
          }
        },
        dispose() {
          recorded.disposedOnCleanup = true;
        },
      };
    }
  }

  const standaloneSelf = { id: 'self' };
  const baseMockWindow = {
    self: standaloneSelf as unknown,
    top: standaloneSelf as unknown,
    innerWidth: 1280,
    innerHeight: 800,
    location: {
      protocol: 'http:',
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
    } as Record<string, unknown>,
    google: {
      picker: {
        ViewId: { DOCS: 'all' },
        Action: { PICKED: 'picked', CANCEL: 'cancel', LOADED: 'loaded', ERROR: 'error' },
        Response: { ACTION: 'action', DOCUMENTS: 'docs' },
        Document: { ID: 'id', NAME: 'name', MIME_TYPE: 'mimeType' },
        DocsView: FakeDocsView,
        PickerBuilder: FakePickerBuilder,
      },
    },
  };
  (globalThis as { window?: unknown }).window = baseMockWindow;

  try {
    const selected = await openOfficialBackupPicker({
      accessToken: 'oauth-token-123',
    });

    assert.equal(selected.fileId, 'drive-file-official-id');
    assert.equal(selected.fileName, OFFICIAL_BACKUP_FILENAME);
    assert.equal(recorded.viewId, 'all');
    assert.equal(recorded.includeFolders, true);
    assert.equal(recorded.selectFolderEnabled, false);
    assert.equal(recorded.query, OFFICIAL_BACKUP_FILENAME);
    assert.equal(recorded.token, 'oauth-token-123');
    assert.equal(recorded.developerKey, GOOGLE_DRIVE_CONFIG.pickerApiKey);
    assert.equal(recorded.appId, GOOGLE_DRIVE_CONFIG.projectNumber);
    assert.equal(recorded.origin, 'http://localhost:3000');
    assert.deepEqual(recorded.size, { width: 980, height: 620 });
    assert.equal(recorded.shown, true);
    assert.equal(recorded.hiddenOnCleanup, true);
    assert.equal(recorded.disposedOnCleanup, true);

    nextAction = 'error';
    await assert.rejects(
      () => openOfficialBackupPicker({ accessToken: 'oauth-token-123' }),
      (err: unknown) =>
        err instanceof GooglePickerError &&
        err.code === 'PICKER_RUNTIME_ERROR' &&
        err.stage.length > 0 &&
        err.technicalMessage.length > 0
    );

    // Silent iframe block (never emits Action.LOADED) cleans up overlay and rejects cleanly
    nextAction = 'hang';
    recorded.hiddenOnCleanup = false;
    recorded.disposedOnCleanup = false;
    await assert.rejects(
      () =>
        openOfficialBackupPicker({
          accessToken: 'oauth-token-123',
          modalLoadTimeoutMs: 25,
        }),
      (err: unknown) =>
        err instanceof GooglePickerError && err.code === 'PICKER_LOAD_TIMEOUT'
    );
    assert.equal(recorded.hiddenOnCleanup, true);
    assert.equal(recorded.disposedOnCleanup, true);

    // Nested cross-origin iframe (AI Studio Preview) fails cleanly before mounting white overlay
    recorded.shown = false;
    (globalThis as { window?: unknown }).window = {
      ...baseMockWindow,
      self: { id: 'preview-frame' },
      top: { id: 'aistudio-top' },
      location: {
        protocol: 'https:',
        host: 'ais-dev-example.run.app',
        origin: 'https://ais-dev-example.run.app',
        ancestorOrigins: ['https://aistudio.google.com'],
      },
    };
    await assert.rejects(
      () => openOfficialBackupPicker({ accessToken: 'oauth-token-123' }),
      (err: unknown) =>
        err instanceof GooglePickerError &&
        err.code === 'IFRAME_BLOCKED' &&
        err.stage.includes('iframe')
    );
    assert.equal(recorded.shown, false);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('driveApi reads metadata and JSON via GET only and handles auth, permission, not-found, and network failures', async () => {
  const data = makeValidBackupData();
  const sha256 = await computeBackupDataSha256(data);
  const jsonText = JSON.stringify({
    app: 'central-de-provas',
    schemaVersion: 1,
    revision: 3,
    updatedAt: '2026-12-10T10:05:00.000Z',
    installationId: 'inst-1',
    sha256,
    data,
  });

  const methodsUsed: string[] = [];
  const okFetch: FetchLike = async (url, init) => {
    methodsUsed.push(init?.method ?? 'GET');
    if (url.includes('alt=media')) {
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => JSON.parse(jsonText),
        text: async () => jsonText,
      };
    }
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        id: 'file-1',
        name: 'CENTRAL_DE_PROVAS_BACKUP.json',
        mimeType: 'application/json',
        size: String(jsonText.length),
        modifiedTime: '2026-12-10T10:05:00.000Z',
        trashed: false,
      }),
      text: async () => '',
    };
  };

  const res = await readOfficialBackupFromDrive('file-1', 'token-xyz', {
    fetchImpl: okFetch,
  });
  assert.deepEqual(methodsUsed, ['GET', 'GET']);
  assert.equal(res.metadata.name, 'CENTRAL_DE_PROVAS_BACKUP.json');

  // 401 token expired
  await assert.rejects(
    () =>
      readOfficialBackupFromDrive('file-1', 'expired-token', {
        fetchImpl: async () => ({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          json: async () => ({}),
          text: async () => '',
        }),
      }),
    (err: unknown) => err instanceof DriveApiError && err.code === 'AUTH_EXPIRED'
  );

  // 403 permission denied
  await assert.rejects(
    () =>
      readOfficialBackupFromDrive('file-1', 'token-xyz', {
        fetchImpl: async () => ({
          ok: false,
          status: 403,
          statusText: 'Forbidden',
          json: async () => ({}),
          text: async () => '',
        }),
      }),
    (err: unknown) => err instanceof DriveApiError && err.code === 'PERMISSION_DENIED'
  );

  // 404 not found
  await assert.rejects(
    () =>
      readOfficialBackupFromDrive('missing-id', 'token-xyz', {
        fetchImpl: async () => ({
          ok: false,
          status: 404,
          statusText: 'Not Found',
          json: async () => ({}),
          text: async () => '',
        }),
      }),
    (err: unknown) => err instanceof DriveApiError && err.code === 'NOT_FOUND'
  );

  // Network error
  await assert.rejects(
    () =>
      readOfficialBackupFromDrive('file-1', 'token-xyz', {
        fetchImpl: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    (err: unknown) => err instanceof DriveApiError && err.code === 'NETWORK_ERROR'
  );
});

test('backupService validates envelope, canonical SHA-256, and summarizes all 7 collections', async () => {
  const data = makeValidBackupData();
  // Verify canonicalization order independence
  assert.equal(
    canonicalJsonStringify({ b: 2, a: { z: 1, m: 3 } }),
    canonicalJsonStringify({ a: { m: 3, z: 1 }, b: 2 })
  );

  const sha256 = await computeBackupDataSha256(data);
  const envelope = {
    app: 'central-de-provas',
    schemaVersion: 1,
    revision: 4,
    updatedAt: '2026-12-10T10:15:00.000Z',
    installationId: 'inst-test',
    sha256,
    data,
  };

  const result = await validateAndSummarizeBackup({
    fileId: 'file-1',
    fileName: OFFICIAL_BACKUP_FILENAME,
    rawJsonText: JSON.stringify(envelope),
  });

  assert.equal(result.valid, true);
  assert.equal(result.sha256Status, 'verified');
  assert.equal(result.summary.customQuestionsCount, 0);
  assert.equal(result.summary.performanceEntriesCount, 1);
  assert.equal(result.summary.studentAttemptsCount, 1);
  assert.equal(result.summary.reasoningOverridesCount, 1);
  assert.equal(result.summary.distractorStudiesCount, 0);
  assert.equal(result.summary.simuladoAttemptsCount, 0);
  assert.equal(result.summary.cesgranrio14StudyEntriesCount, 1);
  assert.equal(result.summary.totalItemsCount, 4);

  // Mismatched SHA-256 fails strictly
  await assert.rejects(
    () =>
      validateAndSummarizeBackup({
        fileId: 'file-1',
        fileName: OFFICIAL_BACKUP_FILENAME,
        parsedJson: { ...envelope, sha256: '0'.repeat(64) },
      }),
    (err: unknown) =>
      err instanceof BackupValidationError && err.code === 'SHA256_MISMATCH'
  );

  // Missing one of the 7 required structures fails strictly
  const incompleteData = { ...data } as Record<string, unknown>;
  delete incompleteData.cesgranrio14StudyMap;
  await assert.rejects(
    () =>
      validateAndSummarizeBackup({
        fileId: 'file-1',
        fileName: OFFICIAL_BACKUP_FILENAME,
        parsedJson: { ...envelope, sha256: undefined, data: incompleteData },
      }),
    (err: unknown) =>
      err instanceof BackupValidationError &&
      err.code === 'MISSING_DATA_STRUCTURE'
  );
});

test('validateSelectedJsonBackupFile accepts legacy .json backups and rejects folders or non-json files', () => {
  const accepted = validateSelectedJsonBackupFile({
    id: 'legacy-id-1',
    name: 'backup_central_antigo.json',
    mimeType: 'application/json',
  });
  assert.equal(accepted.fileId, 'legacy-id-1');
  assert.equal(accepted.fileName, 'backup_central_antigo.json');

  assert.throws(
    () =>
      validateSelectedJsonBackupFile({
        id: 'folder-1',
        name: 'Meus Backups',
        mimeType: 'application/vnd.google-apps.folder',
      }),
    (err: unknown) =>
      err instanceof GooglePickerError && err.code === 'INVALID_SELECTION'
  );

  assert.throws(
    () =>
      validateSelectedJsonBackupFile({
        id: 'doc-1',
        name: 'resumo.pdf',
        mimeType: 'application/pdf',
      }),
    (err: unknown) =>
      err instanceof GooglePickerError && err.code === 'INVALID_FILENAME'
  );
});

test('inspectBackupCandidateForRename and executeSafeBackupRenameAndVerify preserve File ID and JSON content with metadata-only PATCH', async () => {
  const data = makeValidBackupData();
  const sha256 = await computeBackupDataSha256(data);
  const originalJsonText = JSON.stringify({
    app: 'central-de-provas',
    schemaVersion: 1,
    revision: 7,
    updatedAt: '2026-12-10T10:05:00.000Z',
    installationId: 'inst-legacy',
    sha256,
    data,
  });

  let remoteName = 'backup_petrobras_antigo.json';
  const calls: Array<{ method: string; url: string; body?: string }> = [];

  const mockFetch: FetchLike = async (url, init) => {
    const method = init?.method ?? 'GET';
    const bodyText = typeof init?.body === 'string' ? init.body : undefined;
    calls.push({ method, url, body: bodyText });

    if (method === 'PATCH' && url.includes('/drive/v3/files/legacy-file-777')) {
      const parsedBody = JSON.parse(bodyText ?? '{}') as Record<string, unknown>;
      assert.deepEqual(Object.keys(parsedBody), ['name']);
      remoteName = String(parsedBody.name ?? '');
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          id: 'legacy-file-777',
          name: remoteName,
          mimeType: 'application/json',
          size: String(originalJsonText.length),
          modifiedTime: '2026-12-10T12:25:00.000Z',
          trashed: false,
        }),
        text: async () => '',
      };
    }

    if (url.includes('?q=')) {
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          files:
            remoteName === OFFICIAL_BACKUP_FILENAME
              ? [
                  {
                    id: 'legacy-file-777',
                    name: OFFICIAL_BACKUP_FILENAME,
                    mimeType: 'application/json',
                    size: String(originalJsonText.length),
                    modifiedTime: '2026-12-10T12:25:00.000Z',
                    trashed: false,
                  },
                ]
              : [],
        }),
        text: async () => '',
      };
    }

    if (url.includes('alt=media')) {
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => JSON.parse(originalJsonText),
        text: async () => originalJsonText,
      };
    }

    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        id: 'legacy-file-777',
        name: remoteName,
        mimeType: 'application/json',
        size: String(originalJsonText.length),
        modifiedTime: '2026-12-10T12:00:00.000Z',
        trashed: false,
      }),
      text: async () => '',
    };
  };

  // Step 1: Inspection is strictly read-only (GET only)
  const candidate = await inspectBackupCandidateForRename(
    'legacy-file-777',
    'token-xyz',
    { fetchImpl: mockFetch }
  );
  assert.equal(candidate.metadata.id, 'legacy-file-777');
  assert.equal(candidate.metadata.name, 'backup_petrobras_antigo.json');
  assert.equal(candidate.alreadyOfficialName, false);
  assert.equal(candidate.existingOfficialMatches.length, 0);
  assert.equal(candidate.validationSummary?.totalItemsCount, 4);
  assert.ok(calls.every((c) => c.method === 'GET'));

  // Step 2: Explicit rename executes ONLY 1 metadata-only PATCH and verifies via subsequent GETs
  calls.length = 0;
  const result = await executeSafeBackupRenameAndVerify(candidate, 'token-xyz', {
    fetchImpl: mockFetch,
  });

  assert.equal(result.oldName, 'backup_petrobras_antigo.json');
  assert.equal(result.newName, OFFICIAL_BACKUP_FILENAME);
  assert.equal(result.fileIdBefore, 'legacy-file-777');
  assert.equal(result.fileIdAfter, 'legacy-file-777');
  assert.equal(result.contentIdentical, true);
  assert.equal(result.beforeRawSha256, result.afterRawSha256);
  assert.equal(result.afterValidation?.summary.totalItemsCount, 4);

  const patchCalls = calls.filter((c) => c.method === 'PATCH');
  assert.equal(patchCalls.length, 1);
  assert.equal(
    patchCalls[0]?.body,
    JSON.stringify({ name: OFFICIAL_BACKUP_FILENAME })
  );
  assert.deepEqual(
    calls.map((c) => c.method),
    ['PATCH', 'GET', 'GET']
  );

  // Step 3: Integrity mismatch after PATCH fails strictly
  const tamperedFetch: FetchLike = async (url, init) => {
    if ((init?.method ?? 'GET') === 'GET' && url.includes('alt=media')) {
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({}),
        text: async () => '{"corrupted":true}',
      };
    }
    return mockFetch(url, init);
  };
  await assert.rejects(
    () =>
      executeSafeBackupRenameAndVerify(candidate, 'token-xyz', {
        fetchImpl: tamperedFetch,
      }),
    (err: unknown) =>
      err instanceof DriveApiError && err.code === 'INTEGRITY_MISMATCH'
  );
});

test('App.tsx local Backup JSON export uses OFFICIAL_BACKUP_FILENAME instead of legacy central-provas-backup name', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const appPath = path.resolve(process.cwd(), 'src/App.tsx');
  const appSource = await fs.readFile(appPath, 'utf8');

  assert.equal(appSource.includes('central-provas-backup-'), false);
  assert.equal(appSource.includes('a.download = OFFICIAL_BACKUP_FILENAME;'), true);
});

test('diagnoseIncompatibleBackup inspects Drive v1 envelope with empty app ID without mutating data', async () => {
  const data = makeValidBackupData();
  const sha = await computeBackupDataSha256(data);
  const envelope = {
    app: '',
    schemaVersion: 1,
    revision: 5,
    updatedAt: '2026-12-10T10:30:00.000Z',
    installationId: 'inst-old',
    sha256: sha,
    extraNote: 'preservar-isto',
    data,
  };
  const rawJsonText = JSON.stringify(envelope);

  const diag = await diagnoseIncompatibleBackup({
    fileId: 'drive-file-empty-app',
    fileName: OFFICIAL_BACKUP_FILENAME,
    rawJsonText,
    parsedJson: envelope,
    errorCode: 'INVALID_APP',
    errorMessage: 'Identificador de aplicação inválido (""). Esperado: "central-de-provas".',
  });

  assert.equal(diag.detectedFormat, 'drive-v1-incomplete');
  assert.equal(diag.envelopeFields.app.present, true);
  assert.equal(diag.envelopeFields.app.value, '');
  assert.equal(diag.envelopeFields.schemaVersion.value, 1);
  assert.equal(diag.envelopeFields.revision.value, 5);
  assert.equal(diag.totalRecognizedRecords, 4);
  assert.equal(diag.structures.every((s) => s.compatible), true);
  assert.equal(diag.sha256Procedure.computedDataSha256, sha);
  assert.equal(diag.migrationProposal.canPreserveAllExistingData, true);
  assert.ok(
    diag.migrationProposal.proposedPatches.some(
      (p) => p.field === 'app' && p.valuePreview === '"central-de-provas"'
    )
  );
  assert.ok(
    diag.migrationProposal.preservedUnknownFields.includes('(raiz).extraNote')
  );
  assert.ok(diag.plainTextReport.includes('1. IDENTIFICADOR ENCONTRADO NO ARQUIVO'));
  assert.ok(diag.plainTextReport.includes('7. CONFIRMAÇÃO DE PROTEÇÃO DOS DADOS'));
});

test('diagnoseIncompatibleBackup identifies legacy local backup format and counts present vs missing structures', async () => {
  const baseData = makeValidBackupData();
  const legacyExport = {
    schema: 'central-inteligencia-provas-backup',
    version: 1,
    exportedAt: '2026-12-09T20:00:00.000Z',
    counts: {
      customQuestions: 0,
      performanceEntries: 1,
      studentAttempts: 1,
      reasoningOverrides: 1,
      distractorStudies: 0,
    },
    data: {
      customQuestions: baseData.customQuestions,
      performanceMap: baseData.performanceMap,
      studentAttempts: baseData.studentAttempts,
      reasoningOverrides: baseData.reasoningOverrides,
      studiesMap: baseData.studiesMap,
      legacyExtraField: { keepMe: true },
    },
  };

  const diag = await diagnoseIncompatibleBackup({
    fileId: 'drive-file-legacy-export',
    fileName: OFFICIAL_BACKUP_FILENAME,
    rawJsonText: JSON.stringify(legacyExport),
    parsedJson: legacyExport,
    errorCode: 'INVALID_APP',
    errorMessage: 'Identificador de aplicação inválido (""). Esperado: "central-de-provas".',
  });

  assert.equal(diag.detectedFormat, 'legacy-local-export');
  assert.equal(diag.envelopeFields.app.present, false);
  assert.equal(
    diag.envelopeFields.schema.value,
    'central-inteligencia-provas-backup'
  );
  assert.equal(diag.envelopeFields.version.value, 1);
  assert.equal(diag.totalRecognizedRecords, 3);

  const byKey = Object.fromEntries(diag.structures.map((s) => [s.key, s]));
  assert.equal(byKey.performanceMap?.count, 1);
  assert.equal(byKey.studentAttempts?.count, 1);
  assert.equal(byKey.reasoningOverrides?.count, 1);
  assert.equal(byKey.simuladoAttempts?.present, false);
  assert.equal(byKey.cesgranrio14StudyMap?.present, false);

  assert.ok(
    diag.migrationProposal.preservedUnknownFields.includes('data.legacyExtraField')
  );
  assert.ok(
    diag.migrationProposal.preservedUnknownFields.includes('(raiz).schema')
  );
  assert.equal(diag.sha256Procedure.computedDataSha256, null);
});

test('inspectLocalProgressStorage inspects only the 7 progress keys and excludes sidebar preference', () => {
  const accessedKeys: string[] = [];
  const dataStore: Record<string, string> = {
    exam_intel_sidebar_collapsed_v1: 'true',
    exam_intel_custom_questions_v1: '[]',
    exam_intel_performance_v1: JSON.stringify({
      'ANSA 2026::96': { status: 'acerto', minhaResposta: 'CERTO', gabarito: 'CERTO', updatedAt: '2026-12-10T10:00:00Z' },
    }),
    exam_intel_student_attempts_v1: JSON.stringify([
      { id: 'att-1', questionId: 'ANSA 2026::96', status: 'acerto', timestamp: '2026-12-10T10:00:00Z' },
      { id: 'att-2', questionId: 'ANSA 2026::97', status: 'erro', timestamp: '2026-12-10T10:05:00Z' },
    ]),
    exam_intel_reasoning_overrides_v1: '{invalid-json',
    // exam_intel_distractor_studies_v1 intentionally absent
    exam_intel_simulados_attempts_v1: '[]',
    exam_intel_cesgranrio14_study_v1: JSON.stringify({
      21: { status: 'em_estudo', difficult: false, favorite: true, note: '', opened: true, updatedAt: '2026-12-10T10:00:00Z' },
    }),
  };

  const mockStorage = {
    getItem(key: string): string | null {
      accessedKeys.push(key);
      return key in dataStore ? dataStore[key] : null;
    },
  };

  const audit = inspectLocalProgressStorage({ storage: mockStorage });
  assert.equal(accessedKeys.includes('exam_intel_sidebar_collapsed_v1'), false);
  assert.deepEqual(audit.excludedKeys, ['exam_intel_sidebar_collapsed_v1']);
  assert.equal(audit.existingKeyCount, 6);
  assert.equal(audit.totalRecords, 4);

  const byKey = Object.fromEntries(audit.rows.map((r) => [r.key, r]));
  assert.equal(byKey.customQuestions?.state, 'vazia');
  assert.equal(byKey.performanceMap?.state, 'preenchida');
  assert.equal(byKey.performanceMap?.count, 1);
  assert.equal(byKey.studentAttempts?.count, 2);
  assert.equal(byKey.reasoningOverrides?.state, 'invalida');
  assert.equal(byKey.studiesMap?.state, 'ausente');
  assert.equal(byKey.simuladoAttempts?.state, 'vazia');
  assert.equal(byKey.cesgranrio14StudyMap?.state, 'preenchida');
  assert.equal(byKey.cesgranrio14StudyMap?.count, 1);
});

test('auditLocalVsDriveBackup compares populated localStorage against empty legacy Drive file and detects bidirectional diffs', () => {
  const localData = makeValidBackupData();
  const mockStorage = {
    getItem(key: string): string | null {
      const map: Record<string, string> = {
        exam_intel_custom_questions_v1: JSON.stringify(localData.customQuestions),
        exam_intel_performance_v1: JSON.stringify(localData.performanceMap),
        exam_intel_student_attempts_v1: JSON.stringify(localData.studentAttempts),
        exam_intel_reasoning_overrides_v1: JSON.stringify(localData.reasoningOverrides),
        exam_intel_distractor_studies_v1: JSON.stringify(localData.studiesMap),
        exam_intel_simulados_attempts_v1: JSON.stringify(localData.simuladoAttempts),
        exam_intel_cesgranrio14_study_v1: JSON.stringify(localData.cesgranrio14StudyMap),
      };
      return map[key] ?? null;
    },
  };

  // Case A: Remote is empty legacy export (0 records in 5 structures, 2 structures absent)
  const emptyLegacyRemote = {
    schema: 'central-inteligencia-provas-backup',
    version: 1,
    exportedAt: '2026-12-09T20:00:00.000Z',
    data: {
      customQuestions: [],
      performanceMap: {},
      studentAttempts: [],
      reasoningOverrides: {},
      studiesMap: {},
    },
  };

  const reportA = auditLocalVsDriveBackup({
    fileId: '1ZrCTqWiNpExsBuCtIPnqztZlwRDnKLlK',
    fileName: OFFICIAL_BACKUP_FILENAME,
    remoteModifiedTime: '2026-12-10T09:00:00.000Z',
    remoteRawText: JSON.stringify(emptyLegacyRemote),
    remoteParsedJson: emptyLegacyRemote,
    storage: mockStorage,
  });

  assert.equal(reportA.existingLocalStorageKeyCount, 7);
  assert.equal(reportA.totalLocalRecords, 4);
  assert.equal(reportA.totalRemoteRecords, 0);
  assert.equal(reportA.hasLocalDataToPreserve, true);
  assert.equal(reportA.remoteIsEmpty, true);
  assert.equal(reportA.remoteIsIncomplete, true);

  const byKeyA = Object.fromEntries(reportA.rows.map((r) => [r.key, r]));
  assert.equal(byKeyA.performanceMap?.hasLocalOnlyData, true);
  assert.equal(byKeyA.performanceMap?.hasRemoteOnlyData, false);
  assert.equal(byKeyA.simuladoAttempts?.remoteState, 'ausente');
  assert.equal(byKeyA.cesgranrio14StudyMap?.remoteState, 'ausente');
  assert.ok(reportA.plainTextReport.includes('1ZrCTqWiNpExsBuCtIPnqztZlwRDnKLlK'));
  assert.ok(reportA.plainTextReport.includes('NÃO restaure o arquivo do Drive'));

  // Case B: Bidirectional diff (remote has an extra performanceMap entry)
  const remoteWithExtra = {
    app: 'central-de-provas',
    schemaVersion: 1,
    data: {
      ...localData,
      performanceMap: {
        ...localData.performanceMap,
        'PETROBRAS 2023.1::10': {
          status: 'erro',
          minhaResposta: 'B',
          gabarito: 'C',
          updatedAt: '2026-12-10T10:15:00.000Z',
        },
      },
      studentAttempts: [],
    },
  };

  const reportB = auditLocalVsDriveBackup({
    fileId: '1ZrCTqWiNpExsBuCtIPnqztZlwRDnKLlK',
    fileName: OFFICIAL_BACKUP_FILENAME,
    remoteModifiedTime: '2026-12-10T10:20:00.000Z',
    remoteRawText: JSON.stringify(remoteWithExtra),
    remoteParsedJson: remoteWithExtra,
    storage: mockStorage,
  });

  const byKeyB = Object.fromEntries(reportB.rows.map((r) => [r.key, r]));
  assert.equal(byKeyB.performanceMap?.hasRemoteOnlyData, true);
  assert.equal(byKeyB.performanceMap?.remoteOnlyCount, 1);
  assert.equal(byKeyB.studentAttempts?.hasLocalOnlyData, true);
  assert.equal(byKeyB.studentAttempts?.localOnlyCount, 1);
});

test('buildRegularizedEmptyLegacyBackupJson rejects non-empty legacy backups and preserves schema, counts, and studiesMap', async () => {
  const nonEmptyLegacy = {
    schema: 'central-inteligencia-provas-backup',
    version: 1,
    exportedAt: '2026-12-09T20:00:00.000Z',
    counts: {
      customQuestions: 0,
      performanceEntries: 1,
      studentAttempts: 0,
      reasoningOverrides: 0,
      distractorStudies: 0,
    },
    data: {
      customQuestions: [],
      performanceMap: {
        'ANSA 2026::96': {
          status: 'acerto',
          minhaResposta: 'CERTO',
          gabarito: 'CERTO',
          updatedAt: '2026-12-09T20:00:00.000Z',
        },
      },
      studentAttempts: [],
      reasoningOverrides: {},
      studiesMap: {},
    },
  };

  await assert.rejects(
    () =>
      buildRegularizedEmptyLegacyBackupJson({
        rawText: JSON.stringify(nonEmptyLegacy),
        parsedJson: nonEmptyLegacy,
      }),
    (err: unknown) =>
      err instanceof BackupValidationError &&
      err.code === 'MISSING_DATA_STRUCTURE'
  );

  const emptyLegacy = {
    schema: 'central-inteligencia-provas-backup',
    version: 1,
    exportedAt: '2026-12-09T20:00:00.000Z',
    counts: {
      customQuestions: 0,
      performanceEntries: 0,
      studentAttempts: 0,
      reasoningOverrides: 0,
      distractorStudies: 0,
    },
    extraRootTag: 'keep-me',
    data: {
      customQuestions: [],
      performanceMap: {},
      studentAttempts: [],
      reasoningOverrides: {},
      studiesMap: {},
      extraDataTag: 'keep-data-me',
    },
  };

  const built = await buildRegularizedEmptyLegacyBackupJson({
    rawText: JSON.stringify(emptyLegacy),
    parsedJson: emptyLegacy,
  });

  assert.equal(built.legacyFieldsPreserved, true);
  assert.equal(built.migratedObject.app, 'central-de-provas');
  assert.equal(built.migratedObject.schemaVersion, 1);
  assert.equal(built.migratedObject.revision, 1);
  assert.equal(built.migratedObject.updatedAt, '2026-12-09T20:00:00.000Z');
  assert.equal(built.migratedObject.installationId, 'legacy-import');
  assert.equal(built.migratedObject.schema, 'central-inteligencia-provas-backup');
  assert.equal(built.migratedObject.version, 1);
  assert.equal(built.migratedObject.extraRootTag, 'keep-me');

  const migratedData = built.migratedObject.data as Record<string, unknown>;
  assert.deepEqual(migratedData.customQuestions, []);
  assert.deepEqual(migratedData.performanceMap, {});
  assert.deepEqual(migratedData.studentAttempts, []);
  assert.deepEqual(migratedData.reasoningOverrides, {});
  assert.deepEqual(migratedData.studiesMap, {});
  assert.deepEqual(migratedData.simuladoAttempts, []);
  assert.deepEqual(migratedData.cesgranrio14StudyMap, {});
  assert.equal(migratedData.extraDataTag, 'keep-data-me');
  assert.equal(built.preValidation.valid, true);
  assert.equal(built.preValidation.sha256Status, 'verified');
  assert.equal(built.preValidation.summary.totalItemsCount, 0);
});

test('executeAuthorizedEmptyLegacyRegularization executes safe GET -> PATCH ?uploadType=media -> GET flow and rejects unauthorized/mutated files', async () => {
  const originalLegacy = {
    schema: 'central-inteligencia-provas-backup',
    version: 1,
    exportedAt: '2026-12-09T20:00:00.000Z',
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

  let remoteRaw = JSON.stringify(originalLegacy, null, 2);
  const calls: Array<{ method: string; url: string }> = [];

  const mockFetch: FetchLike = async (url, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ method, url });

    if (method === 'PATCH') {
      assert.ok(url.includes('/upload/drive/v3/files/1ZrCTqWiNpExsBuCtIPnqztZlwRDnKLlK'));
      assert.ok(url.includes('uploadType=media'));
      remoteRaw = String(init?.body ?? '');
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          id: AUTHORIZED_EMPTY_LEGACY_FILE_ID,
          name: OFFICIAL_BACKUP_FILENAME,
          mimeType: 'application/json',
          size: String(new TextEncoder().encode(remoteRaw).byteLength),
          modifiedTime: '2026-12-10T11:15:00.000Z',
          trashed: false,
        }),
        text: async () => remoteRaw,
      };
    }

    if (url.includes('alt=media')) {
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => JSON.parse(remoteRaw),
        text: async () => remoteRaw,
      };
    }

    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        id: AUTHORIZED_EMPTY_LEGACY_FILE_ID,
        name: OFFICIAL_BACKUP_FILENAME,
        mimeType: 'application/json',
        size: String(new TextEncoder().encode(remoteRaw).byteLength),
        modifiedTime: '2026-12-10T11:10:00.000Z',
        trashed: false,
      }),
      text: async () => '',
    };
  };

  // Unauthorized File ID is blocked immediately without any HTTP call
  await assert.rejects(
    () =>
      executeAuthorizedEmptyLegacyRegularization({
        fileId: 'other-file-id',
        accessToken: 'token-abc',
        fetchImpl: mockFetch,
      }),
    (err: unknown) =>
      err instanceof DriveApiError && err.code === 'UNAUTHORIZED_FILE_ID'
  );
  assert.equal(calls.length, 0);

  // Changed file since audit is aborted before PATCH
  await assert.rejects(
    () =>
      executeAuthorizedEmptyLegacyRegularization({
        fileId: AUTHORIZED_EMPTY_LEGACY_FILE_ID,
        expectedOriginalRawSha256: '0000000000000000',
        accessToken: 'token-abc',
        fetchImpl: mockFetch,
      }),
    (err: unknown) =>
      err instanceof DriveApiError && err.code === 'INTEGRITY_MISMATCH'
  );
  assert.equal(calls.some((c) => c.method === 'PATCH'), false);

  // Authorized execution runs GET, GET -> PATCH ?uploadType=media -> GET, GET
  calls.length = 0;
  const res = await executeAuthorizedEmptyLegacyRegularization({
    fileId: AUTHORIZED_EMPTY_LEGACY_FILE_ID,
    accessToken: 'token-abc',
    fetchImpl: mockFetch,
  });

  assert.deepEqual(
    calls.map((c) => c.method),
    ['GET', 'GET', 'PATCH', 'GET', 'GET']
  );
  assert.equal(res.fileId, AUTHORIZED_EMPTY_LEGACY_FILE_ID);
  assert.equal(res.fileName, OFFICIAL_BACKUP_FILENAME);
  assert.equal(res.afterValidation.valid, true);
  assert.equal(res.afterValidation.sha256Status, 'verified');
  assert.equal(res.allSevenStructuresPresent, true);
  assert.equal(res.totalEvolutionRecordsAfter, 0);
  assert.equal(res.legacyFieldsPreserved, true);
  assert.equal(res.localStorageAltered, false);
  assert.equal(res.autoSyncEnabled, false);
  assert.equal(res.reportRows.length, 10);
  assert.ok(res.markdownReport.includes('| localStorage alterado | NÃO |'));
  assert.ok(
    res.markdownReport.includes('| Sincronização automática ativada | NÃO |')
  );
});

test('resolveBackupSyncStageCopy distinguishes reading, regularization, and unconfirmed states', () => {
  const initial = createInitialDriveOperationState();
  const initialCopy = resolveBackupSyncStageCopy(initial, false);
  assert.equal(initialCopy.writeStatusLabel, 'Estado da gravação não confirmado');
  assert.equal(
    initialCopy.regularizationTrackStatus,
    'Aguardando confirmação via GET'
  );

  const unconfirmedCopy = resolveBackupSyncStageCopy(
    {
      ...initial,
      writeStatus: 'unconfirmed',
      lastOperationType: 'structural_regularization',
    },
    false
  );
  assert.equal(unconfirmedCopy.stageLabel, 'Estado da gravação não confirmado');
  assert.equal(unconfirmedCopy.writeStatusLabel, 'Estado da gravação não confirmado');

  const regularizedCopy = resolveBackupSyncStageCopy(
    {
      writeStatus: 'regularization_verified',
      lastOperationType: 'structural_regularization',
      lastOperationAt: '2026-12-10T14:00:00.000Z',
      fileId: AUTHORIZED_EMPTY_LEGACY_FILE_ID,
      remoteFormatStatus: 'official_v1_verified',
      summary: 'Regularização concluída.',
    },
    true
  );
  assert.equal(regularizedCopy.stageLabel, 'Regularização estrutural concluída');
  assert.ok(regularizedCopy.card3Subtitle.includes('PATCH (?uploadType=media)'));
  assert.equal(
    regularizedCopy.pageSubtitle.includes('sem gravar, criar ou sobrescrever'),
    false
  );
  assert.equal(
    regularizedCopy.auditTrackStatus,
    'Comparação concluída na sessão (GET)'
  );

  const readOfficialCopy = resolveBackupSyncStageCopy(
    {
      writeStatus: 'read_only_verified',
      lastOperationType: 'read_validation',
      lastOperationAt: '2026-12-10T15:00:00.000Z',
      fileId: AUTHORIZED_EMPTY_LEGACY_FILE_ID,
      remoteFormatStatus: 'official_v1_verified',
      summary: 'Validado via GET.',
    },
    true
  );
  assert.ok(readOfficialCopy.stageLabel.includes('Regularização estrutural verificada'));
  assert.ok(readOfficialCopy.pageSubtitle.includes('Nenhuma gravação foi executada nesta sessão'));

  const readLegacyCopy = resolveBackupSyncStageCopy(
    {
      writeStatus: 'read_only_verified',
      lastOperationType: 'read_validation',
      lastOperationAt: '2026-12-10T15:00:00.000Z',
      fileId: AUTHORIZED_EMPTY_LEGACY_FILE_ID,
      remoteFormatStatus: 'legacy_or_incompatible',
      summary: 'Legado.',
    },
    false
  );
  assert.ok(readLegacyCopy.stageLabel.includes('Homologação de leitura'));
  assert.ok(readLegacyCopy.regularizationTrackStatus.includes('Pendente'));
});

test('auditLocalVsDriveBackup aligns recommendation and write note with verified regularization and unconfirmed states', () => {
  const emptyStorage = {
    getItem: () => null,
  };
  const officialEmptyBackup = {
    app: 'central-de-provas',
    schemaVersion: 1,
    revision: 1,
    updatedAt: '2026-12-10T14:00:00.000Z',
    installationId: 'inst-1',
    data: {
      customQuestions: [],
      performanceMap: {},
      studentAttempts: [],
      reasoningOverrides: {},
      studiesMap: {},
      simuladoAttempts: [],
      cesgranrio14StudyMap: {},
    },
  };
  const raw = JSON.stringify(officialEmptyBackup);

  const afterRegularization = auditLocalVsDriveBackup({
    fileId: AUTHORIZED_EMPTY_LEGACY_FILE_ID,
    fileName: OFFICIAL_BACKUP_FILENAME,
    remoteModifiedTime: '2026-12-10T14:00:00.000Z',
    remoteRawText: raw,
    remoteParsedJson: officialEmptyBackup,
    storage: emptyStorage,
    operationContext: {
      writeStatus: 'regularization_verified',
      completedAt: '2026-12-10T14:00:00.000Z',
    },
  });

  assert.equal(afterRegularization.remoteEnvelopeOfficial, true);
  assert.equal(afterRegularization.writeStatus, 'regularization_verified');
  assert.equal(
    afterRegularization.safeRecommendation
      .toLowerCase()
      .includes('aguarde a etapa de migração autorizada'),
    false
  );
  assert.ok(
    afterRegularization.operationStatusNote.includes('PATCH (?uploadType=media)')
  );
  assert.ok(afterRegularization.operationStatusNote.includes('GET'));
  assert.equal(
    afterRegularization.plainTextReport.includes('nenhum PATCH/POST foi executado'),
    false
  );
  assert.ok(
    afterRegularization.plainTextReport.includes('PATCH (?uploadType=media)')
  );

  const unconfirmed = auditLocalVsDriveBackup({
    fileId: AUTHORIZED_EMPTY_LEGACY_FILE_ID,
    fileName: OFFICIAL_BACKUP_FILENAME,
    remoteModifiedTime: '2026-12-10T14:00:00.000Z',
    remoteRawText: raw,
    remoteParsedJson: officialEmptyBackup,
    storage: emptyStorage,
    operationContext: {
      writeStatus: 'unconfirmed',
    },
  });

  assert.equal(unconfirmed.writeStatus, 'unconfirmed');
  assert.ok(
    unconfirmed.operationStatusNote.includes('Estado da gravação não confirmado')
  );
  assert.ok(
    unconfirmed.plainTextReport.includes('Estado da gravação não confirmado')
  );
});





