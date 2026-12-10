import { OFFICIAL_BACKUP_FILENAME } from './driveConfig';
import type {
  BackupDataPayload,
  BackupEnvelopeV1,
  BackupStructureSummary,
  BackupValidationResult,
  Sha256ValidationStatus,
} from './types';

export const EXPECTED_APP_ID = 'central-de-provas';
export const EXPECTED_SCHEMA_VERSION = 1;

export class BackupValidationError extends Error {
  readonly code:
    | 'INVALID_FILENAME'
    | 'INVALID_JSON'
    | 'INVALID_ENVELOPE'
    | 'INVALID_APP'
    | 'UNSUPPORTED_SCHEMA'
    | 'MISSING_DATA_STRUCTURE'
    | 'SHA256_MISMATCH';

  constructor(
    code:
      | 'INVALID_FILENAME'
      | 'INVALID_JSON'
      | 'INVALID_ENVELOPE'
      | 'INVALID_APP'
      | 'UNSUPPORTED_SCHEMA'
      | 'MISSING_DATA_STRUCTURE'
      | 'SHA256_MISMATCH',
    message: string
  ) {
    super(message);
    this.name = 'BackupValidationError';
    this.code = code;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Serialização determinística com chaves ordenadas recursivamente para cálculo consistente de SHA-256.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  const entries = sortedKeys.map(
    (key) => `${JSON.stringify(key)}:${canonicalJsonStringify(obj[key])}`
  );
  return `{${entries.join(',')}}`;
}

export async function computeSha256Hex(text: string): Promise<string> {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.subtle) {
    throw new Error('Web Crypto API (crypto.subtle) indisponível neste ambiente.');
  }
  const bytes = new TextEncoder().encode(text);
  const digest = await cryptoObj.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeBackupDataSha256(
  data: BackupDataPayload
): Promise<string> {
  return computeSha256Hex(canonicalJsonStringify(data));
}

export function summarizeBackupData(
  data: BackupDataPayload
): BackupStructureSummary {
  const customQuestionsCount = data.customQuestions.length;
  const performanceEntriesCount = Object.keys(data.performanceMap).length;
  const studentAttemptsCount = data.studentAttempts.length;
  const reasoningOverridesCount = Object.keys(data.reasoningOverrides).length;
  const distractorStudiesCount = Object.keys(data.studiesMap).length;
  const simuladoAttemptsCount = data.simuladoAttempts.length;
  const cesgranrio14StudyEntriesCount = Object.keys(
    data.cesgranrio14StudyMap
  ).length;

  return {
    customQuestionsCount,
    performanceEntriesCount,
    studentAttemptsCount,
    reasoningOverridesCount,
    distractorStudiesCount,
    simuladoAttemptsCount,
    cesgranrio14StudyEntriesCount,
    totalItemsCount:
      customQuestionsCount +
      performanceEntriesCount +
      studentAttemptsCount +
      reasoningOverridesCount +
      distractorStudiesCount +
      simuladoAttemptsCount +
      cesgranrio14StudyEntriesCount,
  };
}

/**
 * Valida o arquivo de backup sem gravar ou restaurar nada no localStorage.
 */
export async function validateAndSummarizeBackup(input: {
  fileId: string;
  fileName: string;
  rawJsonText?: string;
  parsedJson?: unknown;
  expectedFileName?: string;
}): Promise<BackupValidationResult> {
  const expectedName = input.expectedFileName ?? OFFICIAL_BACKUP_FILENAME;
  if (input.fileName.trim() !== expectedName) {
    throw new BackupValidationError(
      'INVALID_FILENAME',
      `Nome de arquivo inválido ("${input.fileName}"). O nome oficial esperado é "${expectedName}".`
    );
  }

  let root: unknown = input.parsedJson;
  if (root === undefined) {
    if (typeof input.rawJsonText !== 'string') {
      throw new BackupValidationError(
        'INVALID_JSON',
        'Nenhum conteúdo JSON foi fornecido para validação.'
      );
    }
    try {
      root = JSON.parse(input.rawJsonText);
    } catch {
      throw new BackupValidationError(
        'INVALID_JSON',
        'O arquivo não contém um JSON válido.'
      );
    }
  }

  if (!isPlainObject(root)) {
    throw new BackupValidationError(
      'INVALID_ENVELOPE',
      'A raiz do JSON deve ser um objeto estruturado.'
    );
  }

  if (root.app !== EXPECTED_APP_ID) {
    throw new BackupValidationError(
      'INVALID_APP',
      `Identificador de aplicação inválido ("${String(root.app ?? '')}"). Esperado: "${EXPECTED_APP_ID}".`
    );
  }

  if (root.schemaVersion !== EXPECTED_SCHEMA_VERSION) {
    throw new BackupValidationError(
      'UNSUPPORTED_SCHEMA',
      `Versão de esquema incompatível (${String(root.schemaVersion ?? 'ausente')}). Esperada: ${EXPECTED_SCHEMA_VERSION}.`
    );
  }

  if (!isPlainObject(root.data)) {
    throw new BackupValidationError(
      'MISSING_DATA_STRUCTURE',
      'O campo obrigatório "data" está ausente ou não é um objeto válido.'
    );
  }

  const rawData = root.data;
  const requiredArrays: Array<keyof BackupDataPayload> = [
    'customQuestions',
    'studentAttempts',
    'simuladoAttempts',
  ];
  const requiredMaps: Array<keyof BackupDataPayload> = [
    'performanceMap',
    'reasoningOverrides',
    'studiesMap',
    'cesgranrio14StudyMap',
  ];

  for (const key of requiredArrays) {
    if (!Array.isArray(rawData[key])) {
      throw new BackupValidationError(
        'MISSING_DATA_STRUCTURE',
        `Estrutura obrigatória "${key}" ausente ou inválida (esperado array).`
      );
    }
  }

  for (const key of requiredMaps) {
    if (!isPlainObject(rawData[key])) {
      throw new BackupValidationError(
        'MISSING_DATA_STRUCTURE',
        `Estrutura obrigatória "${key}" ausente ou inválida (esperado objeto).`
      );
    }
  }

  const dataPayload: BackupDataPayload = {
    customQuestions: rawData.customQuestions as BackupDataPayload['customQuestions'],
    performanceMap: rawData.performanceMap as BackupDataPayload['performanceMap'],
    studentAttempts: rawData.studentAttempts as BackupDataPayload['studentAttempts'],
    reasoningOverrides:
      rawData.reasoningOverrides as BackupDataPayload['reasoningOverrides'],
    studiesMap: rawData.studiesMap as BackupDataPayload['studiesMap'],
    simuladoAttempts:
      rawData.simuladoAttempts as BackupDataPayload['simuladoAttempts'],
    cesgranrio14StudyMap:
      rawData.cesgranrio14StudyMap as BackupDataPayload['cesgranrio14StudyMap'],
  };

  const computedSha256 = await computeBackupDataSha256(dataPayload);
  const rawSha = typeof root.sha256 === 'string' ? root.sha256.trim() : '';
  const warnings: string[] = [];
  let sha256Status: Sha256ValidationStatus = 'absent';

  if (rawSha) {
    if (rawSha.toLowerCase() !== computedSha256.toLowerCase()) {
      throw new BackupValidationError(
        'SHA256_MISMATCH',
        'Falha na verificação de integridade SHA-256: os dados do arquivo não conferem com o hash registrado.'
      );
    }
    sha256Status = 'verified';
  } else {
    warnings.push(
      'Campo sha256 ausente no envelope; estrutura JSON e todas as 7 coleções foram validadas.'
    );
  }

  const envelope: BackupEnvelopeV1 = {
    app: 'central-de-provas',
    schemaVersion: 1,
    revision:
      typeof root.revision === 'number' && Number.isFinite(root.revision)
        ? root.revision
        : 0,
    updatedAt: typeof root.updatedAt === 'string' ? root.updatedAt : '',
    installationId:
      typeof root.installationId === 'string' ? root.installationId : '',
    sha256: rawSha || undefined,
    data: dataPayload,
  };

  return {
    valid: true,
    fileId: input.fileId,
    fileName: input.fileName.trim(),
    envelope,
    sha256Status,
    computedSha256,
    expectedSha256: rawSha || null,
    summary: summarizeBackupData(dataPayload),
    warnings,
  };
}
