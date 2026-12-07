/**
 * Route Handler Next.js (/api/asaas/pix): ponte autenticada para a conta Asaas.
 *
 * Regras desta rota:
 * 1. Toda ação exige ID Token do Firebase válido (`Authorization: Bearer ...`).
 * 2. A conta Asaas é única, então só os titulares listados em
 *    `NEXO_TRANSFER_ALLOWED_UIDS` consultam saldo, cobram ou transferem.
 * 3. Transferências passam por `authorizeAndSend`: fila, chave de idempotência e
 *    limites do servidor sobre o total de saídas do dia.
 * 4. Depois da resposta, `after()` grava `audit_logs` e envia o comprovante ou o
 *    alerta de segurança por e-mail.
 * 5. Nada é simulado: sem chave ou com erro do gateway, a resposta é um erro.
 */

import { type EffectiveLimits, resolveEffectiveLimits } from '@/server/preferences/effective-limits';
import { NextResponse, after } from 'next/server';
import QRCode from 'qrcode';
import { hasNumberField, hasStringField, isPlainRecord } from '@/core';
import {
  createAsaasPixTransfer,
  createAsaasStaticQrCode,
  fetchAsaasBalance,
  getAsaasConfig,
  sumOutflowOnDateCents,
} from '@/server/asaas/asaas-client';
import { authenticateRequest } from '@/server/auth/firebase-token-verifier';
import { maskTail } from '@/server/email/email-templates';
import { authorizeAndSend, isAccountHolder } from '@/server/payments/outflow';
import { readIdempotencyKey, reportOutflow } from '@/server/payments/outflow-effects';
import { isValidIdempotencyKey } from '@/server/pix/transfer-guard';
import {
  getSaoPauloDateIso,
} from '@/server/pix/transfer-policy';

const PIX_KEY_TYPES: readonly string[] = ['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP'];

/** O domínio usa RANDOM para chave aleatória; o Asaas chama de EVP. */
function toAsaasPixKeyType(raw: string): string | null {
  const normalized = raw === 'RANDOM' ? 'EVP' : raw;
  return PIX_KEY_TYPES.includes(normalized) ? normalized : null;
}

function jsonError(error: string, status: number): NextResponse {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) {
    return jsonError(auth.error, auth.status);
  }
  const user = auth.user;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError('Payload inválido.', 400);
  }
  if (!isPlainRecord(rawBody) || !hasStringField(rawBody, 'action')) {
    return jsonError('Payload inválido: informe o campo action.', 400);
  }

  if (!isAccountHolder(user)) {
    return jsonError('Esta conta ainda não está habilitada para movimentação.', 403);
  }

  const asaas = getAsaasConfig();

  if (rawBody.action === 'GET_BALANCE') {
    const balance = await fetchAsaasBalance(asaas);
    if (!balance.ok) {
      return jsonError(balance.error, balance.status);
    }
    return NextResponse.json({ balance: balance.value, provider: 'ASAAS_API' });
  }

  if (rawBody.action === 'GET_LIMITS') {
    const now = new Date();
    let effective: EffectiveLimits;
    try {
      effective = await resolveEffectiveLimits(user.uid, now);
    } catch {
      return jsonError('Não foi possível ler seus limites agora. Tente novamente.', 503);
    }
    const spentTodayCents = await sumOutflowOnDateCents(asaas, getSaoPauloDateIso(now));
    return NextResponse.json({
      perTransferBrl: effective.limits.perTransferCents / 100,
      dailyBrl: effective.limits.dailyCents / 100,
      spentTodayBrl: spentTodayCents === null ? null : spentTodayCents / 100,
      period: effective.period === 'night' ? 'NIGHT' : 'DAY',
    });
  }

  if (rawBody.action === 'CREATE_QR_CODE') {
    if (!hasNumberField(rawBody, 'amount') || rawBody.amount <= 0) {
      return jsonError('Informe um valor maior que zero.', 422);
    }
    const description = hasStringField(rawBody, 'description')
      ? rawBody.description.slice(0, 140)
      : 'Cobrança Nexo Finance';

    const charge = await createAsaasStaticQrCode(asaas, {
      amountCents: Math.round(rawBody.amount * 100),
      description,
    });
    if (!charge.ok) {
      return jsonError(charge.error, charge.status);
    }

    let qrCodeDataUrl = charge.value.encodedImage
      ? `data:image/png;base64,${charge.value.encodedImage}`
      : '';
    if (!qrCodeDataUrl) {
      qrCodeDataUrl = await QRCode.toDataURL(charge.value.payload, {
        width: 320,
        margin: 2,
      }).catch(() => '');
    }

    return NextResponse.json({
      id: charge.value.id,
      copyPasteCode: charge.value.payload,
      qrCodeDataUrl,
      provider: 'ASAAS_API',
    });
  }

  if (rawBody.action === 'CREATE_TRANSFER') {
    if (!hasNumberField(rawBody, 'amount')) {
      return jsonError('Informe o valor da transferência.', 422);
    }
    const pixKey = hasStringField(rawBody, 'pixKey') ? rawBody.pixKey.trim() : '';
    const pixKeyType = hasStringField(rawBody, 'pixKeyType')
      ? toAsaasPixKeyType(rawBody.pixKeyType)
      : null;
    if (!pixKey || !pixKeyType) {
      return jsonError('Informe uma chave PIX válida e o tipo da chave.', 422);
    }
    const idempotencyKey = readIdempotencyKey(request, rawBody);
    if (!isValidIdempotencyKey(idempotencyKey)) {
      return jsonError('Pedido sem identificador de transferência válido.', 400);
    }
    const amountBrl = rawBody.amount;
    const description = hasStringField(rawBody, 'description')
      ? rawBody.description.slice(0, 140)
      : 'Transferência PIX Nexo';

    const result = await authorizeAndSend({
      user,
      asaas,
      idempotencyKey,
      resolveAmountBrl: async () => ({ ok: true, value: amountBrl }),
      send: (amountCents) =>
        createAsaasPixTransfer(asaas, {
          amountCents,
          pixKey,
          pixKeyType,
          description,
          externalReference: `nexo:${user.uid}:${idempotencyKey}`,
        }),
    });
    after(() =>
      reportOutflow({
        request,
        user,
        kind: 'pix_transfer',
        result,
        counterpartLabel: `Chave PIX ${maskTail(pixKey)}`,
        transferId: result.ok ? result.value.transferId : null,
        endToEndId: result.ok ? result.value.endToEndId : null,
      }),
    );
    if (!result.ok) {
      return jsonError(result.error, result.status);
    }

    return NextResponse.json({
      transferId: result.value.transferId,
      status: result.value.status,
      endToEndId: result.value.endToEndId,
      receiptUrl: result.value.receiptUrl,
      provider: 'ASAAS_API',
    });
  }

  return jsonError(`Ação desconhecida: ${rawBody.action}`, 400);
}
