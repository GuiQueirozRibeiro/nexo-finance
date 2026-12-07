import type { HttpInterceptorFn } from '@angular/common/http';
import { FINANCIAL_OPERATION } from '../services/banking-api.service';

export const IDEMPOTENCY_HEADER = 'X-Idempotency-Key';

/**
 * Gera `X-Idempotency-Key` (UUID) em POSTs financeiros. O BFF recusa a segunda
 * requisição com a mesma chave, então um duplo clique não vira dois PIX.
 * Fica antes do retry na cadeia: uma nova tentativa reaproveita a mesma chave.
 */
export const idempotencyInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method !== 'POST' || !req.context.get(FINANCIAL_OPERATION)) return next(req);
  if (req.headers.has(IDEMPOTENCY_HEADER)) return next(req);
  return next(req.clone({ setHeaders: { [IDEMPOTENCY_HEADER]: crypto.randomUUID() } }));
};
