import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ALLOWED_ORIGINS,
  buildCorsHeaders,
  isAllowedOrigin,
  resolveAllowedOrigins,
} from '@/server/http/cors';
import {
  buildAuditEntry,
  readRequestContext,
  recordAudit,
  sanitizeAuditMetadata,
  type AuditEntry,
} from '@/server/audit/audit-log';
import {
  DEFAULT_FROM,
  type EmailClient,
  type EmailLogEntry,
  defaultEmailDeps,
  maskEmail,
  sendTransactionalEmail,
} from '@/server/email/email-service';
import { NEXO_CONTACT_EMAIL } from '@/core/constants/contact';
import {
  escapeHtml,
  maskTail,
  renderPixReceipt,
  renderSecurityAlert,
} from '@/server/email/email-templates';
import { parseServiceAccount } from '@/server/firebase/admin';

describe('CORS do BFF', () => {
  const allowed = resolveAllowedOrigins({});

  it('libera só as origens conhecidas, nunca *', () => {
    for (const origin of DEFAULT_ALLOWED_ORIGINS) {
      const headers = buildCorsHeaders(origin, allowed);
      expect(headers['Access-Control-Allow-Origin']).toBe(origin);
    }
    const hostile = buildCorsHeaders('https://evil.example.com', allowed);
    expect(hostile['Access-Control-Allow-Origin']).toBeUndefined();
    expect(hostile.Vary).toBe('Origin');
  });

  it('libera os cabeçalhos usados pelo console Angular', () => {
    const headers = buildCorsHeaders('http://localhost:4200', allowed);
    for (const name of ['Authorization', 'Content-Type', 'X-Idempotency-Key', 'X-Correlation-Id']) {
      expect(headers['Access-Control-Allow-Headers']).toContain(name);
    }
    expect(headers['Access-Control-Expose-Headers']).toBe('X-Correlation-Id');
  });

  it('aceita origens extras válidas por variável e ignora lixo', () => {
    const origins = resolveAllowedOrigins({
      NEXO_CORS_EXTRA_ORIGINS: 'https://preview.vercel.app, javascript:alert(1), https://a.com/caminho',
    });
    expect(origins).toContain('https://preview.vercel.app');
    expect(origins).not.toContain('javascript:alert(1)');
    expect(origins).not.toContain('https://a.com/caminho');
  });

  it('origem nula (app mobile, webhook) não é tratada como permitida', () => {
    expect(isAllowedOrigin(null, allowed)).toBe(false);
  });
});

