/**
 * Papel do usuário no console Angular, decidido só no servidor.
 *
 * - UID em `NEXO_ADMIN_UIDS` (na falta dela, os titulares): `admin_banco`.
 * - UID em `NEXO_TRANSFER_ALLOWED_UIDS`: `operador_tesouraria`.
 * - Qualquer outro, ou login anônimo: sem papel, acesso negado.
 *
 * `analista_risco` existe só no Modo Demonstração do console.
 */

import { type AuthenticatedUser, parseUidList } from '@/server/auth/firebase-token-verifier';

export type ConsoleRole = 'admin_banco' | 'operador_tesouraria';

export function resolveConsoleRole(
  user: Pick<AuthenticatedUser, 'uid' | 'isAnonymous'>,
  env: Readonly<Record<string, string | undefined>>,
): ConsoleRole | null {
  if (user.isAnonymous) return null;
  const holders = parseUidList(env.NEXO_TRANSFER_ALLOWED_UIDS);
  const configuredAdmins = parseUidList(env.NEXO_ADMIN_UIDS);
  const admins = configuredAdmins.length > 0 ? configuredAdmins : holders;
  if (admins.includes(user.uid)) return 'admin_banco';
  if (holders.includes(user.uid)) return 'operador_tesouraria';
  return null;
}
