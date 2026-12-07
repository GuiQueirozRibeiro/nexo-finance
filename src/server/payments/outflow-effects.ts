/**
 * Efeitos depois de uma saída de dinheiro: auditoria e e-mail.
 *
 * As rotas chamam `reportOutflow` dentro de `after()` do Next, então a resposta
 * ao usuário não espera o Firestore nem o Resend. Nada aqui lança erro.
 *
 * - Sucesso: `audit_logs` + comprovante por e-mail.
 * - Recusa pela política de limites: `audit_logs` + alerta de segurança por e-mail
 *   (o alerta não pode ser desligado; o comprovante pode, em /portal/configuracoes).
 * - Outras recusas (valor inválido, gateway fora): só `audit_logs`.
 */

import {
  type AuditAction,
  type AuditEventInput,
  type AuditSink,
  readRequestContext,
  recordAudit,
} from '@/server/audit/audit-log';
import type { AuthenticatedUser } from '@/server/auth/firebase-token-verifier';
import {
  type EmailServiceDeps,
  defaultEmailDeps,
  sendTransactionalEmail,
} from '@/server/email/email-service';
import { renderPixReceipt, renderSecurityAlert } from '@/server/email/email-templates';
import type { OutflowFailure, OutflowSuccess } from '@/server/payments/outflow';
import { type PreferencesStore, getPreferencesStore } from '@/server/preferences/preferences-store';

/**
 * Chave de idempotência do pedido: o cabeçalho `X-Idempotency-Key` tem
 * prioridade (padrão do console Angular); o campo `idempotencyKey` do corpo
 * continua aceito (padrão do app mobile).
 */
export function readIdempotencyKey(request: Request, body: Record<string, unknown>): unknown {
  const header = request.headers.get('x-idempotency-key');
  return header && header.trim() ? header.trim() : body.idempotencyKey;
}

export type OutflowKind = 'pix_transfer' | 'pix_qr' | 'bill';

const SUCCESS_ACTION: Record<OutflowKind, AuditAction> = {
  pix_transfer: 'pix.transfer.sent',
  pix_qr: 'pix.qr.paid',
  bill: 'bill.paid',
};

const REFUSED_ACTION: Record<OutflowKind, AuditAction> = {
  pix_transfer: 'pix.transfer.refused',
  pix_qr: 'payment.refused',
  bill: 'payment.refused',
};

export interface OutflowReport {
  readonly request: Request;
  readonly user: AuthenticatedUser;
  readonly kind: OutflowKind;
  readonly result: OutflowSuccess<unknown> | OutflowFailure;
  /** Texto mostrado no comprovante (já mascarado quando for chave PIX). */
  readonly counterpartLabel: string;
  readonly transferId?: string | null;
  readonly endToEndId?: string | null;
}

export interface OutflowEffectDeps {
  readonly auditSink?: AuditSink;
  readonly email?: EmailServiceDeps;
  readonly now?: () => Date;
  readonly preferences?: PreferencesStore;
}

export async function reportOutflow(
  report: OutflowReport,
  deps: OutflowEffectDeps = {},
): Promise<void> {
  const now = deps.now?.() ?? new Date();
  const context = readRequestContext(report.request);
  const { result, user, kind } = report;

  const audit: AuditEventInput = result.ok
    ? {
        ...context,
        action: SUCCESS_ACTION[kind],
        outcome: 'success',
        uid: user.uid,
        metadata: { amountCents: result.amountCents, transferId: report.transferId ?? '' },
      }
    : {
        ...context,
        action: REFUSED_ACTION[kind],
        outcome: result.status >= 500 ? 'error' : 'refused',
        uid: user.uid,
        metadata: {
          status: result.status,
          reason: result.error,
          byPolicy: result.refusedByPolicy === true,
        },
      };
  await recordAudit(audit, deps.auditSink);

  if (!user.email) return;
  const emailDeps = deps.email ?? defaultEmailDeps();

  if (result.ok) {
    // Comprovante respeita a preferência; se ela não puder ser lida, envia.
    const wantsReceipt = await (deps.preferences ?? getPreferencesStore())
      .get(user.uid)
      .then((p) => p.emailReceipts)
      .catch(() => true);
    if (!wantsReceipt) return;
    await sendTransactionalEmail(
      {
        kind: 'pix_receipt_sent',
        to: user.email,
        uid: user.uid,
        correlationId: context.correlationId,
        email: renderPixReceipt({
          direction: 'sent',
          amountCents: result.amountCents,
          counterpartLabel: report.counterpartLabel,
          transferId: report.transferId ?? 'indisponível',
          endToEndId: report.endToEndId ?? null,
          occurredAt: now,
        }),
      },
      emailDeps,
    );
    return;
  }

  if (result.refusedByPolicy) {
    await sendTransactionalEmail(
      {
        kind: 'security_alert',
        to: user.email,
        uid: user.uid,
        correlationId: context.correlationId,
        email: renderSecurityAlert({
          reason: result.error,
          attemptedAmountCents:
            typeof result.attemptedAmountBrl === 'number'
              ? Math.round(result.attemptedAmountBrl * 100)
              : null,
          occurredAt: now,
        }),
      },
      emailDeps,
    );
  }
}
