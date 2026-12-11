import {
  AUTHORIZED_EMPTY_LEGACY_FILE_ID,
  buildRegularizedEmptyLegacyBackupJson,
  computeSha256Hex,
  validateAndSummarizeBackup,
  verifyPreservedLegacyFields,
} from './backupService';
import { OFFICIAL_BACKUP_FILENAME } from './driveConfig';
import type {
  AuthorizedBackupRegularizationResult,
  BackupValidationResult,
  DriveBackupRenameCandidate,
  DriveBackupRenameResult,
  DriveRemoteFileMetadata,
} from './types';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API_BASE = 'https://www.googleapis.com/upload/drive/v3/files';
const METADATA_FIELDS = 'id,name,mimeType,size,modifiedTime,md5Checksum,trashed';

export type DriveApiErrorCode =
  | 'AUTH_REQUIRED'
  | 'AUTH_EXPIRED'
  | 'PERMISSION_DENIED'
  | 'NOT_FOUND'
  | 'TRASHED'
  | 'INVALID_FILENAME'
  | 'INVALID_JSON'
  | 'ALREADY_OFFICIAL_NAME'
  | 'RENAME_VERIFICATION_FAILED'
  | 'UNAUTHORIZED_FILE_ID'
  | 'INTEGRITY_MISMATCH'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'
  | 'HTTP_ERROR';

export class DriveApiError extends Error {
  readonly code: DriveApiErrorCode;
  readonly status?: number;

  constructor(code: DriveApiErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'DriveApiError';
    this.code = code;
    this.status = status;
  }
}

export interface FetchLike {
  (input: string, init?: RequestInit): Promise<{
    ok: boolean;
    status: number;
    statusText: string;
    json: () => Promise<unknown>;
    text: () => Promise<string>;
  }>;
}

async function performAuthorizedRequest(
  url: string,
  accessToken: string,
  fetchImpl: FetchLike,
  init?: RequestInit
) {
  const cleanToken = accessToken.trim();
  if (!cleanToken) {
    throw new DriveApiError(
      'AUTH_REQUIRED',
      'Autorização Google ausente ou expirada. Conecte novamente ao Google Drive.'
    );
  }

  let response: Awaited<ReturnType<FetchLike>>;
  try {
    response = await fetchImpl(url, {
      ...init,
      headers: {
        ...(init?.headers ?? {}),
        Authorization: `Bearer ${cleanToken}`,
      },
    });
  } catch (err) {
    throw new DriveApiError(
      'NETWORK_ERROR',
      err instanceof Error
        ? `Falha de rede ao consultar o Google Drive: ${err.message}`
        : 'Falha de rede ao consultar o Google Drive.'
    );
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new DriveApiError(
        'AUTH_EXPIRED',
        'O token de acesso do Google expirou ou foi revogado (HTTP 401). Clique em Conectar Google novamente.',
        401
      );
    }
    if (response.status === 403) {
      throw new DriveApiError(
        'PERMISSION_DENIED',
        'Sem permissão para acessar este arquivo no Google Drive (HTTP 403). Selecione o arquivo novamente pelo Google Picker para conceder o acesso drive.file.',
        403
      );
    }
    if (response.status === 404) {
      throw new DriveApiError(
        'NOT_FOUND',
        'O arquivo vinculado não foi encontrado no Google Drive (HTTP 404). Verifique se ele foi movido ou excluído.',
        404
      );
    }
    if (response.status === 409) {
      throw new DriveApiError(
        'CONFLICT',
        'Conflito de versão reportado pela API do Google Drive (HTTP 409). Releia o arquivo remoto e reconcilie as alterações.',
        409
      );
    }
    if (response.status === 429) {
      throw new DriveApiError(
        'RATE_LIMITED',
        'Limite temporário de requisições da API do Google Drive atingido (HTTP 429). As alterações locais foram preservadas para nova tentativa.',
        429
      );
    }
    if (response.status >= 500 && response.status < 600) {
      throw new DriveApiError(
        'SERVER_ERROR',
        `Serviço do Google Drive temporariamente indisponível (HTTP ${response.status}). As alterações locais foram preservadas para nova tentativa.`,
        response.status
      );
    }
    throw new DriveApiError(
      'HTTP_ERROR',
      `Erro na comunicação com a API do Google Drive (HTTP ${response.status} ${response.statusText || ''}).`.trim(),
      response.status
    );
  }

  return response;
}

