import {
  DEFAULT_AUTO_SYNC_DEBOUNCE_MS,
  DriveAutoSyncEngine,
} from './autoSyncEngine';
import {
  BackupValidationError,
  auditLocalVsDriveBackup,
  computeSha256Hex,
  diagnoseIncompatibleBackup,
  validateAndSummarizeBackup,
} from './backupService';
import {
  DriveApiError,
  fetchDriveFileMetadata,
  fetchDriveFileRawText,
  type FetchLike,
} from './driveApi';
import {
  OFFICIAL_BACKUP_FILENAME,
  OFFICIAL_BACKUP_FILE_ID,
} from './driveConfig';
import {
  GoogleAuthError,
  clearInMemoryAuthSession,
  disconnectGoogleDrive,
  getActiveAccessToken,
  getAuthStateSnapshot,
  requestGoogleDriveAuthorization,
} from './googleAuth';
import {
  GooglePickerError,
  clearLinkedDriveFileMeta,
  openOfficialBackupPicker,
  readLinkedDriveFileMeta,
  saveLinkedDriveFileMeta,
} from './googlePicker';
import type {
  AutoSyncStateSnapshot,
  BackupCompatibilityDiagnostic,
  BackupDataPayload,
  BackupValidationResult,
  DriveFlowErrorInfo,
  DriveFlowSnapshot,
  DriveFlowState,
  DriveFlowStepId,
  DriveFlowStepProgress,
  DriveFlowStepStatus,
  DriveRemoteFileMetadata,
  DriveSelectedFileMetadata,
  DriveWriteOperationStatus,
  GoogleAuthSession,
  GoogleAuthStateSnapshot,
  LocalVsDriveAuditReport,
  SafeRemoteRecoveryResult,
} from './types';

export const SYNCHRONIZED_HEADLINE =
  'Backup validado. Os dados locais e o Google Drive estão sincronizados.';

interface ReadOnlyStorageLike {
  getItem: (key: string) => string | null;
}

export interface DriveConnectionFlowOptions {
  syncEngine: DriveAutoSyncEngine;
  authorizedFileId?: string;
  officialFileName?: string;
  storage?: ReadOnlyStorageLike;
  fetchImpl?: FetchLike;
  isOnline?: () => boolean;
  now?: () => Date;
  requestAuth?: (options?: {
    prompt?: '' | 'consent' | 'select_account';
  }) => Promise<GoogleAuthSession>;
  disconnectAuth?: (revokeRemote?: boolean) => Promise<void>;
  clearAuthSession?: () => void;
  getAccessToken?: () => string | null;
  getAuthSnapshot?: () => GoogleAuthStateSnapshot;
  openPicker?: (options: {
    accessToken: string;
    modalLoadTimeoutMs?: number;
  }) => Promise<DriveSelectedFileMetadata>;
  readLinkedFile?: () => DriveSelectedFileMetadata | null;
  saveLinkedFile?: (meta: DriveSelectedFileMetadata) => void;
  clearLinkedFile?: () => void;
  fetchMetadata?: typeof fetchDriveFileMetadata;
  fetchRawText?: typeof fetchDriveFileRawText;
  validateBackup?: typeof validateAndSummarizeBackup;
  diagnoseBackup?: typeof diagnoseIncompatibleBackup;
  auditComparison?: typeof auditLocalVsDriveBackup;
  computeSha256?: typeof computeSha256Hex;
}

type FlowListener = (snapshot: DriveFlowSnapshot) => void;

const BUSY_STATES = new Set<DriveFlowState>([
  'AUTHENTICATING',
  'AUTHENTICATED',
  'CHECKING_SAVED_FILE',
  'PICKER_OPEN',
  'READING_REMOTE_BACKUP',
  'VALIDATING_BACKUP',
  'COMPARING_LOCAL_REMOTE',
]);

export function createInitialFlowSteps(): DriveFlowStepProgress[] {
  return [
    { id: 'connect_google', order: 1, label: 'Conectando ao Google', status: 'pending' },
    { id: 'check_linked_file', order: 2, label: 'Verificando arquivo vinculado', status: 'pending' },
    { id: 'locate_backup', order: 3, label: 'Localizando backup, se necessário', status: 'pending' },
    { id: 'read_remote_backup', order: 4, label: 'Lendo arquivo no Drive', status: 'pending' },
    { id: 'validate_integrity', order: 5, label: 'Validando integridade', status: 'pending' },
    { id: 'compare_local_remote', order: 6, label: 'Comparando dados locais', status: 'pending' },
    { id: 'sync_ready', order: 7, label: 'Sincronização pronta', status: 'pending' },
  ];
}

export function describeDriveFlowState(state: DriveFlowState): string {
  switch (state) {
    case 'DISCONNECTED':
      return 'Desconectado';
    case 'AUTHENTICATING':
      return 'Autenticando no Google';
    case 'AUTHENTICATED':
      return 'Autenticado';
    case 'CHECKING_SAVED_FILE':
      return 'Verificando arquivo vinculado';
    case 'PICKER_REQUIRED':
      return 'Seleção de backup necessária';
    case 'PICKER_OPEN':
      return 'Google Picker aberto';
    case 'READING_REMOTE_BACKUP':
      return 'Lendo backup no Drive';
    case 'VALIDATING_BACKUP':
      return 'Validando integridade';
    case 'COMPARING_LOCAL_REMOTE':
      return 'Comparando dados locais';
    case 'RECOVERY_REQUIRED':
      return 'Recuperação segura disponível';
    case 'CONFLICT_REQUIRES_ACTION':
      return 'Ação necessária (divergência)';
    case 'SYNCHRONIZED':
      return 'Sincronização pronta';
    case 'AUTH_REQUIRED':
      return 'Autorização necessária';
    case 'ERROR':
      return 'Erro na verificação';
  }
}

export function describeDriveFlowStepStatus(status: DriveFlowStepStatus): string {
  switch (status) {
    case 'pending':
      return 'Pendente';
    case 'running':
      return 'Em andamento';
    case 'done':
      return 'Concluída';
    case 'attention':
      return 'Atenção necessária';
    case 'error':
      return 'Erro';
  }
}

function classifyAuthError(err: unknown): {
  cancelled: boolean;
  requiresReauth: boolean;
  info: DriveFlowErrorInfo;
} {
  if (err instanceof GoogleAuthError) {
    if (err.code === 'CANCELLED') {
      return {
        cancelled: true,
        requiresReauth: false,
        info: {
          code: 'OAUTH_CANCELLED',
          stage: 'Autenticação Google OAuth',
          message: 'Autorização cancelada pelo usuário antes de concluir o login.',
          guidance:
            'Seus dados locais foram preservados. Clique em "Conectar Google" quando desejar iniciar novamente.',
          canRetry: true,
          requiresReauth: true,
          requiresPicker: false,
        },
      };
    }
    if (err.code === 'SCOPE_MISSING') {
      return {
        cancelled: false,
        requiresReauth: true,
        info: {
          code: 'AUTH_REVOKED',
          stage: 'Validação do escopo OAuth (drive.file)',
          message: err.message,
          guidance:
            'Clique em "Renovar autorização" e conceda acesso drive.file para localizar o backup oficial.',
          canRetry: true,
          requiresReauth: true,
          requiresPicker: false,
        },
      };
    }
    if (err.code === 'POPUP_BLOCKED') {
      return {
        cancelled: false,
        requiresReauth: true,
        info: {
          code: 'POPUP_BLOCKED',
          stage: 'Abertura da janela de login Google',
          message: err.message,
          guidance:
            'Libere popups para este endereço nas configurações do navegador e clique em "Conectar Google".',
          canRetry: true,
          requiresReauth: true,
          requiresPicker: false,
        },
      };
    }
    if (err.code === 'TIMEOUT') {
      return {
        cancelled: false,
        requiresReauth: true,
        info: {
          code: 'AUTH_TIMEOUT',
          stage: 'Autenticação Google OAuth',
          message: err.message,
          guidance: 'Clique em "Conectar Google" para tentar novamente.',
          canRetry: true,
          requiresReauth: true,
          requiresPicker: false,
        },
      };
    }
    return {
      cancelled: false,
      requiresReauth: true,
      info: {
        code: err.code,
        stage: 'Autenticação Google OAuth',
        message: err.message,
        guidance: 'Verifique a conexão e clique em "Conectar Google" para tentar novamente.',
        canRetry: true,
        requiresReauth: true,
        requiresPicker: false,
      },
    };
  }

  return {
    cancelled: false,
    requiresReauth: true,
    info: {
      code: 'AUTH_ERROR',
      stage: 'Autenticação Google OAuth',
      message:
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir a autenticação com o Google.',
      guidance: 'Seus dados locais estão intactos. Tente conectar novamente.',
      canRetry: true,
      requiresReauth: true,
      requiresPicker: false,
    },
  };
}

