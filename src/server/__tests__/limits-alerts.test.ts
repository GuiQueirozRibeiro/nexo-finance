import { describe, expect, it } from 'vitest';
import { InstitutionCode, TransactionCategory } from '@/core';
import { BankAccount, Transaction } from '@/domain';
import { buildProactiveAlerts } from '@/server/assistant/alerts';
import { getAssistantName } from '@/server/assistant/system-prompt';
import { authorizeAndSend, isAccountHolder } from '@/server/payments/outflow';
import {
  isNightHour,
  loadTransferLimitConfig,
  resolveLimitsForMoment,
} from '@/server/pix/transfer-policy';

describe('limites por horário', () => {
  const config = loadTransferLimitConfig({});

  it('reconhece a janela noturna que cruza a meia-noite e a que não cruza', () => {
    expect(isNightHour(20, 20, 6)).toBe(true);
    expect(isNightHour(23, 20, 6)).toBe(true);
    expect(isNightHour(5, 20, 6)).toBe(true);
    expect(isNightHour(6, 20, 6)).toBe(false);
    expect(isNightHour(19, 20, 6)).toBe(false);
    expect(isNightHour(3, 1, 5)).toBe(true);
    expect(isNightHour(5, 1, 5)).toBe(false);
    expect(isNightHour(12, 8, 8)).toBe(false);
  });

  it('aplica limite diurno de dia e noturno de noite, no horário de Brasília', () => {
    // 15:00 UTC = 12:00 em Brasília.
    expect(resolveLimitsForMoment(new Date('2026-11-10T15:00:00Z'), config)).toEqual(
      config.base,
    );
    // 02:30 UTC = 23:30 do dia anterior em Brasília.
    expect(resolveLimitsForMoment(new Date('2026-11-10T02:30:00Z'), config)).toEqual(
      config.night,
    );
    // 08:59 UTC = 05:59 em Brasília, ainda noite; 09:00 UTC = 06:00, já dia.
    expect(resolveLimitsForMoment(new Date('2026-11-10T08:59:00Z'), config)).toEqual(
      config.night,
    );
    expect(resolveLimitsForMoment(new Date('2026-11-10T09:00:00Z'), config)).toEqual(
      config.base,
    );
    expect(config.night.perTransferCents).toBeLessThan(config.base.perTransferCents);
  });
});

describe('autorização de saídas', () => {
  const user = {
    uid: 'dono',
    email: 'dono@exemplo.com',
    emailVerified: true,
    isAnonymous: false,
    signInProvider: 'password',
    idToken: 't',
  };

  it('titular é quem está na lista e não é anônimo', () => {
    const env = { NEXO_TRANSFER_ALLOWED_UIDS: 'dono, socio' };
    expect(isAccountHolder({ uid: 'dono', isAnonymous: false }, env)).toBe(true);
    expect(isAccountHolder({ uid: 'dono', isAnonymous: true }, env)).toBe(false);
    expect(isAccountHolder({ uid: 'outro', isAnonymous: false }, env)).toBe(false);
    expect(isAccountHolder({ uid: 'dono', isAnonymous: false }, {})).toBe(false);
  });

  it('sem gateway não envia nada, e erro ao apurar o valor libera a chave para nova tentativa', async () => {
    let sendCalls = 0;
    const send = async () => {
      sendCalls += 1;
      return { ok: true as const, value: 'enviado' };
    };

    const noGateway = await authorizeAndSend({
      user,
      asaas: null,
      idempotencyKey: 'chave-sem-gateway-0001',
      resolveAmountBrl: async () => ({ ok: true, value: 10 }),
      send,
    });
    expect(noGateway.ok).toBe(false);

    const invalid = () =>
      authorizeAndSend({
        user,
        asaas: null,
        idempotencyKey: 'chave-valor-invalido-01',
        resolveAmountBrl: async () => ({
          ok: false as const,
          status: 422,
          error: 'Este QR Code não pode ser pago.',
        }),
        send,
      });
    const first = await invalid();
    const second = await invalid();
    expect(first.ok).toBe(false);
    // A segunda tentativa volta a apurar o valor em vez de receber 409.
    expect(!second.ok && second.status).toBe(422);
    expect(sendCalls).toBe(0);
  });
});

describe('alertas proativos', () => {
  const now = new Date('2026-11-10T12:00:00.000Z');
  const tx = (
    id: string,
    title: string,
    amount: number,
    dateIso: string,
    type: 'INCOME' | 'EXPENSE' = 'EXPENSE',
  ): Transaction =>
    new Transaction({
      id,
      title,
      amount,
      type,
      category: type === 'INCOME' ? TransactionCategory.SALARY : TransactionCategory.FOOD,
      institution: InstitutionCode.NUBANK,
      dateIso,
    });
  const account = (balance: number): BankAccount =>
    new BankAccount({
      id: 'a1',
      institution: InstitutionCode.NUBANK,
      nickname: 'Nubank',
      balance,
      coordinates: ['260', '0001', '1-1'],
      consentStatus: 'AUTHORIZED',
      lastSyncIso: now.toISOString(),
      colorAccentHex: '#000000',
    });

  it('gera os três alertas quando os dados mostram os três problemas', () => {
    const alerts = buildProactiveAlerts(
      {
        accounts: [account(100)],
        updatedAtIso: null,
        transactions: [
          tx('s', 'Salário', 3000, '2026-10-25T09:00:00.000Z', 'INCOME'),
          tx('d1', 'Mercado', 250, '2026-11-08T10:00:00.000Z'),
          tx('d2', 'Mercado', 250, '2026-11-09T10:00:00.000Z'),
          tx('p1', 'Streaming', 30, '2026-10-03T08:00:00.000Z'),
          tx('p2', 'Streaming', 35, '2026-11-03T08:00:00.000Z'),
        ],
      },
      now,
    );
    expect(alerts.map((alert) => alert.kind)).toEqual([
      'NEGATIVE_BALANCE_FORECAST',
      'DUPLICATE_CHARGE',
      'PRICE_INCREASE',
    ]);
    expect(alerts[1]?.message).toContain('R$');
    expect(alerts[2]?.message).toContain('30,00');
    expect(alerts.every((alert) => !alert.message.includes('—'))).toBe(true);
  });

  it('não inventa alerta quando está tudo em ordem ou não há dados', () => {
    expect(
      buildProactiveAlerts({ accounts: [], transactions: [], updatedAtIso: null }, now),
    ).toEqual([]);
    expect(
      buildProactiveAlerts(
        {
          accounts: [account(10_000)],
          updatedAtIso: null,
          transactions: [
            tx('s', 'Salário', 3000, '2026-10-25T09:00:00.000Z', 'INCOME'),
            tx('m', 'Mercado', 250, '2026-11-08T10:00:00.000Z'),
          ],
        },
        now,
      ),
    ).toEqual([]);
  });

  it('nome do assistente tem padrão e aceita troca por variável', () => {
    expect(getAssistantName({})).toBe('Tino');
    expect(getAssistantName({ NEXO_ASSISTANT_NAME: ' Lume ' })).toBe('Lume');
  });
});
