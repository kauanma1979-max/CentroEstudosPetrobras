export const OFFICIAL_BACKUP_FILENAME = 'CENTRAL_DE_PROVAS_BACKUP.json';
export const DRIVE_JSON_MIME = 'application/json';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const MAX_SIMPLE_UPLOAD_BYTES = 5 * 1024 * 1024;

export interface DriveFileMetadata {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  version?: string;
  headRevisionId?: string;
  webViewLink?: string;
  trashed?: boolean;
}

export interface DriveBackupDocument {
  metadata: DriveFileMetadata;
  content: string;
}

export class DriveApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason?: string
  ) {
    super(message);
    this.name = 'DriveApiError';
  }
}

async function throwDriveError(response: Response): Promise<never> {
  let message = 'O Google Drive retornou HTTP ' + response.status + '.';
  let reason: string | undefined;
  try {
    const body = (await response.json()) as {
      error?: { message?: string; errors?: Array<{ reason?: string }> };
    };
    message = body.error?.message || message;
    reason = body.error?.errors?.[0]?.reason;
  } catch {
    // Preserve the HTTP status even when the response body is not JSON.
  }
  if (response.status === 401) {
    throw new DriveApiError(
      'A autorização do Google Drive expirou. Autorize novamente; seus dados locais permanecem salvos.',
      401,
      reason
    );
  }
  if (response.status === 403 && /rateLimit|userRateLimit/i.test(reason || '')) {
    throw new DriveApiError(
      'O limite de uso do Google Drive foi atingido. As alterações continuam pendentes.',
      403,
      reason
    );
  }
  throw new DriveApiError(message, response.status, reason);
}

const DRIVE_FILE_FIELDS =
  'id,name,mimeType,modifiedTime,version,headRevisionId,webViewLink,trashed';

async function driveFetch(
  token: string,
  url: string,
  init?: RequestInit,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<Response> {
  const response = await fetchFn(url, {
    ...init,
    headers: {
      Authorization: 'Bearer ' + token,
      ...(init?.headers || {}),
    },
  });
  if (!response.ok) await throwDriveError(response);
  return response;
}

export async function findOfficialBackupFiles(
  token: string,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<DriveFileMetadata[]> {
  const query = `name = '${OFFICIAL_BACKUP_FILENAME}' and trashed = false`;
  const url =
    DRIVE_API +
    '/files?q=' +
    encodeURIComponent(query) +
    '&spaces=drive&pageSize=10&orderBy=modifiedTime desc&fields=' +
    encodeURIComponent(`files(${DRIVE_FILE_FIELDS})`);
  const response = await driveFetch(token, url, undefined, fetchFn);
  const payload = (await response.json()) as { files?: DriveFileMetadata[] };
  return Array.isArray(payload.files)
    ? payload.files.filter((file) => file.name === OFFICIAL_BACKUP_FILENAME && !file.trashed)
    : [];
}

export async function getDriveFileMetadata(
  token: string,
  fileId: string,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<DriveFileMetadata> {
  const response = await driveFetch(
    token,
    DRIVE_API +
      '/files/' +
      encodeURIComponent(fileId) +
      '?fields=' +
      encodeURIComponent(DRIVE_FILE_FIELDS),
    undefined,
    fetchFn
  );
  return (await response.json()) as DriveFileMetadata;
}

export async function readDriveBackup(
  token: string,
  fileId: string,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<DriveBackupDocument> {
  const metadata = await getDriveFileMetadata(token, fileId, fetchFn);
  if (metadata.trashed) {
    throw new DriveApiError(
      'O arquivo oficial está na lixeira do Google Drive. Nenhum arquivo novo foi criado.',
      404,
      'fileTrashed'
    );
  }
  if (metadata.name !== OFFICIAL_BACKUP_FILENAME) {
    throw new Error(
      'O arquivo selecionado não se chama ' + OFFICIAL_BACKUP_FILENAME + '.'
    );
  }
  const response = await driveFetch(
    token,
    DRIVE_API + '/files/' + encodeURIComponent(fileId) + '?alt=media',
    undefined,
    fetchFn
  );
  return { metadata, content: await response.text() };
}

function assertUploadSize(content: string): void {
  const bytes = new TextEncoder().encode(content).byteLength;
  if (bytes > MAX_SIMPLE_UPLOAD_BYTES) {
    throw new Error(
      'O backup passou de 5 MiB. O Google Drive exige uma estratégia de upload resumível para esse tamanho; nada foi enviado.'
    );
  }
}

export async function createOfficialBackupFile(
  token: string,
  content: string,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<DriveFileMetadata> {
  assertUploadSize(content);
  const existing = await findOfficialBackupFiles(token, fetchFn);
  if (existing.length > 0) {
    throw new DriveApiError(
      'Já existe um arquivo oficial ' +
        OFFICIAL_BACKUP_FILENAME +
        ' no Google Drive (ID: ' +
        existing[0].id +
        '). Vincule o arquivo existente em vez de criar duplicata.',
      409,
      'duplicateOfficialFile'
    );
  }
  const boundary = 'central_provas_' + crypto.randomUUID().replace(/-/g, '');
  const metadata = JSON.stringify({
    name: OFFICIAL_BACKUP_FILENAME,
    mimeType: DRIVE_JSON_MIME,
  });
  const body = [
    '--' + boundary + '\r\n',
    'Content-Type: application/json; charset=UTF-8\r\n\r\n',
    metadata + '\r\n',
    '--' + boundary + '\r\n',
    'Content-Type: application/json; charset=UTF-8\r\n\r\n',
    content + '\r\n',
    '--' + boundary + '--',
  ].join('');
  const response = await driveFetch(
    token,
    DRIVE_UPLOAD_API +
      '/files?uploadType=multipart&fields=' +
      encodeURIComponent(DRIVE_FILE_FIELDS),
    {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body,
    },
    fetchFn
  );
  return (await response.json()) as DriveFileMetadata;
}

export async function updateOfficialBackupContent(
  token: string,
  fileId: string,
  content: string,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<DriveFileMetadata> {
  assertUploadSize(content);
  const response = await driveFetch(
    token,
    DRIVE_UPLOAD_API +
      '/files/' +
      encodeURIComponent(fileId) +
      '?uploadType=media&fields=' +
      encodeURIComponent(DRIVE_FILE_FIELDS),
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: content,
    },
    fetchFn
  );
  return (await response.json()) as DriveFileMetadata;
}
