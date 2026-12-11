import { OFFICIAL_BACKUP_FILENAME } from './driveConfig';
import type {
  BackupCompatibilityDiagnostic,
  BackupDataPayload,
  BackupDiagnosticFieldState,
  BackupEnvelopeV1,
  BackupIncompatibilityIssue,
  BackupStructureDiagnosticRow,
  BackupStructureKey,
  BackupStructureSummary,
  BackupValidationResult,
  ComparativeStructureAuditRow,
  DetectedBackupFormat,
  DriveOperationStateSnapshot,
  DriveWriteOperationStatus,
  LocalStorageAuditResult,
  LocalStructureAuditRow,
  LocalVsDriveAuditReport,
  Sha256ValidationStatus,
  StructurePresenceState,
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

export const EXPECTED_STRUCTURE_SPECS: Array<{
  key: BackupStructureKey;
  label: string;
  storageKey: string;
  expectedType: 'array' | 'object';
}> = [
  {
    key: 'customQuestions',
    label: 'Provas e questões personalizadas',
    storageKey: 'exam_intel_custom_questions_v1',
    expectedType: 'array',
  },
  {
    key: 'performanceMap',
    label: 'Mapa de desempenho por questão',
    storageKey: 'exam_intel_performance_v1',
    expectedType: 'object',
  },
  {
    key: 'studentAttempts',
    label: 'Histórico de tentativas individuais',
    storageKey: 'exam_intel_student_attempts_v1',
    expectedType: 'array',
  },
  {
    key: 'reasoningOverrides',
    label: 'Classificações manuais de raciocínio',
    storageKey: 'exam_intel_reasoning_overrides_v1',
    expectedType: 'object',
  },
  {
    key: 'studiesMap',
    label: 'Estudos de engenharia e distratores',
    storageKey: 'exam_intel_distractor_studies_v1',
    expectedType: 'object',
  },
  {
    key: 'simuladoAttempts',
    label: 'Tentativas e resultados de simulados',
    storageKey: 'exam_intel_simulados_attempts_v1',
    expectedType: 'array',
  },
  {
    key: 'cesgranrio14StudyMap',
    label: 'Estudo da prova Transpetro',
    storageKey: 'exam_intel_cesgranrio14_study_v1',
    expectedType: 'object',
  },
];

const KNOWN_ENVELOPE_ROOT_KEYS = new Set([
  'app',
  'schema',
  'schemaVersion',
  'version',
  'revision',
  'updatedAt',
  'exportedAt',
  'installationId',
  'sha256',
  'counts',
  'data',
]);

const KNOWN_DATA_KEYS = new Set<string>(
  EXPECTED_STRUCTURE_SPECS.map((spec) => spec.key)
);

function detectValueKind(
  value: unknown
): BackupStructureDiagnosticRow['actualType'] {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'object') return 'object';
  return 'primitive';
}

