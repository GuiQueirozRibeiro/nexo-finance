/**
 * Route Handler Next.js (/api/v1/mobile/overview): dados reais do usuário para o app mobile.
 *
 * Devolve as contas conectadas e os lançamentos dos últimos 12 meses lidos do
 * Firestore com o token do próprio usuário. Nada aqui é dado de exemplo: usuário
 * sem contas recebe listas vazias.
 */

import { NextResponse } from 'next/server';
import { authenticateRequest } from '@/server/auth/firebase-token-verifier';
import { loadUserFinanceData } from '@/server/finance/user-snapshot';

const MAX_TRANSACTIONS = 500;
const HISTORY_MS = 366 * 86_400_000;

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const snapshot = await loadUserFinanceData(auth.user);
  if (!snapshot.ok) {
    return NextResponse.json({ error: snapshot.error }, { status: snapshot.status });
  }

  const since = Date.now() - HISTORY_MS;
  const transactions = snapshot.data.transactions
    .filter((tx) => new Date(tx.dateIso).getTime() >= since)
    .sort((a, b) => b.dateIso.localeCompare(a.dateIso))
    .slice(0, MAX_TRANSACTIONS)
    .map((tx) => ({
      id: tx.id,
      title: tx.title,
      merchantName: tx.merchantName,
      amount: tx.amount,
      type: tx.type,
      category: tx.category,
      categoryLabel: tx.categoryLabel,
      institution: tx.institution,
      dateIso: tx.dateIso,
    }));

  const accounts = snapshot.data.accounts.map((acc) => ({
    id: acc.id,
    nickname: acc.nickname,
    institution: acc.institution,
    institutionName: acc.institutionName,
    balance: acc.balance,
    coordinates: acc.formattedCoordinates,
    consentStatus: acc.consentStatus,
    lastSyncIso: acc.lastSyncIso,
    colorAccentHex: acc.colorAccentHex,
  }));

  return NextResponse.json(
    {
      user: { uid: auth.user.uid, email: auth.user.email },
      accounts,
      transactions,
      creditCards: snapshot.data.creditCards ?? [],
      updatedAtIso: snapshot.data.updatedAtIso,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
