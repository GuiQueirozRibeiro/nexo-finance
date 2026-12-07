import { describe, expect, it } from 'vitest';
import { resolveConsoleRole } from '@/server/console/console-role';

const user = (uid: string, isAnonymous = false) => ({ uid, isAnonymous });

describe('papel do console', () => {
  const env = { NEXO_ADMIN_UIDS: 'admin1', NEXO_TRANSFER_ALLOWED_UIDS: 'admin1, titular2' };

  it('admin, titular e desconhecido', () => {
    expect(resolveConsoleRole(user('admin1'), env)).toBe('admin_banco');
    expect(resolveConsoleRole(user('titular2'), env)).toBe('operador_tesouraria');
    expect(resolveConsoleRole(user('qualquer'), env)).toBeNull();
  });

  it('anônimo nunca tem papel, mesmo listado', () => {
    expect(resolveConsoleRole(user('admin1', true), env)).toBeNull();
  });

  it('sem NEXO_ADMIN_UIDS, titulares viram admin; sem listas, ninguém entra', () => {
    expect(resolveConsoleRole(user('titular2'), { NEXO_TRANSFER_ALLOWED_UIDS: 'titular2' })).toBe('admin_banco');
    expect(resolveConsoleRole(user('x'), {})).toBeNull();
  });
});
