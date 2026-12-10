import type { GoogleOAuthApi, GoogleTokenResponse } from './googleBrowserTypes';
import { GOOGLE_DRIVE_INTEGRATION_CONFIG } from './driveIntegrationConfig';

export const DRIVE_FILE_SCOPE = GOOGLE_DRIVE_INTEGRATION_CONFIG.driveScope;
const GOOGLE_IDENTITY_SCRIPT = 'https://accounts.google.com/gsi/client';

let scriptPromise: Promise<void> | null = null;
let accessToken: string | null = null;
let tokenExpiresAt = 0;

function getOAuthApi(): GoogleOAuthApi {
  const oauth = window.google?.accounts?.oauth2;
  if (!oauth) throw new Error('O serviço de autorização do Google não carregou.');
  return oauth;
}

function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="' + GOOGLE_IDENTITY_SCRIPT + '"]'
    );
    if (existing && existing.dataset.gsiState === 'error') {
      existing.remove();
    }
    const activeExisting = document.querySelector<HTMLScriptElement>(
      'script[src="' + GOOGLE_IDENTITY_SCRIPT + '"]'
    );
    const script = activeExisting || document.createElement('script');
    const cleanupTimeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      scriptPromise = null;
      reject(new Error('Tempo esgotado ao carregar a autorização Google (GIS).'));
    }, 20_000);
    const finishLoad = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(cleanupTimeout);
      fn();
    };
    script.async = true;
    script.defer = true;
    script.src = GOOGLE_IDENTITY_SCRIPT;
    script.onload = () => {
      script.dataset.gsiState = 'loaded';
      finishLoad(() => resolve());
    };
    script.onerror = () => {
      script.dataset.gsiState = 'error';
      scriptPromise = null;
      script.remove();
      finishLoad(() => reject(new Error('Não foi possível carregar a autorização Google.')));
    };
    if (!activeExisting) {
      document.head.appendChild(script);
    } else if (window.google?.accounts?.oauth2) {
      finishLoad(() => resolve());
    }
  });
  return scriptPromise;
}

export function hasGoogleDriveOAuthConfig(): boolean {
  return Boolean(GOOGLE_DRIVE_INTEGRATION_CONFIG.clientId.trim());
}

export async function requestDriveAccessToken(loginHint?: string): Promise<string> {
  const clientId = GOOGLE_DRIVE_INTEGRATION_CONFIG.clientId.trim();
  if (!clientId) {
    throw new Error(
      'Preencha clientId em src/services/backupSync/driveIntegrationConfig.ts antes de autorizar o Drive.'
    );
  }
  await loadGoogleIdentityScript();
  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('A autorização expirou sem resposta. Tente novamente.'));
    }, 120_000);
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      callback();
    };
    try {
      const client = getOAuthApi().initTokenClient({
        client_id: clientId,
        scope: DRIVE_FILE_SCOPE,
        callback: (response: GoogleTokenResponse) => {
          if (response.error || !response.access_token) {
            finish(() =>
              reject(
                new Error(
                  response.error_description ||
                    response.error ||
                    'O Google não concedeu autorização para o Drive.'
                )
              )
            );
            return;
          }
          const granted = new Set((response.scope || '').split(/\s+/).filter(Boolean));
          if (!granted.has(DRIVE_FILE_SCOPE)) {
            finish(() =>
              reject(new Error('A autorização recebida não inclui o escopo drive.file.'))
            );
            return;
          }
          accessToken = response.access_token || null;
          tokenExpiresAt = Date.now() + Math.max(0, response.expires_in || 0) * 1000;
          finish(() => resolve(accessToken as string));
        },
        error_callback: (error) => {
          const errorMessage =
            error.type === 'popup_failed_to_open'
              ? 'O navegador bloqueou o popup de autorização do Google Drive. Permita popups para este site e tente novamente.'
              : error.type === 'popup_closed'
                ? 'A janela de autorização do Google Drive foi fechada antes da conclusão.'
                : error.message || 'A janela de autorização foi fechada.';
          finish(() => reject(new Error(errorMessage)));
        },
      });
      client.requestAccessToken(
        loginHint ? { hint: loginHint, prompt: 'select_account' } : { prompt: 'select_account' }
      );
    } catch (error) {
      finish(() =>
        reject(
          error instanceof Error
            ? error
            : new Error('Falha ao iniciar o fluxo OAuth do Google Drive.')
        )
      );
    }
  });
}

export function getValidDriveAccessToken(): string | null {
  if (!accessToken || tokenExpiresAt <= Date.now() + 30_000) {
    accessToken = null;
    tokenExpiresAt = 0;
    return null;
  }
  return accessToken;
}

export function clearDriveAccessToken(): void {
  accessToken = null;
  tokenExpiresAt = 0;
}

export function getDriveTokenExpiry(): number | null {
  return getValidDriveAccessToken() ? tokenExpiresAt : null;
}
