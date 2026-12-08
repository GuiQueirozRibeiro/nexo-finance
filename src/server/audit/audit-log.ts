/**
 * Trilha de auditoria (`audit_logs`).
 *
 * Registra quem fez qual ação sensível, quando, de onde e com qual
 * `X-Correlation-Id`. O registro nunca carrega token, chave PIX, CPF ou segredo:
 * `sanitizeAuditMetadata` descarta esses campos e qualquer valor que não seja
 * texto curto, número ou booleano.
 *
 * Destino: Firestore (coleção `audit_logs`) quando o Admin SDK está ligado; sem
 * ele, uma linha JSON no log do servidor, que a Vercel guarda. Falha ao gravar
 * nunca derruba a operação principal.
 */

import { getAdminFirestore } from '@/server/firebase/admin';

export type AuditAction =
  | 'pix.transfer.sent'
  | 'pix.transfer.refused'
  | 'pix.qr.paid'
  | 'bill.paid'
  | 'payment.refused'
  | 'pix.charge.created'
  | 'admin.status.viewed'
  | 'preferences.updated'
  | 'device.registered'
  | 'account.deletion_code.sent'
  | 'account.deletion.refused'
  | 'account.deleted';

export type AuditOutcome = 'success' | 'refused' | 'error';

export type AuditMetadataValue = string | number | boolean;

export interface AuditEventInput {
  readonly action: AuditAction;
  readonly outcome: AuditOutcome;
  readonly uid: string | null;
  readonly correlationId: string | null;
  readonly origin: string | null;
  readonly ip: string | null;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface AuditEntry {
  readonly action: AuditAction;
  readonly outcome: AuditOutcome;
  readonly uid: string | null;
  readonly correlationId: string | null;
  readonly origin: string | null;
  readonly ip: string | null;
  readonly metadata: Readonly<Record<string, AuditMetadataValue>>;
  readonly createdAt: string;
}

export type AuditSink = (entry: AuditEntry) => Promise<void>;

const SENSITIVE_KEY_PATTERN =
  /token|secret|password|senha|authorization|apikey|api_key|cpf|cnpj|pixkey|chave|payload|identificationfield|email/i;
const MAX_STRING_LENGTH = 200;
const MAX_METADATA_KEYS = 20;

export function sanitizeAuditMetadata(
  metadata: Readonly<Record<string, unknown>> | undefined,
): Record<string, AuditMetadataValue> {
  const clean: Record<string, AuditMetadataValue> = {};
  if (!metadata) return clean;
  for (const [key, value] of Object.entries(metadata)) {
    if (Object.keys(clean).length >= MAX_METADATA_KEYS) break;
    if (SENSITIVE_KEY_PATTERN.test(key)) continue;
    if (typeof value === 'number' && Number.isFinite(value)) clean[key] = value;
    else if (typeof value === 'boolean') clean[key] = value;
    else if (typeof value === 'string') clean[key] = value.slice(0, MAX_STRING_LENGTH);
  }
  return clean;
}

export function buildAuditEntry(input: AuditEventInput, now: Date = new Date()): AuditEntry {
  return {
    action: input.action,
    outcome: input.outcome,
    uid: input.uid,
    correlationId: input.correlationId,
    origin: input.origin,
    ip: input.ip,
    metadata: sanitizeAuditMetadata(input.metadata),
    createdAt: now.toISOString(),
  };
}

/** Lê origem, IP e correlação do pedido, já validados pelo `proxy.ts`. */
export function readRequestContext(
  request: Request,
): Pick<AuditEventInput, 'correlationId' | 'origin' | 'ip'> {
  const forwarded = request.headers.get('x-forwarded-for');
  return {
    correlationId: request.headers.get('x-correlation-id'),
    origin: request.headers.get('origin'),
    ip: forwarded ? (forwarded.split(',')[0]?.trim() ?? null) : null,
  };
}

const defaultSink: AuditSink = async (entry) => {
  const db = getAdminFirestore();
  if (db) {
    await db.collection('audit_logs').add(entry);
    return;
  }
  console.info(JSON.stringify({ type: 'audit_log', ...entry }));
};

export async function recordAudit(
  input: AuditEventInput,
  sink: AuditSink = defaultSink,
): Promise<void> {
  try {
    await sink(buildAuditEntry(input));
  } catch (error) {
    console.error('[audit] falha ao gravar registro:', error instanceof Error ? error.message : 'erro');
  }
}
