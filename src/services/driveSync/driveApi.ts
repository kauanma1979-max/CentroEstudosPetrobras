import { OFFICIAL_BACKUP_FILENAME } from './driveConfig';
import type { DriveRemoteFileMetadata } from './types';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';

export type DriveApiErrorCode =
  | 'AUTH_REQUIRED'
  | 'AUTH_EXPIRED'
  | 'PERMISSION_DENIED'
  | 'NOT_FOUND'
  | 'TRASHED'
  | 'INVALID_FILENAME'
  | 'INVALID_JSON'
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

async function performAuthorizedGet(
  url: string,
  accessToken: string,
  fetchImpl: FetchLike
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
      method: 'GET',
      headers: {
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
    throw new DriveApiError(
      'HTTP_ERROR',
      `Erro na comunicação com a API do Google Drive (HTTP ${response.status} ${response.statusText || ''}).`.trim(),
      response.status
    );
  }

  return response;
}

/**
 * Consulta metadados do arquivo no Google Drive API v3 (operação somente leitura).
 */
export async function fetchDriveFileMetadata(
  fileId: string,
  accessToken: string,
  options?: {
    expectedFileName?: string;
    fetchImpl?: FetchLike;
  }
): Promise<DriveRemoteFileMetadata> {
  const cleanFileId = fileId.trim();
  if (!cleanFileId) {
    throw new DriveApiError('NOT_FOUND', 'File ID inválido ou ausente.');
  }

  const fetchImpl = options?.fetchImpl ?? (fetch as unknown as FetchLike);
  const expectedName = options?.expectedFileName ?? OFFICIAL_BACKUP_FILENAME;
  const fields = encodeURIComponent('id,name,mimeType,size,modifiedTime,md5Checksum,trashed');
  const url = `${DRIVE_API_BASE}/${encodeURIComponent(cleanFileId)}?fields=${fields}`;

  const response = await performAuthorizedGet(url, accessToken, fetchImpl);
  let meta: Partial<DriveRemoteFileMetadata>;
  try {
    meta = (await response.json()) as Partial<DriveRemoteFileMetadata>;
  } catch {
    throw new DriveApiError(
      'INVALID_JSON',
      'A API do Google Drive retornou metadados em formato inválido.'
    );
  }

  if (!meta || typeof meta.id !== 'string' || typeof meta.name !== 'string') {
    throw new DriveApiError(
      'INVALID_JSON',
      'Resposta de metadados do Google Drive incompleta.'
    );
  }

  if (meta.trashed) {
    throw new DriveApiError(
      'TRASHED',
      `O arquivo "${meta.name}" está na lixeira do Google Drive.`
    );
  }

  if (meta.name !== expectedName) {
    throw new DriveApiError(
      'INVALID_FILENAME',
      `O nome do arquivo no Drive ("${meta.name}") não corresponde ao nome oficial "${expectedName}".`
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
