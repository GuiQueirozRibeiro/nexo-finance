import { Injectable, computed, inject, signal } from '@angular/core';
import { FIREBASE_WEB_CONFIG } from '../config/firebase-config';
import { type NexoRole, type NexoSession, ROLE_LABELS, isNexoRole } from '../models/rbac';
import { AuditTrailService } from './audit-trail.service';

const DEMO_STORAGE_KEY = 'nexo.console.demo-session';

/** Subconjunto do `User` do Firebase usado aqui (facilita o teste). */
interface FirebaseUserLike {
  readonly uid: string;
  readonly email: string | null;
  readonly displayName: string | null;
  getIdToken(forceRefresh?: boolean): Promise<string>;
  getIdTokenResult(): Promise<{ claims: Record<string, unknown> }>;
}

/**
 * Sessão do console com Signals.
 *
 * - Firebase Auth real (mesmo projeto do portal e do app), carregado sob demanda
 *   para não pesar no bundle inicial. O papel vem da custom claim `role`;
 *   sem claim, a conta entra como `operador_tesouraria`.
 * - Modo Demonstração: escolhe um papel RBAC, sem token e sem chamar o BFF.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly audit = inject(AuditTrailService);
  private readonly firebaseConfig = inject(FIREBASE_WEB_CONFIG);

  private readonly _session = signal<NexoSession | null>(restoreDemoSession());
  private firebaseUser: FirebaseUserLike | null = null;

  readonly session = this._session.asReadonly();
  readonly isAuthenticated = computed(() => this._session() !== null);
  readonly isDemo = computed(() => this._session()?.source === 'demo');
  readonly role = computed<NexoRole | null>(() => this._session()?.role ?? null);
  readonly roleLabel = computed(() => {
    const role = this.role();
    return role ? ROLE_LABELS[role] : '';
  });
  readonly firebaseAvailable = this.firebaseConfig !== null;

  hasAnyRole(roles: readonly NexoRole[]): boolean {
    const role = this.role();
    return role !== null && roles.includes(role);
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
    if (!this.firebaseConfig) {
      throw new Error('Login real indisponível neste ambiente. Use o Modo Demonstração.');
    }
    const [{ initializeApp, getApps }, authModule] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
    ]);
    const app = getApps().find((a) => a.name === 'nexo-console') ??
      initializeApp(this.firebaseConfig, 'nexo-console');
    const auth = authModule.getAuth(app);
    try {
      const credential = await authModule.signInWithEmailAndPassword(auth, email, password);
      return await this.adoptFirebaseUser(credential.user);
    } catch {
      this.audit.recordSecurity('session.firebase.failed', 'refused');
      // Mensagem única: não revela se o e-mail existe.
      throw new Error('E-mail ou senha inválidos.');
    }
  }

  /** Usado pelo login e pelos testes. */
  async adoptFirebaseUser(user: FirebaseUserLike): Promise<NexoSession> {
    const token = await user.getIdTokenResult();
    const claimRole = token.claims['role'];
    const session: NexoSession = {
      uid: user.uid,
      displayName: user.displayName ?? user.email ?? 'Usuário Nexo',
      email: user.email,
      role: isNexoRole(claimRole) ? claimRole : 'operador_tesouraria',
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
    if (wasFirebase && this.firebaseConfig) {
      const [{ getApps }, { getAuth, signOut }] = await Promise.all([
        import('firebase/app'),
        import('firebase/auth'),
      ]);
      const app = getApps().find((a) => a.name === 'nexo-console');
      if (app) await signOut(getAuth(app));
    }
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
