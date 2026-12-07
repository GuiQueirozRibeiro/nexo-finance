/**
 * Caixinhas: metas de economia do usuário em `users/{uid}/savings_boxes/{id}`.
 *
 * Uma caixinha não move dinheiro. O valor guardado é informado pelo próprio
 * usuário para acompanhar a meta; o saldo da conta não muda.
 */

import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from '@/server/firebase/admin';

export const MAX_BOXES = 20;
const MAX_AMOUNT_BRL = 10_000_000;
const ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

export interface SavingsBox {
  readonly id: string;
  readonly name: string;
  readonly targetBrl: number;
  readonly savedBrl: number;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
}

export interface SavingsBoxInput {
  readonly id: string | null;
  readonly name: string;
  readonly targetBrl: number;
  readonly savedBrl: number;
}

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

function money(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

export function isSavingsBoxId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

export function parseSavingsBoxInput(raw: unknown): ParseResult<SavingsBoxInput> {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'Payload inválido.' };
  const body = raw as Record<string, unknown>;

  const id = body.id === undefined || body.id === null ? null : body.id;
  if (id !== null && !isSavingsBoxId(id)) return { ok: false, error: 'Caixinha inválida.' };

  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 40) {
    return { ok: false, error: 'O nome precisa ter entre 2 e 40 letras.' };
  }

  const targetBrl = money(body.targetBrl);
  if (targetBrl === null || targetBrl < 1 || targetBrl > MAX_AMOUNT_BRL) {
    return { ok: false, error: 'A meta precisa ficar entre R$ 1,00 e R$ 10 milhões.' };
  }

  const savedBrl = money(body.savedBrl ?? 0);
  if (savedBrl === null || savedBrl < 0 || savedBrl > MAX_AMOUNT_BRL) {
    return { ok: false, error: 'O valor guardado é inválido.' };
  }

  return { ok: true, value: { id, name, targetBrl, savedBrl } };
}

export function parseStoredSavingsBox(id: string, data: unknown): SavingsBox | null {
  if (typeof data !== 'object' || data === null) return null;
  const record = data as Record<string, unknown>;
  const targetBrl = money(record.targetBrl);
  const savedBrl = money(record.savedBrl);
  if (typeof record.name !== 'string' || targetBrl === null || savedBrl === null) return null;
  return {
    id,
    name: record.name,
    targetBrl,
    savedBrl,
    createdAtIso: typeof record.createdAtIso === 'string' ? record.createdAtIso : '',
    updatedAtIso: typeof record.updatedAtIso === 'string' ? record.updatedAtIso : '',
  };
}

export type SaveOutcome =
  | { readonly ok: true; readonly box: SavingsBox }
  | { readonly ok: false; readonly status: 404 | 409; readonly error: string };

export interface SavingsBoxStore {
  readonly kind: 'firestore' | 'memory';
  list(uid: string): Promise<readonly SavingsBox[]>;
  save(uid: string, input: SavingsBoxInput, now?: Date): Promise<SaveOutcome>;
  remove(uid: string, id: string): Promise<void>;
}

function sortBoxes(boxes: SavingsBox[]): SavingsBox[] {
  return boxes.sort((a, b) => a.createdAtIso.localeCompare(b.createdAtIso));
}

export class FirestoreSavingsBoxStore implements SavingsBoxStore {
  readonly kind = 'firestore' as const;
  constructor(private readonly db: Firestore) {}

  private col(uid: string) {
    return this.db.collection('users').doc(uid).collection('savings_boxes');
  }

  async list(uid: string): Promise<readonly SavingsBox[]> {
    const snap = await this.col(uid).get();
    const boxes: SavingsBox[] = [];
    for (const doc of snap.docs) {
      const box = parseStoredSavingsBox(doc.id, doc.data());
      if (box) boxes.push(box);
    }
    return sortBoxes(boxes);
  }

  async save(uid: string, input: SavingsBoxInput, now = new Date()): Promise<SaveOutcome> {
    const col = this.col(uid);
    const iso = now.toISOString();
    return this.db.runTransaction(async (tx) => {
      if (input.id) {
        const ref = col.doc(input.id);
        const snap = await tx.get(ref);
        if (!snap.exists) return { ok: false, status: 404, error: 'Caixinha não encontrada.' };
        const createdAtIso = String(snap.get('createdAtIso') ?? iso);
        const box: SavingsBox = { ...input, id: input.id, createdAtIso, updatedAtIso: iso };
        tx.set(ref, { name: box.name, targetBrl: box.targetBrl, savedBrl: box.savedBrl, createdAtIso, updatedAtIso: iso });
        return { ok: true, box };
      }
      const existing = await tx.get(col.limit(MAX_BOXES));
      if (existing.size >= MAX_BOXES) {
        return { ok: false, status: 409, error: `Você já tem ${MAX_BOXES} caixinhas.` };
      }
      const id = randomUUID();
      const box: SavingsBox = { ...input, id, createdAtIso: iso, updatedAtIso: iso };
      tx.set(col.doc(id), { name: box.name, targetBrl: box.targetBrl, savedBrl: box.savedBrl, createdAtIso: iso, updatedAtIso: iso });
      return { ok: true, box };
    });
  }

  async remove(uid: string, id: string): Promise<void> {
    await this.col(uid).doc(id).delete();
  }
}

export class MemorySavingsBoxStore implements SavingsBoxStore {
  readonly kind = 'memory' as const;
  private readonly data = new Map<string, Map<string, SavingsBox>>();

  private boxes(uid: string): Map<string, SavingsBox> {
    const boxes = this.data.get(uid) ?? new Map<string, SavingsBox>();
    this.data.set(uid, boxes);
    return boxes;
  }

  async list(uid: string): Promise<readonly SavingsBox[]> {
    return sortBoxes([...this.boxes(uid).values()]);
  }

  async save(uid: string, input: SavingsBoxInput, now = new Date()): Promise<SaveOutcome> {
    const boxes = this.boxes(uid);
    const iso = now.toISOString();
    if (input.id) {
      const current = boxes.get(input.id);
      if (!current) return { ok: false, status: 404, error: 'Caixinha não encontrada.' };
      const box: SavingsBox = { ...current, ...input, id: input.id, updatedAtIso: iso };
      boxes.set(box.id, box);
      return { ok: true, box };
    }
    if (boxes.size >= MAX_BOXES) {
      return { ok: false, status: 409, error: `Você já tem ${MAX_BOXES} caixinhas.` };
    }
    const id = randomUUID();
    const box: SavingsBox = { ...input, id, createdAtIso: iso, updatedAtIso: iso };
    boxes.set(id, box);
    return { ok: true, box };
  }

  async remove(uid: string, id: string): Promise<void> {
    this.boxes(uid).delete(id);
  }
}

let memoryStore: MemorySavingsBoxStore | null = null;

export function getSavingsBoxStore(): SavingsBoxStore {
  const db = getAdminFirestore();
  if (db) return new FirestoreSavingsBoxStore(db);
  memoryStore ??= new MemorySavingsBoxStore();
  return memoryStore;
}
