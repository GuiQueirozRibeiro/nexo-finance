/**
 * Cliente Firebase (Auth + Cloud Firestore) configurado para o projeto oficial `nexo-eximiatech`.
 *
 * Mantém tipagem estrita (zero `any`), suporte a SSR no Next.js e sincronização em tempo real
 * por usuário autenticado (`users/{uid}/finance/snapshot`).
 */

import { type FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  type Auth,
  type User,
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  type Firestore,
  doc,
  getDoc,
  getFirestore,
  setDoc,
} from 'firebase/firestore';
import {
  type Either,
  type Failure,
  NetworkFailure,
  left,
  right,
} from '../index';

export interface NexoAuthUser {
  readonly uid: string;
  readonly email: string | null;
  readonly displayName: string;
  readonly isAnonymous: boolean;
}

export interface FirestoreUserFinanceSnapshot {
  readonly accounts: readonly unknown[];
  readonly transactions: readonly unknown[];
  readonly creditCards?: readonly unknown[];
  readonly costCenters?: readonly unknown[];
  readonly subscriptions?: readonly unknown[];
  readonly pixKeys?: readonly unknown[];
  readonly updatedAtIso?: string;
}

export type AuthStateListener = (user: NexoAuthUser | null) => void;

/**
 * Resultado da leitura do snapshot na nuvem. `error` (rede, permissão) é
 * diferente de `missing` (primeiro login): só no segundo caso o app pode criar
 * o documento vazio. Tratar erro como "não existe" apagaria os dados da nuvem.
 */
export type SnapshotLoadResult =
  | {
      readonly status: 'found';
      readonly snapshot: FirestoreUserFinanceSnapshot;
    }
  | { readonly status: 'missing' }
  | { readonly status: 'error' };

/** Prefixo das tabelas guardadas no navegador; apagadas ao sair da conta. */
const LOCAL_CACHE_PREFIX = 'nexo_finance_';
/** Uid dono da cópia local (começa com o prefixo, então sai junto na limpeza). */
const LOCAL_CACHE_OWNER_KEY = `${LOCAL_CACHE_PREFIX}owner_uid`;
/** Chaves antigas com dados pessoais fora do prefixo; apagadas junto. */
const LEGACY_PERSONAL_KEYS = ['nexo_kyc_profile_v1'] as const;

const FIREBASE_CONFIG = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? '',
} as const;

export class FirebaseClientManager {
  private static _app: FirebaseApp | null = null;
  private static _auth: Auth | null = null;
  private static _db: Firestore | null = null;
  private static _currentUser: NexoAuthUser | null = null;
  private static _initialized = false;
  /** Vira `true` quando o Firebase Auth termina de ler a sessão salva no navegador. */
  private static _authResolved = false;
  private static readonly _listeners = new Set<AuthStateListener>();

  private constructor() {}

  private static _ensureInitialized(): {
    readonly app: FirebaseApp;
    readonly auth: Auth;
    readonly db: Firestore;
  } {
    if (!FirebaseClientManager._app) {
      const existing = getApps();
      FirebaseClientManager._app =
        existing.length > 0 && existing[0]
          ? existing[0]
          : initializeApp(FIREBASE_CONFIG);
      FirebaseClientManager._auth = getAuth(FirebaseClientManager._app);
      FirebaseClientManager._db = getFirestore(FirebaseClientManager._app);
    }

    if (
      !FirebaseClientManager._initialized &&
      typeof window !== 'undefined' &&
      FirebaseClientManager._auth
    ) {
      FirebaseClientManager._initialized = true;
      onAuthStateChanged(FirebaseClientManager._auth, (fbUser) => {
        FirebaseClientManager._currentUser = fbUser
          ? FirebaseClientManager._mapUser(fbUser)
          : null;
        FirebaseClientManager._bindLocalCacheToUser(fbUser?.uid ?? null);
        FirebaseClientManager._authResolved = true;
        FirebaseClientManager._notify();
      });
    }

    return {
      app: FirebaseClientManager._app,
      auth: FirebaseClientManager._auth!,
      db: FirebaseClientManager._db!,
    };
  }

