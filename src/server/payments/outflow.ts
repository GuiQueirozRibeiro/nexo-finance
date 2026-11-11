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
  runExclusive,
  transferDedupeRegistry,
} from '@/server/pix/transfer-guard';
import {
  evaluateTransfer,
  getSaoPauloDateIso,
  loadTransferLimitConfig,
  resolveLimitsForMoment,
} from '@/server/pix/transfer-policy';

export type OutflowResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly status: number; readonly error: string };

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
): Promise<OutflowResult<T>> {
  const { user, asaas, idempotencyKey } = request;

  return runExclusive(async (): Promise<OutflowResult<T>> => {
    if (!transferDedupeRegistry.reserve(user.uid, idempotencyKey)) {
      return {
        ok: false,
        status: 409,
        error: 'Este pedido já foi recebido. Confira o extrato antes de tentar de novo.',
      };
    }

    const amount = await request.resolveAmountBrl();
    if (!amount.ok) {
      transferDedupeRegistry.release(user.uid, idempotencyKey);
      return amount;
    }

    const now = new Date();
    const limits = resolveLimitsForMoment(now, loadTransferLimitConfig(process.env));
    const spentTodayCents = await sumOutflowOnDateCents(asaas, getSaoPauloDateIso(now));

    const decision = evaluateTransfer({
      amountBrl: amount.value,
      spentTodayCents,
      user: { uid: user.uid, isAnonymous: user.isAnonymous },
      allowedUids: parseUidList(process.env.NEXO_TRANSFER_ALLOWED_UIDS),
      limits,
    });
    if (!decision.allowed) {
      transferDedupeRegistry.release(user.uid, idempotencyKey);
      return { ok: false, status: decision.status, error: decision.reason };
    }

    const sent = await request.send(decision.amountCents);
    if (!sent.ok) {
      // 502 = a resposta do gateway não chegou e o estado é desconhecido: a chave
      // segue reservada para impedir um segundo envio do mesmo pedido.
      if (sent.status !== 502) {
        transferDedupeRegistry.release(user.uid, idempotencyKey);
      }
      return { ok: false, status: sent.status, error: sent.error };
    }
    return { ok: true, value: sent.value };
  });
}