describe('audit_logs', () => {
  it('descarta campos sensíveis e valores não primitivos', () => {
    const clean = sanitizeAuditMetadata({
      amountCents: 1500,
      pixKey: '12345678900',
      idToken: 'abc',
      cpf: '123',
      authorization: 'Bearer x',
      nested: { a: 1 },
      reason: 'x'.repeat(500),
      byPolicy: true,
    });
    expect(clean).toEqual({ amountCents: 1500, reason: 'x'.repeat(200), byPolicy: true });
  });

  it('monta o registro com data ISO e contexto do pedido', () => {
    const request = new Request('https://nexo.eximiatech.com.br/api/asaas/pix', {
      headers: {
        'x-correlation-id': 'corr-12345678',
        origin: 'https://console.nexo.eximiatech.com.br',
        'x-forwarded-for': '200.1.1.1, 10.0.0.1',
      },
    });
    const entry = buildAuditEntry(
      { action: 'pix.transfer.sent', outcome: 'success', uid: 'u1', ...readRequestContext(request) },
      new Date('2026-12-07T12:00:00Z'),
    );
    expect(entry).toMatchObject({
      action: 'pix.transfer.sent',
      uid: 'u1',
      correlationId: 'corr-12345678',
      origin: 'https://console.nexo.eximiatech.com.br',
      ip: '200.1.1.1',
      createdAt: '2026-12-07T12:00:00.000Z',
    });
  });

  it('falha ao gravar não lança erro', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const written: AuditEntry[] = [];
    await recordAudit(
      { action: 'bill.paid', outcome: 'success', uid: 'u1', correlationId: null, origin: null, ip: null },
      async (entry) => {
        written.push(entry);
        throw new Error('firestore fora');
      },
    );
    expect(written).toHaveLength(1);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('templates de e-mail', () => {
  it('escapa HTML vindo de fora e mascara a chave PIX', () => {
    expect(escapeHtml('<script>"x"</script>')).toBe('&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
    expect(maskTail('12345678900')).toBe('*******8900');
    const email = renderPixReceipt({
      direction: 'sent',
      amountCents: 1050,
      counterpartLabel: '<b>Loja</b>',
      transferId: 'tr_1',
      endToEndId: 'E123',
      occurredAt: new Date('2026-12-07T15:00:00Z'),
    });
    expect(email.subject).toContain('Comprovante de PIX enviado');
    expect(email.subject).toContain('10,50');
    expect(email.html).toContain('&lt;b&gt;Loja&lt;/b&gt;');
    expect(email.html).not.toContain('<b>Loja</b>');
    expect(email.text).toContain('ID fim a fim: E123');
  });

  it('alerta de segurança traz motivo e valor tentado', () => {
    const email = renderSecurityAlert({
      reason: 'Limite diário atingido.',
      attemptedAmountCents: 30000,
      occurredAt: new Date('2026-12-07T23:00:00Z'),
    });
    expect(email.text).toContain('Motivo: Limite diário atingido.');
    expect(email.text).toContain('Valor tentado');
  });
});

describe('envio de e-mail com email_logs', () => {
  const rendered = { subject: 'Assunto', html: '<p>x</p>', text: 'x' };
  const fixedNow = () => new Date('2026-12-07T10:00:00Z');

  function collect(): { logs: EmailLogEntry[]; sink: (e: EmailLogEntry) => Promise<void> } {
    const logs: EmailLogEntry[] = [];
    return { logs, sink: async (entry) => void logs.push(entry) };
  }

  it('envia e registra como sent, com destinatário mascarado', async () => {
    const { logs, sink } = collect();
    const send = vi.fn<EmailClient['send']>().mockResolvedValue({ id: 're_1', error: null });
    const status = await sendTransactionalEmail(
      { kind: 'pix_receipt_sent', to: 'guilherme@exemplo.com', uid: 'u1', correlationId: 'c1', email: rendered },
      { client: { send }, from: 'Nexo <a@b.com>', logSink: sink, now: fixedNow },
    );
    expect(status).toBe('sent');
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: 'guilherme@exemplo.com', from: 'Nexo <a@b.com>' }));
    expect(logs[0]).toMatchObject({ status: 'sent', providerId: 're_1', toMasked: 'gu*******@exemplo.com' });
    expect(JSON.stringify(logs[0])).not.toContain('guilherme@');
  });

  it('sem RESEND_API_KEY não envia e registra skipped', async () => {
    const { logs, sink } = collect();
    const status = await sendTransactionalEmail(
      { kind: 'security_alert', to: 'a@b.com', uid: null, correlationId: null, email: rendered },
      { client: null, from: 'x', logSink: sink, now: fixedNow },
    );
    expect(status).toBe('skipped');
    expect(logs[0]?.status).toBe('skipped');
  });

  it('erro do Resend vira failed sem lançar', async () => {
    const { logs, sink } = collect();
    const send = vi.fn<EmailClient['send']>().mockRejectedValue(new Error('timeout'));
    const status = await sendTransactionalEmail(
      { kind: 'security_alert', to: 'a@b.com', uid: 'u1', correlationId: null, email: rendered },
      { client: { send }, from: 'x', logSink: sink, now: fixedNow },
    );
    expect(status).toBe('failed');
    expect(logs[0]?.error).toBe('timeout');
  });

  it('sai do endereço sem caixa e manda as respostas para o contato único', async () => {
    const deps = defaultEmailDeps({});
    expect(DEFAULT_FROM).toContain('nao-responda@eximiatech.com.br');
    expect(deps.from).toBe(DEFAULT_FROM);
    expect(deps.replyTo).toBe(NEXO_CONTACT_EMAIL);
    const send = vi.fn<EmailClient['send']>().mockResolvedValue({ id: 're_2', error: null });
    await sendTransactionalEmail(
      { kind: 'security_alert', to: 'a@b.com', uid: 'u1', correlationId: null, email: rendered },
      { client: { send }, from: deps.from, replyTo: deps.replyTo, logSink: async () => undefined, now: fixedNow },
    );
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ replyTo: NEXO_CONTACT_EMAIL }));
  });

  it('mascara e-mail curto sem quebrar', () => {
    expect(maskEmail('a@b.com')).toBe('a*@b.com');
  });
});

describe('service account do Firebase', () => {
  it('aceita JSON válido e normaliza quebras de linha da chave', () => {
    const parsed = parseServiceAccount(
      JSON.stringify({
        project_id: 'nexo',
        client_email: 'sa@nexo.iam.gserviceaccount.com',
        private_key: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n',
      }),
    );
    expect(parsed?.projectId).toBe('nexo');
    expect(parsed?.privateKey).toContain('\nabc\n');
  });

  it('recusa ausente, vazio, malformado ou incompleto', () => {
    expect(parseServiceAccount(undefined)).toBeNull();
    expect(parseServiceAccount('  ')).toBeNull();
    expect(parseServiceAccount('{nao e json')).toBeNull();
    expect(parseServiceAccount(JSON.stringify({ project_id: 'x' }))).toBeNull();
  });
});
