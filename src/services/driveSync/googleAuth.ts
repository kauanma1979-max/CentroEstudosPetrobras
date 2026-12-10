import { GOOGLE_DRIVE_CONFIG, OFFICIAL_DRIVE_SCOPE, hasGoogleOAuthConfig } from './driveConfig';
import type {
  DriveIntegrationConfig,
  GoogleAuthSession,
  GoogleAuthStateSnapshot,
} from './types';

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const EXPIRY_SAFETY_BUFFER_MS = 60_000;
const AUTH_TIMEOUT_MS = 120_000;

interface TokenClientResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface TokenClientError {
  type?: 'popup_closed' | 'popup_failed_to_open' | 'unknown' | string;
  message?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GoogleOAuth2Namespace {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    prompt?: string;
    callback: (response: TokenClientResponse) => void;
    error_callback?: (error: TokenClientError) => void;
  }) => GoogleTokenClient;
  revoke?: (token: string, done?: () => void) => void;
}

interface BrowserWithGoogleIdentity {
  google?: {
    accounts?: {
      oauth2?: GoogleOAuth2Namespace;
    };
  };
}

export class GoogleAuthError extends Error {
  readonly code:
    | 'UNCONFIGURED'
    | 'SCRIPT_LOAD_FAILED'
    | 'CANCELLED'
    | 'POPUP_BLOCKED'
    | 'INVALID_RESPONSE'
    | 'SCOPE_MISSING'
    | 'AUTH_ERROR'
    | 'TIMEOUT';

  constructor(
    code:
      | 'UNCONFIGURED'
      | 'SCRIPT_LOAD_FAILED'
      | 'CANCELLED'
      | 'POPUP_BLOCKED'
      | 'INVALID_RESPONSE'
      | 'SCOPE_MISSING'
      | 'AUTH_ERROR'
      | 'TIMEOUT',
    message: string
  ) {
    super(message);
    this.name = 'GoogleAuthError';
    this.code = code;
  }
}

// Token mantido exclusivamente em memória (nunca persistido em storage).
let inMemoryAuthSession: GoogleAuthSession | null = null;
let gisLoadPromise: Promise<void> | null = null;

function getOAuth2Namespace(): GoogleOAuth2Namespace | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as BrowserWithGoogleIdentity;
  return w.google?.accounts?.oauth2 ?? null;
}

