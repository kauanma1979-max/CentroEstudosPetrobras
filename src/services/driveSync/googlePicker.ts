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
  [key: string]: unknown;
}

interface PickerCallbackData {
  action?: string;
  docs?: PickerDocument[];
  error?: unknown;
  [key: string]: unknown;
}

interface GooglePickerDocsViewInstance {
  setIncludeFolders: (include: boolean) => GooglePickerDocsViewInstance;
  setSelectFolderEnabled?: (enable: boolean) => GooglePickerDocsViewInstance;
  setQuery: (query: string) => GooglePickerDocsViewInstance;
}

interface GooglePickerBuilderInstance {
  addView: (view: GooglePickerDocsViewInstance) => GooglePickerBuilderInstance;
  setOAuthToken: (token: string) => GooglePickerBuilderInstance;
  setDeveloperKey: (apiKey: string) => GooglePickerBuilderInstance;
  setAppId: (appId: string) => GooglePickerBuilderInstance;
  setOrigin?: (origin: string) => GooglePickerBuilderInstance;
  setSize?: (width: number, height: number) => GooglePickerBuilderInstance;
  setTitle: (title: string) => GooglePickerBuilderInstance;
  setCallback: (cb: (data: PickerCallbackData) => void) => GooglePickerBuilderInstance;
  build: () => {
    setVisible: (visible: boolean) => void;
    dispose?: () => void;
  };
}

