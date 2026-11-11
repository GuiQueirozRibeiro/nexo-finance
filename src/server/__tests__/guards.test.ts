import { describe, expect, it } from 'vitest';
import {
  TransferDedupeRegistry,
  isValidIdempotencyKey,
  runExclusive,
} from '@/server/pix/transfer-guard';
import {
  authorizeWebhookSimulation,
  simulationWebhookEngine,
} from '@/server/webhooks/simulation-guard';
import { globalWebhookEngine } from '@/domain';

describe('runExclusive', () => {
  it('executa uma tarefa por vez, na ordem de chegada, mesmo quando uma falha', async () => {
    const log: string[] = [];
    const task = (name: string, ms: number, fail = false) => () =>
      new Promise<string>((resolve, reject) => {
        log.push(`inicio ${name}`);
        setTimeout(() => {
          log.push(`fim ${name}`);
          if (fail) reject(new Error(name));
          else resolve(name);
        }, ms);
      });

    const results = await Promise.allSettled([
      runExclusive(task('a', 30)),
      runExclusive(task('b', 5, true)),
      runExclusive(task('c', 1)),
    ]);

    expect(log).toEqual(['inicio a', 'fim a', 'inicio b', 'fim b', 'inicio c', 'fim c']);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });

  it('dois pedidos simultâneos não leem o mesmo total do dia', async () => {
    // Simula a rota: lê o total, confere o limite e só então registra o envio.
    let spentCents = 0;
    const dailyLimitCents = 5000;
    const transfer = (amountCents: number) =>
      runExclusive(async () => {
        const seen = spentCents;
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (seen + amountCents > dailyLimitCents) return 'recusada';
        spentCents = seen + amountCents;
        return 'enviada';
      });

    const outcomes = await Promise.all([transfer(3000), transfer(3000), transfer(3000)]);
    expect(outcomes).toEqual(['enviada', 'recusada', 'recusada']);
    expect(spentCents).toBe(3000);
  });
});

describe('TransferDedupeRegistry', () => {
  it('recusa o mesmo pedido repetido e separa por usuário', () => {
    const registry = new TransferDedupeRegistry();
    expect(registry.reserve('uid-1', 'chave-aaaaaaaaaaaaaaaa')).toBe(true);
    expect(registry.reserve('uid-1', 'chave-aaaaaaaaaaaaaaaa')).toBe(false);
    expect(registry.reserve('uid-2', 'chave-aaaaaaaaaaaaaaaa')).toBe(true);
  });

  it('libera a chave só quando pedido, e expira depois do prazo', () => {
    let now = 0;
    const registry = new TransferDedupeRegistry(1000, () => now);
    registry.reserve('uid-1', 'k1');
    registry.release('uid-1', 'k1');
    expect(registry.reserve('uid-1', 'k1')).toBe(true);

    now = 500;
    expect(registry.reserve('uid-1', 'k1')).toBe(false);
    now = 2000;
    expect(registry.reserve('uid-1', 'k1')).toBe(true);
  });

  it('valida o formato da chave de idempotência', () => {
    expect(isValidIdempotencyKey('a1b2c3d4e5f60718293a4b5c6d7e8f90')).toBe(true);
    expect(isValidIdempotencyKey('3f2b1c9e-7a4d-4e21-9b10-0c5d6e7f8a9b')).toBe(true);
    expect(isValidIdempotencyKey('curta')).toBe(false);
    expect(isValidIdempotencyKey('com espaco e simbolos !!!!!!')).toBe(false);
    expect(isValidIdempotencyKey(undefined)).toBe(false);
    expect(isValidIdempotencyKey(12345678901234567890)).toBe(false);
  });
});

describe('simulação de webhook', () => {
  const holder = { uid: 'dono', isAnonymous: false };

  it('fica desligada por padrão e exige a variável explícita', () => {
    expect(authorizeWebhookSimulation(holder, { NEXO_TRANSFER_ALLOWED_UIDS: 'dono' }).allowed).toBe(false);
    expect(
      authorizeWebhookSimulation(holder, {
        NEXO_ALLOW_WEBHOOK_SIMULATION: 'TRUE',
        NEXO_TRANSFER_ALLOWED_UIDS: 'dono',
      }).allowed,
    ).toBe(false);
  });

  it('com a variável ligada, só titular não anônimo simula', () => {
    const env = { NEXO_ALLOW_WEBHOOK_SIMULATION: 'true', NEXO_TRANSFER_ALLOWED_UIDS: 'dono' };
    expect(authorizeWebhookSimulation(holder, env).allowed).toBe(true);
    expect(authorizeWebhookSimulation({ uid: 'outro', isAnonymous: false }, env).allowed).toBe(false);
    expect(authorizeWebhookSimulation({ uid: 'dono', isAnonymous: true }, env).allowed).toBe(false);
  });

  it('evento simulado não ocupa a chave de idempotência de um evento real', () => {
    const event = {
      eventName: 'PAYMENT_RECEIVED',
      resourceId: `pay_isolamento_${Date.now()}`,
      confirmedValueBrl: 10,
      description: 'teste',
    } as const;

    const simulated = simulationWebhookEngine.settleAsaasEvent({
      ...event,
      verifiedWithRemoteApi: false,
    });
    expect(globalWebhookEngine.hasProcessed(simulated.idempotencyKey)).toBe(false);

    const real = globalWebhookEngine.settleAsaasEvent({ ...event, verifiedWithRemoteApi: true });
    expect(real.idempotencyKey).toBe(simulated.idempotencyKey);
    expect(globalWebhookEngine.hasProcessed(real.idempotencyKey)).toBe(true);
  });
});
