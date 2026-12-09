import type { GoogleOAuthApi, GoogleTokenResponse } from './googleBrowserTypes';

const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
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
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="' + GOOGLE_IDENTITY_SCRIPT + '"]'
    );
    const script = existing || document.createElement('script');
    script.async = true;
    script.defer = true;
    script.src = GOOGLE_IDENTITY_SCRIPT;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Não foi possível carregar a autorização Google.'));
    };
    if (!existing) document.head.appendChild(script);
  });
  return scriptPromise;
}

export function hasGoogleDriveOAuthConfig(): boolean {
  return Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);
}

export async function requestDriveAccessToken(): Promise<string> {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new Error('Configure VITE_GOOGLE_CLIENT_ID antes de autorizar o Drive.');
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
    const client = getOAuthApi().initTokenClient({
      client_id: clientId,
      scope: DRIVE_FILE_SCOPE,
      callback: (response) => {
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
        finish(() =>
          reject(new Error(error.message || 'A janela de autorização foi fechada.'))
        );
      },
    });
    client.requestAccessToken({ prompt: 'select_account' });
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
