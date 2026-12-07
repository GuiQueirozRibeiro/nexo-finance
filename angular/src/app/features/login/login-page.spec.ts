import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { NO_CONSOLE_ROLE_MESSAGE, AuthService } from '../../core/services/auth.service';
import { consoleTestProviders, fakeGateway, fakeUser } from '../../testing/test-helpers';
import { LoginPage, safeReturnUrl } from './login-page';

describe('LoginPage', () => {
  beforeEach(() => sessionStorage.clear());

  function setup(options: Parameters<typeof consoleTestProviders>[0]) {
    TestBed.configureTestingModule({ providers: consoleTestProviders(options) });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(LoginPage);
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, navigate };
  }

  async function fillAndSubmit(fixture: ReturnType<typeof setup>['fixture']) {
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const email = el.querySelector<HTMLInputElement>('input[type=email]')!;
    const password = el.querySelector<HTMLInputElement>('input[formcontrolname=password]')!;
    email.value = 'titular@nexo.com';
    email.dispatchEvent(new Event('input'));
    password.value = 'segredo123';
    password.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await new Promise((r) => setTimeout(r, 0));
    await fixture.whenStable();
  }

  it('conta sem papel no servidor (403): mostra o erro, faz signOut e não abre sessão', async () => {
    const gateway = fakeGateway({ signIn: fakeUser('estranho') });
    const { fixture, el, navigate } = setup({ role: null, gateway });
    await fillAndSubmit(fixture);
    expect(el.querySelector('[data-testid=login-error]')?.textContent).toContain(NO_CONSOLE_ROLE_MESSAGE);
    expect(gateway.signOutCalls).toBe(1);
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('titular com papel entra e volta para o returnUrl interno', async () => {
    const { fixture, navigate } = setup({ role: 'operador_tesouraria', gateway: fakeGateway({ signIn: fakeUser('titular') }) });
    fixture.componentRef.setInput('returnUrl', '/extrato');
    await fillAndSubmit(fixture);
    expect(TestBed.inject(AuthService).role()).toBe('operador_tesouraria');
    expect(navigate).toHaveBeenCalledWith('/extrato');
  });

  it('senha errada mostra mensagem única', async () => {
    const { fixture, el } = setup({ role: 'admin_banco', gateway: fakeGateway() });
    await fillAndSubmit(fixture);
    expect(el.querySelector('[data-testid=login-error]')?.textContent).toContain('E-mail ou senha inválidos.');
  });

  it('Modo Demonstração entra com o papel escolhido', async () => {
    const { fixture, el, navigate } = setup({ gateway: null });
    await fixture.whenStable();
    expect(el.textContent).toContain('Login real indisponível');
    el.querySelector<HTMLButtonElement>('[data-role=analista_risco]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(TestBed.inject(AuthService).role()).toBe('analista_risco');
    expect(navigate).toHaveBeenCalledWith('/dashboard');
  });

  it('returnUrl externo é ignorado (sem redirecionamento aberto)', () => {
    expect(safeReturnUrl('https://evil.com')).toBe('/dashboard');
    expect(safeReturnUrl('//evil.com')).toBe('/dashboard');
    expect(safeReturnUrl('/pix')).toBe('/pix');
  });
});

describe('AuthService: restauração da sessão ao recarregar', () => {
  beforeEach(() => sessionStorage.clear());

  it('revalida o papel no BFF e restaura a sessão Firebase', async () => {
    TestBed.configureTestingModule({
      providers: consoleTestProviders({ role: 'admin_banco', gateway: fakeGateway({ restored: fakeUser('admin') }) }),
    });
    const auth = TestBed.inject(AuthService);
    await auth.restoreSession();
    expect(auth.session()).toMatchObject({ uid: 'admin', role: 'admin_banco', source: 'firebase' });
    expect(await auth.getIdToken()).toBe('token-firebase');
  });

  it('403 na revalidação: signOut no Firebase e nenhuma sessão', async () => {
    const gateway = fakeGateway({ restored: fakeUser('removido') });
    TestBed.configureTestingModule({ providers: consoleTestProviders({ role: null, gateway }) });
    const auth = TestBed.inject(AuthService);
    await auth.restoreSession();
    expect(auth.isAuthenticated()).toBe(false);
    expect(gateway.signOutCalls).toBe(1);
  });

  it('sem usuário salvo, segue sem sessão', async () => {
    TestBed.configureTestingModule({ providers: consoleTestProviders({ role: 'admin_banco', gateway: fakeGateway() }) });
    const auth = TestBed.inject(AuthService);
    await auth.restoreSession();
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.restoring()).toBe(false);
  });
});
