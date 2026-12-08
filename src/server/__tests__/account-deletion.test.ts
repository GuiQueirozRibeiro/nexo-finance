import { describe, expect, it, vi } from 'vitest';
import {
  type AccountDataPurger,
  type DeleteAccountDeps,
  type DeletionUser,
  type HolderFinances,
  type RequestCodeDeps,
  deleteAccount,
  parseDeleteAccountBody,
  pseudonymizeUid,
  requestDeletionCode,
} from '@/server/account/account-deletion';
import {
  DELETION_CODE_COOLDOWN_MS,
  DELETION_CODE_TTL_MS,
  MemoryDeletionCodeStore,
  hashDeletionCode,
  issueDeletionCode,
  verifyDeletionCode,
} from '@/server/account/deletion-code';
import type { AuditEventInput } from '@/server/audit/audit-log';
import { sanitizeAuditMetadata } from '@/server/audit/audit-log';

const T0 = new Date('2026-12-08T12:00:00Z');
const FRESH = T0.getTime() / 1000 - 30;
const USER: DeletionUser = { uid: 'user-1', email: 'cliente@exemplo.com', isAnonymous: false, issuedAtSec: FRESH };
const HOLDER: DeletionUser = { uid: 'holder-1', email: 'titular@exemplo.com', isAnonymous: false, issuedAtSec: FRESH };

function setup(options: { finances?: HolderFinances; purgeFails?: boolean } = {}) {
  const codes = new MemoryDeletionCodeStore();
  const audits: AuditEventInput[] = [];
  const purged: { uid: string; pseudonym: string }[] = [];
  const deletedAuth: string[] = [];
  const purger: AccountDataPurger = {
    purge: vi.fn(async (uid: string, pseudonym: string) => {
      if (options.purgeFails) throw new Error('firestore fora');
      purged.push({ uid, pseudonym });
    }),
  };
  const holderFinances = vi.fn(async () => options.finances ?? ({ ok: true } as const));
  const base = {
    isHolder: (user: DeletionUser) => user.uid === HOLDER.uid,
    holderFinances,
    codes,
    audit: async (input: AuditEventInput) => {
      audits.push(input);
    },
    context: { correlationId: 'corr-1', origin: null },
    now: T0,
  };
  const deleteDeps: DeleteAccountDeps = {
    ...base,
    purger,
    deleteAuthUser: async (uid) => {
      deletedAuth.push(uid);
    },
  };
  const sent: { to: string; code: string }[] = [];
  const codeDeps: RequestCodeDeps = {
    ...base,
    sendCode: async (to, code) => {
      sent.push({ to, code });
      return true;
    },
  };
  return { codes, audits, purged, deletedAuth, deleteDeps, codeDeps, sent, holderFinances };
}

describe('código de exclusão', () => {
  it('guarda só o hash, respeita o intervalo de 60 s e expira em 10 min', async () => {
    const store = new MemoryDeletionCodeStore();
    const code = await issueDeletionCode('u', store, T0, () => '123456');
    expect(code).toBe('123456');
    const stored = await store.get('u');
    expect(stored?.codeHash).toBe(hashDeletionCode('u', '123456'));
    expect(JSON.stringify(stored)).not.toContain('123456');

    expect(await issueDeletionCode('u', store, new Date(T0.getTime() + 30_000))).toBeNull();
    expect(await verifyDeletionCode('u', '123456', store, new Date(T0.getTime() + DELETION_CODE_TTL_MS + 1))).toBe(
      'expired',
    );
    expect(await verifyDeletionCode('u', '123456', store, T0)).toBe('valid');
    // Uso único: o acerto consome o código.
    expect(await verifyDeletionCode('u', '123456', store, T0)).toBe('missing');
    expect(
      await issueDeletionCode('u', store, new Date(T0.getTime() + DELETION_CODE_COOLDOWN_MS), () => '654321'),
    ).toBe('654321');
  });

  it('bloqueia depois de 5 erros, mesmo com o código certo', async () => {
    const store = new MemoryDeletionCodeStore();
    await issueDeletionCode('u', store, T0, () => '111111');
    for (let i = 0; i < 4; i += 1) expect(await verifyDeletionCode('u', '000000', store, T0)).toBe('invalid');
    expect(await verifyDeletionCode('u', '000000', store, T0)).toBe('locked');
    expect(await verifyDeletionCode('u', '111111', store, T0)).toBe('locked');
  });

  it('não envia código para conta sem e-mail nem para titular com saldo', async () => {
    const anon = setup();
    const noEmail = await requestDeletionCode({ uid: 'a', email: null, isAnonymous: true }, anon.codeDeps);
    expect(noEmail).toMatchObject({ ok: false, reason: 'no_email' });

    const rich = setup({ finances: { ok: false, reason: 'balance' } });
    const refused = await requestDeletionCode(HOLDER, rich.codeDeps);
    expect(refused).toMatchObject({ ok: false, status: 409, reason: 'balance' });
    expect(refused.ok ? null : refused.support?.email).toBeTruthy();
    expect(rich.sent).toHaveLength(0);
  });

  it('envia o código, mascara o e-mail e registra auditoria sem IP', async () => {
    const env = setup();
    const result = await requestDeletionCode(USER, env.codeDeps);
    expect(result).toMatchObject({ ok: true, emailMasked: 'cl*****@exemplo.com', expiresInMinutes: 10 });
    expect(env.sent).toHaveLength(1);
    expect(env.sent[0]?.code).toMatch(/^\d{6}$/);
    expect(env.audits[0]).toMatchObject({ action: 'account.deletion_code.sent', ip: null });

    const again = await requestDeletionCode(USER, env.codeDeps);
    expect(again).toMatchObject({ ok: false, status: 429, reason: 'cooldown' });
  });

  it('apaga o código guardado quando o e-mail não sai', async () => {
    const env = setup();
    const result = await requestDeletionCode(USER, { ...env.codeDeps, sendCode: async () => false });
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(await env.codes.get(USER.uid)).toBeNull();
  });
});

