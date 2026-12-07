import type { Firestore } from 'firebase-admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FirestoreOutflowLedger,
  MemoryOutflowLedger,
  type OutflowLedger,
  idempotencyDocId,
} from '@/server/payments/outflow-ledger';
import type { TransferDecision } from '@/server/pix/transfer-policy';

vi.mock('@/server/asaas/asaas-client', () => ({
  sumOutflowOnDateCents: vi.fn(async () => 0),
}));

/**
 * Firestore falso, só com o que o livro usa: create (falha se existe), delete,
 * set com merge e transação serializada.
 */
function createFakeFirestore() {
  const docs = new Map<string, Record<string, unknown>>();
  let txChain: Promise<unknown> = Promise.resolve();

  const docRef = (path: string) => ({
    path,
    async create(data: Record<string, unknown>) {
      if (docs.has(path)) throw Object.assign(new Error('exists'), { code: 6 });
      docs.set(path, { ...data });
    },
    async delete() {
      docs.delete(path);
    },
    async set(data: Record<string, unknown>) {
      const current = docs.get(path) ?? {};
      const next: Record<string, unknown> = { ...current };
      for (const [key, value] of Object.entries(data)) {
        // FieldValue.increment do SDK real: aqui basta reconhecer o operando.
        const operand = (value as { operand?: unknown })?.operand;
        next[key] =
          typeof operand === 'number' ? Number(current[key] ?? 0) + operand : value;
      }
      docs.set(path, next);
    },
  });

  const db = {
    collection: (name: string) => ({ doc: (id: string) => docRef(`${name}/${id}`) }),
    runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const tx = {
        async get(ref: { path: string }) {
          const data = docs.get(ref.path);
          return { exists: data !== undefined, get: (field: string) => data?.[field] };
        },
        set(ref: { path: string }, data: Record<string, unknown>) {
          docs.set(ref.path, { ...(docs.get(ref.path) ?? {}), ...data });
        },
      };
      const run = txChain.then(() => fn(tx));
      txChain = run.catch(() => undefined);
      return run;
    },
  };
  return { db: db as unknown as Firestore, docs };
}

const LIMIT_CENTS = 10_000;
const decideWithLimit =
  (amountCents: number) =>
  (spent: number | null): TransferDecision =>
    spent === null
      ? { allowed: false, status: 503, reason: 'sem total' }
      : spent + amountCents > LIMIT_CENTS
        ? { allowed: false, status: 422, reason: 'limite' }
        : { allowed: true, amountCents };

describe('FirestoreOutflowLedger', () => {
  let fake: ReturnType<typeof createFakeFirestore>;
  let ledger: OutflowLedger;

  beforeEach(() => {
    fake = createFakeFirestore();
    ledger = new FirestoreOutflowLedger(fake.db, () => new Date('2026-12-07T12:00:00Z'));
  });

  it('a mesma chave de idempotência só passa uma vez, mesmo em paralelo', async () => {
    const results = await Promise.all([
      ledger.reserveIdempotency('u1', 'chave-abcdef-123456'),
      ledger.reserveIdempotency('u1', 'chave-abcdef-123456'),
    ]);
    expect(results.sort()).toEqual([false, true]);
    await ledger.releaseIdempotency('u1', 'chave-abcdef-123456');
    expect(await ledger.reserveIdempotency('u1', 'chave-abcdef-123456')).toBe(true);
  });

  it('duas instâncias não usam o mesmo saldo de limite (Asaas ainda não registrou nada)', async () => {
    // Cada pedido é de R$ 60 e o limite do dia é R$ 100: só um pode passar.
    const [a, b] = await Promise.all([
      ledger.reserveDaily('2026-12-07', 0, decideWithLimit(6_000)),
      ledger.reserveDaily('2026-12-07', 0, decideWithLimit(6_000)),
    ]);
    expect([a.allowed, b.allowed].sort()).toEqual([false, true]);
    expect(fake.docs.get('outflow_daily/2026-12-07')?.reservedCents).toBe(6_000);
  });

  it('usa o maior entre o total do Asaas e o reservado', async () => {
    await ledger.reserveDaily('2026-12-07', 0, decideWithLimit(3_000));
    const decision = await ledger.reserveDaily('2026-12-07', 8_000, decideWithLimit(3_000));
    expect(decision.allowed).toBe(false);
  });

  it('total do gateway desconhecido continua falhando fechado', async () => {
    const decision = await ledger.reserveDaily('2026-12-07', null, decideWithLimit(100));
    expect(decision).toMatchObject({ allowed: false, status: 503 });
  });

  it('libera a reserva quando nada saiu', async () => {
    await ledger.reserveDaily('2026-12-07', 0, decideWithLimit(6_000));
    await ledger.releaseDaily('2026-12-07', 6_000);
    expect(fake.docs.get('outflow_daily/2026-12-07')?.reservedCents).toBe(0);
    const again = await ledger.reserveDaily('2026-12-07', 0, decideWithLimit(6_000));
    expect(again.allowed).toBe(true);
  });

  it('monta ID de documento sem caracteres inválidos', () => {
    expect(idempotencyDocId('u/1', 'a.b-c')).toBe('u1_ab-c');
  });
});

