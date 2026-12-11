import {
  BackupValidationError,
  computeBackupDataSha256,
  computeSha256Hex,
  summarizeBackupData,
  validateAndSummarizeBackup,
} from './backupService';
import {
  DriveApiError,
  readOfficialBackupFromDrive,
  updateDriveFileContentOnly,
  type FetchLike,
} from './driveApi';
import { OFFICIAL_BACKUP_FILENAME, OFFICIAL_BACKUP_FILE_ID } from './driveConfig';
import {
  buildOfficialBackupEnvelopeV1,
  buildRecoveryStructureDiffRows,
  captureRawOfficialProgressStorage,
  createEmptyBackupDataPayload,
  readAndValidateOfficialProgressFromStorage,
  reconcileBackupData,
  restoreRawOfficialProgressStorage,
  sanitizeBackupDataForDrive,
  writeOfficialProgressToStorage,
} from './syncMergeService';
import type {
  AutoSyncStateSnapshot,
  BackupDataPayload,
  DriveSelectedFileMetadata,
  DriveSyncStatus,
  ManualUploadResult,
  PendingManualUpload,
  PendingRemoteRecovery,
  PendingSyncConflict,
  SafeRecoveryStepProgress,
  SafeRemoteRecoveryResult,
  Sha256ValidationStatus,
  SyncKnownRemoteVersion,
} from './types';

export const DEFAULT_AUTO_SYNC_DEBOUNCE_MS = 2000;
const LS_DRIVE_INSTALLATION_ID = 'exam_intel_drive_installation_id_v1';
const LS_DRIVE_SYNC_META = 'exam_intel_drive_sync_meta_v1';
const LS_DRIVE_AUTO_SYNC_ENABLED = 'exam_intel_drive_autosync_enabled_v1';

interface SimpleStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

interface PersistedSyncMetadata {
  knownRemote: SyncKnownRemoteVersion | null;
  lastSyncedAt: string | null;
}

export interface AutoSyncEngineOptions {
  debounceMs?: number;
  defaultEnabled?: boolean;
  authorizedFileId?: string;
  getAccessToken: () => string | null;
  getLinkedFile: () => DriveSelectedFileMetadata | null;
  getLocalData: () => BackupDataPayload;
  applyLocalData: (data: BackupDataPayload) => void;
  isOnline?: () => boolean;
  fetchImpl?: FetchLike;
  storage?: SimpleStorage | null;
  now?: () => Date;
  onAuthExpired?: () => void;
  onRemoteVerified?: (event: {
    kind: 'sync_write' | 'read_check';
    fileId: string;
    fileName: string;
    modifiedTime: string | null;
    completedAt: string;
  }) => void;
}

type StateListener = (snapshot: AutoSyncStateSnapshot) => void;

