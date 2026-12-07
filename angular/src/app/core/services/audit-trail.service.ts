import { Injectable, computed, signal } from '@angular/core';
import type { AuditTrailEntry } from '../models/audit';

const MAX_ENTRIES = 200;

/**
 * Trilha de auditoria do console.
 *
 * Local: guarda os últimos eventos em um signal (tela /auditoria).
 * Remota: cada requisição leva o mesmo `X-Correlation-Id` que o BFF grava em
 * `audit_logs` no Firestore, então um evento daqui é rastreável no servidor.
 */
@Injectable({ providedIn: 'root' })
export class AuditTrailService {
  private readonly _entries = signal<readonly AuditTrailEntry[]>([]);

  readonly entries = this._entries.asReadonly();
  readonly failures = computed(() => this._entries().filter((e) => e.outcome !== 'success'));
  readonly count = computed(() => this._entries().length);

  record(entry: Omit<AuditTrailEntry, 'id' | 'timestampIso'>): AuditTrailEntry {
    const full: AuditTrailEntry = {
      ...entry,
      url: entry.url ? stripQuery(entry.url) : null,
      id: crypto.randomUUID(),
      timestampIso: new Date().toISOString(),
    };
    this._entries.update((list) => [full, ...list].slice(0, MAX_ENTRIES));
    return full;
  }

  recordSecurity(action: string, outcome: AuditTrailEntry['outcome'] = 'success'): AuditTrailEntry {
    return this.record({
      category: 'security',
      action,
      correlationId: null,
      method: null,
      url: null,
      status: null,
      durationMs: null,
      outcome,
    });
  }

  findByCorrelationId(correlationId: string): readonly AuditTrailEntry[] {
    return this._entries().filter((e) => e.correlationId === correlationId);
  }

  clear(): void {
    this._entries.set([]);
  }
}

/** Query string pode carregar dado pessoal: fica fora da trilha. */
function stripQuery(url: string): string {
  const index = url.indexOf('?');
  return index === -1 ? url : url.slice(0, index);
}
