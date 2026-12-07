import type { Routes } from '@angular/router';

/**
 * Rotas lazy (login, dashboard, pix, extrato, antifraude, auditoria e
 * arquitetura-angular) entram no Bloco 3, usando os guards de `core/guards`.
 */
export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./features/foundation/foundation-page').then((m) => m.FoundationPage),
  },
  { path: '**', redirectTo: '' },
];
