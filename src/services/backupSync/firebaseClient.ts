import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import type { Auth, User } from 'firebase/auth';
import {
  CENTRAL_PROVAS_FIREBASE_CONFIG,
  getMissingFirebaseFields,
} from './driveIntegrationConfig';

let app: FirebaseApp | null = null;
let authPromise: Promise<Auth> | null = null;

export function getFirebaseMissingConfig(): string[] {
  return getMissingFirebaseFields();
}

export function isFirebaseConfigured(): boolean {
  return getMissingFirebaseFields().length === 0;
}

export async function getCentralFirebaseAuth(): Promise<Auth> {
  if (!isFirebaseConfigured()) {
    throw new Error(
      'Preencha a configuração pública do Firebase em src/services/backupSync/driveIntegrationConfig.ts.'
    );
  }
  if (!app) {
    app =
      getApps().find((registeredApp) => registeredApp.name === 'central-provas') ||
      initializeApp({ ...CENTRAL_PROVAS_FIREBASE_CONFIG }, 'central-provas');
  }
  if (!authPromise) {
    authPromise = import('firebase/auth')
      .then(async ({ getAuth, inMemoryPersistence, setPersistence }) => {
        const auth = getAuth(app!);
        await setPersistence(auth, inMemoryPersistence);
        return auth;
      })
      .catch((error: unknown) => {
        authPromise = null;
        throw error;
      });
  }
  return authPromise;
}

export async function subscribeToCentralAuth(
  auth: Auth,
  onUser: (user: User | null) => void,
  onError: (error: Error) => void
): Promise<() => void> {
  const { onAuthStateChanged } = await import('firebase/auth');
  return onAuthStateChanged(auth, onUser, onError);
}

function mapFirebaseAuthError(error: unknown): Error {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'este domínio';
    return new Error(
      `Domínio não autorizado no Firebase Authentication (${host}). Acesse pela URL autorizada (localhost ou produção) ou adicione este domínio nos domínios autorizados do Firebase.`
    );
  }
  if (code === 'auth/popup-blocked') {
    return new Error(
      'O navegador bloqueou o popup de login Google. Permita popups para este site e tente novamente.'
    );
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error('O login Google foi cancelado antes da conclusão.');
  }
  if (code === 'auth/network-request-failed') {
    return new Error('Falha de rede ao conectar com o Firebase Authentication.');
  }
  return error instanceof Error ? error : new Error('Falha no login Google.');
}

export async function signInWithGoogle(auth: Auth): Promise<void> {
  const { GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (error) {
    throw mapFirebaseAuthError(error);
  }
}

export async function disconnectFirebaseUser(auth: Auth): Promise<void> {
  const { signOut } = await import('firebase/auth');
  await signOut(auth);
}
