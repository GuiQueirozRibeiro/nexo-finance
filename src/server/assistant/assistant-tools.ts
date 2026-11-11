/**
 * Funções que o assistente pode chamar.
 *
 * Princípio: o modelo de linguagem nunca faz conta. Todo número que aparece em
 * uma resposta sai daqui, calculado de forma determinística sobre os dados reais
 * do usuário (conta Nexo e bancos conectados via Open Finance). O modelo escolhe
 * qual função chamar e redige o texto.
 *
 * Nenhuma função executa movimentação. `preparar_pix` apenas monta uma proposta
 * que o aplicativo exibe para o usuário confirmar com biometria.
 */

import { type TransactionCategory, getCategoryLabel } from '@/core';
import type { Transaction } from '@/domain';
import type { UserFinanceData } from '@/server/finance/user-snapshot';

export const DEFAULT_HISTORY_MONTHS = 3;
export const MAX_HISTORY_MONTHS = 12;
const MAX_SEARCH_RESULTS = 50;
const MAX_SIMULATION_MONTHS = 120;
const DUPLICATE_WINDOW_DAYS = 3;
const DAY_MS = 86_400_000;

export interface AssistantAction {
  readonly kind: 'PIX_TRANSFER';
  readonly pixKey: string;
  readonly amountBrl: number;
  readonly description: string;
}

export interface AssistantToolContext {
  readonly data: UserFinanceData;
  readonly now: Date;
  /** CDI anualizado (% a.a.) publicado pelo Banco Central. `null` se indisponível. */
  readonly fetchCdiAnnualPercent: () => Promise<number | null>;
}

export interface ToolOutcome {
  readonly result: Record<string, unknown>;
  readonly action?: AssistantAction;
}

export interface AssistantToolDeclaration {
  readonly name: string;
  readonly description: string;
  readonly parametersJsonSchema: Record<string, unknown>;
}

const MONTHS_PARAM = {
  type: 'integer',
  description: `Quantos meses de histórico considerar (1 a ${MAX_HISTORY_MONTHS}). Padrão ${DEFAULT_HISTORY_MONTHS}. Só use mais de ${DEFAULT_HISTORY_MONTHS} se o usuário pedir um período maior.`,
};

