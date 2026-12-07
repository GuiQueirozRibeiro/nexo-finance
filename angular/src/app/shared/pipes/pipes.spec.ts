import { BrlCurrencyPipe } from './brl-currency.pipe';
import { MaskCpfPipe } from './mask-cpf.pipe';
import { MaskPixKeyPipe } from './mask-pix-key.pipe';

describe('pipes de mascaramento e moeda', () => {
  const cpf = new MaskCpfPipe();
  const pix = new MaskPixKeyPipe();
  const brl = new BrlCurrencyPipe();

  it('MaskCpfPipe mostra só os dígitos do meio', () => {
    expect(cpf.transform('123.456.789-00')).toBe('***.456.789-**');
    expect(cpf.transform('12345')).toBe('***.***.***-**');
    expect(cpf.transform(null)).toBe('');
  });

  it('MaskPixKeyPipe mascara cada tipo de chave', () => {
    expect(pix.transform('12345678900', 'CPF')).toBe('***.456.789-**');
    expect(pix.transform('guilherme@nexo.com', 'EMAIL')).toBe('gu*******@nexo.com');
    expect(pix.transform('(61) 99630-1711', 'PHONE')).toBe('(**) *****-1711');
    expect(pix.transform('a1b2c3d4-e5f6-7890-abcd-ef1234567890', 'RANDOM')).toBe('a1b2...7890');
  });

  it('MaskPixKeyPipe deduz o tipo quando não informado', () => {
    expect(pix.transform('ana@x.com')).toBe('an*@x.com');
    expect(pix.transform('123.456.789-00')).toBe('***.456.789-**');
  });

  it('BrlCurrencyPipe formata reais e centavos', () => {
    expect(brl.transform(1050.5).replace(/\s/g, ' ')).toBe('R$ 1.050,50');
    expect(brl.transform(1050, 'cents').replace(/\s/g, ' ')).toBe('R$ 10,50');
    expect(brl.transform(null)).toBe('Indisponível');
  });
});