async function performAuthorizedGet(
  url: string,
  accessToken: string,
  fetchImpl: FetchLike
) {
  return performAuthorizedRequest(url, accessToken, fetchImpl, {
    method: 'GET',
  });
}

function normalizeDriveMetadata(
  meta: Partial<DriveRemoteFileMetadata>
): DriveRemoteFileMetadata {
  if (!meta || typeof meta.id !== 'string' || typeof meta.name !== 'string') {
    throw new DriveApiError(
      'INVALID_JSON',
      'Resposta de metadados do Google Drive incompleta.'
    );
  }

  return {
    id: meta.id,
    name: meta.name,
    mimeType: meta.mimeType,
    size: meta.size,
    modifiedTime: meta.modifiedTime,
    md5Checksum: meta.md5Checksum,
    trashed: Boolean(meta.trashed),
  };
}

/**
 * Consulta metadados do arquivo no Google Drive API v3 (operação somente leitura).
 * Passe `expectedFileName: null` para inspecionar arquivos com nome legado antes da regularização.
 */
export async function fetchDriveFileMetadata(
  fileId: string,
  accessToken: string,
  options?: {
    expectedFileName?: string | null;
    fetchImpl?: FetchLike;
  }
): Promise<DriveRemoteFileMetadata> {
  const cleanFileId = fileId.trim();
  if (!cleanFileId) {
    throw new DriveApiError('NOT_FOUND', 'File ID inválido ou ausente.');
  }

  const fetchImpl = options?.fetchImpl ?? (fetch as unknown as FetchLike);
  const expectedName =
    options?.expectedFileName === undefined
      ? OFFICIAL_BACKUP_FILENAME
      : options.expectedFileName;
  const fields = encodeURIComponent(METADATA_FIELDS);
  const url = `${DRIVE_API_BASE}/${encodeURIComponent(cleanFileId)}?fields=${fields}`;

  const response = await performAuthorizedGet(url, accessToken, fetchImpl);
  let rawMeta: Partial<DriveRemoteFileMetadata>;
  try {
    rawMeta = (await response.json()) as Partial<DriveRemoteFileMetadata>;
  } catch {
    throw new DriveApiError(
      'INVALID_JSON',
      'A API do Google Drive retornou metadados em formato inválido.'
    );
  }

  const meta = normalizeDriveMetadata(rawMeta);

  if (meta.trashed) {
    throw new DriveApiError(
      'TRASHED',
      `O arquivo "${meta.name}" está na lixeira do Google Drive.`
    );
  }

  if (expectedName !== null && meta.name !== expectedName) {
    throw new DriveApiError(
      'INVALID_FILENAME',
      `O nome do arquivo no Drive ("${meta.name}") não corresponde ao nome oficial "${expectedName}".`
    );
  }

  return meta;
}

/**
 * Lista arquivos acessíveis pelo escopo drive.file com exatamente o nome informado (não lixeira).
 */
export async function listDriveFilesByExactName(
  fileName: string,
  accessToken: string,
  options?: {
    fetchImpl?: FetchLike;
  }
): Promise<DriveRemoteFileMetadata[]> {
  const targetName = fileName.trim();
  if (!targetName) return [];

  const fetchImpl = options?.fetchImpl ?? (fetch as unknown as FetchLike);
  const escaped = targetName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = encodeURIComponent(`name = '${escaped}' and trashed = false`);
  const fields = encodeURIComponent(`files(${METADATA_FIELDS})`);
  const url = `${DRIVE_API_BASE}?q=${q}&fields=${fields}&pageSize=20`;

  const response = await performAuthorizedGet(url, accessToken, fetchImpl);
  let body: { files?: Array<Partial<DriveRemoteFileMetadata>> };
  try {
    body = (await response.json()) as {
      files?: Array<Partial<DriveRemoteFileMetadata>>;
    };
  } catch {
    throw new DriveApiError(
      'INVALID_JSON',
      'A API do Google Drive retornou listagem de arquivos em formato inválido.'
    );
  }

  if (!body || !Array.isArray(body.files)) {
    return [];
  }

  return body.files
    .filter(
      (item): item is Partial<DriveRemoteFileMetadata> & { id: string; name: string } =>
        Boolean(item && typeof item.id === 'string' && typeof item.name === 'string')
    )
    .map((item) => normalizeDriveMetadata(item))
    .filter((item) => item.name === targetName && !item.trashed);
}

