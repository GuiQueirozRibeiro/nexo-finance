/**
 * Route Handler Next.js (/api/v1/mobile/alerts): alertas proativos do usuário.
 *
 * Calculados no momento da consulta, sobre os dados reais lidos com o token do
 * próprio usuário. Usuário sem dados recebe lista vazia.
 */

import { NextResponse } from 'next/server';
import { buildProactiveAlerts } from '@/server/assistant/alerts';
import { authenticateRequest } from '@/server/auth/firebase-token-verifier';
import { loadUserFinanceData } from '@/server/finance/user-snapshot';

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const snapshot = await loadUserFinanceData(auth.user);
  if (!snapshot.ok) {
    return NextResponse.json({ error: snapshot.error }, { status: snapshot.status });
  }

  return NextResponse.json(
    { alerts: buildProactiveAlerts(snapshot.data, new Date()) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
