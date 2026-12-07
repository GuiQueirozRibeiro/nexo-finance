import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import {
  type ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding, withRouterConfig } from '@angular/router';
import { authTokenInterceptor } from './core/interceptors/auth-token.interceptor';
import { correlationAuditInterceptor } from './core/interceptors/correlation-audit.interceptor';
import { idempotencyInterceptor } from './core/interceptors/idempotency.interceptor';
import { securityErrorInterceptor } from './core/interceptors/security-error.interceptor';
import { AuthService } from './core/services/auth.service';
import { ThemeService } from './core/services/theme.service';
import { routes } from './app.routes';

/**
 * Ordem dos interceptors (pedido desce nesta ordem, resposta sobe ao contrário):
 * 1. idempotency: a chave é gerada uma vez, antes de qualquer nova tentativa;
 * 2. correlationAudit: um id por operação e uma linha na trilha com o status final;
 * 3. securityError: retry só em GET e tradução segura de 401, 403 e 429;
 * 4. authToken: token novo a cada tentativa, só para o BFF.
 *
 * Sem zone.js: o Angular 22 já nasce zoneless.
 */
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Restaura a sessão Firebase (revalidando o papel no BFF) antes dos guards.
    provideAppInitializer(() => {
      inject(ThemeService);
      return inject(AuthService).restoreSession();
    }),
    provideRouter(routes, withComponentInputBinding(), withRouterConfig({ paramsInheritanceStrategy: 'always' })),
    provideHttpClient(
      withFetch(),
      withInterceptors([
        idempotencyInterceptor,
        correlationAuditInterceptor,
        securityErrorInterceptor,
        authTokenInterceptor,
      ]),
    ),
  ],
};
