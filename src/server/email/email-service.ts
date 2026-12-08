/**
 * Envio de e-mail transacional via Resend, com registro em `email_logs`.
 *
 * - Remetente `nao-responda@eximiatech.com.br` (só envia; pode ser trocado por
 *   `NEXO_EMAIL_FROM`). Respostas vão para o contato único (`NEXO_CONTACT_EMAIL`).
 * - Sem `RESEND_API_KEY`, nada é enviado: o registro fica como `skipped`.
 * - O log guarda tipo, status, ID do Resend e o destinatário mascarado. Nunca o
 *   corpo do e-mail.
 * - Falha de envio nunca derruba a operação que pediu o e-mail.
 */

import { Resend } from 'resend';
import { getAdminFirestore } from '@/server/firebase/admin';
import type { RenderedEmail } from '@/server/email/email-templates';
import { NEXO_CONTACT_EMAIL, NEXO_NO_REPLY_SENDER } from '@/core/constants/contact';

export const DEFAULT_FROM = NEXO_NO_REPLY_SENDER;

export type EmailKind =
  | 'pix_receipt_sent'
  | 'pix_receipt_received'
  | 'security_alert'
  | 'account_deletion_code';
export type EmailStatus = 'sent' | 'skipped' | 'failed';

export interface EmailLogEntry {
  readonly kind: EmailKind;
  readonly status: EmailStatus;
  readonly uid: string | null;
  readonly toMasked: string;
  readonly providerId: string | null;
  readonly error: string | null;
  readonly correlationId: string | null;
  readonly createdAt: string;
}

/** O mínimo do cliente Resend que este módulo usa; facilita o teste. */
export interface EmailClient {
  send(message: {
    from: string;
    to: string;
    replyTo?: string;
    subject: string;
    html: string;
    text: string;
  }): Promise<{ readonly id: string | null; readonly error: string | null }>;
}

export type EmailLogSink = (entry: EmailLogEntry) => Promise<void>;

export interface SendEmailInput {
  readonly kind: EmailKind;
  readonly to: string;
  readonly uid: string | null;
  readonly correlationId: string | null;
  readonly email: RenderedEmail;
}

export interface EmailServiceDeps {
  readonly client: EmailClient | null;
  readonly from: string;
  /** Para onde vão as respostas do destinatário. */
  readonly replyTo?: string;
  readonly logSink: EmailLogSink;
  readonly now?: () => Date;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function maskEmail(address: string): string {
  const [user = '', domain = ''] = address.split('@');
  const visible = user.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(1, user.length - visible.length))}@${domain}`;
}

export async function sendTransactionalEmail(
  input: SendEmailInput,
  deps: EmailServiceDeps,
): Promise<EmailStatus> {
  const now = deps.now ?? (() => new Date());
  const base = {
    kind: input.kind,
    uid: input.uid,
    toMasked: EMAIL_PATTERN.test(input.to) ? maskEmail(input.to) : 'invalido',
    correlationId: input.correlationId,
  };

  let entry: EmailLogEntry;
  if (!deps.client) {
    entry = { ...base, status: 'skipped', providerId: null, error: 'RESEND_API_KEY ausente', createdAt: now().toISOString() };
  } else if (!EMAIL_PATTERN.test(input.to)) {
    entry = { ...base, status: 'skipped', providerId: null, error: 'destinatário inválido', createdAt: now().toISOString() };
  } else {
    try {
      const result = await deps.client.send({
        from: deps.from,
        to: input.to,
        ...(deps.replyTo ? { replyTo: deps.replyTo } : {}),
        subject: input.email.subject,
        html: input.email.html,
        text: input.email.text,
      });
      entry = result.error
        ? { ...base, status: 'failed', providerId: null, error: result.error.slice(0, 200), createdAt: now().toISOString() }
        : { ...base, status: 'sent', providerId: result.id, error: null, createdAt: now().toISOString() };
    } catch (error) {
      entry = {
        ...base,
        status: 'failed',
        providerId: null,
        error: error instanceof Error ? error.message.slice(0, 200) : 'erro desconhecido',
        createdAt: now().toISOString(),
      };
    }
  }

  try {
    await deps.logSink(entry);
  } catch (error) {
    console.error('[email] falha ao gravar email_logs:', error instanceof Error ? error.message : 'erro');
  }
  return entry.status;
}

function createResendClient(apiKey: string): EmailClient {
  const resend = new Resend(apiKey);
  return {
    async send(message) {
      const { data, error } = await resend.emails.send(message);
      return { id: data?.id ?? null, error: error ? error.message : null };
    },
  };
}

const firestoreLogSink: EmailLogSink = async (entry) => {
  const db = getAdminFirestore();
  if (db) {
    await db.collection('email_logs').add(entry);
    return;
  }
  console.info(JSON.stringify({ type: 'email_log', ...entry }));
};

/** Dependências de produção, lidas do ambiente a cada chamada. */
export function defaultEmailDeps(
  env: Readonly<Record<string, string | undefined>> = process.env,
): EmailServiceDeps {
  const apiKey = env.RESEND_API_KEY?.trim();
  return {
    client: apiKey ? createResendClient(apiKey) : null,
    from: env.NEXO_EMAIL_FROM?.trim() || DEFAULT_FROM,
    replyTo: NEXO_CONTACT_EMAIL,
    logSink: firestoreLogSink,
  };
}
