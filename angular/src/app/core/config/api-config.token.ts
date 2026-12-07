import { InjectionToken } from '@angular/core';

/** `production` fala com o BFF real; `sandbox` usa só dados de demonstração. */
export type NexoEnvironmentMode = 'production' | 'sandbox';

export interface NexoApiConfig {
  /** Origem do BFF Next.js (sem barra no final). */
  readonly bffBaseUrl: string;
  readonly mode: NexoEnvironmentMode;
  /**
   * Origens que podem receber o token Firebase. Qualquer outra URL sai sem
   * `Authorization`, mesmo que o código peça.
   */
  readonly trustedOrigins: readonly string[];
}

export const DEFAULT_NEXO_API_CONFIG: NexoApiConfig = {
  bffBaseUrl: 'https://nexo.eximiatech.com.br',
  mode: 'production',
  trustedOrigins: ['https://nexo.eximiatech.com.br'],
};

export const NEXO_API_CONFIG = new InjectionToken<NexoApiConfig>('NEXO_API_CONFIG', {
  providedIn: 'root',
  factory: () => DEFAULT_NEXO_API_CONFIG,
});

/** Confirmação usada pelo `unsavedChangesGuard`. Trocada por um fake nos testes. */
export type NavigationConfirm = (message: string) => boolean;

export const NAVIGATION_CONFIRM = new InjectionToken<NavigationConfirm>('NAVIGATION_CONFIRM', {
  providedIn: 'root',
  factory: () => (message: string) =>
    typeof window !== 'undefined' ? window.confirm(message) : false,
});