  private static _mapUser(user: User): NexoAuthUser {
    const fallbackName = user.email
      ? (user.email.split('@')[0] ?? 'Cliente Nexo')
      : 'Cliente Nexo';
    return {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName || fallbackName,
      isAnonymous: user.isAnonymous,
    };
  }

  private static _notify(): void {
    for (const listener of FirebaseClientManager._listeners) {
      listener(FirebaseClientManager._currentUser);
    }
  }

  public static getCurrentUser(): NexoAuthUser | null {
    if (typeof window === 'undefined') {
      return null;
    }
    FirebaseClientManager._ensureInitialized();
    return FirebaseClientManager._currentUser;
  }

  /**
   * ID Token do usuário autenticado, renovado pelo SDK quando está perto de expirar.
   * É o que as rotas do BFF exigem em `Authorization: Bearer ...`.
   */
  public static async getIdToken(forceRefresh = false): Promise<string | null> {
    if (typeof window === 'undefined') {
      return null;
    }
    try {
      const { auth } = FirebaseClientManager._ensureInitialized();
      return auth.currentUser ? await auth.currentUser.getIdToken(forceRefresh) : null;
    } catch {
      return null;
    }
  }

  /** Cabeçalhos JSON com o token do usuário, para chamadas às rotas `/api/*`. */
  public static async buildApiHeaders(
    options: { readonly forceRefresh?: boolean } = {},
  ): Promise<Record<string, string>> {
    const token = await FirebaseClientManager.getIdToken(options.forceRefresh === true);
    return token
      ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
      : { 'Content-Type': 'application/json' };
  }

  /** `true` depois que o Firebase Auth leu a sessão salva (com ou sem usuário). */
  public static isAuthResolved(): boolean {
    return FirebaseClientManager._authResolved;
  }

  /**
   * Assina mudanças de sessão. Se a sessão já foi lida (ex.: troca de aba no
   * `/portal/*`, que monta a tela de novo), o assinante recebe o usuário atual
   * na hora. Antes, ele só era avisado na próxima mudança e a tela ficava sem
   * sessão e sem carregar o Firestore.
   */
  public static subscribe(listener: AuthStateListener): () => void {
    if (typeof window !== 'undefined') {
      FirebaseClientManager._ensureInitialized();
    }
    FirebaseClientManager._listeners.add(listener);
    if (FirebaseClientManager._authResolved) {
      listener(FirebaseClientManager._currentUser);
    }
    return () => {
      FirebaseClientManager._listeners.delete(listener);
    };
  }

  public static async signInWithEmail(
    email: string,
    password: string,
  ): Promise<Either<Failure, NexoAuthUser>> {
    try {
      const { auth } = FirebaseClientManager._ensureInitialized();
      const credential = await signInWithEmailAndPassword(
        auth,
        email.trim(),
        password,
      );
      const mapped = FirebaseClientManager._mapUser(credential.user);
      FirebaseClientManager._currentUser = mapped;
      FirebaseClientManager._bindLocalCacheToUser(mapped.uid);
      FirebaseClientManager._notify();
      return right(mapped);
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? FirebaseClientManager._translateAuthError(error.message)
          : 'Não foi possível autenticar com e-mail e senha.';
      return left(new NetworkFailure(message));
    }
  }

  /**
   * Confirma a senha da conta atual (passo antes da exclusão de conta). Não
   * troca o usuário da sessão.
   */
  public static async reauthenticateWithPassword(
    password: string,
  ): Promise<Either<Failure, true>> {
    try {
      const { auth } = FirebaseClientManager._ensureInitialized();
      const user = auth.currentUser;
      if (!user || !user.email) {
        return left(new NetworkFailure('Entre de novo para continuar.'));
      }
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
      return right(true);
    } catch (error: unknown) {
      const raw = error instanceof Error ? error.message : '';
      const message =
        raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')
          ? 'Senha incorreta.'
          : raw.includes('auth/too-many-requests')
            ? 'Muitas tentativas. Aguarde alguns minutos e tente de novo.'
            : 'Não foi possível confirmar a senha agora.';
      return left(new NetworkFailure(message));
    }
  }

