/**
 * CORS do BFF (`/api/*`).
 *
 * O app mobile não precisa de CORS (não é navegador). Quem precisa é o console
 * Angular, servido em outra origem. A regra é lista fechada: só origens
 * conhecidas recebem `Access-Control-Allow-Origin`, e nunca `*`, porque as rotas
 * aceitam `Authorization`.
 *
 * Origens extras podem entrar por `NEXO_CORS_EXTRA_ORIGINS` (separadas por
 * vírgula), por exemplo a URL de preview da Vercel durante testes.
 */

export const DEFAULT_ALLOWED_ORIGINS: readonly string[] = [
  'https://nexo.eximiatech.com.br',
  'https://console.nexo.eximiatech.com.br',
  'http://localhost:3000',
  'http://localhost:4200',
];

export const ALLOWED_HEADERS =
  'Authorization, Content-Type, X-Idempotency-Key, X-Correlation-Id';
export const ALLOWED_METHODS = 'GET, POST, OPTIONS';
export const EXPOSED_HEADERS = 'X-Correlation-Id';
const PREFLIGHT_MAX_AGE_SECONDS = '600';

export function resolveAllowedOrigins(
  env: Readonly<Record<string, string | undefined>>,
): readonly string[] {
  const extra = (env.NEXO_CORS_EXTRA_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => /^https?:\/\/[^\s/]+$/.test(origin));
  return [...DEFAULT_ALLOWED_ORIGINS, ...extra];
}

/**
 * Cabeçalhos CORS para a origem do pedido. Origem fora da lista recebe só
 * `Vary: Origin`: o navegador bloqueia a leitura da resposta.
 */
export function buildCorsHeaders(
  origin: string | null,
  allowedOrigins: readonly string[],
): Record<string, string> {
  const headers: Record<string, string> = { Vary: 'Origin' };
  if (!origin || !allowedOrigins.includes(origin)) {
    return headers;
  }
  return {
    ...headers,
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': ALLOWED_METHODS,
    'Access-Control-Allow-Headers': ALLOWED_HEADERS,
    'Access-Control-Expose-Headers': EXPOSED_HEADERS,
    'Access-Control-Max-Age': PREFLIGHT_MAX_AGE_SECONDS,
  };
}

export function isAllowedOrigin(
  origin: string | null,
  allowedOrigins: readonly string[],
): boolean {
  return origin !== null && allowedOrigins.includes(origin);
}
