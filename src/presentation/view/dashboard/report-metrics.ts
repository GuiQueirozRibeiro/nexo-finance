/**
 * Indicadores do relatório, calculados só com os dados do usuário.
 * Sem número fixo: sem dados, o indicador diz que não há base para calcular.
 */

export interface ReportInputs {
  readonly consolidatedBalance: number;
  readonly incomeMonth: number;
  readonly expensesMonth: number;
  readonly subscriptionsMonthly: number;
  readonly cardInvoicesOpen: number;
}

export interface ReportMetric {
  readonly label: string;
  readonly value: string;
  readonly hint: string;
  readonly tone: 'good' | 'warn' | 'neutral';
}

const pct = (value: number) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/** Parte da renda do mês já comprometida com assinaturas e faturas abertas. */
export function incomeCommitment(input: ReportInputs): ReportMetric {
  if (input.incomeMonth <= 0) {
    return { label: 'Comprometimento da renda', value: 'Sem base', hint: 'Nenhuma entrada no mês', tone: 'neutral' };
  }
  const ratio = ((input.subscriptionsMonthly + input.cardInvoicesOpen) / input.incomeMonth) * 100;
  return {
    label: 'Comprometimento da renda',
    value: pct(ratio),
    hint: ratio < 30 ? 'Margem confortável (abaixo de 30%)' : ratio < 50 ? 'Atenção: entre 30% e 50%' : 'Alto: acima de 50%',
    tone: ratio < 30 ? 'good' : ratio < 50 ? 'neutral' : 'warn',
  };
}

/** Quantos meses o saldo cobre no ritmo de gastos do mês atual. */
export function liquidityReserve(input: ReportInputs): ReportMetric {
  if (input.expensesMonth <= 0) {
    return { label: 'Reserva de liquidez', value: 'Sem base', hint: 'Nenhuma despesa no mês', tone: 'neutral' };
  }
  const months = Math.max(input.consolidatedBalance, 0) / input.expensesMonth;
  return {
    label: 'Reserva de liquidez',
    value: `${months.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} meses`,
    hint: months >= 6 ? 'Cobertura recomendada (6 meses ou mais)' : 'Abaixo dos 6 meses recomendados',
    tone: months >= 6 ? 'good' : months >= 3 ? 'neutral' : 'warn',
  };
}

export function savingsRate(input: ReportInputs): ReportMetric {
  if (input.incomeMonth <= 0) {
    return { label: 'Taxa de poupança', value: 'Sem base', hint: 'Nenhuma entrada no mês', tone: 'neutral' };
  }
  const rate = ((input.incomeMonth - input.expensesMonth) / input.incomeMonth) * 100;
  return {
    label: 'Taxa de poupança',
    value: pct(rate),
    hint: rate >= 20 ? 'Acima dos 20% recomendados' : rate >= 0 ? 'Positiva, abaixo de 20%' : 'Gastos acima da renda',
    tone: rate >= 20 ? 'good' : rate >= 0 ? 'neutral' : 'warn',
  };
}
