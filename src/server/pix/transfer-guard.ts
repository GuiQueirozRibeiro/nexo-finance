/**
 * Proteções de concorrência das transferências.
 *
 * Problema: a política lê o total do dia no Asaas e só depois cria a
 * transferência. Dois pedidos simultâneos leriam o mesmo total e passariam os
 * dois pelo limite diário.
 *
 * O que este módulo faz:
 * - `runExclusive`: enfileira as transferências, de modo que cada uma só lê o
 *   total do dia depois que a anterior terminou de ser enviada ao Asaas.
 * - `TransferDedupeRegistry`: recusa a repetição do mesmo pedido (mesma chave de
 *   idempotência), que acontece em toque duplo ou reenvio por falha de rede.
 *
 * Limite conhecido: as duas proteções vivem na memória do processo. Com mais de
 * uma instância do servidor no ar, pedidos que caiam em instâncias diferentes
 * não se enxergam, e o excesso possível é de um teto por transferência para cada
 * instância simultânea. A garantia completa exige um contador atômico em
 * armazenamento confiável do servidor (Firestore com service account ou Redis).
 */

let queue: Promise<unknown> = Promise.resolve();

/** Executa as tarefas uma de cada vez, na ordem em que chegaram. */
export function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9-]{16,64}$/;

export function isValidIdempotencyKey(value: unknown): value is string {
  return typeof value === 'string' && IDEMPOTENCY_KEY_PATTERN.test(value);
}

export class TransferDedupeRegistry {
  private readonly _seen = new Map<string, number>();

  public constructor(
    private readonly _ttlMs = 15 * 60 * 1000,
    private readonly _now: () => number = Date.now,
  ) {}

  private _prune(): void {
    const limit = this._now() - this._ttlMs;
    for (const [key, at] of this._seen) {
      if (at < limit) this._seen.delete(key);
    }
  }

  /** Reserva a chave. Devolve `false` se o mesmo pedido já foi visto. */
  public reserve(uid: string, idempotencyKey: string): boolean {
    this._prune();
    const key = `${uid}:${idempotencyKey}`;
    if (this._seen.has(key)) return false;
    this._seen.set(key, this._now());
    return true;
  }

  /**
   * Libera a chave. Só deve ser chamado quando há certeza de que nada foi
   * enviado (recusa da política ou recusa explícita do gateway). Em falha de
   * rede o estado é desconhecido e a chave continua reservada.
   */
  public release(uid: string, idempotencyKey: string): void {
    this._seen.delete(`${uid}:${idempotencyKey}`);
  }
}

export const transferDedupeRegistry = new TransferDedupeRegistry();
