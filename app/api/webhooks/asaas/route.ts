/**
 * Route Handler Next.js (/api/webhooks/asaas) — Webhook Oficial Asaas PIX BaaS em Produção.
 *
 * Implementa a arquitetura de 3 travas homologada no ecossistema Exímia Tech (ArenaX):
 * 1. Validação do header `asaas-access-token` contra `ASAAS_WEBHOOK_TOKEN`.
 * 2. Conferência cruzada (Double-Check) do status real na API do Asaas (`/payments/{id}` ou `/transfers/{id}`).
 * 3. Liquidação idempotente via `WebhookReconciliationEngine` para que reenvios do Asaas
 *    (`PAYMENT_CONFIRMED` + `PAYMENT_RECEIVED`) jamais creditem ou debitem duas vezes.
 */

import { NextResponse, after } from 'next/server';
import { hasNumberField, hasStringField, isPlainRecord } from '@/core';
import { globalWebhookEngine } from '@/domain';
import { getAsaasConfig } from '@/server/asaas/asaas-client';
import { authenticateRequest, parseUidList } from '@/server/auth/firebase-token-verifier';
import { PUSH_TEMPLATES, type PushNotification } from '@/server/push/expo-push';
import { notifyUsers } from '@/server/push/notify-users';
import {
  authorizeWebhookSimulation,
  simulationWebhookEngine,
} from '@/server/webhooks/simulation-guard';

/** Alerta para os titulares da conta, ou `null` quando o evento não gera push. */
function pushForSettlement(
  eventName: string,
  outcome: string,
  amountBrl: number,
): PushNotification | null {
  if (outcome === 'ALREADY_PROCESSED') return null;
  if (outcome === 'SETTLED_CREDIT') return PUSH_TEMPLATES.pixReceived(amountBrl);
  if (eventName === 'TRANSFER_DONE') return PUSH_TEMPLATES.pixSent(amountBrl);
  if (eventName === 'TRANSFER_FAILED') return PUSH_TEMPLATES.pixFailed(amountBrl);
  return null;
}

const PAID_ASAAS_STATUSES = new Set([
  'RECEIVED',
  'CONFIRMED',
  'RECEIVED_IN_CASH',
  'DONE',
]);

