/** Papéis do console corporativo (RBAC). */
export type NexoRole = 'admin_banco' | 'analista_risco' | 'operador_tesouraria';

export const NEXO_ROLES: readonly NexoRole[] = [
  'admin_banco',
  'analista_risco',
  'operador_tesouraria',
];

export const ROLE_LABELS: Readonly<Record<NexoRole, string>> = {
  admin_banco: 'Administrador do banco',
  analista_risco: 'Analista de risco',
  operador_tesouraria: 'Operador de tesouraria',
};

export function isNexoRole(value: unknown): value is NexoRole {
  return typeof value === 'string' && (NEXO_ROLES as readonly string[]).includes(value);
}

export type SessionSource = 'firebase' | 'demo';

export interface NexoSession {
  readonly uid: string;
  readonly displayName: string;
  readonly email: string | null;
  readonly role: NexoRole;
  readonly source: SessionSource;
  readonly startedAtIso: string;
}
