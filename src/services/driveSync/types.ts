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
