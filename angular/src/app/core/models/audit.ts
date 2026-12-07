export type AuditCategory = 'http' | 'security' | 'session';

export interface AuditTrailEntry {
  readonly id: string;
  readonly category: AuditCategory;
  readonly action: string;
  readonly correlationId: string | null;
  readonly method: string | null;
  readonly url: string | null;
  /** Status HTTP; 0 quando a rede falhou. */
  readonly status: number | null;
  readonly durationMs: number | null;
  readonly outcome: 'success' | 'refused' | 'error';
  readonly timestampIso: string;
}
