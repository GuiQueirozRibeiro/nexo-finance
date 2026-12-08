/**
 * Verificação de ID Token do Firebase no servidor (BFF), sem service account.
 *
 * O ID Token é um JWT RS256 assinado pelo Google. Para validar basta a chave
 * pública (JWKS), o emissor e a audiência do projeto. Nenhum segredo é necessário,
 * então a rota falha fechada apenas se o ID do projeto não estiver configurado.
 *
 * Regras conferidas (as mesmas do Firebase Admin SDK):
 * - assinatura RS256 com chave publicada pelo Google;
 * - `iss` = https://securetoken.google.com/<projectId>;
 * - `aud` = <projectId>;
 * - `exp` no futuro e `sub` (UID) não vazio.
 */

import {
  type JWTVerifyGetKey,
  createRemoteJWKSet,
  jwtVerify,
} from 'jose';

const GOOGLE_SECURETOKEN_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export interface AuthenticatedUser {
  readonly uid: string;
  readonly email: string | null;
  readonly emailVerified: boolean;
  readonly isAnonymous: boolean;
  readonly signInProvider: string;
  /** Quando o token foi emitido (`iat`, segundos). Usado em ações que pedem token recente. */
  readonly issuedAtSec?: number;
  /** Token original, usado para ler o Firestore em nome do próprio usuário. */
  readonly idToken: string;
}

export type AuthResult =
  | { readonly ok: true; readonly user: AuthenticatedUser }
  | { readonly ok: false; readonly status: 401 | 503; readonly error: string };

export interface VerifyOptions {
  readonly projectId: string;
  /** Injetável em testes; em produção usa o JWKS remoto do Google. */
  readonly keyResolver?: JWTVerifyGetKey;
}

let cachedRemoteJwks: JWTVerifyGetKey | null = null;

function getRemoteJwks(): JWTVerifyGetKey {
  if (!cachedRemoteJwks) {
    cachedRemoteJwks = createRemoteJWKSet(new URL(GOOGLE_SECURETOKEN_JWKS_URL));
  }
  return cachedRemoteJwks;
}

function readFirebaseClaim(payload: Record<string, unknown>): {
  readonly signInProvider: string;
} {
  const firebase = payload.firebase;
  if (typeof firebase === 'object' && firebase !== null) {
    const provider = (firebase as Record<string, unknown>).sign_in_provider;
    if (typeof provider === 'string') {
      return { signInProvider: provider };
    }
  }
  return { signInProvider: 'unknown' };
}

export async function verifyFirebaseIdToken(
  idToken: string,
  options: VerifyOptions,
): Promise<AuthResult> {
  const projectId = options.projectId.trim();
  if (!projectId) {
    return {
      ok: false,
      status: 503,
      error: 'Autenticação indisponível: projeto Firebase não configurado no servidor.',
    };
  }

  try {
    const { payload } = await jwtVerify(
      idToken,
      options.keyResolver ?? getRemoteJwks(),
      {
        algorithms: ['RS256'],
        issuer: `https://securetoken.google.com/${projectId}`,
        audience: projectId,
      },
    );

    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    if (!uid) {
      return { ok: false, status: 401, error: 'Sessão inválida.' };
    }

    const { signInProvider } = readFirebaseClaim(payload);

    return {
      ok: true,
      user: {
        uid,
        email: typeof payload.email === 'string' ? payload.email : null,
        emailVerified: payload.email_verified === true,
        isAnonymous: signInProvider === 'anonymous',
        signInProvider,
        ...(typeof payload.iat === 'number' ? { issuedAtSec: payload.iat } : {}),
        idToken,
      },
    };
  } catch {
    return {
      ok: false,
      status: 401,
      error: 'Sessão expirada ou inválida. Entre novamente.',
    };
  }
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token && token.length > 0 ? token : null;
}

/**
 * Ponto único de autenticação das rotas do BFF.
 * Sem token válido, a rota deve responder com `status` e `error` devolvidos aqui.
 */
export async function authenticateRequest(
  request: Request,
  keyResolver?: JWTVerifyGetKey,
): Promise<AuthResult> {
  const token = extractBearerToken(request);
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Autenticação obrigatória.',
    };
  }
  return verifyFirebaseIdToken(token, {
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '',
    keyResolver,
  });
}

/** Lista de UIDs vinda de variável de ambiente separada por vírgula. */
export function parseUidList(raw: string | undefined): readonly string[] {
  return (raw ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}