  public static async registerWithEmail(
    name: string,
    email: string,
    password: string,
  ): Promise<Either<Failure, NexoAuthUser>> {
    try {
      const { auth } = FirebaseClientManager._ensureInitialized();
      const credential = await createUserWithEmailAndPassword(
        auth,
        email.trim(),
        password,
      );
      if (name.trim().length > 0) {
        await updateProfile(credential.user, { displayName: name.trim() });
      }
      const mapped: NexoAuthUser = {
        uid: credential.user.uid,
        email: credential.user.email,
        displayName: name.trim() || 'Cliente Nexo',
        isAnonymous: false,
      };
      FirebaseClientManager._currentUser = mapped;
      FirebaseClientManager._bindLocalCacheToUser(mapped.uid);
      FirebaseClientManager._notify();
      return right(mapped);
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? FirebaseClientManager._translateAuthError(error.message)
          : 'Não foi possível criar sua conta.';
      return left(new NetworkFailure(message));
    }
  }

  public static async signInDemoAccount(): Promise<
    Either<Failure, NexoAuthUser>
  > {
    try {
      const { auth } = FirebaseClientManager._ensureInitialized();
      const credential = await signInAnonymously(auth);
      const mapped: NexoAuthUser = {
        uid: credential.user.uid,
        email: 'demo@nexo.eximiatech.com.br',
        displayName: 'Guilherme Ribeiro',
        isAnonymous: true,
      };
      FirebaseClientManager._currentUser = mapped;
      FirebaseClientManager._bindLocalCacheToUser(mapped.uid);
      FirebaseClientManager._notify();
      return right(mapped);
    } catch {
      return left(
        new NetworkFailure('Falha ao iniciar sessão rápida no Firebase.'),
      );
    }
  }

  public static async logout(): Promise<void> {
    if (typeof window === 'undefined') {
      return;
    }
    const { auth } = FirebaseClientManager._ensureInitialized();
    await signOut(auth);
    FirebaseClientManager._currentUser = null;
    FirebaseClientManager._bindLocalCacheToUser(null);
    FirebaseClientManager._notify();
  }

  public static async updateUserDisplayName(
    newDisplayName: string,
  ): Promise<Either<Failure, NexoAuthUser>> {
    try {
      const { auth } = FirebaseClientManager._ensureInitialized();
      if (!auth.currentUser) {
        return left(
          new NetworkFailure('Nenhum usuário autenticado no Firebase.'),
        );
      }
      const trimmed = newDisplayName.trim();
      await updateProfile(auth.currentUser, { displayName: trimmed });
      const updated: NexoAuthUser = {
        uid: auth.currentUser.uid,
        email: auth.currentUser.email,
        displayName: trimmed || 'Cliente Nexo',
        isAnonymous: auth.currentUser.isAnonymous,
      };
      FirebaseClientManager._currentUser = updated;
      FirebaseClientManager._notify();
      return right(updated);
    } catch {
      return left(
        new NetworkFailure('Não foi possível atualizar o perfil no Firebase.'),
      );
    }
  }