describe('exclusão de conta', () => {
  it('exige a palavra EXCLUIR', async () => {
    const env = setup();
    expect(await deleteAccount(USER, { confirmation: 'sim', code: null }, env.deleteDeps)).toMatchObject({
      ok: false,
      status: 422,
      reason: 'confirmation',
    });
    expect(env.purged).toHaveLength(0);
  });

  it('recusa token antigo ou sem data de emissão (precisa renovar)', async () => {
    const env = setup();
    const stale = { ...USER, issuedAtSec: T0.getTime() / 1000 - 6 * 60 };
    expect(await deleteAccount(stale, { confirmation: 'EXCLUIR', code: null }, env.deleteDeps)).toMatchObject({
      ok: false,
      status: 401,
      reason: 'stale_token',
    });
    const { issuedAtSec: _ignored, ...noIat } = USER;
    expect(await deleteAccount(noIat, { confirmation: 'EXCLUIR', code: null }, env.deleteDeps)).toMatchObject({
      reason: 'stale_token',
    });
    expect(env.purged).toHaveLength(0);
  });

  it('conta comum: apaga dados, depois a conta do Auth, e audita com pseudônimo', async () => {
    const env = setup();
    const result = await deleteAccount(USER, parseDeleteAccountBody({ confirmation: 'EXCLUIR' }), env.deleteDeps);
    expect(result).toEqual({ ok: true });
    const pseudonym = pseudonymizeUid(USER.uid);
    expect(env.purged).toEqual([{ uid: USER.uid, pseudonym }]);
    expect(env.deletedAuth).toEqual([USER.uid]);
    const last = env.audits.at(-1);
    expect(last).toMatchObject({ action: 'account.deleted', uid: pseudonym, ip: null });
    expect(JSON.stringify(last)).not.toContain(USER.uid);
    expect(JSON.stringify(last)).not.toContain(USER.email);
    expect(env.holderFinances).not.toHaveBeenCalled();
  });

  it('conta comum com código: confere o código quando ele vem', async () => {
    const env = setup();
    await issueDeletionCode(USER.uid, env.codes, T0, () => '246810');
    expect(await deleteAccount(USER, { confirmation: 'EXCLUIR', code: '000000' }, env.deleteDeps)).toMatchObject({
      ok: false,
      status: 403,
      reason: 'code_invalid',
    });
    expect(await deleteAccount(USER, { confirmation: 'EXCLUIR', code: 'abc' }, env.deleteDeps)).toMatchObject({
      reason: 'code_invalid',
    });
    expect(await deleteAccount(USER, { confirmation: 'EXCLUIR', code: '246810' }, env.deleteDeps)).toEqual({ ok: true });
  });

  it('titular: sem código é recusado', async () => {
    const env = setup();
    const result = await deleteAccount(HOLDER, { confirmation: 'EXCLUIR', code: null }, env.deleteDeps);
    expect(result).toMatchObject({ ok: false, status: 403, reason: 'code_required' });
    expect(env.purged).toHaveLength(0);
    expect(env.audits[0]).toMatchObject({ action: 'account.deletion.refused', metadata: { reason: 'code_required' } });
  });

  it('titular: saldo, pendência ou Asaas fora do ar bloqueiam e indicam o suporte', async () => {
    for (const [reason, status] of [
      ['balance', 409],
      ['pending', 409],
      ['unavailable', 503],
    ] as const) {
      const env = setup({ finances: { ok: false, reason } });
      await issueDeletionCode(HOLDER.uid, env.codes, T0, () => '135790');
      const result = await deleteAccount(HOLDER, { confirmation: 'EXCLUIR', code: '135790' }, env.deleteDeps);
      expect(result).toMatchObject({ ok: false, status, reason });
      expect(result.ok ? null : result.support?.email).toBeTruthy();
      expect(env.purged).toHaveLength(0);
      expect(env.deletedAuth).toHaveLength(0);
    }
  });

  it('titular: código certo, saldo zero e nada pendente libera a exclusão', async () => {
    const env = setup();
    await issueDeletionCode(HOLDER.uid, env.codes, T0, () => '975310');
    const result = await deleteAccount(HOLDER, { confirmation: 'EXCLUIR', code: '975310' }, env.deleteDeps);
    expect(result).toEqual({ ok: true });
    expect(env.holderFinances).toHaveBeenCalledOnce();
    expect(env.deletedAuth).toEqual([HOLDER.uid]);
  });

  it('falha na limpeza não exclui a conta do Auth (o pedido pode ser repetido)', async () => {
    const env = setup({ purgeFails: true });
    const result = await deleteAccount(USER, { confirmation: 'EXCLUIR', code: null }, env.deleteDeps);
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(env.deletedAuth).toHaveLength(0);
  });

  it('pseudônimo é estável, não contém o uid e o motivo da recusa passa na auditoria', () => {
    expect(pseudonymizeUid('abc')).toBe(pseudonymizeUid('abc'));
    expect(pseudonymizeUid('abc')).not.toContain('abc');
    expect(pseudonymizeUid('abc')).toMatch(/^excluido_[0-9a-f]{24}$/);
    expect(sanitizeAuditMetadata({ reason: 'balance', holder: true })).toEqual({ reason: 'balance', holder: true });
  });
});
