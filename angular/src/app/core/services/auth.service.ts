import { Injectable, computed, inject, signal } from '@angular/core';
import { CONSOLE_ROLE_RESOLVER } from '../config/console-role-resolver';
import { FIREBASE_GATEWAY, type FirebaseUserLike } from '../config/firebase-gateway';
import { type NexoRole, type NexoSession, ROLE_LABELS, isNexoRole } from '../models/rbac';
import { AuditTrailService } from './audit-trail.service';

export const NO_CONSOLE_ROLE_MESSAGE = 'Conta sem permissão para o console.';
export const INVALID_CREDENTIALS_MESSAGE = 'E-mail ou senha inválidos.';

const DEMO_STORAGE_KEY = 'nexo.console.demo-session';
/** Tempo máximo esperando o Firebase dizer se há usuário salvo. */
const RESTORE_TIMEOUT_MS = 4_000;

/**
 * Sessão do console com Signals.
 *
 * - Firebase Auth real (mesmo projeto do portal e do app), carregado sob demanda.
 *   O papel vem sempre do BFF (`GET /api/console/session`, listas
 *   `NEXO_ADMIN_UIDS` e `NEXO_TRANSFER_ALLOWED_UIDS`). Sem papel: signOut.
 * - Ao recarregar a página, `restoreSession()` espera o `onAuthStateChanged`
 *   e revalida o papel antes de qualquer guard rodar.
 * - Modo Demonstração: escolhe um papel RBAC, sem token e sem chamar o BFF.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly audit = inject(AuditTrailService);
  private readonly firebase = inject(FIREBASE_GATEWAY);
  private readonly resolveRole = inject(CONSOLE_ROLE_RESOLVER);

  private readonly _session = signal<NexoSession | null>(restoreDemoSession());
  private readonly _restoring = signal(false);
  private firebaseUser: FirebaseUserLike | null = null;

  readonly session = this._session.asReadonly();
  readonly restoring = this._restoring.asReadonly();
  readonly isAuthenticated = computed(() => this._session() !== null);
  readonly isDemo = computed(() => this._session()?.source === 'demo');
  readonly role = computed<NexoRole | null>(() => this._session()?.role ?? null);
  readonly roleLabel = computed(() => {
    const role = this.role();
    return role ? ROLE_LABELS[role] : '';
  });
  readonly firebaseAvailable = this.firebase !== null;

  hasAnyRole(roles: readonly NexoRole[]): boolean {
    const role = this.role();
    return role !== null && roles.includes(role);
  }

  /**
   * Chamado no início da aplicação. Resolve quando o Firebase informa o
   * usuário salvo (ou após o tempo limite). Nunca rejeita.
   */
  async restoreSession(): Promise<void> {
    if (!this.firebase || this.isDemo()) return;
    this._restoring.set(true);
    try {
      const user = await this.firebase.waitForUser(RESTORE_TIMEOUT_MS);
      if (!user) return;
      try {
        await this.adoptFirebaseUser(user);
        this.audit.recordSecurity('session.firebase.restored');
      } catch {
        await this.firebase.signOut();
      }
    } catch {
      // Firebase indisponível: segue sem sessão.
    } finally {
      this._restoring.set(false);
    }
  }

  startDemo(role: NexoRole): NexoSession {
    const session: NexoSession = {
      uid: `demo-${role}`,
      displayName: `Demonstração (${ROLE_LABELS[role]})`,
      email: null,
      role,
      source: 'demo',
      startedAtIso: new Date().toISOString(),
    };
    this.firebaseUser = null;
    this._session.set(session);
    sessionStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(session));
    this.audit.recordSecurity(`session.demo.started:${role}`);
    return session;
  }

  async signInWithEmail(email: string, password: string): Promise<NexoSession> {
    if (!this.firebase) {
      throw new Error('Login real indisponível neste ambiente. Use o Modo Demonstração.');
    }
    let user: FirebaseUserLike;
    try {
      user = await this.firebase.signIn(email, password);
    } catch {
      this.audit.recordSecurity('session.firebase.failed', 'refused');
      // Mensagem única: não revela se o e-mail existe.
      throw new Error(INVALID_CREDENTIALS_MESSAGE);
    }
    try {
      return await this.adoptFirebaseUser(user);
    } catch (error) {
      await this.firebase.signOut();
      throw error;
    }
  }

  /**
   * Falha fechada: sem papel confirmado pelo BFF, nenhuma sessão é aberta.
   */
  async adoptFirebaseUser(user: FirebaseUserLike): Promise<NexoSession> {
    const role = await this.resolveRole(await user.getIdToken());
    if (!role) {
      this.firebaseUser = null;
      this._session.set(null);
      this.audit.recordSecurity('session.firebase.no-role', 'refused');
      throw new Error(NO_CONSOLE_ROLE_MESSAGE);
    }
    const session: NexoSession = {
      uid: user.uid,
      displayName: user.displayName ?? user.email ?? 'Usuário Nexo',
      email: user.email,
      role,
      source: 'firebase',
      startedAtIso: new Date().toISOString(),
    };
    this.firebaseUser = user;
    sessionStorage.removeItem(DEMO_STORAGE_KEY);
    this._session.set(session);
    this.audit.recordSecurity(`session.firebase.started:${session.role}`);
    return session;
  }

  /** Token só existe na sessão Firebase; a demonstração nunca manda token. */
  async getIdToken(): Promise<string | null> {
    return this.firebaseUser ? this.firebaseUser.getIdToken() : null;
  }

  async signOut(reason: 'user' | 'expired' = 'user'): Promise<void> {
    const wasFirebase = this.firebaseUser !== null;
    this.firebaseUser = null;
    this._session.set(null);
    sessionStorage.removeItem(DEMO_STORAGE_KEY);
    this.audit.recordSecurity(`session.ended:${reason}`);
    if (wasFirebase && this.firebase) await this.firebase.signOut();
  }
}

function restoreDemoSession(): NexoSession | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NexoSession>;
    if (parsed.source !== 'demo' || !isNexoRole(parsed.role) || typeof parsed.uid !== 'string') {
      return null;
    }
    return parsed as NexoSession;
  } catch {
    return null;
  }
}
