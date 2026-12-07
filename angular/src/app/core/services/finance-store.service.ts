import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { type Subscription, forkJoin } from 'rxjs';
import type { StatementResponse, TransferLimitsResponse } from '../models/banking';
import { AuditTrailService } from './audit-trail.service';
import { AuthService } from './auth.service';
import { BankingApiService } from './banking-api.service';
import { RiskMonitorService, normalizeCounterpart } from './risk-monitor.service';

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Estado financeiro do console em Signals. Os KPIs são `computed()` e se
 * atualizam sozinhos quando o extrato ou os limites mudam.
 */
@Injectable({ providedIn: 'root' })
export class FinanceStoreService {
  private readonly api = inject(BankingApiService);
  private readonly risk = inject(RiskMonitorService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _statement = signal<StatementResponse | null>(null);
  private readonly _limits = signal<TransferLimitsResponse | null>(null);
  private readonly _state = signal<LoadState>('idle');
  private readonly _error = signal<string | null>(null);

  readonly statement = this._statement.asReadonly();
  readonly limits = this._limits.asReadonly();
  readonly state = this._state.asReadonly();
  readonly error = this._error.asReadonly();

  private readonly audit = inject(AuditTrailService);
  private loadSubscription: Subscription | null = null;

  constructor() {
    // Troca de usuário ou saída: nada do anterior fica na tela, nem a trilha
    // de auditoria local (a trilha do servidor, em audit_logs, continua).
    const auth = inject(AuthService);
    let lastUid: string | null | undefined;
    effect(() => {
      const uid = auth.session()?.uid ?? null;
      if (lastUid !== undefined && uid !== lastUid) {
        untracked(() => {
          this.reset();
          this.audit.clear();
        });
      }
      lastUid = uid;
    });
  }

  readonly transactions = computed(() => this._statement()?.transactions ?? []);

  readonly totalBalance = computed(() =>
    (this._statement()?.accounts ?? []).reduce((sum, acc) => sum + acc.balance, 0),
  );

  readonly incomeTotal = computed(() =>
    this.transactions().filter((t) => t.amount > 0).reduce((sum, t) => sum + t.amount, 0),
  );

  readonly outflowTotal = computed(() =>
    this.transactions().filter((t) => t.amount < 0).reduce((sum, t) => sum + Math.abs(t.amount), 0),
  );

  /** Quanto ainda pode sair hoje; `null` se o BFF não soube o total gasto. */
  readonly dailyRemaining = computed(() => {
    const limits = this._limits();
    if (!limits || limits.spentTodayBrl === null) return null;
    return Math.max(limits.dailyBrl - limits.spentTodayBrl, 0);
  });

  load(): void {
    this.loadSubscription?.unsubscribe();
    this._state.set('loading');
    this._error.set(null);
    this.loadSubscription = forkJoin({ statement: this.api.getStatement(), limits: this.api.getLimits() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ statement, limits }) => {
          this._statement.set(statement);
          this._limits.set(limits);
          this._state.set('ready');
          this.risk.evaluate(statement.transactions, {
            perTransferLimitBrl: limits.perTransferBrl,
            knownCounterparts: new Set(
              statement.transactions
                .filter((t) => t.amount > 0)
                .map((t) => normalizeCounterpart(t.merchantName))
                .filter((name) => name.length > 0),
            ),
          });
        },
        error: (err: unknown) => {
          this._state.set('error');
          this._error.set(err instanceof Error ? err.message : 'Falha ao carregar os dados.');
        },
      });
  }

  reset(): void {
    // Cancela carga em andamento: resposta atrasada do usuário anterior é descartada.
    this.loadSubscription?.unsubscribe();
    this.loadSubscription = null;
    this._statement.set(null);
    this._limits.set(null);
    this._state.set('idle');
    this._error.set(null);
    this.risk.reset();
  }

  /** Busca uma transação do extrato carregado. */
  findTransaction(id: string) {
    return this.transactions().find((t) => t.id === id) ?? null;
  }

  /** Registra uma saída recém-confirmada sem esperar novo carregamento. */
  registerOutflow(amountBrl: number): void {
    this._limits.update((limits) =>
      limits && limits.spentTodayBrl !== null
        ? { ...limits, spentTodayBrl: limits.spentTodayBrl + amountBrl }
        : limits,
    );
  }
}