function formatDiagnosticScalar(value: unknown): string {
  if (value === undefined) return '(ausente)';
  if (value === null) return 'null';
  if (typeof value === 'string') {
    return value === '' ? '"" (string vazia)' : JSON.stringify(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) return `[Array(${value.length})]`;
  return '[Objeto]';
}

function readFieldState(
  obj: Record<string, unknown> | null,
  key: string
): BackupDiagnosticFieldState {
  if (!obj || !(key in obj)) {
    return { present: false, value: undefined };
  }
  return { present: true, value: obj[key] };
}

/**
 * Executa diagnóstico estrutural completo (100% somente leitura) de um JSON incompatível ou legado,
 * preservando campos desconhecidos e sem gravar nada no Google Drive nem no localStorage.
 */
export async function diagnoseIncompatibleBackup(input: {
  fileId: string;
  fileName: string;
  rawJsonText?: string;
  parsedJson?: unknown;
  errorCode?: string;
  errorMessage?: string;
}): Promise<BackupCompatibilityDiagnostic> {
  const inspectedAt = new Date().toISOString();
  const rawText =
    typeof input.rawJsonText === 'string'
      ? input.rawJsonText
      : JSON.stringify(input.parsedJson ?? null);
  const fileSizeBytes = new TextEncoder().encode(rawText).byteLength;
  const rawSha256 = await computeSha256Hex(rawText);

  let parsed = input.parsedJson;
  if (parsed === undefined && typeof input.rawJsonText === 'string') {
    try {
      parsed = JSON.parse(input.rawJsonText);
    } catch {
      parsed = undefined;
    }
  }

  const rootObj = isPlainObject(parsed) ? parsed : null;
  const rootKeys = rootObj ? Object.keys(rootObj) : [];
  const unknownRootKeys = rootKeys.filter(
    (key) => !KNOWN_ENVELOPE_ROOT_KEYS.has(key)
  );

  const envelopeFields = {
    app: readFieldState(rootObj, 'app'),
    schema: readFieldState(rootObj, 'schema'),
    schemaVersion: readFieldState(rootObj, 'schemaVersion'),
    version: readFieldState(rootObj, 'version'),
    revision: readFieldState(rootObj, 'revision'),
    updatedAt: readFieldState(rootObj, 'updatedAt'),
    exportedAt: readFieldState(rootObj, 'exportedAt'),
    installationId: readFieldState(rootObj, 'installationId'),
    sha256: readFieldState(rootObj, 'sha256'),
  };

  const dataContainer =
    rootObj && isPlainObject(rootObj.data) ? rootObj.data : null;
  const dataKeys = dataContainer ? Object.keys(dataContainer) : [];
  const unknownDataKeys = dataKeys.filter((key) => !KNOWN_DATA_KEYS.has(key));

  const structures: BackupStructureDiagnosticRow[] = EXPECTED_STRUCTURE_SPECS.map(
    (spec) => {
      const value = dataContainer ? dataContainer[spec.key] : undefined;
      const present = Boolean(dataContainer && spec.key in dataContainer);
      const actualType = detectValueKind(value);
      const compatible =
        spec.expectedType === 'array'
          ? actualType === 'array'
          : actualType === 'object';
      let count: number | null = null;
      if (actualType === 'array') {
        count = (value as unknown[]).length;
      } else if (actualType === 'object') {
        count = Object.keys(value as Record<string, unknown>).length;
      }
      return {
        key: spec.key,
        label: spec.label,
        storageKey: spec.storageKey,
        expectedType: spec.expectedType,
        present,
        actualType,
        compatible,
        count,
      };
    }
  );

  const totalRecognizedRecords = structures.reduce(
    (sum, row) => sum + (row.count ?? 0),
    0
  );

  let detectedFormat: DetectedBackupFormat = 'unknown-object';
  let detectedFormatLabel = 'Objeto JSON com envelope não reconhecido';
  if (!rootObj) {
    detectedFormat = 'invalid-root';
    detectedFormatLabel = 'Raiz JSON não estruturada como objeto';
  } else if (
    envelopeFields.schema.value === 'central-inteligencia-provas-backup' ||
    (envelopeFields.schema.present &&
      envelopeFields.version.present &&
      !envelopeFields.app.present &&
      !envelopeFields.schemaVersion.present)
  ) {
    detectedFormat = 'legacy-local-export';
    detectedFormatLabel =
      'Backup JSON local legado (schema: "central-inteligencia-provas-backup", version: 1)';
  } else if (
    dataContainer &&
    (envelopeFields.app.present ||
      envelopeFields.schemaVersion.present ||
      envelopeFields.revision.present ||
      envelopeFields.installationId.present ||
      envelopeFields.updatedAt.present ||
      structures.some((s) => s.present))
  ) {
    detectedFormat = 'drive-v1-incomplete';
    detectedFormatLabel =
      'Envelope Drive v1 com campo(s) obrigatório(s) ausente(s) ou divergente(s)';
  }

  const issues: BackupIncompatibilityIssue[] = [];

  if (!rootObj) {
    issues.push({
      field: '(raiz)',
      severity: 'error',
      found: detectValueKind(parsed),
      expected: 'objeto JSON { ... }',
      detail: 'O arquivo não possui um objeto JSON na raiz.',
    });
  } else {
    if (envelopeFields.app.value !== EXPECTED_APP_ID) {
      issues.push({
        field: 'app',
        severity: 'error',
        found: envelopeFields.app.present
          ? formatDiagnosticScalar(envelopeFields.app.value)
          : '(ausente)',
        expected: JSON.stringify(EXPECTED_APP_ID),
        detail:
          envelopeFields.app.present
            ? `O campo "app" está com valor ${formatDiagnosticScalar(envelopeFields.app.value)}.`
            : envelopeFields.schema.present
            ? `O campo "app" está ausente; o arquivo usa o identificador legado "schema": ${formatDiagnosticScalar(envelopeFields.schema.value)}.`
            : 'O campo obrigatório "app" está ausente no envelope.',
      });
    }

    if (envelopeFields.schemaVersion.value !== EXPECTED_SCHEMA_VERSION) {
      issues.push({
        field: 'schemaVersion',
        severity: 'error',
        found: envelopeFields.schemaVersion.present
          ? formatDiagnosticScalar(envelopeFields.schemaVersion.value)
          : '(ausente)',
        expected: String(EXPECTED_SCHEMA_VERSION),
        detail: envelopeFields.version.present
          ? `O campo "schemaVersion" está ausente; o arquivo traz "version": ${formatDiagnosticScalar(envelopeFields.version.value)}.`
          : 'O campo obrigatório "schemaVersion" está ausente ou diferente de 1.',
      });
    }

    if (!dataContainer) {
      issues.push({
        field: 'data',
        severity: 'error',
        found: 'data' in rootObj ? detectValueKind(rootObj.data) : '(ausente)',
        expected: 'objeto contendo as 7 estruturas de progresso',
        detail: 'O bloco obrigatório "data" não é um objeto válido.',
      });
    } else {
      for (const row of structures) {
        if (!row.present) {
          issues.push({
            field: `data.${row.key}`,
            severity: 'error',
            found: '(ausente)',
            expected: row.expectedType,
            detail: `A estrutura "${row.key}" (${row.label}) não existe em "data".`,
          });
        } else if (!row.compatible) {
          issues.push({
            field: `data.${row.key}`,
            severity: 'error',
            found: row.actualType,
            expected: row.expectedType,
            detail: `A estrutura "${row.key}" veio como ${row.actualType}, mas o esperado é ${row.expectedType}.`,
          });
        }
      }
    }

    if (!envelopeFields.revision.present) {
      issues.push({
        field: 'revision',
        severity: 'warning',
        found: '(ausente)',
        expected: 'número inteiro >= 0 (ex.: 1)',
        detail:
          'Metadado opcional na leitura, mas recomendado no envelope v1 para controle de revisão.',
      });
    }

    if (!envelopeFields.updatedAt.present) {
      issues.push({
        field: 'updatedAt',
        severity: 'warning',
        found: '(ausente)',
        expected: 'timestamp ISO-8601',
        detail: envelopeFields.exportedAt.present
          ? `Arquivo possui "exportedAt": ${formatDiagnosticScalar(envelopeFields.exportedAt.value)}, sem "updatedAt".`
          : 'Timestamp "updatedAt" ausente no envelope.',
      });
    }

    if (!envelopeFields.installationId.present) {
      issues.push({
        field: 'installationId',
        severity: 'warning',
        found: '(ausente)',
        expected: 'identificador da instalação',
        detail: 'Metadado de origem da instalação ausente no envelope.',
      });
    }
  }

  const allSevenCompatible = structures.every((row) => row.compatible);
  const existingEnvelopeSha256 =
    typeof envelopeFields.sha256.value === 'string' &&
    envelopeFields.sha256.value.trim()
      ? envelopeFields.sha256.value.trim()
      : null;

  let computedDataSha256: string | null = null;
  if (dataContainer && allSevenCompatible) {
    const candidatePayload: BackupDataPayload = {
      customQuestions: dataContainer.customQuestions as BackupDataPayload['customQuestions'],
      performanceMap: dataContainer.performanceMap as BackupDataPayload['performanceMap'],
      studentAttempts: dataContainer.studentAttempts as BackupDataPayload['studentAttempts'],
      reasoningOverrides: dataContainer.reasoningOverrides as BackupDataPayload['reasoningOverrides'],
      studiesMap: dataContainer.studiesMap as BackupDataPayload['studiesMap'],
      simuladoAttempts: dataContainer.simuladoAttempts as BackupDataPayload['simuladoAttempts'],
      cesgranrio14StudyMap: dataContainer.cesgranrio14StudyMap as BackupDataPayload['cesgranrio14StudyMap'],
    };
    computedDataSha256 = await computeBackupDataSha256(candidatePayload);

    if (
      existingEnvelopeSha256 &&
      existingEnvelopeSha256.toLowerCase() !== computedDataSha256.toLowerCase()
    ) {
      issues.push({
        field: 'sha256',
        severity: 'error',
        found: existingEnvelopeSha256,
        expected: computedDataSha256,
        detail:
          'O hash "sha256" salvo no envelope não confere com o cálculo canônico do bloco "data".',
      });
    }
  } else if (!existingEnvelopeSha256) {
    issues.push({
      field: 'sha256',
      severity: 'warning',
      found: '(ausente)',
      expected: 'hash SHA-256 hexadecimal do bloco "data" canônico',
      detail:
        'O campo "sha256" está ausente no envelope; na validação v1 gera aviso se continuar ausente ou verificação exata se recalculado.',
    });
  }

  const missingStructures = structures.filter((row) => !row.present);
  const invalidTypeStructures = structures.filter(
    (row) => row.present && !row.compatible
  );

  const proposedPatches: BackupCompatibilityDiagnostic['migrationProposal']['proposedPatches'] =
    [];

  if (rootObj) {
    if (envelopeFields.app.value !== EXPECTED_APP_ID) {
      proposedPatches.push({
        field: 'app',
        action: 'set',
        valuePreview: '"central-de-provas"',
        rationale:
          'Define o identificador oficial da aplicação exigido pela validação da Central de Provas.',
      });
    }

    if (envelopeFields.schemaVersion.value !== EXPECTED_SCHEMA_VERSION) {
      proposedPatches.push({
        field: 'schemaVersion',
        action: envelopeFields.schemaVersion.present ? 'set' : 'add_if_missing',
        valuePreview: '1',
        rationale: envelopeFields.version.present
          ? `Adiciona "schemaVersion": 1 mantendo o campo original "version": ${formatDiagnosticScalar(envelopeFields.version.value)} sem alterá-lo.`
          : 'Define a versão de esquema esperada pelo validador v1.',
      });
    }

    if (!envelopeFields.revision.present) {
      proposedPatches.push({
        field: 'revision',
        action: 'add_if_missing',
        valuePreview: '1',
        rationale: 'Adiciona revisão inicial caso o envelope legado não possua "revision".',
      });
    }

    if (!envelopeFields.updatedAt.present) {
      proposedPatches.push({
        field: 'updatedAt',
        action: 'add_if_missing',
        valuePreview:
          typeof envelopeFields.exportedAt.value === 'string' &&
          envelopeFields.exportedAt.value.trim()
            ? JSON.stringify(envelopeFields.exportedAt.value)
            : '(timestamp ISO da migração autorizada)',
        rationale:
          typeof envelopeFields.exportedAt.value === 'string' &&
          envelopeFields.exportedAt.value.trim()
            ? 'Reaproveita a data original de "exportedAt" preservando o histórico.'
            : 'Preenche "updatedAt" apenas se ausente.',
      });
    }

    if (!envelopeFields.installationId.present) {
      proposedPatches.push({
        field: 'installationId',
        action: 'add_if_missing',
        valuePreview: '"legacy-import" (ou ID gerado apenas na migração)',
        rationale:
          'Mantém rastreabilidade sem inventar progresso acadêmico.',
      });
    }

    if (dataContainer) {
      for (const missingRow of missingStructures) {
        proposedPatches.push({
          field: `data.${missingRow.key}`,
          action: 'add_if_missing',
          valuePreview: missingRow.expectedType === 'array' ? '[]' : '{}',
          rationale: `Coleção ausente no formato anterior (${missingRow.label}); só deve ser inicializada vazia se autorizada na migração, sem tocar nas demais coleções.`,
        });
      }
    }

    const preservedUnknownFields = [
      ...unknownRootKeys.map((k) => `(raiz).${k}`),
      ...(envelopeFields.schema.present ? ['(raiz).schema'] : []),
      ...(envelopeFields.version.present ? ['(raiz).version'] : []),
      ...(envelopeFields.exportedAt.present ? ['(raiz).exportedAt'] : []),
      ...('counts' in rootObj ? ['(raiz).counts'] : []),
      ...unknownDataKeys.map((k) => `data.${k}`),
    ];

    for (const preserved of preservedUnknownFields) {
      proposedPatches.push({
        field: preserved,
        action: 'preserve',
        valuePreview: '(inalterado)',
        rationale:
          'Campo adicional ou legado preservado integralmente sem descarte.',
      });
    }

    const requiresRecalculation =
      Boolean(existingEnvelopeSha256) ||
      !allSevenCompatible ||
      (computedDataSha256 !== null &&
        existingEnvelopeSha256?.toLowerCase() !==
          computedDataSha256.toLowerCase());

    const shaSteps = [
      '1. Extrair exatamente o objeto "data" com as 7 coleções obrigatórias (customQuestions, performanceMap, studentAttempts, reasoningOverrides, studiesMap, simuladoAttempts, cesgranrio14StudyMap), sem remover registros.',
      '2. Serializar o objeto "data" de forma determinística com canonicalJsonStringify(data) (chaves ordenadas recursivamente em ordem lexicográfica, ignorando valores undefined e sem espaços extras).',
      '3. Calcular o digest SHA-256 em hexadecimal minúsculo sobre os bytes UTF-8 dessa string canônica (crypto.subtle.digest("SHA-256", bytes)).',
      '4. Gravar o resultado no campo de topo "sha256" do envelope antes de qualquer escrita futura autorizada — o hash depende apenas do bloco "data" canônico (não muda por causa de "app", "schemaVersion" ou campos de envelope).',
    ];

    const onlyAppIssue =
      Boolean(dataContainer) &&
      allSevenCompatible &&
      envelopeFields.schemaVersion.value === EXPECTED_SCHEMA_VERSION &&
      envelopeFields.app.value !== EXPECTED_APP_ID &&
      (!existingEnvelopeSha256 ||
        (computedDataSha256 !== null &&
          existingEnvelopeSha256.toLowerCase() ===
            computedDataSha256.toLowerCase()));

    const summary = onlyAppIssue
      ? 'O bloco "data" (todas as 7 estruturas) e "schemaVersion": 1 já estão íntegros; basta corrigir o campo "app" do envelope para "central-de-provas", preservando todos os dados e campos extras.'
      : detectedFormat === 'legacy-local-export'
      ? `O arquivo usa o formato de exportação local legado (${formatDiagnosticScalar(envelopeFields.schema.value)}). A migração proposta adiciona os campos de envelope v1 ("app": "central-de-provas", "schemaVersion": 1), inicializa explicitamente ${missingStructures.length} coleção(ões) ausente(s) como vazias e preserva integralmente os ${totalRecognizedRecords} registros existentes e os campos legados.`
      : `Foram detectadas ${issues.filter((i) => i.severity === 'error').length} incompatibilidade(s) impeditiva(s) e ${issues.filter((i) => i.severity === 'warning').length} aviso(s). Todas as coleções existentes (${totalRecognizedRecords} registros) e campos extras podem ser preservados na migração após sua autorização.`;

    const plainTextLines = [
      '=== RELATÓRIO DE COMPATIBILIDADE (SOMENTE LEITURA) ===',
      `Arquivo: ${input.fileName} (File ID: ${input.fileId})`,
      `Tamanho UTF-8: ${fileSizeBytes} bytes | SHA-256 bruto do arquivo: ${rawSha256}`,
      `Inspecionado em: ${inspectedAt}`,
      '',
      '1. IDENTIFICADOR ENCONTRADO NO ARQUIVO',
      `- app: ${envelopeFields.app.present ? formatDiagnosticScalar(envelopeFields.app.value) : '(ausente)'}`,
      `- schema (legado): ${envelopeFields.schema.present ? formatDiagnosticScalar(envelopeFields.schema.value) : '(ausente)'}`,
      `- Formato detectado: ${detectedFormatLabel}`,
      '',
      '2. ESTRUTURA REAL DO JSON',
      `- Chaves na raiz (${rootKeys.length}): ${rootKeys.length > 0 ? rootKeys.join(', ') : '(nenhuma)'}`,
      `- schemaVersion: ${envelopeFields.schemaVersion.present ? formatDiagnosticScalar(envelopeFields.schemaVersion.value) : '(ausente)'}`,
      `- version (legado): ${envelopeFields.version.present ? formatDiagnosticScalar(envelopeFields.version.value) : '(ausente)'}`,
      `- revision: ${envelopeFields.revision.present ? formatDiagnosticScalar(envelopeFields.revision.value) : '(ausente)'}`,
      `- updatedAt: ${envelopeFields.updatedAt.present ? formatDiagnosticScalar(envelopeFields.updatedAt.value) : '(ausente)'}`,
      `- exportedAt (legado): ${envelopeFields.exportedAt.present ? formatDiagnosticScalar(envelopeFields.exportedAt.value) : '(ausente)'}`,
      `- installationId: ${envelopeFields.installationId.present ? formatDiagnosticScalar(envelopeFields.installationId.value) : '(ausente)'}`,
      `- sha256 (envelope): ${existingEnvelopeSha256 ?? '(ausente)'}`,
      `- Chaves dentro de "data" (${dataKeys.length}): ${dataKeys.length > 0 ? dataKeys.join(', ') : '(bloco data ausente)'}`,
      `- Campos extras/desconhecidos preservados: ${preservedUnknownFields.length > 0 ? preservedUnknownFields.join(', ') : 'nenhum'}`,
      '',
      '3. CONTAGEM DOS REGISTROS NAS 7 ESTRUTURAS',
      ...structures.map(
        (row) =>
          `- ${row.key} (${row.label}): ${row.compatible ? `${row.count ?? 0} registro(s)` : row.present ? `TIPO INVÁLIDO (${row.actualType})` : 'AUSENTE'} [esperado: ${row.expectedType}]`
      ),
      `Total de registros reconhecidos: ${totalRecognizedRecords}`,
      '',
      '4. CAMPOS AUSENTES OU INCOMPATÍVEIS',
      ...(issues.length > 0
        ? issues.map(
            (iss) =>
              `- [${iss.severity.toUpperCase()}] ${iss.field}: encontrado ${iss.found} | esperado ${iss.expected} — ${iss.detail}`
          )
        : ['- Nenhuma incompatibilidade encontrada.']),
      '',
      '5. COMPARAÇÃO ENTRE FORMATO ENCONTRADO E ATUAL (Drive v1)',
      `- Encontrado: app=${envelopeFields.app.present ? formatDiagnosticScalar(envelopeFields.app.value) : '(ausente)'}, schemaVersion=${envelopeFields.schemaVersion.present ? formatDiagnosticScalar(envelopeFields.schemaVersion.value) : '(ausente)'}, estruturas em data=${structures.filter((s) => s.compatible).length}/7`,
      '- Esperado: app="central-de-provas", schemaVersion=1, estruturas em data=7/7',
      '',
      '6. PROPOSTA DE MIGRAÇÃO (AGUARDANDO AUTORIZAÇÃO)',
      `- Resumo: ${summary}`,
      ...proposedPatches.map(
        (p) => `- [${p.action.toUpperCase()}] ${p.field} => ${p.valuePreview} (${p.rationale})`
      ),
      `- SHA-256 calculado sobre "data" atual: ${computedDataSha256 ?? 'não calculável até existir as 7 estruturas válidas'}`,
      '- Procedimento SHA-256:',
      ...shaSteps.map((s) => `  ${s}`),
      '',
      '7. CONFIRMAÇÃO DE PROTEÇÃO DOS DADOS',
      '- Nenhuma modificação foi executada no Google Drive (nenhum PATCH ou POST), nenhum arquivo foi criado/sobrescrito e nada foi restaurado no localStorage.',
    ];

    return {
      inspectedAt,
      fileId: input.fileId,
      fileName: input.fileName,
      fileSizeBytes,
      rawSha256,
      errorCode: input.errorCode ?? 'VALIDATION_FAILED',
      errorMessage: input.errorMessage ?? 'Arquivo incompatível com o esquema Drive v1.',
      detectedFormat,
      detectedFormatLabel,
      rootKeys,
      unknownRootKeys,
      dataKeys,
      unknownDataKeys,
      envelopeFields,
      structures,
      totalRecognizedRecords,
      issues,
      sha256Procedure: {
        existingEnvelopeSha256,
        computedDataSha256,
        requiresRecalculation,
        steps: shaSteps,
      },
      migrationProposal: {
        summary,
        canPreserveAllExistingData: invalidTypeStructures.length === 0,
        proposedPatches,
        preservedUnknownFields,
      },
      plainTextReport: plainTextLines.join('\n'),
    };
  }

  // Caso fallback quando a raiz não é um objeto JSON
  const shaSteps = [
    '1. Não foi possível construir o objeto "data" porque a raiz do JSON não é um objeto estruturado.',
    '2. Após correção manual ou autorização de formato válido, serializar "data" com canonicalJsonStringify(data) e calcular SHA-256 UTF-8.',
  ];

  const plainTextLines = [
    '=== RELATÓRIO DE COMPATIBILIDADE (SOMENTE LEITURA) ===',
    `Arquivo: ${input.fileName} (File ID: ${input.fileId})`,
    `Tamanho UTF-8: ${fileSizeBytes} bytes | SHA-256 bruto: ${rawSha256}`,
    `Erro: ${input.errorMessage ?? 'Raiz JSON não estruturada como objeto.'}`,
    'Nenhuma alteração foi feita no Google Drive ou no localStorage.',
  ];

  return {
    inspectedAt,
    fileId: input.fileId,
    fileName: input.fileName,
    fileSizeBytes,
    rawSha256,
    errorCode: input.errorCode ?? 'INVALID_ENVELOPE',
    errorMessage:
      input.errorMessage ?? 'A raiz do JSON deve ser um objeto estruturado.',
    detectedFormat,
    detectedFormatLabel,
    rootKeys,
    unknownRootKeys,
    dataKeys,
    unknownDataKeys,
    envelopeFields,
    structures,
    totalRecognizedRecords,
    issues,
    sha256Procedure: {
      existingEnvelopeSha256: null,
      computedDataSha256: null,
      requiresRecalculation: true,
      steps: shaSteps,
    },
    migrationProposal: {
      summary:
        'A raiz do JSON não é um objeto válido; não há proposta automática segura sem inspeção manual.',
      canPreserveAllExistingData: false,
      proposedPatches: [],
      preservedUnknownFields: [],
    },
    plainTextReport: plainTextLines.join('\n'),
  };
}

export interface ReadOnlyStorageLike {
  getItem(key: string): string | null;
}

const EXCLUDED_UI_PREF_KEYS = ['exam_intel_sidebar_collapsed_v1'];

function resolveDefaultReadOnlyStorage(): ReadOnlyStorageLike {
  if (typeof localStorage !== 'undefined') {
    return localStorage;
  }
  return { getItem: () => null };
}

function classifyCollectionValue(
  present: boolean,
  parsed: unknown,
  parseFailed: boolean,
  expectedType: 'array' | 'object'
): {
  state: StructurePresenceState;
  count: number;
  arrayItems: unknown[];
  objectMap: Record<string, unknown>;
} {
  if (!present) {
    return { state: 'ausente', count: 0, arrayItems: [], objectMap: {} };
  }
  if (parseFailed) {
    return { state: 'invalida', count: 0, arrayItems: [], objectMap: {} };
  }
  if (expectedType === 'array') {
    if (!Array.isArray(parsed)) {
      return { state: 'invalida', count: 0, arrayItems: [], objectMap: {} };
    }
    return {
      state: parsed.length === 0 ? 'vazia' : 'preenchida',
      count: parsed.length,
      arrayItems: parsed,
      objectMap: {},
    };
  }
  if (!isPlainObject(parsed)) {
    return { state: 'invalida', count: 0, arrayItems: [], objectMap: {} };
  }
  const keys = Object.keys(parsed);
  return {
    state: keys.length === 0 ? 'vazia' : 'preenchida',
    count: keys.length,
    arrayItems: [],
    objectMap: parsed,
  };
}

function indexArrayForDiff(items: unknown[]): Map<string, string> {
  const result = new Map<string, string>();
  const anonCounts = new Map<string, number>();

  for (const item of items) {
    const canonical = canonicalJsonStringify(item);
    let key: string | null = null;
    if (isPlainObject(item) && typeof item.id === 'string' && item.id.trim()) {
      key = `id:${item.id.trim()}`;
    }
    if (!key) {
      const idx = anonCounts.get(canonical) ?? 0;
      anonCounts.set(canonical, idx + 1);
      key = `anon:${idx}:${canonical}`;
    }
    result.set(key, canonical);
  }
  return result;
}

function diffArrayItems(
  localItems: unknown[],
  remoteItems: unknown[]
): { localOnlyCount: number; remoteOnlyCount: number; divergentCount: number } {
  const localMap = indexArrayForDiff(localItems);
  const remoteMap = indexArrayForDiff(remoteItems);

  let localOnlyCount = 0;
  let remoteOnlyCount = 0;
  let divergentCount = 0;

  for (const [key, localVal] of localMap.entries()) {
    if (!remoteMap.has(key)) {
      localOnlyCount += 1;
    } else if (remoteMap.get(key) !== localVal) {
      divergentCount += 1;
    }
  }
  for (const key of remoteMap.keys()) {
    if (!localMap.has(key)) {
      remoteOnlyCount += 1;
    }
  }
  return { localOnlyCount, remoteOnlyCount, divergentCount };
}

function diffObjectMaps(
  localMap: Record<string, unknown>,
  remoteMap: Record<string, unknown>
): { localOnlyCount: number; remoteOnlyCount: number; divergentCount: number } {
  const localKeys = Object.keys(localMap);
  const remoteKeys = Object.keys(remoteMap);
  const remoteKeySet = new Set(remoteKeys);
  const localKeySet = new Set(localKeys);

  let localOnlyCount = 0;
  let remoteOnlyCount = 0;
  let divergentCount = 0;

  for (const k of localKeys) {
    if (!remoteKeySet.has(k)) {
      localOnlyCount += 1;
    } else if (
      canonicalJsonStringify(localMap[k]) !==
      canonicalJsonStringify(remoteMap[k])
    ) {
      divergentCount += 1;
    }
  }
  for (const k of remoteKeys) {
    if (!localKeySet.has(k)) {
      remoteOnlyCount += 1;
    }
  }
  return { localOnlyCount, remoteOnlyCount, divergentCount };
}

interface InternalLocalAuditBundle {
  audit: LocalStorageAuditResult;
  collections: Record<
    BackupStructureKey,
    ReturnType<typeof classifyCollectionValue>
  >;
}

function inspectLocalProgressStorageInternal(
  storage: ReadOnlyStorageLike
): InternalLocalAuditBundle {
  const inspectedAt = new Date().toISOString();
  let existingKeyCount = 0;
  let totalRecords = 0;

  const rows: LocalStructureAuditRow[] = [];
  const collections = {} as Record<
    BackupStructureKey,
    ReturnType<typeof classifyCollectionValue>
  >;

  for (const spec of EXPECTED_STRUCTURE_SPECS) {
    let raw: string | null = null;
    try {
      raw = storage.getItem(spec.storageKey);
    } catch {
      raw = null;
    }
    const keyExists = raw !== null;
    if (keyExists) {
      existingKeyCount += 1;
    }

    const rawBytes = raw ? new TextEncoder().encode(raw).byteLength : 0;
    let parsed: unknown = undefined;
    let parseFailed = false;
    if (raw !== null) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parseFailed = true;
      }
    }

    const classified = classifyCollectionValue(
      keyExists,
      parsed,
      parseFailed,
      spec.expectedType
    );
    collections[spec.key] = classified;
    totalRecords += classified.count;

    rows.push({
      key: spec.key,
      label: spec.label,
      storageKey: spec.storageKey,
      expectedType: spec.expectedType,
      keyExists,
      state: classified.state,
      count: classified.count,
      rawBytes,
    });
  }

  return {
    audit: {
      inspectedAt,
      existingKeyCount,
      totalRecords,
      excludedKeys: [...EXCLUDED_UI_PREF_KEYS],
      rows,
    },
    collections,
  };
}

