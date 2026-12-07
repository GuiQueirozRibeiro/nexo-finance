/**
 * Proxy do Next 16 (antigo middleware) para `/api/*`.
 *
 * 1. Responde o preflight CORS (`OPTIONS`) sem chegar às rotas.
 * 2. Garante um `X-Correlation-Id` em todo pedido: usa o que o cliente mandou,
 *    se for válido, ou gera um novo. O mesmo ID volta na resposta e vai para
 *    `audit_logs`, o que liga a tela do usuário ao registro do servidor.
 * 3. Aplica os cabeçalhos CORS da lista fechada em `src/server/http/cors.ts`.
 */

import { type NextRequest, NextResponse } from 'next/server';
import {
  buildCorsHeaders,
  isAllowedOrigin,
  resolveAllowedOrigins,
} from '@/server/http/cors';

const CORRELATION_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

export function proxy(request: NextRequest): NextResponse {
  const origin = request.headers.get('origin');
  const allowedOrigins = resolveAllowedOrigins(process.env);
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins);

  if (request.method === 'OPTIONS') {
    const status = isAllowedOrigin(origin, allowedOrigins) ? 204 : 403;
    return new NextResponse(null, { status, headers: corsHeaders });
  }

  const incoming = request.headers.get('x-correlation-id');
  const correlationId =
    incoming && CORRELATION_ID_PATTERN.test(incoming) ? incoming : crypto.randomUUID();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-correlation-id', correlationId);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('X-Correlation-Id', correlationId);
  for (const [name, value] of Object.entries(corsHeaders)) {
    response.headers.set(name, value);
  }
  return response;
}

export const config = {
  matcher: '/api/:path*',
};