function classifyDriveApiError(
  err: DriveApiError,
  stage: string,
  officialFileName: string,
  authorizedFileId: string
): {
  nextState: 'AUTH_REQUIRED' | 'ERROR';
  shouldFallbackToPicker: boolean;
  info: DriveFlowErrorInfo;
} {
  switch (err.code) {
    case 'AUTH_EXPIRED':
    case 'AUTH_REQUIRED':
      return {
        nextState: 'AUTH_REQUIRED',
        shouldFallbackToPicker: false,
        info: {
          code: err.status === 401 ? 'AUTH_EXPIRED' : err.code,
          stage,
          httpStatus: err.status ?? 401,
          message:
            err.status === 401
              ? 'O token Google expirou ou a autorização foi revogada (HTTP 401).'
              : 'Autorização Google ausente ou expirada em memória.',
          guidance:
            'Seus dados locais permanecem preservados. Clique em "Renovar autorização" para continuar.',
          technicalMessage: err.message,
          canRetry: true,
          requiresReauth: true,
          requiresPicker: false,
        },
      };
    case 'PERMISSION_DENIED':
      return {
        nextState: 'ERROR',
        shouldFallbackToPicker: true,
        info: {
          code: 'PERMISSION_DENIED',
          stage,
          httpStatus: err.status ?? 403,
          message:
            'Sem permissão para acessar o arquivo vinculado com o escopo drive.file (HTTP 403).',
          guidance: `Selecione "${officialFileName}" novamente pelo Google Picker para liberar o acesso.`,
          technicalMessage: err.message,
          canRetry: true,
          requiresReauth: false,
          requiresPicker: true,
        },
      };
    case 'NOT_FOUND':
      return {
        nextState: 'ERROR',
        shouldFallbackToPicker: true,
        info: {
          code: 'NOT_FOUND',
          stage,
          httpStatus: err.status ?? 404,
          message:
            'O arquivo de backup vinculado não foi encontrado no Google Drive (HTTP 404).',
          guidance: `Nenhum arquivo foi criado automaticamente. Selecione "${officialFileName}" pelo Google Picker.`,
          technicalMessage: err.message,
          canRetry: true,
          requiresReauth: false,
          requiresPicker: true,
        },
      };
    case 'TRASHED':
      return {
        nextState: 'ERROR',
        shouldFallbackToPicker: true,
        info: {
          code: 'TRASHED',
          stage,
          httpStatus: err.status ?? null,
          message: err.message,
          guidance: `Restaure "${officialFileName}" da lixeira do Google Drive e selecione-o novamente pelo Google Picker.`,
          technicalMessage: err.message,
          canRetry: true,
          requiresReauth: false,
          requiresPicker: true,
        },
      };
    case 'UNAUTHORIZED_FILE_ID':
      return {
        nextState: 'ERROR',
        shouldFallbackToPicker: true,
        info: {
          code: 'INVALID_FILE_ID',
          stage,
          httpStatus: err.status ?? null,
          message: `File ID inválido. Somente o arquivo oficial (${authorizedFileId}) é aceito.`,
          guidance: `Nenhum dado foi alterado. Selecione exclusivamente "${officialFileName}" (${authorizedFileId}).`,
          technicalMessage: err.message,
          canRetry: true,
          requiresReauth: false,
          requiresPicker: true,
        },
      };
    case 'INVALID_FILENAME':
      return {
        nextState: 'ERROR',
        shouldFallbackToPicker: true,
        info: {
          code: 'INVALID_FILENAME',
          stage,
          httpStatus: err.status ?? null,
          message: `Nome de arquivo incorreto. Esperado exatamente "${officialFileName}".`,
          guidance: `Selecione o arquivo oficial "${officialFileName}" pelo Google Picker.`,
          technicalMessage: err.message,
          canRetry: true,
          requiresReauth: false,
          requiresPicker: true,
        },
      };
    case 'RATE_LIMITED':
      return {
        nextState: 'ERROR',
        shouldFallbackToPicker: false,
        info: {
          code: 'RATE_LIMITED',
          stage,
          httpStatus: err.status ?? 429,
          message:
            'Limite temporário de requisições da API do Google Drive atingido (HTTP 429).',
          guidance:
            'Seus dados locais estão intactos. Aguarde alguns segundos e clique em "Tentar novamente".',
          technicalMessage: err.message,
          canRetry: true,
          requiresReauth: false,
          requiresPicker: false,
        },
      };
    case 'NETWORK_ERROR':
      return {
        nextState: 'ERROR',
        shouldFallbackToPicker: false,
        info: {
          code: 'NETWORK_ERROR',
          stage,
          httpStatus: null,
          message: 'Falha de conexão ao acessar o Google Drive.',
          guidance:
            'Verifique sua conexão com a internet e clique em "Tentar novamente". Seus dados locais permanecem intactos.',
          technicalMessage: err.message,
          canRetry: true,
          requiresReauth: false,
          requiresPicker: false,
        },
      };
    case 'INVALID_JSON':
      return {
        nextState: 'ERROR',
        shouldFallbackToPicker: false,
        info: {
          code: 'INVALID_JSON',
          stage,
          httpStatus: err.status ?? null,
          message: err.message,
          guidance:
            'O fluxo foi interrompido sem alterar seus dados locais nem o arquivo no Drive. Verifique o JSON remoto.',
          technicalMessage: err.message,
          canRetry: true,
          requiresReauth: false,
          requiresPicker: false,
        },
      };
    default:
      return {
        nextState: 'ERROR',
        shouldFallbackToPicker: false,
        info: {
          code: err.code,
          stage,
          httpStatus: err.status ?? null,
          message: err.message,
          guidance:
            'Seus dados locais e o backup no Drive foram preservados. Clique em "Tentar novamente".',
          technicalMessage: err.message,
          canRetry: true,
          requiresReauth: false,
          requiresPicker: false,
        },
      };
  }
}

function classifyValidationError(err: BackupValidationError): DriveFlowErrorInfo {
  if (err.code === 'SHA256_MISMATCH') {
    return {
      code: 'SHA256_MISMATCH',
      stage: 'Verificação de integridade SHA-256',
      message: err.message,
      guidance:
        'Hash divergente detectado. O fluxo foi interrompido; seus dados locais e o arquivo no Drive não foram alterados.',
      technicalMessage: err.message,
      canRetry: true,
      requiresReauth: false,
      requiresPicker: false,
    };
  }
  if (err.code === 'INVALID_JSON') {
    return {
      code: 'INVALID_JSON',
      stage: 'Leitura e validação do JSON',
      message: err.message,
      guidance:
        'Conteúdo JSON inválido. O arquivo remoto não foi modificado e os dados locais foram preservados.',
      technicalMessage: err.message,
      canRetry: true,
      requiresReauth: false,
      requiresPicker: false,
    };
  }
  return {
    code: err.code,
    stage: 'Validação de schema e estruturas oficiais',
    message: err.message,
    guidance:
      'Schema incompatível com o formato oficial (central-de-provas v1). Consulte o diagnóstico abaixo; nenhuma gravação foi executada.',
    technicalMessage: err.message,
    canRetry: true,
    requiresReauth: false,
    requiresPicker: false,
  };
}

/**
 * Controlador de máquina de estados explícita que orquestra o fluxo automático:
 * OAuth (em memória) → verificação do arquivo vinculado → Google Picker automático (quando necessário,
 * no máximo uma vez por tentativa de autenticação) → GET metadados + conteúdo → validação v1 + SHA-256
 * → comparação local × Drive → encaminhamento seguro (SYNCHRONIZED / RECOVERY_REQUIRED / CONFLICT_REQUIRES_ACTION).
 *
 * Garantias:
 * - Nunca executa PATCH ou POST durante inicialização, leitura ou validação.
 * - Nunca cria um segundo arquivo automaticamente.
 * - Nunca persiste tokens OAuth (mantidos exclusivamente em memória).
 * - Protege contra concorrência, chamadas obsoletas (runSequence) e dupla montagem em React StrictMode.
 * - Reutiliza integralmente o DriveAutoSyncEngine e os serviços já homologados.
 */
export class DriveConnectionFlowController {
  private readonly syncEngine: DriveAutoSyncEngine;
  private readonly authorizedFileId: string;
  private readonly officialFileName: string;
  private readonly storage?: ReadOnlyStorageLike;
  private readonly fetchImpl?: FetchLike;
  private readonly isOnlineFn: () => boolean;
  private readonly nowFn: () => Date;
  private readonly requestAuthFn: NonNullable<DriveConnectionFlowOptions['requestAuth']>;
  private readonly disconnectAuthFn: NonNullable<DriveConnectionFlowOptions['disconnectAuth']>;
  private readonly clearAuthSessionFn: NonNullable<DriveConnectionFlowOptions['clearAuthSession']>;
  private readonly getAccessTokenFn: NonNullable<DriveConnectionFlowOptions['getAccessToken']>;
  private readonly getAuthSnapshotFn: NonNullable<DriveConnectionFlowOptions['getAuthSnapshot']>;
  private readonly openPickerFn: NonNullable<DriveConnectionFlowOptions['openPicker']>;
  private readonly readLinkedFileFn: NonNullable<DriveConnectionFlowOptions['readLinkedFile']>;
  private readonly saveLinkedFileFn: NonNullable<DriveConnectionFlowOptions['saveLinkedFile']>;
  private readonly clearLinkedFileFn: NonNullable<DriveConnectionFlowOptions['clearLinkedFile']>;
  private readonly fetchMetadataFn: typeof fetchDriveFileMetadata;
  private readonly fetchRawTextFn: typeof fetchDriveFileRawText;
  private readonly validateBackupFn: typeof validateAndSummarizeBackup;
  private readonly diagnoseBackupFn: typeof diagnoseIncompatibleBackup;
  private readonly auditComparisonFn: typeof auditLocalVsDriveBackup;
  private readonly computeSha256Fn: typeof computeSha256Hex;

  private readonly listeners = new Set<FlowListener>();
  private readonly unsubscribeSyncEngine: () => void;

  private state: DriveFlowState = 'DISCONNECTED';
  private headline = 'Conecte sua conta Google para validar o backup oficial.';
  private detail =
    'Ao conectar, o aplicativo verifica o arquivo vinculado, abre o seletor apenas se necessário, valida o SHA-256 e compara com seus dados locais.';
  private runSequence = 0;
  private activeOperationPromise: Promise<DriveFlowSnapshot> | null = null;
  private activeOperationKind: 'init' | 'connect' | 'picker' | 'read' | 'recovery' | null = null;
  private lastInitializedToken: string | null = null;
  private autoPickerAttemptedToken: string | null = null;
  private pickerCancelled = false;

  private linkedFile: DriveSelectedFileMetadata | null = null;
  private remoteMetadata: DriveRemoteFileMetadata | null = null;
  private validationResult: BackupValidationResult | null = null;
  private compatibilityDiagnostic: BackupCompatibilityDiagnostic | null = null;
  private comparativeAudit: LocalVsDriveAuditReport | null = null;
  private lastSuccessfulReadAt: string | null = null;
  private remoteRevision: number | null = null;
  private remoteUpdatedAt: string | null = null;
  private localRecordsCount: number | null = null;
  private remoteRecordsCount: number | null = null;
  private localOnlyPendingUpload = false;
  private steps: DriveFlowStepProgress[] = createInitialFlowSteps();
  private error: DriveFlowErrorInfo | null = null;
  private disposed = false;

