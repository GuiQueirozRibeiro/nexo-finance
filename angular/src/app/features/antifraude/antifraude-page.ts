import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { filter } from 'rxjs';
import type { RiskAlert, RiskDecision } from '../../core/models/risk';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { RiskMonitorService } from '../../core/services/risk-monitor.service';
import {
  type ConfirmActionData,
  ConfirmActionDialog,
} from '../../shared/components/confirm-action-dialog/confirm-action-dialog';
import { RiskBadge } from '../../shared/components/risk-badge/risk-badge';
import { RiskHighlightDirective } from '../../shared/directives/risk-highlight.directive';
import { BrlCurrencyPipe } from '../../shared/pipes/brl-currency.pipe';

type QueueFilter = 'pending' | 'all';

/** Fila antifraude: só `admin_banco` e `analista_risco` (roleGuard na rota). */
@Component({
  selector: 'nexo-antifraude-page',
  imports: [
    DatePipe,
    MatCardModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatIconModule,
    RiskBadge,
    RiskHighlightDirective,
    BrlCurrencyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './antifraude-page.html',
  styleUrl: './antifraude-page.css',
})
export class AntifraudePage {
  private readonly risk = inject(RiskMonitorService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(FinanceStoreService);

  protected readonly view = signal<QueueFilter>('pending');
  private readonly alerts = toSignal(this.risk.alerts$, { initialValue: [] as readonly RiskAlert[] });

  protected readonly visible = computed(() =>
    this.view() === 'pending' ? this.alerts().filter((a) => a.decision === 'pending') : this.alerts(),
  );
  protected readonly pendingCount = computed(
    () => this.alerts().filter((a) => a.decision === 'pending').length,
  );

  constructor() {
    if (this.store.state() === 'idle') this.store.load();
  }

  protected decide(alert: RiskAlert, decision: Exclude<RiskDecision, 'pending'>): void {
    const blocking = decision === 'blocked';
    const data: ConfirmActionData = {
      title: blocking ? 'Bloquear operação' : 'Aprovar operação',
      message: `${alert.description}. A decisão fica registrada na trilha de auditoria.`,
      confirmLabel: blocking ? 'Bloquear' : 'Aprovar',
      amountBrl: alert.amountBrl,
      tone: blocking ? 'danger' : 'default',
    };
    this.dialog
      .open<ConfirmActionDialog, ConfirmActionData, boolean>(ConfirmActionDialog, { data, width: '420px' })
      .afterClosed()
      .pipe(filter((ok) => ok === true), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.risk.decide(alert.id, decision));
  }

  protected decisionLabel(decision: RiskDecision): string {
    return decision === 'approved' ? 'Aprovada' : decision === 'blocked' ? 'Bloqueada' : 'Pendente';
  }
}