interface GooglePickerNamespace {
  ViewId: {
    DOCS: string;
  };
  Action: {
    PICKED: string;
    CANCEL: string;
    LOADED?: string;
    ERROR?: string;
  };
  Response?: {
    ACTION?: string;
    DOCUMENTS?: string;
  };
  Document?: {
    ID?: string;
    NAME?: string;
    MIME_TYPE?: string;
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

export type GooglePickerErrorCode =
  | 'UNCONFIGURED'
  | 'AUTH_REQUIRED'
  | 'IFRAME_BLOCKED'
  | 'SCRIPT_LOAD_FAILED'
  | 'PICKER_BUILD_FAILED'
  | 'PICKER_LOAD_TIMEOUT'
  | 'PICKER_RUNTIME_ERROR'
  | 'CANCELLED'
  | 'INVALID_FILENAME'
  | 'INVALID_SELECTION';

export interface CrossOriginFrameContext {
  isInIframe: boolean;
  isCrossOriginTop: boolean;
  frameOrigin: string;
  topAncestorOrigin: string | null;
}

export class GooglePickerError extends Error {
  readonly code: GooglePickerErrorCode;
  readonly stage: string;
  readonly technicalMessage: string;
  readonly guidance: string;

  constructor(
    code: GooglePickerErrorCode,
    message: string,
    details?: {
      stage?: string;
      technicalMessage?: string;
      guidance?: string;
    }
  ) {
    super(message);
    this.name = 'GooglePickerError';
    this.code = code;
    this.stage = details?.stage ?? 'Google Picker';
    this.technicalMessage = details?.technicalMessage ?? message;
    this.guidance =
      details?.guidance ??
      'Verifique a conexão e clique novamente em "Selecionar backup no Drive".';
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

export function getPickerHostOrigin(): string {
  if (typeof window === 'undefined' || !window.location) return '';
  if (window.location.protocol && window.location.host) {
    return `${window.location.protocol}//${window.location.host}`.replace(/\/+$/, '');
  }
  return (window.location.origin ?? '').replace(/\/+$/, '');
}

/**
 * Detecta se a aplicação está rodando dentro de um iframe aninhado com origem distinta
 * (como o painel de Preview do Google AI Studio). O endpoint docs.google.com/picker
 * envia CSP "frame-ancestors" com origem única, o que impede o carregamento do iframe
 * do Picker quando há múltiplos ancestrais de origens diferentes.
 */
export function detectCrossOriginFrameContext(): CrossOriginFrameContext {
  if (typeof window === 'undefined') {
    return {
      isInIframe: false,
      isCrossOriginTop: false,
      frameOrigin: '',
      topAncestorOrigin: null,
    };
  }

  const frameOrigin = getPickerHostOrigin();
  const hasSelfAndTop = Boolean(window.self && window.top);
  const isInIframe = hasSelfAndTop && window.self !== window.top;

  if (!isInIframe) {
    return {
      isInIframe: false,
      isCrossOriginTop: false,
      frameOrigin,
      topAncestorOrigin: frameOrigin || null,
    };
  }

  const ancestors = (window.location as Location & {
    ancestorOrigins?: { length: number; [index: number]: string };
  })?.ancestorOrigins;

  if (ancestors && ancestors.length > 0) {
    const topOrigin = String(ancestors[ancestors.length - 1] ?? '').replace(/\/+$/, '');
    let hasDifferentAncestor = false;
    for (let i = 0; i < ancestors.length; i += 1) {
      const ancestor = String(ancestors[i] ?? '').replace(/\/+$/, '');
      if (ancestor && frameOrigin && ancestor !== frameOrigin) {
        hasDifferentAncestor = true;
        break;
      }
    }
    return {
      isInIframe: true,
      isCrossOriginTop: hasDifferentAncestor,
      frameOrigin,
      topAncestorOrigin: topOrigin || null,
    };
  }

  try {
    const topLoc = window.top?.location;
    const topOrigin = topLoc
      ? `${topLoc.protocol}//${topLoc.host}`.replace(/\/+$/, '')
      : '';
    return {
      isInIframe: true,
      isCrossOriginTop: Boolean(topOrigin && frameOrigin && topOrigin !== frameOrigin),
      frameOrigin,
      topAncestorOrigin: topOrigin || null,
    };
  } catch {
    return {
      isInIframe: true,
      isCrossOriginTop: true,
      frameOrigin,
      topAncestorOrigin: null,
    };
  }
}

export function cleanupPickerOverlay(pickerInstance?: {
  setVisible?: (visible: boolean) => void;
  dispose?: () => void;
} | null): void {
  try {
    pickerInstance?.setVisible?.(false);
  } catch {
    // Ignora erro ao ocultar instância parcial do Picker
  }
  try {
    pickerInstance?.dispose?.();
  } catch {
    // Ignora erro ao descartar instância parcial do Picker
  }

  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') {
    return;
  }

  try {
    const residualNodes = document.querySelectorAll(
      '.picker-dialog, .picker-dialog-bg, .picker-dialog-content'
    );
    residualNodes.forEach((node) => {
      if (node.parentNode) {
        node.parentNode.removeChild(node);
      }
    });
  } catch {
    // Ignora erro na limpeza defensiva do DOM
  }
}

export async function loadGooglePickerLibrary(timeoutMs = 15_000): Promise<void> {
  if (getPickerNamespace()) return;
  if (typeof document === 'undefined') {
    throw new GooglePickerError(
      'SCRIPT_LOAD_FAILED',
      'Ambiente sem suporte a navegador para carregar o Google Picker.',
      {
        stage: 'Carregamento da biblioteca Google API (apis.google.com/js/api.js)',
        technicalMessage: 'Objeto document indisponível no ambiente atual.',
        guidance: 'Execute a aplicação em um navegador web compatível.',
      }
    );
  }

  if (pickerLoadPromise) return pickerLoadPromise;

  pickerLoadPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    let activeScript: HTMLScriptElement | null = null;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (err) {
        pickerLoadPromise = null;
        if (activeScript && activeScript.parentNode && !getGapiNamespace()) {
          activeScript.parentNode.removeChild(activeScript);
        }
        reject(err);
      } else {
        resolve();
      }
    };

    const timer = window.setTimeout(() => {
      finish(
        new GooglePickerError(
          'SCRIPT_LOAD_FAILED',
          'Tempo esgotado ao carregar a biblioteca Google Picker.',
          {
            stage: 'Carregamento da biblioteca Google API (apis.google.com/js/api.js)',
            technicalMessage: `Timeout de ${timeoutMs}ms ao carregar apis.google.com/js/api.js ou módulo gapi.load('picker').`,
            guidance:
              'Verifique sua conexão com a internet e se bloqueadores de script não estão impedindo apis.google.com.',
          }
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
            'Biblioteca Google API (gapi) não inicializada.',
            {
              stage: "Inicialização do módulo gapi.load('picker')",
              technicalMessage: 'Script carregado, mas window.gapi.load não foi exposto.',
              guidance: 'Recarregue a página e tente novamente.',
            }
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
                'Módulo google.picker não ficou disponível após carregamento.',
                {
                  stage: "Inicialização do módulo gapi.load('picker')",
                  technicalMessage: 'Callback de gapi.load concluído sem window.google.picker.',
                  guidance:
                    'Verifique extensões ou restrições de rede para www.gstatic.com e tente novamente.',
                }
              )
            );
          }
        },
        onerror: () =>
          finish(
            new GooglePickerError(
              'SCRIPT_LOAD_FAILED',
              'Falha ao carregar o módulo Google Picker.',
              {
                stage: "Inicialização do módulo gapi.load('picker')",
                technicalMessage: "gapi.load('picker') disparou onerror.",
                guidance:
                  'Verifique a conexão com www.gstatic.com/apis.google.com e tente novamente.',
              }
            )
          ),
        timeout: timeoutMs,
        ontimeout: () =>
          finish(
            new GooglePickerError(
              'SCRIPT_LOAD_FAILED',
              'Tempo esgotado ao inicializar o módulo Google Picker.',
              {
                stage: "Inicialização do módulo gapi.load('picker')",
                technicalMessage: `gapi.load('picker') atingiu timeout de ${timeoutMs}ms.`,
                guidance: 'Verifique a conexão de rede e tente novamente.',
              }
            )
          ),
      });
    };

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GAPI_SCRIPT_URL}"]`
    );

    if (existing) {
      activeScript = existing;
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
              'Falha de rede ao carregar o Google API Script.',
              {
                stage: 'Carregamento da biblioteca Google API (apis.google.com/js/api.js)',
                technicalMessage: 'Elemento <script> existente disparou evento error.',
                guidance: 'Verifique se apis.google.com está acessível e tente novamente.',
              }
            )
          ),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    activeScript = script;
    script.src = GAPI_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = loadPickerModule;
    script.onerror = () => {
      finish(
        new GooglePickerError(
          'SCRIPT_LOAD_FAILED',
          'Não foi possível carregar o Google Picker. Verifique sua conexão.',
          {
            stage: 'Carregamento da biblioteca Google API (apis.google.com/js/api.js)',
            technicalMessage: 'Erro de rede ou bloqueio ao carregar https://apis.google.com/js/api.js.',
            guidance: 'Libere scripts de apis.google.com e tente novamente.',
          }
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
      'Nenhum arquivo válido com File ID foi selecionado no Google Picker.',
      {
        stage: 'Validação do arquivo selecionado',
        technicalMessage: 'O documento retornado pelo Google Picker não contém id válido.',
        guidance: `Abra o seletor novamente e escolha exatamente "${expectedFileName}".`,
      }
    );
  }
  const selectedName = (doc.name ?? '').trim();
  if (selectedName !== expectedFileName) {
    throw new GooglePickerError(
      'INVALID_FILENAME',
      `Arquivo inválido selecionado ("${selectedName || 'sem nome'}"). Selecione exatamente o arquivo oficial "${expectedFileName}".`,
      {
        stage: 'Validação do nome oficial do arquivo',
        technicalMessage: `Nome recebido "${selectedName || '(vazio)'}" diverge do nome oficial "${expectedFileName}".`,
        guidance: `Selecione exclusivamente o arquivo "${expectedFileName}" no Google Drive.`,
      }
    );
  }
  return {
    fileId: doc.id.trim(),
    fileName: selectedName,
    mimeType: doc.mimeType,
    linkedAt: new Date().toISOString(),
  };
}