  private lastRawRemoteText: string | null = null;
  private lastParsedRemoteJson: unknown = null;
  private preservedWriteContext: {
    fileId: string;
    writeStatus: DriveWriteOperationStatus;
    completedAt: string | null;
  } | null = null;

  constructor(options: DriveConnectionFlowOptions) {
    this.syncEngine = options.syncEngine;
    this.authorizedFileId = options.authorizedFileId ?? OFFICIAL_BACKUP_FILE_ID;
    this.officialFileName = options.officialFileName ?? OFFICIAL_BACKUP_FILENAME;
    this.storage = options.storage;
    this.fetchImpl = options.fetchImpl;
    this.isOnlineFn =
      options.isOnline ??
      (() => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true));
    this.nowFn = options.now ?? (() => new Date());
    this.requestAuthFn = options.requestAuth ?? requestGoogleDriveAuthorization;
    this.disconnectAuthFn = options.disconnectAuth ?? disconnectGoogleDrive;
    this.clearAuthSessionFn = options.clearAuthSession ?? clearInMemoryAuthSession;
    this.getAccessTokenFn = options.getAccessToken ?? getActiveAccessToken;
    this.getAuthSnapshotFn = options.getAuthSnapshot ?? getAuthStateSnapshot;
    this.openPickerFn = options.openPicker ?? openOfficialBackupPicker;
    this.readLinkedFileFn = options.readLinkedFile ?? readLinkedDriveFileMeta;
    this.saveLinkedFileFn = options.saveLinkedFile ?? saveLinkedDriveFileMeta;
    this.clearLinkedFileFn = options.clearLinkedFile ?? clearLinkedDriveFileMeta;
    this.fetchMetadataFn = options.fetchMetadata ?? fetchDriveFileMetadata;
    this.fetchRawTextFn = options.fetchRawText ?? fetchDriveFileRawText;
    this.validateBackupFn = options.validateBackup ?? validateAndSummarizeBackup;
    this.diagnoseBackupFn = options.diagnoseBackup ?? diagnoseIncompatibleBackup;
    this.auditComparisonFn = options.auditComparison ?? auditLocalVsDriveBackup;
    this.computeSha256Fn = options.computeSha256 ?? computeSha256Hex;

    this.linkedFile = this.readLinkedFileFn();
    const authSnap = this.getAuthSnapshotFn();
    if (authSnap.expired) {
      this.state = 'AUTH_REQUIRED';
      this.headline = 'Sua autorização Google expirou.';
      this.detail =
        'Renove a autorização para verificar o backup oficial. Seus dados locais estão preservados.';
    }

