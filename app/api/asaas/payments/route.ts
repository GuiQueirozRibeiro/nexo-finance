/**
 * Route Handler Next.js (/api/asaas/payments): pagamento de QR Code PIX e de boletos.
 *
 * Ações de consulta (não movimentam dinheiro):
 * - DECODE_PIX_QR: dados reais do QR Code (recebedor, valor, se pode ser pago).
 * - SIMULATE_BILL: dados reais do boleto (valor do dia, vencimento, beneficiário).
 *
 * Ações de pagamento:
 * - PAY_PIX_QR e PAY_BILL. O valor nunca vem só do cliente: o servidor consulta o
 *   gateway de novo e usa o valor que o gateway informa. O valor enviado pelo
 *   aplicativo só vale quando o próprio código permite valor livre.
 *
 * Todas exigem titular autenticado. As de pagamento passam por `authorizeAndSend`.
 */

import { NextResponse, after } from 'next/server';
import { hasNumberField, hasStringField, isPlainRecord } from '@/core';
import {
  decodeAsaasPixQrCode,
  getAsaasConfig,
  payAsaasBill,
  payAsaasPixQrCode,
  simulateAsaasBill,
} from '@/server/asaas/asaas-client';
import { authenticateRequest } from '@/server/auth/firebase-token-verifier';
import {
  type OutflowResult,
  authorizeAndSend,
  isAccountHolder,
} from '@/server/payments/outflow';
import { readIdempotencyKey, reportOutflow } from '@/server/payments/outflow-effects';
import { isValidIdempotencyKey } from '@/server/pix/transfer-guard';

const MAX_QR_PAYLOAD_CHARS = 1000;

function jsonError(error: string, status: number): NextResponse {
  return NextResponse.json({ error }, { status });
}

function readQrPayload(body: Record<string, unknown>): string | null {
  if (!hasStringField(body, 'payload')) return null;
  const payload = body.payload.trim();
  return payload.startsWith('000201') && payload.length <= MAX_QR_PAYLOAD_CHARS
    ? payload
    : null;
}

function readBillLine(body: Record<string, unknown>): string | null {
  if (!hasStringField(body, 'identificationField')) return null;
  const digits = body.identificationField.replace(/\D/g, '');
  return digits.length === 47 || digits.length === 48 ? digits : null;
}

