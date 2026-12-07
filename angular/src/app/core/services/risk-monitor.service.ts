import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, type Observable, distinctUntilChanged, map } from 'rxjs';
import type { StatementTransaction } from '../models/banking';
import { type RiskAlert, type RiskDecision, riskLevelFromScore } from '../models/risk';
import { AuditTrailService } from './audit-trail.service';

/** Pontuação mínima para virar alerta (nível médio). */
export const ALERT_THRESHOLD = 40;

/** Nome em minúsculas e sem espaços nas pontas; vazio vira `''` e nunca é "conhecido". */
export function normalizeCounterpart(name: string | null | undefined): string {
  return (name ?? '').trim().toLowerCase();
}

export interface RiskRuleContext {
  /** Limite por operação vigente, em reais. */
  readonly perTransferLimitBrl: number;
  /** Contrapartes já conhecidas (nome normalizado). */
  readonly knownCounterparts: ReadonlySet<string>;
}

/**
 * Monitor antifraude com RxJS: o estado é um BehaviorSubject e as telas
 * consomem streams derivadas (pendentes, alto risco, contagem).
 */
@Injectable({ providedIn: 'root' })
export class RiskMonitorService {
  private readonly audit = inject(AuditTrailService);
  private readonly alertsSubject = new BehaviorSubject<readonly RiskAlert[]>([]);

  readonly alerts$: Observable<readonly RiskAlert[]> = this.alertsSubject.asObservable();

  readonly pending$ = this.alerts$.pipe(
    map((alerts) => alerts.filter((a) => a.decision === 'pending')),
  );

  readonly highRisk$ = this.pending$.pipe(
    map((alerts) => alerts.filter((a) => a.level === 'high')),
  );

  readonly pendingCount$ = this.pending$.pipe(
    map((alerts) => alerts.length),
    distinctUntilChanged(),
  );

  get snapshot(): readonly RiskAlert[] {
    return this.alertsSubject.value;
  }

  /**
   * Pontua uma saída de dinheiro. Regras simples e explicáveis:
   * horário noturno, valor perto do limite e contraparte nova.
   */
  score(tx: StatementTransaction, context: RiskRuleContext): { score: number; reasons: string[] } {
    const reasons: string[] = [];
    let score = 0;
    const amount = Number.isFinite(tx.amount) ? Math.abs(tx.amount) : Number.POSITIVE_INFINITY;
    const hour = saoPauloHour(tx.dateIso);

    if (hour === null) {
      // Data ilegível não pode passar como segura: sempre gera alerta para revisão.
      score += ALERT_THRESHOLD;
      reasons.push('Data da operação inválida');
    } else if (hour < 6) {
      score += 35;
      reasons.push('Operação de madrugada');
    }
    if (context.perTransferLimitBrl > 0 && amount >= context.perTransferLimitBrl * 0.8) {
      score += 40;
      reasons.push('Valor acima de 80% do limite por operação');
    }
    const counterpart = normalizeCounterpart(tx.merchantName);
    if (!counterpart || !context.knownCounterparts.has(counterpart)) {
      score += 25;
      reasons.push(counterpart ? 'Contraparte nova' : 'Contraparte sem identificação');
    }
    return { score: Math.min(score, 100), reasons };
  }

  /** Avalia as saídas do extrato e publica um alerta para cada uma com risco. */
  evaluate(transactions: readonly StatementTransaction[], context: RiskRuleContext): readonly RiskAlert[] {
    const existing = new Set(this.snapshot.map((a) => a.transactionId));
    const created: RiskAlert[] = [];
    for (const tx of transactions) {
      if (tx.amount >= 0 || existing.has(tx.id)) continue;
      const { score, reasons } = this.score(tx, context);
      if (score < ALERT_THRESHOLD) continue;
      created.push({
        id: `risk-${tx.id}`,
        transactionId: tx.id,
        description: `${tx.title} para ${tx.merchantName}`,
        amountBrl: Math.abs(tx.amount),
        score,
        level: riskLevelFromScore(score),
        reasons,
        createdAtIso: new Date().toISOString(),
        decision: 'pending',
      });
    }
    if (created.length > 0) {
      this.alertsSubject.next([...created, ...this.snapshot]);
    }
    return created;
  }

  decide(alertId: string, decision: Exclude<RiskDecision, 'pending'>): boolean {
    const target = this.snapshot.find((a) => a.id === alertId);
    if (!target || target.decision !== 'pending') return false;
    this.alertsSubject.next(
      this.snapshot.map((a) => (a.id === alertId ? { ...a, decision } : a)),
    );
    this.audit.recordSecurity(`risk.${decision}:${target.transactionId}`);
    return true;
  }

  reset(): void {
    this.alertsSubject.next([]);
  }
}

const SP_HOUR = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  hour: 'numeric',
  hourCycle: 'h23',
});

/** Hora no fuso de São Paulo, o mesmo usado pelos limites noturnos do BFF. */
function saoPauloHour(iso: string): number | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return Number(SP_HOUR.format(date));
}