/**
 * Lê o conteúdo bruto do arquivo no Google Drive API v3 (operação somente leitura).
 */
export async function fetchDriveFileRawText(
  fileId: string,
  accessToken: string,
  options?: {
    fetchImpl?: FetchLike;
  }
): Promise<string> {
  const cleanFileId = fileId.trim();
  if (!cleanFileId) {
    throw new DriveApiError('NOT_FOUND', 'File ID inválido ou ausente.');
  }

  const fetchImpl = options?.fetchImpl ?? (fetch as unknown as FetchLike);
  const url = `${DRIVE_API_BASE}/${encodeURIComponent(cleanFileId)}?alt=media`;
  const response = await performAuthorizedGet(url, accessToken, fetchImpl);
  return response.text();
}

/**
 * Lê metadados + conteúdo JSON oficial do arquivo no Drive sem alterar dados remotos ou locais.
 */
export async function readOfficialBackupFromDrive(
  fileId: string,
  accessToken: string,
  options?: {
    expectedFileName?: string;
    fetchImpl?: FetchLike;
  }
): Promise<{
  metadata: DriveRemoteFileMetadata;
  rawText: string;
  parsedJson: unknown;
}> {
  const expectedFileName = options?.expectedFileName ?? OFFICIAL_BACKUP_FILENAME;
  const fetchImpl = options?.fetchImpl ?? (fetch as unknown as FetchLike);

  const metadata = await fetchDriveFileMetadata(fileId, accessToken, {
    expectedFileName,
    fetchImpl,
  });

  const rawText = await fetchDriveFileRawText(metadata.id, accessToken, {
    fetchImpl,
  });

  let parsedJson: unknown;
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

  return {
    metadata,
    rawText,
    parsedJson,
  };
}

/**
 * Lê qualquer arquivo JSON de backup (inclusive com nome legado) somente para inspeção.
 */
export async function readAnyJsonBackupFromDrive(
  fileId: string,
  accessToken: string,
  options?: {
    fetchImpl?: FetchLike;
  }
): Promise<{
  metadata: DriveRemoteFileMetadata;
  rawText: string;
  parsedJson: unknown;
}> {
  const fetchImpl = options?.fetchImpl ?? (fetch as unknown as FetchLike);
  const metadata = await fetchDriveFileMetadata(fileId, accessToken, {
    expectedFileName: null,
    fetchImpl,
  });

  const rawText = await fetchDriveFileRawText(metadata.id, accessToken, {
    fetchImpl,
  });

  let parsedJson: unknown;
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

  return {
    metadata,
    rawText,
    parsedJson,
  };
}

/**
 * Executa toda a auditoria prévia (somente leitura) antes de solicitar confirmação de renomeação ao usuário.
 */
export async function inspectBackupCandidateForRename(
  fileId: string,
  accessToken: string,
  options?: {
    fetchImpl?: FetchLike;
  }
): Promise<DriveBackupRenameCandidate> {
  const fetchImpl = options?.fetchImpl ?? (fetch as unknown as FetchLike);
  const { metadata, rawText, parsedJson } = await readAnyJsonBackupFromDrive(
    fileId,
    accessToken,
    { fetchImpl }
  );

  const [rawSha256, officialMatches] = await Promise.all([
    computeSha256Hex(rawText),
    listDriveFilesByExactName(OFFICIAL_BACKUP_FILENAME, accessToken, {
      fetchImpl,
    }),
  ]);

  let validationSummary: DriveBackupRenameCandidate['validationSummary'];
  try {
    const validated = await validateAndSummarizeBackup({
      fileId: metadata.id,
      fileName: metadata.name,
      parsedJson,
      expectedFileName: metadata.name,
    });
    validationSummary = validated.summary;
  } catch {
    validationSummary = undefined;
  }

  const otherOfficialMatches = officialMatches.filter(
    (item) => item.id !== metadata.id
  );

  return {
    metadata,
    rawText,
    rawSha256,
    existingOfficialMatches: otherOfficialMatches,
    validationSummary,
    alreadyOfficialName: metadata.name === OFFICIAL_BACKUP_FILENAME,
    inspectedAt: new Date().toISOString(),
  };
}

