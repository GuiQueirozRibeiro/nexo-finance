import { Pipe, type PipeTransform } from '@angular/core';
import type { PixKeyType } from '@nexo/domain/entities/financial-primitives';
import { maskCpf } from './mask-cpf.pipe';

export function maskPixKey(value: string | null | undefined, type?: PixKeyType): string {
  const raw = (value ?? '').trim();
  if (!raw) return '';
  const kind = type ?? guessType(raw);
  switch (kind) {
    case 'CPF':
      return maskCpf(raw);
    case 'EMAIL': {
      const [user = '', domain = ''] = raw.split('@');
      const visible = user.slice(0, Math.min(2, Math.max(user.length - 1, 1)));
      return `${visible}${'*'.repeat(Math.max(user.length - visible.length, 1))}@${domain}`;
    }
    case 'PHONE': {
      const digits = raw.replace(/\D/g, '');
      return `(**) *****-${digits.slice(-4)}`;
    }
    case 'RANDOM':
      return raw.length <= 8 ? '*'.repeat(raw.length) : `${raw.slice(0, 4)}...${raw.slice(-4)}`;
  }
}

function guessType(raw: string): PixKeyType {
  if (raw.includes('@')) return 'EMAIL';
  const digits = raw.replace(/\D/g, '');
  if (/^[\d.\-\s]+$/.test(raw) && digits.length === 11 && !raw.startsWith('(')) return 'CPF';
  if (/^[\d()+\-\s]+$/.test(raw) && digits.length >= 10) return 'PHONE';
  return 'RANDOM';
}

/** Mascara chave PIX conforme o tipo (CPF, e-mail, celular ou aleatória). */
@Pipe({ name: 'maskPixKey' })
export class MaskPixKeyPipe implements PipeTransform {
  transform(value: string | null | undefined, type?: PixKeyType): string {
    return maskPixKey(value, type);
  }
}
