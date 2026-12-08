/**
 * Código de confirmação da exclusão de conta, enviado por e-mail.
 *
 * - 6 dígitos, válido por 10 minutos, uso único, no máximo 5 tentativas. Errar 5 vezes
 *   invalida o código; é preciso pedir outro.
 * - Um pedido novo só depois de 60 segundos.
 * - Guardado como hash (`account_deletion_codes/{uid}`), nunca o código puro.
 * - Gravado só pelo servidor (Admin SDK). Sem service account, usa memória.
 */

import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from '@/server/firebase/admin';

export const DELETION_CODE_TTL_MS = 10 * 60_000;
export const DELETION_CODE_COOLDOWN_MS = 60_000;
export const DELETION_CODE_MAX_ATTEMPTS = 5;

export interface StoredDeletionCode {
  readonly codeHash: string;
  readonly expiresAtMs: number;
  readonly sentAtMs: number;
  readonly attempts: number;
}

export type CodeVerification = 'valid' | 'invalid' | 'expired' | 'missing' | 'locked';

export interface DeletionCodeStore {
  get(uid: string): Promise<StoredDeletionCode | null>;
  put(uid: string, value: StoredDeletionCode): Promise<void>;
  remove(uid: string): Promise<void>;
}

export function generateDeletionCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashDeletionCode(uid: string, code: string): string {
  return createHash('sha256').update(`nexo-account-deletion:${uid}:${code}`).digest('hex');
}

export function isDeletionCodeFormat(value: unknown): value is string {
  return typeof value === 'string' && /^\d{6}$/.test(value);
}

/** Cria e guarda um código novo, ou `null` se o último foi pedido há menos de 60 s. */
export async function issueDeletionCode(
  uid: string,
  store: DeletionCodeStore,
  now: Date = new Date(),
  generate: () => string = generateDeletionCode,
): Promise<string | null> {
  const current = await store.get(uid);
  if (current && now.getTime() - current.sentAtMs < DELETION_CODE_COOLDOWN_MS) return null;
  const code = generate();
  await store.put(uid, {
    codeHash: hashDeletionCode(uid, code),
    expiresAtMs: now.getTime() + DELETION_CODE_TTL_MS,
    sentAtMs: now.getTime(),
    attempts: 0,
  });
  return code;
}

/** Confere o código. Cada erro conta uma tentativa; o acerto consome o código (uso único). */
export async function verifyDeletionCode(
  uid: string,
  code: string,
  store: DeletionCodeStore,
  now: Date = new Date(),
): Promise<CodeVerification> {
  const current = await store.get(uid);
  if (!current) return 'missing';
  if (current.attempts >= DELETION_CODE_MAX_ATTEMPTS) return 'locked';
  if (now.getTime() > current.expiresAtMs) return 'expired';

  const expected = Buffer.from(current.codeHash, 'hex');
  const received = Buffer.from(hashDeletionCode(uid, code), 'hex');
  if (expected.length === received.length && timingSafeEqual(expected, received)) {
    await store.remove(uid);
    return 'valid';
  }

  await store.put(uid, { ...current, attempts: current.attempts + 1 });
  return current.attempts + 1 >= DELETION_CODE_MAX_ATTEMPTS ? 'locked' : 'invalid';
}

export const DELETION_CODES_COLLECTION = 'account_deletion_codes';

export class FirestoreDeletionCodeStore implements DeletionCodeStore {
  constructor(private readonly db: Firestore) {}

  private ref(uid: string) {
    return this.db.collection(DELETION_CODES_COLLECTION).doc(uid);
  }

  async get(uid: string): Promise<StoredDeletionCode | null> {
    const snap = await this.ref(uid).get();
    if (!snap.exists) return null;
    const data = snap.data() ?? {};
    if (
      typeof data.codeHash !== 'string' ||
      typeof data.expiresAtMs !== 'number' ||
      typeof data.sentAtMs !== 'number' ||
      typeof data.attempts !== 'number'
    ) {
      return null;
    }
    return {
      codeHash: data.codeHash,
      expiresAtMs: data.expiresAtMs,
      sentAtMs: data.sentAtMs,
      attempts: data.attempts,
    };
  }

  async put(uid: string, value: StoredDeletionCode): Promise<void> {
    await this.ref(uid).set(value);
  }

  async remove(uid: string): Promise<void> {
    await this.ref(uid).delete();
  }
}

export class MemoryDeletionCodeStore implements DeletionCodeStore {
  private readonly data = new Map<string, StoredDeletionCode>();

  async get(uid: string): Promise<StoredDeletionCode | null> {
    return this.data.get(uid) ?? null;
  }

  async put(uid: string, value: StoredDeletionCode): Promise<void> {
    this.data.set(uid, value);
  }

  async remove(uid: string): Promise<void> {
    this.data.delete(uid);
  }
}

let memoryStore: MemoryDeletionCodeStore | null = null;

export function getDeletionCodeStore(): DeletionCodeStore {
  const db = getAdminFirestore();
  if (db) return new FirestoreDeletionCodeStore(db);
  memoryStore ??= new MemoryDeletionCodeStore();
  return memoryStore;
}
