import { InjectionToken, inject } from '@angular/core';
import { FIREBASE_WEB_CONFIG, type FirebaseWebConfig } from './firebase-config';

/** Subconjunto do `User` do Firebase usado pelo console (facilita o teste). */
export interface FirebaseUserLike {
  readonly uid: string;
  readonly email: string | null;
  readonly displayName: string | null;
  getIdToken(forceRefresh?: boolean): Promise<string>;
}

/**
 * Fronteira com o SDK do Firebase Auth. O SDK é carregado sob demanda
 * (chunk lazy), e os testes trocam este token por um fake.
 */
export interface FirebaseGateway {
  signIn(email: string, password: string): Promise<FirebaseUserLike>;
  signOut(): Promise<void>;
  /** Primeiro valor de `onAuthStateChanged`, ou `null` após o tempo limite. */
  waitForUser(timeoutMs: number): Promise<FirebaseUserLike | null>;
}

const APP_NAME = 'nexo-console';

export function createFirebaseGateway(config: FirebaseWebConfig): FirebaseGateway {
  const authPromise = (async () => {
    const [{ initializeApp, getApps }, authModule] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
    ]);
    const app = getApps().find((a) => a.name === APP_NAME) ?? initializeApp(config, APP_NAME);
    return { auth: authModule.getAuth(app), authModule };
  })();

  return {
    async signIn(email, password) {
      const { auth, authModule } = await authPromise;
      return (await authModule.signInWithEmailAndPassword(auth, email, password)).user;
    },
    async signOut() {
      const { auth, authModule } = await authPromise;
      await authModule.signOut(auth);
    },
    async waitForUser(timeoutMs) {
      const { auth, authModule } = await authPromise;
      return new Promise<FirebaseUserLike | null>((resolve) => {
        const timer = setTimeout(() => {
          unsubscribe();
          resolve(null);
        }, timeoutMs);
        const unsubscribe = authModule.onAuthStateChanged(auth, (user) => {
          clearTimeout(timer);
          unsubscribe();
          resolve(user);
        });
      });
    },
  };
}

/** `null` quando o build não recebeu a configuração do Firebase (só demonstração). */
export const FIREBASE_GATEWAY = new InjectionToken<FirebaseGateway | null>('FIREBASE_GATEWAY', {
  providedIn: 'root',
  factory: () => {
    const config = inject(FIREBASE_WEB_CONFIG);
    return config ? createFirebaseGateway(config) : null;
  },
});