export async function GET(): Promise<NextResponse> {
  const hasApiKey = Boolean(process.env.ASAAS_API_KEY?.trim());
  const hasWebhookToken = Boolean(process.env.ASAAS_WEBHOOK_TOKEN?.trim());

  return NextResponse.json({
    endpoint: '/api/webhooks/asaas',
    status: 'ONLINE',
    securityLocks: {
      tokenHeaderValidation: hasWebhookToken
        ? 'ENFORCED'
        : 'REJECTING_UNTIL_TOKEN_IS_SET',
      remoteApiDoubleCheck: hasApiKey ? 'ACTIVE' : 'UNAVAILABLE',
      idempotencyEngine: 'ACTIVE',
    },
    processedCount: globalWebhookEngine.getProcessedCount(),
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const expectedToken = process.env.ASAAS_WEBHOOK_TOKEN?.trim();
    const incomingToken = request.headers.get('asaas-access-token')?.trim();
    const wantsSimulation =
      request.headers.get('x-nexo-webhook-simulation') === 'true';

    // A simulação do painel pula as travas abaixo, então só vale para titular
    // autenticado e com a simulação ligada no ambiente.
    let isInternalTest = false;
    if (wantsSimulation) {
      const auth = await authenticateRequest(request);
      if (!auth.ok) {
        return NextResponse.json(
          { ok: false, error: auth.error },
          { status: auth.status },
        );
      }
      const simulation = authorizeWebhookSimulation(auth.user);
      if (!simulation.allowed) {
        return NextResponse.json(
          { ok: false, error: simulation.error },
          { status: simulation.status },
        );
      }
      isInternalTest = true;
    }

    // TRAVA 1: token secreto do webhook. Sem token configurado, o evento real é recusado.
    if (!isInternalTest) {
      if (!expectedToken) {
        return NextResponse.json(
          { ok: false, error: 'Webhook Asaas sem token configurado no servidor.' },
          { status: 503 },
        );
      }
      if (incomingToken !== expectedToken) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Token de webhook Asaas inválido (asaas-access-token).',
          },
          { status: 401 },
        );
      }
    }

    const rawBody: unknown = await request.json();
    const parsedEither = globalWebhookEngine.parseAsaasPayload(rawBody);

    if (parsedEither.isLeft()) {
      return NextResponse.json(
        { ok: false, error: parsedEither.value.message },
        { status: 400 },
      );
    }

    const parsed = parsedEither.value;
    const asaasConfig = getAsaasConfig();
    const asaasApiKey = asaasConfig?.apiKey;
    const asaasBaseUrl = asaasConfig?.baseUrl ?? '';

    let verifiedWithRemoteApi = false;
    let confirmedValueBrl = parsed.rawAmount;

    // TRAVA 2: Double-Check direto na API do Asaas (não confia cegamente apenas no body quando há chave real e não é simulação)
    if (asaasApiKey && !isInternalTest && parsed.isHandled) {
      const endpointPath = parsed.eventName.startsWith('PAYMENT_')
        ? `/payments/${parsed.resourceId}`
        : `/transfers/${parsed.resourceId}`;

      try {
        const verifyRes = await fetch(`${asaasBaseUrl}${endpointPath}`, {
          headers: {
            'Content-Type': 'application/json',
            access_token: asaasApiKey,
          },
        });

        if (verifyRes.ok) {
          const liveJson: unknown = await verifyRes.json();
          if (isPlainRecord(liveJson)) {
            const liveStatus = hasStringField(liveJson, 'status')
              ? liveJson.status
              : '';
            if (
              parsed.eventName !== 'TRANSFER_FAILED' &&
              liveStatus &&
              !PAID_ASAAS_STATUSES.has(liveStatus)
            ) {
              return NextResponse.json({
                received: true,
                ignored: `Status remoto no Asaas (${liveStatus}) ainda não liquidado.`,
              });
            }
            if (hasNumberField(liveJson, 'value') && liveJson.value > 0) {
              confirmedValueBrl = liveJson.value;
            }
            verifiedWithRemoteApi = true;
          }
        }
      } catch (err) {
        console.warn(
          'Aviso na conferência cruzada Asaas Webhook (operando com payload assinado):',
          err,
        );
      }
    }

    // Evento real que mexe em saldo só é liquidado depois de confirmado no Asaas.
    // O 502 faz o Asaas reenviar o evento mais tarde.
    if (!isInternalTest && parsed.isHandled && !verifiedWithRemoteApi) {
      return NextResponse.json(
        { ok: false, error: 'Evento não confirmado na API do Asaas.' },
        { status: 502 },
      );
    }

    // TRAVA 3: Liquidação Idempotente no Motor de Conciliação
    // Simulação e evento real usam motores separados: uma simulação nunca
    // ocupa a chave de idempotência de um pagamento verdadeiro.
    const engine = isInternalTest ? simulationWebhookEngine : globalWebhookEngine;
    const auditRecord = engine.settleAsaasEvent({
      eventName: parsed.eventName,
      resourceId: parsed.resourceId,
      confirmedValueBrl,
      description: parsed.description,
      verifiedWithRemoteApi,
    });

    // Push aos titulares depois da resposta: o Asaas não espera o envio.
    // A chave de idempotência do evento impede push repetido em reenvios.
    const push = pushForSettlement(
      parsed.eventName,
      auditRecord.outcome,
      confirmedValueBrl,
    );
    if (push) {
      const notification = isInternalTest
        ? { ...push, title: `[Teste] ${push.title}` }
        : push;
      const prefix = isInternalTest ? 'SIM' : 'LIVE';
      after(() =>
        notifyUsers(parseUidList(process.env.NEXO_TRANSFER_ALLOWED_UIDS), notification, {
          dedupeKey: `${prefix}:${auditRecord.idempotencyKey}`,
        }),
      );
    }

    return NextResponse.json({
      received: true,
      audit: auditRecord,
    });
  } catch (error: unknown) {
    console.error('Erro no processamento do Webhook Asaas:', error);
    return NextResponse.json(
      { ok: false, error: 'Falha interna ao processar webhook Asaas.' },
      { status: 500 },
    );
  }
}

