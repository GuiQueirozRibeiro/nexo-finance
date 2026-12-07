import { Pipe, type PipeTransform } from '@angular/core';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * Formata em reais. `unit = 'cents'` aceita valores em centavos (padrão do BFF
 * em limites e livro de saídas). Nulo vira "Indisponível".
 */
export function formatBrl(value: number | null | undefined, unit: 'brl' | 'cents' = 'brl'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Indisponível';
  return BRL.format(unit === 'cents' ? value / 100 : value);
}

@Pipe({ name: 'brlCurrency' })
export class BrlCurrencyPipe implements PipeTransform {
  transform(value: number | null | undefined, unit: 'brl' | 'cents' = 'brl'): string {
    return formatBrl(value, unit);
  }
}
