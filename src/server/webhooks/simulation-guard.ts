/**
 * Controle da simulação de webhooks usada pelo painel.
 *
 * A simulação pula a conferência de token e a confirmação na API do provedor,
 * então ela só existe quando três condições valem ao mesmo tempo:
 * 1. `NEXO_ALLOW_WEBHOOK_SIMULATION=true` no ambiente (desligada por padrão);
 * 2. usuário autenticado e não anônimo;
 * 3. UID na lista de titulares (`NEXO_TRANSFER_ALLOWED_UIDS`).
 *
 * Eventos simulados são liquidados em um motor separado. Assim uma simulação
 * nunca ocupa a chave de idempotência de um evento real, que continuaria sendo
 * processado normalmente.
 */

import { WebhookReconciliationEngine } from '@/domain';
import {
  type AuthenticatedUser,
  parseUidList,
} from '@/server/auth/firebase-token-verifier';

export const simulationWebhookEngine = new WebhookReconciliationEngine();

export type SimulationDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly status: 403; readonly error: string };

export function authorizeWebhookSimulation(
  user: Pick<AuthenticatedUser, 'uid' | 'isAnonymous'>,
  env: Readonly<Record<string, string | undefined>> = process.env,
): SimulationDecision {
  if (env.NEXO_ALLOW_WEBHOOK_SIMULATION?.trim() !== 'true') {
    return {
      allowed: false,
      status: 403,
      error: 'Simulação de webhook desativada neste ambiente.',
    };
  }
  if (
    user.isAnonymous ||
    !parseUidList(env.NEXO_TRANSFER_ALLOWED_UIDS).includes(user.uid)
  ) {
    return {
      allowed: false,
      status: 403,
      error: 'Esta conta não pode simular webhooks.',
    };
  }
  return { allowed: true };
}
