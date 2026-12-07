import { afterEach, describe, expect, it, vi } from 'vitest';
import { safePortalPath } from '../config/deployment';
import { FirebaseClientManager } from '../firebase/firebase-client';
import { FinanceLocalDataSourceImpl } from '../../data/datasources/finance-local.datasource';

describe('safePortalPath (retorno do login)', () => {
  it('aceita abas internas do portal', () => {
    expect(safePortalPath('/portal/extrato')).toBe('/portal/extrato');
    expect(safePortalPath('/portal/contas/abc-123')).toBe('/portal/contas/abc-123');
  });

  it('recusa destinos externos ou estranhos', () => {
    for (const raw of ['https://evil.com', '//evil.com', '/portalx', '/portal/../admin', '/portal?x=1', null, undefined]) {
      expect(safePortalPath(raw)).toBe('/portal');
    }
  });
});

describe('syncFromFirestore', () => {
  const store = new Map<string, string>();
  const fakeWindow = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  };

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    store.clear();
  });

  it('falha de leitura na nuvem não zera nem sobrescreve os dados', async () => {
    vi.stubGlobal('window', fakeWindow);
    store.set('nexo_finance_transactions_v3', '[{"id":"t1"}]');
    vi.spyOn(FirebaseClientManager, 'loadUserSnapshotFromFirestore').mockResolvedValue({ status: 'error' });
    const save = vi.spyOn(FirebaseClientManager, 'saveFullSnapshotToFirestore').mockResolvedValue(undefined as never);

    const synced = await new FinanceLocalDataSourceImpl().syncFromFirestore();

    expect(synced).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(store.get('nexo_finance_transactions_v3')).toBe('[{"id":"t1"}]');
  });

  it('primeiro login (documento ausente) começa zerado', async () => {
    vi.stubGlobal('window', fakeWindow);
    vi.spyOn(FirebaseClientManager, 'loadUserSnapshotFromFirestore').mockResolvedValue({ status: 'missing' });
    vi.spyOn(FirebaseClientManager, 'saveFullSnapshotToFirestore').mockResolvedValue(undefined as never);

    const synced = await new FinanceLocalDataSourceImpl().syncFromFirestore();

    expect(synced).toBe(true);
    expect(store.get('nexo_finance_transactions_v3')).toBe('[]');
  });
});
