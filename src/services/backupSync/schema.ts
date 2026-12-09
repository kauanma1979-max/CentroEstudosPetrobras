import {
  parseAndReconcileBackup,
} from '../../utils/examIntelligence';
import type {
  QuestionRecord,
  ExamIntelligenceBackup,
} from '../../types/exam';
import type {
  BackupEnvelopeV2,
  BackupSyncData,
  ParsedBackupDocument,
  PreservedBackupFields,
} from './types';
import { createEmptyBackupSyncData } from './types';

const APP_ID = 'central-inteligencia-provas';
const LEGACY_SCHEMA = 'central-inteligencia-provas-backup';
const DATA_FIELDS = new Set([
  'customQuestions',
  'performanceMap',
  'studentAttempts',
  'reasoningOverrides',
  'studiesMap',
  'simuladoAttempts',
  'cesgranrio14StudyMap',
]);
const ENVELOPE_FIELDS = new Set([
  'app',
  'schemaVersion',
  'revision',
  'updatedAt',
  'installationId',
  'sha256',
  'data',
]);

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalJson(item)).join(',') + ']';
  }
  const object = value as Record<string, unknown>;
  const keys = Object.keys(object).filter((key) => object[key] !== undefined).sort();
  return (
    '{' +
    keys
      .map((key) => JSON.stringify(key) + ':' + canonicalJson(object[key]))
      .join(',') +
    '}'
  );
}

export async function sha256Hex(value: unknown): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Este navegador não oferece SHA-256 seguro para o backup.');
  }
  const bytes = new TextEncoder().encode(canonicalJson(value));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export function getKnownData(data: BackupSyncData): BackupSyncData {
  return {
    customQuestions: data.customQuestions,
    performanceMap: data.performanceMap,
    studentAttempts: data.studentAttempts,
    reasoningOverrides: data.reasoningOverrides,
    studiesMap: data.studiesMap,
    simuladoAttempts: data.simuladoAttempts,
    cesgranrio14StudyMap: data.cesgranrio14StudyMap,
  };
}

export async function hashBackupData(
  data: BackupSyncData,
  preservedFields?: PreservedBackupFields
): Promise<string> {
  return sha256Hex({
    data: {
      ...(preservedFields?.data || {}),
      ...getKnownData(data),
    },
    envelope: preservedFields?.envelope || {},
  });
}

export async function createBackupEnvelope(
  data: BackupSyncData,
  revision: number,
  installationId: string,
  preservedFields?: PreservedBackupFields,
  previousEnvelope?: Partial<BackupEnvelopeV2>
): Promise<BackupEnvelopeV2> {
  const envelope: BackupEnvelopeV2 = {
    ...(preservedFields?.envelope || {}),
    ...(previousEnvelope || {}),
    app: APP_ID,
    schemaVersion: 2,
    revision,
    updatedAt: new Date().toISOString(),
    installationId,
    data: {
      ...(preservedFields?.data || {}),
      ...getKnownData(data),
    },
    sha256: '',
  };
  const unsigned = { ...envelope };
  delete (unsigned as Record<string, unknown>).sha256;
  envelope.sha256 = await sha256Hex(unsigned);
  return envelope;
}

function hasSensitiveCredentialKey(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(hasSensitiveCredentialKey);
  return Object.entries(value as Record<string, unknown>).some(([key, nested]) => {
    if (/(access.?token|refresh.?token|password|private.?key)/i.test(key)) {
      return true;
    }
    return hasSensitiveCredentialKey(nested);
  });
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Backup inválido: o campo ' + label + ' não é um objeto.');
  }
  return value as Record<string, unknown>;
}

function sanitizeSimuladoAttempts(value: unknown): {
  attempts: BackupSyncData['simuladoAttempts'];
  skipped: number;
} {
  if (!Array.isArray(value)) {
    throw new Error('Backup inválido: tentativas de simulados ausentes.');
  }
  const valid = new Map<string, BackupSyncData['simuladoAttempts'][number]>();
  let skipped = 0;
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      skipped += 1;
      continue;
    }
    const attempt = item as BackupSyncData['simuladoAttempts'][number];
    if (
      typeof attempt.attemptId !== 'string' ||
      !attempt.attemptId ||
      typeof attempt.examKey !== 'string' ||
      typeof attempt.examName !== 'string' ||
      !Array.isArray(attempt.questionIds) ||
      !attempt.questionIds.every((id) => typeof id === 'string') ||
      !attempt.answers ||
      typeof attempt.answers !== 'object' ||
      Array.isArray(attempt.answers) ||
      !Object.values(attempt.answers).every((answer) => typeof answer === 'string') ||
      !['in_progress', 'completed', 'abandoned'].includes(attempt.status)
    ) {
      skipped += 1;
      continue;
    }
    const previous = valid.get(attempt.attemptId);
    if (previous && canonicalJson(previous) !== canonicalJson(attempt)) {
      throw new Error(
        'Backup contém tentativas de simulado duplicadas com o mesmo identificador.'
      );
    }
    valid.set(attempt.attemptId, attempt);
  }
  return { attempts: Array.from(valid.values()), skipped };
}