export const ASSISTANT_TOOL_DECLARATIONS: readonly AssistantToolDeclaration[] = [
  {
    name: 'visao_geral',
    description:
      'Saldo de cada conta conectada, saldo consolidado, receitas, despesas, fluxo líquido e taxa de poupança no período.',
    parametersJsonSchema: {
      type: 'object',
      properties: { meses: MONTHS_PARAM },
    },
  },
  {
    name: 'gastos_por_categoria',
    description:
      'Total gasto por categoria no período, com percentual sobre as despesas e quantidade de lançamentos.',
    parametersJsonSchema: {
      type: 'object',
      properties: { meses: MONTHS_PARAM },
    },
  },
  {
    name: 'evolucao_mensal',
    description:
      'Receitas e despesas somadas por mês do calendário. Use para comparar um mês com outro.',
    parametersJsonSchema: {
      type: 'object',
      properties: { meses: MONTHS_PARAM },
    },
  },
  {
    name: 'buscar_transacoes',
    description:
      'Lista lançamentos filtrando por texto (estabelecimento ou título), categoria e tipo. Devolve também a soma dos encontrados.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        texto: {
          type: 'string',
          description: 'Trecho do nome do estabelecimento ou do título, por exemplo "ifood".',
        },
        categoria: {
          type: 'string',
          enum: [
            'HOUSING',
            'FOOD',
            'TRANSPORT',
            'SUBSCRIPTIONS',
            'HEALTH',
            'SALARY',
            'INVESTMENTS',
            'PIX',
          ],
        },
        tipo: { type: 'string', enum: ['RECEITA', 'DESPESA'] },
        meses: MONTHS_PARAM,
        limite: {
          type: 'integer',
          description: `Máximo de lançamentos devolvidos (até ${MAX_SEARCH_RESULTS}).`,
        },
      },
    },
  },
  {
    name: 'assinaturas_recorrentes',
    description:
      'Cobranças que se repetem todo mês, com valor atual, valor anterior e indicação de aumento de preço.',
    parametersJsonSchema: { type: 'object', properties: {} },
  },
  {
    name: 'cobrancas_duplicadas',
    description: `Lançamentos de mesmo valor no mesmo estabelecimento com até ${DUPLICATE_WINDOW_DAYS} dias de diferença.`,
    parametersJsonSchema: {
      type: 'object',
      properties: { meses: MONTHS_PARAM },
    },
  },
  {
    name: 'projecao_de_saldo',
    description:
      'Projeta o saldo consolidado até a próxima receita recorrente, usando o gasto médio diário dos últimos 30 dias.',
    parametersJsonSchema: { type: 'object', properties: {} },
  },
  {
    name: 'simular_investimento',
    description:
      'Simula renda fixa atrelada ao CDI com a taxa real do Banco Central. Devolve valor bruto, imposto de renda e valor líquido.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        aporte_inicial: { type: 'number', description: 'Valor inicial em reais.' },
        aporte_mensal: { type: 'number', description: 'Aporte mensal em reais.' },
        meses: {
          type: 'integer',
          description: `Prazo em meses (1 a ${MAX_SIMULATION_MONTHS}).`,
        },
        percentual_cdi: {
          type: 'number',
          description: 'Percentual do CDI do produto, por exemplo 100 ou 110. Aceita de 50 a 150.',
        },
      },
      required: ['meses'],
    },
  },
  {
    name: 'preparar_pix',
    description:
      'Monta uma proposta de PIX para o usuário revisar e confirmar com biometria no aplicativo. Não envia dinheiro.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        chave: { type: 'string', description: 'Chave PIX de destino.' },
        valor: { type: 'number', description: 'Valor em reais.' },
        descricao: { type: 'string' },
      },
      required: ['chave', 'valor'],
    },
  },
];

// ---------------------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------------------

function toCents(brl: number): number {
  return Math.round(brl * 100);
}

function toBrl(cents: number): number {
  return Math.round(cents) / 100;
}

