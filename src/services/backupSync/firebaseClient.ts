import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import type { Auth, User } from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
};

const REQUIRED_CONFIG = Object.entries(firebaseConfig)
  .filter(([, value]) => !value)
  .map(([key]) => 'VITE_FIREBASE_' + key.replace(/[A-Z]/g, (letter) => '_' + letter).toUpperCase());

let app: FirebaseApp | null = null;
let authPromise: Promise<Auth> | null = null;

export function isFirebaseConfigured(): boolean {
  return REQUIRED_CONFIG.length === 0;
}

export function getFirebaseMissingConfig(): string[] {
  return [...REQUIRED_CONFIG];
}

export async function getCentralFirebaseAuth(): Promise<Auth> {
  if (!isFirebaseConfigured()) {
    throw new Error(
      'Configure as variáveis públicas do Firebase indicadas no arquivo .env.example.'
    );
  }
  if (!app) {
    app =
      getApps().find((registeredApp) => registeredApp.name === 'central-provas') ||
      initializeApp(firebaseConfig, 'central-provas');
  }
  if (!authPromise) {
    authPromise = import('firebase/auth').then(async ({ getAuth, inMemoryPersistence, setPersistence }) => {
      const auth = getAuth(app!);
      await setPersistence(auth, inMemoryPersistence);
      return auth;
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

export async function signInWithGoogle(auth: Auth): Promise<void> {
  const { GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
  await signInWithPopup(auth, new GoogleAuthProvider());
}

export async function disconnectFirebaseUser(auth: Auth): Promise<void> {
  const { signOut } = await import('firebase/auth');
  await signOut(auth);
}
