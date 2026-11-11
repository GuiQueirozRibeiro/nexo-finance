/**
 * Alertas proativos do assistente.
 *
 * São os três gatilhos definidos para a primeira versão:
 * 1. cobrança duplicada;
 * 2. assinatura que subiu de preço;
 * 3. previsão de saldo negativo antes da próxima receita.
 *
 * Os alertas são calculados sobre os dados reais do usuário, com as mesmas
 * funções determinísticas que o assistente usa. Nenhum texto passa por modelo de
 * linguagem: o que aparece aqui é só o que os dados mostram.
 */

import {
  detectDuplicateCharges,
  detectRecurringCharges,
  projecaoDeSaldo,
} from '@/server/assistant/assistant-tools';
import type { UserFinanceData } from '@/server/finance/user-snapshot';

export type AlertKind = 'DUPLICATE_CHARGE' | 'PRICE_INCREASE' | 'NEGATIVE_BALANCE_FORECAST';

export interface ProactiveAlert {
  readonly id: string;
  readonly kind: AlertKind;
  readonly severity: 'WARNING' | 'CRITICAL';
  readonly title: string;
  readonly message: string;
  /** Pergunta pronta para o usuário aprofundar o assunto com o assistente. */
  readonly followUpQuestion: string;
}

const DUPLICATE_LOOKBACK_MONTHS = 1;
const MAX_ALERTS = 10;

const formatBrl = (value: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

const formatDate = (iso: string): string => {
  const [year, month, day] = iso.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
};

export function buildProactiveAlerts(
  data: UserFinanceData,
  now: Date,
): readonly ProactiveAlert[] {
  const alerts: ProactiveAlert[] = [];

  // 1. Saldo negativo previsto: o mais urgente, vem primeiro.
  const projection = projecaoDeSaldo({ data, now });
  if (
    projection.ficaria_negativo === true &&
    typeof projection.saldo_projetado_no_dia === 'number' &&
    typeof projection.proxima_receita_estimada_em === 'string'
  ) {
    alerts.push({
      id: `forecast-${projection.proxima_receita_estimada_em}`,
      kind: 'NEGATIVE_BALANCE_FORECAST',
      severity: 'CRITICAL',
      title: 'Saldo pode ficar negativo',
      message: `No ritmo de gasto dos últimos 30 dias, o saldo chega a ${formatBrl(projection.saldo_projetado_no_dia)} em ${formatDate(projection.proxima_receita_estimada_em)}, data estimada da próxima receita.`,
      followUpQuestion: 'Meu saldo aguenta até a próxima receita? O que posso cortar?',
    });
  }

  // 2. Cobranças duplicadas recentes.
  for (const duplicate of detectDuplicateCharges(
    data.transactions,
    now,
    DUPLICATE_LOOKBACK_MONTHS,
  )) {
    alerts.push({
      id: `duplicate-${duplicate.estabelecimento}-${duplicate.valor}-${duplicate.datas[0] ?? ''}`,
      kind: 'DUPLICATE_CHARGE',
      severity: 'CRITICAL',
      title: `Possível cobrança duplicada: ${duplicate.estabelecimento}`,
      message: `${duplicate.datas.length} lançamentos de ${formatBrl(duplicate.valor)} em ${duplicate.datas.map(formatDate).join(' e ')}.`,
      followUpQuestion: `Mostre as cobranças de ${duplicate.estabelecimento} do último mês.`,
    });
  }

  // 3. Assinaturas que subiram de preço.
  for (const charge of detectRecurringCharges(data.transactions, now)) {
    if (!charge.aumentou || charge.valor_anterior === null) continue;
    alerts.push({
      id: `price-${charge.estabelecimento}-${charge.ultima_cobranca}`,
      kind: 'PRICE_INCREASE',
      severity: 'WARNING',
      title: `${charge.estabelecimento} ficou mais caro`,
      message: `Passou de ${formatBrl(charge.valor_anterior)} para ${formatBrl(charge.valor_atual)} (${formatBrl(charge.diferenca)} a mais por cobrança).`,
      followUpQuestion: 'Quais assinaturas eu tenho e quanto somam por mês?',
    });
  }

  return alerts.slice(0, MAX_ALERTS);
}
