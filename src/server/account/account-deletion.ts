/**
 * Exclusão de conta pedida pelo próprio usuário (app e portal).
 *
 * Regras:
 * - O pedido traz `confirmation: "EXCLUIR"`.
 * - Conta comum: o app confirma com biometria. Sem biometria, o app pede a
 *   senha e um código por e-mail; quando o código vem, o servidor confere.
 * - Titular (`NEXO_TRANSFER_ALLOWED_UIDS`): opera a conta Asaas da empresa.
 *   Precisa do código por e-mail, saldo zero e nenhuma saída em aberto. Se não,
 *   a resposta manda falar com o suporte.
 *
 * O que é apagado: `users/{uid}` inteiro (tabelas, caixinhas, aparelhos),
 * `user_preferences/{uid}`, o dono em `push_tokens`, as chaves de idempotência
 * e o código de exclusão. Depois, a conta no Firebase Auth.
 *
 * O que fica, pela guarda legal de registros financeiros: `audit_logs` e
 * `email_logs`, com o uid trocado por um pseudônimo e sem IP nem e-mail.
 */

import { createHash } from 'node:crypto';
import type { Firestore, Query } from 'firebase-admin/firestore';
import { NEXO_CONTACT_EMAIL } from '@/core/constants/contact';
import { countPendingOutflows, fetchAsaasBalance, getAsaasConfig } from '@/server/asaas/asaas-client';
import type { AuditEventInput } from '@/server/audit/audit-log';
import type { AuthenticatedUser } from '@/server/auth/firebase-token-verifier';
import { maskEmail } from '@/server/email/email-service';
import {
  DELETION_CODES_COLLECTION,
  DELETION_CODE_TTL_MS,
  type DeletionCodeStore,
  isDeletionCodeFormat,
  issueDeletionCode,
  verifyDeletionCode,
} from './deletion-code';

export const DELETION_CONFIRMATION = 'EXCLUIR';

export type HolderFinances =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'balance' | 'pending' | 'unavailable' };

export type DeletionUser = Pick<AuthenticatedUser, 'uid' | 'email' | 'isAnonymous' | 'issuedAtSec'>;

/** Idade máxima do token na exclusão. O app e o portal renovam o token antes do pedido. */
export const FRESH_TOKEN_MAX_AGE_SEC = 5 * 60;

export function isFreshToken(user: DeletionUser, now: Date = new Date()): boolean {
  if (typeof user.issuedAtSec !== 'number') return false;
  const ageSec = now.getTime() / 1000 - user.issuedAtSec;
  return ageSec <= FRESH_TOKEN_MAX_AGE_SEC && ageSec >= -60;
}

export interface SupportContact {
  readonly email: string;
}

export type DeletionFailure = {
  readonly ok: false;
  readonly status: 401 | 403 | 409 | 422 | 429 | 503;
  readonly error: string;
  readonly reason:
    | 'confirmation'
    | 'stale_token'
    | 'code_required'
    | 'code_invalid'
    | 'code_expired'
    | 'code_locked'
    | 'balance'
    | 'pending'
    | 'unavailable'
    | 'no_email'
    | 'cooldown';
  readonly support?: SupportContact;
};

type AuditRecorder = (input: AuditEventInput) => Promise<void>;
type AuditContext = Pick<AuditEventInput, 'correlationId' | 'origin'>;

/** Pseudônimo estável do uid, usado nos registros que ficam guardados. */
export function pseudonymizeUid(uid: string): string {
  return `excluido_${createHash('sha256').update(`nexo-deleted-user:${uid}`).digest('hex').slice(0, 24)}`;
}

const SUPPORT: SupportContact = { email: NEXO_CONTACT_EMAIL };

const HOLDER_MESSAGES: Record<'balance' | 'pending' | 'unavailable', string> = {
  balance:
    'Ainda há saldo na conta. Transfira ou resgate todo o saldo antes de excluir, ou fale com o suporte.',
  pending:
    'Há pagamentos ou transferências em andamento. Aguarde a conclusão ou o cancelamento, ou fale com o suporte.',
  unavailable:
    'Não foi possível conferir saldo e pendências agora. Tente mais tarde ou fale com o suporte.',
};

function holderRefusal(reason: 'balance' | 'pending' | 'unavailable'): DeletionFailure {
  return {
    ok: false,
    status: reason === 'unavailable' ? 503 : 409,
    error: HOLDER_MESSAGES[reason],
    reason,
    support: SUPPORT,
  };
}