    this.unsubscribeSyncEngine = this.syncEngine.subscribe((syncSnap) => {
      this.reconcileWithSyncEngineSnapshot(syncSnap);
    });
  }

  subscribe(listener: FlowListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): DriveFlowSnapshot {
    const authSnapshot = this.getAuthSnapshotFn();
    const token = this.getAccessTokenFn();
    return {
      state: this.state,
      stateLabel: describeDriveFlowState(this.state),
      headline: this.headline,
      detail: this.detail,
      busy: BUSY_STATES.has(this.state),
      runId: this.runSequence,
      autoPickerAttemptedForSession:
        token !== null && this.autoPickerAttemptedToken === token,
      pickerCancelled: this.pickerCancelled,
      authSnapshot,
      linkedFile: this.linkedFile ? { ...this.linkedFile } : null,
      remoteMetadata: this.remoteMetadata ? { ...this.remoteMetadata } : null,
      validationResult: this.validationResult,
      compatibilityDiagnostic: this.compatibilityDiagnostic,
      comparativeAudit: this.comparativeAudit,
      lastSuccessfulReadAt: this.lastSuccessfulReadAt,
      remoteRevision: this.remoteRevision,
      remoteUpdatedAt: this.remoteUpdatedAt,
      localRecordsCount: this.localRecordsCount,
      remoteRecordsCount: this.remoteRecordsCount,
      localOnlyPendingUpload: this.localOnlyPendingUpload,
      steps: this.steps.map((s) => ({ ...s })),
      error: this.error ? { ...this.error } : null,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.runSequence += 1;
    this.activeOperationPromise = null;
    this.activeOperationKind = null;
    this.unsubscribeSyncEngine();
    this.listeners.clear();
  }

  private isStale(runId: number): boolean {
    return this.disposed || runId !== this.runSequence;
  }

  private emit(): void {
    if (this.disposed) return;
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private updateStep(
    id: DriveFlowStepId,
    status: DriveFlowStepStatus,
    detail?: string
  ): void {
    this.steps = this.steps.map((step) =>
      step.id === id ? { ...step, status, detail } : step
    );
  }

  private resetStepsFrom(startOrder: number): void {
    this.steps = this.steps.map((step) =>
      step.order >= startOrder
        ? { ...step, status: 'pending', detail: undefined }
        : step
    );
  }

  private reconcileWithSyncEngineSnapshot(syncSnap: AutoSyncStateSnapshot): void {
    if (this.disposed || BUSY_STATES.has(this.state) || this.activeOperationKind === 'recovery') {
      return;
    }

    if (
      (this.state === 'RECOVERY_REQUIRED' || this.state === 'CONFLICT_REQUIRES_ACTION') &&
      !syncSnap.pendingRecovery &&
      !syncSnap.pendingConflict &&
      syncSnap.knownRemote &&
      syncSnap.localDataSha256 &&
      syncSnap.knownRemote.dataSha256 === syncSnap.localDataSha256
    ) {
      this.localRecordsCount = syncSnap.localRecordsCount;
      this.remoteRecordsCount = syncSnap.knownRemote.totalRemoteRecords;
      this.localOnlyPendingUpload = false;
      this.error = null;
      this.updateStep(
        'compare_local_remote',
        'done',
        `${syncSnap.localRecordsCount} registro(s) locais equivalentes ao Drive.`
      );
      this.updateStep(
        'sync_ready',
        'done',
        syncSnap.enabled
          ? 'Sincronização automática ativa e pronta.'
          : 'Dados equivalentes. Sincronização automática permanece desativada até ativação manual.'
      );
      this.state = 'SYNCHRONIZED';
      this.headline = SYNCHRONIZED_HEADLINE;
      this.detail = syncSnap.enabled
        ? 'A sincronização automática segue ativa monitorando as 7 estruturas oficiais.'
        : 'Nenhuma gravação automática será feita enquanto a sincronização automática estiver desativada.';
      this.refreshComparativeAuditFromCache();
      this.emit();
    } else if (
      this.state === 'SYNCHRONIZED' &&
      this.steps.some((s) => s.id === 'sync_ready')
    ) {
      const expectedDetail = syncSnap.enabled
        ? 'Sincronização automática ativa e pronta.'
        : 'Dados equivalentes. Sincronização automática permanece desativada até ativação manual.';
      const current = this.steps.find((s) => s.id === 'sync_ready');
      if (current && current.detail !== expectedDetail) {
        this.updateStep('sync_ready', 'done', expectedDetail);
        this.detail = syncSnap.enabled
          ? 'A sincronização automática segue ativa monitorando as 7 estruturas oficiais.'
          : 'A validação foi concluída. Você pode ativar a sincronização automática abaixo quando desejar.';
        this.emit();
      }
    }
  }

  private refreshComparativeAuditFromCache(): void {
    if (
      !this.remoteMetadata ||
      this.lastRawRemoteText === null ||
      this.lastParsedRemoteJson === null
    ) {
      return;
    }
    const preserve =
      this.preservedWriteContext &&
      this.preservedWriteContext.fileId === this.remoteMetadata.id
        ? this.preservedWriteContext
        : null;
    try {
      this.comparativeAudit = this.auditComparisonFn({
        fileId: this.remoteMetadata.id,
        fileName: this.remoteMetadata.name,
        remoteModifiedTime: this.remoteMetadata.modifiedTime,
        remoteRawText: this.lastRawRemoteText,
        remoteParsedJson: this.lastParsedRemoteJson,
        storage: this.storage,
        operationContext: {
          writeStatus: preserve?.writeStatus ?? 'read_only_verified',
          completedAt: preserve?.completedAt ?? this.lastSuccessfulReadAt,
        },
      });
    } catch {
      // ignore cache refresh error
    }
  }

  /**
   * Sincroniza um contexto de escrita externa verificada (ex.: regularização estrutural ou renomeação
   * executada manualmente pelos utilitários legados já homologados).
   */
  recordExternalVerifiedWrite(input: {
    fileId: string;
    writeStatus: DriveWriteOperationStatus;
    completedAt: string;
    linkedFile?: DriveSelectedFileMetadata;
    remoteMetadata?: DriveRemoteFileMetadata;
    validationResult?: BackupValidationResult | null;
    comparativeAudit?: LocalVsDriveAuditReport | null;
    rawText?: string;
    parsedJson?: unknown;
  }): void {
    this.preservedWriteContext = {
      fileId: input.fileId,
      writeStatus: input.writeStatus,
      completedAt: input.completedAt,
    };
    if (input.linkedFile) this.linkedFile = input.linkedFile;
    if (input.remoteMetadata) this.remoteMetadata = input.remoteMetadata;
    if (input.validationResult !== undefined) {
      this.validationResult = input.validationResult;
      if (input.validationResult) {
        this.remoteRevision = input.validationResult.envelope.revision;
        this.remoteUpdatedAt = input.validationResult.envelope.updatedAt;
        this.compatibilityDiagnostic = null;
      }
    }
    if (input.comparativeAudit !== undefined) {
      this.comparativeAudit = input.comparativeAudit;
    }
    if (input.rawText !== undefined) this.lastRawRemoteText = input.rawText;
    if (input.parsedJson !== undefined) this.lastParsedRemoteJson = input.parsedJson;
    this.lastSuccessfulReadAt = input.completedAt;
    this.emit();
  }

  /**
   * Inicialização idempotente ao abrir a aplicação (compatível com React StrictMode).
   * - Se já houver sessão OAuth válida em memória, verifica o vínculo e executa GET automaticamente
   *   uma única vez por token (nunca dispara PATCH ou POST e nunca abre popup sem gesto do usuário).
   * - Se não houver token válido, atualiza para DISCONNECTED ou AUTH_REQUIRED sem bloquear o app.
   */
  async initializeOnAppOpen(): Promise<DriveFlowSnapshot> {
    if (this.disposed) return this.getSnapshot();
    if (this.activeOperationPromise) {
      return this.activeOperationPromise;
    }

    this.linkedFile = this.readLinkedFileFn();
    const token = this.getAccessTokenFn();
    const authSnap = this.getAuthSnapshotFn();

    if (!token) {
      this.lastInitializedToken = null;
      if (authSnap.expired) {
        this.markAuthRequired(
          'Sua autorização Google em memória expirou.',
          'Clique em "Renovar autorização" para verificar o backup oficial. Seus dados locais permanecem preservados.',
          'AUTH_EXPIRED'
        );
      } else {
        this.state = 'DISCONNECTED';
        this.error = null;
        this.pickerCancelled = false;
        this.steps = createInitialFlowSteps();
        this.headline = 'Conecte sua conta Google para validar o backup oficial.';
        this.detail =
          'O aplicativo verificará o arquivo vinculado, abrirá o seletor apenas se necessário e validará a integridade SHA-256 automaticamente.';
        this.emit();
      }
      return this.getSnapshot();
    }

    // Proteção contra dupla execução em React StrictMode ou reabertura com o mesmo token válido.
    if (this.lastInitializedToken === token && this.state !== 'ERROR') {
      return this.getSnapshot();
    }

    this.lastInitializedToken = token;
    return this.runExclusive('init', async (runId) => {
      await this.syncEngine.primeLocalBaseline();
      if (this.isStale(runId)) return;
      this.steps = createInitialFlowSteps();
      this.error = null;
      this.pickerCancelled = false;
      this.updateStep(
        'connect_google',
        'done',
        'Sessão Google OAuth ativa encontrada em memória.'
      );
      this.state = 'AUTHENTICATED';
      this.headline = 'Sessão Google ativa detectada.';
      this.detail = 'Verificando o backup previamente vinculado neste navegador...';
      this.emit();
      await this.continueAfterAuthentication(runId, token, {
        allowAutoPicker: false,
      });
    });
  }

  /**
   * Etapa A → B → (C se necessário) → D → E disparada pelo clique em "Conectar Google"
   * ou "Renovar autorização".
   */
  async connectAndRun(): Promise<DriveFlowSnapshot> {
    if (this.disposed) return this.getSnapshot();
    if (this.activeOperationPromise) {
      return this.activeOperationPromise;
    }

    if (!this.isOnlineFn()) {
      this.steps = createInitialFlowSteps();
      this.updateStep('connect_google', 'error', 'Sem conexão com a internet.');
      this.state = 'ERROR';
      this.headline = 'Sem conexão com a internet.';
      this.detail =
        'Restabeleça a conexão para autenticar no Google Drive. Seus dados locais permanecem intactos.';
      this.error = {
        code: 'NETWORK_ERROR',
        stage: 'Autenticação Google OAuth',
        message: 'Não há conexão de rede disponível para autenticar no Google.',
        guidance: 'Conecte-se à internet e clique em "Conectar Google" novamente.',
        canRetry: true,
        requiresReauth: true,
        requiresPicker: false,
      };
      this.emit();
      return this.getSnapshot();
    }

    const wasExpired = this.getAuthSnapshotFn().expired || this.state === 'AUTH_REQUIRED';

    return this.runExclusive('connect', async (runId) => {
      this.steps = createInitialFlowSteps();
      this.error = null;
      this.pickerCancelled = false;
      this.localOnlyPendingUpload = false;
      this.updateStep(
        'connect_google',
        'running',
        'Aguardando confirmação na janela Google Identity Services...'
      );
      this.state = 'AUTHENTICATING';
      this.headline = 'Conectando ao Google...';
      this.detail =
        'Conclua a autorização na janela do Google. O token será mantido apenas em memória.';
      this.emit();

      let session: GoogleAuthSession;
      try {
        session = await this.requestAuthFn({ prompt: 'select_account' });
      } catch (err) {
        if (this.isStale(runId)) return;
        const classified = classifyAuthError(err);
        this.error = classified.info;
        this.updateStep(
          'connect_google',
          classified.cancelled ? 'attention' : 'error',
          classified.info.message
        );
        this.state = classified.cancelled
          ? wasExpired
            ? 'AUTH_REQUIRED'
            : 'DISCONNECTED'
          : classified.info.code === 'AUTH_REVOKED'
          ? 'AUTH_REQUIRED'
          : 'ERROR';
        this.headline = classified.cancelled
          ? 'Autorização Google cancelada.'
          : 'Não foi possível autenticar no Google.';
        this.detail = classified.info.guidance;
        this.emit();
        return;
      }

      if (this.isStale(runId)) return;

      const token = session.accessToken?.trim() || this.getAccessTokenFn();
      if (!token) {
        this.markAuthRequired(
          'Não foi possível obter um token de acesso válido em memória.',
          'Clique em "Conectar Google" para tentar novamente.',
          'INVALID_RESPONSE'
        );
        return;
      }

      // Nova tentativa explícita de login permite exatamente uma abertura automática do Picker, se necessário.
      this.autoPickerAttemptedToken = null;
      this.lastInitializedToken = token;

      this.updateStep(
        'connect_google',
        'done',
        'Autorização concedida (escopo drive.file, token apenas em memória).'
      );
      this.state = 'AUTHENTICATED';
      this.headline = 'Conta Google conectada.';
      this.detail = 'Verificando backup previamente vinculado neste navegador...';
      this.emit();

      await this.continueAfterAuthentication(runId, token, {
        allowAutoPicker: true,
      });
    });
  }

  /**
   * Abre o Google Picker sob ação explícita do usuário ("Selecionar backup") e, após seleção válida,
   * salva os metadados públicos e inicia imediatamente leitura GET → validação → comparação.
   */
  async openPickerAndRun(): Promise<DriveFlowSnapshot> {
    if (this.disposed) return this.getSnapshot();
    if (this.activeOperationPromise) {
      return this.activeOperationPromise;
    }

    const token = this.getAccessTokenFn();
    if (!token) {
      this.markAuthRequired(
        'Autorização Google ausente ou expirada.',
        'Clique em "Conectar Google" para renovar a sessão antes de selecionar o backup.',
        'AUTH_REQUIRED'
      );
      return this.getSnapshot();
    }

    return this.runExclusive('picker', async (runId) => {
      this.updateStep(
        'connect_google',
        'done',
        'Conta Google conectada em memória.'
      );
      const currentCheck = this.steps.find((s) => s.id === 'check_linked_file');
      if (currentCheck && currentCheck.status === 'pending') {
        this.updateStep(
          'check_linked_file',
          'attention',
          'Seleção manual solicitada pelo usuário.'
        );
      }
      this.resetStepsFrom(3);
      await this.executePickerSelection(runId, token);
    });
  }

  /**
   * Reexecuta a leitura GET, validação SHA-256 e comparação do arquivo atualmente vinculado
   * (ou direciona ao Picker se o vínculo não existir / não estiver acessível).
   */
  async readAndValidateLinkedFile(options?: {
    allowAutoPicker?: boolean;
  }): Promise<DriveFlowSnapshot> {
    if (this.disposed) return this.getSnapshot();
    if (this.activeOperationPromise) {
      return this.activeOperationPromise;
    }

    const token = this.getAccessTokenFn();
    if (!token) {
      this.markAuthRequired(
        'Token de acesso ausente ou expirado.',
        'Clique em "Renovar autorização" para reler e validar o backup no Google Drive.',
        'AUTH_EXPIRED'
      );
      return this.getSnapshot();
    }

    if (!this.isOnlineFn()) {
      this.state = 'ERROR';
      this.headline = 'Sem conexão com a internet.';
      this.detail =
        'Restabeleça a conexão para ler o arquivo no Google Drive. Seus dados locais foram preservados.';
      this.error = {
        code: 'NETWORK_ERROR',
        stage: 'Leitura do backup no Google Drive',
        message: 'Sem conexão de rede disponível.',
        guidance: 'Conecte-se à internet e clique em "Tentar novamente".',
        canRetry: true,
        requiresReauth: false,
        requiresPicker: false,
      };
      this.emit();
      return this.getSnapshot();
    }

    return this.runExclusive('read', async (runId) => {
      this.steps = createInitialFlowSteps();
      this.error = null;
      this.pickerCancelled = false;
      this.updateStep('connect_google', 'done', 'Conta Google conectada em memória.');
      await this.continueAfterAuthentication(runId, token, {
        allowAutoPicker: options?.allowAutoPicker ?? false,
      });
    });
  }

  /**
   * Vincula um arquivo oficial já identificado e dispara imediatamente a leitura e validação via GET.
   */
  async linkFileAndRead(meta: DriveSelectedFileMetadata): Promise<DriveFlowSnapshot> {
    if (this.disposed) return this.getSnapshot();
    const cleanId = meta.fileId.trim();
    const cleanName = meta.fileName.trim();
    if (cleanName !== this.officialFileName || cleanId !== this.authorizedFileId) {
      this.error = {
        code: cleanName !== this.officialFileName ? 'INVALID_FILENAME' : 'INVALID_FILE_ID',
        stage: 'Validação do vínculo oficial',
        message:
          cleanName !== this.officialFileName
            ? `Nome incorreto ("${cleanName}"). O arquivo oficial obrigatório é "${this.officialFileName}".`
            : `File ID inválido ("${cleanId}"). Somente o arquivo oficial (${this.authorizedFileId}) é autorizado.`,
        guidance: `Selecione exclusivamente "${this.officialFileName}" (${this.authorizedFileId}).`,
        canRetry: true,
        requiresReauth: false,
        requiresPicker: true,
      };
      this.state = 'ERROR';
      this.headline = 'Arquivo incompatível com o backup oficial.';
      this.detail = this.error.message;
      this.emit();
      return this.getSnapshot();
    }

    this.saveLinkedFileFn(meta);
    this.linkedFile = { ...meta };
    this.remoteMetadata = null;
    this.validationResult = null;
    this.compatibilityDiagnostic = null;
    this.comparativeAudit = null;
    this.lastRawRemoteText = null;
    this.lastParsedRemoteJson = null;
    this.syncEngine.notifyLinkedFileChanged();
    this.emit();

    if (this.getAccessTokenFn()) {
      return this.readAndValidateLinkedFile({ allowAutoPicker: false });
    }
    return this.getSnapshot();
  }

  /**
   * Aciona a rotina segura de recuperação já existente no DriveAutoSyncEngine (somente GET,
   * cópia temporária em memória, rollback automático, zero PATCH/POST).
   */
  async runSafeRecovery(): Promise<SafeRemoteRecoveryResult | null> {
    if (this.disposed) return null;
    if (this.activeOperationPromise) {
      await this.activeOperationPromise;
      return this.syncEngine.getSnapshot().recoveryResult;
    }

    let recoveryOutcome: SafeRemoteRecoveryResult | null = null;
    await this.runExclusive('recovery', async (runId) => {
      this.error = null;
      this.updateStep(
        'sync_ready',
        'running',
        'Executando recuperação segura do Google Drive (somente leitura GET)...'
      );
      this.headline = 'Recuperando progresso do Google Drive...';
      this.detail =
        'Revalidando SHA-256, salvando cópia de segurança em memória e restaurando as 7 estruturas oficiais sem gravar no Drive.';
      this.emit();

      recoveryOutcome = await this.syncEngine.executeSafeRemoteRecovery();
      if (this.isStale(runId)) return;

      const syncSnap = this.syncEngine.getSnapshot();
      if (recoveryOutcome) {
        this.localRecordsCount = recoveryOutcome.totalLocalRecordsAfter;
        this.remoteRecordsCount = recoveryOutcome.totalRemoteRecords;
        this.localOnlyPendingUpload = false;
        this.error = null;
        this.updateStep(
          'compare_local_remote',
          'done',
          `Equivalência confirmada após recuperação: ${recoveryOutcome.totalLocalRecordsAfter} local = ${recoveryOutcome.totalRemoteRecords} Drive.`
        );
        this.updateStep(
          'sync_ready',
          'done',
          syncSnap.enabled
            ? 'Recuperação concluída. Sincronização automática ativa e pronta.'
            : 'Recuperação concluída sem gravar no Drive. Sincronização automática pronta para ativação manual.'
        );
        this.state = 'SYNCHRONIZED';
        this.headline = SYNCHRONIZED_HEADLINE;
        this.detail = `Recuperação segura concluída (${recoveryOutcome.totalLocalRecordsBefore} → ${recoveryOutcome.totalLocalRecordsAfter} registro(s), 0 PATCH / 0 POST).`;
        this.refreshComparativeAuditFromCache();
        this.emit();
        return;
      }

      if (syncSnap.pendingConflict) {
        this.state = 'CONFLICT_REQUIRES_ACTION';
        this.headline = 'Divergência detectada durante a recuperação.';
        this.detail = syncSnap.pendingConflict.reason;
        this.updateStep(
          'compare_local_remote',
          'attention',
          'Foram detectados dados locais durante a confirmação. Sobrescrita bloqueada.'
        );
        this.updateStep(
          'sync_ready',
          'attention',
          'Reconcilie as versões abaixo sem descartar registros.'
        );
        this.emit();
        return;
      }

      if (syncSnap.status === 'auth_expired') {
        this.markAuthRequired(
          'A autorização Google expirou durante a recuperação.',
          'Renove a autorização para tentar novamente. Seus dados locais foram preservados.',
          'AUTH_EXPIRED'
        );
        return;
      }

      const message =
        syncSnap.recoveryError ||
        'Falha ao restaurar o backup localmente. O estado anterior foi preservado via rollback.';
      this.state = 'ERROR';
      this.headline = 'Falha na recuperação local do backup.';
      this.detail = message;
      this.error = {
        code: 'RECOVERY_FAILED',
        stage: 'Recuperação segura local',
        message,
        guidance:
          'Os dados locais anteriores foram restaurados da cópia em memória e nenhum dado remoto foi alterado. Tente novamente.',
        canRetry: true,
        requiresReauth: false,
        requiresPicker: false,
      };
      this.updateStep('sync_ready', 'error', message);
      this.emit();
    });

    return recoveryOutcome;
  }

  /**
   * Desconecta a sessão OAuth em memória e invalida qualquer operação assíncrona em andamento.
   */
  async disconnect(revokeRemote = true): Promise<DriveFlowSnapshot> {
    this.runSequence += 1;
    this.activeOperationPromise = null;
    this.activeOperationKind = null;
    this.lastInitializedToken = null;
    this.autoPickerAttemptedToken = null;
    this.pickerCancelled = false;
    this.error = null;
    this.localOnlyPendingUpload = false;

    try {
      await this.disconnectAuthFn(revokeRemote);
    } finally {
      if (!this.disposed) {
        this.syncEngine.notifyAuthDisconnected();
        this.linkedFile = this.readLinkedFileFn();
        this.steps = createInitialFlowSteps();
        this.state = 'DISCONNECTED';
        this.headline = 'Sessão Google desconectada da memória.';
        this.detail =
          'Seus dados locais e o arquivo no Google Drive permanecem intactos. Clique em "Conectar Google" para reconectar.';
        this.emit();
      }
    }
    return this.getSnapshot();
  }

  /**
   * Remove exclusivamente o vínculo local (File ID) sem tocar no Google Drive.
   */
  clearLink(): DriveFlowSnapshot {
    this.runSequence += 1;
    this.activeOperationPromise = null;
    this.activeOperationKind = null;
    this.clearLinkedFileFn();
    this.linkedFile = null;
    this.remoteMetadata = null;
    this.validationResult = null;
    this.compatibilityDiagnostic = null;
    this.comparativeAudit = null;
    this.lastRawRemoteText = null;
    this.lastParsedRemoteJson = null;
    this.lastSuccessfulReadAt = null;
    this.remoteRevision = null;
    this.remoteUpdatedAt = null;
    this.remoteRecordsCount = null;
    this.localOnlyPendingUpload = false;
    this.pickerCancelled = false;
    this.error = null;
    this.syncEngine.notifyLinkedFileChanged();

    const token = this.getAccessTokenFn();
    this.steps = createInitialFlowSteps();
    if (token) {
      this.updateStep('connect_google', 'done', 'Conta Google conectada em memória.');
      this.updateStep('check_linked_file', 'attention', 'Vínculo local removido.');
      this.updateStep(
        'locate_backup',
        'attention',
        `Clique em "Selecionar backup" para vincular "${this.officialFileName}".`
      );
      this.state = 'PICKER_REQUIRED';
      this.headline = 'Nenhum backup vinculado neste navegador.';
      this.detail =
        'O vínculo local foi removido sem alterar o arquivo no Google Drive. Selecione o backup oficial para continuar.';
    } else {
      this.state = this.getAuthSnapshotFn().expired ? 'AUTH_REQUIRED' : 'DISCONNECTED';
      this.headline = 'Vínculo local removido.';
      this.detail =
        'Conecte sua conta Google e selecione o backup oficial quando desejar continuar.';
    }
    this.emit();
    return this.getSnapshot();
  }

  /**
   * Deve ser chamado quando o temporizador local detectar expiração do token em memória.
   */
  handleAuthExpired(): void {
    if (this.disposed || this.state === 'AUTH_REQUIRED' || this.state === 'DISCONNECTED') {
      return;
    }
    this.runSequence += 1;
    this.activeOperationPromise = null;
    this.activeOperationKind = null;
    this.lastInitializedToken = null;
    this.syncEngine.notifyAuthDisconnected();
    this.markAuthRequired(
      'O token de acesso do Google expirou em memória.',
      'Clique em "Renovar autorização" para retomar a verificação e sincronização. Seus dados locais foram preservados.',
      'AUTH_EXPIRED'
    );
  }

  /**
   * Ação conveniente para "Tentar novamente" conforme o estado de erro atual.
   */
  async retry(): Promise<DriveFlowSnapshot> {
    if (this.error?.requiresReauth || this.state === 'AUTH_REQUIRED' || !this.getAccessTokenFn()) {
      return this.connectAndRun();
    }
    if (this.error?.requiresPicker || this.state === 'PICKER_REQUIRED') {
      return this.openPickerAndRun();
    }
    if (this.error?.code === 'RECOVERY_FAILED') {
      await this.runSafeRecovery();
      return this.getSnapshot();
    }
    return this.readAndValidateLinkedFile({ allowAutoPicker: false });
  }

  private async runExclusive(
    kind: NonNullable<DriveConnectionFlowController['activeOperationKind']>,
    fn: (runId: number) => Promise<void>
  ): Promise<DriveFlowSnapshot> {
    const runId = ++this.runSequence;
    this.activeOperationKind = kind;
    let promise!: Promise<DriveFlowSnapshot>;
    promise = (async () => {
      try {
        await fn(runId);
      } finally {
        if (this.activeOperationPromise === promise) {
          this.activeOperationPromise = null;
          this.activeOperationKind = null;
        }
      }
      return this.getSnapshot();
    })();
    this.activeOperationPromise = promise;
    return promise;
  }

  private markAuthRequired(message: string, guidance: string, code: string): void {
    this.state = 'AUTH_REQUIRED';
    this.headline = message;
    this.detail = guidance;
    this.error = {
      code,
      stage: 'Autorização Google OAuth',
      httpStatus: code === 'AUTH_EXPIRED' ? 401 : null,
      message,
      guidance,
      canRetry: true,
      requiresReauth: true,
      requiresPicker: false,
    };
    this.updateStep('connect_google', 'attention', message);
    this.emit();
  }

  // ETAPA B — Verificação do arquivo previamente vinculado
  private async continueAfterAuthentication(
    runId: number,
    token: string,
    options: { allowAutoPicker: boolean }
  ): Promise<void> {
    this.linkedFile = this.readLinkedFileFn();
    this.state = 'CHECKING_SAVED_FILE';
    this.updateStep(
      'check_linked_file',
      'running',
      'Consultando File ID vinculado neste navegador...'
    );
    this.headline = 'Verificando arquivo vinculado...';
    this.detail =
      'Conferindo se já existe um vínculo válido para CENTRAL_DE_PROVAS_BACKUP.json.';
    this.emit();

    const saved = this.linkedFile;
    if (!saved || !saved.fileId?.trim()) {
      this.updateStep(
        'check_linked_file',
        'attention',
        'Nenhum backup previamente vinculado neste navegador.'
      );
      await this.handlePickerNeeded(
        runId,
        token,
        options.allowAutoPicker,
        `Nenhum backup vinculado neste navegador. Selecione "${this.officialFileName}" no Google Drive.`
      );
      return;
    }

    const savedId = saved.fileId.trim();
    const savedName = (saved.fileName ?? '').trim();
    if (savedName !== this.officialFileName) {
      this.updateStep(
        'check_linked_file',
        'attention',
        `Vínculo salvo com nome incorreto ("${savedName || 'vazio'}").`
      );
      await this.handlePickerNeeded(
        runId,
        token,
        options.allowAutoPicker,
        `O vínculo salvo não corresponde a "${this.officialFileName}". Selecione o arquivo oficial no Google Picker.`
      );
      return;
    }

    if (savedId !== this.authorizedFileId) {
      this.updateStep(
        'check_linked_file',
        'attention',
        `File ID salvo (${savedId}) diverge do oficial autorizado (${this.authorizedFileId}).`
      );
      await this.handlePickerNeeded(
        runId,
        token,
        options.allowAutoPicker,
        `O File ID salvo (${savedId}) diverge do oficial (${this.authorizedFileId}). Selecione o backup oficial no Google Picker.`
      );
      return;
    }

    // Verifica acessibilidade real via GET de metadados (somente leitura)
    let metadata: DriveRemoteFileMetadata;
    try {
      metadata = await this.fetchMetadataFn(savedId, token, {
        expectedFileName: this.officialFileName,
        fetchImpl: this.fetchImpl,
      });
    } catch (err) {
      if (this.isStale(runId)) return;
      if (err instanceof DriveApiError) {
        const classified = classifyDriveApiError(
          err,
          'Verificação de acessibilidade do arquivo vinculado (GET metadados)',
          this.officialFileName,
          this.authorizedFileId
        );
        if (classified.nextState === 'AUTH_REQUIRED') {
          this.clearAuthSessionFn();
          this.lastInitializedToken = null;
          this.syncEngine.notifyAuthDisconnected();
          this.updateStep('check_linked_file', 'error', classified.info.message);
          this.markAuthRequired(
            classified.info.message,
            classified.info.guidance,
            classified.info.code
          );
          return;
        }
        if (classified.shouldFallbackToPicker) {
          this.updateStep('check_linked_file', 'attention', classified.info.message);
          await this.handlePickerNeeded(
            runId,
            token,
            options.allowAutoPicker,
            classified.info.guidance,
            classified.info
          );
          return;
        }
        this.updateStep('check_linked_file', 'error', classified.info.message);
        this.state = 'ERROR';
        this.error = classified.info;
        this.headline = classified.info.message;
        this.detail = classified.info.guidance;
        this.emit();
        return;
      }

      const fallbackMessage =
        err instanceof Error
          ? err.message
          : 'Erro ao verificar o arquivo vinculado no Google Drive.';
      this.updateStep('check_linked_file', 'error', fallbackMessage);
      this.state = 'ERROR';
      this.error = {
        code: 'CHECK_FILE_ERROR',
        stage: 'Verificação do arquivo vinculado',
        message: fallbackMessage,
        guidance: 'Verifique a conexão e clique em "Tentar novamente".',
        canRetry: true,
        requiresReauth: false,
        requiresPicker: false,
      };
      this.headline = fallbackMessage;
      this.detail = this.error.guidance;
      this.emit();
      return;
    }

    if (this.isStale(runId)) return;

    if (metadata.id !== this.authorizedFileId || metadata.name !== this.officialFileName) {
      this.updateStep(
        'check_linked_file',
        'attention',
        `Identificação remota inválida (${metadata.name} / ${metadata.id}).`
      );
      await this.handlePickerNeeded(
        runId,
        token,
        options.allowAutoPicker,
        `O arquivo retornado não corresponde a "${this.officialFileName}" (${this.authorizedFileId}). Selecione o backup oficial novamente.`
      );
      return;
    }

    this.remoteMetadata = metadata;
    this.updateStep(
      'check_linked_file',
      'done',
      `Arquivo oficial acessível (${metadata.id}).`
    );
    this.updateStep(
      'locate_backup',
      'done',
      'Etapa dispensada — vínculo local já validado.'
    );
    this.emit();

    await this.executeReadValidateCompare(runId, token, metadata);
  }

  // ETAPA C — Encaminhamento ou abertura automática única do Google Picker
  private async handlePickerNeeded(
    runId: number,
    token: string,
    allowAutoPicker: boolean,
    reason: string,
    contextInfo?: DriveFlowErrorInfo
  ): Promise<void> {
    if (allowAutoPicker && this.autoPickerAttemptedToken !== token) {
      this.autoPickerAttemptedToken = token;
      await this.executePickerSelection(runId, token);
      return;
    }

    this.state = 'PICKER_REQUIRED';
    this.pickerCancelled = false;
    this.error = contextInfo ?? null;
    this.updateStep('locate_backup', 'attention', reason);
    this.resetStepsFrom(4);
    this.headline = 'Selecione o arquivo de backup oficial no Google Drive.';
    this.detail = reason;
    this.emit();
  }

  private async executePickerSelection(runId: number, token: string): Promise<void> {
    this.state = 'PICKER_OPEN';
    this.pickerCancelled = false;
    this.error = null;
    this.updateStep(
      'locate_backup',
      'running',
      `Aguardando seleção de "${this.officialFileName}" no Google Picker...`
    );
    this.headline = 'Localizando backup no Google Drive...';
    this.detail = `Selecione exclusivamente o arquivo existente "${this.officialFileName}". Nenhum novo arquivo será criado.`;
    this.emit();

    let selected: DriveSelectedFileMetadata;
    try {
      selected = await this.openPickerFn({ accessToken: token });
    } catch (err) {
      if (this.isStale(runId)) return;

      if (err instanceof GooglePickerError) {
        if (err.code === 'CANCELLED') {
          this.state = 'PICKER_REQUIRED';
          this.pickerCancelled = true;
          this.error = null;
          this.updateStep(
            'locate_backup',
            'attention',
            'Nenhum backup foi selecionado. Clique em "Selecionar backup" para continuar.'
          );
          this.resetStepsFrom(4);
          this.headline = 'Nenhum backup foi selecionado.';
          this.detail =
            'Sua conta Google permanece conectada enquanto o token for válido. Nenhum arquivo foi criado ou lido.';
          this.emit();
          return;
        }
        if (err.code === 'AUTH_REQUIRED') {
          this.updateStep('locate_backup', 'error', err.message);
          this.markAuthRequired(
            'Autorização Google ausente ou expirada ao abrir o seletor.',
            'Clique em "Renovar autorização" e tente novamente.',
            'AUTH_REQUIRED'
          );
          return;
        }
        this.state = 'ERROR';
        this.error = {
          code: err.code,
          stage: err.stage,
          message: err.message,
          guidance: err.guidance,
          technicalMessage: err.technicalMessage,
          canRetry: true,
          requiresReauth: false,
          requiresPicker: true,
        };
        this.updateStep('locate_backup', 'error', err.message);
        this.resetStepsFrom(4);
        this.headline =
          err.code === 'INVALID_FILENAME'
            ? 'Arquivo com nome incorreto selecionado.'
            : 'Não foi possível selecionar o arquivo no Google Picker.';
        this.detail = err.guidance;
        this.emit();
        return;
      }

      const message =
        err instanceof Error ? err.message : 'Erro inesperado ao abrir o Google Picker.';
      this.state = 'ERROR';
      this.error = {
        code: 'PICKER_UNKNOWN_ERROR',
        stage: 'Abertura do Google Picker',
        message,
        guidance:
          'Sua conta Google segue conectada. Tente clicar em "Selecionar backup" novamente.',
        technicalMessage: message,
        canRetry: true,
        requiresReauth: false,
        requiresPicker: true,
      };
      this.updateStep('locate_backup', 'error', message);
      this.resetStepsFrom(4);
      this.headline = 'Falha ao abrir o seletor do Google Drive.';
      this.detail = this.error.guidance;
      this.emit();
      return;
    }

    if (this.isStale(runId)) return;

    const cleanName = (selected.fileName ?? '').trim();
    const cleanId = (selected.fileId ?? '').trim();

    if (cleanName !== this.officialFileName) {
      this.state = 'ERROR';
      this.error = {
        code: 'INVALID_FILENAME',
        stage: 'Validação do arquivo selecionado no Picker',
        message: `Arquivo inválido ("${cleanName || 'sem nome'}"). Selecione exatamente "${this.officialFileName}".`,
        guidance: `Clique em "Selecionar backup" e escolha o arquivo oficial "${this.officialFileName}".`,
        canRetry: true,
        requiresReauth: false,
        requiresPicker: true,
      };
      this.updateStep('locate_backup', 'error', this.error.message);
      this.resetStepsFrom(4);
      this.headline = 'Nome de arquivo incorreto.';
      this.detail = this.error.guidance;
      this.emit();
      return;
    }

    if (cleanId !== this.authorizedFileId) {
      this.state = 'ERROR';
      this.error = {
        code: 'INVALID_FILE_ID',
        stage: 'Validação do File ID selecionado no Picker',
        message: `File ID inválido ("${cleanId}"). Esperado o arquivo oficial homologado (${this.authorizedFileId}).`,
        guidance: `Nenhum vínculo foi salvo e nenhum arquivo foi alterado. Clique em "Selecionar backup" e escolha o arquivo oficial.`,
        canRetry: true,
        requiresReauth: false,
        requiresPicker: true,
      };
      this.updateStep('locate_backup', 'error', this.error.message);
      this.resetStepsFrom(4);
      this.headline = 'File ID diferente do backup oficial.';
      this.detail = this.error.guidance;
      this.emit();
      return;
    }

    const normalizedLink: DriveSelectedFileMetadata = {
      fileId: cleanId,
      fileName: cleanName,
      mimeType: selected.mimeType,
      linkedAt: selected.linkedAt || this.nowFn().toISOString(),
    };

    // Persiste exclusivamente metadados públicos do vínculo (sem tokens OAuth).
    this.saveLinkedFileFn(normalizedLink);
    this.linkedFile = normalizedLink;
    this.remoteMetadata = null;
    this.validationResult = null;
    this.compatibilityDiagnostic = null;
    this.comparativeAudit = null;
    this.lastRawRemoteText = null;
    this.lastParsedRemoteJson = null;
    this.preservedWriteContext = null;
    this.syncEngine.notifyLinkedFileChanged();

    this.updateStep(
      'locate_backup',
      'done',
      `Backup oficial selecionado e vinculado (${normalizedLink.fileId}).`
    );
    this.emit();

    await this.executeReadValidateCompare(runId, token, null, normalizedLink);
  }

  // ETAPAS D e E — Leitura GET, validação estrutural + SHA-256 e comparação local × Drive
  private async executeReadValidateCompare(
    runId: number,
    token: string,
    verifiedMetadata: DriveRemoteFileMetadata | null,
    linkedFallback?: DriveSelectedFileMetadata
  ): Promise<void> {
    const targetFileId = verifiedMetadata?.id ?? linkedFallback?.fileId ?? '';
    if (!targetFileId) {
      await this.handlePickerNeeded(
        runId,
        token,
        false,
        `Selecione "${this.officialFileName}" para iniciar a leitura.`
      );
      return;
    }

    // Etapa D.1: Leitura GET
    this.state = 'READING_REMOTE_BACKUP';
    this.error = null;
    this.localOnlyPendingUpload = false;
    this.updateStep(
      'read_remote_backup',
      'running',
      'Baixando conteúdo JSON via Google Drive API v3 (GET)...'
    );
    this.resetStepsFrom(5);
    this.headline = 'Lendo arquivo de backup no Google Drive...';
    this.detail = 'Operação somente leitura (GET). Nenhum dado local ou remoto será alterado.';
    this.emit();

    let metadata: DriveRemoteFileMetadata;
    let rawText: string;
    let parsedJson: unknown;

    try {
      metadata =
        verifiedMetadata ??
        (await this.fetchMetadataFn(targetFileId, token, {
          expectedFileName: this.officialFileName,
          fetchImpl: this.fetchImpl,
        }));

      if (this.isStale(runId)) return;

      if (metadata.id !== this.authorizedFileId) {
        throw new DriveApiError(
          'UNAUTHORIZED_FILE_ID',
          `File ID retornado ("${metadata.id}") diverge do autorizado (${this.authorizedFileId}).`
        );
      }
      if (metadata.name !== this.officialFileName) {
        throw new DriveApiError(
          'INVALID_FILENAME',
          `Nome retornado ("${metadata.name}") diverge do oficial "${this.officialFileName}".`
        );
      }

      rawText = await this.fetchRawTextFn(metadata.id, token, {
        fetchImpl: this.fetchImpl,
      });

      if (this.isStale(runId)) return;

      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        throw new DriveApiError(
          'INVALID_JSON',
          `O conteúdo de "${metadata.name}" não é um JSON válido.`
        );
      }

      if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
        throw new DriveApiError(
          'INVALID_JSON',
          `O arquivo "${metadata.name}" não contém um objeto JSON estruturado na raiz.`
        );
      }
    } catch (err) {
      if (this.isStale(runId)) return;
      if (err instanceof DriveApiError) {
        const classified = classifyDriveApiError(
          err,
          'Leitura do arquivo de backup no Google Drive (GET)',
          this.officialFileName,
          this.authorizedFileId
        );
        if (classified.nextState === 'AUTH_REQUIRED') {
          this.clearAuthSessionFn();
          this.lastInitializedToken = null;
          this.syncEngine.notifyAuthDisconnected();
          this.updateStep('read_remote_backup', 'error', classified.info.message);
          this.markAuthRequired(
            classified.info.message,
            classified.info.guidance,
            classified.info.code
          );
          return;
        }
        this.state = 'ERROR';
        this.error = classified.info;
        this.updateStep('read_remote_backup', 'error', classified.info.message);
        this.headline = classified.info.message;
        this.detail = classified.info.guidance;
        this.emit();
        return;
      }

      const message =
        err instanceof Error
          ? err.message
          : 'Falha inesperada ao ler o arquivo de backup no Google Drive.';
      this.state = 'ERROR';
      this.error = {
        code: 'READ_ERROR',
        stage: 'Leitura do arquivo no Google Drive (GET)',
        message,
        guidance: 'Seus dados locais foram preservados. Clique em "Tentar novamente".',
        canRetry: true,
        requiresReauth: false,
        requiresPicker: false,
      };
      this.updateStep('read_remote_backup', 'error', message);
      this.headline = message;
      this.detail = this.error.guidance;
      this.emit();
      return;
    }

    this.remoteMetadata = metadata;
    this.lastRawRemoteText = rawText;
    this.lastParsedRemoteJson = parsedJson;
    const byteLength = new TextEncoder().encode(rawText).byteLength;
    this.updateStep(
      'read_remote_backup',
      'done',
      `${byteLength} bytes lidos via GET (${metadata.name}).`
    );

    // Etapa D.2: Validação estrutural e SHA-256
    this.state = 'VALIDATING_BACKUP';
    this.updateStep(
      'validate_integrity',
      'running',
      'Validando envelope v1, 7 estruturas oficiais e integridade SHA-256...'
    );
    this.headline = 'Validando integridade do backup...';
    this.detail = 'Verificando schema, tipos e assinatura SHA-256 sem modificar dados locais.';
    this.emit();

    const readAt = this.nowFn().toISOString();
    let rawSha256: string;
    let validation: BackupValidationResult;

    try {
      rawSha256 = await this.computeSha256Fn(rawText);
      validation = await this.validateBackupFn({
        fileId: metadata.id,
        fileName: metadata.name,
        rawJsonText: rawText,
        expectedFileName: this.officialFileName,
      });
    } catch (err) {
      if (this.isStale(runId)) return;
      if (err instanceof BackupValidationError) {
        const comparison = this.auditComparisonFn({
          fileId: metadata.id,
          fileName: metadata.name,
          remoteModifiedTime: metadata.modifiedTime,
          remoteRawText: rawText,
          remoteParsedJson: parsedJson,
          storage: this.storage,
          operationContext: {
            writeStatus: 'read_only_verified',
            completedAt: readAt,
          },
        });
        const diag = await this.diagnoseBackupFn({
          fileId: metadata.id,
          fileName: metadata.name,
          rawJsonText: rawText,
          parsedJson,
          errorCode: err.code,
          errorMessage: err.message,
        });
        if (this.isStale(runId)) return;

        const info = classifyValidationError(err);
        this.validationResult = null;
        this.comparativeAudit = comparison;
        this.compatibilityDiagnostic = diag;
        this.remoteRevision = null;
        this.remoteUpdatedAt = null;
        this.state = 'ERROR';
        this.error = info;
        this.updateStep('validate_integrity', 'error', info.message);
        this.resetStepsFrom(6);
        this.headline =
          err.code === 'SHA256_MISMATCH'
            ? 'Integridade SHA-256 divergente — fluxo interrompido.'
            : 'Arquivo de backup inválido ou incompatível.';
        this.detail = info.guidance;
        this.emit();
        return;
      }

      const message =
        err instanceof Error ? err.message : 'Erro ao validar o backup remoto.';
      this.state = 'ERROR';
      this.error = {
        code: 'VALIDATION_ERROR',
        stage: 'Validação de integridade',
        message,
        guidance: 'O arquivo remoto não foi alterado e os dados locais foram preservados.',
        canRetry: true,
        requiresReauth: false,
        requiresPicker: false,
      };
      this.updateStep('validate_integrity', 'error', message);
      this.resetStepsFrom(6);
      this.headline = message;
      this.detail = this.error.guidance;
      this.emit();
      return;
    }

    if (this.isStale(runId)) return;

    this.validationResult = validation;
    this.compatibilityDiagnostic = null;
    this.lastSuccessfulReadAt = readAt;
    this.remoteRevision = validation.envelope.revision;
    this.remoteUpdatedAt = validation.envelope.updatedAt;
    this.updateStep(
      'validate_integrity',
      validation.sha256Status === 'verified' ? 'done' : 'attention',
      validation.sha256Status === 'verified'
        ? `Envelope v${validation.envelope.schemaVersion}, rev. ${validation.envelope.revision} · SHA-256 confirmado (${validation.computedSha256.slice(0, 12)}…).`
        : `Envelope v${validation.envelope.schemaVersion}, rev. ${validation.envelope.revision} · SHA-256 ausente no arquivo.`
    );

    // Etapa E: Comparação local × Drive (excluindo exam_intel_sidebar_collapsed_v1)
    this.state = 'COMPARING_LOCAL_REMOTE';
    this.updateStep(
      'compare_local_remote',
      'running',
      'Comparando as 7 estruturas oficiais locais com o Google Drive...'
    );
    this.headline = 'Comparando dados locais com o Google Drive...';
    this.detail =
      'A preferência visual da barra lateral é excluída da comparação. Nenhuma gravação será executada.';
    this.emit();

    const preserve =
      this.preservedWriteContext &&
      this.preservedWriteContext.fileId === metadata.id
        ? this.preservedWriteContext
        : null;

    const comparison = this.auditComparisonFn({
      fileId: metadata.id,
      fileName: metadata.name,
      remoteModifiedTime: metadata.modifiedTime,
      remoteRawText: rawText,
      remoteParsedJson: parsedJson,
      storage: this.storage,
      operationContext: {
        writeStatus: preserve?.writeStatus ?? 'read_only_verified',
        completedAt: preserve?.completedAt ?? readAt,
      },
    });
    this.comparativeAudit = comparison;

    // IMPORTANTE: schedulePushIfLocalOnly: false garante ZERO PATCH/POST durante leitura/inicialização automática.
    const syncSnap = await this.syncEngine.evaluateLiveRemoteRead({
      fileId: metadata.id,
      fileName: metadata.name,
      revision: validation.envelope.revision,
      data: validation.envelope.data,
      sha256Status: validation.sha256Status,
      dataSha256: validation.computedSha256,
      rawSha256,
      modifiedTime: metadata.modifiedTime ?? null,
      rawParsedRoot: parsedJson as Record<string, unknown>,
      verifiedAt: readAt,
      schedulePushIfLocalOnly: false,
    });

    if (this.isStale(runId)) return;

    this.localRecordsCount = syncSnap.localRecordsCount;
    this.remoteRecordsCount = validation.summary.totalItemsCount;

    // CASO 4b: SHA-256 ausente bloqueando recuperação segura em navegador vazio
    if (syncSnap.lastErrorCode === 'SHA256_UNVERIFIED') {
      const msg =
        syncSnap.lastError ||
        'O arquivo remoto possui registros, mas o campo SHA-256 não está confirmado.';
      this.state = 'ERROR';
      this.error = {
        code: 'SHA256_UNVERIFIED',
        stage: 'Verificação de integridade SHA-256',
        message: msg,
        guidance:
          'A recuperação automática foi bloqueada por segurança. Seus dados locais e o arquivo no Drive permanecem intactos.',
        canRetry: true,
        requiresReauth: false,
        requiresPicker: false,
      };
      this.updateStep('validate_integrity', 'error', 'SHA-256 ausente para recuperação segura.');
      this.updateStep('compare_local_remote', 'error', msg);
      this.updateStep('sync_ready', 'pending');
      this.headline = 'SHA-256 ausente — recuperação bloqueada por segurança.';
      this.detail = msg;
      this.emit();
      return;
    }

    // CASO 1: Dados equivalentes
    if (
      !syncSnap.pendingRecovery &&
      !syncSnap.pendingConflict &&
      syncSnap.localDataSha256 === validation.computedSha256
    ) {
      this.localOnlyPendingUpload = false;
      this.error = null;
      this.updateStep(
        'compare_local_remote',
        'done',
        `${syncSnap.localRecordsCount} registro(s) locais equivalentes ao Drive (rev. ${validation.envelope.revision}).`
      );
      this.updateStep(
        'sync_ready',
        'done',
        syncSnap.enabled
          ? 'Sincronização automática ativa e pronta.'
          : 'Dados equivalentes. Sincronização automática permanece desativada até ativação manual.'
      );
      this.state = 'SYNCHRONIZED';
      this.headline = SYNCHRONIZED_HEADLINE;
      this.detail = syncSnap.enabled
        ? 'A sincronização automática segue ativa monitorando as 7 estruturas oficiais.'
        : 'A validação foi concluída sem gravar no Drive. Você pode ativar a sincronização automática quando desejar.';
      this.emit();
      return;
    }

    // CASO 2: Navegador novo ou dados locais estritamente vazios + Drive preenchido
    if (syncSnap.pendingRecovery) {
      this.localOnlyPendingUpload = false;
      this.error = null;
      this.updateStep(
        'compare_local_remote',
        'done',
        `Navegador vazio (0 registro) e Google Drive com ${syncSnap.pendingRecovery.remoteSummary.totalItemsCount} registro(s).`
      );
      this.updateStep(
        'sync_ready',
        'attention',
        'Recuperação segura disponível. Confirme para restaurar localmente (somente GET).'
      );
      this.state = 'RECOVERY_REQUIRED';
      this.headline = 'Backup remoto disponível para recuperação neste navegador.';
      this.detail = `Foram validados ${syncSnap.pendingRecovery.remoteSummary.totalItemsCount} registro(s) com SHA-256 confirmado (rev. ${syncSnap.pendingRecovery.remoteRevision}). Nenhum dado foi gravado no Drive ou no navegador.`;
      this.emit();
      return;
    }

    // CASO 3: Dados locais e remotos divergentes (ou somente locais com Drive vazio)
    if (syncSnap.pendingConflict) {
      this.localOnlyPendingUpload = false;
      this.error = {
        code: 'DATA_CONFLICT',
        stage: 'Comparação local × Google Drive',
        message: syncSnap.pendingConflict.reason,
        guidance:
          'Nenhuma versão foi sobrescrita automaticamente. Revise as opções de reconciliação no card 3.',
        canRetry: false,
        requiresReauth: false,
        requiresPicker: false,
      };
      this.updateStep(
        'compare_local_remote',
        'attention',
        `Divergência detectada: ${syncSnap.localRecordsCount} local × ${validation.summary.totalItemsCount} Drive.`
      );
      this.updateStep(
        'sync_ready',
        'attention',
        'Escolha como reconciliar as alterações sem descartar registros.'
      );
      this.state = 'CONFLICT_REQUIRES_ACTION';
      this.headline = 'Divergência detectada entre os dados locais e o Google Drive.';
      this.detail =
        'Nenhuma sobrescrita automática foi executada e nenhum registro foi descartado. Use o painel de reconciliação no card 3 para decidir.';
      this.emit();
      return;
    }

    // Local possui dados e Drive está vazio (sem disparo automático de PATCH na leitura inicial)
    this.localOnlyPendingUpload = true;
    this.error = {
      code: 'DATA_CONFLICT',
      stage: 'Comparação local × Google Drive',
      message: `Existem ${syncSnap.localRecordsCount} registro(s) locais e 0 registro(s) no Google Drive.`,
      guidance:
        'Nenhum envio automático foi disparado durante a leitura inicial. Revise os dados e envie manualmente quando desejar.',
      canRetry: true,
      requiresReauth: false,
      requiresPicker: false,
    };
    this.updateStep(
      'compare_local_remote',
      'attention',
      `${syncSnap.localRecordsCount} registro(s) locais e 0 registro(s) no Google Drive.`
    );
    this.updateStep(
      'sync_ready',
      'attention',
      'Aguardando confirmação manual antes de enviar dados locais ao Drive.'
    );
    this.state = 'CONFLICT_REQUIRES_ACTION';
    this.headline = 'Existem dados locais ainda não enviados ao Google Drive.';
    this.detail = `Foram encontrados ${syncSnap.localRecordsCount} registro(s) neste navegador e 0 no backup oficial. Nenhum PATCH ou POST foi disparado na leitura inicial.`;
    this.emit();
  }
}