function withinRange(value: number, min: number | null, max: number | null): boolean {
  return (min === null || value >= min) && (max === null || max <= 0 || value <= max);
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
  const body = rawBody;

  if (!isAccountHolder(user)) {
    return jsonError('Esta conta ainda não está habilitada para movimentação.', 403);
  }

  const asaas = getAsaasConfig();
  const clientAmount =
    hasNumberField(body, 'amount') && body.amount > 0 ? body.amount : null;
  const description = hasStringField(body, 'description')
    ? body.description.slice(0, 140)
    : '';

  // ------------------------------------------------------------------ QR Code
  if (body.action === 'DECODE_PIX_QR' || body.action === 'PAY_PIX_QR') {
    const payload = readQrPayload(body);
    if (!payload) {
      return jsonError('QR Code PIX inválido.', 422);
    }

    if (body.action === 'DECODE_PIX_QR') {
      const decoded = await decodeAsaasPixQrCode(asaas, payload);
      if (!decoded.ok) {
        return jsonError(decoded.error, decoded.status);
      }
      return NextResponse.json(decoded.value);
    }

    const idempotencyKey = readIdempotencyKey(request, body);
    if (!isValidIdempotencyKey(idempotencyKey)) {
      return jsonError('Pedido sem identificador de pagamento válido.', 400);
    }

    const result = await authorizeAndSend({
      user,
      asaas,
      idempotencyKey,
      resolveAmountBrl: async (): Promise<OutflowResult<number>> => {
        const decoded = await decodeAsaasPixQrCode(asaas, payload);
        if (!decoded.ok) return decoded;
        if (!decoded.value.canBePaid) {
          return {
            ok: false,
            status: 422,
            error:
              decoded.value.cannotBePaidReason ?? 'Este QR Code não pode ser pago.',
          };
        }
        // Valor fixo no QR: vale o do gateway. Valor livre: vale o informado.
        if (decoded.value.totalValue > 0 && !decoded.value.canBePaidWithDifferentValue) {
          return { ok: true, value: decoded.value.totalValue };
        }
        const amount = clientAmount ?? decoded.value.totalValue;
        return amount > 0
          ? { ok: true, value: amount }
          : { ok: false, status: 422, error: 'Informe o valor do pagamento.' };
      },
      send: (amountCents) =>
        payAsaasPixQrCode(asaas, {
          payload,
          amountCents,
          description: description || 'Pagamento PIX Nexo',
        }),
    });
    after(() =>
      reportOutflow({
        request,
        user,
        kind: 'pix_qr',
        result,
        counterpartLabel: 'Pagamento de QR Code PIX',
        transferId: result.ok ? result.value.id : null,
        endToEndId: result.ok ? result.value.endToEndId : null,
      }),
    );
    if (!result.ok) {
      return jsonError(result.error, result.status);
    }
    return NextResponse.json({
      paymentId: result.value.id,
      status: result.value.status,
      endToEndId: result.value.endToEndId,
      receiptUrl: result.value.receiptUrl,
    });
  }

  // ------------------------------------------------------------------- Boleto
  if (body.action === 'SIMULATE_BILL' || body.action === 'PAY_BILL') {
    const line = readBillLine(body);
    if (!line) {
      return jsonError('Linha digitável inválida.', 422);
    }

    if (body.action === 'SIMULATE_BILL') {
      const simulation = await simulateAsaasBill(asaas, line);
      if (!simulation.ok) {
        return jsonError(simulation.error, simulation.status);
      }
      return NextResponse.json(simulation.value);
    }

    const idempotencyKey = readIdempotencyKey(request, body);
    if (!isValidIdempotencyKey(idempotencyKey)) {
      return jsonError('Pedido sem identificador de pagamento válido.', 400);
    }

    // Preenchido dentro da fila: só é enviado ao gateway quando o boleto aceita
    // valor diferente do registrado.
    let customAmountCents: number | null = null;

    const result = await authorizeAndSend({
      user,
      asaas,
      idempotencyKey,
      resolveAmountBrl: async (): Promise<OutflowResult<number>> => {
        const simulation = await simulateAsaasBill(asaas, line);
        if (!simulation.ok) return simulation;
        const bill = simulation.value;

        if (bill.allowChangeValue && clientAmount !== null) {
          if (!withinRange(clientAmount, bill.minValue, bill.maxValue)) {
            return {
              ok: false,
              status: 422,
              error: 'Valor fora da faixa aceita por este boleto.',
            };
          }
          customAmountCents = Math.round(clientAmount * 100);
          return { ok: true, value: clientAmount };
        }
        return bill.value > 0
          ? { ok: true, value: bill.value }
          : { ok: false, status: 422, error: 'Informe o valor do pagamento.' };
      },
      send: () =>
        payAsaasBill(asaas, {
          identificationField: line,
          customAmountCents,
          description: description || 'Pagamento de boleto Nexo',
          externalReference: `nexo:${user.uid}:${idempotencyKey}`,
        }),
    });
    after(() =>
      reportOutflow({
        request,
        user,
        kind: 'bill',
        result,
        counterpartLabel: result.ok && result.value.companyName ? result.value.companyName : 'Pagamento de boleto',
        transferId: result.ok ? result.value.id : null,
      }),
    );
    if (!result.ok) {
      return jsonError(result.error, result.status);
    }
    return NextResponse.json({
      paymentId: result.value.id,
      status: result.value.status,
      value: result.value.value,
      companyName: result.value.companyName,
      receiptUrl: result.value.receiptUrl,
    });
  }

  return jsonError(`Ação desconhecida: ${body.action}`, 400);
}
