import { describe, expect, it, vi } from 'vitest';
import { resolveEffectiveLimits } from '@/server/preferences/effective-limits';
import { MemoryPreferencesStore } from '@/server/preferences/preferences-store';
import {
  DEFAULT_PREFERENCES,
  RAISE_DELAY_MS,
  applyUserLimits,
  parsePreferencesInput,
  parseStoredPreferences,
  updatePreferences,
} from '@/server/preferences/user-preferences';

vi.mock('@/server/asaas/asaas-client', () => ({ sumOutflowOnDateCents: vi.fn(async () => 0) }));

const caps = { dayDailyBrl: 200, nightDailyBrl: 50 };
const T0 = new Date('2026-12-07T15:00:00Z');

describe('preferências do usuário', () => {
  it('valida a entrada e nunca aceita acima do teto (vira null = teto)', () => {
    expect(parsePreferencesInput({ dayDailyLimitBrl: 100, nightDailyLimitBrl: null, emailReceipts: true }, caps)).toEqual({
      ok: true,
      value: { dayDailyLimitBrl: 100, nightDailyLimitBrl: null, emailReceipts: true },
    });
    const above = parsePreferencesInput({ dayDailyLimitBrl: 9_999, nightDailyLimitBrl: 50, emailReceipts: false }, caps);
    expect(above).toMatchObject({ ok: true, value: { dayDailyLimitBrl: null, nightDailyLimitBrl: null } });
    expect(parsePreferencesInput({ dayDailyLimitBrl: 0.5, emailReceipts: true }, caps)).toMatchObject({ ok: false });
    expect(parsePreferencesInput({ dayDailyLimitBrl: 'x', emailReceipts: true }, caps)).toMatchObject({ ok: false });
    expect(parsePreferencesInput({ dayDailyLimitBrl: 10 }, caps)).toMatchObject({ ok: false });
  });

  it('reduzir vale na hora; aumentar só depois de 24 horas', () => {
    const lowered = updatePreferences(DEFAULT_PREFERENCES, { dayDailyLimitBrl: 80, nightDailyLimitBrl: 20, emailReceipts: true }, T0);
    expect(lowered).toMatchObject({ dayDailyLimitBrl: 80, nightDailyLimitBrl: 20, pendingDay: null });

    const raised = updatePreferences(lowered, { dayDailyLimitBrl: 150, nightDailyLimitBrl: 10, emailReceipts: true }, T0);
    expect(raised.dayDailyLimitBrl).toBe(80); // aumento ainda não vale
    expect(raised.pendingDay).toEqual({ valueBrl: 150, effectiveAtIso: new Date(T0.getTime() + RAISE_DELAY_MS).toISOString() });
    expect(raised.nightDailyLimitBrl).toBe(10); // redução vale na hora

    // Voltar ao teto (null) também é aumento.
    const toCap = updatePreferences(lowered, { dayDailyLimitBrl: null, nightDailyLimitBrl: 20, emailReceipts: true }, T0);
    expect(toCap.dayDailyLimitBrl).toBe(80);
    expect(toCap.pendingDay?.valueBrl).toBeNull();

    // Reduzir de novo cancela o aumento agendado.
    const cancel = updatePreferences(raised, { dayDailyLimitBrl: 60, nightDailyLimitBrl: 10, emailReceipts: true }, T0);
    expect(cancel).toMatchObject({ dayDailyLimitBrl: 60, pendingDay: null });
  });

  it('aumento agendado passa a valer depois do prazo', async () => {
    const store = new MemoryPreferencesStore();
    const lowered = updatePreferences(DEFAULT_PREFERENCES, { dayDailyLimitBrl: 80, nightDailyLimitBrl: null, emailReceipts: true }, T0);
    await store.set('u1', updatePreferences(lowered, { dayDailyLimitBrl: 150, nightDailyLimitBrl: null, emailReceipts: true }, T0));
    expect((await store.get('u1', new Date(T0.getTime() + RAISE_DELAY_MS - 1))).dayDailyLimitBrl).toBe(80);
    expect((await store.get('u1', new Date(T0.getTime() + RAISE_DELAY_MS))).dayDailyLimitBrl).toBe(150);
  });

  it('aplica o menor entre teto e limite do usuário no período', () => {
    const prefs = { ...DEFAULT_PREFERENCES, dayDailyLimitBrl: 30, nightDailyLimitBrl: null };
    expect(applyUserLimits({ perTransferCents: 5_000, dailyCents: 20_000 }, prefs, 'day')).toEqual({ perTransferCents: 3_000, dailyCents: 3_000 });
    expect(applyUserLimits({ perTransferCents: 2_000, dailyCents: 5_000 }, prefs, 'night')).toEqual({ perTransferCents: 2_000, dailyCents: 5_000 });
  });

  it('documento corrompido vira padrão seguro', () => {
    expect(parseStoredPreferences({ dayDailyLimitBrl: -5, emailReceipts: 'sim', pendingDay: { effectiveAtIso: 'x' } })).toMatchObject({
      dayDailyLimitBrl: null,
      emailReceipts: true,
      pendingDay: null,
    });
  });

  it('limites efetivos usam o período de São Paulo', async () => {
    const store = new MemoryPreferencesStore();
    await store.set('u1', { ...DEFAULT_PREFERENCES, nightDailyLimitBrl: 10 });
    const env = { NEXO_LIMIT_DAILY_BRL: '200', NEXO_LIMIT_NIGHT_DAILY_BRL: '50', NEXO_LIMIT_NIGHT_PER_TRANSFER_BRL: '20' };
    const night = await resolveEffectiveLimits('u1', new Date('2026-12-07T02:00:00Z'), store, env); // 23h em SP
    expect(night).toMatchObject({ period: 'night', limits: { dailyCents: 1_000, perTransferCents: 1_000 } });
    const day = await resolveEffectiveLimits('u1', T0, store, env); // 12h em SP
    expect(day.period).toBe('day');
    expect(day.limits.dailyCents).toBe(20_000);
  });
});