export interface SharedDriveSyncRuntime {
  engine: DriveAutoSyncEngine;
  controller: DriveConnectionFlowController;
  updateLocalDataBindings: (bindings: {
    getLocalData: () => BackupDataPayload;
    applyLocalData: (data: BackupDataPayload) => void;
  }) => void;
}

let sharedRuntime: SharedDriveSyncRuntime | null = null;

/**
 * Garante instância única de DriveAutoSyncEngine e DriveConnectionFlowController durante todo o
 * ciclo de vida da aba — evitando duplicação de instâncias, listeners e leituras iniciais em
 * React StrictMode ou reabertura/remontagem do componente App.
 */
export function getOrCreateDriveSyncRuntime(initialBindings: {
  getLocalData: () => BackupDataPayload;
  applyLocalData: (data: BackupDataPayload) => void;
  debounceMs?: number;
  defaultEnabled?: boolean;
}): SharedDriveSyncRuntime {
  if (sharedRuntime) {
    sharedRuntime.updateLocalDataBindings({
      getLocalData: initialBindings.getLocalData,
      applyLocalData: initialBindings.applyLocalData,
    });
    return sharedRuntime;
  }

  let currentGetLocalData = initialBindings.getLocalData;
  let currentApplyLocalData = initialBindings.applyLocalData;

  let controllerRef: DriveConnectionFlowController | null = null;

  const engine = new DriveAutoSyncEngine({
    debounceMs: initialBindings.debounceMs ?? DEFAULT_AUTO_SYNC_DEBOUNCE_MS,
    defaultEnabled: initialBindings.defaultEnabled ?? false,
    authorizedFileId: OFFICIAL_BACKUP_FILE_ID,
    getAccessToken: () => getActiveAccessToken(),
    getLinkedFile: () => readLinkedDriveFileMeta(),
    getLocalData: () => currentGetLocalData(),
    applyLocalData: (data) => currentApplyLocalData(data),
    onAuthExpired: () => {
      controllerRef?.handleAuthExpired();
    },
  });

  const controller = new DriveConnectionFlowController({
    syncEngine: engine,
    authorizedFileId: OFFICIAL_BACKUP_FILE_ID,
    officialFileName: OFFICIAL_BACKUP_FILENAME,
  });
  controllerRef = controller;

  sharedRuntime = {
    engine,
    controller,
    updateLocalDataBindings: (next) => {
      currentGetLocalData = next.getLocalData;
      currentApplyLocalData = next.applyLocalData;
    },
  };

  return sharedRuntime;
}

export function resetDriveSyncRuntimeForTest(): void {
  if (!sharedRuntime) return;
  sharedRuntime.controller.dispose();
  sharedRuntime.engine.dispose();
  sharedRuntime = null;
}
