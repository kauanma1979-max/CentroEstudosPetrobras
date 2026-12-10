import {
  GOOGLE_DRIVE_CONFIG,
  OFFICIAL_BACKUP_FILENAME,
  hasGooglePickerConfig,
} from './driveConfig';
import type { DriveIntegrationConfig, DriveSelectedFileMetadata } from './types';

const GAPI_SCRIPT_URL = 'https://apis.google.com/js/api.js';
export const DRIVE_LINK_META_STORAGE_KEY = 'central_provas_drive_link_meta_v1';

interface PickerDocument {
  id?: string;
  name?: string;
  mimeType?: string;
}

interface PickerCallbackData {
  action?: string;
  docs?: PickerDocument[];
}

interface GooglePickerDocsViewInstance {
  setIncludeFolders: (include: boolean) => GooglePickerDocsViewInstance;
  setQuery: (query: string) => GooglePickerDocsViewInstance;
}

interface GooglePickerBuilderInstance {
  addView: (view: GooglePickerDocsViewInstance) => GooglePickerBuilderInstance;
  setOAuthToken: (token: string) => GooglePickerBuilderInstance;
  setDeveloperKey: (apiKey: string) => GooglePickerBuilderInstance;
  setAppId: (appId: string) => GooglePickerBuilderInstance;
  setTitle: (title: string) => GooglePickerBuilderInstance;
  setCallback: (cb: (data: PickerCallbackData) => void) => GooglePickerBuilderInstance;
  build: () => { setVisible: (visible: boolean) => void };
}

interface GooglePickerNamespace {
  ViewId: {
    DOCS: string;
  };
  Action: {
    PICKED: string;
    CANCEL: string;
  };
  DocsView: new (viewId?: string) => GooglePickerDocsViewInstance;
  PickerBuilder: new () => GooglePickerBuilderInstance;
}

interface BrowserWithGooglePicker {
  gapi?: {
    load: (
      apiName: string,
      options: {
        callback: () => void;
        onerror?: () => void;
        timeout?: number;
        ontimeout?: () => void;
      }
    ) => void;
  };
  google?: {
    picker?: GooglePickerNamespace;
  };
}

export class GooglePickerError extends Error {
  readonly code:
    | 'UNCONFIGURED'
    | 'AUTH_REQUIRED'
    | 'SCRIPT_LOAD_FAILED'
    | 'CANCELLED'
    | 'INVALID_FILENAME'
    | 'INVALID_SELECTION';

  constructor(
    code:
      | 'UNCONFIGURED'
      | 'AUTH_REQUIRED'
      | 'SCRIPT_LOAD_FAILED'
      | 'CANCELLED'
      | 'INVALID_FILENAME'
      | 'INVALID_SELECTION',
    message: string
  ) {
    super(message);
    this.name = 'GooglePickerError';
    this.code = code;
  }
}

let pickerLoadPromise: Promise<void> | null = null;

function getPickerNamespace(): GooglePickerNamespace | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as BrowserWithGooglePicker;
  return w.google?.picker ?? null;
}

function getGapiNamespace(): BrowserWithGooglePicker['gapi'] | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as BrowserWithGooglePicker;
  return w.gapi ?? null;
}

export async function loadGooglePickerLibrary(timeoutMs = 15_000): Promise<void> {
  if (getPickerNamespace()) return;
  if (typeof document === 'undefined') {
    throw new GooglePickerError(
      'SCRIPT_LOAD_FAILED',
      'Ambiente sem suporte a navegador para carregar o Google Picker.'
    );
  }

  if (pickerLoadPromise) return pickerLoadPromise;

  pickerLoadPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (err) {
        pickerLoadPromise = null;
        reject(err);
      } else {
        resolve();
      }
    };

    const timer = window.setTimeout(() => {
      finish(
        new GooglePickerError(
          'SCRIPT_LOAD_FAILED',
          'Tempo esgotado ao carregar a biblioteca Google Picker.'
        )
      );
    }, timeoutMs);

    const loadPickerModule = () => {
      if (getPickerNamespace()) {
        finish();
        return;
      }
      const gapi = getGapiNamespace();
      if (!gapi?.load) {
        finish(
          new GooglePickerError(
            'SCRIPT_LOAD_FAILED',
            'Biblioteca Google API (gapi) não inicializada.'
          )
        );
        return;
      }
      gapi.load('picker', {
        callback: () => {
          if (getPickerNamespace()) {
            finish();
          } else {
            finish(
              new GooglePickerError(
                'SCRIPT_LOAD_FAILED',
                'Módulo google.picker não ficou disponível após carregamento.'
              )
            );
          }
        },
        onerror: () =>
          finish(
            new GooglePickerError(
              'SCRIPT_LOAD_FAILED',
              'Falha ao carregar o módulo Google Picker.'
            )
          ),
        timeout: timeoutMs,
        ontimeout: () =>
          finish(
            new GooglePickerError(
              'SCRIPT_LOAD_FAILED',
              'Tempo esgotado ao inicializar o módulo Google Picker.'
            )
          ),
      });
    };

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GAPI_SCRIPT_URL}"]`
    );

    if (existing) {
      if (getGapiNamespace()) {
        loadPickerModule();
        return;
      }
      existing.addEventListener('load', loadPickerModule, { once: true });
      existing.addEventListener(
        'error',
        () =>
          finish(
            new GooglePickerError(
              'SCRIPT_LOAD_FAILED',
              'Falha de rede ao carregar o Google API Script.'
            )
          ),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GAPI_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = loadPickerModule;
    script.onerror = () => {
      finish(
        new GooglePickerError(
          'SCRIPT_LOAD_FAILED',
          'Não foi possível carregar o Google Picker. Verifique sua conexão.'
        )
      );
    };
    document.head.appendChild(script);
  });

  return pickerLoadPromise;
}

