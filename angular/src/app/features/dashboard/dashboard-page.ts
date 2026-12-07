import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { BankingApiService } from '../../core/services/banking-api.service';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { RiskMonitorService } from '../../core/services/risk-monitor.service';
import { KpiCard } from '../../shared/components/kpi-card/kpi-card';
import { RiskBadge } from '../../shared/components/risk-badge/risk-badge';
import { RiskHighlightDirective } from '../../shared/directives/risk-highlight.directive';
import { BrlCurrencyPipe, formatBrl } from '../../shared/pipes/brl-currency.pipe';

@Component({
  selector: 'nexo-dashboard-page',
  imports: [
    RouterLink,
    MatCardModule,
    MatButtonModule,
    MatProgressBarModule,
    KpiCard,
    RiskBadge,
    RiskHighlightDirective,
    BrlCurrencyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-page.html',
  styleUrl: './dashboard-page.css',
})
export class DashboardPage {
  protected readonly auth = inject(AuthService);
  protected readonly store = inject(FinanceStoreService);
  private readonly router = inject(Router);
  private readonly api = inject(BankingApiService);

  /** Preenchido pelo `roleGuard` quando o papel não abre uma tela. */
  readonly negado = input<string>();

  protected readonly isAdmin = computed(() => this.auth.hasAnyRole(['admin_banco']));

  protected readonly recentAlerts = toSignal(
    inject(RiskMonitorService).pending$.pipe(map((alerts) => alerts.slice(0, 3))),
    { initialValue: [] },
  );

  /** Status do sistema: só para `admin_banco` (o BFF também exige). */
  protected readonly systemStatus = this.isAdmin()
    ? toSignal(this.api.getSystemStatus().pipe(catchError(() => of(null))), { initialValue: null })
    : null;

  /** Uso do limite diário em %, para a barra de progresso. */
  protected readonly dailyUsage = computed(() => {
    const limits = this.store.limits();
    if (!limits || limits.spentTodayBrl === null || limits.dailyBrl <= 0) return null;
    return Math.min(Math.round((limits.spentTodayBrl / limits.dailyBrl) * 100), 100);
  });

  protected readonly kpis = computed(() => [
    { id: 'extrato', label: 'Saldo total', value: formatBrl(this.store.totalBalance()), hint: `${this.store.statement()?.accounts.length ?? 0} contas`, trend: 'flat' as const },
    { id: 'extrato', label: 'Entradas', value: formatBrl(this.store.incomeTotal()), hint: 'No período do extrato', trend: 'up' as const },
    { id: 'extrato', label: 'Saídas', value: formatBrl(this.store.outflowTotal()), hint: 'No período do extrato', trend: 'down' as const },
    { id: 'pix', label: 'Limite restante hoje', value: formatBrl(this.store.dailyRemaining()), hint: 'Para novas saídas PIX', trend: 'flat' as const },
  ]);

  constructor() {
    if (this.store.state() === 'idle') this.store.load();
  }

  protected openKpi(target: string): void {
    void this.router.navigate(['/', target]);
  }
}