/**
 * Inspeciona exclusivamente as 7 chaves de progresso do estudante no localStorage
 * (sem alterar nenhuma chave e excluindo preferências de interface).
 */
export function inspectLocalProgressStorage(options?: {
  storage?: ReadOnlyStorageLike;
}): LocalStorageAuditResult {
  const storage = options?.storage ?? resolveDefaultReadOnlyStorage();
  return inspectLocalProgressStorageInternal(storage).audit;
}

export interface BackupSyncStageCopy {
  stageLabel: string;
  pageSubtitle: string;
  card3Subtitle: string;
  comparativeSubtitle: string;
  writeStatusLabel: string;
  readingTrackStatus: string;
  regularizationTrackStatus: string;
  auditTrackStatus: string;
}

export function createInitialDriveOperationState(): DriveOperationStateSnapshot {
  return {
    writeStatus: 'none_in_session',
    lastOperationType: 'idle',
    lastOperationAt: null,
    fileId: null,
    remoteFormatStatus: 'unknown',
    summary: 'Estado da gravação não confirmado',
  };
}

export function formatDriveOperationStatusNote(
  writeStatus: DriveWriteOperationStatus,
  completedAt?: string | null
): string {
  const timeSuffix = completedAt ? ` (registrada em ${completedAt})` : '';
  switch (writeStatus) {
    case 'regularization_verified':
      return `Última operação confirmada no Drive: regularização estrutural concluída via PATCH (?uploadType=media) e revalidada via GET${timeSuffix}. Esta auditoria comparativa apenas inspecionou o estado revalidado — nenhuma chave do localStorage foi alterada e nenhum dado foi restaurado.`;
    case 'rename_verified':
      return `Última operação confirmada no Drive: renomeação de metadados concluída via PATCH e revalidada via GET${timeSuffix}. Nenhuma chave do localStorage foi alterada e nenhum dado foi restaurado.`;
    case 'read_only_verified':
      return `Leitura comparativa executada somente via GET${timeSuffix}; nenhuma gravação (PATCH/POST) foi disparada nesta operação. Nenhuma chave do localStorage foi alterada e nenhum dado foi restaurado.`;
    case 'unconfirmed':
    case 'none_in_session':
    default:
      return 'Estado da gravação não confirmado. Nenhuma chave do localStorage foi alterada e nenhum dado foi restaurado por esta auditoria.';
  }
}

