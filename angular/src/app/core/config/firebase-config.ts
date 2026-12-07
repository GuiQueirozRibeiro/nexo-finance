import { InjectionToken } from '@angular/core';

export interface FirebaseWebConfig {
  readonly apiKey: string;
  readonly authDomain: string;
  readonly projectId: string;
  readonly appId: string;
}

/**
 * Injetada no build pela opção `define` do Angular (ver `scripts/vercel-build.mjs`),
 * a partir das mesmas variáveis `NEXT_PUBLIC_FIREBASE_*` do portal. Nada fica no git.
 * Sem ela, o console funciona só no Modo Demonstração.
 */
declare const NEXO_FIREBASE_CONFIG: FirebaseWebConfig | undefined;

function readBuildConfig(): FirebaseWebConfig | null {
  const config = typeof NEXO_FIREBASE_CONFIG === 'undefined' ? undefined : NEXO_FIREBASE_CONFIG;
  return config?.apiKey && config.projectId ? config : null;
}

export const FIREBASE_WEB_CONFIG = new InjectionToken<FirebaseWebConfig | null>(
  'FIREBASE_WEB_CONFIG',
  { providedIn: 'root', factory: readBuildConfig },
);
