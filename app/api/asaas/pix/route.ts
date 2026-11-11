/**
 * Route Handler Next.js (/api/asaas/pix): ponte autenticada para a conta Asaas.
 *
 * Regras desta rota:
 * 1. Toda ação exige ID Token do Firebase válido (`Authorization: Bearer ...`).
 * 2. A conta Asaas é única, então só os titulares listados em
 *    `NEXO_TRANSFER_ALLOWED_UIDS` consultam saldo, cobram ou transferem.
 * 3. Transferências passam pela política de limites do servidor, com o total do
 *    dia lido do próprio Asaas.
 * 4. Nada é simulado: sem chave ou com erro do gateway, a resposta é um erro.
 */

import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { hasNumberField, hasStringField, isPlainRecord } from '@/core';
import {
  createAsaasPixTransfer,
  createAsaasStaticQrCode,
  fetchAsaasBalance,
  getAsaasConfig,
  sumTransfersOnDateCents,
} from '@/server/asaas/asaas-client';
import {
  type AuthenticatedUser,
  authenticateRequest,
  parseUidList,
} from '@/server/auth/firebase-token-verifier';
import {
  isValidIdempotencyKey,
  runExclusive,
  transferDedupeRegistry,
} from '@/server/pix/transfer-guard';
import {
  evaluateTransfer,
  getSaoPauloDateIso,
  loadTransferLimitConfig,
  resolveLimitsForMoment,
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

function isAccountHolder(user: AuthenticatedUser): boolean {
  if (user.isAnonymous) return false;
  return parseUidList(process.env.NEXO_TRANSFER_ALLOWED_UIDS).includes(user.uid);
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
    return jsonError(
      'Esta conta ainda não está habilitada para movimentação.',
      403,
    );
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
    const limits = resolveLimitsForMoment(now, loadTransferLimitConfig(process.env));
    const spentTodayCents = await sumTransfersOnDateCents(
      asaas,
      getSaoPauloDateIso(now),
    );
    return NextResponse.json({
      perTransferBrl: limits.perTransferCents / 100,
      dailyBrl: limits.dailyCents / 100,
      spentTodayBrl: spentTodayCents === null ? null : spentTodayCents / 100,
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
    const idempotencyKey = rawBody.idempotencyKey;
    if (!isValidIdempotencyKey(idempotencyKey)) {
      return jsonError('Pedido sem identificador de transferência válido.', 400);
    }
    const amountBrl = rawBody.amount;
    const description = hasStringField(rawBody, 'description')
      ? rawBody.description.slice(0, 140)
      : 'Transferência PIX Nexo';

    // Uma transferência por vez: a leitura do total do dia e o envio ao Asaas
    // acontecem sem outro pedido no meio.
    return runExclusive(async () => {
      if (!transferDedupeRegistry.reserve(user.uid, idempotencyKey)) {
        return jsonError(
          'Este pedido de transferência já foi recebido. Confira o extrato antes de tentar de novo.',
          409,
        );
      }

      const now = new Date();
      const limits = resolveLimitsForMoment(now, loadTransferLimitConfig(process.env));
      const spentTodayCents = await sumTransfersOnDateCents(
        asaas,
        getSaoPauloDateIso(now),
      );

      const decision = evaluateTransfer({
        amountBrl,
        spentTodayCents,
        user: { uid: user.uid, isAnonymous: user.isAnonymous },
        allowedUids: parseUidList(process.env.NEXO_TRANSFER_ALLOWED_UIDS),
        limits,
      });
      if (!decision.allowed) {
        transferDedupeRegistry.release(user.uid, idempotencyKey);
        return jsonError(decision.reason, decision.status);
      }

      const transfer = await createAsaasPixTransfer(asaas, {
        amountCents: decision.amountCents,
        pixKey,
        pixKeyType,
        description,
        externalReference: `nexo:${user.uid}:${idempotencyKey}`,
      });
      if (!transfer.ok) {
        // 502 = estado desconhecido (a resposta do Asaas não chegou): a chave
        // segue reservada para impedir um segundo envio do mesmo pedido.
        if (transfer.status !== 502) {
          transferDedupeRegistry.release(user.uid, idempotencyKey);
        }
        return jsonError(transfer.error, transfer.status);
      }

      return NextResponse.json({
        transferId: transfer.value.transferId,
        status: transfer.value.status,
        endToEndId: transfer.value.endToEndId,
        receiptUrl: transfer.value.receiptUrl,
        provider: 'ASAAS_API',
      });
    });
  }

  return jsonError(`Ação desconhecida: ${rawBody.action}`, 400);
}