export function resolveBackupSyncStageCopy(
  state: DriveOperationStateSnapshot,
  hasComparativeAudit: boolean
): BackupSyncStageCopy {
  const auditTrackStatus = hasComparativeAudit
    ? 'Comparação concluída na sessão (GET)'
    : 'Aguardando leitura comparativa (GET)';

  if (
    state.writeStatus === 'regularization_verified' &&
    state.remoteFormatStatus === 'official_v1_verified'
  ) {
    return {
      stageLabel: 'Regularização estrutural concluída',
      pageSubtitle:
        'Etapa atual: regularização estrutural concluída e revalidada via GET nesta sessão. O arquivo oficial CENTRAL_DE_PROVAS_BACKUP.json está no formato v1 (app: "central-de-provas", schemaVersion: 1), sem alterações no localStorage e com sincronização automática desativada.',
      card3Subtitle:
        'Regularização estrutural gravada via PATCH (?uploadType=media) e revalidada via GET nesta sessão. Novas consultas pelo botão ao lado executam apenas leitura (GET), sem alterar o localStorage.',
      comparativeSubtitle:
        'Compara as 7 chaves oficiais de progresso deste navegador (excluindo exam_intel_sidebar_collapsed_v1) com o estado mais recente de CENTRAL_DE_PROVAS_BACKUP.json obtido via GET após a regularização.',
      writeStatusLabel: 'Gravação concluída e revalidada (PATCH + GET)',
      readingTrackStatus: 'Validado via GET pós-gravação',
      regularizationTrackStatus: 'Concluída e revalidada (PATCH + GET)',
      auditTrackStatus,
    };
  }

  if (state.writeStatus === 'rename_verified') {
    return {
      stageLabel: 'Homologação de leitura (renomeação confirmada)',
      pageSubtitle:
        'Etapa atual: renomeação de metadados confirmada via PATCH e revalidada via GET nesta sessão. As consultas de validação estrutural e auditoria comparativa executam apenas leitura (GET), sem sincronização automática.',
      card3Subtitle:
        'Consulta sob demanda (GET) na API v3 do Google Drive para validar o envelope v1 e o SHA-256. A última gravação confirmada nesta sessão foi a renomeação de metadados no Card 4.',
      comparativeSubtitle:
        'Compara as 7 chaves oficiais de progresso deste navegador (excluindo exam_intel_sidebar_collapsed_v1) com o arquivo vinculado no Google Drive (leitura via GET).',
      writeStatusLabel: 'Renomeação concluída e revalidada (PATCH + GET)',
      readingTrackStatus:
        state.remoteFormatStatus === 'official_v1_verified'
          ? 'Validado via GET (v1)'
          : 'Aguardando validação via GET',
      regularizationTrackStatus:
        state.remoteFormatStatus === 'official_v1_verified'
          ? 'Envelope oficial v1 verificado'
          : 'Aguardando verificação via GET',
      auditTrackStatus,
    };
  }

  if (
    state.writeStatus === 'read_only_verified' &&
    state.remoteFormatStatus === 'official_v1_verified'
  ) {
    return {
      stageLabel: 'Regularização estrutural verificada (leitura atual)',
      pageSubtitle:
        'Etapa atual: leitura ao vivo (GET) confirmou que CENTRAL_DE_PROVAS_BACKUP.json já está regularizado no formato oficial v1 (app: "central-de-provas", schemaVersion: 1). Nenhuma gravação foi executada nesta sessão e a sincronização automática permanece desativada.',
      card3Subtitle:
        'Leitura e validação mais recente executada via GET na API v3 do Google Drive. O envelope oficial v1 está confirmado sem nova gravação nesta sessão e sem alterar o localStorage.',
      comparativeSubtitle:
        'Compara as 7 chaves oficiais de progresso deste navegador (excluindo exam_intel_sidebar_collapsed_v1) com o arquivo oficial v1 lido via GET nesta sessão.',
      writeStatusLabel: 'Sem gravação nesta sessão (leitura GET confirmada)',
      readingTrackStatus: 'Concluída via GET (v1 válido)',
      regularizationTrackStatus: 'Concluída (confirmada via leitura GET)',
      auditTrackStatus,
    };
  }

  if (
    state.writeStatus === 'read_only_verified' &&
    state.remoteFormatStatus === 'legacy_or_incompatible'
  ) {
    return {
      stageLabel: 'Homologação de leitura (regularização pendente)',
      pageSubtitle:
        'Etapa de homologação de leitura: a leitura ao vivo (GET) identificou que CENTRAL_DE_PROVAS_BACKUP.json ainda está em formato legado ou incompleto. Nenhuma gravação foi executada nesta sessão.',
      card3Subtitle:
        'Consulta atual executada via GET na API v3 do Google Drive (sem gravação). Para o File ID autorizado e vazio, a regularização estrutural pode ser executada explicitamente abaixo.',
      comparativeSubtitle:
        'Compara as 7 chaves oficiais de progresso deste navegador (excluindo exam_intel_sidebar_collapsed_v1) com o conteúdo atual do Drive lido via GET.',
      writeStatusLabel: 'Sem gravação nesta sessão (leitura GET confirmada)',
      readingTrackStatus: 'Concluída via GET (formato legado)',
      regularizationTrackStatus: 'Pendente (arquivo legado/incompleto)',
      auditTrackStatus,
    };
  }

  if (state.writeStatus === 'unconfirmed') {
    return {
      stageLabel: 'Estado da gravação não confirmado',
      pageSubtitle:
        'Estado da gravação não confirmado: a última tentativa de operação no Google Drive não foi concluída com revalidação completa. Execute uma leitura ao vivo (GET) em "Ler e validar backup" antes de qualquer nova ação.',
      card3Subtitle:
        'Estado da gravação não confirmado. Execute "Ler e validar backup" (GET) para verificar o conteúdo real no Google Drive.',
      comparativeSubtitle:
        'Compara as 7 chaves oficiais de progresso deste navegador (excluindo exam_intel_sidebar_collapsed_v1) com o arquivo no Drive via GET. Estado da gravação anterior não confirmado.',
      writeStatusLabel: 'Estado da gravação não confirmado',
      readingTrackStatus: 'Releitura GET recomendada',
      regularizationTrackStatus: 'Estado da gravação não confirmado',
      auditTrackStatus,
    };
  }

  return {
    stageLabel: 'Homologação de leitura e regularização estrutural',
    pageSubtitle:
      'Etapa atual: regularização estrutural do arquivo oficial CENTRAL_DE_PROVAS_BACKUP.json e auditoria comparativa local × Drive. Conecte sua conta Google e execute uma leitura ao vivo (GET) para confirmar o estado real do arquivo — a interface não assume sucesso a partir de estado anterior. Sincronização automática desativada.',
    card3Subtitle:
      'Consulta sob demanda (GET) na API v3 do Google Drive para validar o envelope v1 e o SHA-256. Nenhuma gravação é disparada automaticamente.',
    comparativeSubtitle:
      'Compara as 7 chaves oficiais de progresso deste navegador (excluindo exam_intel_sidebar_collapsed_v1) com o arquivo vinculado no Google Drive via GET.',
    writeStatusLabel: 'Estado da gravação não confirmado',
    readingTrackStatus: 'Aguardando leitura GET na sessão',
    regularizationTrackStatus: 'Aguardando confirmação via GET',
    auditTrackStatus,
  };
}

