import { inject } from '@angular/core';
import { type CanMatchFn, Router } from '@angular/router';
import type { NexoRole } from '../models/rbac';
import { AuditTrailService } from '../services/audit-trail.service';
import { AuthService } from '../services/auth.service';

/**
 * RBAC com `CanMatchFn`: sem o papel, a rota nem casa e o chunk lazy da tela
 * não é baixado. O acesso negado fica registrado na auditoria.
 */
export function roleGuard(allowed: readonly NexoRole[]): CanMatchFn {
  return (route) => {
    const auth = inject(AuthService);
    if (!auth.isAuthenticated()) {
      return inject(Router).createUrlTree(['/login']);
    }
    if (auth.hasAnyRole(allowed)) return true;
    inject(AuditTrailService).recordSecurity(
      `rbac.denied:${route.path ?? ''}:${auth.role() ?? 'sem-papel'}`,
      'refused',
    );
    return inject(Router).createUrlTree(['/dashboard'], {
      queryParams: { negado: route.path ?? '' },
    });
  };
}
