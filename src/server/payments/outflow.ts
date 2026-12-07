/**
 * Autorização única para toda saída de dinheiro (transferência PIX, pagamento de
 * QR Code e pagamento de boleto).
 *
 * Qualquer rota que mande dinheiro para fora passa por `authorizeAndSend`, que:
 * 1. enfileira o pedido, para que a leitura do total do dia e o envio aconteçam
 *    sem outro pedido no meio;
 * 2. recusa a repetição do mesmo pedido (chave de idempotência);
 * 3. aplica os limites do momento sobre o total de saídas do dia, somando as três
 *    origens no Asaas;
 * 4. só então chama o envio.
 *
 * A idempotência e a reserva do total do dia passam pelo `OutflowLedger`:
 * Firestore com service account (vale entre instâncias) ou memória do processo.
 * Se o livro não responder, a saída é recusada (falha fechada).
 */

import {
  type AsaasConfig,
  type AsaasResult,
  sumOutflowOnDateCents,
} from '@/server/asaas/asaas-client';
import {
  type AuthenticatedUser,
  parseUidList,
} from '@/server/auth/firebase-token-verifier';
import {
  type OutflowLedger,
  getOutflowLedger,
} from '@/server/payments/outflow-ledger';
import { runExclusive } from '@/server/pix/transfer-guard';
import {
  type TransferDecision,
  type TransferLimits,
  evaluateTransfer,
  getSaoPauloDateIso,
} from '@/server/pix/transfer-policy';
import { resolveEffectiveLimits } from '@/server/preferences/effective-limits';
import { type PreferencesStore, getPreferencesStore } from '@/server/preferences/preferences-store';

export type OutflowResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly status: number; readonly error: string };

export interface OutflowSuccess<T> {
  readonly ok: true;
  readonly value: T;
  /** Valor efetivamente autorizado e enviado, em centavos. */
  readonly amountCents: number;
}

export interface OutflowFailure {
  readonly ok: false;
  readonly status: number;
  readonly error: string;
  /** `true` quando quem recusou foi a política de limites (vira alerta de segurança). */
  readonly refusedByPolicy?: boolean;
  readonly attemptedAmountBrl?: number;
}

const LEDGER_UNAVAILABLE: OutflowFailure = {
  ok: false,
  status: 503,
  error: 'Não foi possível registrar o pedido com segurança. Tente novamente em instantes.',
};

export interface OutflowRequest<T> {
  readonly user: AuthenticatedUser;
  readonly asaas: AsaasConfig | null;
  readonly idempotencyKey: string;
  /**
   * Chamado dentro da fila. Devolve o valor em reais que vai sair, depois de
   * consultar o que for preciso no gateway (por exemplo, o valor real do boleto).
   */
  readonly resolveAmountBrl: () => Promise<OutflowResult<number>>;
  /** Envia ao gateway. Só é chamado depois de a política autorizar. */
  readonly send: (amountCents: number) => Promise<AsaasResult<T>>;
}

/** Titular: usuário não anônimo listado em `NEXO_TRANSFER_ALLOWED_UIDS`. */
export function isAccountHolder(
  user: Pick<AuthenticatedUser, 'uid' | 'isAnonymous'>,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  if (user.isAnonymous) return false;
  return parseUidList(env.NEXO_TRANSFER_ALLOWED_UIDS).includes(user.uid);
}

export function authorizeAndSend<T>(
  request: OutflowRequest<T>,
  ledger: OutflowLedger = getOutflowLedger(),
  preferences: PreferencesStore = getPreferencesStore(),
): Promise<OutflowSuccess<T> | OutflowFailure> {
  const { user, asaas, idempotencyKey } = request;

  return runExclusive(async (): Promise<OutflowSuccess<T> | OutflowFailure> => {
    let reserved: boolean;
    try {
      reserved = await ledger.reserveIdempotency(user.uid, idempotencyKey);
    } catch {
      return LEDGER_UNAVAILABLE;
    }
    if (!reserved) {
      return {
        ok: false,
        status: 409,
        error: 'Este pedido já foi recebido. Confira o extrato antes de tentar de novo.',
      };
    }

    const releaseKey = () => ledger.releaseIdempotency(user.uid, idempotencyKey).catch(() => undefined);

    const amount = await request.resolveAmountBrl();
    if (!amount.ok) {
      await releaseKey();
      return amount;
    }

    const now = new Date();
    const dateIso = getSaoPauloDateIso(now);
    let limits: TransferLimits;
    try {
      // Teto do servidor reduzido pelo limite que o próprio usuário escolheu.
      limits = (await resolveEffectiveLimits(user.uid, now, preferences)).limits;
    } catch {
      await releaseKey();
      return LEDGER_UNAVAILABLE;
    }
    const gatewaySpentCents = await sumOutflowOnDateCents(asaas, dateIso);

    let decision: TransferDecision;
    try {
      decision = await ledger.reserveDaily(dateIso, gatewaySpentCents, (spentTodayCents) =>
        evaluateTransfer({
          amountBrl: amount.value,
          spentTodayCents,
          user: { uid: user.uid, isAnonymous: user.isAnonymous },
          allowedUids: parseUidList(process.env.NEXO_TRANSFER_ALLOWED_UIDS),
          limits,
        }),
      );
    } catch {
      await releaseKey();
      return LEDGER_UNAVAILABLE;
    }
    if (!decision.allowed) {
      await releaseKey();
      return {
        ok: false,
        status: decision.status,
        error: decision.reason,
        refusedByPolicy: true,
        attemptedAmountBrl: amount.value,
      };
    }

    const sent = await request.send(decision.amountCents);
    if (!sent.ok) {
      // 502 = a resposta do gateway não chegou e o estado é desconhecido: a chave
      // e a reserva do dia ficam como estão para impedir um segundo envio.
      if (sent.status !== 502) {
        await releaseKey();
        await ledger.releaseDaily(dateIso, decision.amountCents).catch(() => undefined);
      }
      return { ok: false, status: sent.status, error: sent.error };
    }
    return { ok: true, value: sent.value, amountCents: decision.amountCents };
  });
}