/**
 * Executa auditoria comparativa entre o localStorage atual (7 chaves)
 * e o arquivo JSON obtido do Google Drive via GET, mantendo mensagens coerentes
 * com o estado real do envelope remoto e da última operação executada.
 */
export function auditLocalVsDriveBackup(input: {
  fileId: string;
  fileName: string;
  remoteModifiedTime?: string;
  remoteRawText: string;
  remoteParsedJson: unknown;
  storage?: ReadOnlyStorageLike;
  operationContext?: {
    writeStatus: DriveWriteOperationStatus;
    completedAt?: string | null;
  };
}): LocalVsDriveAuditReport {
  const auditedAt = new Date().toISOString();
  const storage = input.storage ?? resolveDefaultReadOnlyStorage();
  const localBundle = inspectLocalProgressStorageInternal(storage);
  const remoteFileSizeBytes = new TextEncoder().encode(
    input.remoteRawText
  ).byteLength;

  const remoteRoot = isPlainObject(input.remoteParsedJson)
    ? input.remoteParsedJson
    : null;
  const remoteData =
    remoteRoot && isPlainObject(remoteRoot.data) ? remoteRoot.data : null;

  let totalRemoteRecords = 0;
  const rows: ComparativeStructureAuditRow[] = [];

  for (const spec of EXPECTED_STRUCTURE_SPECS) {
    const localRow = localBundle.audit.rows.find((r) => r.key === spec.key)!;
    const localCol = localBundle.collections[spec.key];

    const remotePresent = Boolean(remoteData && spec.key in remoteData);
    const remoteRawVal = remoteData ? remoteData[spec.key] : undefined;
    const remoteCol = classifyCollectionValue(
      remotePresent,
      remoteRawVal,
      false,
      spec.expectedType
    );
    totalRemoteRecords += remoteCol.count;

    const diff =
      spec.expectedType === 'array'
        ? diffArrayItems(localCol.arrayItems, remoteCol.arrayItems)
        : diffObjectMaps(localCol.objectMap, remoteCol.objectMap);

    rows.push({
      key: spec.key,
      label: spec.label,
      storageKey: spec.storageKey,
      expectedType: spec.expectedType,
      localKeyExists: localRow.keyExists,
      localState: localRow.state,
      remoteState: remoteCol.state,
      localCount: localCol.count,
      remoteCount: remoteCol.count,
      localOnlyCount: diff.localOnlyCount,
      remoteOnlyCount: diff.remoteOnlyCount,
      divergentCount: diff.divergentCount,
      hasLocalOnlyData: diff.localOnlyCount > 0 || diff.divergentCount > 0,
      hasRemoteOnlyData: diff.remoteOnlyCount > 0 || diff.divergentCount > 0,
    });
  }

  const allSevenRemoteValid = rows.every(
    (r) => r.remoteState !== 'ausente' && r.remoteState !== 'invalida'
  );
  const remoteEnvelopeOfficial = Boolean(
    remoteRoot &&
      remoteRoot.app === EXPECTED_APP_ID &&
      remoteRoot.schemaVersion === EXPECTED_SCHEMA_VERSION &&
      allSevenRemoteValid
  );

  const writeStatus: DriveWriteOperationStatus =
    input.operationContext?.writeStatus ?? 'read_only_verified';
  const operationStatusNote = formatDriveOperationStatusNote(
    writeStatus,
    input.operationContext?.completedAt
  );

  const totalLocalRecords = localBundle.audit.totalRecords;
  const hasLocalDataToPreserve = totalLocalRecords > 0;
  const remoteIsEmpty = totalRemoteRecords === 0;
  const remoteIsIncomplete =
    !remoteEnvelopeOfficial || rows.some((r) => r.hasLocalOnlyData);

  const anyLocalOnly = rows.some((r) => r.hasLocalOnlyData);
  const anyRemoteOnly = rows.some((r) => r.hasRemoteOnlyData);

  let conclusionTitle: string;
  let conclusionDetail: string;
  let safeRecommendation: string;

  if (hasLocalDataToPreserve && remoteIsEmpty) {
    const remoteFormatDesc = remoteEnvelopeOfficial
      ? 'envelope oficial v1 com 7 estruturas vazias'
      : 'formato legado/incompleto';
    conclusionTitle =
      'Atenção: o navegador atual possui dados reais de estudo e o backup no Drive está vazio';
    conclusionDetail = `Existem ${totalLocalRecords} registro(s) salvos localmente nas estruturas do navegador (${localBundle.audit.existingKeyCount}/7 chaves presentes), enquanto o arquivo ${input.fileName} no Google Drive possui 0 registro(s) reconhecido(s) (${remoteFormatDesc}). Esses dados locais precisam ser preservados.`;
    safeRecommendation = remoteEnvelopeOfficial
      ? 'NÃO restaure o arquivo vazio do Drive sobre o navegador. O arquivo remoto já está regularizado no formato oficial v1 (app: "central-de-provas", schemaVersion: 1). Primeiro garanta uma cópia local ("Backup JSON") e aguarde sua autorização explícita antes de enviar o progresso local para o Drive.'
      : 'NÃO restaure o arquivo do Drive sobre o navegador. Primeiro garanta uma cópia de segurança local ("Backup JSON") e, somente após sua autorização explícita, regularize/atualize o arquivo no Drive no formato oficial v1 (app: "central-de-provas") a partir dos dados locais preservados.';
  } else if (!hasLocalDataToPreserve && remoteIsEmpty) {
    if (writeStatus === 'regularization_verified' && remoteEnvelopeOfficial) {
      conclusionTitle =
        'Regularização estrutural concluída — envelope oficial v1 pronto e sem registros';
      conclusionDetail = `Tanto o navegador atual (${totalLocalRecords} registro(s)) quanto o arquivo ${input.fileName} no Google Drive (${totalRemoteRecords} registro(s)) estão vazios nas 7 estruturas auditadas. A releitura via GET confirmou o envelope oficial v1 (app: "central-de-provas", schemaVersion: 1).`;
      safeRecommendation =
        'A regularização estrutural foi concluída e revalidada; não é necessário executar nova migração. Se você possui progresso salvo em outro computador ou navegador, abra esse ambiente e exporte/valide os dados antes de qualquer futura gravação no Drive.';
    } else if (remoteEnvelopeOfficial) {
      conclusionTitle =
        'Envelope oficial v1 confirmado — sem registros locais nem remotos';
      conclusionDetail = `Tanto o navegador atual (${totalLocalRecords} registro(s)) quanto o arquivo ${input.fileName} no Google Drive (${totalRemoteRecords} registro(s)) estão vazios nas 7 estruturas auditadas. A leitura atual via GET confirmou que o arquivo já está no formato oficial v1 (app: "central-de-provas", schemaVersion: 1).`;
      safeRecommendation =
        'O arquivo no Drive já está regularizado no formato oficial v1; não é necessária nova migração. Se você possui progresso salvo em outro computador ou navegador, abra esse ambiente e exporte/valide os dados antes de gravar no Drive.';
    } else {
      conclusionTitle =
        'Sem registros locais nem remotos nas sete estruturas de progresso';
      conclusionDetail = `Tanto o navegador atual (${totalLocalRecords} registro(s)) quanto o arquivo ${input.fileName} no Google Drive (${totalRemoteRecords} registro(s)) estão vazios nas 7 estruturas auditadas, e o envelope remoto ainda está em formato legado ou incompleto.`;
      safeRecommendation =
        'Se você possui progresso salvo em outro computador ou navegador, abra esse ambiente e exporte/valide os dados antes de gravar no Drive. Caso deseje adequar o arquivo vazio do Drive para o formato oficial v1, utilize a regularização estrutural autorizada no Card 3.';
    }
  } else if (anyLocalOnly && !anyRemoteOnly) {
    conclusionTitle =
      'O navegador local está mais completo que o arquivo no Google Drive';
    conclusionDetail = `O navegador atual possui ${totalLocalRecords} registro(s) (incluindo dados ausentes no Drive), enquanto o arquivo remoto possui ${totalRemoteRecords} registro(s).`;
    safeRecommendation =
      'Preserve integralmente os dados deste navegador. Nunca sobrescreva o localStorage com o arquivo remoto antes de consolidar/enviar o progresso local após sua autorização.';
  } else if (!anyLocalOnly && anyRemoteOnly) {
    conclusionTitle =
      'O Google Drive possui registros que ainda não estão neste navegador';
    conclusionDetail = `O arquivo remoto possui ${totalRemoteRecords} registro(s), incluindo itens ausentes localmente (${totalLocalRecords} registro(s) no navegador).`;
    safeRecommendation =
      'Não sobrescreva o arquivo do Drive com o estado local. Após validar o conteúdo remoto e sua autorização, os dados do Drive poderão ser mesclados/restaurados com segurança.';
  } else if (anyLocalOnly && anyRemoteOnly) {
    conclusionTitle =
      'Divergência bidirecional: existem registros exclusivos no navegador e no Drive';
    conclusionDetail = `Existem ${totalLocalRecords} registro(s) locais e ${totalRemoteRecords} registro(s) remotos, com diferenças nos dois lados.`;
    safeRecommendation =
      'Nenhuma gravação ou sobrescrita automática deve ser feita. Na próxima etapa autorizada, execute uma mesclagem conservadora (união sem perda) preservando registros locais e remotos.';
  } else {
    conclusionTitle =
      'Dados locais e backup no Google Drive estão equivalentes nas sete estruturas';
    conclusionDetail = `Local (${totalLocalRecords} registro(s)) e Drive (${totalRemoteRecords} registro(s)) possuem o mesmo conteúdo nas 7 estruturas auditadas.`;
    safeRecommendation = !remoteEnvelopeOfficial
      ? 'O conteúdo das coleções coincide, restando apenas regularizar o envelope v1 (app: "central-de-provas") quando você autorizar.'
      : 'Nenhuma ação corretiva é necessária; o envelope oficial v1 está válido e os dados locais e remotos estão alinhados.';
  }

  const plainTextLines = [
    '=== AUDITORIA COMPARATIVA: DADOS LOCAIS (localStorage) x GOOGLE DRIVE ===',
    `Data da auditoria: ${auditedAt}`,
    `Arquivo no Drive: ${input.fileName} (File ID: ${input.fileId})`,
    `Formato do envelope remoto (leitura atual): ${
      remoteEnvelopeOfficial
        ? 'Oficial v1 (app="central-de-provas", schemaVersion=1)'
        : 'Legado ou incompleto'
    }`,
    `Última modificação no Drive: ${input.remoteModifiedTime ?? 'Não informada'} | Tamanho: ${remoteFileSizeBytes} bytes`,
    `Chaves localStorage existentes (das 7 auditadas): ${localBundle.audit.existingKeyCount}/7 (excluída preferência de UI: ${EXCLUDED_UI_PREF_KEYS.join(', ')})`,
    `Total de registros locais: ${totalLocalRecords}`,
    `Total de registros remotos (Drive): ${totalRemoteRecords}`,
    '',
    'COMPARATIVO DAS 7 ESTRUTURAS:',
    ...rows.map(
      (r) =>
        `- ${r.label} [${r.storageKey}]: Local=${r.localCount} (${r.localState}, chave ${r.localKeyExists ? 'presente' : 'ausente'}) | Drive=${r.remoteCount} (${r.remoteState}) | Apenas local=${r.hasLocalOnlyData ? `SIM (${r.localOnlyCount + r.divergentCount})` : 'NÃO'} | Apenas Drive=${r.hasRemoteOnlyData ? `SIM (${r.remoteOnlyCount + r.divergentCount})` : 'NÃO'}`
    ),
    '',
    'CONCLUSÃO:',
    `- ${conclusionTitle}`,
    `- ${conclusionDetail}`,
    '',
    'RECOMENDAÇÃO SEGURA:',
    `- ${safeRecommendation}`,
    '',
    'ESTADO DA ÚLTIMA OPERAÇÃO NO DRIVE:',
    `- ${operationStatusNote}`,
  ];

  return {
    auditedAt,
    fileId: input.fileId,
    fileName: input.fileName,
    remoteModifiedTime: input.remoteModifiedTime ?? null,
    remoteFileSizeBytes,
    existingLocalStorageKeyCount: localBundle.audit.existingKeyCount,
    totalLocalRecords,
    totalRemoteRecords,
    rows,
    hasLocalDataToPreserve,
    remoteIsEmpty,
    remoteIsIncomplete,
    remoteEnvelopeOfficial,
    writeStatus,
    operationStatusNote,
    conclusionTitle,
    conclusionDetail,
    safeRecommendation,
    plainTextReport: plainTextLines.join('\n'),
  };
}

