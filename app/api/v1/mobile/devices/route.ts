/**
 * Route Handler (/api/v1/mobile/devices): aparelhos que recebem push.
 *
 * POST: cadastra ou atualiza o token Expo do aparelho em `users/{uid}/devices`.
 *       Aparelho novo gera alerta de segurança nos outros aparelhos da conta.
 * DELETE: remove o token (saída da conta ou push desligado no app).
 */

import { NextResponse, after } from 'next/server';
import { readRequestContext, recordAudit } from '@/server/audit/audit-log';
import { authenticateRequest } from '@/server/auth/firebase-token-verifier';
import { getDeviceRegistry, parseDeviceRegistration } from '@/server/push/device-registry';
import { PUSH_TEMPLATES, isExpoPushToken } from '@/server/push/expo-push';
import { notifyUsers } from '@/server/push/notify-users';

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

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return jsonError(auth.error, auth.status);
  if (auth.user.isAnonymous) return jsonError('Crie uma conta para receber alertas.', 403);

  const input = parseDeviceRegistration(await readJson(request));
  if (!input.ok) return jsonError(input.error, 422);

  let isNew: boolean;
  try {
    isNew = await getDeviceRegistry().register(auth.user.uid, input.value);
  } catch {
    return jsonError('Não foi possível ativar os alertas agora.', 503);
  }

  if (isNew) {
    const context = readRequestContext(request);
    const uid = auth.user.uid;
    after(async () => {
      await notifyUsers([uid], PUSH_TEMPLATES.newDevice(input.value.deviceName), {
        exceptToken: input.value.expoPushToken,
      });
      await recordAudit({
        ...context,
        action: 'device.registered',
        outcome: 'success',
        uid,
        metadata: { platform: input.value.platform },
      });
    });
  }

  return NextResponse.json({ registered: true, isNew }, { headers: NO_STORE });
}

export async function DELETE(request: Request): Promise<NextResponse> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const body = await readJson(request);
  const token =
    typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>).expoPushToken
      : null;
  if (!isExpoPushToken(token)) return jsonError('Token de push inválido.', 422);

  try {
    await getDeviceRegistry().unregister(auth.user.uid, token);
  } catch {
    return jsonError('Não foi possível desligar os alertas agora.', 503);
  }
  return NextResponse.json({ removed: true }, { headers: NO_STORE });
}
