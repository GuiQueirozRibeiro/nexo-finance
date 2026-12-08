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

let cachedReceivingKey: { readonly apiKey: string; readonly key: string } | null = null;

/**
 * Chave PIX que recebe as cobranças. Vale `ASAAS_PIX_ADDRESS_KEY` quando definida;
 * senão, a primeira chave ativa da conta no Asaas. Sem chave ativa, a conta não
 * tem como receber PIX e a cobrança é recusada com essa explicação.
 */
export async function resolveReceivingPixKey(
  config: AsaasConfig | null,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<AsaasResult<string>> {
  if (!config) return NOT_CONFIGURED;
  const fromEnv = env.ASAAS_PIX_ADDRESS_KEY?.trim();
  if (fromEnv) return { ok: true, value: fromEnv };
  if (cachedReceivingKey?.apiKey === config.apiKey) {
    return { ok: true, value: cachedReceivingKey.key };
  }
  try {
    const res = await fetch(`${config.baseUrl}/pix/addressKeys?status=ACTIVE&limit=20`, {
      headers: buildHeaders(config),
      cache: 'no-store',
    });
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok || !isPlainRecord(body) || !Array.isArray(body.data)) {
      return {
        ok: false,
        status: 502,
        error: readAsaasError(body, 'Não foi possível consultar as chaves PIX da conta.'),
      };
    }
    for (const item of body.data) {
      if (
        isPlainRecord(item) &&
        hasStringField(item, 'key') &&
        item.key.length > 0 &&
        item.status === 'ACTIVE'
      ) {
        cachedReceivingKey = { apiKey: config.apiKey, key: item.key };
        return { ok: true, value: item.key };
      }
    }
    return {
      ok: false,
      status: 409,
      error: 'A conta ainda não tem chave PIX ativa para receber. Cadastre uma chave no Asaas.',
    };
  } catch {
    return { ok: false, status: 502, error: 'Falha de rede ao consultar as chaves PIX.' };
  }
}

