/**
 * Livro de reservas das saídas de dinheiro.
 *
 * Duas garantias, válidas entre todas as instâncias do servidor quando o
 * Firestore com service account está disponível:
 *
 * 1. Idempotência: cada `(uid, chave)` só passa uma vez. O documento
 *    `outflow_idempotency/{uid}_{chave}` é criado com `create()`, que falha se ele
 *    já existir. Isso é atômico no Firestore.
 * 2. Limite diário: `outflow_daily/{AAAA-MM-DD}` guarda `reservedCents`, a soma do
 *    que já foi autorizado hoje. Dentro de uma transação, o total considerado é o
 *    maior entre o que o Asaas informa e o que já está reservado, a política
 *    decide, e só então a reserva aumenta. Duas instâncias não conseguem usar o
 *    mesmo saldo de limite.
 *
 * Sem service account, `MemoryOutflowLedger` mantém o comportamento anterior
 * (proteção só dentro do processo).
 */

import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from '@/server/firebase/admin';
import { transferDedupeRegistry } from '@/server/pix/transfer-guard';
import type { TransferDecision } from '@/server/pix/transfer-policy';

/** Recebe o total do dia já considerado e devolve a decisão da política. */
export type DailyDecider = (spentTodayCents: number | null) => TransferDecision;

export interface OutflowLedger {
  readonly kind: 'firestore' | 'memory';
  /** `false` quando o mesmo pedido já foi recebido. */
  reserveIdempotency(uid: string, key: string): Promise<boolean>;
  releaseIdempotency(uid: string, key: string): Promise<void>;
  /** Decide e, se autorizado, reserva o valor no total do dia, de forma atômica. */
  reserveDaily(
    dateIso: string,
    gatewaySpentCents: number | null,
    decide: DailyDecider,
  ): Promise<TransferDecision>;
  /** Devolve a reserva quando há certeza de que nada saiu. */
  releaseDaily(dateIso: string, amountCents: number): Promise<void>;
}

export class MemoryOutflowLedger implements OutflowLedger {
  public readonly kind = 'memory' as const;

  public async reserveIdempotency(uid: string, key: string): Promise<boolean> {
    return transferDedupeRegistry.reserve(uid, key);
  }

  public async releaseIdempotency(uid: string, key: string): Promise<void> {
    transferDedupeRegistry.release(uid, key);
  }

  public async reserveDaily(
    _dateIso: string,
    gatewaySpentCents: number | null,
    decide: DailyDecider,
  ): Promise<TransferDecision> {
    return decide(gatewaySpentCents);
  }

  public async releaseDaily(): Promise<void> {
    // Sem reserva em memória: o total vem só do gateway.
  }
}

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const FIRESTORE_ALREADY_EXISTS = 6;

function isAlreadyExists(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === FIRESTORE_ALREADY_EXISTS || code === 'already-exists' || code === 'ALREADY_EXISTS';
}

/** Monta o ID do documento sem caracteres que o Firestore recusa. */
export function idempotencyDocId(uid: string, key: string): string {
  return `${uid}_${key}`.replace(/[^A-Za-z0-9_-]/g, '');
}

export class FirestoreOutflowLedger implements OutflowLedger {
  public readonly kind = 'firestore' as const;

  public constructor(
    private readonly _db: Firestore,
    private readonly _now: () => Date = () => new Date(),
  ) {}

  public async reserveIdempotency(uid: string, key: string): Promise<boolean> {
    const now = this._now();
    try {
      await this._db
        .collection('outflow_idempotency')
        .doc(idempotencyDocId(uid, key))
        .create({
          uid,
          createdAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
        });
      return true;
    } catch (error) {
      if (isAlreadyExists(error)) return false;
      throw error;
    }
  }

  public async releaseIdempotency(uid: string, key: string): Promise<void> {
    await this._db.collection('outflow_idempotency').doc(idempotencyDocId(uid, key)).delete();
  }

  public async reserveDaily(
    dateIso: string,
    gatewaySpentCents: number | null,
    decide: DailyDecider,
  ): Promise<TransferDecision> {
    const ref = this._db.collection('outflow_daily').doc(dateIso);
    return this._db.runTransaction(async (tx) => {
      const snapshot = await tx.get(ref);
      const stored = snapshot.exists ? Number(snapshot.get('reservedCents')) : 0;
      const reservedCents = Number.isFinite(stored) && stored > 0 ? stored : 0;
      const effective = gatewaySpentCents === null ? null : Math.max(gatewaySpentCents, reservedCents);
      const decision = decide(effective);
      if (decision.allowed) {
        tx.set(
          ref,
          {
            reservedCents: reservedCents + decision.amountCents,
            updatedAt: this._now().toISOString(),
          },
          { merge: true },
        );
      }
      return decision;
    });
  }

  public async releaseDaily(dateIso: string, amountCents: number): Promise<void> {
    await this._db
      .collection('outflow_daily')
      .doc(dateIso)
      .set(
        { reservedCents: FieldValue.increment(-amountCents), updatedAt: this._now().toISOString() },
        { merge: true },
      );
  }
}

const memoryLedger = new MemoryOutflowLedger();

export function getOutflowLedger(): OutflowLedger {
  const db = getAdminFirestore();
  return db ? new FirestoreOutflowLedger(db) : memoryLedger;
}
