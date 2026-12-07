import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { TRANSACTION_TYPE_LABELS } from '../../shared/components/transaction-table/transaction-table';
import { BrlCurrencyPipe } from '../../shared/pipes/brl-currency.pipe';

/** Rota dinâmica `/extrato/:id`: o `id` chega por `withComponentInputBinding()`. */
@Component({
  selector: 'nexo-extrato-detail-page',
  imports: [RouterLink, DatePipe, MatCardModule, MatButtonModule, MatIconModule, BrlCurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './extrato-detail-page.html',
  styleUrl: './extrato-detail-page.css',
})
export class ExtratoDetailPage {
  protected readonly store = inject(FinanceStoreService);
  readonly id = input.required<string>();

  protected readonly transaction = computed(() => this.store.findTransaction(this.id()));
  protected readonly typeLabels = TRANSACTION_TYPE_LABELS;

  constructor() {
    if (this.store.state() === 'idle') this.store.load();
  }

  protected print(): void {
    window.print();
  }
}
