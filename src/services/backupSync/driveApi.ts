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

async function driveFetch(
  token: string,
  url: string,
  init?: RequestInit
): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: 'Bearer ' + token,
      ...(init?.headers || {}),
    },
  });
  if (!response.ok) await throwDriveError(response);
  return response;
}

export async function getDriveFileMetadata(
  token: string,
  fileId: string
): Promise<DriveFileMetadata> {
  const fields = 'id,name,mimeType,modifiedTime,version,headRevisionId,webViewLink,trashed';
  const response = await driveFetch(
    token,
    DRIVE_API +
      '/files/' +
      encodeURIComponent(fileId) +
      '?fields=' +
      encodeURIComponent(fields)
  );
  return (await response.json()) as DriveFileMetadata;
}

export async function readDriveBackup(
  token: string,
  fileId: string
): Promise<DriveBackupDocument> {
  const metadata = await getDriveFileMetadata(token, fileId);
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
    DRIVE_API + '/files/' + encodeURIComponent(fileId) + '?alt=media'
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
  content: string
): Promise<DriveFileMetadata> {
  assertUploadSize(content);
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
    DRIVE_UPLOAD_API + '/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,version,headRevisionId,webViewLink',
    {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body,
    }
  );
  return (await response.json()) as DriveFileMetadata;
}

export async function updateOfficialBackupContent(
  token: string,
  fileId: string,
  content: string
): Promise<DriveFileMetadata> {
  assertUploadSize(content);
  const response = await driveFetch(
    token,
    DRIVE_UPLOAD_API +
      '/files/' +
      encodeURIComponent(fileId) +
      '?uploadType=media&fields=id,name,mimeType,modifiedTime,version,headRevisionId,webViewLink',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: content,
    }
  );
  return (await response.json()) as DriveFileMetadata;
}
