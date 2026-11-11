/**
 * Cliente do Asaas usado apenas no servidor (BFF).
 *
 * Nenhuma função aqui inventa resultado: sem chave configurada ou com erro do Asaas,
 * o retorno é uma falha explícita. Não existe modo simulado neste módulo.
 */

import { hasNumberField, hasStringField, isPlainRecord } from '@/core';

export interface AsaasConfig {
  readonly apiKey: string;
  readonly baseUrl: string;
}

export type AsaasResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly status: number; readonly error: string };

export interface AsaasTransferResult {
  readonly transferId: string;
  readonly status: string;
  /** Identificador do SPI. Vem vazio enquanto a transferência não é liquidada. */
  readonly endToEndId: string | null;
  readonly receiptUrl: string | null;
}

export interface AsaasQrCharge {
  readonly id: string;
  readonly payload: string;
  readonly encodedImage: string | null;
}

const NOT_CONFIGURED: AsaasResult<never> = {
  ok: false,
  status: 503,
  error: 'Gateway de pagamentos não configurado no servidor.',
};

export function getAsaasConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): AsaasConfig | null {
  const apiKey = env.ASAAS_API_KEY?.trim() ?? '';
  if (!apiKey) {
    return null;
  }
  const defaultBaseUrl = apiKey.startsWith('$aact_prod_')
    ? ASAAS_PRODUCTION_URL
    : ASAAS_SANDBOX_URL;
  const baseUrl = normalizeAsaasBaseUrl(
    env.ASAAS_BASE_URL?.trim() || defaultBaseUrl,
  );
  return { apiKey, baseUrl };
}

export const ASAAS_PRODUCTION_URL = 'https://api.asaas.com/v3';
export const ASAAS_SANDBOX_URL = 'https://api-sandbox.asaas.com/v3';

/**
 * Os endereços antigos (`api.asaas.com/api/v3` e `sandbox.asaas.com/api/v3`)
 * respondem 404. Quem ainda tiver um deles na variável de ambiente é levado ao
 * endereço atual em vez de falhar em todas as chamadas.
 */
export function normalizeAsaasBaseUrl(raw: string): string {
  const clean = raw.replace(/\/+$/, '');
  if (clean === 'https://api.asaas.com/api/v3' || clean === 'https://www.asaas.com/api/v3') {
    return ASAAS_PRODUCTION_URL;
  }
  if (clean === 'https://sandbox.asaas.com/api/v3') {
    return ASAAS_SANDBOX_URL;
  }
  return clean;
}

function buildHeaders(config: AsaasConfig): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'User-Agent': 'nexo-finance-bff',
    access_token: config.apiKey,
  };
}

function readAsaasError(body: unknown, fallback: string): string {
  if (
    isPlainRecord(body) &&
    Array.isArray(body.errors) &&
    body.errors.length > 0 &&
    isPlainRecord(body.errors[0]) &&
    hasStringField(body.errors[0], 'description')
  ) {
    return body.errors[0].description;
  }
  return fallback;
}

export async function fetchAsaasBalance(
  config: AsaasConfig | null,
): Promise<AsaasResult<number>> {
  if (!config) return NOT_CONFIGURED;
  try {
    const res = await fetch(`${config.baseUrl}/finance/balance`, {
      headers: buildHeaders(config),
      cache: 'no-store',
    });
    const body: unknown = await res.json().catch(() => null);
    if (res.ok && isPlainRecord(body) && hasNumberField(body, 'balance')) {
      return { ok: true, value: body.balance };
    }
    return {
      ok: false,
      status: 502,
      error: readAsaasError(body, 'O gateway não informou o saldo.'),
    };
  } catch {
    return { ok: false, status: 502, error: 'Falha de rede ao consultar o gateway.' };
  }
}

/** Status que não consomem limite: a transferência não saiu ou foi desfeita. */
const NON_SPENDING_STATUSES: readonly string[] = ['CANCELLED', 'FAILED'];

/**
 * Soma, em centavos, tudo que foi transferido na data informada (AAAA-MM-DD).
 * O Asaas é a fonte da verdade: o cliente não consegue adulterar este total.
 * Retorna `null` quando a leitura falha, e a política recusa a transferência.
 */
