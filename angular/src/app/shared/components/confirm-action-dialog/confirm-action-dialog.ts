import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { BrlCurrencyPipe } from '../../pipes/brl-currency.pipe';

export interface ConfirmActionData {
  readonly title: string;
  readonly message: string;
  readonly confirmLabel?: string;
  readonly amountBrl?: number | null;
  readonly tone?: 'default' | 'danger';
}

/**
 * Confirmação de operação sensível (PIX, bloqueio antifraude).
 *
 * Dois usos: aberto pelo `MatDialog` (dados em `MAT_DIALOG_DATA`, fecha com
 * `true` ou `false`) ou embutido na página com `input()` e `output()`.
 */
@Component({
  selector: 'nexo-confirm-action-dialog',
  imports: [MatDialogModule, MatButtonModule, BrlCurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ view().title }}</h2>
    <mat-dialog-content>
      <p>{{ view().message }}</p>
      @if (view().amountBrl !== null && view().amountBrl !== undefined) {
        <p class="amount">{{ view().amountBrl | brlCurrency }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" (click)="cancel()">Cancelar</button>
      <button mat-flat-button type="button" [class.danger]="view().tone === 'danger'" (click)="confirm()">
        {{ view().confirmLabel ?? 'Confirmar' }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .amount { font-size: 1.5rem; font-weight: 600; color: var(--nexo-orange); }
    .danger { --mat-button-filled-container-color: var(--nexo-risk-high); }
  `,
})
export class ConfirmActionDialog {
  private readonly dialogRef = inject<MatDialogRef<ConfirmActionDialog, boolean>>(MatDialogRef, { optional: true });
  private readonly dialogData = inject<ConfirmActionData | null>(MAT_DIALOG_DATA, { optional: true });

  readonly data = input<ConfirmActionData | null>(null);
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  readonly view = computed<ConfirmActionData>(
    () => this.data() ?? this.dialogData ?? { title: 'Confirmar operação', message: '' },
  );

  confirm(): void {
    this.confirmed.emit();
    this.dialogRef?.close(true);
  }

  cancel(): void {
    this.cancelled.emit();
    this.dialogRef?.close(false);
  }
}