export const AUTHORIZED_EMPTY_LEGACY_FILE_ID = '1ZrCTqWiNpExsBuCtIPnqztZlwRDnKLlK';

const LEGACY_PRESERVED_ROOT_KEYS = ['schema', 'version', 'exportedAt', 'counts'] as const;

export function verifyPreservedLegacyFields(
  beforeRoot: unknown,
  afterRoot: unknown
): boolean {
  if (!isPlainObject(beforeRoot) || !isPlainObject(afterRoot)) return false;

  for (const key of LEGACY_PRESERVED_ROOT_KEYS) {
    if (key in beforeRoot) {
      if (!(key in afterRoot)) return false;
      if (
        canonicalJsonStringify(beforeRoot[key]) !==
        canonicalJsonStringify(afterRoot[key])
      ) {
        return false;
      }
    }
  }

  // Preserva também quaisquer campos extras desconhecidos na raiz e em data
  for (const [k, v] of Object.entries(beforeRoot)) {
    if (
      k === 'app' ||
      k === 'schemaVersion' ||
      k === 'revision' ||
      k === 'updatedAt' ||
      k === 'installationId' ||
      k === 'sha256' ||
      k === 'data'
    ) {
      continue;
    }
    if (
      !(k in afterRoot) ||
      canonicalJsonStringify(v) !== canonicalJsonStringify(afterRoot[k])
    ) {
      return false;
    }
  }

  const beforeData = isPlainObject(beforeRoot.data) ? beforeRoot.data : null;
  const afterData = isPlainObject(afterRoot.data) ? afterRoot.data : null;
  if (!beforeData || !afterData) return false;

  for (const [dk, dv] of Object.entries(beforeData)) {
    if (
      !(dk in afterData) ||
      canonicalJsonStringify(dv) !== canonicalJsonStringify(afterData[dk])
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Constrói e valida o JSON regularizado a partir do backup legado vazio já auditado,
 * preservando integralmente schema, version, exportedAt, counts e campos existentes em data.
 */
export async function buildRegularizedEmptyLegacyBackupJson(input: {
  rawText: string;
  parsedJson?: unknown;
  fileId?: string;
  fileName?: string;
  nowIso?: string;
}): Promise<{
  migratedObject: Record<string, unknown>;
  migratedRawText: string;
  migratedByteLength: number;
  computedDataSha256: string;
  preValidation: BackupValidationResult;
  legacyFieldsPreserved: boolean;
}> {
  const fileId = input.fileId ?? AUTHORIZED_EMPTY_LEGACY_FILE_ID;
  const fileName = input.fileName ?? OFFICIAL_BACKUP_FILENAME;

  let root: unknown = input.parsedJson;
  if (root === undefined) {
    try {
      root = JSON.parse(input.rawText);
    } catch {
      throw new BackupValidationError(
        'INVALID_JSON',
        'O arquivo remoto não contém um JSON válido.'
      );
    }
  }

  if (!isPlainObject(root)) {
    throw new BackupValidationError(
      'INVALID_ENVELOPE',
      'A raiz do JSON legado deve ser um objeto estruturado.'
    );
  }

  if (!isPlainObject(root.data)) {
    throw new BackupValidationError(
      'MISSING_DATA_STRUCTURE',
      'O bloco obrigatório "data" está ausente no arquivo legado.'
    );
  }

  const isAlreadyOfficial =
    root.app === EXPECTED_APP_ID &&
    root.schemaVersion === EXPECTED_SCHEMA_VERSION &&
    EXPECTED_STRUCTURE_SPECS.every((spec) => spec.key in (root.data as Record<string, unknown>));

  if (isAlreadyOfficial) {
    throw new BackupValidationError(
      'INVALID_ENVELOPE',
      'O arquivo já está no formato oficial v1 com todas as 7 estruturas. Nenhuma regularização legada é necessária.'
    );
  }

  const hasLegacyOrigin =
    root.schema === 'central-inteligencia-provas-backup' ||
    'version' in root ||
    'exportedAt' in root ||
    'counts' in root ||
    root.app !== EXPECTED_APP_ID;

  if (!hasLegacyOrigin) {
    throw new BackupValidationError(
      'INVALID_ENVELOPE',
      'O arquivo não corresponde ao formato legado esperado para regularização.'
    );
  }

  const beforeData = root.data;

  // Confirma que todas as estruturas presentes são do tipo exato do contrato e estão vazias (0 registros)
  for (const spec of EXPECTED_STRUCTURE_SPECS) {
    if (!(spec.key in beforeData)) continue;
    const val = beforeData[spec.key];
    if (spec.expectedType === 'array') {
      if (!Array.isArray(val)) {
        throw new BackupValidationError(
          'MISSING_DATA_STRUCTURE',
          `A estrutura "${spec.key}" não é um array válido no arquivo original.`
        );
      }
      if (val.length > 0) {
        throw new BackupValidationError(
          'MISSING_DATA_STRUCTURE',
          `Operação interrompida: a estrutura "${spec.key}" possui ${val.length} registro(s). Esta regularização é restrita a arquivo legado vazio.`
        );
      }
    } else {
      if (!isPlainObject(val)) {
        throw new BackupValidationError(
          'MISSING_DATA_STRUCTURE',
          `A estrutura "${spec.key}" não é um objeto válido no arquivo original.`
        );
      }
      const keyCount = Object.keys(val).length;
      if (keyCount > 0) {
        throw new BackupValidationError(
          'MISSING_DATA_STRUCTURE',
          `Operação interrompida: a estrutura "${spec.key}" possui ${keyCount} registro(s). Esta regularização é restrita a arquivo legado vazio.`
        );
      }
    }
  }

  // Preserva integralmente os campos existentes de data (incluindo studiesMap e quaisquer campos extras)
  // e acrescenta apenas as coleções ausentes com seus tipos exatos do contrato.
  const nextData: Record<string, unknown> = { ...beforeData };
  for (const spec of EXPECTED_STRUCTURE_SPECS) {
    if (!(spec.key in nextData)) {
      nextData[spec.key] = spec.expectedType === 'array' ? [] : {};
    }
  }

  const canonicalSevenPayload: BackupDataPayload = {
    customQuestions: nextData.customQuestions as BackupDataPayload['customQuestions'],
    performanceMap: nextData.performanceMap as BackupDataPayload['performanceMap'],
    studentAttempts: nextData.studentAttempts as BackupDataPayload['studentAttempts'],
    reasoningOverrides: nextData.reasoningOverrides as BackupDataPayload['reasoningOverrides'],
    studiesMap: nextData.studiesMap as BackupDataPayload['studiesMap'],
    simuladoAttempts: nextData.simuladoAttempts as BackupDataPayload['simuladoAttempts'],
    cesgranrio14StudyMap: nextData.cesgranrio14StudyMap as BackupDataPayload['cesgranrio14StudyMap'],
  };

  const computedDataSha256 = await computeBackupDataSha256(canonicalSevenPayload);

  const rawExportedAt =
    typeof root.exportedAt === 'string' ? root.exportedAt.trim() : '';
  const hasValidExportedAt =
    Boolean(rawExportedAt) && !Number.isNaN(Date.parse(rawExportedAt));
  const updatedAt = hasValidExportedAt
    ? rawExportedAt
    : input.nowIso ?? new Date().toISOString();

  // Preserva integralmente os campos legados da raiz (schema, version, exportedAt, counts e extras)
  const migratedObject: Record<string, unknown> = {
    ...root,
    app: EXPECTED_APP_ID,
    schemaVersion: EXPECTED_SCHEMA_VERSION,
    revision: 1,
    updatedAt,
    installationId: 'legacy-import',
    sha256: computedDataSha256,
    data: nextData,
  };

  const legacyFieldsPreserved = verifyPreservedLegacyFields(root, migratedObject);
  if (!legacyFieldsPreserved) {
    throw new BackupValidationError(
      'INVALID_ENVELOPE',
      'Falha na verificação de preservação dos campos legados antes da gravação.'
    );
  }

  const migratedRawText = JSON.stringify(migratedObject, null, 2);
  const migratedByteLength = new TextEncoder().encode(migratedRawText).byteLength;

  const preValidation = await validateAndSummarizeBackup({
    fileId,
    fileName,
    rawJsonText: migratedRawText,
  });

  if (
    !preValidation.valid ||
    preValidation.sha256Status !== 'verified' ||
    preValidation.summary.totalItemsCount !== 0
  ) {
    throw new BackupValidationError(
      'INVALID_ENVELOPE',
      'A pré-validação oficial do JSON regularizado falhou antes da gravação.'
    );
  }

  return {
    migratedObject,
    migratedRawText,
    migratedByteLength,
    computedDataSha256,
    preValidation,
    legacyFieldsPreserved,
  };
}


