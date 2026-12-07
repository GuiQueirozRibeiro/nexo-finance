/**
 * Política de transferências PIX aplicada no servidor.
 *
 * O aplicativo e o portal também mostram limites, mas quem decide é este módulo:
 * qualquer valor exibido no cliente pode ser adulterado, o do servidor não.
 *
 * Tudo falha fechado: sem lista de titulares, sem total do dia ou com valor
 * malformado, a transferência é recusada.
 *
 * Os valores trafegam em centavos (inteiros) para não acumular erro de ponto flutuante.
 */

export interface TransferLimits {
  readonly perTransferCents: number;
  readonly dailyCents: number;
}

export interface TransferLimitConfig {
  readonly base: TransferLimits;
  readonly night: TransferLimits;
  /** Hora local (0 a 23) em que o período noturno começa e termina. */
  readonly nightStartHour: number;
  readonly nightEndHour: number;
}

export interface TransferPolicyInput {
  readonly amountBrl: number;
  /** Soma já transferida hoje, lida do próprio Asaas. `null` quando a leitura falhou. */
  readonly spentTodayCents: number | null;
  readonly user: {
    readonly uid: string;
    readonly isAnonymous: boolean;
  };
  readonly allowedUids: readonly string[];
  readonly limits: TransferLimits;
}

export type TransferDecision =
  | { readonly allowed: true; readonly amountCents: number }
  | {
      readonly allowed: false;
      readonly status: 403 | 422 | 503;
      readonly reason: string;
    };

const DEFAULT_PER_TRANSFER_BRL = 50;
const DEFAULT_DAILY_BRL = 200;
const DEFAULT_NIGHT_PER_TRANSFER_BRL = 20;
const DEFAULT_NIGHT_DAILY_BRL = 50;

function readBrlEnv(raw: string | undefined, fallbackBrl: number): number {
  const parsed = Number((raw ?? '').replace(',', '.'));
  const brl = Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackBrl;
  return Math.round(brl * 100);
}

function readHourEnv(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 23
    ? parsed
    : fallback;
}

export function loadTransferLimitConfig(
  env: Readonly<Record<string, string | undefined>>,
): TransferLimitConfig {
  return {
    base: {
      perTransferCents: readBrlEnv(
        env.NEXO_LIMIT_PER_TRANSFER_BRL,
        DEFAULT_PER_TRANSFER_BRL,
      ),
      dailyCents: readBrlEnv(env.NEXO_LIMIT_DAILY_BRL, DEFAULT_DAILY_BRL),
    },
    night: {
      perTransferCents: readBrlEnv(
        env.NEXO_LIMIT_NIGHT_PER_TRANSFER_BRL,
        DEFAULT_NIGHT_PER_TRANSFER_BRL,
      ),
      dailyCents: readBrlEnv(
        env.NEXO_LIMIT_NIGHT_DAILY_BRL,
        DEFAULT_NIGHT_DAILY_BRL,
      ),
    },
    nightStartHour: readHourEnv(env.NEXO_NIGHT_START_HOUR, 20),
    nightEndHour: readHourEnv(env.NEXO_NIGHT_END_HOUR, 6),
  };
}

/** Hora cheia (0 a 23) no fuso de Brasília, independente do fuso do servidor. */
export function getSaoPauloHour(now: Date): number {
  const formatted = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  return Number(formatted);
}

/** Data (AAAA-MM-DD) no fuso de Brasília, usada para somar o total do dia. */
export function getSaoPauloDateIso(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Diz se o horário cai no período noturno. A janela pode cruzar a meia-noite
 * (20h até 6h) ou não (por exemplo, 1h até 5h). Início igual ao fim significa
 * que não há período noturno configurado.
 */
export function isNightHour(
  hour: number,
  nightStartHour: number,
  nightEndHour: number,
): boolean {
  if (nightStartHour === nightEndHour) return false;
  return nightStartHour > nightEndHour
    ? hour >= nightStartHour || hour < nightEndHour
    : hour >= nightStartHour && hour < nightEndHour;
}

/**
 * Decide quais limites valem neste momento: os noturnos dentro da janela
 * configurada (padrão 20h às 6h, horário de Brasília) e os diurnos fora dela.
 *
 * Fim de semana e feriado seguem a mesma regra de horário. Para tratá-los como
 * período noturno o dia inteiro, este é o único ponto a mudar.
 */
export function resolvePeriodForMoment(
  now: Date,
  config: TransferLimitConfig,
): 'day' | 'night' {
  return isNightHour(getSaoPauloHour(now), config.nightStartHour, config.nightEndHour)
    ? 'night'
    : 'day';
}

export function resolveLimitsForMoment(
  now: Date,
  config: TransferLimitConfig,
): TransferLimits {
  return isNightHour(getSaoPauloHour(now), config.nightStartHour, config.nightEndHour)
    ? config.night
    : config.base;
}

function toCents(amountBrl: number): number | null {
  if (!Number.isFinite(amountBrl) || amountBrl <= 0) {
    return null;
  }
  const cents = Math.round(amountBrl * 100);
  // Recusa valores com mais de duas casas decimais em vez de arredondar em silêncio.
  if (Math.abs(cents / 100 - amountBrl) > 1e-9) {
    return null;
  }
  return cents;
}

function formatBrl(cents: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(cents / 100);
}

export function evaluateTransfer(input: TransferPolicyInput): TransferDecision {
  if (input.user.isAnonymous) {
    return {
      allowed: false,
      status: 403,
      reason: 'Sessão de demonstração não pode movimentar dinheiro.',
    };
  }

  if (!input.allowedUids.includes(input.user.uid)) {
    return {
      allowed: false,
      status: 403,
      reason: 'Esta conta ainda não está habilitada para movimentação.',
    };
  }

  const amountCents = toCents(input.amountBrl);
  if (amountCents === null) {
    return {
      allowed: false,
      status: 422,
      reason: 'Valor inválido. Informe um valor positivo com até duas casas decimais.',
    };
  }

  if (amountCents > input.limits.perTransferCents) {
    return {
      allowed: false,
      status: 422,
      reason: `Valor acima do limite por operação neste horário (${formatBrl(input.limits.perTransferCents)}).`,
    };
  }

  if (input.spentTodayCents === null) {
    return {
      allowed: false,
      status: 503,
      reason: 'Não foi possível conferir o total movimentado hoje. Tente novamente em instantes.',
    };
  }

  if (input.spentTodayCents + amountCents > input.limits.dailyCents) {
    const remaining = Math.max(0, input.limits.dailyCents - input.spentTodayCents);
    return {
      allowed: false,
      status: 422,
      reason: `Limite diário atingido. Disponível hoje: ${formatBrl(remaining)}.`,
    };
  }

  return { allowed: true, amountCents };
}
