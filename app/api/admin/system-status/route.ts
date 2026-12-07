/**
 * Route Handler Next.js (/api/admin/system-status): situação real do sistema.
 *
 * Só administradores autenticados (`NEXO_ADMIN_UIDS`; na falta dela, os titulares
 * de `NEXO_TRANSFER_ALLOWED_UIDS`). Todos os números vêm do Asaas ou da
 * configuração do servidor no momento da consulta. Nenhum valor é fixo no código.
 */

import { NextResponse } from 'next/server';
import { isAdminConfigured } from '@/server/firebase/admin';
import { globalWebhookEngine } from '@/domain';
import {
  fetchAsaasBalance,
  getAsaasConfig,
  sumOutflowOnDateCents,
} from '@/server/asaas/asaas-client';
import { getAssistantName } from '@/server/assistant/system-prompt';
import {
  authenticateRequest,
  parseUidList,
} from '@/server/auth/firebase-token-verifier';
import {
  getSaoPauloDateIso,
  getSaoPauloHour,
  isNightHour,
  loadTransferLimitConfig,
  resolveLimitsForMoment,
} from '@/server/pix/transfer-policy';

export interface AdminSystemStatusResponse {
  readonly generatedAtIso: string;
  readonly asaas: {
    readonly configured: boolean;
    readonly environment: 'PRODUCTION' | 'SANDBOX' | null;
    readonly balanceBrl: number | null;
    readonly error: string | null;
  };
  readonly limits: {
    readonly period: 'DAY' | 'NIGHT';
    readonly perOperationBrl: number;
    readonly dailyBrl: number;
    /** `null` quando o total do dia não pôde ser lido (novas saídas ficam bloqueadas). */
    readonly spentTodayBrl: number | null;
  };
  readonly access: {
    readonly holdersCount: number;
    readonly adminsCount: number;
  };
  readonly configuration: {
    readonly assistantName: string;
    readonly assistantModel: string;
    readonly geminiKey: boolean;
    readonly asaasWebhookToken: boolean;
    readonly pluggyCredentials: boolean;
    readonly pluggyWebhookSecret: boolean;
    readonly webhookSimulation: boolean;
    readonly firebaseAdmin: boolean;
    readonly resendKey: boolean;
  };
  readonly webhooks: {
    /** Eventos liquidados por esta instância do servidor desde que ela subiu. */
    readonly processedByThisInstance: number;
  };
}

function has(value: string | undefined): boolean {
  return (value?.trim().length ?? 0) > 0;
}

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await authenticateRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const holders = parseUidList(process.env.NEXO_TRANSFER_ALLOWED_UIDS);
  const configuredAdmins = parseUidList(process.env.NEXO_ADMIN_UIDS);
  const admins = configuredAdmins.length > 0 ? configuredAdmins : holders;
  if (auth.user.isAnonymous || !admins.includes(auth.user.uid)) {
    return NextResponse.json(
      { error: 'Acesso restrito a administradores.' },
      { status: 403 },
    );
  }

  const now = new Date();
  const asaas = getAsaasConfig();
  const limitConfig = loadTransferLimitConfig(process.env);
  const limits = resolveLimitsForMoment(now, limitConfig);

  const [balance, spentTodayCents] = await Promise.all([
    fetchAsaasBalance(asaas),
    sumOutflowOnDateCents(asaas, getSaoPauloDateIso(now)),
  ]);

  const data: AdminSystemStatusResponse = {
    generatedAtIso: now.toISOString(),
    asaas: {
      configured: asaas !== null,
      environment: asaas
        ? asaas.baseUrl.includes('sandbox')
          ? 'SANDBOX'
          : 'PRODUCTION'
        : null,
      balanceBrl: balance.ok ? balance.value : null,
      error: balance.ok ? null : balance.error,
    },
    limits: {
      period: isNightHour(
        getSaoPauloHour(now),
        limitConfig.nightStartHour,
        limitConfig.nightEndHour,
      )
        ? 'NIGHT'
        : 'DAY',
      perOperationBrl: limits.perTransferCents / 100,
      dailyBrl: limits.dailyCents / 100,
      spentTodayBrl: spentTodayCents === null ? null : spentTodayCents / 100,
    },
    access: { holdersCount: holders.length, adminsCount: admins.length },
    configuration: {
      assistantName: getAssistantName(),
      assistantModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.6-flash',
      geminiKey: has(process.env.GEMINI_API_KEY),
      asaasWebhookToken: has(process.env.ASAAS_WEBHOOK_TOKEN),
      pluggyCredentials:
        has(process.env.PLUGGY_CLIENT_ID) && has(process.env.PLUGGY_CLIENT_SECRET),
      pluggyWebhookSecret: has(process.env.PLUGGY_WEBHOOK_SECRET),
      webhookSimulation: process.env.NEXO_ALLOW_WEBHOOK_SIMULATION?.trim() === 'true',
      firebaseAdmin: isAdminConfigured(),
      resendKey: has(process.env.RESEND_API_KEY),
    },
    webhooks: { processedByThisInstance: globalWebhookEngine.getProcessedCount() },
  };

  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
}
