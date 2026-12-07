import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { NEXO_API_CONFIG } from '../config/api-config.token';
import { CONSOLE_ROLE_RESOLVER } from '../config/console-role-resolver';
import { AuditTrailService } from '../services/audit-trail.service';
import { AuthService } from '../services/auth.service';
import { FINANCIAL_OPERATION } from '../services/banking-api.service';
import { authTokenInterceptor } from './auth-token.interceptor';
import { correlationAuditInterceptor } from './correlation-audit.interceptor';
import { idempotencyInterceptor } from './idempotency.interceptor';
import { SecureHttpError, securityErrorInterceptor } from './security-error.interceptor';

const BFF = 'https://nexo.eximiatech.com.br';

describe('interceptors HTTP', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;
  let auth: AuthService;

  beforeEach(async () => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(
          withInterceptors([idempotencyInterceptor, correlationAuditInterceptor, securityErrorInterceptor, authTokenInterceptor]),
        ),
        provideHttpClientTesting(),
        { provide: NEXO_API_CONFIG, useValue: { bffBaseUrl: BFF, mode: 'production', trustedOrigins: [BFF] } },
        { provide: CONSOLE_ROLE_RESOLVER, useValue: async () => 'admin_banco' },
      ],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    await auth.adoptFirebaseUser({
      uid: 'u1',
      email: 'u1@nexo.com',
      displayName: null,
      getIdToken: async () => 'token-firebase',
    });
  });

  afterEach(() => ctrl.verify());

  /** O token chega por Promise: espera a microtarefa antes de procurar o pedido. */
  const flushMicrotasks = () => new Promise((r) => setTimeout(r, 0));

  it('authToken: Bearer só para o BFF, nunca para outra origem parecida', async () => {
    http.get(`${BFF}/api/v1/mobile/overview`).subscribe();
    http.get('https://nexo.eximiatech.com.br.evil.com/x').subscribe();
    await flushMicrotasks();
    const ok = ctrl.expectOne(`${BFF}/api/v1/mobile/overview`);
    const evil = ctrl.expectOne('https://nexo.eximiatech.com.br.evil.com/x');
    expect(ok.request.headers.get('Authorization')).toBe('Bearer token-firebase');
    expect(evil.request.headers.has('Authorization')).toBe(false);
    ok.flush({});
    evil.flush({});
  });

  it('idempotency: gera X-Idempotency-Key só em POST financeiro', async () => {
    http.post(`${BFF}/api/asaas/pix`, { action: 'CREATE_TRANSFER' }, { context: new HttpContext().set(FINANCIAL_OPERATION, true) }).subscribe();
    http.post(`${BFF}/api/asaas/pix`, { action: 'GET_BALANCE' }).subscribe();
    await flushMicrotasks();
    const [transfer, balance] = ctrl.match(`${BFF}/api/asaas/pix`);
    expect(transfer!.request.headers.get('X-Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(balance!.request.headers.has('X-Idempotency-Key')).toBe(false);
    transfer!.flush({});
    balance!.flush({});
  });

  it('correlationAudit: manda X-Correlation-Id e registra status e latência', async () => {
    http.get(`${BFF}/api/admin/system-status?x=cpf`).subscribe();
    await flushMicrotasks();
    const req = ctrl.expectOne(`${BFF}/api/admin/system-status?x=cpf`);
    const id = req.request.headers.get('X-Correlation-Id');
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    req.flush({});
    const entry = TestBed.inject(AuditTrailService).findByCorrelationId(id!)[0];
    expect(entry).toMatchObject({ method: 'GET', status: 200, outcome: 'success', url: `${BFF}/api/admin/system-status` });
    expect(entry!.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('securityError: 401 encerra a sessão e leva ao login', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const result = firstValueFrom(http.post(`${BFF}/api/asaas/pix`, {}));
    await flushMicrotasks();
    ctrl.expectOne(`${BFF}/api/asaas/pix`).flush({ error: 'detalhe interno' }, { status: 401, statusText: 'x' });
    await expect(result).rejects.toMatchObject({ status: 401, message: 'Sua sessão expirou. Entre novamente.' });
    expect(auth.isAuthenticated()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { motivo: 'sessao-expirada' } });
  });

  it('securityError: 403 e 429 viram mensagem fixa; 5xx não vaza detalhe', async () => {
    const forbidden = firstValueFrom(http.post(`${BFF}/a`, {}));
    const limited = firstValueFrom(http.post(`${BFF}/b`, {}));
    const broken = firstValueFrom(http.post(`${BFF}/c`, {}));
    await flushMicrotasks();
    ctrl.expectOne(`${BFF}/a`).flush({ error: 'uid xyz fora da lista' }, { status: 403, statusText: 'x' });
    ctrl.expectOne(`${BFF}/b`).flush({}, { status: 429, statusText: 'x' });
    ctrl.expectOne(`${BFF}/c`).flush({ error: 'stack: at asaas-client.ts:42' }, { status: 500, statusText: 'x' });
    await expect(forbidden).rejects.toMatchObject({ status: 403, message: 'Você não tem permissão para esta operação.' });
    await expect(limited).rejects.toMatchObject({ status: 429 });
    const err = await broken.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SecureHttpError);
    expect((err as Error).message).not.toContain('asaas-client');
  });

  it('securityError: 422 do BFF mostra a mensagem de negócio', async () => {
    const result = firstValueFrom(http.post(`${BFF}/api/asaas/pix`, {}));
    await flushMicrotasks();
    ctrl.expectOne(`${BFF}/api/asaas/pix`).flush({ error: 'Limite diário atingido.' }, { status: 422, statusText: 'x' });
    await expect(result).rejects.toMatchObject({ status: 422, message: 'Limite diário atingido.' });
  });

  it('securityError: repete GET em 503, mas nunca repete POST', async () => {
    vi.useFakeTimers();
    try {
      const got = firstValueFrom(http.get(`${BFF}/g`));
      await vi.advanceTimersByTimeAsync(0);
      ctrl.expectOne(`${BFF}/g`).flush({}, { status: 503, statusText: 'x' });
      await vi.advanceTimersByTimeAsync(300);
      ctrl.expectOne(`${BFF}/g`).flush({ ok: true });
      await expect(got).resolves.toEqual({ ok: true });

      const posted = firstValueFrom(http.post(`${BFF}/p`, {})).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(0);
      ctrl.expectOne(`${BFF}/p`).flush({}, { status: 503, statusText: 'x' });
      await vi.advanceTimersByTimeAsync(5_000);
      ctrl.expectNone(`${BFF}/p`);
      expect(await posted).toMatchObject({ status: 503 });
    } finally {
      vi.useRealTimers();
    }
  });
});
