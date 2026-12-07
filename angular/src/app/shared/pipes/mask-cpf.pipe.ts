import { Pipe, type PipeTransform } from '@angular/core';

/**
 * Mascara CPF no padrão usado por bancos (LGPD): `***.456.789-**`.
 * Valor que não tem 11 dígitos sai totalmente mascarado.
 */
export function maskCpf(value: string | null | undefined): string {
  const digits = (value ?? '').replace(/\D/g, '');
  if (digits.length !== 11) return digits.length === 0 ? '' : '***.***.***-**';
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

@Pipe({ name: 'maskCpf' })
export class MaskCpfPipe implements PipeTransform {
  transform(value: string | null | undefined): string {
    return maskCpf(value);
  }
}
