import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../core/services/auth.service';
import { consoleTestProviders } from '../../testing/test-helpers';
import { ExtratoDetailPage } from './extrato-detail-page';

describe('ExtratoDetailPage (/extrato/:id)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: consoleTestProviders() });
    TestBed.inject(AuthService).startDemo('operador_tesouraria');
  });

  async function render(id: string) {
    const fixture = TestBed.createComponent(ExtratoDetailPage);
    fixture.componentRef.setInput('id', id);
    await new Promise((r) => setTimeout(r, 300));
    await fixture.whenStable();
    return (fixture.nativeElement as HTMLElement).textContent!;
  }

  it('mostra o comprovante da transação da rota', async () => {
    const text = await render('demo-tx-3');
    expect(text).toContain('Energia Distribuidora');
    expect(text).toContain('demo-tx-3');
  });

  it('id inexistente mostra aviso', async () => {
    expect(await render('nao-existe')).toContain('Transação não encontrada.');
  });
});