export function validateSelectedJsonBackupFile(
  doc: { id?: string; name?: string; mimeType?: string } | null | undefined
): DriveSelectedFileMetadata {
  if (!doc || !doc.id || !doc.id.trim()) {
    throw new GooglePickerError(
      'INVALID_SELECTION',
      'Nenhum arquivo válido com File ID foi selecionado no Google Picker.',
      {
        stage: 'Validação do arquivo selecionado',
        technicalMessage: 'O documento retornado pelo Google Picker não contém id válido.',
        guidance: 'Abra o seletor novamente e escolha o arquivo JSON antigo de backup.',
      }
    );
  }
  const selectedName = (doc.name ?? '').trim();
  if (!selectedName) {
    throw new GooglePickerError(
      'INVALID_FILENAME',
      'O arquivo selecionado não possui nome válido.',
      {
        stage: 'Validação do arquivo JSON antigo',
        technicalMessage: 'Campo name vazio no documento retornado pelo Google Picker.',
        guidance: 'Selecione o arquivo JSON de backup existente no Google Drive.',
      }
    );
  }
  const mime = (doc.mimeType ?? '').toLowerCase();
  if (mime === 'application/vnd.google-apps.folder') {
    throw new GooglePickerError(
      'INVALID_SELECTION',
      `O item "${selectedName}" é uma pasta. Selecione um arquivo JSON de backup.`,
      {
        stage: 'Validação do arquivo JSON antigo',
        technicalMessage: `MIME type de pasta (${mime}) não é um arquivo de backup.`,
        guidance: 'Abra a pasta e selecione o arquivo .json do backup.',
      }
    );
  }
  const looksLikeJson =
    selectedName.toLowerCase().endsWith('.json') ||
    mime === 'application/json' ||
    mime === 'text/json';
  if (!looksLikeJson) {
    throw new GooglePickerError(
      'INVALID_FILENAME',
      `Arquivo inválido selecionado ("${selectedName}"). Selecione um arquivo de backup em formato JSON (.json).`,
      {
        stage: 'Validação do formato do arquivo antigo',
        technicalMessage: `Arquivo "${selectedName}" (mimeType: ${mime || 'desconhecido'}) não aparenta ser .json.`,
        guidance: 'Selecione o arquivo .json antigo correspondente ao backup da Central de Provas.',
      }
    );
  }

  return {
    fileId: doc.id.trim(),
    fileName: selectedName,
    mimeType: doc.mimeType,
    linkedAt: new Date().toISOString(),
  };
}

