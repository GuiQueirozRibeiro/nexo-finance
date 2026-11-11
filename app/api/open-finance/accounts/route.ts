/**
 * Route Handler Next.js (/api/open-finance/accounts?itemId=...)
 *
 * Após o usuário concluir a conexão no Pluggy Connect (onSuccess → item.id),
 * esta rota consulta no servidor as contas REAIS daquele item na API da Pluggy
 * (`GET https://api.pluggy.ai/accounts?itemId=`) e devolve saldo, agência e conta.
 *
 * Nenhum dado é inventado: se a Pluggy não retornar contas, a resposta é vazia.
 */

import { NextResponse } from 'next/server';
import { hasNumberField, hasStringField, isPlainRecord } from '@/core';
import { authenticateRequest } from '@/server/auth/firebase-token-verifier';

export interface PluggyRealAccountDto {
  readonly pluggyAccountId: string;
  readonly itemId: string;
  readonly name: string;
  readonly type: string;
  readonly subtype: string;
  readonly balance: number;
  readonly currencyCode: string;
  readonly number: string;
  readonly branch: string;
  readonly connectorName: string;
  readonly connectorImageUrl: string;
  readonly connectorPrimaryColor: string;
}

async function getPluggyApiKey(): Promise<string | null> {
  const clientId = process.env.PLUGGY_CLIENT_ID?.trim() ?? '';
  const clientSecret = process.env.PLUGGY_CLIENT_SECRET?.trim() ?? '';
  if (!clientId || !clientSecret) return null;

  const authRes = await fetch('https://api.pluggy.ai/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ clientId, clientSecret }),
  });
  if (!authRes.ok) return null;
  const authJson: unknown = await authRes.json();
  return isPlainRecord(authJson) && hasStringField(authJson, 'apiKey')
    ? authJson.apiKey
    : null;
}

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const url = new URL(request.url);
  const itemId = url.searchParams.get('itemId')?.trim() ?? '';
  if (!itemId) {
    return NextResponse.json(
      { error: 'Parâmetro itemId é obrigatório.' },
      { status: 400 },
    );
  }

  try {
    const apiKey = await getPluggyApiKey();
    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            'Credenciais Pluggy ausentes ou inválidas no servidor (PLUGGY_CLIENT_ID / PLUGGY_CLIENT_SECRET).',
        },
        { status: 503 },
      );
    }

    // Primeiro confere de quem é o item. O Connect Token é emitido com o UID do
    // usuário como `clientUserId`, e a Pluggy grava esse valor no item. Só o
    // dono recebe as contas; para qualquer outro, a resposta é a mesma de um
    // item inexistente.
    const itemRes = await fetch(
      `https://api.pluggy.ai/items/${encodeURIComponent(itemId)}`,
      { headers: { 'X-API-KEY': apiKey, Accept: 'application/json' } },
    );
    const itemJson: unknown = itemRes.ok ? await itemRes.json() : null;
    if (
      !isPlainRecord(itemJson) ||
      !hasStringField(itemJson, 'clientUserId') ||
      itemJson.clientUserId !== auth.user.uid
    ) {
      return NextResponse.json(
        { error: 'Conexão não encontrada para esta conta.' },
        { status: 404 },
      );
    }

    const accountsRes = await fetch(
      `https://api.pluggy.ai/accounts?itemId=${encodeURIComponent(itemId)}`,
      { headers: { 'X-API-KEY': apiKey, Accept: 'application/json' } },
    );

    let connectorName = 'Instituição Open Finance';
    let connectorImageUrl = '';
    let connectorPrimaryColor = '#ff5500';
    const itemStatus = hasStringField(itemJson, 'status')
      ? itemJson.status
      : 'UNKNOWN';
    const connector = itemJson.connector;
    if (isPlainRecord(connector)) {
      if (hasStringField(connector, 'name')) connectorName = connector.name;
      if (hasStringField(connector, 'imageUrl'))
        connectorImageUrl = connector.imageUrl;
      if (hasStringField(connector, 'primaryColor'))
        connectorPrimaryColor = `#${connector.primaryColor.replace('#', '')}`;
    }

    if (!accountsRes.ok) {
      return NextResponse.json(
        {
          error: `A Pluggy recusou a consulta de contas (HTTP ${accountsRes.status}).`,
          itemStatus,
        },
        { status: 502 },
      );
    }

    const accountsJson: unknown = await accountsRes.json();
    const results =
      isPlainRecord(accountsJson) && Array.isArray(accountsJson.results)
        ? accountsJson.results
        : [];

    const accounts: PluggyRealAccountDto[] = [];
    for (const acc of results) {
      if (!isPlainRecord(acc) || !hasStringField(acc, 'id')) continue;
      const bankData = isPlainRecord(acc.bankData) ? acc.bankData : null;
      accounts.push({
        pluggyAccountId: acc.id,
        itemId,
        name: hasStringField(acc, 'name') ? acc.name : connectorName,
        type: hasStringField(acc, 'type') ? acc.type : 'BANK',
        subtype: hasStringField(acc, 'subtype') ? acc.subtype : '',
        balance: hasNumberField(acc, 'balance') ? acc.balance : 0,
        currencyCode: hasStringField(acc, 'currencyCode')
          ? acc.currencyCode
          : 'BRL',
        number: hasStringField(acc, 'number') ? acc.number : '',
        branch:
          bankData && hasStringField(bankData, 'transferNumber')
            ? bankData.transferNumber
            : '',
        connectorName,
        connectorImageUrl,
        connectorPrimaryColor,
      });
    }

    return NextResponse.json({ itemId, itemStatus, accounts });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Falha de rede ao consultar a Pluggy.',
      },
      { status: 500 },
    );
  }
}

