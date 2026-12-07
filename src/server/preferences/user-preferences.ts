/**
 * Preferências do usuário que o servidor respeita: limite diário PIX próprio
 * (diurno e noturno) e envio de comprovante por e-mail.
 *
 * Regras:
 * - O usuário só pode ficar ABAIXO do teto do servidor (`NEXO_LIMIT_*`).
 *   `null` significa "usar o teto do servidor".
 * - Reduzir vale na hora. Aumentar só vale 24 horas depois, como pede a
 *   regulação do PIX: uma sessão roubada não consegue subir o limite e sacar.
 * - O alerta de segurança por e-mail não pode ser desligado.
 *
 * Guardado em `user_preferences/{uid}`, fora de `users/`: as regras do
 * Firestore negam acesso do cliente, só o Admin SDK lê e grava.
 */

import type { TransferLimits } from '@/server/pix/transfer-policy';

export const RAISE_DELAY_MS = 24 * 60 * 60 * 1000;
export const MIN_USER_LIMIT_BRL = 1;

export type LimitPeriod = 'day' | 'night';

export interface PendingRaise {
  /** Novo limite em reais; `null` volta ao teto do servidor. */
  readonly valueBrl: number | null;
  readonly effectiveAtIso: string;
}

export interface StoredPreferences {
  readonly dayDailyLimitBrl: number | null;
  readonly nightDailyLimitBrl: number | null;
  readonly emailReceipts: boolean;
  readonly pendingDay: PendingRaise | null;
  readonly pendingNight: PendingRaise | null;
  readonly updatedAtIso: string | null;
}

export const DEFAULT_PREFERENCES: StoredPreferences = {
  dayDailyLimitBrl: null,
  nightDailyLimitBrl: null,
  emailReceipts: true,
  pendingDay: null,
  pendingNight: null,
  updatedAtIso: null,
};

export interface PreferencesInput {
  readonly dayDailyLimitBrl: number | null;
  readonly nightDailyLimitBrl: number | null;
  readonly emailReceipts: boolean;
}

export interface ServerDailyCaps {
  readonly dayDailyBrl: number;
  readonly nightDailyBrl: number;
}

type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

const asLimit = (value: number | null): number => (value === null ? Number.POSITIVE_INFINITY : value);

/** Aplica aumentos cujo prazo de 24 horas já passou. */
export function materializePending(stored: StoredPreferences, now: Date): StoredPreferences {
  let next = stored;
  if (stored.pendingDay && Date.parse(stored.pendingDay.effectiveAtIso) <= now.getTime()) {
    next = { ...next, dayDailyLimitBrl: stored.pendingDay.valueBrl, pendingDay: null };
  }
  if (stored.pendingNight && Date.parse(stored.pendingNight.effectiveAtIso) <= now.getTime()) {
    next = { ...next, nightDailyLimitBrl: stored.pendingNight.valueBrl, pendingNight: null };
  }
  return next;
}

function readLimitField(
  raw: Record<string, unknown>,
  key: keyof PreferencesInput,
  capBrl: number,
): Result<number | null> {
  const value = raw[key];
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { ok: false, error: 'Limite inválido.' };
  }
  const rounded = Math.round(value * 100) / 100;
  if (rounded < MIN_USER_LIMIT_BRL) {
    return { ok: false, error: `O limite mínimo é R$ ${MIN_USER_LIMIT_BRL},00.` };
  }
  // Igual ou acima do teto equivale a usar o teto do servidor.
  return { ok: true, value: rounded >= capBrl ? null : rounded };
}

/** Valida o corpo do PUT. Nunca aceita limite acima do teto do servidor. */
export function parsePreferencesInput(raw: unknown, caps: ServerDailyCaps): Result<PreferencesInput> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'Payload inválido.' };
  }
  const body = raw as Record<string, unknown>;
  const day = readLimitField(body, 'dayDailyLimitBrl', caps.dayDailyBrl);
  if (!day.ok) return day;
  const night = readLimitField(body, 'nightDailyLimitBrl', caps.nightDailyBrl);
  if (!night.ok) return night;
  if (typeof body.emailReceipts !== 'boolean') {
    return { ok: false, error: 'Informe se quer receber comprovantes por e-mail.' };
  }
  return {
    ok: true,
    value: { dayDailyLimitBrl: day.value, nightDailyLimitBrl: night.value, emailReceipts: body.emailReceipts },
  };
}

function applyLimitChange(
  current: number | null,
  requested: number | null,
  pending: PendingRaise | null,
  now: Date,
): { value: number | null; pending: PendingRaise | null } {
  if (asLimit(requested) <= asLimit(current)) {
    // Redução (ou igual): vale agora e cancela qualquer aumento agendado.
    return { value: requested, pending: null };
  }
  // Aumento: mantém o limite atual e agenda o novo para daqui a 24 horas.
  if (pending && pending.valueBrl === requested) return { value: current, pending };
  return {
    value: current,
    pending: { valueBrl: requested, effectiveAtIso: new Date(now.getTime() + RAISE_DELAY_MS).toISOString() },
  };
}

export function updatePreferences(
  stored: StoredPreferences,
  input: PreferencesInput,
  now: Date,
): StoredPreferences {
  const current = materializePending(stored, now);
  const day = applyLimitChange(current.dayDailyLimitBrl, input.dayDailyLimitBrl, current.pendingDay, now);
  const night = applyLimitChange(current.nightDailyLimitBrl, input.nightDailyLimitBrl, current.pendingNight, now);
  return {
    dayDailyLimitBrl: day.value,
    nightDailyLimitBrl: night.value,
    pendingDay: day.pending,
    pendingNight: night.pending,
    emailReceipts: input.emailReceipts,
    updatedAtIso: now.toISOString(),
  };
}

/** Combina o teto do servidor com o limite do usuário para o período atual. */
export function applyUserLimits(
  limits: TransferLimits,
  prefs: StoredPreferences,
  period: LimitPeriod,
): TransferLimits {
  const userBrl = period === 'night' ? prefs.nightDailyLimitBrl : prefs.dayDailyLimitBrl;
  if (userBrl === null) return limits;
  const dailyCents = Math.min(limits.dailyCents, Math.round(userBrl * 100));
  return { dailyCents, perTransferCents: Math.min(limits.perTransferCents, dailyCents) };
}

/** Lê um documento do Firestore com tolerância a campos faltando ou inválidos. */
export function parseStoredPreferences(raw: unknown): StoredPreferences {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_PREFERENCES;
  const doc = raw as Record<string, unknown>;
  const limit = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v >= MIN_USER_LIMIT_BRL ? v : null;
  const pending = (v: unknown): PendingRaise | null => {
    if (typeof v !== 'object' || v === null) return null;
    const p = v as Record<string, unknown>;
    if (typeof p.effectiveAtIso !== 'string' || Number.isNaN(Date.parse(p.effectiveAtIso))) return null;
    return { valueBrl: limit(p.valueBrl), effectiveAtIso: p.effectiveAtIso };
  };
  return {
    dayDailyLimitBrl: limit(doc.dayDailyLimitBrl),
    nightDailyLimitBrl: limit(doc.nightDailyLimitBrl),
    emailReceipts: doc.emailReceipts !== false,
    pendingDay: pending(doc.pendingDay),
    pendingNight: pending(doc.pendingNight),
    updatedAtIso: typeof doc.updatedAtIso === 'string' ? doc.updatedAtIso : null,
  };
}
