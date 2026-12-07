import { TestBed } from '@angular/core/testing';
import { AuditTrailService } from '../../core/services/audit-trail.service';
import { AuthService } from '../../core/services/auth.service';
import { RiskMonitorService } from '../../core/services/risk-monitor.service';
import { autoConfirmDialog, consoleTestProviders } from '../../testing/test-helpers';
import { AntifraudePage } from './antifraude-page';

describe('AntifraudePage', () => {
  beforeEach(() => sessionStorage.clear());

  async function setup(answer: boolean) {
    const dialog = autoConfirmDialog(answer);
    TestBed.configureTestingModule({ providers: [...consoleTestProviders(), dialog.provider] });
    TestBed.inject(AuthService).startDemo('analista_risco');
    const fixture = TestBed.createComponent(AntifraudePage);
    await new Promise((r) => setTimeout(r, 300)); // extrato demo
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement, dialog };
  }

  it('mostra a fila sinalizada e o aviso de que não substitui o servidor', async () => {
    const { el } = await setup(true);
    expect(el.querySelector('[data-testid=alert-demo-tx-4]')).not.toBeNull();
    expect(el.querySelector('[data-testid=risk-notice]')?.textContent).toContain('não substitui as travas do servidor');
  });

  it('bloquear: confirma no diálogo, muda a decisão e grava na auditoria', async () => {
    const { fixture, el, dialog } = await setup(true);
    el.querySelector<HTMLButtonElement>('[data-testid=alert-demo-tx-4] [data-testid=block]')!.click();
    await fixture.whenStable();
    expect(dialog.open).toHaveBeenCalledOnce();
    const alert = TestBed.inject(RiskMonitorService).snapshot.find((a) => a.transactionId === 'demo-tx-4');
    expect(alert?.decision).toBe('blocked');
    expect(TestBed.inject(AuditTrailService).entries()[0]?.action).toBe('risk.blocked:demo-tx-4');
    expect(el.querySelector('[data-testid=alert-demo-tx-4]')).toBeNull(); // saiu da fila de pendentes
  });

  it('cancelar no diálogo não decide nada', async () => {
    const { fixture, el } = await setup(false);
    el.querySelector<HTMLButtonElement>('[data-testid=alert-demo-tx-4] [data-testid=approve]')!.click();
    await fixture.whenStable();
    const alert = TestBed.inject(RiskMonitorService).snapshot.find((a) => a.transactionId === 'demo-tx-4');
    expect(alert?.decision).toBe('pending');
  });
});
