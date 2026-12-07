/**
 * Route Handler (/api/preferences): limites PIX próprios e e-mail de comprovante.
 *
 * GET: tetos do servidor, preferências efetivas e aumentos agendados.
 * PUT: valida e grava. Reduzir vale na hora; aumentar só depois de 24 horas.
 * Toda alteração vai para `audit_logs`.
 */

import { NextResponse, after } from 'next/server';
import { readRequestContext, recordAudit } from '@/server/audit/audit-log';
import { authenticateRequest } from '@/server/auth/firebase-token-verifier';
import { loadTransferLimitConfig } from '@/server/pix/transfer-policy';
import { getPreferencesStore } from '@/server/preferences/preferences-store';
import { PUSH_TEMPLATES } from '@/server/push/expo-push';
import { notifyUsers } from '@/server/push/notify-users';
import {
  type StoredPreferences,
  parsePreferencesInput,
  updatePreferences,
} from '@/server/preferences/user-preferences';

const NO_STORE = { 'Cache-Control': 'no-store' };

function jsonError(error: string, status: number): NextResponse {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

function serverCaps() {
  const config = loadTransferLimitConfig(process.env);
  return {
    day: { perTransferBrl: config.base.perTransferCents / 100, dailyBrl: config.base.dailyCents / 100 },
    night: { perTransferBrl: config.night.perTransferCents / 100, dailyBrl: config.night.dailyCents / 100 },
    nightStartHour: config.nightStartHour,
    nightEndHour: config.nightEndHour,
  };
}

function body(prefs: StoredPreferences) {
  return {
    serverLimits: serverCaps(),
    preferences: {
      dayDailyLimitBrl: prefs.dayDailyLimitBrl,
      nightDailyLimitBrl: prefs.nightDailyLimitBrl,
      emailReceipts: prefs.emailReceipts,
      securityAlerts: true,
      pendingDay: prefs.pendingDay,
      pendingNight: prefs.pendingNight,
      updatedAtIso: prefs.updatedAtIso,
    },
  };
}

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return jsonError(auth.error, auth.status);
  if (auth.user.isAnonymous) return jsonError('Crie uma conta para ajustar preferências.', 403);
  try {
    const prefs = await getPreferencesStore().get(auth.user.uid);
    return NextResponse.json(body(prefs), { headers: NO_STORE });
  } catch {
    return jsonError('Não foi possível ler suas preferências agora.', 503);
  }
}

export async function PUT(request: Request): Promise<NextResponse> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return jsonError(auth.error, auth.status);
  if (auth.user.isAnonymous) return jsonError('Crie uma conta para ajustar preferências.', 403);

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError('Payload inválido.', 400);
  }
  const caps = serverCaps();
  const input = parsePreferencesInput(raw, { dayDailyBrl: caps.day.dailyBrl, nightDailyBrl: caps.night.dailyBrl });
  if (!input.ok) return jsonError(input.error, 422);

  const store = getPreferencesStore();
  const now = new Date();
  let next: StoredPreferences;
  let raiseNewlyScheduled = false;
  try {
    const current = await store.get(auth.user.uid, now);
    next = updatePreferences(current, input.value, now);
    await store.set(auth.user.uid, next);
    raiseNewlyScheduled =
      (next.pendingDay !== null && JSON.stringify(next.pendingDay) !== JSON.stringify(current.pendingDay)) ||
      (next.pendingNight !== null && JSON.stringify(next.pendingNight) !== JSON.stringify(current.pendingNight));
  } catch {
    return jsonError('Não foi possível salvar suas preferências agora.', 503);
  }

  const context = readRequestContext(request);
  if (raiseNewlyScheduled) {
    const uid = auth.user.uid;
    after(() => notifyUsers([uid], PUSH_TEMPLATES.limitRaiseScheduled()));
  }
  after(() =>
    recordAudit({
      ...context,
      action: 'preferences.updated',
      outcome: 'success',
      uid: auth.user.uid,
      metadata: {
        dayLimit: next.dayDailyLimitBrl ?? 'teto',
        nightLimit: next.nightDailyLimitBrl ?? 'teto',
        raiseScheduled: next.pendingDay !== null || next.pendingNight !== null,
        emailReceipts: next.emailReceipts,
      },
    }),
  );
  return NextResponse.json(body(next), { headers: NO_STORE });
}