export async function sumTransfersOnDateCents(
  config: AsaasConfig | null,
  dateIso: string,
): Promise<number | null> {
  if (!config) return null;

  const pageSize = 100;
  let offset = 0;
  let totalCents = 0;

  try {
    // Percorre as páginas até o Asaas indicar que acabou (teto de 10 páginas por segurança).
    for (let page = 0; page < 10; page += 1) {
      const query = new URLSearchParams({
        'dateCreated[ge]': dateIso,
        'dateCreated[le]': dateIso,
        limit: String(pageSize),
        offset: String(offset),
      });
      const res = await fetch(`${config.baseUrl}/transfers?${query.toString()}`, {
        headers: buildHeaders(config),
        cache: 'no-store',
      });
      if (!res.ok) return null;

      const body: unknown = await res.json().catch(() => null);
      if (!isPlainRecord(body) || !Array.isArray(body.data)) return null;

      for (const item of body.data) {
        if (!isPlainRecord(item) || !hasNumberField(item, 'value')) continue;
        const status = hasStringField(item, 'status') ? item.status : '';
        if (NON_SPENDING_STATUSES.includes(status)) continue;
        totalCents += Math.round(item.value * 100);
      }

      if (body.hasMore !== true) {
        return totalCents;
      }
      offset += pageSize;
    }
    // Mais de 1000 transferências em um dia: fora do esperado, falha fechado.
    return null;
  } catch {
    return null;
  }
}

export async function createAsaasPixTransfer(
  config: AsaasConfig | null,
  params: {
    readonly amountCents: number;
    readonly pixKey: string;
    readonly pixKeyType: string;
    readonly description: string;
    readonly externalReference: string;
  },
): Promise<AsaasResult<AsaasTransferResult>> {
  if (!config) return NOT_CONFIGURED;
  try {
    const res = await fetch(`${config.baseUrl}/transfers`, {
      method: 'POST',
      headers: buildHeaders(config),
      body: JSON.stringify({
        value: params.amountCents / 100,
        pixAddressKey: params.pixKey,
        pixAddressKeyType: params.pixKeyType,
        description: params.description,
        externalReference: params.externalReference,
      }),
    });
    const body: unknown = await res.json().catch(() => null);

    if (res.ok && isPlainRecord(body) && hasStringField(body, 'id')) {
      return {
        ok: true,
        value: {
          transferId: body.id,
          status: hasStringField(body, 'status') ? body.status : 'PENDING',
          endToEndId: hasStringField(body, 'endToEndIdentifier')
            ? body.endToEndIdentifier
            : null,
          receiptUrl: hasStringField(body, 'transactionReceiptUrl')
            ? body.transactionReceiptUrl
            : null,
        },
      };
    }

    return {
      ok: false,
      status: 422,
      error: readAsaasError(body, 'O gateway recusou a transferência.'),
    };
  } catch {
    // Erro de rede depois do envio: o estado é desconhecido, nunca tratar como sucesso.
    return {
      ok: false,
      status: 502,
      error:
        'Não foi possível confirmar a transferência. Confira o extrato antes de tentar de novo.',
    };
  }
}

export async function createAsaasStaticQrCode(
  config: AsaasConfig | null,
  params: { readonly amountCents: number; readonly description: string },
): Promise<AsaasResult<AsaasQrCharge>> {
  if (!config) return NOT_CONFIGURED;
  try {
    const res = await fetch(`${config.baseUrl}/pix/qrCodes/static`, {
      method: 'POST',
      headers: buildHeaders(config),
      body: JSON.stringify({
        value: params.amountCents / 100,
        description: params.description,
        format: 'ALL',
      }),
    });
    const body: unknown = await res.json().catch(() => null);
    if (res.ok && isPlainRecord(body) && hasStringField(body, 'payload')) {
      return {
        ok: true,
        value: {
          id: hasStringField(body, 'id') ? body.id : '',
          payload: body.payload,
          encodedImage: hasStringField(body, 'encodedImage')
            ? body.encodedImage
            : null,
        },
      };
    }
    return {
      ok: false,
      status: 422,
      error: readAsaasError(body, 'O gateway não gerou o QR Code.'),
    };
  } catch {
    return { ok: false, status: 502, error: 'Falha de rede ao gerar o QR Code.' };
  }
}
