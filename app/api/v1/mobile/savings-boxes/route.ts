/**
 * Route Handler (/api/v1/mobile/savings-boxes): caixinhas (metas de economia).
 *
 * GET: lista. PUT: cria (sem `id`) ou atualiza. DELETE: remove (`{ id }`).
 * Nenhuma operação movimenta dinheiro: são metas que o usuário acompanha.
 */

import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/server/auth/firebase-token-verifier';
import {
  getSavingsBoxStore,
  isSavingsBoxId,
  parseSavingsBoxInput,
} from '@/server/savings/savings-boxes';

const NO_STORE = { 'Cache-Control': 'no-store' };

function jsonError(error: string, status: number): NextResponse {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

type Authenticated =
  | { readonly ok: true; readonly uid: string }
  | { readonly ok: false; readonly response: NextResponse };

async function authenticate(request: Request): Promise<Authenticated> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return { ok: false, response: jsonError(auth.error, auth.status) };
  if (auth.user.isAnonymous) {
    return { ok: false, response: jsonError('Crie uma conta para usar caixinhas.', 403) };
  }
  return { ok: true, uid: auth.user.uid };
}

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await authenticate(request);
  if (!auth.ok) return auth.response;
  try {
    const boxes = await getSavingsBoxStore().list(auth.uid);
    return NextResponse.json({ boxes }, { headers: NO_STORE });
  } catch {
    return jsonError('Não foi possível ler suas caixinhas agora.', 503);
  }
}

export async function PUT(request: Request): Promise<NextResponse> {
  const auth = await authenticate(request);
  if (!auth.ok) return auth.response;
  const input = parseSavingsBoxInput(await readJson(request));
  if (!input.ok) return jsonError(input.error, 422);
  try {
    const result = await getSavingsBoxStore().save(auth.uid, input.value);
    if (!result.ok) return jsonError(result.error, result.status);
    return NextResponse.json({ box: result.box }, { headers: NO_STORE });
  } catch {
    return jsonError('Não foi possível salvar a caixinha agora.', 503);
  }
}

export async function DELETE(request: Request): Promise<NextResponse> {
  const auth = await authenticate(request);
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  const id = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).id : null;
  if (!isSavingsBoxId(id)) return jsonError('Caixinha inválida.', 422);
  try {
    await getSavingsBoxStore().remove(auth.uid, id);
    return NextResponse.json({ removed: true }, { headers: NO_STORE });
  } catch {
    return jsonError('Não foi possível apagar a caixinha agora.', 503);
  }
}
