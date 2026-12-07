import { TestBed } from '@angular/core/testing';
import { type ActivatedRouteSnapshot, type PartialMatchRouteSnapshot, type Route, type RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { NAVIGATION_CONFIRM } from '../config/api-config.token';
import { AuditTrailService } from '../services/audit-trail.service';
import { AuthService } from '../services/auth.service';
import { authGuard } from './auth.guard';
import { roleGuard } from './role.guard';
import { type PendingChangesAware, unsavedChangesGuard } from './unsaved-changes.guard';

describe('guards', () => {
  let confirmAnswer = false;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: NAVIGATION_CONFIRM, useValue: () => confirmAnswer },
      ],
    });
  });

  const run = <T>(fn: () => T): T => TestBed.runInInjectionContext(fn);

  it('authGuard manda para /login com returnUrl quando não há sessão', () => {
    const result = run(() => authGuard({} as ActivatedRouteSnapshot, { url: '/pix' } as RouterStateSnapshot));
    expect(result).toBeInstanceOf(UrlTree);
    expect(String(result)).toBe('/login?returnUrl=%2Fpix');
  });

  it('authGuard libera com sessão', () => {
    TestBed.inject(AuthService).startDemo('operador_tesouraria');
    expect(run(() => authGuard({} as ActivatedRouteSnapshot, { url: '/pix' } as RouterStateSnapshot))).toBe(true);
  });

  it('roleGuard libera o papel certo e nega e audita o resto', () => {
    const auth = TestBed.inject(AuthService);
    const guard = roleGuard(['admin_banco', 'analista_risco']);
    const route: Route = { path: 'antifraude' };

    auth.startDemo('analista_risco');
    expect(run(() => guard(route, [], {} as PartialMatchRouteSnapshot))).toBe(true);

    auth.startDemo('operador_tesouraria');
    const denied = run(() => guard(route, [], {} as PartialMatchRouteSnapshot));
    expect(String(denied)).toBe('/dashboard?negado=antifraude');
    const audit = TestBed.inject(AuditTrailService).entries();
    expect(audit[0]).toMatchObject({ action: 'rbac.denied:antifraude:operador_tesouraria', outcome: 'refused' });
  });

  it('unsavedChangesGuard pergunta só quando há alteração pendente', () => {
    const clean: PendingChangesAware = { hasPendingChanges: () => false };
    const dirty: PendingChangesAware = { hasPendingChanges: () => true };
    const call = (c: PendingChangesAware) =>
      run(() => unsavedChangesGuard(c, {} as ActivatedRouteSnapshot, {} as RouterStateSnapshot, {} as RouterStateSnapshot));

    expect(call(clean)).toBe(true);
    confirmAnswer = false;
    expect(call(dirty)).toBe(false);
    confirmAnswer = true;
    expect(call(dirty)).toBe(true);
  });
});