/**
 * Executa exclusivamente atualização de metadados (`PATCH /drive/v3/files/{fileId}` apenas com `{ name }`),
 * sem enviar conteúdo, sem criar arquivo, sem excluir e sem alterar permissões.
 */
export async function renameDriveFileMetadataOnly(
  fileId: string,
  newName: string,
  accessToken: string,
  options?: {
    fetchImpl?: FetchLike;
  }
): Promise<DriveRemoteFileMetadata> {
  const cleanFileId = fileId.trim();
  const cleanNewName = newName.trim();
  if (!cleanFileId) {
    throw new DriveApiError('NOT_FOUND', 'File ID inválido ou ausente.');
  }
  if (cleanNewName !== OFFICIAL_BACKUP_FILENAME) {
    throw new DriveApiError(
      'INVALID_FILENAME',
      `A renomeação só é permitida para o nome oficial "${OFFICIAL_BACKUP_FILENAME}".`
    );
  }

  const fetchImpl = options?.fetchImpl ?? (fetch as unknown as FetchLike);
  const fields = encodeURIComponent(METADATA_FIELDS);
  const url = `${DRIVE_API_BASE}/${encodeURIComponent(cleanFileId)}?fields=${fields}`;

  const response = await performAuthorizedRequest(url, accessToken, fetchImpl, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ name: cleanNewName }),
  });

  let rawMeta: Partial<DriveRemoteFileMetadata>;
  try {
    rawMeta = (await response.json()) as Partial<DriveRemoteFileMetadata>;
  } catch {
    throw new DriveApiError(
      'RENAME_VERIFICATION_FAILED',
      'A API do Google Drive retornou metadados inválidos após o PATCH.'
    );
  }

  return normalizeDriveMetadata(rawMeta);
}

/**
 * Renomeia o arquivo existente pelo File ID (somente campo `name`), reconsulta metadados e conteúdo por GET
 * e comprova que o File ID e 100% do conteúdo JSON permaneceram idênticos.
 */
