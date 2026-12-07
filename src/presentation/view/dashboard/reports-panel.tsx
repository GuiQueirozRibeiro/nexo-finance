'use client';

import { AlertTriangle, ArrowRight, Download, PieChart } from 'lucide-react';
import type { DeepReadonly, TransactionCategory } from '@/core';
import type { FinanceViewState } from '@/presentation/viewmodel/finance.viewmodel';
import { incomeCommitment, liquidityReserve, savingsRate } from './report-metrics';

export interface ReportsPanelProps {
  readonly state: DeepReadonly<FinanceViewState>;
  readonly healthScore: number;
  readonly spentByCategory: ReadonlyMap<TransactionCategory, number>;
  readonly formatCurrency: (value: number) => string;
  readonly onAskAssistant: (question: string) => void;
  readonly onExportCsv: () => void;
  readonly onExportOfx: () => void;
}

const toneClass = { good: 'text-emerald-500', warn: 'text-[#ff5500]', neutral: 'nexo-text-secondary' } as const;

/** Relatórios: todos os números saem dos dados reais do usuário (Firestore). */
export function ReportsPanel({
  state,
  healthScore,
  spentByCategory,
  formatCurrency,
  onAskAssistant,
  onExportCsv,
  onExportOfx,
}: ReportsPanelProps) {
  const summary = state.summary;
  const subscriptionsMonthly = state.subscriptions.reduce((sum, s) => sum + s.monthlyAmount, 0);
  const cardInvoicesOpen = state.creditCards.reduce((sum, c) => sum + c.usedAmount, 0);
  const inputs = {
    consolidatedBalance: summary?.consolidatedBalance ?? 0,
    incomeMonth: summary?.totalIncomeMonth ?? 0,
    expensesMonth: summary?.totalExpensesMonth ?? 0,
    subscriptionsMonthly,
    cardInvoicesOpen,
  };
  // Sem lançamentos, os alertas do motor seriam ruído (ex.: "poupança de 0%").
  const insights = state.transactions.length > 0 ? (summary?.insights ?? []) : [];
  const metrics = [savingsRate(inputs), incomeCommitment(inputs), liquidityReserve(inputs)];
  const hasData = state.transactions.length > 0;
  const topCategories = [...(summary?.categoryBreakdown ?? [])]
    .filter((item) => item.totalSpent > 0)
    .sort((a, b) => b.totalSpent - a.totalSpent)
    .slice(0, 6);

  return (
    <div className="space-y-8">
      <section className="rounded-3xl nexo-card p-6 sm:p-8 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="text-xs uppercase tracking-wider text-[#ff5500] font-medium block mb-1">Relatórios</span>
            <h2 className="font-heading text-2xl">Diagnóstico do mês</h2>
            <p className="text-xs nexo-text-muted mt-1 max-w-2xl">
              Calculado com suas contas, extrato, cartões e assinaturas salvos na nuvem.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onExportCsv} className="inline-flex items-center gap-1.5 rounded-full nexo-elevated px-4 py-2 text-xs font-medium hover:text-[#ff5500]">
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
            <button type="button" onClick={onExportOfx} className="inline-flex items-center gap-1.5 rounded-full nexo-elevated px-4 py-2 text-xs font-medium hover:text-[#ff5500]">
              <Download className="h-3.5 w-3.5" /> OFX
            </button>
            <button
              type="button"
              onClick={() => onAskAssistant('Faça um resumo executivo da minha saúde financeira deste mês.')}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#ff5500] px-4 py-2 text-xs font-medium text-white"
            >
              Pedir análise ao assistente
            </button>
          </div>
        </div>

        {!hasData && (
          <p className="rounded-2xl nexo-elevated p-4 text-xs nexo-text-secondary" role="status">
            Ainda não há lançamentos. Os indicadores aparecem conforme você registra transações ou conecta contas.
          </p>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-4 border-t border-[var(--border-subtle)]">
          <div className="rounded-2xl nexo-elevated p-4">
            <span className="text-xs nexo-text-muted block mb-1">Saúde financeira</span>
            <p className="font-heading text-2xl text-[#ff5500]">
              {healthScore}
              <span className="text-xs font-normal text-zinc-400">/100</span>
            </p>
            <p className="text-[11px] nexo-text-secondary mt-1">Entradas contra saídas do mês</p>
          </div>
          {metrics.map((m) => (
            <div key={m.label} className="rounded-2xl nexo-elevated p-4">
              <span className="text-xs nexo-text-muted block mb-1">{m.label}</span>
              <p className="font-heading text-2xl">{m.value}</p>
              <p className={`text-[11px] mt-1 ${toneClass[m.tone]}`}>{m.hint}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-2xl nexo-elevated p-4">
            <span className="nexo-text-muted block">Entradas no mês</span>
            <strong className="font-heading text-base">{formatCurrency(inputs.incomeMonth)}</strong>
          </div>
          <div className="rounded-2xl nexo-elevated p-4">
            <span className="nexo-text-muted block">Saídas no mês</span>
            <strong className="font-heading text-base">{formatCurrency(inputs.expensesMonth)}</strong>
          </div>
          <div className="rounded-2xl nexo-elevated p-4">
            <span className="nexo-text-muted block">Assinaturas (mês / 12 meses)</span>
            <strong className="font-heading text-base">
              {formatCurrency(subscriptionsMonthly)} / {formatCurrency(subscriptionsMonthly * 12)}
            </strong>
          </div>
        </div>
      </section>

      <section className="rounded-3xl nexo-card p-6 space-y-4">
        <h3 className="font-heading text-base flex items-center gap-2">
          <PieChart className="h-4 w-4 text-[#ff5500]" /> Gastos por categoria
        </h3>
        {topCategories.length === 0 ? (
          <p className="text-xs nexo-text-muted">Sem despesas no período.</p>
        ) : (
          <div className="space-y-3">
            {topCategories.map((item) => (
              <div key={item.category} className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span>{item.label}</span>
                  <span className="font-heading">
                    {formatCurrency(item.totalSpent)} ({item.percentageOfExpenses.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-black/10 dark:bg-white/5 overflow-hidden">
                  <div className="h-full bg-[#ff5500]" style={{ width: `${Math.min(100, item.percentageOfExpenses)}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h3 className="font-heading text-base">Alertas encontrados nos seus dados</h3>
        {insights.length === 0 ? (
          <p className="rounded-3xl nexo-card p-5 text-xs nexo-text-muted">Nenhum alerta no momento.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {insights.map((ins) => (
              <div key={ins.id} className="rounded-3xl nexo-card p-5 space-y-3 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-[#ff5500] shrink-0" />
                    <h4 className="font-medium text-xs">{ins.title}</h4>
                  </div>
                  <p className="text-xs nexo-text-secondary leading-relaxed">{ins.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onAskAssistant(`Como resolver este alerta: ${ins.title}?`)}
                  className="inline-flex items-center gap-1.5 text-xs text-[#ff5500] font-medium hover:underline pt-2 border-t border-[var(--border-subtle)]"
                >
                  Perguntar ao assistente <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-3xl nexo-card p-6 space-y-5">
        <div>
          <h3 className="font-heading text-base mb-1">Execução por centro de custo</h3>
          <p className="text-xs nexo-text-muted">Gasto do mês contra o teto de alerta de cada centro.</p>
        </div>
        {state.costCenters.length === 0 ? (
          <p className="text-xs nexo-text-muted">Nenhum centro de custo cadastrado. Crie um em Centros de Custo.</p>
        ) : (
          <div className="space-y-4">
            {state.costCenters.map((cc) => {
              const spent = spentByCategory.get(cc.category) ?? 0;
              const evaluation = cc.evaluateSpend(spent);
              const over = evaluation.status !== 'WITHIN_IDEAL';
              return (
                <div key={cc.id} className="rounded-2xl nexo-elevated p-4 space-y-2 text-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <div>
                      <span className="font-medium text-sm block">{cc.costCenterName}</span>
                      <span className="nexo-text-muted">
                        {cc.responsibleArea} · {cc.categoryLabel}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-heading">
                        {formatCurrency(spent)} / {formatCurrency(cc.maxAlertCeiling)}
                      </span>
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${over ? 'bg-[#ff5500]/15 text-[#ff5500]' : 'nexo-card'}`}>
                        {evaluation.status === 'EXCEEDED' ? 'Acima do teto' : evaluation.status === 'NEAR_LIMIT' ? 'Perto do teto' : 'Dentro da meta'}
                      </span>
                    </div>
                  </div>
                  <div className="h-2 w-full rounded-full bg-black/10 dark:bg-white/5 overflow-hidden">
                    <div className={`h-full ${over ? 'bg-[#ff5500]' : 'bg-zinc-400 dark:bg-zinc-600'}`} style={{ width: `${Math.min(100, evaluation.usagePercentOfCeiling)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