describe('authorizeAndSend respeita o limite do usuário', () => {
  const user = { uid: 'titular', email: 't@x.com', emailVerified: true, isAnonymous: false, signInProvider: 'password', idToken: 't' };

  it('recusa acima do limite próprio e falha fechada se a preferência não puder ser lida', async () => {
    vi.stubEnv('NEXO_TRANSFER_ALLOWED_UIDS', 'titular');
    vi.stubEnv('NEXO_NIGHT_START_HOUR', '0');
    vi.stubEnv('NEXO_NIGHT_END_HOUR', '0');
    vi.stubEnv('NEXO_LIMIT_PER_TRANSFER_BRL', '1000');
    vi.stubEnv('NEXO_LIMIT_DAILY_BRL', '5000');
    const { authorizeAndSend } = await import('@/server/payments/outflow');
    const { MemoryOutflowLedger } = await import('@/server/payments/outflow-ledger');
    const store = new MemoryPreferencesStore();
    await store.set('titular', { ...DEFAULT_PREFERENCES, dayDailyLimitBrl: 50 });
    const send = vi.fn(async () => ({ ok: true as const, value: {} }));

    const refused = await authorizeAndSend(
      { user, asaas: null, idempotencyKey: 'pref-key-0001-abcd', resolveAmountBrl: async () => ({ ok: true, value: 80 }), send },
      new MemoryOutflowLedger(),
      store,
    );
    expect(refused).toMatchObject({ ok: false, status: 422, refusedByPolicy: true });
    expect(send).not.toHaveBeenCalled();

    const broken = { kind: 'firestore' as const, get: async () => { throw new Error('fora'); }, set: async () => undefined };
    const failed = await authorizeAndSend(
      { user, asaas: null, idempotencyKey: 'pref-key-0002-abcd', resolveAmountBrl: async () => ({ ok: true, value: 10 }), send },
      new MemoryOutflowLedger(),
      broken,
    );
    expect(failed).toMatchObject({ ok: false, status: 503 });
    expect(send).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
