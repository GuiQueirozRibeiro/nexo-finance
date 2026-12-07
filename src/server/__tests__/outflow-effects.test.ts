import { describe, expect, it, vi } from 'vitest';
import type { AuditEntry } from '@/server/audit/audit-log';
import type { EmailClient, EmailLogEntry } from '@/server/email/email-service';
import { readIdempotencyKey, reportOutflow } from '@/server/payments/outflow-effects';
import { MemoryPreferencesStore } from '@/server/preferences/preferences-store';
import { DEFAULT_PREFERENCES } from '@/server/preferences/user-preferences';

const user = {
  uid: 'titular',
  email: 'titular@exemplo.com',
  emailVerified: true,
  isAnonymous: false,
  signInProvider: 'password',
  idToken: 'token-secreto',
};

function setup() {
  const audits: AuditEntry[] = [];
  const emailLogs: EmailLogEntry[] = [];
  const send = vi.fn<EmailClient['send']>().mockResolvedValue({ id: 're_1', error: null });
  return {
    audits,
    emailLogs,
    send,
    deps: {
      auditSink: async (entry: AuditEntry) => void audits.push(entry),
      email: { client: { send }, from: 'Nexo <a@b.com>', logSink: async (e: EmailLogEntry) => void emailLogs.push(e) },
    },
  };
}

const request = () =>
  new Request('https://nexo.eximiatech.com.br/api/asaas/pix', {
    headers: { 'x-correlation-id': 'corr-abc-12345' },
  });

describe('reportOutflow', () => {
  it('sucesso: audita e envia comprovante', async () => {
    const t = setup();
    await reportOutflow(
      {
        request: request(),
        user,
        kind: 'pix_transfer',
        result: { ok: true, value: {}, amountCents: 2500 },
        counterpartLabel: 'Chave PIX ****8900',
        transferId: 'tr_9',
      },
      t.deps,
    );
    expect(t.audits[0]).toMatchObject({ action: 'pix.transfer.sent', outcome: 'success', correlationId: 'corr-abc-12345' });
    expect(t.send).toHaveBeenCalledOnce();
    expect(t.send.mock.calls[0]?.[0].subject).toContain('Comprovante');
    expect(JSON.stringify(t.audits)).not.toContain('token-secreto');
  });

  it('recusa pela política: audita e envia alerta de segurança', async () => {
    const t = setup();
    await reportOutflow(
      {
        request: request(),
        user,
        kind: 'pix_transfer',
        result: { ok: false, status: 422, error: 'Limite diário atingido.', refusedByPolicy: true, attemptedAmountBrl: 300 },
        counterpartLabel: 'x',
      },
      t.deps,
    );
    expect(t.audits[0]).toMatchObject({ action: 'pix.transfer.refused', outcome: 'refused' });
    expect(t.emailLogs[0]?.kind).toBe('security_alert');
  });

  it('comprovante desligado nas preferências: audita e não envia', async () => {
    const t = setup();
    const preferences = new MemoryPreferencesStore();
    await preferences.set('titular', { ...DEFAULT_PREFERENCES, emailReceipts: false });
    await reportOutflow(
      { request: request(), user, kind: 'pix_transfer', result: { ok: true, value: {}, amountCents: 100 }, counterpartLabel: 'x' },
      { ...t.deps, preferences },
    );
    expect(t.audits).toHaveLength(1);
    expect(t.send).not.toHaveBeenCalled();
  });

  it('outras falhas: só audita, sem e-mail', async () => {
    const t = setup();
    await reportOutflow(
      {
        request: request(),
        user,
        kind: 'bill',
        result: { ok: false, status: 502, error: 'Gateway fora.' },
        counterpartLabel: 'x',
      },
      t.deps,
    );
    expect(t.audits[0]).toMatchObject({ action: 'payment.refused', outcome: 'error' });
    expect(t.send).not.toHaveBeenCalled();
  });

  it('usuário sem e-mail: audita e não envia', async () => {
    const t = setup();
    await reportOutflow(
      {
        request: request(),
        user: { ...user, email: null },
        kind: 'pix_qr',
        result: { ok: true, value: {}, amountCents: 100 },
        counterpartLabel: 'x',
      },
      t.deps,
    );
    expect(t.audits).toHaveLength(1);
    expect(t.send).not.toHaveBeenCalled();
  });
});

describe('readIdempotencyKey', () => {
  it('prefere o cabeçalho X-Idempotency-Key e aceita o corpo como alternativa', () => {
    const withHeader = new Request('https://x', { headers: { 'x-idempotency-key': 'do-cabecalho-123456' } });
    expect(readIdempotencyKey(withHeader, { idempotencyKey: 'do-corpo-1234567' })).toBe('do-cabecalho-123456');
    expect(readIdempotencyKey(new Request('https://x'), { idempotencyKey: 'do-corpo-1234567' })).toBe('do-corpo-1234567');
  });
});