export async function executeSafeBackupRenameAndVerify(
  candidate: DriveBackupRenameCandidate,
  accessToken: string,
  options?: {
    fetchImpl?: FetchLike;
  }
): Promise<DriveBackupRenameResult> {
  const fetchImpl = options?.fetchImpl ?? (fetch as unknown as FetchLike);
  const fileId = candidate.metadata.id.trim();

  if (!fileId) {
    throw new DriveApiError('NOT_FOUND', 'File ID do arquivo candidato ausente.');
  }
  if (candidate.metadata.trashed) {
    throw new DriveApiError(
      'TRASHED',
      `O arquivo "${candidate.metadata.name}" está na lixeira do Google Drive.`
    );
  }
  if (candidate.metadata.name === OFFICIAL_BACKUP_FILENAME) {
    throw new DriveApiError(
      'ALREADY_OFFICIAL_NAME',
      `O arquivo já está com o nome oficial "${OFFICIAL_BACKUP_FILENAME}". Nenhuma renomeação é necessária.`
    );
  }

  await renameDriveFileMetadataOnly(
    fileId,
    OFFICIAL_BACKUP_FILENAME,
    accessToken,
    { fetchImpl }
  );

  // Reconsulta independente após o PATCH (sem confiar apenas na resposta do PATCH)
  const afterMetadata = await fetchDriveFileMetadata(fileId, accessToken, {
    expectedFileName: OFFICIAL_BACKUP_FILENAME,
    fetchImpl,
  });

  if (afterMetadata.id !== fileId) {
    throw new DriveApiError(
      'RENAME_VERIFICATION_FAILED',
      `O File ID após a renomeação (${afterMetadata.id}) diverge do original (${fileId}).`
    );
  }

  if (afterMetadata.name !== OFFICIAL_BACKUP_FILENAME) {
    throw new DriveApiError(
      'RENAME_VERIFICATION_FAILED',
      `O nome após a renomeação ("${afterMetadata.name}") não confere com "${OFFICIAL_BACKUP_FILENAME}".`
    );
  }

  const afterRawText = await fetchDriveFileRawText(fileId, accessToken, {
    fetchImpl,
  });
  const afterRawSha256 = await computeSha256Hex(afterRawText);

  if (afterRawText !== candidate.rawText || afterRawSha256 !== candidate.rawSha256) {
    throw new DriveApiError(
      'INTEGRITY_MISMATCH',
      'Divergência detectada ao reler o conteúdo JSON após a renomeação. O vínculo local não foi atualizado.'
    );
  }

  let afterValidation: BackupValidationResult | null = null;
  if (candidate.validationSummary) {
    afterValidation = await validateAndSummarizeBackup({
      fileId: afterMetadata.id,
      fileName: afterMetadata.name,
      rawJsonText: afterRawText,
      expectedFileName: OFFICIAL_BACKUP_FILENAME,
    });
  } else {
    try {
      afterValidation = await validateAndSummarizeBackup({
        fileId: afterMetadata.id,
        fileName: afterMetadata.name,
        rawJsonText: afterRawText,
        expectedFileName: OFFICIAL_BACKUP_FILENAME,
      });
    } catch {
      afterValidation = null;
    }
  }

  return {
    oldName: candidate.metadata.name,
    newName: afterMetadata.name,
    fileIdBefore: fileId,
    fileIdAfter: afterMetadata.id,
    beforeMetadata: candidate.metadata,
    afterMetadata,
    beforeRawSha256: candidate.rawSha256,
    afterRawSha256,
    contentIdentical: true,
    completedAt: new Date().toISOString(),
    afterValidation,
  };
}

/**
 * Atualiza exclusivamente o conteúdo do arquivo existente no Google Drive via PATCH ?uploadType=media,
 * mantendo o mesmo File ID, nome e permissões sem criar novo arquivo.
 */
export async function updateDriveFileContentOnly(
  fileId: string,
  rawJsonText: string,
  accessToken: string,
  options?: {
    fetchImpl?: FetchLike;
  }
): Promise<DriveRemoteFileMetadata> {
  const cleanFileId = fileId.trim();
  if (!cleanFileId) {
    throw new DriveApiError('NOT_FOUND', 'File ID inválido ou ausente.');
  }

  const fetchImpl = options?.fetchImpl ?? (fetch as unknown as FetchLike);
  const fields = encodeURIComponent(METADATA_FIELDS);
  const url = `${DRIVE_UPLOAD_API_BASE}/${encodeURIComponent(cleanFileId)}?uploadType=media&fields=${fields}`;

  const response = await performAuthorizedRequest(url, accessToken, fetchImpl, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: rawJsonText,
  });

  let rawMeta: Partial<DriveRemoteFileMetadata>;
  try {
    rawMeta = (await response.json()) as Partial<DriveRemoteFileMetadata>;
  } catch {
    throw new DriveApiError(
      'RENAME_VERIFICATION_FAILED',
      'A API do Google Drive retornou metadados inválidos após a atualização de conteúdo.'
    );
  }

  return normalizeDriveMetadata(rawMeta);
}

/**
 * Executa a regularização estrutural autorizada exclusivamente para o arquivo vazio legado
 * CENTRAL_DE_PROVAS_BACKUP.json (File ID 1ZrCTqWiNpExsBuCtIPnqztZlwRDnKLlK), com pré-leitura,
 * cópia temporária em memória, validação prévia, gravação via PATCH ?uploadType=media e revalidação pós-gravação.
 */