export async function loadGoogleIdentityScript(timeoutMs = 15_000): Promise<void> {
  if (getOAuth2Namespace()) return;
  if (typeof document === 'undefined') {
    throw new GoogleAuthError(
      'SCRIPT_LOAD_FAILED',
      'Ambiente sem suporte a navegador para carregar o Google Identity Services.'
    );
  }

  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_URL}"]`
    );

    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (err) {
        gisLoadPromise = null;
        reject(err);
      } else {
        resolve();
      }
    };

    const timer = window.setTimeout(() => {
      finish(
        new GoogleAuthError(
          'SCRIPT_LOAD_FAILED',
          'Tempo esgotado ao carregar a biblioteca Google Identity Services.'
        )
      );
    }, timeoutMs);

    const handleReady = () => {
      if (getOAuth2Namespace()) {
        finish();
      } else {
        finish(
          new GoogleAuthError(
            'SCRIPT_LOAD_FAILED',
            'Google Identity Services carregou sem expor a API OAuth2.'
          )
        );
      }
    };

    if (existing) {
      if (getOAuth2Namespace()) {
        finish();
        return;
      }
      existing.addEventListener('load', handleReady, { once: true });
      existing.addEventListener(
        'error',
        () =>
          finish(
            new GoogleAuthError(
              'SCRIPT_LOAD_FAILED',
              'Falha de rede ao carregar o Google Identity Services.'
            )
          ),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = handleReady;
    script.onerror = () => {
      finish(
        new GoogleAuthError(
          'SCRIPT_LOAD_FAILED',
          'Não foi possível carregar o Google Identity Services. Verifique sua conexão.'
        )
      );
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export function isAccessTokenValid(
  session: GoogleAuthSession | null,
  now = Date.now()
): boolean {
  if (!session || !session.accessToken) return false;
  return session.expiresAt - EXPIRY_SAFETY_BUFFER_MS > now;
}

export function getAccessTokenRemainingSeconds(
  session: GoogleAuthSession | null,
  now = Date.now()
): number {
  if (!session || !session.accessToken) return 0;
  const remainingMs = session.expiresAt - now;
  return remainingMs > 0 ? Math.floor(remainingMs / 1000) : 0;
}

export function getActiveAccessToken(now = Date.now()): string | null {
  if (!inMemoryAuthSession) return null;
  if (!isAccessTokenValid(inMemoryAuthSession, now)) {
    return null;
  }
  return inMemoryAuthSession.accessToken;
}

export function getAuthStateSnapshot(
  now = Date.now(),
  config: DriveIntegrationConfig = GOOGLE_DRIVE_CONFIG
): GoogleAuthStateSnapshot {
  if (!hasGoogleOAuthConfig(config) && !inMemoryAuthSession) {
    return {
      status: 'unconfigured',
      connected: false,
      expired: false,
      remainingSeconds: 0,
      expiresAt: null,
      grantedAt: null,
      scope: null,
    };
  }

  if (!inMemoryAuthSession) {
    return {
      status: 'disconnected',
      connected: false,
      expired: false,
      remainingSeconds: 0,
      expiresAt: null,
      grantedAt: null,
      scope: null,
    };
  }

  const valid = isAccessTokenValid(inMemoryAuthSession, now);
  return {
    status: valid ? 'connected' : 'expired',
    connected: valid,
    expired: !valid,
    remainingSeconds: getAccessTokenRemainingSeconds(inMemoryAuthSession, now),
    expiresAt: inMemoryAuthSession.expiresAt,
    grantedAt: inMemoryAuthSession.grantedAt,
    scope: inMemoryAuthSession.scope,
  };
}

export function hasGrantedDriveScope(
  returnedScope: string | undefined,
  requiredScope: string = OFFICIAL_DRIVE_SCOPE
): boolean {
  if (!returnedScope || !returnedScope.trim()) {
    return true;
  }
  const scopes = returnedScope.trim().split(/\s+/);
  return scopes.includes(requiredScope);
}

export async function requestGoogleDriveAuthorization(options?: {
  prompt?: '' | 'consent' | 'select_account';
  config?: DriveIntegrationConfig;
}): Promise<GoogleAuthSession> {
  const config = options?.config ?? GOOGLE_DRIVE_CONFIG;
  if (!hasGoogleOAuthConfig(config)) {
    throw new GoogleAuthError(
      'UNCONFIGURED',
      'Credenciais OAuth do Google Drive ainda não configuradas em src/services/driveSync/driveConfig.ts.'
    );
  }

  await loadGoogleIdentityScript();
  const oauth2 = getOAuth2Namespace();
  if (!oauth2) {
    throw new GoogleAuthError(
      'SCRIPT_LOAD_FAILED',
      'Biblioteca Google Identity Services indisponível neste navegador.'
    );
  }

  const promptMode = options?.prompt ?? 'select_account';

  return new Promise<GoogleAuthSession>((resolve, reject) => {
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(
        new GoogleAuthError(
          'TIMEOUT',
          'A autorização com o Google expirou antes de receber resposta.'
        )
      );
    }, AUTH_TIMEOUT_MS);

    const finalizeError = (err: GoogleAuthError) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      reject(err);
    };

    try {
      const tokenClient = oauth2.initTokenClient({
        client_id: config.clientId.trim(),
        scope: config.driveScope,
        prompt: promptMode,
        callback: (response) => {
          if (settled) return;

          if (response.error) {
            if (response.error === 'access_denied') {
              finalizeError(
                new GoogleAuthError(
                  'CANCELLED',
                  'Autorização negada ou cancelada na tela de consentimento do Google.'
                )
              );
              return;
            }
            finalizeError(
              new GoogleAuthError(
                'AUTH_ERROR',
                response.error_description
                  ? `Erro na autorização do Google: ${response.error_description}`
                  : `Erro na autorização do Google (${response.error}).`
              )
            );
            return;
          }

          if (!response.access_token || !response.access_token.trim()) {
            finalizeError(
              new GoogleAuthError(
                'INVALID_RESPONSE',
                'O Google não retornou um access token válido.'
              )
            );
            return;
          }

          if (!hasGrantedDriveScope(response.scope, config.driveScope)) {
            finalizeError(
              new GoogleAuthError(
                'SCOPE_MISSING',
                `A permissão obrigatória (${config.driveScope}) não foi concedida.`
              )
            );
            return;
          }

          const expiresInSeconds = Number(response.expires_in);
          const validLifetimeSeconds =
            Number.isFinite(expiresInSeconds) && expiresInSeconds > 0
              ? expiresInSeconds
              : 3600;

          const now = Date.now();
          const session: GoogleAuthSession = {
            accessToken: response.access_token,
            grantedAt: now,
            expiresAt: now + validLifetimeSeconds * 1000,
            scope: response.scope?.trim() || config.driveScope,
          };

          inMemoryAuthSession = session;
          settled = true;
          window.clearTimeout(timeoutId);
          resolve(session);
        },
        error_callback: (err) => {
          if (settled) return;
          if (err?.type === 'popup_failed_to_open') {
            finalizeError(
              new GoogleAuthError(
                'POPUP_BLOCKED',
                'O navegador bloqueou a janela de login do Google. Libere popups para este site e tente novamente.'
              )
            );
            return;
          }
          if (err?.type === 'popup_closed') {
            finalizeError(
              new GoogleAuthError(
                'CANCELLED',
                'A janela de autorização do Google foi fechada antes de concluir o login.'
              )
            );
            return;
          }
          finalizeError(
            new GoogleAuthError(
              'AUTH_ERROR',
              err?.message ||
                'Não foi possível concluir a janela de autorização do Google.'
            )
          );
        },
      });

      tokenClient.requestAccessToken({ prompt: promptMode });
    } catch (err) {
      finalizeError(
        new GoogleAuthError(
          'AUTH_ERROR',
          err instanceof Error
            ? err.message
            : 'Erro ao iniciar o fluxo de autenticação Google.'
        )
      );
    }
  });
}

export async function disconnectGoogleDrive(revokeRemote = true): Promise<void> {
  const tokenToRevoke = inMemoryAuthSession?.accessToken ?? null;
  inMemoryAuthSession = null;

  if (!revokeRemote || !tokenToRevoke) return;
  const oauth2 = getOAuth2Namespace();
  if (!oauth2?.revoke) return;

  await new Promise<void>((resolve) => {
    try {
      oauth2.revoke?.(tokenToRevoke, () => resolve());
    } catch {
      resolve();
    }
  });
}

export function clearInMemoryAuthSession(): void {
  inMemoryAuthSession = null;
}

export function setInMemoryAuthSessionForTest(session: GoogleAuthSession | null): void {
  inMemoryAuthSession = session;
}
