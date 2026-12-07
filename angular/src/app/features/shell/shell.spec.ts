import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { consoleTestProviders, fakeUser } from '../../testing/test-helpers';
import { Shell } from './shell';

describe('Shell', () => {
  beforeEach(() => sessionStorage.clear());

  async function render() {
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('demonstração: badge DEMO e menu sem antifraude para operador', async () => {
    TestBed.configureTestingModule({ providers: consoleTestProviders() });
    TestBed.inject(AuthService).startDemo('operador_tesouraria');
    const el = await render();
    expect(el.querySelector('[data-testid=env-badge]')?.textContent?.trim()).toBe('DEMO');
    expect(el.textContent).not.toContain('Antifraude');
    expect(el.textContent).toContain('Operador de tesouraria');
  });

  it('sessão real de admin: badge PROD e antifraude no menu', async () => {
    TestBed.configureTestingModule({ providers: consoleTestProviders({ role: 'admin_banco' }) });
    await TestBed.inject(AuthService).adoptFirebaseUser(fakeUser('admin'));
    const el = await render();
    expect(el.querySelector('[data-testid=env-badge]')?.textContent?.trim()).toBe('PROD');
    expect(el.textContent).toContain('Antifraude');
  });

  it('sair encerra a sessão e leva ao login', async () => {
    TestBed.configureTestingModule({ providers: consoleTestProviders() });
    const auth = TestBed.inject(AuthService);
    auth.startDemo('admin_banco');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const el = await render();
    el.querySelector<HTMLButtonElement>('button[aria-label=Sair]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(auth.isAuthenticated()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login']);
  });
});
