import type { QuestionRecord } from '../../types/exam';
import type {
  BackupSyncData,
  BackupSyncMetadata,
  BackupSyncState,
  ParsedBackupDocument,
  PreservedBackupFields,
} from './types';
import {
  createOfficialBackupFile,
  DriveApiError,
  findOfficialBackupFiles,
  readDriveBackup,
  updateOfficialBackupContent,
  type DriveBackupDocument,
} from './driveApi';
import {
  createBackupEnvelope,
  hashBackupData,
  parseBackupDocument,
} from './schema';
import {
  classifyBackupState,
  isBackupDataEmpty,
  mergeBackupData,
  mergePreservedFields,
  type SyncClassification,
} from './syncEngine';

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export const BACKUP_AUTOSAVE_INTERVAL_MS = 20 * 60 * 1000;
/**
 * Desativado temporariamente para a homologação inicial.
 * Para reativar o autosave de 20 minutos posteriormente mediante autorização, altere para true.
 */
export const BACKUP_AUTOSAVE_ENABLED = false;

export const USER_DATA_STORAGE_KEYS = {
  customQuestions: 'exam_intel_custom_questions_v1',
  performanceMap: 'exam_intel_performance_v1',
  studentAttempts: 'exam_intel_student_attempts_v1',
  reasoningOverrides: 'exam_intel_reasoning_overrides_v1',
  studiesMap: 'exam_intel_distractor_studies_v1',
  simuladoAttempts: 'exam_intel_simulados_attempts_v1',
  cesgranrio14StudyMap: 'exam_intel_cesgranrio14_study_v1',
} as const;

export function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { name?: string; code?: number };
  return (
    err.name === 'QuotaExceededError' ||
    err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err.code === 22 ||
    err.code === 1014
  );
}

/**
 * Persists all 7 user-generated localStorage datasets atomically with rollback on QuotaExceededError.
 */
export function persistUserStoresAtomically(
  storage: StorageLike,
  data: BackupSyncData
): void {
  const entries: Array<[string, string]> = [
    [USER_DATA_STORAGE_KEYS.customQuestions, JSON.stringify(data.customQuestions)],
    [USER_DATA_STORAGE_KEYS.performanceMap, JSON.stringify(data.performanceMap)],
    [USER_DATA_STORAGE_KEYS.studentAttempts, JSON.stringify(data.studentAttempts)],
    [USER_DATA_STORAGE_KEYS.reasoningOverrides, JSON.stringify(data.reasoningOverrides)],
    [USER_DATA_STORAGE_KEYS.studiesMap, JSON.stringify(data.studiesMap)],
    [USER_DATA_STORAGE_KEYS.simuladoAttempts, JSON.stringify(data.simuladoAttempts)],
    [USER_DATA_STORAGE_KEYS.cesgranrio14StudyMap, JSON.stringify(data.cesgranrio14StudyMap)],
  ];

  const previousValues = new Map<string, string | null>();
  for (const [key] of entries) {
    previousValues.set(key, storage.getItem(key));
  }

  try {
    for (const [key, serialized] of entries) {
      storage.setItem(key, serialized);
    }
  } catch (error) {
    for (const [key, prev] of previousValues.entries()) {
      try {
        if (prev === null) storage.removeItem(key);
        else storage.setItem(key, prev);
      } catch {
        // Best-effort rollback when storage is full
      }
    }
    if (isQuotaExceededError(error)) {
      throw new Error(
        'O espaço local do navegador foi excedido (QuotaExceededError). Os dados anteriores foram mantidos intactos.'
      );
    }
    throw error instanceof Error
      ? error
      : new Error('Não foi possível gravar os dados restaurados no armazenamento local.');
  }
}

export interface RemoteBackupSnapshot {
  document: DriveBackupDocument;
  parsed: ParsedBackupDocument;
  dataHash: string;
  envelopeHash: string;
}

export interface SyncEnvironmentDeps {
  getToken: () => string | null;
  isOnline: () => boolean;
  readMetadata: () => BackupSyncMetadata;
  writeMetadata: (metadata: BackupSyncMetadata) => void;
  saveSnapshot: (
    snapshot: {
      localData: BackupSyncData;
      preservedFields?: PreservedBackupFields;
      remoteDocument?: unknown;
    },
    reason: string
  ) => Promise<{ id: string; createdAt: string }>;
  autosaveEnabled?: boolean;
  fetchFn?: typeof fetch;
}

