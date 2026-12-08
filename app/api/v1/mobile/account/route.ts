/**
 * Route Handler (/api/v1/mobile/account): exclusão da conta pelo próprio usuário.
 *
 * DELETE com `{ confirmation: "EXCLUIR", code?: "123456" }`. Usado pelo app e
 * pelo portal. Regras e o que é apagado: `src/server/account/account-deletion.ts`.
 */

import { NextResponse } from 'next/server';
import {
  FirestoreAccountDataPurger,
  checkHolderFinances,
  deleteAccount,
  parseDeleteAccountBody,
} from '@/server/account/account-deletion';
import { getDeletionCodeStore } from '@/server/account/deletion-code';
import { readRequestContext, recordAudit } from '@/server/audit/audit-log';
import { authenticateRequest } from '@/server/auth/firebase-token-verifier';
import { getAdminAuth, getAdminFirestore } from '@/server/firebase/admin';
import { isAccountHolder } from '@/server/payments/outflow';

const NO_STORE = { 'Cache-Control': 'no-store' };

function isUserNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'auth/user-not-found'
  );
}

export async function DELETE(request: Request): Promise<NextResponse> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });

  const db = getAdminFirestore();
  const adminAuth = getAdminAuth();
  if (!db || !adminAuth) {
    return NextResponse.json(
      { error: 'A exclusão de conta está indisponível agora. Tente mais tarde.' },
      { status: 503, headers: NO_STORE },
    );
  }

  const body: unknown = await request.json().catch(() => null);
  const { correlationId, origin } = readRequestContext(request);

  const result = await deleteAccount(auth.user, parseDeleteAccountBody(body), {
    isHolder: (user) => isAccountHolder(user),
    holderFinances: () => checkHolderFinances(),
    codes: getDeletionCodeStore(),
    purger: new FirestoreAccountDataPurger(db),
    deleteAuthUser: async (uid) => {
      try {
        await adminAuth.deleteUser(uid);
      } catch (error) {
        if (!isUserNotFound(error)) throw error;
      }
    },
    audit: (input) => recordAudit(input),
    context: { correlationId, origin },
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, reason: result.reason, ...(result.support ? { support: result.support } : {}) },
      { status: result.status, headers: NO_STORE },
    );
  }
  return NextResponse.json({ deleted: true }, { headers: NO_STORE });
}
