/**
 * Indica se o build roda em produção. Vale `NEXT_PUBLIC_APP_FLAVOR=PROD` ou o
 * ambiente `production` da Vercel (`NEXT_PUBLIC_VERCEL_ENV`, exposto pela
 * própria Vercel em projetos Next). Assim, mesmo sem a variável de flavor, a
 * produção nunca mostra controles de teste (Sandbox).
 *
 * Os acessos são literais para o Next substituir os valores no build.
 */
export const IS_PRODUCTION_DEPLOYMENT: boolean =
  (process.env.NEXT_PUBLIC_APP_FLAVOR ?? '').trim().toUpperCase() === 'PROD' ||
  (process.env.NEXT_PUBLIC_VERCEL_ENV ?? '').trim() === 'production';

const PORTAL_PATH = /^\/portal(?:\/[A-Za-z0-9_-]+)*\/?$/;

/** Aceita só caminhos internos do portal, para o `?next=` do login não virar redirecionamento aberto. */
export function safePortalPath(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '/portal';
  return PORTAL_PATH.test(raw) ? raw : '/portal';
}
