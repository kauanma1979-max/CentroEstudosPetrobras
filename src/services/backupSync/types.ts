import type {
  QuestionEngineeringStudy,
  QuestionPerformance,
  QuestionRecord,
  ReasoningType,
  StudentAttemptRecord,
} from '../../types/exam';
import type { QuestionStudyMap } from '../../types/cesgranrio14Analysis';
import type { SimuladoAttemptRecord } from '../../types/simulado';

export interface BackupSyncData {
  customQuestions: QuestionRecord[];
  performanceMap: Record<string, QuestionPerformance>;
  studentAttempts: StudentAttemptRecord[];
  reasoningOverrides: Record<string, ReasoningType>;
  studiesMap: Record<string, QuestionEngineeringStudy>;
  simuladoAttempts: SimuladoAttemptRecord[];
  cesgranrio14StudyMap: QuestionStudyMap;
}

export interface BackupSyncMetadata {
  fileId: string | null;
  installationId: string;
  lastSyncedDataHash: string | null;
  lastSyncedRemoteHash: string | null;
  lastSyncedRevision: number | null;
  lastSyncedAt: string | null;
}

export interface PreservedBackupFields {
  data: Record<string, unknown>;
  envelope: Record<string, unknown>;
}

export interface BackupEnvelopeV2 {
  app: 'central-inteligencia-provas';
  schemaVersion: 2;
  revision: number;
  updatedAt: string;
  installationId: string;
  sha256: string;
  data: BackupSyncData & Record<string, unknown>;
  [key: string]: unknown;
}

export type BackupSyncState =
  | 'not_connected'
  | 'drive_not_authorized'
  | 'not_linked'
  | 'in_sync'
  | 'local_ahead'
  | 'remote_ahead'
  | 'conflict'
  | 'syncing'
  | 'offline'
  | 'authorization_expired'
  | 'error';

export interface ParsedBackupDocument {
  envelope: BackupEnvelopeV2;
  data: BackupSyncData;
  preservedFields: PreservedBackupFields;
  skippedRecords: number;
  skippedOrphans: number;
  isLegacy: boolean;
}

export interface MergeBackupResult {
  data: BackupSyncData;
  conflicts: string[];
}

export function createEmptyBackupSyncData(): BackupSyncData {
  return {
    customQuestions: [],
    performanceMap: {},
    studentAttempts: [],
    reasoningOverrides: {},
    studiesMap: {},
    simuladoAttempts: [],
    cesgranrio14StudyMap: {},
  };
}