function extractCallbackAction(
  data: PickerCallbackData,
  pickerNs: GooglePickerNamespace
): string | undefined {
  const actionKey = pickerNs.Response?.ACTION ?? 'action';
  const value = data[actionKey] ?? data.action;
  return typeof value === 'string' ? value : undefined;
}

function extractFirstPickedDoc(
  data: PickerCallbackData,
  pickerNs: GooglePickerNamespace
): { id?: string; name?: string; mimeType?: string } | undefined {
  const docsKey = pickerNs.Response?.DOCUMENTS ?? 'docs';
  const rawDocs = data[docsKey] ?? data.docs;
  if (!Array.isArray(rawDocs) || rawDocs.length === 0) return undefined;
  const first = rawDocs[0] as PickerDocument | undefined;
  if (!first || typeof first !== 'object') return undefined;

  const idKey = pickerNs.Document?.ID ?? 'id';
  const nameKey = pickerNs.Document?.NAME ?? 'name';
  const mimeKey = pickerNs.Document?.MIME_TYPE ?? 'mimeType';

  const id = first[idKey] ?? first.id;
  const name = first[nameKey] ?? first.name;
  const mimeType = first[mimeKey] ?? first.mimeType;

  return {
    id: typeof id === 'string' ? id : undefined,
    name: typeof name === 'string' ? name : undefined,
    mimeType: typeof mimeType === 'string' ? mimeType : undefined,
  };
}

function computeClampedPickerSize(): { width: number; height: number } | null {
  if (typeof window === 'undefined') return null;
  const w = Number(window.innerWidth);
  const h = Number(window.innerHeight);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const width = Math.max(566, Math.min(980, w - 48));
  const height = Math.max(350, Math.min(620, h - 64));
  return { width, height };
}