  /**
   * Salva o snapshot completo (6 tabelas) do usuário autenticado no Cloud Firestore (`users/{uid}/finance/snapshot`).
   */
  public static async saveFullSnapshotToFirestore(
    snapshot: FirestoreUserFinanceSnapshot,
  ): Promise<boolean> {
    if (typeof window === 'undefined' || !FirebaseClientManager._currentUser) {
      return false;
    }
    try {
      const { db } = FirebaseClientManager._ensureInitialized();
      const ref = doc(
        db,
        'users',
        FirebaseClientManager._currentUser.uid,
        'finance',
        'snapshot',
      );
      await setDoc(
        ref,
        {
          ...snapshot,
          updatedAtIso: new Date().toISOString(),
        },
        { merge: true },
      );
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Compatibilidade com chamadas parciais de contas e transações.
   */
  public static async saveUserSnapshotToFirestore(
    accountsJson: readonly unknown[],
    transactionsJson: readonly unknown[],
  ): Promise<void> {
    await FirebaseClientManager.saveFullSnapshotToFirestore({
      accounts: accountsJson,
      transactions: transactionsJson,
    });
  }

  /**
   * Carrega o snapshot financeiro completo do usuário no Cloud Firestore se existir.
   */
  /**
   * A cópia local pertence a um uid. Se a sessão muda para outra conta ou
   * some (sessão expirada, troca sem "Sair"), a cópia é apagada antes de
   * qualquer tela ler. Assim, mesmo com o Firestore fora do ar, ninguém vê
   * dados de outra conta.
   */
  private static _bindLocalCacheToUser(uid: string | null): void {
    try {
      const owner = window.localStorage.getItem(LOCAL_CACHE_OWNER_KEY);
      if (owner === uid && uid !== null) return;
      FirebaseClientManager._clearLocalCache();
      if (uid) window.localStorage.setItem(LOCAL_CACHE_OWNER_KEY, uid);
    } catch {
      // Armazenamento bloqueado: não há cópia local para proteger.
    }
  }

  /** Apaga a cópia local das tabelas, para o próximo usuário do navegador não ver dados de outro. */
  private static _clearLocalCache(): void {
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key?.startsWith(LOCAL_CACHE_PREFIX)) keys.push(key);
      }
      for (const key of [...keys, ...LEGACY_PERSONAL_KEYS]) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Armazenamento bloqueado: nada a limpar.
    }
  }

  public static async loadUserSnapshotFromFirestore(): Promise<SnapshotLoadResult> {
    if (typeof window === 'undefined' || !FirebaseClientManager._currentUser) {
      return { status: 'error' };
    }
    try {
      const { db } = FirebaseClientManager._ensureInitialized();
      const ref = doc(
        db,
        'users',
        FirebaseClientManager._currentUser.uid,
        'finance',
        'snapshot',
      );
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        return { status: 'missing' };
      }
      const data = snap.data();
      if (
        data &&
        Array.isArray(data.accounts) &&
        Array.isArray(data.transactions)
      ) {
        return {
          status: 'found',
          snapshot: {
            accounts: data.accounts as readonly unknown[],
            transactions: data.transactions as readonly unknown[],
            creditCards: Array.isArray(data.creditCards)
              ? (data.creditCards as readonly unknown[])
              : undefined,
            costCenters: Array.isArray(data.costCenters)
              ? (data.costCenters as readonly unknown[])
              : undefined,
            subscriptions: Array.isArray(data.subscriptions)
              ? (data.subscriptions as readonly unknown[])
              : undefined,
            pixKeys: Array.isArray(data.pixKeys)
              ? (data.pixKeys as readonly unknown[])
              : undefined,
            updatedAtIso:
              typeof data.updatedAtIso === 'string'
                ? data.updatedAtIso
                : undefined,
          },
        };
      }
      // Documento com formato inesperado: não sobrescrever a nuvem.
      return { status: 'error' };
    } catch {
      return { status: 'error' };
    }
  }

  private static _translateAuthError(rawMessage: string): string {
    if (
      rawMessage.includes('auth/invalid-credential') ||
      rawMessage.includes('auth/wrong-password') ||
      rawMessage.includes('auth/user-not-found')
    ) {
      return 'E-mail ou senha incorretos. Verifique seus dados ou crie uma conta.';
    }
    if (rawMessage.includes('auth/email-already-in-use')) {
      return 'Este e-mail já possui conta cadastrada no Nexo. Faça login com sua senha.';
    }
    if (rawMessage.includes('auth/weak-password')) {
      return 'A senha deve ter pelo menos 6 caracteres.';
    }
    if (rawMessage.includes('auth/invalid-email')) {
      return 'Formato de e-mail inválido.';
    }
    return 'Não foi possível concluir a autenticação no Firebase.';
  }
}
