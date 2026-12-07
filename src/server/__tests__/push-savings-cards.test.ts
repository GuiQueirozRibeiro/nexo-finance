import { describe, expect, it, vi } from 'vitest';
import { parseSnapshotCreditCards } from '@/server/finance/user-snapshot';
import {
  MemoryDeviceRegistry,
  deviceIdForToken,
  parseDeviceRegistration,
  sanitizeDeviceName,
} from '@/server/push/device-registry';
import {
  PUSH_TEMPLATES,
  buildPushMessages,
  isExpoPushToken,
  readPushTickets,
  sendExpoPush,
} from '@/server/push/expo-push';
import { notifyUsers } from '@/server/push/notify-users';
import {
  MAX_BOXES,
  MemorySavingsBoxStore,
  parseSavingsBoxInput,
} from '@/server/savings/savings-boxes';

vi.mock('@/server/firebase/admin', () => ({ getAdminFirestore: () => null }));

const TOKEN_A = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]';
const TOKEN_B = 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]';

describe('push pela Expo', () => {
  it('aceita só tokens Expo e remove repetidos', () => {
    expect(isExpoPushToken(TOKEN_A)).toBe(true);
    expect(isExpoPushToken('ExpoPushToken[cccccccccccccccc]')).toBe(true);
    expect(isExpoPushToken('fcm:abc')).toBe(false);
    expect(isExpoPushToken('ExponentPushToken[]')).toBe(false);
    const messages = buildPushMessages([TOKEN_A, TOKEN_A, 'lixo', TOKEN_B], PUSH_TEMPLATES.pixReceived(10));
    expect(messages.map((m) => m.to)).toEqual([TOKEN_A, TOKEN_B]);
    expect(messages[0]).toMatchObject({ title: 'PIX recebido', channelId: 'alertas', priority: 'high' });
  });

  it('não expõe dados do pagador no texto do push', () => {
    const push = PUSH_TEMPLATES.pixReceived(1234.5);
    expect(push.body).toContain('1.234,50');
    expect(push.body).not.toMatch(/@|cpf|chave/i);
  });

  it('separa tokens que não existem mais', () => {
    const messages = buildPushMessages([TOKEN_A, TOKEN_B], PUSH_TEMPLATES.pixSent(5));
    const result = readPushTickets(messages, {
      data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }],
    });
    expect(result).toEqual({ sent: 1, failed: 1, invalidTokens: [TOKEN_B] });
    expect(readPushTickets(messages, null)).toMatchObject({ sent: 0, failed: 2 });
  });

  it('envia em lotes de 100 e conta falha de rede sem lançar erro', async () => {
    const tokens = Array.from({ length: 150 }, (_, i) => `ExponentPushToken[token${String(i).padStart(12, '0')}]`);
    const messages = buildPushMessages(tokens, PUSH_TEMPLATES.pixSent(1));
    const fetchImpl = vi
      .fn()
      .mockImplementationOnce(async (_url: string, init: RequestInit) => {
        const batch = JSON.parse(String(init.body)) as unknown[];
        return new Response(JSON.stringify({ data: batch.map(() => ({ status: 'ok' })) }));
      })
      .mockRejectedValueOnce(new Error('offline'));
    const result = await sendExpoPush(messages, fetchImpl, 'segredo');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1].body))).toHaveLength(100);
    expect(fetchImpl.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer segredo' });
    expect(result).toEqual({ sent: 100, failed: 50, invalidTokens: [] });
  });
});

describe('cadastro de aparelhos', () => {
  it('valida o corpo enviado pelo app', () => {
    expect(parseDeviceRegistration({ expoPushToken: TOKEN_A, platform: 'ios', deviceName: '  iPhone do Gui ' })).toEqual({
      ok: true,
      value: { expoPushToken: TOKEN_A, platform: 'ios', deviceName: 'iPhone do Gui' },
    });
    expect(parseDeviceRegistration({ expoPushToken: TOKEN_A, platform: 'web' })).toMatchObject({ ok: false });
    expect(parseDeviceRegistration({ expoPushToken: 'x', platform: 'ios' })).toMatchObject({ ok: false });
    expect(deviceIdForToken(TOKEN_A)).toHaveLength(40);
  });

  it('limpa o nome do aparelho e não o usa no alerta', () => {
    expect(sanitizeDeviceName('iPhone de João', 'ios')).toBe('iPhone de João');
    expect(sanitizeDeviceName('Ligue 0800! https://golpe.com <b>', 'ios')).toBe('Ligue 0800 https golpe.com b');
    expect(sanitizeDeviceName('\u0000\n', 'android')).toBe('Android');
    expect(sanitizeDeviceName(undefined, 'ios')).toBe('iPhone');
    expect(PUSH_TEMPLATES.newDevice('android').body).toContain('celular Android');
  });

  it('um token pertence a uma conta só', async () => {
    const registry = new MemoryDeviceRegistry();
    const device = { expoPushToken: TOKEN_A, platform: 'ios' as const, deviceName: 'iPhone' };
    await registry.register('u1', device);
    expect(await registry.register('u2', device)).toBe(true);
    expect(await registry.list('u1')).toHaveLength(0);
    expect(await registry.list('u2')).toHaveLength(1);
    // A conta anterior não consegue tirar o aparelho do dono atual.
    await registry.unregister('u1', TOKEN_A);
    expect(await registry.list('u2')).toHaveLength(1);
  });

  it('marca aparelho novo só na primeira vez', async () => {
    const registry = new MemoryDeviceRegistry();
    const device = { expoPushToken: TOKEN_A, platform: 'ios' as const, deviceName: 'iPhone' };
    expect(await registry.register('u1', device)).toBe(true);
    expect(await registry.register('u1', device)).toBe(false);
    expect(await registry.list('u1')).toHaveLength(1);
    await registry.unregister('u1', TOKEN_A);
    expect(await registry.list('u1')).toHaveLength(0);
  });
});

