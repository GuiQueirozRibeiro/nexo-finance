/**
 * Route Handler (/api/v1/mobile/account/deletion-code): envia por e-mail o
 * código que confirma a exclusão da conta. Obrigatório para titulares e para
 * quem não tem biometria no aparelho.
 */

import { NextResponse } from 'next/server';
import { checkHolderFinances, requestDeletionCode } from '@/server/account/account-deletion';
import { getDeletionCodeStore } from '@/server/account/deletion-code';
import { readRequestContext, recordAudit } from '@/server/audit/audit-log';
import { authenticateRequest } from '@/server/auth/firebase-token-verifier';
import { defaultEmailDeps, sendTransactionalEmail } from '@/server/email/email-service';
import { renderAccountDeletionCode } from '@/server/email/email-templates';
import { isAccountHolder } from '@/server/payments/outflow';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });

  const { correlationId, origin } = readRequestContext(request);
  const uid = auth.user.uid;

  const result = await requestDeletionCode(auth.user, {
    isHolder: (user) => isAccountHolder(user),
    holderFinances: () => checkHolderFinances(),
    codes: getDeletionCodeStore(),
    sendCode: async (to, code, expiresInMinutes) => {
      const status = await sendTransactionalEmail(
        {
          kind: 'account_deletion_code',
          to,
          uid,
          correlationId,
          email: renderAccountDeletionCode({ code, expiresInMinutes }),
        },
        defaultEmailDeps(),
      );
      return status === 'sent';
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
  return NextResponse.json(
    { sent: true, emailMasked: result.emailMasked, expiresInMinutes: result.expiresInMinutes },
    { headers: NO_STORE },
  );
}
