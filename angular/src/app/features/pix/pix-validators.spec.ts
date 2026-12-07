import { FormControl, FormGroup } from '@angular/forms';
import { firstValueFrom, type Observable, of, throwError } from 'rxjs';
import type { TransferLimitsResponse } from '../../core/models/banking';
import { LIMIT_CHECK_DEBOUNCE_MS, amountValidator, availableLimitValidator, pixKeyValidator } from './pix-validators';

describe('validadores do formulário PIX', () => {
  function keyForm(type: string, key: string) {
    const form = new FormGroup({
      pixKeyType: new FormControl(type),
      pixKey: new FormControl(key, pixKeyValidator()),
    });
    // O validador lê o controle irmão: só funciona depois de entrar no grupo.
    form.controls.pixKey.updateValueAndValidity();
    return form;
  }

  it('chave PIX usa o PixKeyValidator do domínio conforme o tipo', () => {
    expect(keyForm('EMAIL', 'contato@nexo.com').controls.pixKey.errors).toBeNull();
    expect(keyForm('CPF', '123.456.789-00').controls.pixKey.errors).toBeNull();
    expect(keyForm('CPF', 'abc').controls.pixKey.errors?.['pixKey']).toContain('CPF inválida');
    expect(keyForm('PHONE', 'x').controls.pixKey.errors?.['pixKey']).toContain('celular');
    expect(keyForm('EMAIL', '').controls.pixKey.errors).toBeNull(); // vazio fica com o required
  });

  it('valor: positivo e no máximo 2 casas', () => {
    expect(amountValidator(new FormControl(10.5))).toBeNull();
    expect(amountValidator(new FormControl(0.1 + 0.2))).toBeNull(); // erro de ponto flutuante não conta como 3a casa
    expect(amountValidator(new FormControl(10.25))).toBeNull();
    expect(amountValidator(new FormControl(0))).toEqual({ amount: 'Informe um valor maior que zero.' });
    expect(amountValidator(new FormControl(1.005))).toEqual({ amount: 'Use no máximo 2 casas decimais.' });
  });

  describe('limite disponível (assíncrono)', () => {
    const limits: TransferLimitsResponse = { perTransferBrl: 1_000, dailyBrl: 5_000, spentTodayBrl: 4_500 };
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    async function check(amount: number, source: () => Observable<TransferLimitsResponse>) {
      const result = firstValueFrom(availableLimitValidator(source)(new FormControl(amount)) as Observable<unknown>);
      await vi.advanceTimersByTimeAsync(LIMIT_CHECK_DEBOUNCE_MS);
      return result;
    }

    it('aceita valor dentro dos limites', async () => {
      expect(await check(400, () => of(limits))).toBeNull();
    });

    it('recusa acima do limite por operação e acima do que resta no dia', async () => {
      expect(await check(1_500, () => of(limits))).toEqual({ perTransferLimit: 1_000 });
      expect(await check(800, () => of(limits))).toEqual({ dailyLimit: 500 });
    });

    it('falha fechada quando o limite não pode ser lido', async () => {
      expect(await check(10, () => of({ ...limits, spentTodayBrl: null }))).toEqual({ limitUnavailable: true });
      expect(await check(10, () => throwError(() => new Error('503')))).toEqual({ limitUnavailable: true });
    });

    it('espera a digitação parar antes de consultar o BFF', async () => {
      const source = vi.fn(() => of(limits));
      void firstValueFrom(availableLimitValidator(source)(new FormControl(10)) as Observable<unknown>);
      await vi.advanceTimersByTimeAsync(LIMIT_CHECK_DEBOUNCE_MS - 1);
      expect(source).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(source).toHaveBeenCalledOnce();
    });
  });
});