function sanitizeStudyMap(value: unknown): {
  studyMap: BackupSyncData['cesgranrio14StudyMap'];
  skipped: number;
} {
  const raw = requireRecord(value, 'cesgranrio14StudyMap');
  const studyMap: BackupSyncData['cesgranrio14StudyMap'] = {};
  let skipped = 0;
  const statuses = new Set([
    'nao_estudada',
    'em_estudo',
    'revisada',
    'dominada',
    'reaprender',
  ]);
  for (const [key, valueEntry] of Object.entries(raw)) {
    const questionNumber = Number(key);
    if (
      !Number.isInteger(questionNumber) ||
      questionNumber < 21 ||
      questionNumber > 60 ||
      !valueEntry ||
      typeof valueEntry !== 'object' ||
      Array.isArray(valueEntry)
    ) {
      skipped += 1;
      continue;
    }
    const entry = valueEntry as Record<string, unknown>;
    if (
      typeof entry.status !== 'string' ||
      !statuses.has(entry.status) ||
      typeof entry.difficult !== 'boolean' ||
      typeof entry.favorite !== 'boolean' ||
      typeof entry.note !== 'string' ||
      typeof entry.opened !== 'boolean' ||
      typeof entry.updatedAt !== 'string'
    ) {
      skipped += 1;
      continue;
    }
    studyMap[questionNumber] = {
      status: entry.status as BackupSyncData['cesgranrio14StudyMap'][number]['status'],
      difficult: entry.difficult,
      favorite: entry.favorite,
      note: entry.note,
      opened: entry.opened,
      updatedAt: entry.updatedAt,
    };
  }
  return { studyMap, skipped };
}

function preserveUnknownFields(
  envelope: Record<string, unknown>,
  data: Record<string, unknown>
): PreservedBackupFields {
  const unknownData: Record<string, unknown> = {};
  const unknownEnvelope: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!DATA_FIELDS.has(key)) unknownData[key] = value;
  }
  for (const [key, value] of Object.entries(envelope)) {
    if (!ENVELOPE_FIELDS.has(key)) unknownEnvelope[key] = value;
  }
  return { data: unknownData, envelope: unknownEnvelope };
}

function parseLegacyBackup(
  record: Record<string, unknown>,
  baseQuestions: QuestionRecord[],
  currentData: BackupSyncData
): ParsedBackupDocument {
  const rawData = requireRecord(record.data, 'data');
  if (hasSensitiveCredentialKey(record)) {
    throw new Error('Backup rejeitado: o arquivo contém campos de credenciais.');
  }
  const legacy = parseAndReconcileBackup(
    JSON.stringify(record as unknown as ExamIntelligenceBackup),
    baseQuestions
  );
  const preservedFields = preserveUnknownFields(record, rawData);
  const data = {
    ...currentData,
    ...legacy.data,
    simuladoAttempts: currentData.simuladoAttempts,
    cesgranrio14StudyMap: currentData.cesgranrio14StudyMap,
  };
  return {
    envelope: {
      app: APP_ID,
      schemaVersion: 2,
      revision: 0,
      updatedAt: legacy.exportedAt,
      installationId: 'legacy-import',
      sha256: '',
      data: { ...preservedFields.data, ...getKnownData(data) },
      ...preservedFields.envelope,
    },
    data,
    preservedFields,
    skippedRecords: legacy.skippedOrphans,
    skippedOrphans: legacy.skippedOrphans,
    isLegacy: true,
  };
}

export async function parseBackupDocument(
  rawJson: string,
  baseQuestions: QuestionRecord[],
  currentData: BackupSyncData
): Promise<ParsedBackupDocument> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('O arquivo selecionado não contém um JSON válido.');
  }
  const record = requireRecord(parsed, 'raiz');
  if (
    record.schema === LEGACY_SCHEMA &&
    record.version === 1 &&
    record.data &&
    typeof record.data === 'object'
  ) {
    return parseLegacyBackup(record, baseQuestions, currentData);
  }
  if (
    record.app !== APP_ID ||
    record.schemaVersion !== 2 ||
    !Number.isInteger(record.revision) ||
    (record.revision as number) < 1 ||
    typeof record.updatedAt !== 'string' ||
    typeof record.installationId !== 'string' ||
    typeof record.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(record.sha256)
  ) {
    throw new Error('Backup incompatível ou incompleto.');
  }
  const rawData = requireRecord(record.data, 'data');
  if (hasSensitiveCredentialKey(record)) {
    throw new Error('Backup rejeitado: o arquivo contém campos de credenciais.');
  }
  const unsigned = { ...record };
  delete unsigned.sha256;
  if ((await sha256Hex(unsigned)).toLowerCase() !== record.sha256.toLowerCase()) {
    throw new Error('A validação SHA-256 falhou; o backup pode estar adulterado.');
  }
  for (const field of DATA_FIELDS) {
    if (!(field in rawData)) {
      throw new Error('Backup incompleto: campo obrigatório ausente: ' + field);
    }
  }
  const coreJson = JSON.stringify({
    schema: LEGACY_SCHEMA,
    version: 1,
    exportedAt: record.updatedAt,
    data: {
      customQuestions: rawData.customQuestions,
      performanceMap: rawData.performanceMap,
      studentAttempts: rawData.studentAttempts,
      reasoningOverrides: rawData.reasoningOverrides,
      studiesMap: rawData.studiesMap,
    },
  });
  const core = parseAndReconcileBackup(coreJson, baseQuestions);
  const simulado = sanitizeSimuladoAttempts(rawData.simuladoAttempts);
  const cesgranrio = sanitizeStudyMap(rawData.cesgranrio14StudyMap);
  const data: BackupSyncData = {
    ...core.data,
    simuladoAttempts: simulado.attempts,
    cesgranrio14StudyMap: cesgranrio.studyMap,
  };
  const skippedRecords =
    core.skippedOrphans + simulado.skipped + cesgranrio.skipped;
  return {
    envelope: record as unknown as BackupEnvelopeV2,
    data,
    preservedFields: preserveUnknownFields(record, rawData),
    skippedRecords,
    skippedOrphans: skippedRecords,
    isLegacy: false,
  };
}
