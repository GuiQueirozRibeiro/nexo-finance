import type { NexoApiConfig } from '../config/api-config.token';

/**
 * Compara a origem exata (protocolo, host e porta). Evita que
 * `https://nexo.eximiatech.com.br.evil.com` passe por prefixo de texto.
 */
export function isTrustedUrl(url: string, config: NexoApiConfig): boolean {
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return false;
  }
  const trusted = new Set([config.bffBaseUrl, ...config.trustedOrigins].map(safeOrigin));
  return trusted.has(origin);
}

function safeOrigin(value: string): string {
  try {
    return new URL(value).origin;
  } catch {
    return '';
  }
}
