import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { AuthService } from '../../core/services/auth.service';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { BFF, autoConfirmDialog, consoleTestProviders, fakeUser } from '../../testing/test-helpers';
import { PixPage } from './pix-page';

const LIMITS = { perTransferBrl: 1_000, dailyBrl: 5_000, spentTodayBrl: 100 };
const STATEMENT = { accounts: [], transactions: [], updatedAtIso: '2026-12-07T12:00:00Z' };

describe('PixPage: fluxo integrado de transferência', () => {
  let ctrl: HttpTestingController;
  const dialog = autoConfirmDialog(true);

  beforeEach(async () => {
    vi.useFakeTimers();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [...consoleTestProviders({ role: 'operador_tesouraria' }), dialog.provider],
    });
    ctrl = TestBed.inject(HttpTestingController);
    await TestBed.inject(AuthService).adoptFirebaseUser(fakeUser());
  });

  afterEach(() => {
    ctrl.verify();
    vi.useRealTimers();
  });

  /** Responde os POSTs `GET_LIMITS` pendentes. */
  function flushLimits(): number {
    const pending = ctrl.match((r) => r.url === `${BFF}/api/asaas/pix` && (r.body as { action?: string }).action === 'GET_LIMITS');
    pending.forEach((r) => r.flush(LIMITS));
    return pending.length;
  }

  it('preenche, valida no servidor, confirma, envia com X-Idempotency-Key e atualiza o store', async () => {
    const fixture = TestBed.createComponent(PixPage);
    await vi.advanceTimersByTimeAsync(0);
    // Carga inicial do store: extrato e limites.
    ctrl.expectOne(`${BFF}/api/v1/mobile/overview`).flush(STATEMENT);
    flushLimits();
    const store = TestBed.inject(FinanceStoreService);
    expect(store.limits()?.spentTodayBrl).toBe(100);

    const page = fixture.componentInstance;
    page.form.setValue({ pixKeyType: 'EMAIL', pixKey: 'fornecedor@empresa.com', amount: 250, description: 'NF 123' });
    page.form.markAsDirty();
    expect(page.form.pending).toBe(true);
    expect(page.hasPendingChanges()).toBe(true);

    await vi.advanceTimersByTimeAsync(400);
    expect(flushLimits()).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(page.form.valid).toBe(true);

    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    expect(dialog.open).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(0);

    const transfer = ctrl.expectOne(`${BFF}/api/asaas/pix`);
    expect(transfer.request.body).toMatchObject({ action: 'CREATE_TRANSFER', amount: 250, pixKey: 'fornecedor@empresa.com', pixKeyType: 'EMAIL' });
    expect(transfer.request.headers.get('X-Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(transfer.request.headers.get('Authorization')).toBe('Bearer token-firebase');
    transfer.flush({ transferId: 'tr_1', status: 'DONE', endToEndId: 'E1', receiptUrl: null, provider: 'ASAAS_API' });

    expect(store.limits()?.spentTodayBrl).toBe(350);
    expect(page.hasPendingChanges()).toBe(false);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid=pix-receipt]')?.textContent).toContain('tr_1');
  });

  it('chave inválida para o tipo bloqueia o envio sem chamar o BFF', async () => {
    const fixture = TestBed.createComponent(PixPage);
    await vi.advanceTimersByTimeAsync(0);
    ctrl.expectOne(`${BFF}/api/v1/mobile/overview`).flush(STATEMENT);
    flushLimits();

    const page = fixture.componentInstance;
    page.form.patchValue({ pixKeyType: 'CPF', pixKey: 'nao-e-cpf', amount: 10 });
    await vi.advanceTimersByTimeAsync(400);
    flushLimits();
    expect(page.form.controls.pixKey.hasError('pixKey')).toBe(true);
    expect(dialog.open).not.toHaveBeenCalled();
  });
});
