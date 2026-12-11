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
  createEmptyBackupDataPayload,
  reconcileBackupData,
  sanitizeBackupDataForDrive,
} from './syncMergeService';
import type {
  AutoSyncStateSnapshot,
  BackupDataPayload,
  DriveSelectedFileMetadata,
  DriveSyncStatus,
  PendingRemoteRecovery,
  PendingSyncConflict,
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
        label: 'Sincronizado',
        description:
          'Alterações confirmadas no Google Drive após nova leitura (GET) e validação de integridade SHA-256.',
      };
    case 'saving':
      return {
        label: 'Salvando',
        description:
          'Verificando versão remota, enviando atualização via PATCH e revalidando SHA-256 no Google Drive.',
      };
    case 'pending':
      return {
        label: 'Alterações pendentes',
        description:
          'Alterações locais detectadas e agrupadas na fila aguardando envio automático ao Google Drive.',
      };
    case 'offline':
      return {
        label: 'Sem conexão',
        description:
          'Alterações preservadas localmente. A sincronização será retomada automaticamente quando a conexão voltar.',
      };
    case 'auth_expired':
      return {
        label: 'Autorização expirada',
        description:
          'Reconecte sua conta Google para enviar as alterações pendentes preservadas na fila.',
      };
    case 'conflict':
      return {
        label: 'Conflito detectado',
        description:
          'Divergência entre os dados locais e o Google Drive. A sobrescrita foi bloqueada até a reconciliação.',
      };
    case 'error':
      return {
        label: 'Erro',
        description:
          'Falha na última tentativa de sincronização. Nenhum dado local foi apagado; você pode tentar novamente.',
      };
    case 'disabled':
    default:
      return {
        label: 'Aguardando ativação (homologação)',
        description:
          'A sincronização automática está pronta e desativada por padrão até ativação explícita na homologação.',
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
  private pendingConflict: PendingSyncConflict | null = null;

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private activePromise: Promise<AutoSyncStateSnapshot> | null = null;
  private suppressNotificationsDepth = 0;
  private suppressedTargetSha256: string | null = null;
  private networkListenersAttached = false;
  private disposed = false;

  private readonly handleOnlineBound = () => {
    if (this.disposed) return;
    if (
      this.enabled &&
      this.hasPendingChanges &&
      !this.inFlight &&
      !this.pendingConflict &&
      !this.pendingRecovery
    ) {
      this.lastError = null;
      this.lastErrorCode = null;
      this.lastHttpStatus = null;
      this.setStatus('pending');
      this.scheduleDebouncedSync();
    } else if (this.status === 'offline') {
      this.setStatus(this.computeRestingStatus());
    }
  };

  private readonly handleOfflineBound = () => {
    if (this.disposed) return;
    this.clearDebounceTimer();
    if (this.enabled) {
      this.setStatus('offline');
    }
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

    // Por segurança (Etapa 2, item 12), inicia desativada por padrão até ativação explícita.
    this.enabled = loadPersistedEnabled(
      this.storage,
      options.defaultEnabled ?? false
    );
    this.status = this.enabled ? 'pending' : 'disabled';

    const initialData = sanitizeBackupDataForDrive(
      this.getLocalData() ?? createEmptyBackupDataPayload()
    );
    this.localRecordsCount = summarizeBackupData(initialData).totalItemsCount;
    if (!this.enabled) {
      this.hasPendingChanges = false;
    } else {
      this.status = this.isOnlineFn()
        ? this.getAccessToken()
          ? this.knownRemote
            ? 'pending'
            : 'pending'
          : 'auth_expired'
        : 'offline';
    }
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
      enabled: this.enabled,
      status: this.status,
      statusLabel: meta.label,
      statusDescription: meta.description,
      hasPendingChanges: this.hasPendingChanges,
      inFlight: this.inFlight,
      queuedResyncAfterFlight: this.queuedResyncAfterFlight,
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
      pendingConflict: this.pendingConflict,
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
    if (!this.enabled) return 'disabled';
    if (this.pendingConflict || this.pendingRecovery) return 'conflict';
    if (!this.isOnlineFn()) return 'offline';
    if (!this.getAccessToken()) return 'auth_expired';
    if (this.hasPendingChanges) return 'pending';
    if (
      this.knownRemote &&
      this.localDataSha256 &&
      this.knownRemote.dataSha256 === this.localDataSha256
    ) {
      return 'synced';
    }
    return 'pending';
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
      if (this.enabled) {
        this.status = 'synced';
      }
    }
    this.persistMeta();
    this.emit();
  }

  /**
   * Ativa ou desativa a sincronização automática explicitamente.
   */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    savePersistedEnabled(this.storage, enabled);
    if (!enabled) {
      this.clearDebounceTimer();
      this.lastError = null;
      this.lastErrorCode = null;
      this.lastHttpStatus = null;
      this.setStatus('disabled');
      return;
    }

    if (this.pendingConflict || this.pendingRecovery) {
      this.setStatus('conflict');
      return;
    }
    if (!this.isOnlineFn()) {
      this.setStatus('offline');
      return;
    }
    if (!this.getAccessToken()) {
      this.setStatus('auth_expired');
      return;
    }
    if (this.hasPendingChanges) {
      this.setStatus('pending');
      this.scheduleDebouncedSync();
      return;
    }
    this.setStatus(this.computeRestingStatus());
  }

  notifyLinkedFileChanged(): void {
    this.clearDebounceTimer();
    const linked = this.getLinkedFile();
    if (!linked || (this.knownRemote && this.knownRemote.fileId !== linked.fileId)) {
      this.knownRemote = null;
      this.lastSyncedData = null;
      this.pendingRecovery = null;
      this.pendingConflict = null;
      this.persistMeta();
    }
    this.lastError = null;
    this.lastErrorCode = null;
    this.lastHttpStatus = null;
    this.setStatus(this.computeRestingStatus());
  }

  notifyAuthDisconnected(): void {
    this.clearDebounceTimer();
    if (this.enabled) {
      this.setStatus('auth_expired');
    } else {
      this.emit();
    }
  }

  async notifyAuthConnected(): Promise<AutoSyncStateSnapshot> {
    if (this.disposed) return this.getSnapshot();
    const authCheck = this.isAuthorizedFileLinked();
    if (!authCheck.ok) {
      this.emit();
      return this.getSnapshot();
    }
    if (this.enabled && this.hasPendingChanges && !this.pendingConflict && !this.pendingRecovery) {
      return this.flushNow();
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
      this.setStatus(this.enabled ? 'synced' : 'disabled');
      return false;
    }

    this.hasPendingChanges = true;
    this.lastError = null;
    this.lastErrorCode = null;
    this.lastHttpStatus = null;

    if (this.inFlight) {
      this.queuedResyncAfterFlight = true;
      this.emit();
      return true;
    }

    if (!this.enabled) {
      this.setStatus('disabled');
      return false;
    }

    if (this.pendingConflict || this.pendingRecovery) {
      this.setStatus('conflict');
      return false;
    }

    if (!this.isOnlineFn()) {
      this.clearDebounceTimer();
      this.setStatus('offline');
      return true;
    }

    if (!this.getAccessToken()) {
      this.clearDebounceTimer();
      this.setStatus('auth_expired');
      return true;
    }

    this.setStatus('pending');
    this.scheduleDebouncedSync();
    return true;
  }

  private scheduleDebouncedSync(): void {
    this.clearDebounceTimer();
    if (this.disposed || !this.enabled) return;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.flushNow();
    }, this.debounceMs);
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

      const localData = sanitizeBackupDataForDrive(this.getLocalData());
      const localSha = await computeBackupDataSha256(localData);
      const localSummary = summarizeBackupData(localData);
      const verifiedAt = this.nowFn().toISOString();

      this.localDataSha256 = localSha;
      this.lastObservedLocalSha256 = localSha;
      this.localRecordsCount = localSummary.totalItemsCount;

      this.onRemoteVerified?.({
        kind: 'read_check',
        fileId: remote.metadata.id,
        fileName: remote.metadata.name,
        modifiedTime: remote.metadata.modifiedTime ?? null,
        completedAt: verifiedAt,
      });

      if (localSha === remoteValidation.computedSha256) {
        this.pendingRecovery = null;
        this.pendingConflict = null;
        this.hasPendingChanges = false;
        this.knownRemote = {
          fileId: remote.metadata.id,
          fileName: remote.metadata.name,
          revision: remoteValidation.envelope.revision,
          dataSha256: remoteValidation.computedSha256,
          rawSha256: remoteRawSha256,
          modifiedTime: remote.metadata.modifiedTime ?? null,
          totalRemoteRecords: remoteValidation.summary.totalItemsCount,
          verifiedAt,
        };
        this.lastSyncedData = sanitizeBackupDataForDrive(remoteValidation.envelope.data);
        this.lastSyncedAt = verifiedAt;
        this.persistMeta();
        this.setStatus(this.enabled ? 'synced' : 'disabled');
        return this.getSnapshot();
      }

      // Instalação sem histórico local e Drive preenchido → oferece recuperação segura
      if (localSummary.totalItemsCount === 0 && remoteValidation.summary.totalItemsCount > 0) {
        this.pendingConflict = null;
        this.pendingRecovery = {
          fileId: remote.metadata.id,
          fileName: remote.metadata.name,
          remoteRevision: remoteValidation.envelope.revision,
          remoteDataSha256: remoteValidation.computedSha256,
          remoteRawSha256,
          remoteModifiedTime: remote.metadata.modifiedTime ?? null,
          remoteData: sanitizeBackupDataForDrive(remoteValidation.envelope.data),
          remoteSummary: remoteValidation.summary,
          localSummary,
          detectedAt: verifiedAt,
        };
        this.hasPendingChanges = false;
        this.setStatus('conflict');
        return this.getSnapshot();
      }

      // Local preenchido e Drive vazio (sem alterações remotas inesperadas)
      if (localSummary.totalItemsCount > 0 && remoteValidation.summary.totalItemsCount === 0) {
        this.pendingRecovery = null;
        this.pendingConflict = null;
        this.knownRemote = {
          fileId: remote.metadata.id,
          fileName: remote.metadata.name,
          revision: remoteValidation.envelope.revision,
          dataSha256: remoteValidation.computedSha256,
          rawSha256: remoteRawSha256,
          modifiedTime: remote.metadata.modifiedTime ?? null,
          totalRemoteRecords: 0,
          verifiedAt,
        };
        this.persistMeta();
        this.hasPendingChanges = true;
        if (this.enabled) {
          this.setStatus('pending');
          this.scheduleDebouncedSync();
        } else {
          this.setStatus('disabled');
        }
        return this.getSnapshot();
      }

      // Ambos preenchidos e diferentes → calcula reconciliação sem sobrescrever automaticamente
      const reconciliation = await reconcileBackupData({
        local: localData,
        remote: remoteValidation.envelope.data,
        baseData: this.lastSyncedData,
      });

      this.pendingRecovery = null;
      this.pendingConflict = {
        fileId: remote.metadata.id,
        fileName: remote.metadata.name,
        detectedAt: verifiedAt,
        reason:
          'Foram encontrados dados locais e remotos diferentes ao verificar o Google Drive. Nenhuma sobrescrita automática foi executada.',
        localData,
        localDataSha256: localSha,
        localSummary,
        remoteData: sanitizeBackupDataForDrive(remoteValidation.envelope.data),
        remoteDataSha256: remoteValidation.computedSha256,
        remoteRawSha256,
        remoteRevision: remoteValidation.envelope.revision,
        remoteModifiedTime: remote.metadata.modifiedTime ?? null,
        remoteSummary: remoteValidation.summary,
        reconciliation,
        baseEnvelopeRoot: remote.parsedJson as Record<string, unknown>,
      };
      this.setStatus('conflict');
      return this.getSnapshot();
    } catch (err) {
      this.handleSyncError(err, false);
      return this.getSnapshot();
    }
  }

  /**
   * Executa imediatamente a fila de sincronização (respeitando single-flight).
   */
  async flushNow(options?: { forceEvenIfDisabled?: boolean }): Promise<AutoSyncStateSnapshot> {
    this.clearDebounceTimer();
    if (this.disposed) return this.getSnapshot();
    if (!this.enabled && !options?.forceEvenIfDisabled) {
      return this.getSnapshot();
    }
    if (this.inFlight && this.activePromise) {
      this.queuedResyncAfterFlight = true;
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
        this.setStatus(this.enabled ? 'synced' : 'disabled');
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
        this.pendingRecovery = {
          fileId: beforeRemote.metadata.id,
          fileName: beforeRemote.metadata.name,
          remoteRevision: beforeValidation.envelope.revision,
          remoteDataSha256: beforeValidation.computedSha256,
          remoteRawSha256: beforeRawSha256,
          remoteModifiedTime: beforeRemote.metadata.modifiedTime ?? null,
          remoteData: sanitizeBackupDataForDrive(beforeValidation.envelope.data),
          remoteSummary: beforeValidation.summary,
          localSummary,
          detectedAt: this.nowFn().toISOString(),
        };
        this.queuedResyncAfterFlight = false;
        this.setStatus('conflict');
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

      if (this.queuedResyncAfterFlight || latestLocalSha !== writtenDataSha256) {
        this.hasPendingChanges = true;
        this.queuedResyncAfterFlight = true;
        this.setStatus('pending');
      } else {
        this.hasPendingChanges = false;
        this.setStatus(this.enabled ? 'synced' : 'disabled');
      }
      return this.getSnapshot();
    } catch (err) {
      this.handleSyncError(err, true);
      return this.getSnapshot();
    } finally {
      this.inFlight = false;
      const shouldDrain =
        !this.disposed &&
        this.enabled &&
        this.queuedResyncAfterFlight &&
        this.hasPendingChanges &&
        !this.pendingConflict &&
        !this.pendingRecovery &&
        this.status !== 'offline' &&
        this.status !== 'auth_expired' &&
        this.status !== 'error';
      if (shouldDrain) {
        this.queuedResyncAfterFlight = false;
        void this.flushNow();
      } else {
        this.emit();
      }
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
   * Aceita a recuperação do progresso salvo no Google Drive (para instalação vazia),
   * sem disparar loop de gravação de volta ao Drive.
   */
  acceptPendingRemoteRecovery(): AutoSyncStateSnapshot {
    const pending = this.pendingRecovery;
    if (!pending) return this.getSnapshot();

    const verifiedAt = this.nowFn().toISOString();
    this.pendingRecovery = null;
    this.hasPendingChanges = false;
    this.queuedResyncAfterFlight = false;
    this.clearDebounceTimer();

    this.knownRemote = {
      fileId: pending.fileId,
      fileName: pending.fileName,
      revision: pending.remoteRevision,
      dataSha256: pending.remoteDataSha256,
      rawSha256: pending.remoteRawSha256,
      modifiedTime: pending.remoteModifiedTime,
      totalRemoteRecords: pending.remoteSummary.totalItemsCount,
      verifiedAt,
    };
    this.lastSyncedData = pending.remoteData;
    this.lastSyncedAt = verifiedAt;
    this.persistMeta();

    this.applyDataWithoutLoop(pending.remoteData, pending.remoteDataSha256);
    this.setStatus(this.enabled ? 'synced' : 'disabled');
    return this.getSnapshot();
  }

  dismissPendingRemoteRecovery(): AutoSyncStateSnapshot {
    this.pendingRecovery = null;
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
      this.setStatus(this.enabled ? 'synced' : 'disabled');
      return this.getSnapshot();
    }

    return this.flushNow({ forceEvenIfDisabled: true });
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
    this.setStatus(this.enabled ? 'synced' : 'disabled');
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

    return this.flushNow({ forceEvenIfDisabled: true });
  }
}