export interface SyncCycleOutcome {
  syncState: BackupSyncState;
  message: string;
  metadata: BackupSyncMetadata;
  remote: RemoteBackupSnapshot | null;
  uploaded: boolean;
  driveAuthorized: boolean;
}

export async function readRemoteSnapshot(
  fileId: string,
  token: string,
  baseQuestions: QuestionRecord[],
  currentData: BackupSyncData,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<RemoteBackupSnapshot> {
  const document = await readDriveBackup(token, fileId, fetchFn);
  const parsed = await parseBackupDocument(document.content, baseQuestions, currentData);
  const dataHash = await hashBackupData(parsed.data, parsed.preservedFields);
  return {
    document,
    parsed,
    dataHash,
    envelopeHash: parsed.envelope.sha256 || dataHash,
  };
}

export function buildUpdatedMetadata(
  previous: BackupSyncMetadata,
  snapshot: RemoteBackupSnapshot,
  localDataHash: string
): BackupSyncMetadata {
  return {
    ...previous,
    fileId: snapshot.document.metadata.id,
    lastSyncedDataHash: localDataHash,
    lastSyncedRemoteHash: snapshot.envelopeHash,
    lastSyncedRevision: snapshot.parsed.envelope.revision,
    lastSyncedAt: new Date().toISOString(),
  };
}

export async function writeBackupToDriveWithGuard(params: {
  token: string;
  baseSnapshot: RemoteBackupSnapshot;
  localData: BackupSyncData;
  localFields: PreservedBackupFields;
  dataToWrite: BackupSyncData;
  fieldsToWrite: PreservedBackupFields;
  baseQuestions: QuestionRecord[];
  metadata: BackupSyncMetadata;
  reason: string;
  deps: Pick<SyncEnvironmentDeps, 'saveSnapshot' | 'writeMetadata' | 'fetchFn'>;
}): Promise<{
  ok: boolean;
  syncState: BackupSyncState;
  message: string;
  remote: RemoteBackupSnapshot;
  metadata: BackupSyncMetadata;
}> {
  const {
    token,
    baseSnapshot,
    localData,
    localFields,
    dataToWrite,
    fieldsToWrite,
    baseQuestions,
    metadata,
    reason,
    deps,
  } = params;
  const fetchFn = deps.fetchFn || globalThis.fetch;
  const fileId = baseSnapshot.document.metadata.id;

  await deps.saveSnapshot(
    {
      localData,
      preservedFields: localFields,
      remoteDocument: baseSnapshot.document.content,
    },
    reason
  );

  const latest = await readRemoteSnapshot(fileId, token, baseQuestions, localData, fetchFn);
  if (latest.dataHash !== baseSnapshot.dataHash) {
    return {
      ok: false,
      syncState: 'conflict',
      message:
        'O arquivo mudou durante a sincronização. O envio foi interrompido; use as opções de conflito.',
      remote: latest,
      metadata,
    };
  }

  const nextEnvelope = await createBackupEnvelope(
    dataToWrite,
    Math.max(1, baseSnapshot.parsed.envelope.revision + 1),
    metadata.installationId,
    fieldsToWrite,
    baseSnapshot.parsed.envelope
  );
  await updateOfficialBackupContent(token, fileId, JSON.stringify(nextEnvelope), fetchFn);

  const verified = await readRemoteSnapshot(
    fileId,
    token,
    baseQuestions,
    dataToWrite,
    fetchFn
  );
  const expectedHash = await hashBackupData(dataToWrite, fieldsToWrite);
  if (verified.dataHash !== expectedHash) {
    return {
      ok: false,
      syncState: 'conflict',
      message:
        'A verificação após o envio encontrou uma versão diferente. O snapshot local e a leitura do Drive foram preservados para recuperação.',
      remote: verified,
      metadata,
    };
  }

  const updatedMetadata = buildUpdatedMetadata(metadata, verified, expectedHash);
  deps.writeMetadata(updatedMetadata);

  return {
    ok: true,
    syncState: 'in_sync',
    message: 'Backup enviado e conferido no Google Drive.',
    remote: verified,
    metadata: updatedMetadata,
  };
}

export async function executeSyncCycle(params: {
  data: BackupSyncData;
  preservedFields: PreservedBackupFields;
  baseQuestions: QuestionRecord[];
  automatic?: boolean;
  deps: SyncEnvironmentDeps;
}): Promise<SyncCycleOutcome> {
  const { data, preservedFields, baseQuestions, automatic = false, deps } = params;
  const currentMetadata = deps.readMetadata();
  const fetchFn = deps.fetchFn || globalThis.fetch;

  if (automatic && (deps.autosaveEnabled ?? BACKUP_AUTOSAVE_ENABLED) === false) {
    return {
      syncState: currentMetadata.fileId ? 'local_ahead' : 'not_linked',
      message: 'Sincronização automática desativada; utilize "Sincronizar agora" manualmente.',
      metadata: currentMetadata,
      remote: null,
      uploaded: false,
      driveAuthorized: Boolean(deps.getToken()),
    };
  }

  const token = deps.getToken();
  if (!token) {
    return {
      syncState: 'authorization_expired',
      message: 'Autorize o Google Drive novamente para sincronizar.',
      metadata: currentMetadata,
      remote: null,
      uploaded: false,
      driveAuthorized: false,
    };
  }

  if (!deps.isOnline()) {
    return {
      syncState: 'offline',
      message: 'Sem conexão. As alterações continuam salvas neste navegador.',
      metadata: currentMetadata,
      remote: null,
      uploaded: false,
      driveAuthorized: true,
    };
  }

  if (!currentMetadata.fileId) {
    return {
      syncState: 'not_linked',
      message: 'Vincule ou crie o arquivo oficial antes de sincronizar.',
      metadata: currentMetadata,
      remote: null,
      uploaded: false,
      driveAuthorized: true,
    };
  }

  try {
    const snapshot = await readRemoteSnapshot(
      currentMetadata.fileId,
      token,
      baseQuestions,
      data,
      fetchFn
    );
    const currentHash = await hashBackupData(data, preservedFields);
    const classification = classifyBackupState(
      currentHash,
      snapshot.dataHash,
      isBackupDataEmpty(data, preservedFields),
      isBackupDataEmpty(snapshot.parsed.data, snapshot.parsed.preservedFields),
      currentMetadata
    );
    const effectiveClassification: SyncClassification = snapshot.parsed.isLegacy
      ? 'local_ahead'
      : classification;

    if (effectiveClassification === 'in_sync') {
      const updated = buildUpdatedMetadata(currentMetadata, snapshot, currentHash);
      deps.writeMetadata(updated);
      return {
        syncState: 'in_sync',
        message: automatic
          ? 'Autosave: nenhuma alteração para enviar.'
          : 'Já está sincronizado; nenhum upload foi feito.',
        metadata: updated,
        remote: snapshot,
        uploaded: false,
        driveAuthorized: true,
      };
    }

    if (effectiveClassification === 'remote_ahead') {
      return {
        syncState: 'remote_ahead',
        message: 'O Google Drive tem uma atualização. Confira antes de restaurar ou mesclar.',
        metadata: currentMetadata,
        remote: snapshot,
        uploaded: false,
        driveAuthorized: true,
      };
    }

    if (effectiveClassification === 'conflict') {
      return {
        syncState: 'conflict',
        message: 'Há mudanças diferentes nos dois lados. Nenhum dado foi enviado.',
        metadata: currentMetadata,
        remote: snapshot,
        uploaded: false,
        driveAuthorized: true,
      };
    }

    const fieldsMerge = mergePreservedFields(
      preservedFields,
      snapshot.parsed.preservedFields
    );
    if (fieldsMerge.conflicts.length > 0) {
      return {
        syncState: 'conflict',
        message:
          'Existem campos desconhecidos diferentes no backup. Escolha uma versão para preservar esses campos.',
        metadata: currentMetadata,
        remote: snapshot,
        uploaded: false,
        driveAuthorized: true,
      };
    }

    const writeResult = await writeBackupToDriveWithGuard({
      token,
      baseSnapshot: snapshot,
      localData: data,
      localFields: preservedFields,
      dataToWrite: data,
      fieldsToWrite: fieldsMerge.fields,
      baseQuestions,
      metadata: currentMetadata,
      reason: automatic ? 'autosave antes de sincronizar' : 'snapshot antes de sincronizar',
      deps,
    });

    return {
      syncState: writeResult.syncState,
      message: writeResult.message,
      metadata: writeResult.metadata,
      remote: writeResult.remote,
      uploaded: writeResult.ok,
      driveAuthorized: true,
    };
  } catch (error) {
    if (error instanceof DriveApiError && error.status === 401) {
      return {
        syncState: 'authorization_expired',
        message: error.message,
        metadata: currentMetadata,
        remote: null,
        uploaded: false,
        driveAuthorized: false,
      };
    }
    if (!deps.isOnline()) {
      return {
        syncState: 'offline',
        message: 'Sem conexão. As alterações continuam salvas neste navegador.',
        metadata: currentMetadata,
        remote: null,
        uploaded: false,
        driveAuthorized: true,
      };
    }
    return {
      syncState: 'error',
      message: error instanceof Error ? error.message : 'Falha ao sincronizar.',
      metadata: currentMetadata,
      remote: null,
      uploaded: false,
      driveAuthorized: true,
    };
  }
}

export interface PendingLinkCandidate {
  fileId: string;
  remote: RemoteBackupSnapshot;
  localDataHash: string;
  classification: SyncClassification;
  canSafeMerge: boolean;
  mergeConflicts: string[];
}

export type PendingLinkDecision =
  | 'link_only'
  | 'use_remote'
  | 'keep_local'
  | 'safe_merge';

export async function preparePendingFileLink(params: {
  fileId: string;
  token: string;
  data: BackupSyncData;
  preservedFields: PreservedBackupFields;
  baseQuestions: QuestionRecord[];
  metadata: BackupSyncMetadata;
  fetchFn?: typeof fetch;
}): Promise<PendingLinkCandidate> {
  const {
    fileId,
    token,
    data,
    preservedFields,
    baseQuestions,
    metadata,
    fetchFn = globalThis.fetch,
  } = params;

  const remote = await readRemoteSnapshot(fileId, token, baseQuestions, data, fetchFn);
  const localDataHash = await hashBackupData(data, preservedFields);
  const unpersistedCandidateMeta: BackupSyncMetadata = {
    ...metadata,
    fileId,
    lastSyncedDataHash: null,
    lastSyncedRemoteHash: null,
    lastSyncedRevision: null,
    lastSyncedAt: null,
  };
  const classification: SyncClassification = remote.parsed.isLegacy
    ? 'local_ahead'
    : classifyBackupState(
        localDataHash,
        remote.dataHash,
        isBackupDataEmpty(data, preservedFields),
        isBackupDataEmpty(remote.parsed.data, remote.parsed.preservedFields),
        unpersistedCandidateMeta
      );
  const mergePreview = prepareSafeMerge(data, preservedFields, remote);

  return {
    fileId,
    remote,
    localDataHash,
    classification,
    canSafeMerge: mergePreview.conflicts.length === 0,
    mergeConflicts: mergePreview.conflicts,
  };
}

export async function confirmPendingFileLink(params: {
  candidate: PendingLinkCandidate;
  decision: PendingLinkDecision;
  token: string;
  data: BackupSyncData;
  preservedFields: PreservedBackupFields;
  baseQuestions: QuestionRecord[];
  metadata: BackupSyncMetadata;
  applyRemoteData: (
    data: BackupSyncData,
    fields: PreservedBackupFields,
    reason: string,
    remoteDocument: unknown
  ) => Promise<boolean>;
  saveSnapshot: SyncEnvironmentDeps['saveSnapshot'];
  writeMetadata: (metadata: BackupSyncMetadata) => void;
  fetchFn?: typeof fetch;
}): Promise<{
  applied: boolean;
  syncState: BackupSyncState;
  message: string;
  metadata: BackupSyncMetadata;
  remote: RemoteBackupSnapshot;
}> {
  const {
    candidate,
    decision,
    token,
    data,
    preservedFields,
    baseQuestions,
    metadata,
    applyRemoteData,
    saveSnapshot,
    writeMetadata,
    fetchFn = globalThis.fetch,
  } = params;

  const baseCandidateMeta: BackupSyncMetadata = {
    ...metadata,
    fileId: candidate.fileId,
    lastSyncedDataHash: null,
    lastSyncedRemoteHash: null,
    lastSyncedRevision: null,
    lastSyncedAt: null,
  };

  if (decision === 'link_only') {
    if (candidate.classification === 'in_sync') {
      const synced = buildUpdatedMetadata(
        baseCandidateMeta,
        candidate.remote,
        candidate.localDataHash
      );
      writeMetadata(synced);
      return {
        applied: true,
        syncState: 'in_sync',
        message: 'Arquivo oficial vinculado e dados locais conferidos.',
        metadata: synced,
        remote: candidate.remote,
      };
    }
    writeMetadata(baseCandidateMeta);
    return {
      applied: true,
      syncState: candidate.classification,
      message:
        'Arquivo oficial vinculado (' +
        candidate.fileId +
        ') sem alterar dados locais ou do Drive.',
      metadata: baseCandidateMeta,
      remote: candidate.remote,
    };
  }

  if (decision === 'use_remote') {
    const ok = await applyRemoteData(
      candidate.remote.parsed.data,
      candidate.remote.parsed.preservedFields,
      'vinculação e restauração do Google Drive',
      candidate.remote.document.content
    );
    if (!ok) {
      return {
        applied: false,
        syncState: metadata.fileId ? candidate.classification : 'not_linked',
        message: 'Vinculação cancelada; nenhum dado local ou vínculo foi alterado.',
        metadata,
        remote: candidate.remote,
      };
    }
    const synced = buildUpdatedMetadata(
      baseCandidateMeta,
      candidate.remote,
      candidate.remote.dataHash
    );
    writeMetadata(synced);
    return {
      applied: true,
      syncState: 'in_sync',
      message: 'Arquivo oficial vinculado e dados do Google Drive restaurados com segurança.',
      metadata: synced,
      remote: candidate.remote,
    };
  }

  if (decision === 'keep_local') {
    const fieldsMerge = mergePreservedFields(
      preservedFields,
      candidate.remote.parsed.preservedFields
    );
    if (fieldsMerge.conflicts.length > 0) {
      return {
        applied: false,
        syncState: 'conflict',
        message: 'Campos desconhecidos divergentes impedem a substituição segura.',
        metadata,
        remote: candidate.remote,
      };
    }
    const writeResult = await writeBackupToDriveWithGuard({
      token,
      baseSnapshot: candidate.remote,
      localData: data,
      localFields: preservedFields,
      dataToWrite: data,
      fieldsToWrite: fieldsMerge.fields,
      baseQuestions,
      metadata: baseCandidateMeta,
      reason: 'vinculação mantendo dados deste computador',
      deps: { saveSnapshot, writeMetadata, fetchFn },
    });
    return {
      applied: writeResult.ok,
      syncState: writeResult.syncState,
      message: writeResult.message,
      metadata: writeResult.metadata,
      remote: writeResult.remote,
    };
  }

  // decision === 'safe_merge'
  const prepared = prepareSafeMerge(data, preservedFields, candidate.remote);
  if (prepared.conflicts.length > 0) {
    return {
      applied: false,
      syncState: 'conflict',
      message:
        'Mesclagem segura interrompida: ' +
        prepared.conflicts.length +
        ' registro(s) têm versões divergentes. Escolha explicitamente manter os dados locais ou usar os do Drive.',
      metadata,
      remote: candidate.remote,
    };
  }
  const ok = await applyRemoteData(
    prepared.mergedData,
    prepared.mergedFields,
    'mesclagem segura antes de vincular arquivo oficial',
    candidate.remote.document.content
  );
  if (!ok) {
    return {
      applied: false,
      syncState: metadata.fileId ? candidate.classification : 'not_linked',
      message: 'Vinculação cancelada; os dados locais foram mantidos intactos.',
      metadata,
      remote: candidate.remote,
    };
  }
  const writeResult = await writeBackupToDriveWithGuard({
    token,
    baseSnapshot: candidate.remote,
    localData: data,
    localFields: preservedFields,
    dataToWrite: prepared.mergedData,
    fieldsToWrite: prepared.mergedFields,
    baseQuestions,
    metadata: baseCandidateMeta,
    reason: 'snapshot antes de mesclar e vincular arquivo oficial',
    deps: { saveSnapshot, writeMetadata, fetchFn },
  });
  return {
    applied: writeResult.ok,
    syncState: writeResult.syncState,
    message: writeResult.message,
    metadata: writeResult.metadata,
    remote: writeResult.remote,
  };
}

export async function createOrLinkOfficialBackupFile(params: {
  token: string;
  data: BackupSyncData;
  preservedFields: PreservedBackupFields;
  baseQuestions: QuestionRecord[];
  metadata: BackupSyncMetadata;
  writeMetadata: (metadata: BackupSyncMetadata) => void;
  fetchFn?: typeof fetch;
}): Promise<{
  created: boolean;
  requiresLinkConfirmation: boolean;
  syncState: BackupSyncState;
  message: string;
  metadata: BackupSyncMetadata;
  remote: RemoteBackupSnapshot;
  pendingLink?: PendingLinkCandidate;
}> {
  const {
    token,
    data,
    preservedFields,
    baseQuestions,
    metadata,
    writeMetadata,
    fetchFn = globalThis.fetch,
  } = params;

  const existing = await findOfficialBackupFiles(token, fetchFn);
  if (existing.length > 0) {
    const targetFile = existing[0];
    const pendingLink = await preparePendingFileLink({
      fileId: targetFile.id,
      token,
      data,
      preservedFields,
      baseQuestions,
      metadata,
      fetchFn,
    });
    return {
      created: false,
      requiresLinkConfirmation: true,
      syncState: pendingLink.classification,
      message:
        'Arquivo oficial existente encontrado no Drive (' +
        targetFile.id +
        '). Confirme a vinculação e escolha como proceder; nenhum vínculo foi gravado ainda.',
      metadata,
      remote: pendingLink.remote,
      pendingLink,
    };
  }

  const envelope = await createBackupEnvelope(
    data,
    1,
    metadata.installationId,
    preservedFields
  );
  const created = await createOfficialBackupFile(token, JSON.stringify(envelope), fetchFn);
  const unconfirmedMeta: BackupSyncMetadata = {
    ...metadata,
    fileId: created.id,
    lastSyncedDataHash: null,
    lastSyncedRemoteHash: null,
    lastSyncedRevision: null,
    lastSyncedAt: null,
  };
  writeMetadata(unconfirmedMeta);

  const verified = await readRemoteSnapshot(created.id, token, baseQuestions, data, fetchFn);
  const expectedHash = await hashBackupData(data, preservedFields);
  if (verified.dataHash !== expectedHash) {
    return {
      created: true,
      requiresLinkConfirmation: false,
      syncState: 'conflict',
      message:
        'O arquivo foi criado, mas a conferência retornou outra versão. O vínculo foi mantido e nenhum dado local foi removido.',
      metadata: unconfirmedMeta,
      remote: verified,
    };
  }
  const confirmedMeta = buildUpdatedMetadata(unconfirmedMeta, verified, expectedHash);
  writeMetadata(confirmedMeta);
  return {
    created: true,
    requiresLinkConfirmation: false,
    syncState: 'in_sync',
    message: 'Arquivo oficial criado, vinculado e conferido.',
    metadata: confirmedMeta,
    remote: verified,
  };
}

export function prepareSafeMerge(
  localData: BackupSyncData,
  localFields: PreservedBackupFields,
  remoteSnapshot: RemoteBackupSnapshot
): {
  mergedData: BackupSyncData;
  mergedFields: PreservedBackupFields;
  conflicts: string[];
} {
  const result = mergeBackupData(localData, remoteSnapshot.parsed.data);
  const fields = mergePreservedFields(localFields, remoteSnapshot.parsed.preservedFields);
  return {
    mergedData: result.data,
    mergedFields: fields.fields,
    conflicts: [...result.conflicts, ...fields.conflicts],
  };
}
