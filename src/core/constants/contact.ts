/**
 * Contato e identificação do responsável pelo Nexo, num lugar só.
 *
 * Para trocar o e-mail de contato sem mexer no código, defina
 * `NEXT_PUBLIC_NEXO_CONTACT_EMAIL` na Vercel. Ele aparece nos termos, na
 * privacidade, no pedido de encerramento e como "responder para" dos e-mails.
 */

export const NEXO_CONTACT_EMAIL =
  (process.env.NEXT_PUBLIC_NEXO_CONTACT_EMAIL ?? '').trim() || 'guilherme.q.r@hotmail.com';

/** Remetente dos e-mails automáticos: só envia, não tem caixa de entrada. */
export const NEXO_NO_REPLY_SENDER = 'Nexo Finance <nao-responda@eximiatech.com.br>';

export const NEXO_RESPONSIBLE = {
  brand: 'Exímia Tech',
  name: 'Guilherme Queiroz Ribeiro',
  kind: 'Microempreendedor Individual (MEI)',
  cnpj: '59.537.635/0001-75',
  city: 'Brasília/DF',
} as const;

/** Linha curta de identificação, para rodapés e textos legais. */
export const NEXO_RESPONSIBLE_LINE = `${NEXO_RESPONSIBLE.name} (${NEXO_RESPONSIBLE.kind}), CNPJ ${NEXO_RESPONSIBLE.cnpj}, ${NEXO_RESPONSIBLE.city}`;