describe('authorizeAndSend com livro distribuído', () => {
  const user = {
    uid: 'titular',
    email: 'titular@exemplo.com',
    emailVerified: true,
    isAnonymous: false,
    signInProvider: 'password',
    idToken: 'token',
  };

  beforeEach(() => {
    vi.stubEnv('NEXO_TRANSFER_ALLOWED_UIDS', 'titular');
    vi.stubEnv('NEXO_NIGHT_START_HOUR', '0');
    vi.stubEnv('NEXO_NIGHT_END_HOUR', '0');
  });

  it('recusa com 503 se o livro não responde (falha fechada) e não envia', async () => {
    const { authorizeAndSend } = await import('@/server/payments/outflow');
    const send = vi.fn();
    const broken: OutflowLedger = {
      ...new MemoryOutflowLedger(),
      kind: 'firestore',
      reserveIdempotency: async () => {
        throw new Error('firestore fora');
      },
      releaseIdempotency: async () => undefined,
      reserveDaily: async () => ({ allowed: true, amountCents: 1 }),
      releaseDaily: async () => undefined,
    };
    const result = await authorizeAndSend(
      {
        user,
        asaas: null,
        idempotencyKey: 'chave-0001-abcdefgh',
        resolveAmountBrl: async () => ({ ok: true, value: 10 }),
        send,
      },
      broken,
    );
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(send).not.toHaveBeenCalled();
  });

  it('recusa da política marca refusedByPolicy e devolve a reserva da chave', async () => {
    const { authorizeAndSend } = await import('@/server/payments/outflow');
    const fake = createFakeFirestore();
    const ledger = new FirestoreOutflowLedger(fake.db);
    const result = await authorizeAndSend(
      {
        user,
        asaas: null,
        idempotencyKey: 'chave-0002-abcdefgh',
        resolveAmountBrl: async () => ({ ok: true, value: 999_999 }),
        send: vi.fn(),
      },
      ledger,
    );
    expect(result).toMatchObject({ ok: false, status: 422, refusedByPolicy: true });
    expect(fake.docs.has('outflow_idempotency/titular_chave-0002-abcdefgh')).toBe(false);
  });

  it('sucesso devolve o valor enviado em centavos', async () => {
    const { authorizeAndSend } = await import('@/server/payments/outflow');
    const fake = createFakeFirestore();
    const result = await authorizeAndSend(
      {
        user,
        asaas: null,
        idempotencyKey: 'chave-0003-abcdefgh',
        resolveAmountBrl: async () => ({ ok: true, value: 12.5 }),
        send: async () => ({ ok: true, value: { transferId: 't1' } }),
      },
      new FirestoreOutflowLedger(fake.db),
    );
    expect(result).toMatchObject({ ok: true, amountCents: 1250 });
    expect(fake.docs.get('outflow_daily/' + new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()))?.reservedCents).toBe(1250);
  });
});
