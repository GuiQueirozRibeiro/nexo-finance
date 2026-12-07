/**
 * Leitura do snapshot financeiro do usuário (`users/{uid}/finance/snapshot`) no servidor.
 *
 * A leitura usa a API REST do Firestore com o ID Token do próprio usuário, então
 * valem as mesmas regras de segurança do cliente: cada um só enxerga o que é seu,
 * e o BFF não precisa de service account para isso.
 */

import { BankAccountModel, LEGACY_SYNTHETIC_IDS, TransactionModel } from '@/data';
import type { BankAccount, Transaction } from '@/domain';
import { isPlainRecord } from '@/core';
import type { AuthenticatedUser } from '@/server/auth/firebase-token-verifier';

export interface SnapshotCreditCard {
  readonly id: string;
  readonly cardName: string;
  readonly institution: string;
  readonly lastFourDigits: string;
  readonly brand: string;
  readonly usedAmount: number;
  readonly totalLimit: number;
  readonly closingDay: number;
  readonly dueDay: number;
  readonly invoiceStatus: 'OPEN' | 'CLOSED' | 'PAID';
}

export interface UserFinanceData {
  readonly accounts: readonly BankAccount[];
  readonly transactions: readonly Transaction[];
  readonly updatedAtIso: string | null;
  /** Cartões cadastrados no portal. Ausente em dados antigos. */
  readonly creditCards?: readonly SnapshotCreditCard[];
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Cartões do snapshot (`CreditCardAccount.toProps()`), sem os de demonstração. */
export function parseSnapshotCreditCards(raw: unknown): SnapshotCreditCard[] {
  if (!Array.isArray(raw)) return [];
  const cards: SnapshotCreditCard[] = [];
  for (const item of raw) {
    if (!isPlainRecord(item) || typeof item.id !== 'string' || LEGACY_SYNTHETIC_IDS.has(item.id)) {
      continue;
    }
    const limits = Array.isArray(item.limits) ? item.limits : [];
    const day = (value: unknown) => Math.min(31, Math.max(1, Math.round(finiteOr(value, 1))));
    const digits = typeof item.lastFourDigits === 'string' ? item.lastFourDigits.replace(/\D/g, '').slice(-4) : '';
    cards.push({
      id: item.id,
      cardName: typeof item.cardName === 'string' && item.cardName.trim() ? item.cardName.trim() : 'Cartão',
      institution: typeof item.institution === 'string' ? item.institution : '',
      lastFourDigits: digits,
      brand: typeof item.brand === 'string' ? item.brand : '',
      usedAmount: Math.max(0, finiteOr(limits[0], 0)),
      totalLimit: Math.max(0, finiteOr(limits[1], 0)),
      closingDay: day(item.closingDay),
      dueDay: day(item.dueDay),
      invoiceStatus:
        item.invoiceStatus === 'CLOSED' || item.invoiceStatus === 'PAID' ? item.invoiceStatus : 'OPEN',
    });
  }
  return cards;
}

export type SnapshotResult =
  | { readonly ok: true; readonly data: UserFinanceData }
  | { readonly ok: false; readonly status: number; readonly error: string };

/**
 * Converte o formato tipado do Firestore REST (`stringValue`, `mapValue`...) em JSON comum.
 */
export function decodeFirestoreValue(value: unknown): unknown {
  if (!isPlainRecord(value)) return null;

  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('integerValue' in value) return Number(value.integerValue);
  if ('timestampValue' in value) return value.timestampValue;
  if ('nullValue' in value) return null;

  if ('arrayValue' in value) {
    const inner = value.arrayValue;
    const items =
      isPlainRecord(inner) && Array.isArray(inner.values) ? inner.values : [];
    return items.map((item) => decodeFirestoreValue(item));
  }

  if ('mapValue' in value) {
    const inner = value.mapValue;
    return decodeFirestoreFields(isPlainRecord(inner) ? inner.fields : null);
  }

  return null;
}

export function decodeFirestoreFields(fields: unknown): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (!isPlainRecord(fields)) return result;
  for (const [key, raw] of Object.entries(fields)) {
    result[key] = decodeFirestoreValue(raw);
  }
  return result;
}

/** Monta as entidades de domínio a partir do documento já decodificado. */
export function parseFinanceSnapshot(doc: Record<string, unknown>): UserFinanceData {
  const rawAccounts = Array.isArray(doc.accounts) ? doc.accounts : [];
  const rawTransactions = Array.isArray(doc.transactions) ? doc.transactions : [];

  const accounts: BankAccount[] = [];
  for (const raw of rawAccounts) {
    const parsed = BankAccountModel.fromUnknown(raw);
    if (parsed.isRight()) accounts.push(parsed.value);
  }

  const transactions: Transaction[] = [];
  for (const raw of rawTransactions) {
    const parsed = TransactionModel.fromUnknown(raw);
    if (parsed.isRight()) transactions.push(parsed.value);
  }

  return {
    accounts,
    transactions,
    updatedAtIso: typeof doc.updatedAtIso === 'string' ? doc.updatedAtIso : null,
    creditCards: parseSnapshotCreditCards(doc.creditCards),
  };
}

export async function loadUserFinanceData(
  user: AuthenticatedUser,
): Promise<SnapshotResult> {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ?? '';
  if (!projectId) {
    return { ok: false, status: 503, error: 'Projeto Firebase não configurado.' };
  }

  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/(default)/documents/users/${encodeURIComponent(user.uid)}/finance/snapshot`;

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${user.idToken}` },
      cache: 'no-store',
    });

    // Usuário novo, sem nenhuma conta conectada ainda: não é erro.
    if (res.status === 404) {
      return {
        ok: true,
        data: { accounts: [], transactions: [], updatedAtIso: null, creditCards: [] },
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status === 403 ? 403 : 502,
        error: 'Não foi possível ler seus dados financeiros.',
      };
    }

    const body: unknown = await res.json();
    const fields = isPlainRecord(body) ? body.fields : null;
    return { ok: true, data: parseFinanceSnapshot(decodeFirestoreFields(fields)) };
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'Falha de rede ao ler seus dados financeiros.',
    };
  }
}
