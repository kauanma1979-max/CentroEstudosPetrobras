import type { QuestionStudyMap } from '../../types/cesgranrio14Analysis';
import type {
  QuestionEngineeringStudy,
  QuestionPerformance,
  QuestionRecord,
  ReasoningType,
  StudentAttemptRecord,
} from '../../types/exam';
import type { SimuladoAttemptRecord } from '../../types/simulado';

export interface DriveIntegrationConfig {
  clientId: string;
  pickerApiKey: string;
  projectNumber: string;
  driveScope: string;
  officialFileName: string;
}

export type GoogleAuthStatus =
  | 'unconfigured'
  | 'disconnected'
  | 'authorizing'
  | 'connected'
  | 'expired'
  | 'error';

export interface GoogleAuthSession {
  accessToken: string;
  expiresAt: number;
  grantedAt: number;
  scope: string;
}

export interface GoogleAuthStateSnapshot {
  status: GoogleAuthStatus;
  connected: boolean;
  expired: boolean;
  remainingSeconds: number;
  expiresAt: number | null;
  grantedAt: number | null;
  scope: string | null;
}

export interface DriveSelectedFileMetadata {
  fileId: string;
  fileName: string;
  mimeType?: string;
  linkedAt: string;
}

export interface DriveRemoteFileMetadata {
  id: string;
  name: string;
  mimeType?: string;
  size?: string;
  modifiedTime?: string;
  md5Checksum?: string;
  trashed?: boolean;
}

export interface BackupDataPayload {
  customQuestions: QuestionRecord[];
  performanceMap: Record<string, QuestionPerformance>;
  studentAttempts: StudentAttemptRecord[];
  reasoningOverrides: Record<string, ReasoningType>;
  studiesMap: Record<string, QuestionEngineeringStudy>;
  simuladoAttempts: SimuladoAttemptRecord[];
  cesgranrio14StudyMap: QuestionStudyMap;
}

export interface BackupEnvelopeV1 {
  app: 'central-de-provas';
  schemaVersion: 1;
  revision: number;
  updatedAt: string;
  installationId: string;
  sha256?: string;
  data: BackupDataPayload;
}

export interface BackupStructureSummary {
  customQuestionsCount: number;
  performanceEntriesCount: number;
  studentAttemptsCount: number;
  reasoningOverridesCount: number;
  distractorStudiesCount: number;
  simuladoAttemptsCount: number;
  cesgranrio14StudyEntriesCount: number;
  totalItemsCount: number;
}

export type Sha256ValidationStatus = 'verified' | 'absent' | 'mismatch';

export interface BackupValidationResult {
  valid: boolean;
  fileId: string;
  fileName: string;
  envelope: BackupEnvelopeV1;
  sha256Status: Sha256ValidationStatus;
  computedSha256: string;
  expectedSha256: string | null;
  summary: BackupStructureSummary;
  warnings: string[];
}

export interface DriveBackupRenameCandidate {
  metadata: DriveRemoteFileMetadata;
  rawText: string;
  rawSha256: string;
  existingOfficialMatches: DriveRemoteFileMetadata[];
  validationSummary?: BackupStructureSummary;
  alreadyOfficialName: boolean;
  inspectedAt: string;
}

export interface DriveBackupRenameResult {
  oldName: string;
  newName: string;
  fileIdBefore: string;
  fileIdAfter: string;
  beforeMetadata: DriveRemoteFileMetadata;
  afterMetadata: DriveRemoteFileMetadata;
  beforeRawSha256: string;
  afterRawSha256: string;
  contentIdentical: boolean;
  completedAt: string;
  afterValidation: BackupValidationResult | null;
}

export type BackupStructureKey = keyof BackupDataPayload;

export interface BackupStructureDiagnosticRow {
  key: BackupStructureKey;
  label: string;
  storageKey: string;
  expectedType: 'array' | 'object';
  present: boolean;
  actualType: 'array' | 'object' | 'null' | 'undefined' | 'primitive';
  compatible: boolean;
  count: number | null;
}

export interface BackupIncompatibilityIssue {
  field: string;
  severity: 'error' | 'warning';
  found: string;
  expected: string;
  detail: string;
}

export interface BackupDiagnosticFieldState {
  present: boolean;
  value: unknown;
}

