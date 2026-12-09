import type {
  BackupSyncData,
  BackupSyncMetadata,
  MergeBackupResult,
  PreservedBackupFields,
} from './types';
import { canonicalJson } from './schema';

export type SyncClassification =
  | 'in_sync'
  | 'local_ahead'
  | 'remote_ahead'
  | 'conflict';

export function isBackupDataEmpty(
  data: BackupSyncData,
  preservedFields?: PreservedBackupFields
): boolean {
  return (
    data.customQuestions.length === 0 &&
    data.studentAttempts.length === 0 &&
    data.simuladoAttempts.length === 0 &&
    Object.keys(data.performanceMap).length === 0 &&
    Object.keys(data.reasoningOverrides).length === 0 &&
    Object.keys(data.studiesMap).length === 0 &&
    Object.keys(data.cesgranrio14StudyMap).length === 0 &&
    Object.keys(preservedFields?.data || {}).length === 0 &&
    Object.keys(preservedFields?.envelope || {}).length === 0
  );
}

export function classifyBackupState(
  localHash: string,
  remoteHash: string,
  localEmpty: boolean,
  remoteEmpty: boolean,
  metadata: BackupSyncMetadata
): SyncClassification {
  if (localHash === remoteHash) return 'in_sync';
  if (!metadata.lastSyncedDataHash) {
    if (localEmpty && !remoteEmpty) return 'remote_ahead';
    if (!localEmpty && remoteEmpty) return 'local_ahead';
    return 'conflict';
  }
  const localChanged = localHash !== metadata.lastSyncedDataHash;
  const remoteChanged = remoteHash !== metadata.lastSyncedDataHash;
  if (localChanged && !remoteChanged) return 'local_ahead';
  if (!localChanged && remoteChanged) return 'remote_ahead';
  return 'conflict';
}

function mergeById<T>(
  local: T[],
  remote: T[],
  getId: (item: T) => string,
  label: string
): { values: T[]; conflicts: string[] } {
  const values = new Map<string, T>();
  const conflicts: string[] = [];
  for (const item of [...local, ...remote]) {
    const id = getId(item);
    const previous = values.get(id);
    if (!previous) {
      values.set(id, item);
      continue;
    }
    if (canonicalJson(previous) !== canonicalJson(item)) {
      conflicts.push(label + ':' + id);
    }
  }
  return { values: Array.from(values.values()), conflicts };
}

function mergeMap<T>(
  local: Record<string, T>,
  remote: Record<string, T>,
  label: string
): { value: Record<string, T>; conflicts: string[] } {
  const value: Record<string, T> = { ...local };
  const conflicts: string[] = [];
  for (const [key, remoteValue] of Object.entries(remote)) {
    if (!(key in value)) {
      value[key] = remoteValue;
    } else if (canonicalJson(value[key]) !== canonicalJson(remoteValue)) {
      conflicts.push(label + ':' + key);
    }
  }
  return { value, conflicts };
}

export function mergeBackupData(
  local: BackupSyncData,
  remote: BackupSyncData
): MergeBackupResult {
  const custom = mergeById(local.customQuestions, remote.customQuestions, (item) => item.id, 'prova/questão');
  const studentAttempts = mergeById(local.studentAttempts, remote.studentAttempts, (item) => item.id, 'resposta');
  const simuladoAttempts = mergeById(
    local.simuladoAttempts,
    remote.simuladoAttempts,
    (item) => item.attemptId,
    'simulado'
  );
  const performance = mergeMap(local.performanceMap, remote.performanceMap, 'desempenho');
  const reasoning = mergeMap(local.reasoningOverrides, remote.reasoningOverrides, 'classificação');
  const studies = mergeMap(local.studiesMap, remote.studiesMap, 'estudo de questão');
  const cesgranrio = mergeMap(
    local.cesgranrio14StudyMap as Record<string, BackupSyncData['cesgranrio14StudyMap'][number]>,
    remote.cesgranrio14StudyMap as Record<string, BackupSyncData['cesgranrio14StudyMap'][number]>,
    'CESGRANRIO'
  );
  return {
    data: {
      customQuestions: custom.values,
      performanceMap: performance.value,
      studentAttempts: studentAttempts.values,
      reasoningOverrides: reasoning.value,
      studiesMap: studies.value,
      simuladoAttempts: simuladoAttempts.values,
      cesgranrio14StudyMap: cesgranrio.value as BackupSyncData['cesgranrio14StudyMap'],
    },
    conflicts: [
      ...custom.conflicts,
      ...studentAttempts.conflicts,
      ...simuladoAttempts.conflicts,
      ...performance.conflicts,
      ...reasoning.conflicts,
      ...studies.conflicts,
      ...cesgranrio.conflicts,
    ],
  };
}

export function mergePreservedFields(
  local: PreservedBackupFields,
  remote: PreservedBackupFields
): { fields: PreservedBackupFields; conflicts: string[] } {
  const data = mergeMap(local.data, remote.data, 'campo desconhecido');
  const envelope = mergeMap(local.envelope, remote.envelope, 'campo de envelope');
  return {
    fields: { data: data.value, envelope: envelope.value },
    conflicts: [...data.conflicts, ...envelope.conflicts],
  };
}
