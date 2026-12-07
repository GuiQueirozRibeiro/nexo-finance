import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatTableModule } from '@angular/material/table';
import type { StatementTransaction } from '../../../core/models/banking';
import { BrlCurrencyPipe } from '../../pipes/brl-currency.pipe';

export const TRANSACTION_TYPE_LABELS: Readonly<Record<StatementTransaction['type'], string>> = {
  INCOME: 'Entrada',
  EXPENSE: 'Despesa',
  PIX_TRANSFER: 'PIX enviado',
};

/** Tabela de extrato reutilizável (extrato e, no futuro, contas). */
@Component({
  selector: 'nexo-transaction-table',
  imports: [MatTableModule, BrlCurrencyPipe, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <table mat-table [dataSource]="transactions()" aria-label="Transações do extrato">
        <ng-container matColumnDef="date">
          <th mat-header-cell *matHeaderCellDef>Data</th>
          <td mat-cell *matCellDef="let tx">{{ tx.dateIso | date: 'dd/MM/yyyy HH:mm' }}</td>
        </ng-container>
        <ng-container matColumnDef="title">
          <th mat-header-cell *matHeaderCellDef>Descrição</th>
          <td mat-cell *matCellDef="let tx">
            <strong>{{ tx.title }}</strong><br /><small>{{ tx.merchantName }}</small>
          </td>
        </ng-container>
        <ng-container matColumnDef="type">
          <th mat-header-cell *matHeaderCellDef>Tipo</th>
          <td mat-cell *matCellDef="let tx">{{ typeLabel(tx) }}</td>
        </ng-container>
        <ng-container matColumnDef="amount">
          <th mat-header-cell *matHeaderCellDef class="num">Valor</th>
          <td mat-cell *matCellDef="let tx" class="num" [class.neg]="tx.amount < 0">{{ tx.amount | brlCurrency }}</td>
        </ng-container>
        <tr mat-header-row *matHeaderRowDef="columns"></tr>
        <tr
          mat-row
          *matRowDef="let tx; columns: columns"
          tabindex="0"
          (click)="selected.emit(tx)"
          (keydown.enter)="selected.emit(tx)"
          [attr.data-testid]="'row-' + tx.id"
        ></tr>
        <tr class="mat-row" *matNoDataRow>
          <td class="mat-cell empty" [attr.colspan]="columns.length">{{ emptyText() }}</td>
        </tr>
      </table>
    </div>
  `,
  styles: `
    .wrap { overflow-x: auto; }
    table { width: 100%; }
    tr.mat-mdc-row { cursor: pointer; }
    tr.mat-mdc-row:hover, tr.mat-mdc-row:focus-visible { background: var(--mat-sys-surface-container-high); outline: none; }
    .num { text-align: right; white-space: nowrap; }
    .neg { color: var(--nexo-risk-high); }
    small { color: var(--nexo-muted); }
    .empty { padding: 16px; color: var(--nexo-muted); }
  `,
})
export class TransactionTable {
  readonly transactions = input.required<readonly StatementTransaction[]>();
  readonly emptyText = input('Nenhuma transação encontrada.');
  readonly selected = output<StatementTransaction>();
  protected readonly columns = ['date', 'title', 'type', 'amount'];
  protected typeLabel(tx: StatementTransaction): string {
    return TRANSACTION_TYPE_LABELS[tx.type];
  }
}