export type DetectedBackupFormat =
  | 'legacy-local-export'
  | 'drive-v1-incomplete'
  | 'unknown-object'
  | 'invalid-root';

export interface BackupCompatibilityDiagnostic {
  inspectedAt: string;
  fileId: string;
  fileName: string;
  fileSizeBytes: number;
  rawSha256: string;
  errorCode: string;
  errorMessage: string;
  detectedFormat: DetectedBackupFormat;
  detectedFormatLabel: string;
  rootKeys: string[];
  unknownRootKeys: string[];
  dataKeys: string[];
  unknownDataKeys: string[];
  envelopeFields: {
    app: BackupDiagnosticFieldState;
    schema: BackupDiagnosticFieldState;
    schemaVersion: BackupDiagnosticFieldState;
    version: BackupDiagnosticFieldState;
    revision: BackupDiagnosticFieldState;
    updatedAt: BackupDiagnosticFieldState;
    exportedAt: BackupDiagnosticFieldState;
    installationId: BackupDiagnosticFieldState;
    sha256: BackupDiagnosticFieldState;
  };
  structures: BackupStructureDiagnosticRow[];
  totalRecognizedRecords: number;
  issues: BackupIncompatibilityIssue[];
  sha256Procedure: {
    existingEnvelopeSha256: string | null;
    computedDataSha256: string | null;
    requiresRecalculation: boolean;
    steps: string[];
  };
  migrationProposal: {
    summary: string;
    canPreserveAllExistingData: boolean;
    proposedPatches: Array<{
      field: string;
      action: 'set' | 'add_if_missing' | 'preserve';
      valuePreview: string;
      rationale: string;
    }>;
    preservedUnknownFields: string[];
  };
  plainTextReport: string;
}

export type StructurePresenceState = 'vazia' | 'preenchida' | 'ausente' | 'invalida';

export interface LocalStructureAuditRow {
  key: BackupStructureKey;
  label: string;
  storageKey: string;
  expectedType: 'array' | 'object';
  keyExists: boolean;
  state: StructurePresenceState;
  count: number;
  rawBytes: number;
}

export interface LocalStorageAuditResult {
  inspectedAt: string;
  existingKeyCount: number;
  totalRecords: number;
  excludedKeys: string[];
  rows: LocalStructureAuditRow[];
}

export interface ComparativeStructureAuditRow {
  key: BackupStructureKey;
  label: string;
  storageKey: string;
  expectedType: 'array' | 'object';
  localKeyExists: boolean;
  localState: StructurePresenceState;
  remoteState: StructurePresenceState;
  localCount: number;
  remoteCount: number;
  localOnlyCount: number;
  remoteOnlyCount: number;
  divergentCount: number;
  hasLocalOnlyData: boolean;
  hasRemoteOnlyData: boolean;
}

export type DriveWriteOperationStatus =
  | 'none_in_session'
  | 'read_only_verified'
  | 'regularization_verified'
  | 'rename_verified'
  | 'unconfirmed';

export type DriveLastOperationType =
  | 'idle'
  | 'read_validation'
  | 'comparative_audit'
  | 'structural_regularization'
  | 'file_rename';

export type DriveRemoteFormatStatus =
  | 'unknown'
  | 'official_v1_verified'
  | 'legacy_or_incompatible';

export interface DriveOperationStateSnapshot {
  writeStatus: DriveWriteOperationStatus;
  lastOperationType: DriveLastOperationType;
  lastOperationAt: string | null;
  fileId: string | null;
  remoteFormatStatus: DriveRemoteFormatStatus;
  summary: string;
}

export interface LocalVsDriveAuditReport {
  auditedAt: string;
  fileId: string;
  fileName: string;
  remoteModifiedTime: string | null;
  remoteFileSizeBytes: number;
  existingLocalStorageKeyCount: number;
  totalLocalRecords: number;
  totalRemoteRecords: number;
  rows: ComparativeStructureAuditRow[];
  hasLocalDataToPreserve: boolean;
  remoteIsEmpty: boolean;
  remoteIsIncomplete: boolean;
  remoteEnvelopeOfficial: boolean;
  writeStatus: DriveWriteOperationStatus;
  operationStatusNote: string;
  conclusionTitle: string;
  conclusionDetail: string;
  safeRecommendation: string;
  plainTextReport: string;
}

