/**
 * Templates de e-mail transacional do Nexo Finance.
 *
 * Todo texto vindo de fora (nome do recebedor, descrição) passa por
 * `escapeHtml` antes de entrar no HTML. A chave PIX do destino nunca aparece
 * inteira: só os 4 últimos caracteres.
 */

import { NEXO_CONTACT_EMAIL, NEXO_RESPONSIBLE } from '@/core/constants/contact';

export interface RenderedEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function maskTail(value: string, visible = 4): string {
  const trimmed = value.trim();
  if (trimmed.length <= visible) return '*'.repeat(trimmed.length);
  return `${'*'.repeat(Math.min(8, trimmed.length - visible))}${trimmed.slice(-visible)}`;
}

function formatBrlFromCents(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    cents / 100,
  );
}

function formatDateTime(date: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

function layout(title: string, rows: readonly (readonly [string, string])[], note: string): string {
  const body = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 0;color:#666">${escapeHtml(label)}</td><td style="padding:6px 0;text-align:right;font-weight:600">${escapeHtml(value)}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f4f4f4;font-family:Arial,sans-serif;color:#111">
<div style="max-width:520px;margin:24px auto;background:#fff;border-radius:12px;overflow:hidden">
<div style="background:#111;color:#fff;padding:20px 24px;font-size:18px;font-weight:700">Nexo <span style="color:#FF5500">Finance</span></div>
<div style="padding:24px"><h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(title)}</h1>
<table style="width:100%;border-collapse:collapse;font-size:14px">${body}</table>
<p style="font-size:13px;color:#666;margin-top:20px">${escapeHtml(note)}</p></div>
<div style="padding:16px 24px;font-size:12px;color:#999;border-top:1px solid #eee">Nexo Finance, da ${escapeHtml(NEXO_RESPONSIBLE.brand)}. E-mail automático: para falar com a gente, responda esta mensagem ou escreva para ${escapeHtml(NEXO_CONTACT_EMAIL)}.</div>
</div></body></html>`;
}

function toText(title: string, rows: readonly (readonly [string, string])[], note: string): string {
  return [title, '', ...rows.map(([label, value]) => `${label}: ${value}`), '', note].join('\n');
}

export interface PixReceiptData {
  readonly direction: 'sent' | 'received';
  readonly amountCents: number;
  readonly counterpartLabel: string;
  readonly transferId: string;
  readonly endToEndId: string | null;
  readonly occurredAt: Date;
}

export function renderPixReceipt(data: PixReceiptData): RenderedEmail {
  const sent = data.direction === 'sent';
  const title = sent ? 'Comprovante de PIX enviado' : 'Você recebeu um PIX';
  const rows: (readonly [string, string])[] = [
    ['Valor', formatBrlFromCents(data.amountCents)],
    [sent ? 'Destino' : 'Origem', data.counterpartLabel],
    ['Data', formatDateTime(data.occurredAt)],
    ['Identificador', data.transferId],
  ];
  if (data.endToEndId) rows.push(['ID fim a fim', data.endToEndId]);
  const note = sent
    ? 'Se você não reconhece esta operação, responda este e-mail ou fale com o atendimento imediatamente.'
    : 'O valor já está disponível no seu saldo Nexo.';
  return {
    subject: `${title}: ${formatBrlFromCents(data.amountCents)}`,
    html: layout(title, rows, note),
    text: toText(title, rows, note),
  };
}

export interface SecurityAlertData {
  readonly reason: string;
  readonly attemptedAmountCents: number | null;
  readonly occurredAt: Date;
}

export function renderSecurityAlert(data: SecurityAlertData): RenderedEmail {
  const title = 'Alerta de segurança na sua conta';
  const rows: (readonly [string, string])[] = [
    ['Motivo', data.reason],
    ['Data', formatDateTime(data.occurredAt)],
  ];
  if (data.attemptedAmountCents !== null) {
    rows.splice(1, 0, ['Valor tentado', formatBrlFromCents(data.attemptedAmountCents)]);
  }
  const note =
    'A operação foi bloqueada pelos limites de segurança. Se não foi você, troque sua senha e fale com o atendimento.';
  return { subject: title, html: layout(title, rows, note), text: toText(title, rows, note) };
}

export interface AccountDeletionCodeData {
  readonly code: string;
  readonly expiresInMinutes: number;
}

export function renderAccountDeletionCode(data: AccountDeletionCodeData): RenderedEmail {
  const title = 'Código para excluir sua conta';
  const rows: (readonly [string, string])[] = [
    ['Código', data.code],
    ['Válido por', `${data.expiresInMinutes} minutos`],
  ];
  const note =
    'Use este código só se você pediu a exclusão da conta no Nexo Finance. A exclusão apaga seus dados e não pode ser desfeita. Se não foi você, troque sua senha e fale com o atendimento.';
  return { subject: title, html: layout(title, rows, note), text: toText(title, rows, note) };
}