function resolveDefaultStorage(): SimpleStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function getOrCreateInstallationId(storage: SimpleStorage | null): string {
  try {
    const existing = storage?.getItem(LS_DRIVE_INSTALLATION_ID);
    if (existing && existing.trim()) {
      return existing.trim();
    }
  } catch {
    // ignore storage read error
  }

  const generated =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? `web-${globalThis.crypto.randomUUID()}`
      : `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  try {
    storage?.setItem(LS_DRIVE_INSTALLATION_ID, generated);
  } catch {
    // ignore storage write error
  }
  return generated;
}

function loadPersistedSyncMeta(storage: SimpleStorage | null): PersistedSyncMetadata {
  try {
    const raw = storage?.getItem(LS_DRIVE_SYNC_META);
    if (!raw) return { knownRemote: null, lastSyncedAt: null };
    const parsed = JSON.parse(raw) as Partial<PersistedSyncMetadata>;
    const kr = parsed.knownRemote;
    const validKnownRemote: SyncKnownRemoteVersion | null =
      kr &&
      typeof kr.fileId === 'string' &&
      typeof kr.fileName === 'string' &&
      typeof kr.dataSha256 === 'string' &&
      typeof kr.rawSha256 === 'string' &&
      typeof kr.revision === 'number'
        ? {
            fileId: kr.fileId,
            fileName: kr.fileName,
            revision: kr.revision,
            dataSha256: kr.dataSha256,
            rawSha256: kr.rawSha256,
            modifiedTime: typeof kr.modifiedTime === 'string' ? kr.modifiedTime : null,
            totalRemoteRecords:
              typeof kr.totalRemoteRecords === 'number' ? kr.totalRemoteRecords : 0,
            verifiedAt: typeof kr.verifiedAt === 'string' ? kr.verifiedAt : '',
          }
        : null;
    return {
      knownRemote: validKnownRemote,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return { knownRemote: null, lastSyncedAt: null };
  }
}

function savePersistedSyncMeta(
  storage: SimpleStorage | null,
  meta: PersistedSyncMetadata
): void {
  try {
    storage?.setItem(LS_DRIVE_SYNC_META, JSON.stringify(meta));
  } catch {
    // non-fatal metadata write failure
  }
}

function loadPersistedEnabled(
  storage: SimpleStorage | null,
  defaultEnabled: boolean
): boolean {
  try {
    const raw = storage?.getItem(LS_DRIVE_AUTO_SYNC_ENABLED);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // ignore
  }
  return defaultEnabled;
}

function savePersistedEnabled(storage: SimpleStorage | null, enabled: boolean): void {
  try {
    storage?.setItem(LS_DRIVE_AUTO_SYNC_ENABLED, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}

export function describeDriveSyncStatus(status: DriveSyncStatus): {
  label: string;
  description: string;
} {
  switch (status) {
    case 'synced':
      return {
        label: 'Equivalente ao Google Drive',
        description:
          'Dados locais e Google Drive equivalentes após leitura (GET) e validação SHA-256. O envio permanece exclusivamente manual.',
      };
    case 'saving':
      return {
        label: 'Enviando manualmente',
        description:
          'Revalidando revisão e SHA-256 via GET, enviando atualização manual via PATCH no mesmo File ID e confirmando integridade.',
      };
    case 'pending':
      return {
        label: 'Divergência identificada — ação manual necessária',
        description:
          'Alterações salvas automaticamente no localStorage diferem do Google Drive. Nenhum envio automático será disparado.',
      };
    case 'offline':
      return {
        label: 'Sem conexão (salvamento local ativo)',
        description:
          'Você pode continuar estudando normalmente. O progresso segue sendo salvo automaticamente no localStorage.',
      };
    case 'auth_expired':
      return {
        label: 'Autorização expirada (salvamento local ativo)',
        description:
          'Renove a autorização Google quando desejar verificar ou enviar o backup manualmente. O progresso local está preservado.',
      };
    case 'conflict':
      return {
        label: 'Divergência identificada — ação manual necessária',
        description:
          'Há diferença entre os dados locais e o Google Drive. Nenhum envio ou sobrescrita automática foi executado.',
      };
    case 'error':
      return {
        label: 'Erro na operação com o Drive',
        description:
          'Falha na última operação com o Google Drive. Nenhum dado local foi apagado e o salvamento local permanece ativo.',
      };
    case 'disabled':
    default:
      return {
        label: 'Envio automático desativado (somente manual)',
        description:
          'O Google Drive é a fonte principal. Leitura e validação são automáticas, o salvamento local é automático e o envio para a nuvem ocorre apenas por confirmação manual.',
      };
  }
}

/**
 * Motor seguro de sincronização automática bidirecional para CENTRAL_DE_PROVAS_BACKUP.json.
 *
 * Garantias:
 * - Opera exclusivamente no File ID autorizado (nunca cria/duplica arquivos).
 * - Debounce único (~2s) agrupando alterações próximas em uma única gravação.
 * - Fila single-flight: no máximo uma gravação em andamento; alterações ocorridas
 *   durante o envio são reagendadas automaticamente após a conclusão.
 * - Pré-leitura obrigatória (GET + validação + SHA-256) antes de todo PATCH.
 * - Pós-leitura obrigatória (GET + validação + SHA-256) antes de exibir "Sincronizado".
 * - Supressão de loop ao aplicar dados restaurados ou reconciliados localmente.
 * - Nunca persiste tokens OAuth e nunca apaga dados locais em caso de falha.
 */
export class DriveAutoSyncEngine {
  private readonly debounceMs: number;
  private readonly authorizedFileId: string;
  private readonly getAccessToken: () => string | null;
  private readonly getLinkedFile: () => DriveSelectedFileMetadata | null;
  private readonly getLocalData: () => BackupDataPayload;
  private readonly applyLocalData: (data: BackupDataPayload) => void;
  private readonly isOnlineFn: () => boolean;
  private readonly fetchImpl?: FetchLike;
  private readonly storage: SimpleStorage | null;
  private readonly nowFn: () => Date;
  private readonly onAuthExpired?: () => void;
  private readonly onRemoteVerified?: AutoSyncEngineOptions['onRemoteVerified'];

  private readonly installationId: string;
  private readonly listeners = new Set<StateListener>();

  private enabled: boolean;
  private status: DriveSyncStatus;
  private hasPendingChanges = false;
  private inFlight = false;
  private queuedResyncAfterFlight = false;
  private lastSyncedAt: string | null;
  private lastAttemptAt: string | null = null;
  private lastError: string | null = null;
  private lastErrorCode: string | null = null;
  private lastHttpStatus: number | null = null;
  private localRecordsCount = 0;
  private localDataSha256: string | null = null;
  private lastObservedLocalSha256: string | null = null;
  private knownRemote: SyncKnownRemoteVersion | null;
  private lastSyncedData: BackupDataPayload | null = null;
  private pendingRecovery: PendingRemoteRecovery | null = null;
  private recoveryInProgress = false;
  private recoverySteps: SafeRecoveryStepProgress[] = [];
  private recoveryError: string | null = null;
  private recoveryResult: SafeRemoteRecoveryResult | null = null;
  private pendingConflict: PendingSyncConflict | null = null;
  private pendingManualUpload: PendingManualUpload | null = null;
  private manualUploadPreparing = false;
  private manualUploadInProgress = false;
  private manualUploadError: string | null = null;
  private lastManualUploadResult: ManualUploadResult | null = null;

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private activePromise: Promise<AutoSyncStateSnapshot> | null = null;
  private suppressNotificationsDepth = 0;
  private suppressedTargetSha256: string | null = null;
  private networkListenersAttached = false;
  private disposed = false;

  // Ao reconectar a rede, apenas atualiza o status exibido — NUNCA dispara envio automático.
  private readonly handleOnlineBound = () => {
    if (this.disposed) return;
    this.clearDebounceTimer();
    if (this.status === 'offline') {
      this.setStatus(this.computeRestingStatus());
    }
  };

  private readonly handleOfflineBound = () => {
    if (this.disposed) return;
    this.clearDebounceTimer();
    this.setStatus('offline');
  };

  constructor(options: AutoSyncEngineOptions) {
    this.debounceMs = options.debounceMs ?? DEFAULT_AUTO_SYNC_DEBOUNCE_MS;
    this.authorizedFileId = options.authorizedFileId ?? OFFICIAL_BACKUP_FILE_ID;
    this.getAccessToken = options.getAccessToken;
    this.getLinkedFile = options.getLinkedFile;
    this.getLocalData = options.getLocalData;
    this.applyLocalData = options.applyLocalData;
    this.isOnlineFn =
      options.isOnline ??
      (() => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true));
    this.fetchImpl = options.fetchImpl;
    this.storage =
      options.storage === undefined ? resolveDefaultStorage() : options.storage;
    this.nowFn = options.now ?? (() => new Date());
    this.onAuthExpired = options.onAuthExpired;
    this.onRemoteVerified = options.onRemoteVerified;

    this.installationId = getOrCreateInstallationId(this.storage);
    const persistedMeta = loadPersistedSyncMeta(this.storage);
    this.knownRemote = persistedMeta.knownRemote;
    this.lastSyncedAt = persistedMeta.lastSyncedAt;

    // Regra oficial: envio ao Google Drive é exclusivamente manual (desativa qualquer flag antiga salva).
    const previouslyPersisted = loadPersistedEnabled(this.storage, false);
    if (previouslyPersisted) {
      savePersistedEnabled(this.storage, false);
    }
    this.enabled = false;
    this.status = 'disabled';
    this.hasPendingChanges = false;

    const initialData = sanitizeBackupDataForDrive(
      this.getLocalData() ?? createEmptyBackupDataPayload()
    );
    this.localRecordsCount = summarizeBackupData(initialData).totalItemsCount;
  }

  attachNetworkListeners(): void {
    if (this.networkListenersAttached || typeof window === 'undefined') return;
    window.addEventListener('online', this.handleOnlineBound);
    window.addEventListener('offline', this.handleOfflineBound);
    this.networkListenersAttached = true;
  }

  dispose(): void {
    this.disposed = true;
    this.clearDebounceTimer();
    if (this.networkListenersAttached && typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnlineBound);
      window.removeEventListener('offline', this.handleOfflineBound);
      this.networkListenersAttached = false;
    }
    this.listeners.clear();
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): AutoSyncStateSnapshot {
    const linked = this.getLinkedFile();
    const isOfficialAuthorizedFile = Boolean(
      linked &&
        linked.fileId.trim() === this.authorizedFileId &&
        linked.fileName.trim() === OFFICIAL_BACKUP_FILENAME
    );
    const meta = describeDriveSyncStatus(this.status);

    return {
      enabled: false,
      autoUploadMode: 'manual_only',
      status: this.status,
      statusLabel: meta.label,
      statusDescription: meta.description,
      hasPendingChanges: this.hasPendingChanges,
      inFlight: this.inFlight,
      queuedResyncAfterFlight: false,
      lastSyncedAt: this.lastSyncedAt,
      lastAttemptAt: this.lastAttemptAt,
      lastError: this.lastError,
      lastErrorCode: this.lastErrorCode,
      lastHttpStatus: this.lastHttpStatus,
      localRecordsCount: this.localRecordsCount,
      remoteRecordsCount: this.knownRemote?.totalRemoteRecords ?? null,
      localDataSha256: this.localDataSha256,
      knownRemote: this.knownRemote,
      linkedFileId: linked?.fileId ?? null,
      linkedFileName: linked?.fileName ?? null,
      isOfficialAuthorizedFile,
      installationId: this.installationId,
      pendingRecovery: this.pendingRecovery,
      recoveryInProgress: this.recoveryInProgress,
      recoverySteps: this.recoverySteps.map((step) => ({ ...step })),
      recoveryError: this.recoveryError,
      recoveryResult: this.recoveryResult,
      pendingConflict: this.pendingConflict,
      pendingManualUpload: this.pendingManualUpload,
      manualUploadPreparing: this.manualUploadPreparing,
      manualUploadInProgress: this.manualUploadInProgress,
      manualUploadError: this.manualUploadError,
      lastManualUploadResult: this.lastManualUploadResult,
      debounceMs: this.debounceMs,
    };
  }

  private emit(): void {
    if (this.disposed) return;
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private setStatus(next: DriveSyncStatus): void {
    this.status = next;
    this.emit();
  }

  private clearDebounceTimer(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private computeRestingStatus(): DriveSyncStatus {
    if (this.pendingConflict || this.pendingRecovery) return 'conflict';
    if (!this.isOnlineFn()) return 'offline';
    if (!this.knownRemote) return 'disabled';
    if (
      this.localDataSha256 &&
      this.knownRemote.dataSha256 === this.localDataSha256 &&
      !this.hasPendingChanges
    ) {
      return 'synced';
    }
    if (this.hasPendingChanges) return 'pending';
    return 'disabled';
  }

  private persistMeta(): void {
    savePersistedSyncMeta(this.storage, {
      knownRemote: this.knownRemote,
      lastSyncedAt: this.lastSyncedAt,
    });
  }

  private isAuthorizedFileLinked(): {
    ok: boolean;
    file?: DriveSelectedFileMetadata;
    reason?: string;
  } {
    const linked = this.getLinkedFile();
    if (!linked?.fileId) {
      return {
        ok: false,
        reason: `Nenhum arquivo vinculado. Selecione "${OFFICIAL_BACKUP_FILENAME}" (${this.authorizedFileId}) pelo Google Picker.`,
      };
    }
    if (linked.fileId.trim() !== this.authorizedFileId) {
      return {
        ok: false,
        reason: `Sincronização bloqueada: somente o File ID oficial (${this.authorizedFileId}) é autorizado.`,
      };
    }
    if (linked.fileName.trim() !== OFFICIAL_BACKUP_FILENAME) {
      return {
        ok: false,
        reason: `Sincronização bloqueada: o nome oficial obrigatório é "${OFFICIAL_BACKUP_FILENAME}".`,
      };
    }
    return { ok: true, file: linked };
  }

  /**
   * Inicializa a assinatura SHA-256 observada localmente sem disparar envio.
   */
  async primeLocalBaseline(data?: BackupDataPayload): Promise<string> {
    const sanitized = sanitizeBackupDataForDrive(data ?? this.getLocalData());
    const sha = await computeBackupDataSha256(sanitized);
    this.localDataSha256 = sha;
    this.lastObservedLocalSha256 = sha;
    this.localRecordsCount = summarizeBackupData(sanitized).totalItemsCount;
    if (this.knownRemote && this.knownRemote.dataSha256 === sha) {
      this.hasPendingChanges = false;
      this.lastSyncedData = sanitized;
    }
    this.emit();
    return sha;
  }

  /**
   * Atualiza o baseline remoto conhecido após leitura ou regularização manual (GET/PATCH verificado).
   */
  recordVerifiedRemoteBaseline(input: {
    fileId: string;
    fileName: string;
    revision: number;
    data: BackupDataPayload;
    dataSha256: string;
    rawSha256: string;
    modifiedTime: string | null;
    verifiedAt?: string;
    markSyncedIfLocalMatches?: boolean;
  }): void {
    const sanitized = sanitizeBackupDataForDrive(input.data);
    const verifiedAt = input.verifiedAt ?? this.nowFn().toISOString();
    this.knownRemote = {
      fileId: input.fileId,
      fileName: input.fileName,
      revision: input.revision,
      dataSha256: input.dataSha256,
      rawSha256: input.rawSha256,
      modifiedTime: input.modifiedTime,
      totalRemoteRecords: summarizeBackupData(sanitized).totalItemsCount,
      verifiedAt,
    };
    this.lastSyncedData = sanitized;
    if (
      input.markSyncedIfLocalMatches !== false &&
      this.localDataSha256 &&
      this.localDataSha256 === input.dataSha256
    ) {
      this.hasPendingChanges = false;
      this.lastSyncedAt = verifiedAt;
      this.status = 'synced';
    }
    this.persistMeta();
    this.emit();
  }

  private createInitialRecoverySteps(): SafeRecoveryStepProgress[] {
    return [
      { id: 'get_remote', label: '1. Nova leitura GET do arquivo remoto', status: 'pending' },
      { id: 'verify_identity', label: '2. Validação do File ID e nome oficial', status: 'pending' },
      { id: 'verify_schema_sha', label: '3. Validação do schema v1 e integridade SHA-256', status: 'pending' },
      { id: 'backup_local_memory', label: '4. Cópia temporária dos dados locais em memória', status: 'pending' },
      { id: 'verify_local_empty', label: '5. Confirmação de que as 7 estruturas locais estão vazias', status: 'pending' },
      { id: 'write_local_storage', label: '6. Restauração das 7 estruturas no localStorage', status: 'pending' },
      { id: 'revalidate_local', label: '7. Revalidação das 7 estruturas locais', status: 'pending' },
      { id: 'compare_final', label: '8. Comparação final de totais e SHA-256 (local × Drive)', status: 'pending' },
    ];
  }

  private updateRecoveryStep(
    id: string,
    status: SafeRecoveryStepProgress['status'],
    detail?: string
  ): void {
    this.recoverySteps = this.recoverySteps.map((step) =>
      step.id === id ? { ...step, status, detail } : step
    );
    this.emit();
  }

  private isLocalEnvironmentStrictlyEmpty(localStateData: BackupDataPayload): {
    empty: boolean;
    stateCount: number;
    storageCount: number;
    storageValid: boolean;
    storageErrors: string[];
    effectiveLocalData: BackupDataPayload;
  } {
    const cleanState = sanitizeBackupDataForDrive(localStateData);
    const stateCount = summarizeBackupData(cleanState).totalItemsCount;

    if (!this.storage) {
      return {
        empty: stateCount === 0,
        stateCount,
        storageCount: 0,
        storageValid: true,
        storageErrors: [],
        effectiveLocalData: cleanState,
      };
    }

    const storageCheck = readAndValidateOfficialProgressFromStorage(this.storage);
    const effectiveLocalData =
      stateCount > 0 ? cleanState : storageCheck.totalRecords > 0 ? storageCheck.data : cleanState;
    return {
      empty: stateCount === 0 && storageCheck.valid && storageCheck.totalRecords === 0,
      stateCount,
      storageCount: storageCheck.totalRecords,
      storageValid: storageCheck.valid,
      storageErrors: storageCheck.errors,
      effectiveLocalData,
    };
  }

  /**
   * Avalia o resultado de uma leitura ao vivo (GET) já validada e atualiza o estado
   * compartilhado (equivalente, oferta de recuperação segura ou conflito para reconciliação).
   */
  async evaluateLiveRemoteRead(input: {
    fileId: string;
    fileName: string;
    revision: number;
    data: BackupDataPayload;
    sha256Status: Sha256ValidationStatus;
    dataSha256: string;
    rawSha256: string;
    modifiedTime: string | null;
    rawParsedRoot: Record<string, unknown>;
    verifiedAt?: string;
    schedulePushIfLocalOnly?: boolean;
  }): Promise<AutoSyncStateSnapshot> {
    if (
      input.fileId.trim() !== this.authorizedFileId ||
      input.fileName.trim() !== OFFICIAL_BACKUP_FILENAME
    ) {
      this.emit();
      return this.getSnapshot();
    }

    const verifiedAt = input.verifiedAt ?? this.nowFn().toISOString();
    const remoteData = sanitizeBackupDataForDrive(input.data);
    const remoteSummary = summarizeBackupData(remoteData);

    const localCheck = this.isLocalEnvironmentStrictlyEmpty(this.getLocalData());
    const localData = localCheck.effectiveLocalData;
    const localSha = await computeBackupDataSha256(localData);
    const localSummary = summarizeBackupData(localData);

    this.localDataSha256 = localSha;
    this.lastObservedLocalSha256 = localSha;
    this.localRecordsCount = localSummary.totalItemsCount;
    this.lastError = null;
    this.lastErrorCode = null;
    this.lastHttpStatus = null;

    if (localSha === input.dataSha256) {
      this.pendingRecovery = null;
      this.pendingConflict = null;
      this.hasPendingChanges = false;
      this.knownRemote = {
        fileId: input.fileId,
        fileName: input.fileName,
        revision: input.revision,
        dataSha256: input.dataSha256,
        rawSha256: input.rawSha256,
        modifiedTime: input.modifiedTime,
        totalRemoteRecords: remoteSummary.totalItemsCount,
        verifiedAt,
      };
      this.lastSyncedData = remoteData;
      this.lastSyncedAt = verifiedAt;
      this.persistMeta();
      this.setStatus('synced');
      return this.getSnapshot();
    }

    // Instalação local estritamente vazia nas 7 estruturas e Drive preenchido
    if (localCheck.empty && remoteSummary.totalItemsCount > 0) {
      this.pendingConflict = null;
      this.hasPendingChanges = false;
      this.knownRemote = {
        fileId: input.fileId,
        fileName: input.fileName,
        revision: input.revision,
        dataSha256: input.dataSha256,
        rawSha256: input.rawSha256,
        modifiedTime: input.modifiedTime,
        totalRemoteRecords: remoteSummary.totalItemsCount,
        verifiedAt,
      };
      this.persistMeta();

      if (input.sha256Status !== 'verified') {
        this.pendingRecovery = null;
        this.lastError =
          'O arquivo remoto possui registros, mas o campo SHA-256 não está confirmado. A recuperação automática foi bloqueada por segurança.';
        this.lastErrorCode = 'SHA256_UNVERIFIED';
        this.lastHttpStatus = null;
        this.setStatus('error');
        return this.getSnapshot();
      }

      this.pendingRecovery = {
        fileId: input.fileId,
        fileName: input.fileName,
        remoteRevision: input.revision,
        remoteSha256Status: input.sha256Status,
        remoteDataSha256: input.dataSha256,
        remoteRawSha256: input.rawSha256,
        remoteModifiedTime: input.modifiedTime,
        remoteData,
        remoteSummary,
        localSummary,
        structureRows: buildRecoveryStructureDiffRows(localData, remoteData),
        detectedAt: verifiedAt,
      };
      this.setStatus('conflict');
      return this.getSnapshot();
    }

    // Local preenchido e Drive vazio
    if (localSummary.totalItemsCount > 0 && remoteSummary.totalItemsCount === 0) {
      this.pendingRecovery = null;
      this.pendingConflict = null;
      this.knownRemote = {
        fileId: input.fileId,
        fileName: input.fileName,
        revision: input.revision,
        dataSha256: input.dataSha256,
        rawSha256: input.rawSha256,
        modifiedTime: input.modifiedTime,
        totalRemoteRecords: 0,
        verifiedAt,
      };
      this.persistMeta();
      this.hasPendingChanges = true;
      // NUNCA agenda envio automático quando local possui dados e o Drive está vazio.
      this.clearDebounceTimer();
      this.setStatus('pending');
      return this.getSnapshot();
    }

    // Há dados locais (ou inconsistência no localStorage) e dados remotos divergentes → reconciliação
    const reconciliation = await reconcileBackupData({
      local: localData,
      remote: remoteData,
      baseData: this.lastSyncedData,
    });

    this.pendingRecovery = null;
    this.knownRemote = {
      fileId: input.fileId,
      fileName: input.fileName,
      revision: input.revision,
      dataSha256: input.dataSha256,
      rawSha256: input.rawSha256,
      modifiedTime: input.modifiedTime,
      totalRemoteRecords: remoteSummary.totalItemsCount,
      verifiedAt,
    };
    this.persistMeta();
    this.pendingConflict = {
      fileId: input.fileId,
      fileName: input.fileName,
      detectedAt: verifiedAt,
      reason: !localCheck.storageValid
        ? `Foram encontradas chaves locais inválidas (${localCheck.storageErrors.join(' ')}). A recuperação direta foi bloqueada para evitar perda de dados.`
        : 'Foram encontrados dados locais e remotos diferentes ao verificar o Google Drive. Nenhuma sobrescrita automática foi executada.',
      localData,
      localDataSha256: localSha,
      localSummary,
      remoteData,
      remoteDataSha256: input.dataSha256,
      remoteRawSha256: input.rawSha256,
      remoteRevision: input.revision,
      remoteModifiedTime: input.modifiedTime,
      remoteSummary,
      reconciliation,
      baseEnvelopeRoot: input.rawParsedRoot,
    };
    this.setStatus('conflict');
    return this.getSnapshot();
  }

  /**
   * Mantido por compatibilidade de assinatura, porém o envio automático para o Google Drive
   * está permanentemente desativado. Toda gravação exige ação e confirmação manual explícita.
   */
  setEnabled(_enabled: boolean): void {
    this.enabled = false;
    savePersistedEnabled(this.storage, false);
    this.clearDebounceTimer();
    this.queuedResyncAfterFlight = false;
    this.setStatus(this.computeRestingStatus());
  }

  /**
   * Executa verificação somente leitura (GET) após a recuperação concluída para confirmar
   * equivalência com o Google Drive, mantendo o envio automático desativado (somente manual).
   */
  async enableAutoSyncAfterRecovery(): Promise<AutoSyncStateSnapshot> {
    this.enabled = false;
    savePersistedEnabled(this.storage, false);
    this.clearDebounceTimer();
    this.queuedResyncAfterFlight = false;
    this.hasPendingChanges = false;
    this.emit();

    const snapshot = await this.checkRemoteOnConnect();
    if (this.recoveryResult && snapshot.status === 'synced') {
      this.recoveryResult = {
        ...this.recoveryResult,
        postRecoveryCheckCompleted: true,
      };
      this.emit();
      return this.getSnapshot();
    }
    return snapshot;
  }

  notifyLinkedFileChanged(): void {
    this.clearDebounceTimer();
    const linked = this.getLinkedFile();
    if (!linked || (this.knownRemote && this.knownRemote.fileId !== linked.fileId)) {
      this.knownRemote = null;
      this.lastSyncedData = null;
      this.pendingRecovery = null;
      this.recoverySteps = [];
      this.recoveryError = null;
      this.recoveryResult = null;
      this.pendingConflict = null;
      this.pendingManualUpload = null;
      this.manualUploadError = null;
      this.lastManualUploadResult = null;
      this.persistMeta();
    }
    this.lastError = null;
    this.lastErrorCode = null;
    this.lastHttpStatus = null;
    this.setStatus(this.computeRestingStatus());
  }

  notifyAuthDisconnected(): void {
    this.clearDebounceTimer();
    this.pendingManualUpload = null;
    if (this.knownRemote || this.hasPendingChanges) {
      this.setStatus('auth_expired');
    } else {
      this.emit();
    }
  }

  /**
   * Ao conectar OAuth, executa exclusivamente verificação somente leitura (GET).
   * Nunca dispara PATCH ou POST automático.
   */
  async notifyAuthConnected(): Promise<AutoSyncStateSnapshot> {
    if (this.disposed) return this.getSnapshot();
    const authCheck = this.isAuthorizedFileLinked();
    if (!authCheck.ok) {
      this.emit();
      return this.getSnapshot();
    }
    return this.checkRemoteOnConnect();
  }

  /**
   * Deve ser chamado sempre que qualquer uma das 7 estruturas oficiais mudar no React.
   * Ignora mudanças sem alteração real no SHA-256 e ignora reações imediatas a restauração/reconciliação.
   */
  async notifyLocalDataChanged(data?: BackupDataPayload): Promise<boolean> {
    if (this.disposed) return false;
    const sanitized = sanitizeBackupDataForDrive(data ?? this.getLocalData());
    const sha = await computeBackupDataSha256(sanitized);
    const totalRecords = summarizeBackupData(sanitized).totalItemsCount;

    this.localRecordsCount = totalRecords;
    this.localDataSha256 = sha;

    // Proteção contra loop infinito disparado pela própria restauração ou reconciliação.
    if (
      this.suppressNotificationsDepth > 0 ||
      (this.suppressedTargetSha256 !== null && sha === this.suppressedTargetSha256)
    ) {
      this.lastObservedLocalSha256 = sha;
      if (this.suppressedTargetSha256 === sha) {
        this.suppressedTargetSha256 = null;
      }
      this.emit();
      return false;
    }

    // Não agenda gravação se o conteúdo canônico das 7 estruturas não mudou.
    if (this.lastObservedLocalSha256 === sha) {
      return false;
    }
    this.lastObservedLocalSha256 = sha;

    if (
      this.knownRemote &&
      this.knownRemote.dataSha256 === sha &&
      !this.pendingConflict &&
      !this.pendingRecovery
    ) {
      this.hasPendingChanges = false;
      this.queuedResyncAfterFlight = false;
      this.clearDebounceTimer();
      this.setStatus('synced');
      return false;
    }

    // Registra divergência local salva no localStorage, mas NUNCA agenda PATCH/POST automático.
    this.hasPendingChanges = true;
    this.queuedResyncAfterFlight = false;
    this.pendingManualUpload = null;
    this.clearDebounceTimer();
    this.lastError = null;
    this.lastErrorCode = null;
    this.lastHttpStatus = null;

    if (this.pendingConflict || this.pendingRecovery) {
      this.setStatus('conflict');
      return false;
    }

    if (!this.knownRemote) {
      this.setStatus('disabled');
      return false;
    }

    if (!this.isOnlineFn()) {
      this.setStatus('offline');
      return false;
    }

    this.setStatus('pending');
    return false;
  }

  /**
   * Aplica dados remotos/reconciliados localmente sem disparar loop de sincronização.
   */
  private applyDataWithoutLoop(data: BackupDataPayload, dataSha256: string): void {
    const sanitized = sanitizeBackupDataForDrive(data);
    this.suppressNotificationsDepth++;
    this.suppressedTargetSha256 = dataSha256;
    this.localDataSha256 = dataSha256;
    this.lastObservedLocalSha256 = dataSha256;
    this.localRecordsCount = summarizeBackupData(sanitized).totalItemsCount;
    try {
      this.applyLocalData(sanitized);
    } finally {
      this.suppressNotificationsDepth = Math.max(0, this.suppressNotificationsDepth - 1);
    }
  }

  /**
   * Verificação não destrutiva executada ao abrir o aplicativo/conectar OAuth:
   * - Lê o arquivo remoto via GET e valida schema + SHA-256.
   * - Se a instalação local estiver vazia e o Drive tiver registros, oferece recuperação.
   * - Se ambos tiverem dados divergentes, prepara reconciliação sem sobrescrever nada.
   */
  async checkRemoteOnConnect(): Promise<AutoSyncStateSnapshot> {
    if (this.disposed) return this.getSnapshot();
    const authFile = this.isAuthorizedFileLinked();
    if (!authFile.ok || !authFile.file) {
      this.emit();
      return this.getSnapshot();
    }
    if (!this.isOnlineFn()) {
      if (this.enabled) this.setStatus('offline');
      return this.getSnapshot();
    }
    const token = this.getAccessToken();
    if (!token) {
      if (this.enabled) this.setStatus('auth_expired');
      return this.getSnapshot();
    }

    this.lastAttemptAt = this.nowFn().toISOString();
    this.lastError = null;
    this.lastErrorCode = null;
    this.lastHttpStatus = null;

    try {
      const remote = await readOfficialBackupFromDrive(authFile.file.fileId, token, {
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
        fetchImpl: this.fetchImpl,
      });
      if (remote.metadata.id !== this.authorizedFileId) {
        throw new DriveApiError(
          'UNAUTHORIZED_FILE_ID',
          `File ID remoto ("${remote.metadata.id}") diverge do oficial autorizado (${this.authorizedFileId}).`
        );
      }
      const remoteRawSha256 = await computeSha256Hex(remote.rawText);
      const remoteValidation = await validateAndSummarizeBackup({
        fileId: remote.metadata.id,
        fileName: remote.metadata.name,
        rawJsonText: remote.rawText,
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
      });

      const verifiedAt = this.nowFn().toISOString();
      this.onRemoteVerified?.({
        kind: 'read_check',
        fileId: remote.metadata.id,
        fileName: remote.metadata.name,
        modifiedTime: remote.metadata.modifiedTime ?? null,
        completedAt: verifiedAt,
      });

      return this.evaluateLiveRemoteRead({
        fileId: remote.metadata.id,
        fileName: remote.metadata.name,
        revision: remoteValidation.envelope.revision,
        data: remoteValidation.envelope.data,
        sha256Status: remoteValidation.sha256Status,
        dataSha256: remoteValidation.computedSha256,
        rawSha256: remoteRawSha256,
        modifiedTime: remote.metadata.modifiedTime ?? null,
        rawParsedRoot: remote.parsedJson as Record<string, unknown>,
        verifiedAt,
        schedulePushIfLocalOnly: false,
      });
    } catch (err) {
      this.handleSyncError(err, false);
      return this.getSnapshot();
    }
  }

  /**
   * Executa envio manual ao Google Drive (respeitando single-flight).
   * Bloqueia imediatamente qualquer chamada sem confirmação manual explícita (`manualConfirmed: true`).
   */
  async flushNow(options?: {
    forceEvenIfDisabled?: boolean;
    manualConfirmed?: boolean;
  }): Promise<AutoSyncStateSnapshot> {
    this.clearDebounceTimer();
    if (this.disposed) return this.getSnapshot();
    if (options?.manualConfirmed !== true) {
      return this.getSnapshot();
    }
    if (this.inFlight && this.activePromise) {
      return this.activePromise;
    }

    const promise = this.executeWriteCycle();
    this.activePromise = promise;
    try {
      return await promise;
    } finally {
      if (this.activePromise === promise) {
        this.activePromise = null;
      }
    }
  }

  private async executeWriteCycle(): Promise<AutoSyncStateSnapshot> {
    if (this.pendingConflict || this.pendingRecovery) {
      this.setStatus('conflict');
      return this.getSnapshot();
    }

    const authFile = this.isAuthorizedFileLinked();
    if (!authFile.ok || !authFile.file) {
      this.lastError = authFile.reason ?? 'Arquivo oficial não vinculado.';
      this.lastErrorCode = 'UNAUTHORIZED_FILE_ID';
      this.lastHttpStatus = null;
      this.setStatus('error');
      return this.getSnapshot();
    }

    if (!this.isOnlineFn()) {
      this.setStatus('offline');
      return this.getSnapshot();
    }

    const token = this.getAccessToken();
    if (!token) {
      this.onAuthExpired?.();
      this.setStatus('auth_expired');
      return this.getSnapshot();
    }

    this.inFlight = true;
    this.queuedResyncAfterFlight = false;
    this.lastAttemptAt = this.nowFn().toISOString();
    this.lastError = null;
    this.lastErrorCode = null;
    this.lastHttpStatus = null;
    this.setStatus('saving');

    let writtenDataSha256: string | null = null;
    let fileId = authFile.file.fileId.trim();

    try {
      // 1. Pré-leitura obrigatória no Google Drive (GET metadados + alt=media)
      const beforeRemote = await readOfficialBackupFromDrive(fileId, token, {
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
        fetchImpl: this.fetchImpl,
      });

      // 2. Conferir File ID e nome oficial
      if (beforeRemote.metadata.id !== this.authorizedFileId) {
        throw new DriveApiError(
          'UNAUTHORIZED_FILE_ID',
          `Operação bloqueada: File ID retornado ("${beforeRemote.metadata.id}") diverge do oficial (${this.authorizedFileId}).`
        );
      }

      // 3. Validar conteúdo remoto e SHA-256
      const beforeRawSha256 = await computeSha256Hex(beforeRemote.rawText);
      const beforeValidation = await validateAndSummarizeBackup({
        fileId: beforeRemote.metadata.id,
        fileName: beforeRemote.metadata.name,
        rawJsonText: beforeRemote.rawText,
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
      });

      // Captura snapshot local limpo imediatamente antes da comparação/envio
      const localSnapshot = sanitizeBackupDataForDrive(this.getLocalData());
      const localDataSha256 = await computeBackupDataSha256(localSnapshot);
      const localSummary = summarizeBackupData(localSnapshot);
      this.localDataSha256 = localDataSha256;
      this.localRecordsCount = localSummary.totalItemsCount;

      // 4. Conteúdo inalterado → nunca executa PATCH desnecessário
      if (localDataSha256 === beforeValidation.computedSha256) {
        const verifiedAt = this.nowFn().toISOString();
        this.knownRemote = {
          fileId: beforeRemote.metadata.id,
          fileName: beforeRemote.metadata.name,
          revision: beforeValidation.envelope.revision,
          dataSha256: beforeValidation.computedSha256,
          rawSha256: beforeRawSha256,
          modifiedTime: beforeRemote.metadata.modifiedTime ?? null,
          totalRemoteRecords: beforeValidation.summary.totalItemsCount,
          verifiedAt,
        };
        this.lastSyncedData = localSnapshot;
        this.lastSyncedAt = verifiedAt;
        this.hasPendingChanges = false;
        this.persistMeta();
        this.onRemoteVerified?.({
          kind: 'read_check',
          fileId: beforeRemote.metadata.id,
          fileName: beforeRemote.metadata.name,
          modifiedTime: beforeRemote.metadata.modifiedTime ?? null,
          completedAt: verifiedAt,
        });
        this.setStatus('synced');
        return this.getSnapshot();
      }

      // 5. Proteção contra sobrescrita: detecta alteração remota por outro dispositivo
      const remoteChangedSinceBaseline =
        this.knownRemote !== null &&
        (beforeValidation.computedSha256 !== this.knownRemote.dataSha256 ||
          beforeValidation.envelope.revision !== this.knownRemote.revision);

      const firstSyncLocalEmptyRemotePopulated =
        this.knownRemote === null &&
        localSummary.totalItemsCount === 0 &&
        beforeValidation.summary.totalItemsCount > 0;

      const firstSyncBothPopulated =
        this.knownRemote === null &&
        localSummary.totalItemsCount > 0 &&
        beforeValidation.summary.totalItemsCount > 0;

      if (firstSyncLocalEmptyRemotePopulated) {
        const cleanRemote = sanitizeBackupDataForDrive(beforeValidation.envelope.data);
        if (beforeValidation.sha256Status === 'verified') {
          this.pendingRecovery = {
            fileId: beforeRemote.metadata.id,
            fileName: beforeRemote.metadata.name,
            remoteRevision: beforeValidation.envelope.revision,
            remoteSha256Status: beforeValidation.sha256Status,
            remoteDataSha256: beforeValidation.computedSha256,
            remoteRawSha256: beforeRawSha256,
            remoteModifiedTime: beforeRemote.metadata.modifiedTime ?? null,
            remoteData: cleanRemote,
            remoteSummary: beforeValidation.summary,
            localSummary,
            structureRows: buildRecoveryStructureDiffRows(localSnapshot, cleanRemote),
            detectedAt: this.nowFn().toISOString(),
          };
          this.queuedResyncAfterFlight = false;
          this.setStatus('conflict');
        } else {
          this.pendingRecovery = null;
          this.lastError =
            'O arquivo remoto possui registros, mas o campo SHA-256 não está confirmado. Envio e recuperação foram bloqueados.';
          this.lastErrorCode = 'SHA256_UNVERIFIED';
          this.queuedResyncAfterFlight = false;
          this.setStatus('error');
        }
        return this.getSnapshot();
      }

      if (remoteChangedSinceBaseline || firstSyncBothPopulated) {
        const reconciliation = await reconcileBackupData({
          local: localSnapshot,
          remote: beforeValidation.envelope.data,
          baseData: this.lastSyncedData,
        });
        this.pendingConflict = {
          fileId: beforeRemote.metadata.id,
          fileName: beforeRemote.metadata.name,
          detectedAt: this.nowFn().toISOString(),
          reason: remoteChangedSinceBaseline
            ? `O arquivo remoto foi alterado por outro dispositivo (revisão ${this.knownRemote?.revision ?? 0} → ${beforeValidation.envelope.revision}) desde a última sincronização.`
            : 'Existem dados locais e no Google Drive sem sincronização prévia nesta sessão.',
          localData: localSnapshot,
          localDataSha256,
          localSummary,
          remoteData: sanitizeBackupDataForDrive(beforeValidation.envelope.data),
          remoteDataSha256: beforeValidation.computedSha256,
          remoteRawSha256: beforeRawSha256,
          remoteRevision: beforeValidation.envelope.revision,
          remoteModifiedTime: beforeRemote.metadata.modifiedTime ?? null,
          remoteSummary: beforeValidation.summary,
          reconciliation,
          baseEnvelopeRoot: beforeRemote.parsedJson as Record<string, unknown>,
        };
        this.queuedResyncAfterFlight = false;
        this.setStatus('conflict');
        return this.getSnapshot();
      }

      // 6. Gera envelope oficial v1, calcula SHA-256 e pré-valida antes do PATCH
      const built = await buildOfficialBackupEnvelopeV1({
        fileId,
        fileName: OFFICIAL_BACKUP_FILENAME,
        data: localSnapshot,
        previousRevision: Math.max(
          beforeValidation.envelope.revision,
          this.knownRemote?.revision ?? 0
        ),
        installationId: this.installationId,
        nowIso: this.nowFn().toISOString(),
        existingRemoteRoot: beforeRemote.parsedJson as Record<string, unknown>,
      });

      // 7. PATCH exclusivo no conteúdo do arquivo existente (mesmo File ID)
      await updateDriveFileContentOnly(fileId, built.rawJsonText, token, {
        fetchImpl: this.fetchImpl,
      });

      // 8. Releitura independente pós-gravação (GET) + validação completa de SHA-256
      const afterRemote = await readOfficialBackupFromDrive(fileId, token, {
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
        fetchImpl: this.fetchImpl,
      });

      if (
        afterRemote.metadata.id !== this.authorizedFileId ||
        afterRemote.metadata.name !== OFFICIAL_BACKUP_FILENAME
      ) {
        throw new DriveApiError(
          'INTEGRITY_MISMATCH',
          `Divergência de identidade após gravação (${afterRemote.metadata.id} / ${afterRemote.metadata.name}).`
        );
      }

      const afterRawSha256 = await computeSha256Hex(afterRemote.rawText);
      const afterValidation = await validateAndSummarizeBackup({
        fileId: afterRemote.metadata.id,
        fileName: afterRemote.metadata.name,
        rawJsonText: afterRemote.rawText,
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
      });

      if (
        afterRawSha256 !== built.rawSha256 ||
        !afterValidation.valid ||
        afterValidation.sha256Status !== 'verified' ||
        afterValidation.computedSha256 !== built.dataSha256
      ) {
        throw new DriveApiError(
          'INTEGRITY_MISMATCH',
          'Falha na verificação SHA-256 após releitura independente do Google Drive. O status não foi marcado como Sincronizado.'
        );
      }

      const verifiedAt = this.nowFn().toISOString();
      writtenDataSha256 = built.dataSha256;
      this.knownRemote = {
        fileId: afterRemote.metadata.id,
        fileName: afterRemote.metadata.name,
        revision: afterValidation.envelope.revision,
        dataSha256: afterValidation.computedSha256,
        rawSha256: afterRawSha256,
        modifiedTime: afterRemote.metadata.modifiedTime ?? null,
        totalRemoteRecords: afterValidation.summary.totalItemsCount,
        verifiedAt,
      };
      this.lastSyncedData = built.sanitizedData;
      this.lastSyncedAt = verifiedAt;
      this.persistMeta();

      this.onRemoteVerified?.({
        kind: 'sync_write',
        fileId: afterRemote.metadata.id,
        fileName: afterRemote.metadata.name,
        modifiedTime: afterRemote.metadata.modifiedTime ?? null,
        completedAt: verifiedAt,
      });

      // Verifica se surgiram novas alterações locais enquanto o PATCH estava em andamento
      const latestLocal = sanitizeBackupDataForDrive(this.getLocalData());
      const latestLocalSha = await computeBackupDataSha256(latestLocal);
      this.localDataSha256 = latestLocalSha;
      this.localRecordsCount = summarizeBackupData(latestLocal).totalItemsCount;

      if (latestLocalSha !== writtenDataSha256) {
        this.hasPendingChanges = true;
        this.queuedResyncAfterFlight = false;
        this.setStatus('pending');
      } else {
        this.hasPendingChanges = false;
        this.queuedResyncAfterFlight = false;
        this.setStatus('synced');
      }
      return this.getSnapshot();
    } catch (err) {
      this.handleSyncError(err, true);
      return this.getSnapshot();
    } finally {
      this.inFlight = false;
      this.queuedResyncAfterFlight = false;
      this.emit();
    }
  }

  /**
   * Etapa 1 do envio manual seguro (somente leitura GET):
   * - Realiza nova leitura GET do arquivo remoto oficial.
   * - Confere File ID, nome oficial, schema v1, revisão e SHA-256.
   * - Guarda cópia completa em memória do conteúdo remoto anterior.
   * - Calcula o resumo das diferenças nas 7 estruturas oficiais para exibição e confirmação explícita.
   */
  async prepareManualUpload(): Promise<PendingManualUpload | null> {
    if (this.disposed || this.manualUploadPreparing || this.manualUploadInProgress || this.inFlight) {
      return this.pendingManualUpload;
    }

    const authFile = this.isAuthorizedFileLinked();
    if (!authFile.ok || !authFile.file) {
      this.manualUploadError = authFile.reason ?? 'Arquivo oficial não vinculado.';
      this.emit();
      return null;
    }

    if (!this.isOnlineFn()) {
      this.manualUploadError =
        'Sem conexão com a internet para consultar o Google Drive antes do envio manual.';
      this.setStatus('offline');
      return null;
    }

    const token = this.getAccessToken();
    if (!token) {
      this.onAuthExpired?.();
      this.manualUploadError =
        'Autorização Google ausente ou expirada. Renove a autorização antes de preparar o envio manual.';
      this.setStatus('auth_expired');
      return null;
    }

    this.manualUploadPreparing = true;
    this.manualUploadError = null;
    this.pendingManualUpload = null;
    this.lastAttemptAt = this.nowFn().toISOString();
    this.emit();

    try {
      const remote = await readOfficialBackupFromDrive(authFile.file.fileId, token, {
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
        fetchImpl: this.fetchImpl,
      });

      if (remote.metadata.id !== this.authorizedFileId) {
        throw new DriveApiError(
          'UNAUTHORIZED_FILE_ID',
          `File ID remoto ("${remote.metadata.id}") diverge do oficial (${this.authorizedFileId}).`
        );
      }
      if (remote.metadata.name !== OFFICIAL_BACKUP_FILENAME) {
        throw new DriveApiError(
          'INVALID_FILENAME',
          `Nome remoto ("${remote.metadata.name}") diverge do oficial "${OFFICIAL_BACKUP_FILENAME}".`
        );
      }

      const remoteRawSha256 = await computeSha256Hex(remote.rawText);
      const validation = await validateAndSummarizeBackup({
        fileId: remote.metadata.id,
        fileName: remote.metadata.name,
        rawJsonText: remote.rawText,
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
      });

      const remoteCleanData = sanitizeBackupDataForDrive(validation.envelope.data);
      const localSnapshot = sanitizeBackupDataForDrive(this.getLocalData());
      const localDataSha256 = await computeBackupDataSha256(localSnapshot);
      const localSummary = summarizeBackupData(localSnapshot);
      const preparedAt = this.nowFn().toISOString();

      this.localDataSha256 = localDataSha256;
      this.localRecordsCount = localSummary.totalItemsCount;

      if (localDataSha256 === validation.computedSha256) {
        this.knownRemote = {
          fileId: remote.metadata.id,
          fileName: remote.metadata.name,
          revision: validation.envelope.revision,
          dataSha256: validation.computedSha256,
          rawSha256: remoteRawSha256,
          modifiedTime: remote.metadata.modifiedTime ?? null,
          totalRemoteRecords: validation.summary.totalItemsCount,
          verifiedAt: preparedAt,
        };
        this.lastSyncedData = localSnapshot;
        this.lastSyncedAt = preparedAt;
        this.hasPendingChanges = false;
        this.pendingConflict = null;
        this.pendingRecovery = null;
        this.pendingManualUpload = null;
        this.persistMeta();
        this.setStatus('synced');
        return null;
      }

      const remoteChangedSinceBaseline =
        this.knownRemote !== null &&
        (validation.envelope.revision !== this.knownRemote.revision ||
          validation.computedSha256 !== this.knownRemote.dataSha256);
      const remoteHasRecordsWithoutBaseline =
        this.knownRemote === null && validation.summary.totalItemsCount > 0;
      const remoteHasRecords = validation.summary.totalItemsCount > 0;

      const isRemoteNewerOrDivergent =
        remoteChangedSinceBaseline || remoteHasRecordsWithoutBaseline || remoteHasRecords;

      let divergenceReason: string | null = null;
      if (remoteChangedSinceBaseline) {
        divergenceReason = `O arquivo no Google Drive mudou desde a última verificação (revisão ${this.knownRemote?.revision ?? 0} → ${validation.envelope.revision}). Confirme explicitamente que deseja substituir a versão remota.`;
      } else if (remoteHasRecords) {
        divergenceReason = `O Google Drive contém ${validation.summary.totalItemsCount} registro(s) (revisão ${validation.envelope.revision}). Uma cópia completa em memória será preservada antes da gravação manual.`;
      }

      const pending: PendingManualUpload = {
        fileId: remote.metadata.id,
        fileName: remote.metadata.name,
        preparedAt,
        remoteRevision: validation.envelope.revision,
        remoteModifiedTime: remote.metadata.modifiedTime ?? null,
        remoteSha256Status: validation.sha256Status,
        remoteDataSha256: validation.computedSha256,
        remoteRawSha256,
        previousRemoteRawText: remote.rawText,
        remoteSummary: validation.summary,
        localDataSha256,
        localSummary,
        structureRows: buildRecoveryStructureDiffRows(localSnapshot, remoteCleanData),
        isRemoteNewerOrDivergent,
        divergenceReason,
      };

      this.pendingManualUpload = pending;
      this.emit();
      return pending;
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Falha ao consultar o Google Drive para preparar o envio manual.';
      this.manualUploadError = message;
      this.handleSyncError(err, this.hasPendingChanges);
      return null;
    } finally {
      this.manualUploadPreparing = false;
      this.emit();
    }
  }

  cancelManualUpload(): void {
    this.pendingManualUpload = null;
    this.manualUploadError = null;
    this.emit();
  }

  /**
   * Etapa 2 do envio manual seguro (PATCH ?uploadType=media no mesmo File ID):
   * - Exige pré-visualização ativa (`prepareManualUpload()`).
   * - Exige confirmação explícita de sobrescrita quando o Drive contém dados ou versão mais recente.
   * - Faz nova leitura GET imediata para garantir que revisão e SHA-256 não mudaram durante a confirmação.
   * - Mantém cópia integral do JSON remoto anterior em memória no resultado retornado.
   * - Valida o arquivo novamente via GET independente + SHA-256 após o PATCH.
   */
  async confirmManualUpload(options: {
    expectedRemoteRevision: number;
    expectedRemoteDataSha256: string;
    acknowledgeRemoteOverwrite?: boolean;
  }): Promise<ManualUploadResult | null> {
    if (this.disposed || this.manualUploadInProgress || this.inFlight) {
      return null;
    }

    const pending = this.pendingManualUpload;
    if (!pending) {
      this.manualUploadError =
        'Prepare e revise as diferenças antes de confirmar o envio manual ao Google Drive.';
      this.emit();
      return null;
    }

    if (
      pending.remoteRevision !== options.expectedRemoteRevision ||
      pending.remoteDataSha256 !== options.expectedRemoteDataSha256
    ) {
      this.manualUploadError =
        'A revisão ou o SHA-256 informado não corresponde à pré-visualização atual. Revise novamente antes de enviar.';
      this.emit();
      return null;
    }

    if (pending.isRemoteNewerOrDivergent && !options.acknowledgeRemoteOverwrite) {
      this.manualUploadError =
        'Confirme explicitamente a substituição do conteúdo existente no Google Drive antes de gravar.';
      this.emit();
      return null;
    }

    const authFile = this.isAuthorizedFileLinked();
    if (!authFile.ok || !authFile.file) {
      this.manualUploadError = authFile.reason ?? 'Arquivo oficial não vinculado.';
      this.emit();
      return null;
    }

    if (!this.isOnlineFn()) {
      this.manualUploadError = 'Sem conexão com a internet. Nenhum dado foi enviado ao Drive.';
      this.setStatus('offline');
      return null;
    }

    const token = this.getAccessToken();
    if (!token) {
      this.onAuthExpired?.();
      this.manualUploadError =
        'Autorização Google ausente ou expirada. Renove a autorização antes de confirmar o envio.';
      this.setStatus('auth_expired');
      return null;
    }

    this.inFlight = true;
    this.manualUploadInProgress = true;
    this.manualUploadError = null;
    this.lastAttemptAt = this.nowFn().toISOString();
    this.setStatus('saving');

    try {
      // 1. Releitura GET imediatamente antes do PATCH para impedir sobrescrita silenciosa de versão mais recente
      const freshRemote = await readOfficialBackupFromDrive(authFile.file.fileId, token, {
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
        fetchImpl: this.fetchImpl,
      });

      if (freshRemote.metadata.id !== this.authorizedFileId) {
        throw new DriveApiError(
          'UNAUTHORIZED_FILE_ID',
          `File ID remoto ("${freshRemote.metadata.id}") diverge do oficial (${this.authorizedFileId}).`
        );
      }
      if (freshRemote.metadata.name !== OFFICIAL_BACKUP_FILENAME) {
        throw new DriveApiError(
          'INVALID_FILENAME',
          `Nome remoto ("${freshRemote.metadata.name}") diverge do oficial "${OFFICIAL_BACKUP_FILENAME}".`
        );
      }

      const freshRawSha256 = await computeSha256Hex(freshRemote.rawText);
      const freshValidation = await validateAndSummarizeBackup({
        fileId: freshRemote.metadata.id,
        fileName: freshRemote.metadata.name,
        rawJsonText: freshRemote.rawText,
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
      });

      if (
        freshValidation.envelope.revision !== options.expectedRemoteRevision ||
        freshValidation.computedSha256 !== options.expectedRemoteDataSha256
      ) {
        this.pendingManualUpload = null;
        this.manualUploadError = `O arquivo no Google Drive foi atualizado por outra sessão durante a confirmação (revisão ${options.expectedRemoteRevision} → ${freshValidation.envelope.revision}). O envio foi cancelado sem sobrescrever. Prepare o envio novamente para revisar as novas diferenças.`;
        this.setStatus('conflict');
        return null;
      }

      // 2. Preserva cópia integral dos dados anteriores em memória antes do PATCH
      const previousRemoteRawText = freshRemote.rawText;
      const previousRemoteRawSha256 = freshRawSha256;
      const previousRemoteDataSha256 = freshValidation.computedSha256;
      const revisionBefore = freshValidation.envelope.revision;
      const remoteRecordsBefore = freshValidation.summary.totalItemsCount;

      // 3. Gera envelope oficial v1 validado mantendo o mesmo File ID
      const localSnapshot = sanitizeBackupDataForDrive(this.getLocalData());
      const built = await buildOfficialBackupEnvelopeV1({
        fileId: this.authorizedFileId,
        fileName: OFFICIAL_BACKUP_FILENAME,
        data: localSnapshot,
        previousRevision: revisionBefore,
        installationId: this.installationId,
        nowIso: this.nowFn().toISOString(),
        existingRemoteRoot: freshRemote.parsedJson as Record<string, unknown>,
      });

      // 4. PATCH exclusivo no conteúdo do arquivo existente (NUNCA POST)
      await updateDriveFileContentOnly(this.authorizedFileId, built.rawJsonText, token, {
        fetchImpl: this.fetchImpl,
      });

      // 5. Releitura independente pós-gravação (GET) + validação de File ID, nome e SHA-256
      const afterRemote = await readOfficialBackupFromDrive(this.authorizedFileId, token, {
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
        fetchImpl: this.fetchImpl,
      });

      if (
        afterRemote.metadata.id !== this.authorizedFileId ||
        afterRemote.metadata.name !== OFFICIAL_BACKUP_FILENAME
      ) {
        throw new DriveApiError(
          'INTEGRITY_MISMATCH',
          `Divergência de identidade após gravação manual (${afterRemote.metadata.id} / ${afterRemote.metadata.name}).`
        );
      }

      const afterRawSha256 = await computeSha256Hex(afterRemote.rawText);
      const afterValidation = await validateAndSummarizeBackup({
        fileId: afterRemote.metadata.id,
        fileName: afterRemote.metadata.name,
        rawJsonText: afterRemote.rawText,
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
      });

      if (
        afterRawSha256 !== built.rawSha256 ||
        !afterValidation.valid ||
        afterValidation.sha256Status !== 'verified' ||
        afterValidation.computedSha256 !== built.dataSha256
      ) {
        throw new DriveApiError(
          'INTEGRITY_MISMATCH',
          'Falha na verificação SHA-256 após releitura independente do Google Drive. Cópia anterior preservada em memória.'
        );
      }

      const completedAt = this.nowFn().toISOString();
      this.knownRemote = {
        fileId: afterRemote.metadata.id,
        fileName: afterRemote.metadata.name,
        revision: afterValidation.envelope.revision,
        dataSha256: afterValidation.computedSha256,
        rawSha256: afterRawSha256,
        modifiedTime: afterRemote.metadata.modifiedTime ?? null,
        totalRemoteRecords: afterValidation.summary.totalItemsCount,
        verifiedAt: completedAt,
      };
      this.lastSyncedData = built.sanitizedData;
      this.lastSyncedAt = completedAt;
      this.localDataSha256 = built.dataSha256;
      this.lastObservedLocalSha256 = built.dataSha256;
      this.localRecordsCount = summarizeBackupData(built.sanitizedData).totalItemsCount;
      this.hasPendingChanges = false;
      this.pendingConflict = null;
      this.pendingRecovery = null;
      this.pendingManualUpload = null;
      this.persistMeta();

      const result: ManualUploadResult = {
        fileId: afterRemote.metadata.id,
        fileName: afterRemote.metadata.name,
        completedAt,
        revisionBefore,
        revisionAfter: afterValidation.envelope.revision,
        previousRemoteRawSha256,
        previousRemoteDataSha256,
        previousRemoteRawText,
        newDataSha256: afterValidation.computedSha256,
        newRawSha256: afterRawSha256,
        remoteModifiedTime: afterRemote.metadata.modifiedTime ?? null,
        remoteRecordsBefore,
        remoteRecordsAfter: afterValidation.summary.totalItemsCount,
        localRecordsCount: this.localRecordsCount,
        postCreated: false,
        manualConfirmed: true,
        postWriteGetVerified: true,
      };
      this.lastManualUploadResult = result;

      this.onRemoteVerified?.({
        kind: 'sync_write',
        fileId: afterRemote.metadata.id,
        fileName: afterRemote.metadata.name,
        modifiedTime: afterRemote.metadata.modifiedTime ?? null,
        completedAt,
      });

      this.setStatus('synced');
      return result;
    } catch (err) {
      this.manualUploadError =
        err instanceof Error
          ? err.message
          : 'Falha durante o envio manual para o Google Drive. Cópia anterior preservada em memória.';
      this.handleSyncError(err, true);
      return null;
    } finally {
      this.inFlight = false;
      this.manualUploadInProgress = false;
      this.queuedResyncAfterFlight = false;
      this.emit();
    }
  }

  private handleSyncError(err: unknown, keepPending: boolean): void {
    if (keepPending) {
      this.hasPendingChanges = true;
    }

    if (!this.isOnlineFn()) {
      this.lastError =
        'Sem conexão com a internet. As alterações foram preservadas localmente.';
      this.lastErrorCode = 'NETWORK_ERROR';
      this.lastHttpStatus = null;
      this.setStatus('offline');
      return;
    }

    if (err instanceof DriveApiError) {
      this.lastError = err.message;
      this.lastErrorCode = err.code;
      this.lastHttpStatus = err.status ?? null;
      if (err.code === 'NETWORK_ERROR') {
        this.setStatus('offline');
        return;
      }
      if (err.code === 'AUTH_EXPIRED' || err.code === 'AUTH_REQUIRED') {
        this.onAuthExpired?.();
        this.setStatus('auth_expired');
        return;
      }
      if (err.code === 'CONFLICT') {
        this.setStatus('conflict');
        return;
      }
      this.setStatus('error');
      return;
    }

    if (err instanceof BackupValidationError) {
      this.lastError = err.message;
      this.lastErrorCode = err.code;
      this.lastHttpStatus = null;
      this.setStatus('error');
      return;
    }

    this.lastError =
      err instanceof Error
        ? err.message
        : 'Erro inesperado durante a sincronização com o Google Drive.';
    this.lastErrorCode = 'UNKNOWN_ERROR';
    this.lastHttpStatus = null;
    this.setStatus('error');
  }

  /**
   * Executa o procedimento seguro e verificado de recuperação em navegador vazio:
   * 1. Nova leitura GET do arquivo remoto.
   * 2. Validação do File ID e nome oficial.
   * 3. Validação do schema v1 e SHA-256 confirmado.
   * 4. Cópia temporária dos dados locais em memória (para rollback).
   * 5. Confirmação de que as 7 estruturas locais estão vazias (caso contrário,
   *    aborta sem sobrescrever e encaminha para reconciliação).
   * 6. Restauração das 7 estruturas remotas no localStorage e no estado React sem loop.
   * 7. Releitura e revalidação das 7 estruturas locais no localStorage.
   * 8. Comparação final de totais e SHA-256 canônico (local × Drive).
   * 9. Confirmação "Recuperação concluída" — nunca executa PATCH ou POST.
   */
  async executeSafeRemoteRecovery(): Promise<SafeRemoteRecoveryResult | null> {
    if (this.disposed || this.recoveryInProgress) return this.recoveryResult;

    const authFile = this.isAuthorizedFileLinked();
    if (!authFile.ok || !authFile.file) {
      this.recoveryError = authFile.reason ?? 'Arquivo oficial não vinculado.';
      this.emit();
      return null;
    }

    if (!this.isOnlineFn()) {
      this.recoveryError = 'Sem conexão com a internet para realizar a nova leitura GET.';
      if (this.enabled) this.setStatus('offline');
      else this.emit();
      return null;
    }

    const token = this.getAccessToken();
    if (!token) {
      this.onAuthExpired?.();
      this.recoveryError = 'Autorização Google ausente ou expirada. Reconecte antes de recuperar.';
      this.setStatus('auth_expired');
      return null;
    }

    this.clearDebounceTimer();
    this.recoveryInProgress = true;
    this.recoveryError = null;
    this.recoveryResult = null;
    this.recoverySteps = this.createInitialRecoverySteps();
    this.lastAttemptAt = this.nowFn().toISOString();
    this.emit();

    let previousLocalState: BackupDataPayload | null = null;
    let previousLocalSha: string | null = null;
    let previousRawStorage: Record<string, string | null> | null = null;
    let currentStepId = 'get_remote';
    let localMutated = false;

    const rollbackLocal = () => {
      if (!localMutated) return;
      if (this.storage && previousRawStorage) {
        try {
          restoreRawOfficialProgressStorage(this.storage, previousRawStorage);
        } catch {
          // ignore secondary rollback failure
        }
      }
      if (previousLocalState && previousLocalSha !== null) {
        this.applyDataWithoutLoop(previousLocalState, previousLocalSha);
      }
      localMutated = false;
    };

    try {
      // Etapa 1: Nova leitura GET ao vivo do arquivo remoto
      this.updateRecoveryStep('get_remote', 'running');
      const remote = await readOfficialBackupFromDrive(authFile.file.fileId, token, {
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
        fetchImpl: this.fetchImpl,
      });
      this.updateRecoveryStep(
        'get_remote',
        'done',
        `${new TextEncoder().encode(remote.rawText).byteLength} bytes lidos via GET.`
      );

      // Etapa 2: Validar File ID e nome oficial
      currentStepId = 'verify_identity';
      this.updateRecoveryStep('verify_identity', 'running');
      if (remote.metadata.id !== this.authorizedFileId) {
        throw new DriveApiError(
          'UNAUTHORIZED_FILE_ID',
          `File ID remoto ("${remote.metadata.id}") diverge do oficial (${this.authorizedFileId}).`
        );
      }
      if (remote.metadata.name !== OFFICIAL_BACKUP_FILENAME) {
        throw new DriveApiError(
          'INVALID_FILENAME',
          `Nome remoto ("${remote.metadata.name}") diverge do oficial "${OFFICIAL_BACKUP_FILENAME}".`
        );
      }
      this.updateRecoveryStep(
        'verify_identity',
        'done',
        `${remote.metadata.name} (${remote.metadata.id})`
      );

      // Etapa 3: Validar schema v1 e SHA-256 confirmado
      currentStepId = 'verify_schema_sha';
      this.updateRecoveryStep('verify_schema_sha', 'running');
      const remoteRawSha256 = await computeSha256Hex(remote.rawText);
      const remoteValidation = await validateAndSummarizeBackup({
        fileId: remote.metadata.id,
        fileName: remote.metadata.name,
        rawJsonText: remote.rawText,
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
      });
      if (remoteValidation.sha256Status !== 'verified') {
        throw new BackupValidationError(
          'SHA256_MISMATCH',
          'O arquivo remoto não possui SHA-256 confirmado. Recuperação interrompida.'
        );
      }
      if (remoteValidation.summary.totalItemsCount === 0) {
        this.updateRecoveryStep(
          'verify_schema_sha',
          'done',
          'Arquivo oficial válido, porém vazio (0 registros). Nenhuma restauração necessária.'
        );
        this.pendingRecovery = null;
        await this.evaluateLiveRemoteRead({
          fileId: remote.metadata.id,
          fileName: remote.metadata.name,
          revision: remoteValidation.envelope.revision,
          data: remoteValidation.envelope.data,
          sha256Status: remoteValidation.sha256Status,
          dataSha256: remoteValidation.computedSha256,
          rawSha256: remoteRawSha256,
          modifiedTime: remote.metadata.modifiedTime ?? null,
          rawParsedRoot: remote.parsedJson as Record<string, unknown>,
          schedulePushIfLocalOnly: false,
        });
        return null;
      }
      this.updateRecoveryStep(
        'verify_schema_sha',
        'done',
        `v${remoteValidation.envelope.schemaVersion}, rev. ${remoteValidation.envelope.revision}, SHA-256 ${remoteValidation.computedSha256.slice(0, 12)}…`
      );

      // Etapa 4: Cópia temporária dos dados locais existentes em memória
      currentStepId = 'backup_local_memory';
      this.updateRecoveryStep('backup_local_memory', 'running');
      previousLocalState = sanitizeBackupDataForDrive(this.getLocalData());
      previousLocalSha = await computeBackupDataSha256(previousLocalState);
      previousRawStorage = this.storage
        ? captureRawOfficialProgressStorage(this.storage)
        : null;
      const localCountBefore = summarizeBackupData(previousLocalState).totalItemsCount;
      this.updateRecoveryStep(
        'backup_local_memory',
        'done',
        `Snapshot temporário salvo em memória (${localCountBefore} registro(s)).`
      );

      // Etapa 5: Confirmar que as 7 estruturas locais estão estritamente vazias
      currentStepId = 'verify_local_empty';
      this.updateRecoveryStep('verify_local_empty', 'running');
      const localCheck = this.isLocalEnvironmentStrictlyEmpty(previousLocalState);
      if (!localCheck.empty) {
        const message = !localCheck.storageValid
          ? 'Foram detectados dados inválidos no localStorage. A restauração direta foi interrompida e encaminhada para reconciliação.'
          : `Foram detectados dados locais existentes (${Math.max(localCheck.stateCount, localCheck.storageCount)} registro(s)). A restauração destrutiva foi bloqueada e encaminhada para reconciliação.`;
        this.updateRecoveryStep('verify_local_empty', 'error', message);
        this.recoveryError = message;
        await this.evaluateLiveRemoteRead({
          fileId: remote.metadata.id,
          fileName: remote.metadata.name,
          revision: remoteValidation.envelope.revision,
          data: remoteValidation.envelope.data,
          sha256Status: remoteValidation.sha256Status,
          dataSha256: remoteValidation.computedSha256,
          rawSha256: remoteRawSha256,
          modifiedTime: remote.metadata.modifiedTime ?? null,
          rawParsedRoot: remote.parsedJson as Record<string, unknown>,
          schedulePushIfLocalOnly: false,
        });
        return null;
      }
      this.updateRecoveryStep('verify_local_empty', 'done', '0 registros nas 7 estruturas locais.');

      // Etapa 6: Restaurar as 7 estruturas remotas no localStorage e no estado React sem loop
      currentStepId = 'write_local_storage';
      this.updateRecoveryStep('write_local_storage', 'running');
      const remoteCleanData = sanitizeBackupDataForDrive(remoteValidation.envelope.data);
      localMutated = true;
      if (this.storage) {
        writeOfficialProgressToStorage(this.storage, remoteCleanData);
      }
      this.applyDataWithoutLoop(remoteCleanData, remoteValidation.computedSha256);
      this.updateRecoveryStep(
        'write_local_storage',
        'done',
        `7 estruturas restauradas (${remoteValidation.summary.totalItemsCount} registro(s)) sem alterar preferências de interface.`
      );

      // Etapa 7: Validar novamente as 7 estruturas locais
      currentStepId = 'revalidate_local';
      this.updateRecoveryStep('revalidate_local', 'running');
      const revalidated = this.storage
        ? readAndValidateOfficialProgressFromStorage(this.storage, {
            requireAllKeysPresent: true,
          })
        : {
            valid: true,
            data: sanitizeBackupDataForDrive(this.getLocalData()),
            totalRecords: summarizeBackupData(
              sanitizeBackupDataForDrive(this.getLocalData())
            ).totalItemsCount,
            errors: [] as string[],
          };
      if (!revalidated.valid) {
        throw new Error(
          `Falha ao revalidar as estruturas locais restauradas: ${revalidated.errors.join(' ')}`
        );
      }
      this.updateRecoveryStep(
        'revalidate_local',
        'done',
        `7/7 estruturas locais íntegras (${revalidated.totalRecords} registro(s)).`
      );

      // Etapa 8: Comparar totais e conteúdos (SHA-256 canônico) entre local e Drive
      currentStepId = 'compare_final';
      this.updateRecoveryStep('compare_final', 'running');
      const localShaAfter = await computeBackupDataSha256(revalidated.data);
      const structureRows = buildRecoveryStructureDiffRows(
        revalidated.data,
        remoteCleanData
      );
      const sha256Match = localShaAfter === remoteValidation.computedSha256;
      const totalsMatch =
        revalidated.totalRecords === remoteValidation.summary.totalItemsCount &&
        structureRows.every((row) => row.matches);

      if (!sha256Match || !totalsMatch) {
        throw new DriveApiError(
          'INTEGRITY_MISMATCH',
          'Divergência detectada na comparação final entre os dados restaurados localmente e o Google Drive. O estado anterior foi restaurado da cópia em memória.'
        );
      }
      this.updateRecoveryStep(
        'compare_final',
        'done',
        `Equivalência confirmada: ${revalidated.totalRecords} local = ${remoteValidation.summary.totalItemsCount} Drive (SHA-256 idêntico).`
      );

      // Etapa 9: Confirmar conclusão (zero PATCH/POST)
      const completedAt = this.nowFn().toISOString();
      this.pendingRecovery = null;
      this.pendingConflict = null;
      this.hasPendingChanges = false;
      this.queuedResyncAfterFlight = false;
      this.localDataSha256 = localShaAfter;
      this.lastObservedLocalSha256 = localShaAfter;
      this.localRecordsCount = revalidated.totalRecords;
      this.knownRemote = {
        fileId: remote.metadata.id,
        fileName: remote.metadata.name,
        revision: remoteValidation.envelope.revision,
        dataSha256: remoteValidation.computedSha256,
        rawSha256: remoteRawSha256,
        modifiedTime: remote.metadata.modifiedTime ?? null,
        totalRemoteRecords: remoteValidation.summary.totalItemsCount,
        verifiedAt: completedAt,
      };
      this.lastSyncedData = remoteCleanData;
      this.lastSyncedAt = completedAt;
      this.persistMeta();

      const result: SafeRemoteRecoveryResult = {
        fileId: remote.metadata.id,
        fileName: remote.metadata.name,
        completedAt,
        remoteRevision: remoteValidation.envelope.revision,
        remoteModifiedTime: remote.metadata.modifiedTime ?? null,
        remoteDataSha256: remoteValidation.computedSha256,
        localDataSha256After: localShaAfter,
        remoteRawSha256,
        sha256Match: true,
        totalsMatch: true,
        totalLocalRecordsBefore: localCountBefore,
        totalLocalRecordsAfter: revalidated.totalRecords,
        totalRemoteRecords: remoteValidation.summary.totalItemsCount,
        structureRows,
        patchExecuted: false,
        postExecuted: false,
        postRecoveryCheckCompleted: false,
        steps: this.recoverySteps.map((step) => ({ ...step })),
      };
      this.recoveryResult = result;
      this.setStatus('synced');
      return result;
    } catch (err) {
      rollbackLocal();
      const message =
        err instanceof Error
          ? err.message
          : 'Falha inesperada durante a recuperação segura do backup.';
      this.updateRecoveryStep(currentStepId, 'error', message);
      this.recoveryError = message;
      this.recoveryResult = null;
      if (err instanceof DriveApiError && err.code === 'AUTH_EXPIRED') {
        this.onAuthExpired?.();
        this.setStatus('auth_expired');
      } else if (err instanceof DriveApiError && err.code === 'NETWORK_ERROR') {
        this.setStatus('offline');
      } else {
        this.emit();
      }
      return null;
    } finally {
      this.recoveryInProgress = false;
      this.emit();
    }
  }

  dismissPendingRemoteRecovery(): AutoSyncStateSnapshot {
    this.pendingRecovery = null;
    this.recoveryError = null;
    this.recoverySteps = [];
    this.setStatus(this.computeRestingStatus());
    return this.getSnapshot();
  }

  /**
   * Aplica a combinação segura calculada por `reconcileBackupData` (somente quando não há
   * conflitos manuais pendentes), atualiza o estado local sem loop e envia ao Drive
   * com pré-leitura, PATCH e releitura SHA-256.
   */
  async resolveConflictWithSafeMerge(): Promise<AutoSyncStateSnapshot> {
    const conflict = this.pendingConflict;
    if (!conflict) return this.getSnapshot();
    if (
      conflict.reconciliation.status === 'manual_required' ||
      conflict.reconciliation.conflicts.length > 0
    ) {
      throw new Error(
        'A reconciliação automática está bloqueada porque há conflitos que exigem escolha explícita do estudante.'
      );
    }

    const merged = sanitizeBackupDataForDrive(conflict.reconciliation.mergedData);
    const mergedSha = await computeBackupDataSha256(merged);

    this.knownRemote = {
      fileId: conflict.fileId,
      fileName: conflict.fileName,
      revision: conflict.remoteRevision,
      dataSha256: conflict.remoteDataSha256,
      rawSha256: conflict.remoteRawSha256,
      modifiedTime: conflict.remoteModifiedTime,
      totalRemoteRecords: conflict.remoteSummary.totalItemsCount,
      verifiedAt: conflict.detectedAt,
    };
    this.lastSyncedData = conflict.remoteData;
    this.pendingConflict = null;
    this.hasPendingChanges = mergedSha !== conflict.remoteDataSha256;
    this.persistMeta();

    this.applyDataWithoutLoop(merged, mergedSha);

    if (!this.hasPendingChanges) {
      this.lastSyncedAt = this.nowFn().toISOString();
      this.persistMeta();
      this.setStatus('synced');
      return this.getSnapshot();
    }

    return this.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });
  }

  /**
   * Escolha explícita do estudante: adotar a cópia remota do Google Drive localmente (sem PATCH).
   */
  resolveConflictKeepRemote(): AutoSyncStateSnapshot {
    const conflict = this.pendingConflict;
    if (!conflict) return this.getSnapshot();

    const verifiedAt = this.nowFn().toISOString();
    this.pendingConflict = null;
    this.hasPendingChanges = false;
    this.queuedResyncAfterFlight = false;
    this.clearDebounceTimer();

    this.knownRemote = {
      fileId: conflict.fileId,
      fileName: conflict.fileName,
      revision: conflict.remoteRevision,
      dataSha256: conflict.remoteDataSha256,
      rawSha256: conflict.remoteRawSha256,
      modifiedTime: conflict.remoteModifiedTime,
      totalRemoteRecords: conflict.remoteSummary.totalItemsCount,
      verifiedAt,
    };
    this.lastSyncedData = conflict.remoteData;
    this.lastSyncedAt = verifiedAt;
    this.persistMeta();

    this.applyDataWithoutLoop(conflict.remoteData, conflict.remoteDataSha256);
    this.setStatus('synced');
    return this.getSnapshot();
  }

  /**
   * Escolha explícita do estudante: enviar a cópia local ao Google Drive ancorada na revisão
   * remota inspecionada (ainda valida via GET antes e depois do PATCH).
   */
  async resolveConflictKeepLocal(): Promise<AutoSyncStateSnapshot> {
    const conflict = this.pendingConflict;
    if (!conflict) return this.getSnapshot();

    this.knownRemote = {
      fileId: conflict.fileId,
      fileName: conflict.fileName,
      revision: conflict.remoteRevision,
      dataSha256: conflict.remoteDataSha256,
      rawSha256: conflict.remoteRawSha256,
      modifiedTime: conflict.remoteModifiedTime,
      totalRemoteRecords: conflict.remoteSummary.totalItemsCount,
      verifiedAt: conflict.detectedAt,
    };
    this.lastSyncedData = conflict.remoteData;
    this.pendingConflict = null;
    this.hasPendingChanges = true;
    this.persistMeta();

    return this.flushNow({ forceEvenIfDisabled: true, manualConfirmed: true });
  }
}
