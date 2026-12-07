import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, retry, throwError, timer } from 'rxjs';
import { AuditTrailService } from '../services/audit-trail.service';
import { AuthService } from '../services/auth.service';

/** Erro seguro para a interface: status e mensagem curta, sem stack nem corpo cru. */
export class SecureHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'SecureHttpError';
  }
}

const RETRYABLE_STATUS = new Set([0, 429, 502, 503, 504]);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const MAX_RETRIES = 2;

/**
 * Trata 401, 403 e 429 sem expor detalhes internos.
 * Só repete métodos seguros (GET): um POST de PIX nunca é reenviado aqui.
 */
export const securityErrorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const audit = inject(AuditTrailService);
  const canRetry = SAFE_METHODS.has(req.method);

  return next(req).pipe(
    retry({
      count: canRetry ? MAX_RETRIES : 0,
      delay: (error: unknown, attempt: number) =>
        error instanceof HttpErrorResponse && RETRYABLE_STATUS.has(error.status)
          ? timer(retryDelayMs(error, attempt))
          : throwError(() => error),
    }),
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) {
        return throwError(() => new SecureHttpError(0, 'Falha inesperada. Tente novamente.'));
      }
      switch (error.status) {
        case 401:
          void auth.signOut('expired');
          void router.navigate(['/login'], { queryParams: { motivo: 'sessao-expirada' } });
          return throwError(() => new SecureHttpError(401, 'Sua sessão expirou. Entre novamente.'));
        case 403:
          audit.recordSecurity(`http.forbidden:${req.method}`, 'refused');
          return throwError(() => new SecureHttpError(403, 'Você não tem permissão para esta operação.'));
        case 429:
          return throwError(() => new SecureHttpError(429, 'Muitas tentativas. Aguarde um pouco e tente de novo.'));
        case 0:
          return throwError(() => new SecureHttpError(0, 'Sem conexão com o servidor.'));
        default:
          return throwError(() => new SecureHttpError(error.status, safeMessage(error)));
      }
    }),
  );
};

/** Respeita `Retry-After` (segundos, até 10) e usa recuo exponencial no resto. */
function retryDelayMs(error: HttpErrorResponse, attempt: number): number {
  const retryAfter = Number(error.headers?.get('Retry-After'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(retryAfter, 10) * 1000;
  return 300 * 2 ** (attempt - 1);
}

/**
 * 4xx do BFF trazem mensagens feitas para o usuário (ex.: "Limite diário
 * atingido."). 5xx viram texto genérico: detalhe de servidor não vai para a tela.
 */
function safeMessage(error: HttpErrorResponse): string {
  if (error.status >= 400 && error.status < 500) {
    const body: unknown = error.error;
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const message = (body as { error: unknown }).error;
      if (typeof message === 'string' && message.length > 0) return message.slice(0, 200);
    }
    return 'Não foi possível concluir a operação.';
  }
  return 'Serviço indisponível no momento. Tente novamente em instantes.';
}
