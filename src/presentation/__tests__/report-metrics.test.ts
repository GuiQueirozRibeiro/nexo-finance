import { describe, expect, it } from 'vitest';
import { incomeCommitment, liquidityReserve, savingsRate } from '../view/dashboard/report-metrics';

const base = { consolidatedBalance: 12_000, incomeMonth: 10_000, expensesMonth: 4_000, subscriptionsMonthly: 500, cardInvoicesOpen: 1_500 };

describe('indicadores do relatório', () => {
  it('calcula com os dados do usuário', () => {
    expect(incomeCommitment(base)).toMatchObject({ value: '20%', tone: 'good' });
    expect(liquidityReserve(base)).toMatchObject({ value: '3 meses', tone: 'neutral' });
    expect(savingsRate(base)).toMatchObject({ value: '60%', tone: 'good' });
  });

  it('sem dados não inventa número', () => {
    const empty = { consolidatedBalance: 0, incomeMonth: 0, expensesMonth: 0, subscriptionsMonthly: 0, cardInvoicesOpen: 0 };
    expect(incomeCommitment(empty).value).toBe('Sem base');
    expect(liquidityReserve(empty).value).toBe('Sem base');
    expect(savingsRate(empty).value).toBe('Sem base');
  });

  it('gasto acima da renda vira alerta', () => {
    expect(savingsRate({ ...base, expensesMonth: 12_000 })).toMatchObject({ tone: 'warn' });
  });
});
