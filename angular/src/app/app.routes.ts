import type { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { guestGuard } from './core/guards/guest.guard';
import { roleGuard } from './core/guards/role.guard';
import { unsavedChangesGuard } from './core/guards/unsaved-changes.guard';

/**
 * Todas as telas são lazy (`loadComponent`): cada uma vira um chunk separado.
 * O shell protege as rotas filhas com `authGuard`; `/antifraude` ainda passa
 * pelo `roleGuard` (CanMatch), que nem baixa o chunk sem o papel certo.
 */
export const routes: Routes = [
  {
    path: 'login',
    title: 'Entrar | Nexo Console',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/login/login-page').then((m) => m.LoginPage),
  },
  {
    path: '',
    canActivate: [authGuard],
    canActivateChild: [authGuard],
    loadComponent: () => import('./features/shell/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        title: 'Dashboard | Nexo Console',
        loadComponent: () => import('./features/dashboard/dashboard-page').then((m) => m.DashboardPage),
      },
      {
        path: 'pix',
        title: 'PIX | Nexo Console',
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () => import('./features/pix/pix-page').then((m) => m.PixPage),
      },
      {
        path: 'extrato',
        title: 'Extrato | Nexo Console',
        loadComponent: () => import('./features/extrato/extrato-page').then((m) => m.ExtratoPage),
      },
      {
        path: 'extrato/:id',
        title: 'Comprovante | Nexo Console',
        loadComponent: () =>
          import('./features/extrato/extrato-detail-page').then((m) => m.ExtratoDetailPage),
      },
      {
        path: 'antifraude',
        title: 'Antifraude | Nexo Console',
        canMatch: [roleGuard(['admin_banco', 'analista_risco'])],
        loadComponent: () => import('./features/antifraude/antifraude-page').then((m) => m.AntifraudePage),
      },
      {
        path: 'auditoria',
        title: 'Auditoria | Nexo Console',
        loadComponent: () => import('./features/auditoria/auditoria-page').then((m) => m.AuditoriaPage),
      },
      {
        path: 'arquitetura-angular',
        title: 'Arquitetura Angular | Nexo Console',
        loadComponent: () =>
          import('./features/arquitetura/arquitetura-page').then((m) => m.ArquiteturaPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
