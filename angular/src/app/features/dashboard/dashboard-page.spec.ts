import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../core/services/auth.service';
import { consoleTestProviders } from '../../testing/test-helpers';
import { DashboardPage } from './dashboard-page';

describe('DashboardPage', () => {
  beforeEach(() => sessionStorage.clear());

  async function render(role: 'admin_banco' | 'operador_tesouraria') {
    TestBed.configureTestingModule({ providers: consoleTestProviders() });
    TestBed.inject(AuthService).startDemo(role);
    const fixture = TestBed.createComponent(DashboardPage);
    await new Promise((r) => setTimeout(r, 300));
    await fixture.whenStable();
    return fixture;
  }

  it('KPIs com computed() a partir do store', async () => {
    const fixture = await render('operador_tesouraria');
    const text = (fixture.nativeElement as HTMLElement).textContent!.replace(/\s/g, ' ');
    expect(text).toContain('R$ 173.250,37');
    expect(text).toContain('R$ 16.520,00');
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid=system-status]')).toBeNull();
  });

  it('admin_banco vê o status do sistema', async () => {
    const fixture = await render('admin_banco');
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid=system-status]')?.textContent).toContain('SANDBOX');
  });

  it('mostra o aviso quando o roleGuard negou uma tela', async () => {
    const fixture = await render('operador_tesouraria');
    fixture.componentRef.setInput('negado', 'antifraude');
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('não dá acesso a "antifraude"');
  });
});
