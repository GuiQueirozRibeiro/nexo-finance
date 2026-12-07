import {
  type TransferLimits,
  loadTransferLimitConfig,
  resolveLimitsForMoment,
  resolvePeriodForMoment,
} from '@/server/pix/transfer-policy';
import { type PreferencesStore, getPreferencesStore } from './preferences-store';
import { type StoredPreferences, applyUserLimits } from './user-preferences';

export interface EffectiveLimits {
  readonly limits: TransferLimits;
  readonly period: 'day' | 'night';
  readonly preferences: StoredPreferences;
}

/**
 * Limites que valem agora para o usuário: teto do servidor no período atual,
 * reduzido pelo limite próprio dele. Lança erro se as preferências não puderem
 * ser lidas; quem chama decide falhar fechado.
 */
export async function resolveEffectiveLimits(
  uid: string,
  now: Date,
  store: PreferencesStore = getPreferencesStore(),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<EffectiveLimits> {
  const config = loadTransferLimitConfig(env);
  const period = resolvePeriodForMoment(now, config);
  const preferences = await store.get(uid, now);
  return {
    limits: applyUserLimits(resolveLimitsForMoment(now, config), preferences, period),
    period,
    preferences,
  };
}
