import { InjectionToken, inject } from '@angular/core';
import { isNexoRole, type NexoRole } from '../models/rbac';
import { NEXO_API_CONFIG } from './api-config.token';

/**
 * Pergunta ao BFF (`GET /api/console/session`) qual é o papel do usuário.
 * O papel é decidido só no servidor, por `NEXO_ADMIN_UIDS` e
 * `NEXO_TRANSFER_ALLOWED_UIDS`. Qualquer falha devolve `null` (falha fechada).
 *
 * Usa `fetch` direto, e não o HttpClient, porque o AuthService é dependência
 * dos interceptors e criaria um ciclo de injeção.
 */
export type ConsoleRoleResolver = (idToken: string) => Promise<NexoRole | null>;

export const CONSOLE_ROLE_RESOLVER = new InjectionToken<ConsoleRoleResolver>('CONSOLE_ROLE_RESOLVER', {
  providedIn: 'root',
  factory: () => {
    const config = inject(NEXO_API_CONFIG);
    return async (idToken: string) => {
      try {
        const response = await fetch(`${config.bffBaseUrl}/api/console/session`, {
          headers: { Authorization: `Bearer ${idToken}`, 'X-Correlation-Id': crypto.randomUUID() },
          cache: 'no-store',
        });
        if (!response.ok) return null;
        const body: unknown = await response.json();
        const role = typeof body === 'object' && body !== null ? (body as { role?: unknown }).role : null;
        return isNexoRole(role) ? role : null;
      } catch {
        return null;
      }
    };
  },
});