export async function createAsaasStaticQrCode(
  config: AsaasConfig | null,
  params: { readonly amountCents: number; readonly description: string },
): Promise<AsaasResult<AsaasQrCharge>> {
  if (!config) return NOT_CONFIGURED;
  const receivingKey = await resolveReceivingPixKey(config);
  if (!receivingKey.ok) return receivingKey;
  try {
    const res = await fetch(`${config.baseUrl}/pix/qrCodes/static`, {
      method: 'POST',
      headers: buildHeaders(config),
      body: JSON.stringify({
        addressKey: receivingKey.value,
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

// ---------------------------------------------------------------------------
// Pagamentos: QR Code PIX e boletos
// ---------------------------------------------------------------------------

export interface AsaasDecodedQrCode {
  readonly type: string;
  readonly pixKey: string | null;
  /** Valor final a pagar, já com juros, multa e desconto. */
  readonly totalValue: number;
  readonly canBePaid: boolean;
  readonly cannotBePaidReason: string | null;
  readonly canBePaidWithDifferentValue: boolean;
  readonly receiverName: string | null;
  readonly receiverInstitution: string | null;
  readonly receiverDocument: string | null;
  readonly dueDate: string | null;
  readonly expirationDate: string | null;
  readonly description: string | null;
}

export interface AsaasPixPaymentResult {
  readonly id: string;
  readonly status: string;
  readonly endToEndId: string | null;
  readonly receiptUrl: string | null;
}

export interface AsaasBillSimulation {
  readonly identificationField: string;
  /** Valor a pagar hoje, já com juros, multa e desconto. */
  readonly value: number;
  readonly originalValue: number | null;
  readonly dueDate: string | null;
  readonly beneficiaryName: string | null;
  readonly companyName: string | null;
  readonly bankCode: string | null;
  readonly isOverdue: boolean;
  readonly allowChangeValue: boolean;
  readonly minValue: number | null;
  readonly maxValue: number | null;
  readonly fee: number;
  readonly minimumScheduleDate: string | null;
}

export interface AsaasBillPaymentResult {
  readonly id: string;
  readonly status: string;
  readonly value: number | null;
  readonly companyName: string | null;
  readonly receiptUrl: string | null;
}

function optString(source: Record<string, unknown>, key: string): string | null {
  return hasStringField(source, key) && source[key].length > 0 ? source[key] : null;
}

function optNumber(source: Record<string, unknown>, key: string): number | null {
  return hasNumberField(source, key) ? source[key] : null;
}

async function asaasPost(
  config: AsaasConfig,
  path: string,
  body: Record<string, unknown>,
): Promise<{ readonly ok: boolean; readonly body: unknown } | null> {
  try {
    const res = await fetch(`${config.baseUrl}${path}`, {
      method: 'POST',
      headers: buildHeaders(config),
      body: JSON.stringify(body),
    });
    return { ok: res.ok, body: await res.json().catch(() => null) };
  } catch {
    return null;
  }
}

/** Consulta os dados reais de um QR Code PIX. Não movimenta dinheiro. */
export async function decodeAsaasPixQrCode(
  config: AsaasConfig | null,
  payload: string,
): Promise<AsaasResult<AsaasDecodedQrCode>> {
  if (!config) return NOT_CONFIGURED;
  const res = await asaasPost(config, '/pix/qrCodes/decode', { payload });
  if (!res) {
    return { ok: false, status: 502, error: 'Falha de rede ao consultar o QR Code.' };
  }
  const body = res.body;
  if (!res.ok || !isPlainRecord(body)) {
    return {
      ok: false,
      status: 422,
      error: readAsaasError(body, 'O gateway não reconheceu este QR Code.'),
    };
  }
  const receiver = isPlainRecord(body.receiver) ? body.receiver : {};
  const totalValue = optNumber(body, 'totalValue') ?? optNumber(body, 'value') ?? 0;
  return {
    ok: true,
    value: {
      type: optString(body, 'type') ?? 'UNKNOWN',
      pixKey: optString(body, 'pixKey'),
      totalValue,
      canBePaid: body.canBePaid === true,
      cannotBePaidReason: optString(body, 'cannotBePaidReason'),
      canBePaidWithDifferentValue: body.canBePaidWithDifferentValue === true,
      receiverName: optString(receiver, 'name') ?? optString(receiver, 'tradingName'),
      receiverInstitution: optString(receiver, 'ispbName'),
      receiverDocument: optString(receiver, 'cpfCnpj'),
      dueDate: optString(body, 'dueDate'),
      expirationDate: optString(body, 'expirationDate'),
      description: optString(body, 'description'),
    },
  };
}

export async function payAsaasPixQrCode(
  config: AsaasConfig | null,
  params: {
    readonly payload: string;
    readonly amountCents: number;
    readonly description: string;
  },
): Promise<AsaasResult<AsaasPixPaymentResult>> {
  if (!config) return NOT_CONFIGURED;
  const res = await asaasPost(config, '/pix/qrCodes/pay', {
    qrCode: { payload: params.payload },
    value: params.amountCents / 100,
    description: params.description,
  });
  if (!res) {
    return {
      ok: false,
      status: 502,
      error: 'Não foi possível confirmar o pagamento. Confira o extrato antes de tentar de novo.',
    };
  }
  const body = res.body;
  if (res.ok && isPlainRecord(body) && hasStringField(body, 'id')) {
    return {
      ok: true,
      value: {
        id: body.id,
        status: optString(body, 'status') ?? 'REQUESTED',
        endToEndId: optString(body, 'endToEndIdentifier'),
        receiptUrl: optString(body, 'transactionReceiptUrl'),
      },
    };
  }
  return {
    ok: false,
    status: 422,
    error: readAsaasError(body, 'O gateway recusou o pagamento do QR Code.'),
  };
}

/** Consulta os dados reais de um boleto (valor do dia, vencimento, beneficiário). */
export async function simulateAsaasBill(
  config: AsaasConfig | null,
  identificationField: string,
): Promise<AsaasResult<AsaasBillSimulation>> {
  if (!config) return NOT_CONFIGURED;
  const res = await asaasPost(config, '/bill/simulate', { identificationField });
  if (!res) {
    return { ok: false, status: 502, error: 'Falha de rede ao consultar o boleto.' };
  }
  const body = res.body;
  const info = isPlainRecord(body) && isPlainRecord(body.bankSlipInfo) ? body.bankSlipInfo : null;
  if (!res.ok || !isPlainRecord(body) || !info) {
    return {
      ok: false,
      status: 422,
      error: readAsaasError(body, 'O gateway não reconheceu este boleto.'),
    };
  }
  return {
    ok: true,
    value: {
      identificationField: optString(info, 'identificationField') ?? identificationField,
      value: optNumber(info, 'value') ?? 0,
      originalValue: optNumber(info, 'originalValue'),
      dueDate: optString(info, 'dueDate'),
      beneficiaryName: optString(info, 'beneficiaryName'),
      companyName: optString(info, 'companyName'),
      bankCode: optString(info, 'bank'),
      isOverdue: info.isOverdue === true,
      allowChangeValue: info.allowChangeValue === true,
      minValue: optNumber(info, 'minValue'),
      maxValue: optNumber(info, 'maxValue'),
      fee: optNumber(body, 'fee') ?? 0,
      minimumScheduleDate: optString(body, 'minimumScheduleDate'),
    },
  };
}

export async function payAsaasBill(
  config: AsaasConfig | null,
  params: {
    readonly identificationField: string;
    /** Informado só quando o boleto aceita valor diferente do registrado. */
    readonly customAmountCents: number | null;
    readonly description: string;
    readonly externalReference: string;
  },
): Promise<AsaasResult<AsaasBillPaymentResult>> {
  if (!config) return NOT_CONFIGURED;
  const res = await asaasPost(config, '/bill', {
    identificationField: params.identificationField,
    description: params.description,
    externalReference: params.externalReference,
    ...(params.customAmountCents !== null
      ? { value: params.customAmountCents / 100 }
      : {}),
  });
  if (!res) {
    return {
      ok: false,
      status: 502,
      error: 'Não foi possível confirmar o pagamento. Confira o extrato antes de tentar de novo.',
    };
  }
  const body = res.body;
  if (res.ok && isPlainRecord(body) && hasStringField(body, 'id')) {
    return {
      ok: true,
      value: {
        id: body.id,
        status: optString(body, 'status') ?? 'PENDING',
        value: optNumber(body, 'value'),
        companyName: optString(body, 'companyName'),
        receiptUrl: optString(body, 'transactionReceiptUrl'),
      },
    };
  }
  return {
    ok: false,
    status: 422,
    error: readAsaasError(body, 'O gateway recusou o pagamento do boleto.'),
  };
}

// ---------------------------------------------------------------------------
// Total de saídas do dia (transferências, QR Codes pagos e boletos)
// ---------------------------------------------------------------------------

const LIST_PAGE_SIZE = 100;
const LIST_MAX_PAGES = 10;

/**
 * Lê uma listagem paginada inteira. Devolve `null` em qualquer falha ou quando
 * a listagem passa do teto de páginas, para que a política recuse em vez de
 * decidir com um total incompleto.
 */
async function listAllAsaas(
  config: AsaasConfig,
  path: string,
  query: Readonly<Record<string, string>>,
): Promise<readonly Record<string, unknown>[] | null> {
  const items: Record<string, unknown>[] = [];
  try {
    for (let page = 0; page < LIST_MAX_PAGES; page += 1) {
      const params = new URLSearchParams({
        ...query,
        limit: String(LIST_PAGE_SIZE),
        offset: String(page * LIST_PAGE_SIZE),
      });
      const res = await fetch(`${config.baseUrl}${path}?${params.toString()}`, {
        headers: buildHeaders(config),
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const body: unknown = await res.json().catch(() => null);
      if (!isPlainRecord(body) || !Array.isArray(body.data)) return null;
      for (const item of body.data) {
        if (isPlainRecord(item)) items.push(item);
      }
      if (body.hasMore !== true) return items;
    }
    return null;
  } catch {
    return null;
  }
}

const PIX_NON_SPENDING_STATUSES: readonly string[] = ['REFUSED', 'CANCELLED'];
const BILL_NON_SPENDING_STATUSES: readonly string[] = ['FAILED', 'CANCELLED', 'REFUNDED'];

function dateOf(item: Record<string, unknown>, key: string): string {
  return hasStringField(item, key) ? item[key].slice(0, 10) : '';
}

/**
 * Soma, em centavos, pagamentos de QR Code PIX feitos na data. Débitos PIX que
 * nasceram de uma transferência por chave trazem `transferId` e ficam de fora,
 * porque já entram em `sumTransfersOnDateCents`.
 */
export async function sumPixQrPaymentsOnDateCents(
  config: AsaasConfig | null,
  dateIso: string,
): Promise<number | null> {
  if (!config) return null;
  const items = await listAllAsaas(config, '/pix/transactions', { type: 'DEBIT' });
  if (!items) return null;
  let total = 0;
  for (const item of items) {
    if (dateOf(item, 'dateCreated') !== dateIso) continue;
    if (hasStringField(item, 'transferId') && item.transferId.length > 0) continue;
    const status = hasStringField(item, 'status') ? item.status : '';
    if (PIX_NON_SPENDING_STATUSES.includes(status)) continue;
    if (hasNumberField(item, 'value')) total += Math.round(item.value * 100);
  }
  return total;
}

/** Soma, em centavos, boletos pagos ou agendados para a data. */
export async function sumBillPaymentsOnDateCents(
  config: AsaasConfig | null,
  dateIso: string,
): Promise<number | null> {
  if (!config) return null;
  const items = await listAllAsaas(config, '/bill', {});
  if (!items) return null;
  let total = 0;
  for (const item of items) {
    const day = dateOf(item, 'paymentDate') || dateOf(item, 'scheduleDate');
    if (day !== dateIso) continue;
    const status = hasStringField(item, 'status') ? item.status : '';
    if (BILL_NON_SPENDING_STATUSES.includes(status)) continue;
    if (hasNumberField(item, 'value')) total += Math.round(item.value * 100);
  }
  return total;
}

/**
 * Total de saídas do dia somando as três origens. Se qualquer leitura falhar,
 * o total é `null` e nenhuma saída nova é autorizada.
 */
export async function sumOutflowOnDateCents(
  config: AsaasConfig | null,
  dateIso: string,
): Promise<number | null> {
  const [transfers, qrPayments, bills] = await Promise.all([
    sumTransfersOnDateCents(config, dateIso),
    sumPixQrPaymentsOnDateCents(config, dateIso),
    sumBillPaymentsOnDateCents(config, dateIso),
  ]);
  if (transfers === null || qrPayments === null || bills === null) return null;
  return transfers + qrPayments + bills;
}

/** Situações em que a saída ainda não terminou (pode ser paga ou cancelada). */
const PENDING_TRANSFER_STATUSES: readonly string[] = ['PENDING', 'BANK_PROCESSING'];
const PENDING_PIX_STATUSES: readonly string[] = ['AWAITING_REQUEST', 'REQUESTED', 'SCHEDULED'];
const PENDING_BILL_STATUSES: readonly string[] = [
  'PENDING',
  'SCHEDULED',
  'BANK_PROCESSING',
  'AWAITING_CHECKOUT_RISK_ANALYSIS_REQUEST',
];

/** Janela de busca de transferências e PIX em aberto (os pendentes são recentes). */
const PENDING_LOOKBACK_DAYS = 90;

/**
 * Conta as saídas ainda em aberto: transferências, pagamentos de QR PIX e
 * boletos agendados ou em processamento. `null` quando qualquer leitura falha.
 */
export async function countPendingOutflows(
  config: AsaasConfig | null,
  now: Date = new Date(),
): Promise<number | null> {
  if (!config) return null;
  const since = new Date(now.getTime() - PENDING_LOOKBACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  const [transfers, pix, bills] = await Promise.all([
    listAllAsaas(config, '/transfers', { 'dateCreated[ge]': since }),
    listAllAsaas(config, '/pix/transactions', { type: 'DEBIT', 'dateCreated[ge]': since }),
    listAllAsaas(config, '/bill', {}),
  ]);
  if (!transfers || !pix || !bills) return null;
  const countIn = (items: readonly Record<string, unknown>[], statuses: readonly string[]) =>
    items.filter((item) => hasStringField(item, 'status') && statuses.includes(item.status)).length;
  return (
    countIn(transfers, PENDING_TRANSFER_STATUSES) +
    countIn(pix, PENDING_PIX_STATUSES) +
    countIn(bills, PENDING_BILL_STATUSES)
  );
}