/** Saldo zero e nenhuma saída em aberto na conta Asaas. Falha fechado. */
export async function checkHolderFinances(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<HolderFinances> {
  const config = getAsaasConfig(env);
  if (!config) return { ok: false, reason: 'unavailable' };
  const [balance, pending] = await Promise.all([fetchAsaasBalance(config), countPendingOutflows(config)]);
  if (!balance.ok || pending === null) return { ok: false, reason: 'unavailable' };
  if (balance.value > 0) return { ok: false, reason: 'balance' };
  if (pending > 0) return { ok: false, reason: 'pending' };
  return { ok: true };
}

// ----------------------------------------------------------------------------
// Pedido do código por e-mail
// ----------------------------------------------------------------------------

export interface RequestCodeDeps {
  readonly isHolder: (user: DeletionUser) => boolean;
  readonly holderFinances: () => Promise<HolderFinances>;
  readonly codes: DeletionCodeStore;
  readonly sendCode: (to: string, code: string, expiresInMinutes: number) => Promise<boolean>;
  readonly audit: AuditRecorder;
  readonly context: AuditContext;
  readonly now?: Date;
}

export type RequestCodeResult =
  | { readonly ok: true; readonly emailMasked: string; readonly expiresInMinutes: number }
  | DeletionFailure;

export async function requestDeletionCode(
  user: DeletionUser,
  deps: RequestCodeDeps,
): Promise<RequestCodeResult> {
  if (user.isAnonymous || !user.email) {
    return {
      ok: false,
      status: 422,
      error: 'Esta conta não tem e-mail para receber o código.',
      reason: 'no_email',
    };
  }

  if (deps.isHolder(user)) {
    const finances = await deps.holderFinances();
    if (!finances.ok) return holderRefusal(finances.reason);
  }

  const code = await issueDeletionCode(user.uid, deps.codes, deps.now);
  if (!code) {
    return {
      ok: false,
      status: 429,
      error: 'Um código acabou de ser enviado. Aguarde 1 minuto para pedir outro.',
      reason: 'cooldown',
    };
  }

  const minutes = Math.round(DELETION_CODE_TTL_MS / 60_000);
  const sent = await deps.sendCode(user.email, code, minutes);
  if (!sent) {
    await deps.codes.remove(user.uid);
    return {
      ok: false,
      status: 503,
      error: 'Não foi possível enviar o código agora. Tente mais tarde ou fale com o suporte.',
      reason: 'unavailable',
      support: SUPPORT,
    };
  }

  await deps.audit({
    ...deps.context,
    ip: null,
    action: 'account.deletion_code.sent',
    outcome: 'success',
    uid: user.uid,
  });
  return { ok: true, emailMasked: maskEmail(user.email), expiresInMinutes: minutes };
}

// ----------------------------------------------------------------------------
// Exclusão
// ----------------------------------------------------------------------------

export interface AccountDataPurger {
  /** Apaga os dados pessoais e troca o uid pelo pseudônimo nos registros guardados. */
  purge(uid: string, pseudonym: string): Promise<void>;
}

export interface DeleteAccountDeps {
  readonly isHolder: (user: DeletionUser) => boolean;
  readonly holderFinances: () => Promise<HolderFinances>;
  readonly codes: DeletionCodeStore;
  readonly purger: AccountDataPurger;
  /** Exclui a conta no Firebase Auth; usuário já ausente conta como sucesso. */
  readonly deleteAuthUser: (uid: string) => Promise<void>;
  readonly audit: AuditRecorder;
  readonly context: AuditContext;
  readonly now?: Date;
}

export interface DeleteAccountInput {
  readonly confirmation: unknown;
  readonly code: unknown;
}

export type DeleteAccountResult = { readonly ok: true } | DeletionFailure;

const CODE_ERRORS: Record<'invalid' | 'expired' | 'missing' | 'locked', DeletionFailure> = {
  invalid: { ok: false, status: 403, error: 'Código incorreto.', reason: 'code_invalid' },
  expired: { ok: false, status: 403, error: 'O código expirou. Peça um novo.', reason: 'code_expired' },
  missing: { ok: false, status: 403, error: 'Peça um código antes de confirmar.', reason: 'code_expired' },
  locked: {
    ok: false,
    status: 403,
    error: 'Muitas tentativas com código errado. Peça um novo código.',
    reason: 'code_locked',
  },
};

export function parseDeleteAccountBody(raw: unknown): DeleteAccountInput {
  if (typeof raw !== 'object' || raw === null) return { confirmation: null, code: null };
  const body = raw as Record<string, unknown>;
  return { confirmation: body.confirmation, code: body.code ?? null };
}

export async function deleteAccount(
  user: DeletionUser,
  input: DeleteAccountInput,
  deps: DeleteAccountDeps,
): Promise<DeleteAccountResult> {
  const refuse = async (failure: DeletionFailure): Promise<DeletionFailure> => {
    await deps.audit({
      ...deps.context,
      ip: null,
      action: 'account.deletion.refused',
      outcome: 'refused',
      uid: user.uid,
      metadata: { reason: failure.reason },
    });
    return failure;
  };

  if (input.confirmation !== DELETION_CONFIRMATION) {
    return {
      ok: false,
      status: 422,
      error: `Digite ${DELETION_CONFIRMATION} para confirmar a exclusão.`,
      reason: 'confirmation',
    };
  }

  // Token recente: exige o token de renovação, que só existe no aparelho ou
  // no navegador da pessoa. Um ID token copiado de outro lugar não basta.
  if (!isFreshToken(user, deps.now)) {
    return refuse({
      ok: false,
      status: 401,
      error: 'Sua sessão precisa ser renovada. Tente de novo.',
      reason: 'stale_token',
    });
  }

  const holder = deps.isHolder(user);
  const hasCode = input.code !== null && input.code !== undefined && input.code !== '';

  if (holder && !hasCode) {
    return refuse({
      ok: false,
      status: 403,
      error: 'Esta conta precisa do código enviado por e-mail para ser excluída.',
      reason: 'code_required',
    });
  }

  if (hasCode) {
    if (!isDeletionCodeFormat(input.code)) return refuse(CODE_ERRORS.invalid);
    const verification = await verifyDeletionCode(user.uid, input.code, deps.codes, deps.now);
    if (verification !== 'valid') return refuse(CODE_ERRORS[verification]);
  }

  if (holder) {
    const finances = await deps.holderFinances();
    if (!finances.ok) return refuse(holderRefusal(finances.reason));
  }

  const pseudonym = pseudonymizeUid(user.uid);
  try {
    // Dados primeiro: se a conta do Auth falhar depois, o pedido pode ser repetido.
    await deps.purger.purge(user.uid, pseudonym);
    await deps.deleteAuthUser(user.uid);
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'Não foi possível concluir a exclusão agora. Tente de novo em alguns minutos.',
      reason: 'unavailable',
      support: SUPPORT,
    };
  }

  await deps.audit({
    ...deps.context,
    ip: null,
    action: 'account.deleted',
    outcome: 'success',
    uid: pseudonym,
    metadata: { holder },
  });
  return { ok: true };
}