describe('notifyUsers', () => {
  it('envia a todos os aparelhos, pula o excluído e apaga token inválido', async () => {
    const registry = new MemoryDeviceRegistry();
    await registry.register('u1', { expoPushToken: TOKEN_A, platform: 'ios', deviceName: 'A' });
    await registry.register('u2', { expoPushToken: TOKEN_B, platform: 'android', deviceName: 'B' });
    const send = vi.fn(async (_messages: readonly { to: string }[]) => ({ sent: 1, failed: 1, invalidTokens: [TOKEN_B] }));

    await notifyUsers(['u1', 'u2'], PUSH_TEMPLATES.pixReceived(1), { registry, send });
    expect(send.mock.calls[0]?.[0].map((m) => m.to).sort()).toEqual([TOKEN_A, TOKEN_B]);
    expect(await registry.list('u2')).toHaveLength(0);

    send.mockClear();
    await notifyUsers(['u1'], PUSH_TEMPLATES.newDevice('ios'), { registry, send, exceptToken: TOKEN_A });
    expect(send).not.toHaveBeenCalled();
  });

  it('não repete o envio com a mesma chave e não lança erro', async () => {
    const registry = new MemoryDeviceRegistry();
    await registry.register('u1', { expoPushToken: TOKEN_A, platform: 'ios', deviceName: 'A' });
    const claimed = new Set<string>();
    const claimDedupe = async (key: string) => (claimed.has(key) ? false : (claimed.add(key), true));
    const send = vi.fn(async () => ({ sent: 1, failed: 0, invalidTokens: [] }));

    await notifyUsers(['u1'], PUSH_TEMPLATES.pixReceived(1), { registry, send, claimDedupe, dedupeKey: 'k1' });
    await notifyUsers(['u1'], PUSH_TEMPLATES.pixReceived(1), { registry, send, claimDedupe, dedupeKey: 'k1' });
    expect(send).toHaveBeenCalledTimes(1);

    const broken = { ...registry, kind: 'memory' as const, list: async () => { throw new Error('db'); }, register: registry.register, unregister: registry.unregister };
    await expect(notifyUsers(['u1'], PUSH_TEMPLATES.pixReceived(1), { registry: broken, send })).resolves.toMatchObject({ sent: 0 });
  });
});

describe('caixinhas', () => {
  it('valida nome, meta e valor guardado', () => {
    expect(parseSavingsBoxInput({ name: '  Viagem   Japão ', targetBrl: 15000.555, savedBrl: 100 })).toEqual({
      ok: true,
      value: { id: null, name: 'Viagem Japão', targetBrl: 15000.56, savedBrl: 100 },
    });
    expect(parseSavingsBoxInput({ name: 'A', targetBrl: 10 })).toMatchObject({ ok: false });
    expect(parseSavingsBoxInput({ name: 'Reserva', targetBrl: 0 })).toMatchObject({ ok: false });
    expect(parseSavingsBoxInput({ name: 'Reserva', targetBrl: 10, savedBrl: -1 })).toMatchObject({ ok: false });
    expect(parseSavingsBoxInput({ id: '../x', name: 'Reserva', targetBrl: 10 })).toMatchObject({ ok: false });
  });

  it('cria, atualiza, limita a quantidade e apaga', async () => {
    const store = new MemorySavingsBoxStore();
    const created = await store.save('u1', { id: null, name: 'Reserva', targetBrl: 1000, savedBrl: 0 });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const updated = await store.save('u1', { id: created.box.id, name: 'Reserva', targetBrl: 1000, savedBrl: 250 });
    expect(updated).toMatchObject({ ok: true, box: { savedBrl: 250, createdAtIso: created.box.createdAtIso } });
    expect(await store.save('u1', { id: 'naoexiste1', name: 'X1', targetBrl: 1, savedBrl: 0 })).toMatchObject({ status: 404 });
    expect(await store.list('u2')).toHaveLength(0);

    for (let i = 1; i < MAX_BOXES; i += 1) {
      await store.save('u1', { id: null, name: `Meta ${i}`, targetBrl: 10, savedBrl: 0 });
    }
    expect(await store.save('u1', { id: null, name: 'Demais', targetBrl: 10, savedBrl: 0 })).toMatchObject({ status: 409 });
    await store.remove('u1', created.box.id);
    expect(await store.list('u1')).toHaveLength(MAX_BOXES - 1);
  });
});

describe('cartões do snapshot', () => {
  it('lê o formato do portal e descarta os de demonstração', () => {
    const cards = parseSnapshotCreditCards([
      { id: 'card-nubank-uv', cardName: 'Demo', limits: [1, 2] },
      {
        id: 'card-real-1',
        cardName: 'Nubank',
        institution: 'NUBANK',
        lastFourDigits: '**** 1234',
        brand: 'MASTERCARD_BLACK',
        limits: [1500, 8000],
        closingDay: 3,
        dueDay: 40,
        invoiceStatus: 'CLOSED',
      },
      'lixo',
    ]);
    expect(cards).toEqual([
      {
        id: 'card-real-1',
        cardName: 'Nubank',
        institution: 'NUBANK',
        lastFourDigits: '1234',
        brand: 'MASTERCARD_BLACK',
        usedAmount: 1500,
        totalLimit: 8000,
        closingDay: 3,
        dueDay: 31,
        invoiceStatus: 'CLOSED',
      },
    ]);
    expect(parseSnapshotCreditCards(undefined)).toEqual([]);
  });
});