export interface AuthorizedBackupRegularizationResult {
  fileId: string;
  fileName: string;
  completedAt: string;
  beforeRawText: string;
  beforeRawSha256: string;
  beforeMetadata: DriveRemoteFileMetadata;
  afterRawText: string;
  afterRawSha256: string;
  afterMetadata: DriveRemoteFileMetadata;
  afterValidation: BackupValidationResult;
  legacyFieldsPreserved: boolean;
  allSevenStructuresPresent: boolean;
  totalEvolutionRecordsAfter: number;
  localStorageAltered: false;
  autoSyncEnabled: false;
  reportRows: Array<{ check: string; result: string }>;
  markdownReport: string;
}

export type DriveSyncStatus =
  | 'disabled'
  | 'synced'
  | 'saving'
  | 'pending'
  | 'offline'
  | 'auth_expired'
  | 'conflict'
  | 'error';

export interface SyncKnownRemoteVersion {
  fileId: string;
  fileName: string;
  revision: number;
  dataSha256: string;
  rawSha256: string;
  modifiedTime: string | null;
  totalRemoteRecords: number;
  verifiedAt: string;
}

export interface BackupConflictDetail {
  structure: BackupStructureKey;
  itemKey: string;
  reason: string;
  localPreview: string;
  remotePreview: string;
}

export type BackupReconciliationStatus =
  | 'identical'
  | 'local_ahead'
  | 'remote_ahead'
  | 'merged_safely'
  | 'manual_required';

export interface BackupReconciliationResult {
  status: BackupReconciliationStatus;
  mergedData: BackupDataPayload;
  summary: BackupStructureSummary;
  conflicts: BackupConflictDetail[];
  addedFromRemoteCount: number;
  addedFromLocalCount: number;
  updatedByTimestampCount: number;
  explanation: string;
}

export interface RecoveryStructureDiffRow {
  key: BackupStructureKey;
  label: string;
  storageKey: string;
  localCount: number;
  remoteCount: number;
  delta: number;
  matches: boolean;
}

export interface SafeRecoveryStepProgress {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'done' | 'error';
  detail?: string;
}

export interface SafeRemoteRecoveryResult {
  fileId: string;
  fileName: string;
  completedAt: string;
  remoteRevision: number;
  remoteModifiedTime: string | null;
  remoteDataSha256: string;
  localDataSha256After: string;
  remoteRawSha256: string;
  sha256Match: boolean;
  totalsMatch: boolean;
  totalLocalRecordsBefore: number;
  totalLocalRecordsAfter: number;
  totalRemoteRecords: number;
  structureRows: RecoveryStructureDiffRow[];
  patchExecuted: false;
  postExecuted: false;
  postRecoveryCheckCompleted: boolean;
  steps: SafeRecoveryStepProgress[];
}

export interface PendingRemoteRecovery {
  fileId: string;
  fileName: string;
  remoteRevision: number;
  remoteSha256Status: Sha256ValidationStatus;
  remoteDataSha256: string;
  remoteRawSha256: string;
  remoteModifiedTime: string | null;
  remoteData: BackupDataPayload;
  remoteSummary: BackupStructureSummary;
  localSummary: BackupStructureSummary;
  structureRows: RecoveryStructureDiffRow[];
  detectedAt: string;
}

export interface PendingSyncConflict {
  fileId: string;
  fileName: string;
  detectedAt: string;
  reason: string;
  localData: BackupDataPayload;
  localDataSha256: string;
  localSummary: BackupStructureSummary;
  remoteData: BackupDataPayload;
  remoteDataSha256: string;
  remoteRawSha256: string;
  remoteRevision: number;
  remoteModifiedTime: string | null;
  remoteSummary: BackupStructureSummary;
  reconciliation: BackupReconciliationResult;
  baseEnvelopeRoot: Record<string, unknown>;
}

export interface PendingManualUpload {
  fileId: string;
  fileName: string;
  preparedAt: string;
  remoteRevision: number;
  remoteModifiedTime: string | null;
  remoteSha256Status: Sha256ValidationStatus;
  remoteDataSha256: string;
  remoteRawSha256: string;
  previousRemoteRawText: string;
  remoteSummary: BackupStructureSummary;
  localDataSha256: string;
  localSummary: BackupStructureSummary;
  structureRows: RecoveryStructureDiffRow[];
  isRemoteNewerOrDivergent: boolean;
  divergenceReason: string | null;
}