async function runGooglePickerSelection(options: {
  accessToken: string;
  config?: DriveIntegrationConfig;
  modalLoadTimeoutMs?: number;
  title: string;
  query?: string;
  validator: (
    doc: { id?: string; name?: string; mimeType?: string } | undefined,
    config: DriveIntegrationConfig
  ) => DriveSelectedFileMetadata;
}): Promise<DriveSelectedFileMetadata> {
  const config = options.config ?? GOOGLE_DRIVE_CONFIG;
  const token = options.accessToken.trim();
  const modalLoadTimeoutMs = options.modalLoadTimeoutMs ?? 12_000;

  if (!token) {
    throw new GooglePickerError(
      'AUTH_REQUIRED',
      'Conecte sua conta Google antes de abrir o seletor de arquivos.',
      {
        stage: 'Validação de autorização OAuth',
        technicalMessage: 'Access token OAuth ausente ou expirado em memória.',
        guidance: 'Clique em "Conectar Google" no card 1 e tente novamente.',
      }
    );
  }

  if (!hasGooglePickerConfig(config)) {
    throw new GooglePickerError(
      'UNCONFIGURED',
      'Google Picker API Key ou Project Number ausentes em src/services/driveSync/driveConfig.ts.',
      {
        stage: 'Validação das credenciais do Google Picker',
        technicalMessage: 'pickerApiKey ou projectNumber inválidos/vazios em driveConfig.ts.',
        guidance: 'Verifique as credenciais públicas em src/services/driveSync/driveConfig.ts.',
      }
    );
  }

  const frameCtx = detectCrossOriginFrameContext();
  if (frameCtx.isCrossOriginTop) {
    const ancestorLabel = frameCtx.topAncestorOrigin || 'origem externa (ex.: aistudio.google.com)';
    throw new GooglePickerError(
      'IFRAME_BLOCKED',
      `O Google Picker não pode ser exibido dentro do iframe aninhado de Preview (${ancestorLabel}) porque o navegador bloqueia docs.google.com/picker por política Content-Security-Policy (frame-ancestors).`,
      {
        stage: 'Verificação de ambiente (iframe do Preview)',
        technicalMessage: `Iframe aninhado detectado (frame: ${frameCtx.frameOrigin || 'desconhecido'}, topo: ${ancestorLabel}). O servidor docs.google.com/picker emite CSP frame-ancestors de origem única e não aceita cadeia com duas origens distintas, fazendo o overlay branco do Picker cobrir o preview.`,
        guidance:
          'Clique em "Abrir aplicação em nova aba" (ou acesse http://localhost:3000 diretamente fora do iframe) e tente novamente.',
      }
    );
  }

  await loadGooglePickerLibrary();
  const pickerNs = getPickerNamespace();
  if (!pickerNs) {
    throw new GooglePickerError(
      'SCRIPT_LOAD_FAILED',
      'Google Picker indisponível neste navegador.',
      {
        stage: "Carregamento do módulo gapi.load('picker')",
        technicalMessage: 'window.google.picker permaneceu indefinido após o carregamento.',
        guidance: 'Recarregue a página e tente novamente.',
      }
    );
  }

  return new Promise<DriveSelectedFileMetadata>((resolve, reject) => {
    let settled = false;
    let pickerLoaded = false;
    let loadWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
    let pickerInstance: { setVisible: (visible: boolean) => void; dispose?: () => void } | null =
      null;

    const hasWindowListeners =
      typeof window !== 'undefined' &&
      typeof window.addEventListener === 'function' &&
      typeof window.removeEventListener === 'function';

    const handleRuntimeWindowError = (event: ErrorEvent) => {
      if (settled || pickerLoaded) return;
      const source = `${event.filename ?? ''} ${event.message ?? ''}`.toLowerCase();
      if (
        source.includes('picker') ||
        source.includes('docs.google.com') ||
        source.includes('apis.google.com') ||
        source.includes('gapi')
      ) {
        finishReject(
          new GooglePickerError(
            'PICKER_RUNTIME_ERROR',
            `Erro de runtime ao abrir o Google Picker: ${event.message || 'falha desconhecida'}.`,
            {
              stage: 'Execução do modal Google Picker',
              technicalMessage: event.message || 'Window ErrorEvent durante abertura do Picker.',
              guidance:
                'Verifique no Console do navegador as regras da API Key, origem autorizada e cookies de terceiros para docs.google.com.',
            }
          )
        );
      }
    };

    const cleanupListenersAndTimers = () => {
      if (loadWatchdogTimer !== null) {
        clearTimeout(loadWatchdogTimer);
        loadWatchdogTimer = null;
      }
      if (hasWindowListeners) {
        window.removeEventListener('error', handleRuntimeWindowError);
      }
    };

    const finishResolve = (value: DriveSelectedFileMetadata) => {
      if (settled) return;
      settled = true;
      cleanupListenersAndTimers();
      cleanupPickerOverlay(pickerInstance);
      resolve(value);
    };

    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanupListenersAndTimers();
      cleanupPickerOverlay(pickerInstance);
      reject(err);
    };

    try {
      const docsView = new pickerNs.DocsView(pickerNs.ViewId.DOCS).setIncludeFolders(true);
      if (options.query) {
        docsView.setQuery(options.query);
      }

      if (typeof docsView.setSelectFolderEnabled === 'function') {
        docsView.setSelectFolderEnabled(false);
      }

      const builder = new pickerNs.PickerBuilder()
        .addView(docsView)
        .setOAuthToken(token)
        .setDeveloperKey(config.pickerApiKey.trim())
        .setAppId(config.projectNumber.trim())
        .setTitle(options.title);

      const origin = getPickerHostOrigin();
      if (origin && typeof builder.setOrigin === 'function') {
        builder.setOrigin(origin);
      }

      const size = computeClampedPickerSize();
      if (size && typeof builder.setSize === 'function') {
        builder.setSize(size.width, size.height);
      }

      pickerInstance = builder
        .setCallback((data) => {
          const action = extractCallbackAction(data, pickerNs);
          const loadedAction = pickerNs.Action.LOADED ?? 'loaded';
          if (action === loadedAction) {
            pickerLoaded = true;
            if (loadWatchdogTimer !== null) {
              clearTimeout(loadWatchdogTimer);
              loadWatchdogTimer = null;
            }
            return;
          }
          if (action === pickerNs.Action.CANCEL) {
            finishReject(
              new GooglePickerError(
                'CANCELLED',
                'Seleção de arquivo no Google Drive cancelada.',
                {
                  stage: 'Interação com o modal Google Picker',
                  technicalMessage: 'Usuário fechou ou cancelou o seletor Google Picker.',
                  guidance: 'Quando desejar, abra o seletor novamente.',
                }
              )
            );
            return;
          }
          if (
            action === 'error' ||
            (pickerNs.Action.ERROR && action === pickerNs.Action.ERROR)
          ) {
            finishReject(
              new GooglePickerError(
                'PICKER_RUNTIME_ERROR',
                'O Google Picker retornou um erro ao inicializar.',
                {
                  stage: 'Inicialização do modal Google Picker (docs.google.com/picker)',
                  technicalMessage:
                    'Callback do Google Picker recebeu action="error". Possível API Key restrita, Google Picker API desativada ou origem não autorizada (inclua a origem atual e https://docs.google.com/*).',
                  guidance:
                    'Confirme que a Google Picker API está ativada e que a origem atual + https://docs.google.com/* estão liberadas na API Key, depois tente novamente.',
                }
              )
            );
            return;
          }
          if (action !== pickerNs.Action.PICKED) {
            return;
          }
          pickerLoaded = true;
          try {
            const firstDoc = extractFirstPickedDoc(data, pickerNs);
            const validated = options.validator(firstDoc, config);
            finishResolve(validated);
          } catch (err) {
            finishReject(err);
          }
        })
        .build();

      if (hasWindowListeners) {
        window.addEventListener('error', handleRuntimeWindowError);
      }

      if (modalLoadTimeoutMs > 0) {
        loadWatchdogTimer = setTimeout(() => {
          if (settled || pickerLoaded) return;
          finishReject(
            new GooglePickerError(
              'PICKER_LOAD_TIMEOUT',
              'O modal do Google Picker não concluiu o carregamento e foi fechado para evitar tela branca.',
              {
                stage: 'Carregamento do modal Google Picker (docs.google.com/picker)',
                technicalMessage: `O iframe do Google Picker não disparou Action.LOADED dentro de ${modalLoadTimeoutMs}ms (origem enviada: ${origin || 'desconhecida'}).`,
                guidance:
                  'Abra o app diretamente em uma aba própria (fora de iframes), verifique cookies de terceiros para docs.google.com e confirme a origem atual na Google Picker API Key.',
              }
            )
          );
        }, modalLoadTimeoutMs);
      }

      pickerInstance.setVisible(true);
    } catch (err) {
      finishReject(
        new GooglePickerError(
          'PICKER_BUILD_FAILED',
          err instanceof Error
            ? `Erro ao montar ou exibir o Google Picker: ${err.message}`
            : 'Erro ao montar ou exibir a janela do Google Picker.',
          {
            stage: 'Construção do Google Picker (PickerBuilder)',
            technicalMessage: err instanceof Error ? err.message : String(err),
            guidance:
              'Verifique se o script do Google Picker foi carregado corretamente e tente novamente.',
          }
        )
      );
    }
  });
}

export async function openOfficialBackupPicker(options: {
  accessToken: string;
  config?: DriveIntegrationConfig;
  modalLoadTimeoutMs?: number;
}): Promise<DriveSelectedFileMetadata> {
  const config = options.config ?? GOOGLE_DRIVE_CONFIG;
  return runGooglePickerSelection({
    accessToken: options.accessToken,
    config,
    modalLoadTimeoutMs: options.modalLoadTimeoutMs,
    title: `Selecionar ${config.officialFileName}`,
    query: config.officialFileName,
    validator: (doc, cfg) => validateSelectedOfficialFile(doc, cfg.officialFileName),
  });
}

export async function openLegacyBackupPicker(options: {
  accessToken: string;
  config?: DriveIntegrationConfig;
  modalLoadTimeoutMs?: number;
}): Promise<DriveSelectedFileMetadata> {
  return runGooglePickerSelection({
    accessToken: options.accessToken,
    config: options.config,
    modalLoadTimeoutMs: options.modalLoadTimeoutMs,
    title: 'Selecionar arquivo JSON de backup antigo no Drive',
    validator: (doc) => validateSelectedJsonBackupFile(doc),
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