function readNumber(args: Record<string, unknown>, key: string): number | null {
  const value = args[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readString(args: Record<string, unknown>, key: string): string | null {
  const value = args[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

export function clampMonths(raw: number | null): number {
  if (raw === null) return DEFAULT_HISTORY_MONTHS;
  return Math.min(MAX_HISTORY_MONTHS, Math.max(1, Math.trunc(raw)));
}

function periodStart(now: Date, months: number): Date {
  const start = new Date(now.getTime());
  start.setMonth(start.getMonth() - months);
  return start;
}

function txTime(tx: Transaction): number {
  const time = new Date(tx.dateIso).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function inPeriod(
  transactions: readonly Transaction[],
  now: Date,
  months: number,
): readonly Transaction[] {
  const from = periodStart(now, months).getTime();
  const to = now.getTime();
  return transactions.filter((tx) => {
    const time = txTime(tx);
    return time >= from && time <= to;
  });
}

function sumCents(transactions: readonly Transaction[]): number {
  return transactions.reduce((sum, tx) => sum + toCents(tx.amount), 0);
}

function describePeriod(now: Date, months: number): Record<string, unknown> {
  return {
    meses: months,
    de: periodStart(now, months).toISOString().slice(0, 10),
    ate: now.toISOString().slice(0, 10),
  };
}

function merchantKey(tx: Transaction): string {
  return tx.merchantName.trim().toLowerCase().replace(/\s+/g, ' ');
}

function serializeTx(tx: Transaction): Record<string, unknown> {
  return {
    data: tx.dateIso.slice(0, 10),
    titulo: tx.title,
    estabelecimento: tx.merchantName,
    valor: tx.amount,
    tipo: tx.isIncome ? 'RECEITA' : 'DESPESA',
    categoria: tx.categoryLabel,
    instituicao: tx.institution,
  };
}

// ---------------------------------------------------------------------------
// Funções
// ---------------------------------------------------------------------------

function visaoGeral(ctx: AssistantToolContext, months: number): Record<string, unknown> {
  const txs = inPeriod(ctx.data.transactions, ctx.now, months);
  const incomeCents = sumCents(txs.filter((tx) => tx.isIncome));
  const expenseCents = sumCents(txs.filter((tx) => tx.isExpense));
  const authorized = ctx.data.accounts.filter((acc) => acc.isAuthorized);
  const consolidatedCents = authorized.reduce(
    (sum, acc) => sum + toCents(acc.balance),
    0,
  );

  return {
    periodo: describePeriod(ctx.now, months),
    dados_atualizados_em: ctx.data.updatedAtIso,
    saldo_consolidado: toBrl(consolidatedCents),
    contas: ctx.data.accounts.map((acc) => ({
      apelido: acc.nickname,
      instituicao: acc.institutionName,
      saldo: acc.balance,
      consentimento: acc.consentStatus,
      ultima_sincronizacao: acc.lastSyncIso,
    })),
    receitas: toBrl(incomeCents),
    despesas: toBrl(expenseCents),
    fluxo_liquido: toBrl(incomeCents - expenseCents),
    taxa_de_poupanca_percentual:
      incomeCents > 0
        ? Number((((incomeCents - expenseCents) / incomeCents) * 100).toFixed(1))
        : null,
    quantidade_de_lancamentos: txs.length,
  };
}

function gastosPorCategoria(
  ctx: AssistantToolContext,
  months: number,
): Record<string, unknown> {
  const expenses = inPeriod(ctx.data.transactions, ctx.now, months).filter(
    (tx) => tx.isExpense,
  );
  const totalCents = sumCents(expenses);
  const byCategory = new Map<TransactionCategory, { cents: number; count: number }>();
  for (const tx of expenses) {
    const current = byCategory.get(tx.category) ?? { cents: 0, count: 0 };
    byCategory.set(tx.category, {
      cents: current.cents + toCents(tx.amount),
      count: current.count + 1,
    });
  }

  const categorias = [...byCategory.entries()]
    .sort((a, b) => b[1].cents - a[1].cents)
    .map(([category, info]) => ({
      categoria: getCategoryLabel(category),
      total: toBrl(info.cents),
      percentual_das_despesas:
        totalCents > 0 ? Number(((info.cents / totalCents) * 100).toFixed(1)) : 0,
      lancamentos: info.count,
    }));

  return {
    periodo: describePeriod(ctx.now, months),
    total_de_despesas: toBrl(totalCents),
    categorias,
  };
}

function evolucaoMensal(
  ctx: AssistantToolContext,
  months: number,
): Record<string, unknown> {
  const txs = inPeriod(ctx.data.transactions, ctx.now, months);
  const byMonth = new Map<string, { income: number; expense: number }>();
  for (const tx of txs) {
    const key = tx.dateIso.slice(0, 7);
    const current = byMonth.get(key) ?? { income: 0, expense: 0 };
    if (tx.isIncome) current.income += toCents(tx.amount);
    if (tx.isExpense) current.expense += toCents(tx.amount);
    byMonth.set(key, current);
  }

  return {
    periodo: describePeriod(ctx.now, months),
    meses: [...byMonth.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, info]) => ({
        mes: month,
        receitas: toBrl(info.income),
        despesas: toBrl(info.expense),
        fluxo_liquido: toBrl(info.income - info.expense),
      })),
  };
}

function buscarTransacoes(
  ctx: AssistantToolContext,
  args: Record<string, unknown>,
): Record<string, unknown> {
  const months = clampMonths(readNumber(args, 'meses'));
  const text = readString(args, 'texto');
  const category = readString(args, 'categoria');
  const type = readString(args, 'tipo');
  const limit = Math.min(
    MAX_SEARCH_RESULTS,
    Math.max(1, Math.trunc(readNumber(args, 'limite') ?? 20)),
  );

  const matches = inPeriod(ctx.data.transactions, ctx.now, months)
    .filter((tx) => (text ? tx.matchesSearchQuery(text) : true))
    .filter((tx) => (category ? tx.category === category : true))
    .filter((tx) => {
      if (type === 'RECEITA') return tx.isIncome;
      if (type === 'DESPESA') return tx.isExpense;
      return true;
    })
    .sort((a, b) => txTime(b) - txTime(a));

  return {
    periodo: describePeriod(ctx.now, months),
    encontrados: matches.length,
    soma: toBrl(sumCents(matches)),
    exibindo: Math.min(limit, matches.length),
    lancamentos: matches.slice(0, limit).map(serializeTx),
  };
}

export interface RecurringCharge {
  readonly estabelecimento: string;
  readonly valor_atual: number;
  readonly valor_anterior: number | null;
  readonly aumentou: boolean;
  readonly diferenca: number;
  readonly meses_observados: number;
  readonly ultima_cobranca: string;
}

/**
 * Uma cobrança é recorrente quando o mesmo estabelecimento aparece em pelo menos
 * dois meses diferentes do calendário nos últimos seis meses.
 */
export function detectRecurringCharges(
  transactions: readonly Transaction[],
  now: Date,
): readonly RecurringCharge[] {
  const expenses = inPeriod(transactions, now, 6).filter((tx) => tx.isExpense);
  const byMerchant = new Map<string, Transaction[]>();
  for (const tx of expenses) {
    const key = merchantKey(tx);
    byMerchant.set(key, [...(byMerchant.get(key) ?? []), tx]);
  }

  const result: RecurringCharge[] = [];
  for (const group of byMerchant.values()) {
    const sorted = [...group].sort((a, b) => txTime(a) - txTime(b));
    const distinctMonths = new Set(sorted.map((tx) => tx.dateIso.slice(0, 7)));
    if (distinctMonths.size < 2) continue;

    const latest = sorted[sorted.length - 1];
    if (!latest) continue;
    // Valor anterior: a cobrança mais recente de um mês diferente do último.
    const previous = [...sorted]
      .reverse()
      .find((tx) => tx.dateIso.slice(0, 7) !== latest.dateIso.slice(0, 7));

    const diffCents = previous ? toCents(latest.amount) - toCents(previous.amount) : 0;
    result.push({
      estabelecimento: latest.merchantName,
      valor_atual: latest.amount,
      valor_anterior: previous ? previous.amount : null,
      aumentou: diffCents > 0,
      diferenca: toBrl(diffCents),
      meses_observados: distinctMonths.size,
      ultima_cobranca: latest.dateIso.slice(0, 10),
    });
  }

  return result.sort((a, b) => b.valor_atual - a.valor_atual);
}

export interface DuplicateCharge {
  readonly estabelecimento: string;
  readonly valor: number;
  readonly datas: readonly string[];
}

export function detectDuplicateCharges(
  transactions: readonly Transaction[],
  now: Date,
  months: number,
): readonly DuplicateCharge[] {
  const expenses = inPeriod(transactions, now, months)
    .filter((tx) => tx.isExpense)
    .sort((a, b) => txTime(a) - txTime(b));

  const byKey = new Map<string, Transaction[]>();
  for (const tx of expenses) {
    const key = `${merchantKey(tx)}__${toCents(tx.amount)}`;
    byKey.set(key, [...(byKey.get(key) ?? []), tx]);
  }

  const result: DuplicateCharge[] = [];
  for (const group of byKey.values()) {
    // Só conta como duplicidade quando as cobranças estão próximas no tempo;
    // a mesma mensalidade em meses diferentes não entra.
    const close = group.filter((tx, index) => {
      const prev = group[index - 1];
      const next = group[index + 1];
      const nearPrev =
        prev !== undefined && txTime(tx) - txTime(prev) <= DUPLICATE_WINDOW_DAYS * DAY_MS;
      const nearNext =
        next !== undefined && txTime(next) - txTime(tx) <= DUPLICATE_WINDOW_DAYS * DAY_MS;
      return nearPrev || nearNext;
    });
    const first = close[0];
    if (close.length >= 2 && first) {
      result.push({
        estabelecimento: first.merchantName,
        valor: first.amount,
        datas: close.map((tx) => tx.dateIso.slice(0, 10)),
      });
    }
  }
  return result;
}

export function projecaoDeSaldo(
  ctx: Pick<AssistantToolContext, 'data' | 'now'>,
): Record<string, unknown> {
  const authorized = ctx.data.accounts.filter((acc) => acc.isAuthorized);
  const balanceCents = authorized.reduce((sum, acc) => sum + toCents(acc.balance), 0);

  const last30 = ctx.data.transactions.filter((tx) => {
    const age = ctx.now.getTime() - txTime(tx);
    return age >= 0 && age <= 30 * DAY_MS;
  });
  const dailyExpenseCents = sumCents(last30.filter((tx) => tx.isExpense)) / 30;

  // Próxima receita: dia do mês da receita mais alta dos últimos seis meses.
  const incomes = inPeriod(ctx.data.transactions, ctx.now, 6).filter((tx) => tx.isIncome);
  const mainIncome = [...incomes].sort((a, b) => b.amount - a.amount)[0];
  if (!mainIncome) {
    return {
      saldo_consolidado: toBrl(balanceCents),
      gasto_medio_diario: toBrl(dailyExpenseCents),
      aviso: 'Não há receita registrada nos últimos seis meses para estimar a próxima entrada.',
    };
  }

  const payDay = new Date(mainIncome.dateIso).getDate();
  const next = new Date(ctx.now.getFullYear(), ctx.now.getMonth(), payDay);
  if (next.getTime() <= ctx.now.getTime()) {
    next.setMonth(next.getMonth() + 1);
  }
  const daysUntil = Math.max(1, Math.ceil((next.getTime() - ctx.now.getTime()) / DAY_MS));
  const projectedCents = balanceCents - dailyExpenseCents * daysUntil;

  return {
    saldo_consolidado: toBrl(balanceCents),
    gasto_medio_diario: toBrl(dailyExpenseCents),
    proxima_receita_estimada_em: next.toISOString().slice(0, 10),
    dias_ate_la: daysUntil,
    receita_de_referencia: {
      titulo: mainIncome.title,
      valor: mainIncome.amount,
    },
    saldo_projetado_no_dia: toBrl(projectedCents),
    ficaria_negativo: projectedCents < 0,
    premissa:
      'Mantém o gasto médio diário dos últimos 30 dias e não considera receitas antes da data estimada.',
  };
}

/** Alíquota regressiva do imposto de renda sobre renda fixa, por prazo em dias. */
export function incomeTaxRateForDays(days: number): number {
  if (days <= 180) return 0.225;
  if (days <= 360) return 0.2;
  if (days <= 720) return 0.175;
  return 0.15;
}

async function simularInvestimento(
  ctx: AssistantToolContext,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const months = Math.trunc(readNumber(args, 'meses') ?? 0);
  if (months < 1 || months > MAX_SIMULATION_MONTHS) {
    return { erro: `Informe um prazo entre 1 e ${MAX_SIMULATION_MONTHS} meses.` };
  }
  const initial = Math.max(0, readNumber(args, 'aporte_inicial') ?? 0);
  const monthly = Math.max(0, readNumber(args, 'aporte_mensal') ?? 0);
  if (initial === 0 && monthly === 0) {
    return { erro: 'Informe um aporte inicial ou um aporte mensal.' };
  }
  const cdiShare = readNumber(args, 'percentual_cdi') ?? 100;
  if (cdiShare < 50 || cdiShare > 150) {
    return { erro: 'O percentual do CDI precisa estar entre 50 e 150.' };
  }

  const cdiAnnual = await ctx.fetchCdiAnnualPercent();
  if (cdiAnnual === null) {
    return {
      erro: 'Não foi possível obter a taxa CDI no Banco Central agora. Tente novamente em instantes.',
    };
  }

  const effectiveAnnual = (cdiAnnual / 100) * (cdiShare / 100);
  const monthlyRate = Math.pow(1 + effectiveAnnual, 1 / 12) - 1;

  let balance = initial;
  for (let month = 0; month < months; month += 1) {
    balance = balance * (1 + monthlyRate) + monthly;
  }

  const invested = initial + monthly * months;
  const grossGain = balance - invested;
  const taxRate = incomeTaxRateForDays(months * 30);
  const tax = Math.max(0, grossGain) * taxRate;

  return {
    cdi_anual_percentual: cdiAnnual,
    fonte_da_taxa: 'Banco Central do Brasil, série SGS 4389 (CDI anualizado base 252)',
    percentual_do_cdi: cdiShare,
    prazo_meses: months,
    total_investido: toBrl(toCents(invested)),
    valor_bruto: toBrl(toCents(balance)),
    rendimento_bruto: toBrl(toCents(grossGain)),
    aliquota_ir_percentual: taxRate * 100,
    imposto_de_renda: toBrl(toCents(tax)),
    valor_liquido: toBrl(toCents(balance - tax)),
    premissas:
      'Taxa CDI de hoje mantida constante por todo o prazo; imposto calculado pela alíquota do prazo final sobre o rendimento total; produtos isentos (LCI, LCA) não pagam esse imposto.',
  };
}

function prepararPix(args: Record<string, unknown>): ToolOutcome {
  const key = readString(args, 'chave');
  const amount = readNumber(args, 'valor');
  if (!key || key.length > 140) {
    return { result: { erro: 'Informe a chave PIX de destino.' } };
  }
  if (amount === null || amount <= 0) {
    return { result: { erro: 'Informe um valor maior que zero.' } };
  }
  const cents = toCents(amount);
  const description = (readString(args, 'descricao') ?? 'PIX Nexo').slice(0, 140);

  return {
    result: {
      status: 'AGUARDANDO_CONFIRMACAO_DO_USUARIO',
      observacao:
        'A proposta foi exibida no aplicativo. O envio só acontece se o usuário confirmar com biometria, e ainda passa pelos limites do servidor.',
      chave: key,
      valor: toBrl(cents),
    },
    action: {
      kind: 'PIX_TRANSFER',
      pixKey: key,
      amountBrl: toBrl(cents),
      description,
    },
  };
}

// ---------------------------------------------------------------------------
// Despachante
// ---------------------------------------------------------------------------

export async function runAssistantTool(
  name: string,
  rawArgs: unknown,
  ctx: AssistantToolContext,
): Promise<ToolOutcome> {
  const args: Record<string, unknown> =
    typeof rawArgs === 'object' && rawArgs !== null
      ? (rawArgs as Record<string, unknown>)
      : {};
  const months = clampMonths(readNumber(args, 'meses'));

  switch (name) {
    case 'visao_geral':
      return { result: visaoGeral(ctx, months) };
    case 'gastos_por_categoria':
      return { result: gastosPorCategoria(ctx, months) };
    case 'evolucao_mensal':
      return { result: evolucaoMensal(ctx, months) };
    case 'buscar_transacoes':
      return { result: buscarTransacoes(ctx, args) };
    case 'assinaturas_recorrentes': {
      const charges = detectRecurringCharges(ctx.data.transactions, ctx.now);
      return {
        result: {
          total_mensal: toBrl(
            charges.reduce((sum, item) => sum + toCents(item.valor_atual), 0),
          ),
          assinaturas: charges,
        },
      };
    }
    case 'cobrancas_duplicadas':
      return {
        result: {
          periodo: describePeriod(ctx.now, months),
          duplicidades: detectDuplicateCharges(ctx.data.transactions, ctx.now, months),
        },
      };
    case 'projecao_de_saldo':
      return { result: projecaoDeSaldo(ctx) };
    case 'simular_investimento':
      return { result: await simularInvestimento(ctx, args) };
    case 'preparar_pix':
      return prepararPix(args);
    default:
      return { result: { erro: `Função desconhecida: ${name}` } };
  }
}