export interface ManualUploadResult {
  fileId: string;
  fileName: string;
  completedAt: string;
  revisionBefore: number;
  revisionAfter: number;
  previousRemoteRawSha256: string;
  previousRemoteDataSha256: string;
  previousRemoteRawText: string;
  newDataSha256: string;
  newRawSha256: string;
  remoteModifiedTime: string | null;
  remoteRecordsBefore: number;
  remoteRecordsAfter: number;
  localRecordsCount: number;
  postCreated: false;
  manualConfirmed: true;
  postWriteGetVerified: true;
}

export interface AutoSyncStateSnapshot {
  enabled: boolean;
  autoUploadMode: 'manual_only';
  status: DriveSyncStatus;
  statusLabel: string;
  statusDescription: string;
  hasPendingChanges: boolean;
  inFlight: boolean;
  queuedResyncAfterFlight: boolean;
  lastSyncedAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  lastErrorCode: string | null;
  lastHttpStatus: number | null;
  localRecordsCount: number;
  remoteRecordsCount: number | null;
  localDataSha256: string | null;
  knownRemote: SyncKnownRemoteVersion | null;
  linkedFileId: string | null;
  linkedFileName: string | null;
  isOfficialAuthorizedFile: boolean;
  installationId: string;
  pendingRecovery: PendingRemoteRecovery | null;
  recoveryInProgress: boolean;
  recoverySteps: SafeRecoveryStepProgress[];
  recoveryError: string | null;
  recoveryResult: SafeRemoteRecoveryResult | null;
  pendingConflict: PendingSyncConflict | null;
  pendingManualUpload: PendingManualUpload | null;
  manualUploadPreparing: boolean;
  manualUploadInProgress: boolean;
  manualUploadError: string | null;
  lastManualUploadResult: ManualUploadResult | null;
  debounceMs: number;
}

export type DriveFlowState =
  | 'DISCONNECTED'
  | 'AUTHENTICATING'
  | 'AUTHENTICATED'
  | 'CHECKING_SAVED_FILE'
  | 'PICKER_REQUIRED'
  | 'PICKER_OPEN'
  | 'READING_REMOTE_BACKUP'
  | 'VALIDATING_BACKUP'
  | 'COMPARING_LOCAL_REMOTE'
  | 'RECOVERY_REQUIRED'
  | 'CONFLICT_REQUIRES_ACTION'
  | 'SYNCHRONIZED'
  | 'AUTH_REQUIRED'
  | 'ERROR';

export type DriveFlowStepId =
  | 'connect_google'
  | 'check_linked_file'
  | 'locate_backup'
  | 'read_remote_backup'
  | 'validate_integrity'
  | 'compare_local_remote'
  | 'sync_ready';

export type DriveFlowStepStatus =
  | 'pending'
  | 'running'
  | 'done'
  | 'attention'
  | 'error';

export interface DriveFlowStepProgress {
  id: DriveFlowStepId;
  order: number;
  label: string;
  status: DriveFlowStepStatus;
  detail?: string;
}

export interface DriveFlowErrorInfo {
  code: string;
  stage: string;
  message: string;
  guidance: string;
  httpStatus?: number | null;
  technicalMessage?: string;
  canRetry: boolean;
  requiresReauth: boolean;
  requiresPicker: boolean;
}

export interface DriveFlowSnapshot {
  state: DriveFlowState;
  stateLabel: string;
  headline: string;
  detail: string;
  busy: boolean;
  runId: number;
  autoPickerAttemptedForSession: boolean;
  pickerCancelled: boolean;
  authSnapshot: GoogleAuthStateSnapshot;
  linkedFile: DriveSelectedFileMetadata | null;
  remoteMetadata: DriveRemoteFileMetadata | null;
  validationResult: BackupValidationResult | null;
  compatibilityDiagnostic: BackupCompatibilityDiagnostic | null;
  comparativeAudit: LocalVsDriveAuditReport | null;
  lastSuccessfulReadAt: string | null;
  remoteRevision: number | null;
  remoteUpdatedAt: string | null;
  localRecordsCount: number | null;
  remoteRecordsCount: number | null;
  localOnlyPendingUpload: boolean;
  steps: DriveFlowStepProgress[];
  error: DriveFlowErrorInfo | null;
}
