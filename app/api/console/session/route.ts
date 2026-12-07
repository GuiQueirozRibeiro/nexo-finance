/**
 * Route Handler (/api/console/session): devolve o papel RBAC do usuário no
 * console Angular. Sem papel, responde 403 e o console não abre a sessão.
 */

import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/server/auth/firebase-token-verifier';
import { resolveConsoleRole } from '@/server/console/console-role';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  }
  const role = resolveConsoleRole(auth.user, process.env);
  if (!role) {
    return NextResponse.json(
      { error: 'Conta sem permissão para o console.' },
      { status: 403, headers: NO_STORE },
    );
  }
  return NextResponse.json({ uid: auth.user.uid, role }, { headers: NO_STORE });
}
