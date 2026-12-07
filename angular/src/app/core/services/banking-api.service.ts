import { HttpClient, HttpContext, HttpContextToken } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { type Observable, delay, of, throwError } from 'rxjs';
import { NEXO_API_CONFIG } from '../config/api-config.token';
import {
  DEMO_BALANCE,
  DEMO_LIMITS,
  DEMO_STATEMENT,
  DEMO_SYSTEM_STATUS,
} from '../data/demo-fixtures';
import type {
  BalanceResponse,
  PixTransferInput,
  PixTransferResponse,
  StatementResponse,
  SystemStatusResponse,
  TransferLimitsResponse,
} from '../models/banking';
import { AuthService } from './auth.service';

/**
 * Marca o pedido como saída de dinheiro. O `idempotencyInterceptor` só gera
 * `X-Idempotency-Key` quando esta marca está ligada.
 */
export const FINANCIAL_OPERATION = new HttpContextToken<boolean>(() => false);

/** Atraso simulado do Modo Demonstração, para a interface mostrar o carregamento. */
const DEMO_LATENCY_MS = 250;

/**
 * Cliente tipado do BFF Next.js.
 *
 * Em sessão Firebase chama a API real. Em Modo Demonstração (ou com
 * `mode: 'sandbox'`) responde com dados fictícios e nunca toca no BFF.
 */
@Injectable({ providedIn: 'root' })
export class BankingApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(NEXO_API_CONFIG);
  private readonly auth = inject(AuthService);

  private get useDemo(): boolean {
    return this.config.mode === 'sandbox' || this.auth.isDemo();
  }

  private url(path: string): string {
    return `${this.config.bffBaseUrl}${path}`;
  }

  getBalance(): Observable<BalanceResponse> {
    if (this.useDemo) return of(DEMO_BALANCE).pipe(delay(DEMO_LATENCY_MS));
    return this.http.post<BalanceResponse>(this.url('/api/asaas/pix'), { action: 'GET_BALANCE' });
  }

  getLimits(): Observable<TransferLimitsResponse> {
    if (this.useDemo) return of(DEMO_LIMITS).pipe(delay(DEMO_LATENCY_MS));
    return this.http.post<TransferLimitsResponse>(this.url('/api/asaas/pix'), {
      action: 'GET_LIMITS',
    });
  }

  getStatement(): Observable<StatementResponse> {
    if (this.useDemo) return of(DEMO_STATEMENT).pipe(delay(DEMO_LATENCY_MS));
    return this.http.get<StatementResponse>(this.url('/api/v1/mobile/overview'));
  }

  getSystemStatus(): Observable<SystemStatusResponse> {
    if (this.useDemo) return of(DEMO_SYSTEM_STATUS).pipe(delay(DEMO_LATENCY_MS));
    return this.http.get<SystemStatusResponse>(this.url('/api/admin/system-status'));
  }

  /**
   * PIX real. A chave de idempotência vai no cabeçalho, gerada pelo interceptor;
   * um novo envio do mesmo formulário precisa de nova chamada a este método.
   */
  createPixTransfer(input: PixTransferInput): Observable<PixTransferResponse> {
    if (this.useDemo) {
      if (input.amount > DEMO_LIMITS.perTransferBrl) {
        return throwError(() => new Error('Valor acima do limite por operação.'));
      }
      return of<PixTransferResponse>({
        transferId: `demo-tr-${crypto.randomUUID().slice(0, 8)}`,
        status: 'DONE',
        endToEndId: null,
        receiptUrl: null,
        provider: 'DEMO',
      }).pipe(delay(DEMO_LATENCY_MS));
    }
    return this.http.post<PixTransferResponse>(
      this.url('/api/asaas/pix'),
      { action: 'CREATE_TRANSFER', ...input },
      { context: new HttpContext().set(FINANCIAL_OPERATION, true) },
    );
  }
}