export async function executeAuthorizedEmptyLegacyRegularization(options: {
  fileId: string;
  expectedFileName?: string;
  expectedOriginalRawSha256?: string;
  accessToken: string;
  fetchImpl?: FetchLike;
}): Promise<AuthorizedBackupRegularizationResult> {
  const fetchImpl = options.fetchImpl ?? (fetch as unknown as FetchLike);
  const cleanFileId = options.fileId.trim();
  const expectedFileName = options.expectedFileName ?? OFFICIAL_BACKUP_FILENAME;

  if (cleanFileId !== AUTHORIZED_EMPTY_LEGACY_FILE_ID) {
    throw new DriveApiError(
      'UNAUTHORIZED_FILE_ID',
      `Operação bloqueada: somente o File ID autorizado (${AUTHORIZED_EMPTY_LEGACY_FILE_ID}) pode ser regularizado nesta etapa (recebido: "${cleanFileId}").`
    );
  }
  if (expectedFileName !== OFFICIAL_BACKUP_FILENAME) {
    throw new DriveApiError(
      'INVALID_FILENAME',
      `Operação bloqueada: o nome esperado deve ser "${OFFICIAL_BACKUP_FILENAME}".`
    );
  }

  // 1 & 2. Releitura ao vivo do Drive + confirmação do File ID e nome autorizados
  const beforeRemote = await readOfficialBackupFromDrive(
    cleanFileId,
    options.accessToken,
    { expectedFileName: OFFICIAL_BACKUP_FILENAME, fetchImpl }
  );

  if (beforeRemote.metadata.id !== cleanFileId) {
    throw new DriveApiError(
      'UNAUTHORIZED_FILE_ID',
      `File ID retornado pelo Drive ("${beforeRemote.metadata.id}") diverge do autorizado ("${cleanFileId}").`
    );
  }

  // 3. Cópia temporária em memória do conteúdo original para recuperação em caso de falha
  const inMemoryOriginalBackupText = beforeRemote.rawText;
  const beforeRawSha256 = await computeSha256Hex(inMemoryOriginalBackupText);

  // 4. Se houver hash da auditoria anterior, confirma que o arquivo não mudou no Drive
  if (
    options.expectedOriginalRawSha256 &&
    options.expectedOriginalRawSha256.trim().toLowerCase() !==
      beforeRawSha256.toLowerCase()
  ) {
    throw new DriveApiError(
      'INTEGRITY_MISMATCH',
      'O conteúdo do arquivo no Google Drive mudou desde a última auditoria. Operação interrompida sem gravar alterações.'
    );
  }

  // 5. Adequação estrutural + confirmação de 0 registros + SHA-256 canônico + pré-validação oficial
  const built = await buildRegularizedEmptyLegacyBackupJson({
    rawText: inMemoryOriginalBackupText,
    parsedJson: beforeRemote.parsedJson,
    fileId: cleanFileId,
    fileName: OFFICIAL_BACKUP_FILENAME,
  });

  const expectedMigratedSha256 = await computeSha256Hex(built.migratedRawText);

  // 6. Gravação de conteúdo no mesmo File ID via PATCH ?uploadType=media
  await updateDriveFileContentOnly(
    cleanFileId,
    built.migratedRawText,
    options.accessToken,
    { fetchImpl }
  );

  // 7. Teste final: releitura independente via GET e validação completa
  const afterRemote = await readOfficialBackupFromDrive(
    cleanFileId,
    options.accessToken,
    { expectedFileName: OFFICIAL_BACKUP_FILENAME, fetchImpl }
  );

  if (afterRemote.metadata.id !== cleanFileId) {
    throw new DriveApiError(
      'RENAME_VERIFICATION_FAILED',
      `Divergência após gravação: File ID esperado "${cleanFileId}", obtido "${afterRemote.metadata.id}".`
    );
  }
  if (afterRemote.metadata.name !== OFFICIAL_BACKUP_FILENAME) {
    throw new DriveApiError(
      'INVALID_FILENAME',
      `Divergência após gravação: nome esperado "${OFFICIAL_BACKUP_FILENAME}", obtido "${afterRemote.metadata.name}".`
    );
  }

  const afterRawSha256 = await computeSha256Hex(afterRemote.rawText);
  const afterByteLength = new TextEncoder().encode(afterRemote.rawText).byteLength;
  if (
    afterRawSha256 !== expectedMigratedSha256 ||
    afterByteLength !== built.migratedByteLength
  ) {
    throw new DriveApiError(
      'INTEGRITY_MISMATCH',
      `Divergência entre o conteúdo gravado e o relido do Drive (tamanho esperado ${built.migratedByteLength} B, obtido ${afterByteLength} B). Cópia original mantida em memória.`
    );
  }

  const afterValidation = await validateAndSummarizeBackup({
    fileId: afterRemote.metadata.id,
    fileName: afterRemote.metadata.name,
    rawJsonText: afterRemote.rawText,
    expectedFileName: OFFICIAL_BACKUP_FILENAME,
  });

  if (
    !afterValidation.valid ||
    afterValidation.sha256Status !== 'verified' ||
    afterValidation.computedSha256 !== built.computedDataSha256
  ) {
    throw new DriveApiError(
      'INTEGRITY_MISMATCH',
      'Falha na validação SHA-256 ou estrutural após releitura do Drive.'
    );
  }

  if (afterValidation.summary.totalItemsCount !== 0) {
    throw new DriveApiError(
      'INTEGRITY_MISMATCH',
      `Divergência após gravação: esperado 0 registro(s) de evolução, obtido ${afterValidation.summary.totalItemsCount}.`
    );
  }

  const legacyFieldsPreserved = verifyPreservedLegacyFields(
    beforeRemote.parsedJson,
    afterRemote.parsedJson
  );
  if (!legacyFieldsPreserved) {
    throw new DriveApiError(
      'INTEGRITY_MISMATCH',
      'Os campos legados (schema, version, exportedAt, counts) não conferem após releitura do Drive.'
    );
  }

  const completedAt = new Date().toISOString();
  const reportRows: Array<{ check: string; result: string }> = [
    {
      check: 'Arquivo atualizado',
      result: `SIM (${afterByteLength} bytes via PATCH ?uploadType=media)`,
    },
    {
      check: 'File ID preservado',
      result: `SIM (${afterRemote.metadata.id})`,
    },
    {
      check: 'Nome preservado',
      result: `SIM (${afterRemote.metadata.name})`,
    },
    {
      check: 'Schema oficial validado',
      result: `SIM (app="${afterValidation.envelope.app}", schemaVersion=${afterValidation.envelope.schemaVersion})`,
    },
    {
      check: 'Sete estruturas presentes',
      result: 'SIM (7/7: customQuestions, performanceMap, studentAttempts, reasoningOverrides, studiesMap, simuladoAttempts, cesgranrio14StudyMap)',
    },
    {
      check: 'Registros de evolução',
      result: `0 registro(s) — todas as 7 estruturas vazias preservadas`,
    },
    {
      check: 'SHA-256 validado',
      result: `SIM (${afterValidation.computedSha256})`,
    },
    {
      check: 'Dados legados preservados',
      result: 'SIM (schema, version, exportedAt, counts e data existentes intactos)',
    },
    {
      check: 'localStorage alterado',
      result: 'NÃO',
    },
    {
      check: 'Sincronização automática ativada',
      result: 'NÃO',
    },
  ];

  const markdownReport = [
    '| Verificação | Resultado |',
    '|---|---|',
    ...reportRows.map((row) => `| ${row.check} | ${row.result} |`),
  ].join('\n');

  return {
    fileId: afterRemote.metadata.id,
    fileName: afterRemote.metadata.name,
    completedAt,
    beforeRawText: inMemoryOriginalBackupText,
    beforeRawSha256,
    beforeMetadata: beforeRemote.metadata,
    afterRawText: afterRemote.rawText,
    afterRawSha256,
    afterMetadata: afterRemote.metadata,
    afterValidation,
    legacyFieldsPreserved,
    allSevenStructuresPresent: true,
    totalEvolutionRecordsAfter: afterValidation.summary.totalItemsCount,
    localStorageAltered: false,
    autoSyncEnabled: false,
    reportRows,
    markdownReport,
  };
}

