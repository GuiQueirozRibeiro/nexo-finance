import type { AbstractControl, AsyncValidatorFn, ValidationErrors, ValidatorFn } from '@angular/forms';
import { PixKeyValidator } from '@nexo/domain/entities/pix-operation.entity';
import type { PixKeyType } from '@nexo/domain/entities/financial-primitives';
import { type Observable, catchError, first, map, of, switchMap, timer } from 'rxjs';
import type { TransferLimitsResponse } from '../../core/models/banking';

/**
 * Validador síncrono da chave PIX. Reaproveita o `PixKeyValidator` do domínio
 * (o mesmo do portal Next), lendo o tipo da chave no controle irmão.
 */
export function pixKeyValidator(typeControlName = 'pixKeyType'): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const type = control.parent?.get(typeControlName)?.value as PixKeyType | undefined;
    const value = String(control.value ?? '');
    if (!type || !value.trim()) return null; // `required` cuida do vazio.
    return PixKeyValidator.validate(type, value).fold<ValidationErrors | null>(
      (failure) => ({ pixKey: failure.message }),
      () => null,
    );
  };
}

/** Valor em reais: positivo e com no máximo 2 casas decimais. */
export const amountValidator: ValidatorFn = (control) => {
  const value = control.value as number | null;
  if (value === null || value === undefined || (value as unknown) === '') return null;
  if (!Number.isFinite(value) || value <= 0) return { amount: 'Informe um valor maior que zero.' };
  if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) return { amount: 'Use no máximo 2 casas decimais.' };
  return null;
};

export const LIMIT_CHECK_DEBOUNCE_MS = 400;

/**
 * Validador assíncrono: consulta os limites vigentes no BFF e recusa valor
 * acima do limite por operação ou do que resta no dia. Falha fechada: se o
 * limite não puder ser lido, o formulário fica inválido.
 */
export function availableLimitValidator(
  loadLimits: () => Observable<TransferLimitsResponse>,
): AsyncValidatorFn {
  return (control) => {
    const amount = control.value as number | null;
    if (!amount || !Number.isFinite(amount) || amount <= 0) return of(null);
    return timer(LIMIT_CHECK_DEBOUNCE_MS).pipe(
      switchMap(() => loadLimits()),
      map((limits): ValidationErrors | null => {
        if (amount > limits.perTransferBrl) return { perTransferLimit: limits.perTransferBrl };
        if (limits.spentTodayBrl === null) return { limitUnavailable: true };
        const remaining = Math.max(limits.dailyBrl - limits.spentTodayBrl, 0);
        if (amount > remaining) return { dailyLimit: remaining };
        return null;
      }),
      catchError(() => of({ limitUnavailable: true })),
      first(),
    );
  };
}