export function validateSelectedOfficialFile(
  doc: { id?: string; name?: string; mimeType?: string } | null | undefined,
  expectedFileName: string = OFFICIAL_BACKUP_FILENAME
): DriveSelectedFileMetadata {
  if (!doc || !doc.id || !doc.id.trim()) {
    throw new GooglePickerError(
      'INVALID_SELECTION',
      'Nenhum arquivo válido com File ID foi selecionado no Google Picker.'
    );
  }
  const selectedName = (doc.name ?? '').trim();
  if (selectedName !== expectedFileName) {
    throw new GooglePickerError(
      'INVALID_FILENAME',
      `Arquivo inválido selecionado ("${selectedName || 'sem nome'}"). Selecione exatamente o arquivo oficial "${expectedFileName}".`
    );
  }
  return {
    fileId: doc.id.trim(),
    fileName: selectedName,
    mimeType: doc.mimeType,
    linkedAt: new Date().toISOString(),
  };
}

export async function openOfficialBackupPicker(options: {
  accessToken: string;
  config?: DriveIntegrationConfig;
}): Promise<DriveSelectedFileMetadata> {
  const config = options.config ?? GOOGLE_DRIVE_CONFIG;
  const token = options.accessToken.trim();

  if (!token) {
    throw new GooglePickerError(
      'AUTH_REQUIRED',
      'Conecte sua conta Google antes de abrir o seletor de arquivos.'
    );
  }

  if (!hasGooglePickerConfig(config)) {
    throw new GooglePickerError(
      'UNCONFIGURED',
      'Google Picker API Key ou Project Number ausentes em src/services/driveSync/driveConfig.ts.'
    );
  }

  await loadGooglePickerLibrary();
  const pickerNs = getPickerNamespace();
  if (!pickerNs) {
    throw new GooglePickerError(
      'SCRIPT_LOAD_FAILED',
      'Google Picker indisponível neste navegador.'
    );
  }

  return new Promise<DriveSelectedFileMetadata>((resolve, reject) => {
    try {
      const docsView = new pickerNs.DocsView(pickerNs.ViewId.DOCS)
        .setIncludeFolders(true)
        .setQuery(config.officialFileName);

      const picker = new pickerNs.PickerBuilder()
        .addView(docsView)
        .setOAuthToken(token)
        .setDeveloperKey(config.pickerApiKey.trim())
        .setAppId(config.projectNumber.trim())
        .setTitle(`Selecionar ${config.officialFileName}`)
        .setCallback((data) => {
          if (data.action === pickerNs.Action.CANCEL) {
            reject(
              new GooglePickerError(
                'CANCELLED',
                'Seleção de arquivo no Google Drive cancelada.'
              )
            );
            return;
          }
          if (data.action !== pickerNs.Action.PICKED) {
            return;
          }
          try {
            const firstDoc = data.docs?.[0];
            const validated = validateSelectedOfficialFile(
              firstDoc,
              config.officialFileName
            );
            resolve(validated);
          } catch (err) {
            reject(err);
          }
        })
        .build();

      picker.setVisible(true);
    } catch (err) {
      reject(
        new GooglePickerError(
          'SCRIPT_LOAD_FAILED',
          err instanceof Error
            ? err.message
            : 'Erro ao abrir a janela do Google Picker.'
        )
      );
    }
  });
}

export function readLinkedDriveFileMeta(): DriveSelectedFileMetadata | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(DRIVE_LINK_META_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DriveSelectedFileMetadata>;
    if (
      typeof parsed.fileId === 'string' &&
      parsed.fileId.trim() &&
      typeof parsed.fileName === 'string' &&
      parsed.fileName.trim() === OFFICIAL_BACKUP_FILENAME
    ) {
      return {
        fileId: parsed.fileId.trim(),
        fileName: parsed.fileName.trim(),
        mimeType: typeof parsed.mimeType === 'string' ? parsed.mimeType : undefined,
        linkedAt:
          typeof parsed.linkedAt === 'string'
            ? parsed.linkedAt
            : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLinkedDriveFileMeta(meta: DriveSelectedFileMetadata): void {
  if (typeof localStorage === 'undefined') return;
  try {
    // Armazena exclusivamente metadados públicos do vínculo (sem tokens).
    localStorage.setItem(
      DRIVE_LINK_META_STORAGE_KEY,
      JSON.stringify({
        fileId: meta.fileId,
        fileName: meta.fileName,
        mimeType: meta.mimeType,
        linkedAt: meta.linkedAt,
      })
    );
  } catch {
    // Ignora falhas de cota silenciosamente
  }
}

export function clearLinkedDriveFileMeta(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(DRIVE_LINK_META_STORAGE_KEY);
  } catch {
    // Ignora erro de storage
  }
}
