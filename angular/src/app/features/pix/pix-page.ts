import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { PixKeyType } from '@nexo/domain/entities/financial-primitives';
import { filter, startWith, switchMap } from 'rxjs';
import type { PendingChangesAware } from '../../core/guards/unsaved-changes.guard';
import type { PixTransferResponse } from '../../core/models/banking';
import { AuditTrailService } from '../../core/services/audit-trail.service';
import { BankingApiService } from '../../core/services/banking-api.service';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import {
  type ConfirmActionData,
  ConfirmActionDialog,
} from '../../shared/components/confirm-action-dialog/confirm-action-dialog';
import { BrlCurrencyPipe, formatBrl } from '../../shared/pipes/brl-currency.pipe';
import { MaskPixKeyPipe, maskPixKey } from '../../shared/pipes/mask-pix-key.pipe';
import { amountValidator, availableLimitValidator, pixKeyValidator } from './pix-validators';

export const PIX_KEY_TYPES: readonly { value: PixKeyType; label: string; placeholder: string }[] = [
  { value: 'CPF', label: 'CPF', placeholder: '123.456.789-00' },
  { value: 'EMAIL', label: 'E-mail', placeholder: 'contato@empresa.com.br' },
  { value: 'PHONE', label: 'Celular', placeholder: '(61) 99999-0000' },
  { value: 'RANDOM', label: 'Chave aleatória', placeholder: 'a1b2c3d4-...' },
];

/**
 * Transferência PIX com Reactive Forms tipados.
 * Fluxo: validação síncrona (domínio) e assíncrona (limites do BFF),
 * confirmação no diálogo, POST com `X-Idempotency-Key` e atualização do store.
 */
@Component({
  selector: 'nexo-pix-page',
  imports: [
    ReactiveFormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    BrlCurrencyPipe,
    MaskPixKeyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pix-page.html',
  styleUrl: './pix-page.css',
})
export class PixPage implements PendingChangesAware {
  private readonly api = inject(BankingApiService);
  private readonly store = inject(FinanceStoreService);
  private readonly dialog = inject(MatDialog);
  private readonly audit = inject(AuditTrailService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly keyTypes = PIX_KEY_TYPES;
  protected readonly sending = signal(false);
  protected readonly receipt = signal<PixTransferResponse | null>(null);
  protected readonly sendError = signal<string | null>(null);
  protected readonly limits = this.store.limits;

  private readonly fb = inject(NonNullableFormBuilder);

  readonly form = this.fb.group({
    pixKeyType: this.fb.control<PixKeyType>('EMAIL', Validators.required),
    pixKey: ['', [Validators.required, pixKeyValidator()]],
    amount: this.fb.control<number | null>(null, {
      validators: [Validators.required, amountValidator],
      asyncValidators: [availableLimitValidator(() => this.api.getLimits())],
    }),
    description: ['', [Validators.maxLength(140)]],
  });

  private readonly keyType = toSignal(
    this.form.controls.pixKeyType.valueChanges.pipe(startWith(this.form.controls.pixKeyType.value)),
    { requireSync: true },
  );

  protected readonly keyPlaceholder = computed(
    () => PIX_KEY_TYPES.find((t) => t.value === this.keyType())?.placeholder ?? '',
  );

  /** Estado do validador assíncrono, para mostrar "verificando limite". */
  protected readonly amountStatus = toSignal(
    this.form.controls.amount.statusChanges.pipe(startWith(this.form.controls.amount.status)),
    { requireSync: true },
  );

  constructor() {
    if (this.store.state() === 'idle') this.store.load();
    // Trocar o tipo revalida a chave já digitada.
    this.form.controls.pixKeyType.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.form.controls.pixKey.updateValueAndValidity());
  }

  hasPendingChanges(): boolean {
    return this.form.dirty && !this.sending();
  }

  protected submit(): void {
    if (this.form.invalid || this.form.pending || this.sending()) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const amount = value.amount ?? 0;
    const data: ConfirmActionData = {
      title: 'Confirmar PIX',
      message: `Enviar para a chave ${maskPixKey(value.pixKey, value.pixKeyType)}?`,
      confirmLabel: 'Enviar PIX',
      amountBrl: amount,
    };
    this.sendError.set(null);
    this.dialog
      .open<ConfirmActionDialog, ConfirmActionData, boolean>(ConfirmActionDialog, { data, width: '420px' })
      .afterClosed()
      .pipe(
        filter((confirmed) => confirmed === true),
        switchMap(() => {
          this.sending.set(true);
          return this.api.createPixTransfer({
            amount,
            pixKey: value.pixKey.trim(),
            pixKeyType: value.pixKeyType,
            description: value.description.trim() || 'Transferência PIX Nexo Console',
          });
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (response) => {
          this.sending.set(false);
          this.receipt.set(response);
          this.store.registerOutflow(amount);
          this.audit.recordSecurity(`pix.sent:${formatBrl(amount)}`);
          this.form.reset({ pixKeyType: value.pixKeyType, pixKey: '', amount: null, description: '' });
        },
        error: (err: unknown) => {
          this.sending.set(false);
          this.sendError.set(err instanceof Error ? err.message : 'Não foi possível enviar o PIX.');
        },
      });
  }

  protected newTransfer(): void {
    this.receipt.set(null);
  }
}