// ----------------------------------------------------------------------------
// Limpeza no Firestore
// ----------------------------------------------------------------------------

const BATCH_SIZE = 400;

async function deleteMatching(db: Firestore, query: Query): Promise<void> {
  for (;;) {
    const snap = await query.limit(BATCH_SIZE).get();
    if (snap.empty) return;
    const batch = db.batch();
    for (const doc of snap.docs) batch.delete(doc.ref);
    await batch.commit();
    if (snap.size < BATCH_SIZE) return;
  }
}

/** Atualiza em lotes; os documentos atualizados deixam de casar com a consulta. */
async function updateMatching(
  db: Firestore,
  query: Query,
  patch: Readonly<Record<string, unknown>>,
): Promise<void> {
  for (;;) {
    const snap = await query.limit(BATCH_SIZE).get();
    if (snap.empty) return;
    const batch = db.batch();
    for (const doc of snap.docs) batch.update(doc.ref, patch);
    await batch.commit();
    if (snap.size < BATCH_SIZE) return;
  }
}

export class FirestoreAccountDataPurger implements AccountDataPurger {
  constructor(private readonly db: Firestore) {}

  async purge(uid: string, pseudonym: string): Promise<void> {
    const db = this.db;
    await db.recursiveDelete(db.collection('users').doc(uid));
    await db.recursiveDelete(db.collection('user_preferences').doc(uid));
    await deleteMatching(db, db.collection('push_tokens').where('uid', '==', uid));
    await deleteMatching(db, db.collection('outflow_idempotency').where('uid', '==', uid));
    await updateMatching(db, db.collection('audit_logs').where('uid', '==', uid), {
      uid: pseudonym,
      ip: null,
    });
    await updateMatching(db, db.collection('email_logs').where('uid', '==', uid), {
      uid: pseudonym,
      toMasked: 'removido',
    });
    await db.collection(DELETION_CODES_COLLECTION).doc(uid).delete();
  }
}
