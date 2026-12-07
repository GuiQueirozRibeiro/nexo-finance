import { HttpErrorResponse, type HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { finalize, tap } from 'rxjs';
import { AuditTrailService } from '../services/audit-trail.service';
import { SecureHttpError } from './security-error.interceptor';

export const CORRELATION_HEADER = 'X-Correlation-Id';

/**
 * Gera `X-Correlation-Id`, mede a latência e registra método, rota e status na
 * trilha de auditoria. O BFF devolve e grava o mesmo id em `audit_logs`.
 */
export const correlationAuditInterceptor: HttpInterceptorFn = (req, next) => {
  const audit = inject(AuditTrailService);
  const correlationId = req.headers.get(CORRELATION_HEADER) ?? crypto.randomUUID();
  const startedAt = performance.now();
  let status: number | null = null;

  return next(req.clone({ setHeaders: { [CORRELATION_HEADER]: correlationId } })).pipe(
    tap({
      next: (event) => {
        if (event instanceof HttpResponse) status = event.status;
      },
      error: (err: unknown) => {
        if (err instanceof SecureHttpError || err instanceof HttpErrorResponse) {
          status = err.status;
        } else {
          status = 0;
        }
      },
    }),
    finalize(() => {
      const finalStatus = status ?? 0;
      audit.record({
        category: 'http',
        action: `${req.method} ${pathOf(req.url)}`,
        correlationId,
        method: req.method,
        url: req.url,
        status: finalStatus,
        durationMs: Math.round(performance.now() - startedAt),
        outcome:
          finalStatus >= 200 && finalStatus < 400
            ? 'success'
            : finalStatus >= 400 && finalStatus < 500
              ? 'refused'
              : 'error',
      });
    }),
  );
};

function pathOf(url: string): string {
  try {
    return new URL(url, 'http://local').pathname;
  } catch {
    return url;
  }
}
