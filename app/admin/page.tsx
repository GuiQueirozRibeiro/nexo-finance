'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  DollarSign,
  RefreshCw,
  Server,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { FirebaseClientManager, type NexoAuthUser } from '@/core';
import { NexoNavbar } from '@/presentation/view/components/nexo-navbar';
import type { AdminSystemStatusResponse } from '../api/admin/system-status/route';

const formatBrl = (value: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

function StatusRow({ label, ok, detail }: {
  readonly label: string;
  readonly ok: boolean;
  readonly detail: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3 border-b border-[var(--border-subtle)] last:border-b-0 text-xs">
      <div>
        <div className="font-medium">{label}</div>
        <div className="nexo-text-secondary mt-0.5">{detail}</div>
      </div>
      {ok ? (
        <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
      ) : (
        <XCircle className="h-4 w-4 text-[#ff5500] shrink-0" />
      )}
    </div>
  );
}

export default function AdminConsolePage() {
  const [user, setUser] = useState<NexoAuthUser | null>(null);
  const [data, setData] = useState<AdminSystemStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const loadStatus = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/system-status', {
        headers: await FirebaseClientManager.buildApiHeaders(),
      });
      const json: unknown = await res.json();
      if (res.ok) {
        setData(json as AdminSystemStatusResponse);
      } else {
        setData(null);
        setError(
          typeof json === 'object' && json !== null && 'error' in json
            ? String((json as { error: unknown }).error)
            : `O servidor respondeu com HTTP ${res.status}.`,
        );
      }
    } catch {
      setError('Sem conexão com o servidor.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Carrega quando a sessão do Firebase fica disponível ou muda.
  useEffect(() => {
    return FirebaseClientManager.subscribe((nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        void loadStatus();
      } else {
        setData(null);
      }
    });
  }, [loadStatus]);

  const available =
    data && data.limits.spentTodayBrl !== null
      ? Math.max(0, data.limits.dailyBrl - data.limits.spentTodayBrl)
      : null;

  return (
    <div className="min-h-screen nexo-page flex flex-col">
      <NexoNavbar />

      <main className="flex-1 w-full max-w-[1800px] mx-auto px-4 sm:px-8 lg:px-14 py-8 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 rounded-full nexo-elevated px-3 py-1 text-xs text-[#ff5500] font-semibold">
              <Server className="h-3.5 w-3.5" />
              <span>PAINEL ADMINISTRATIVO</span>
            </div>
            <h1 className="font-heading text-2xl sm:text-3xl tracking-tight">
              Situação do sistema
            </h1>
            <p className="text-xs nexo-text-secondary">
              Saldo e saídas lidos do Asaas agora, limites em vigor e configuração do servidor.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void loadStatus()}
              disabled={isLoading || !user}
              className="inline-flex items-center gap-2 rounded-xl nexo-elevated px-3.5 py-2 text-xs nexo-text-secondary hover:text-foreground transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            <Link
              href="/portal"
              className="inline-flex items-center gap-2 rounded-xl bg-[#ff5500] px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-[#ff5500]/20 hover:opacity-95 transition-opacity"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Voltar ao Portal</span>
            </Link>
          </div>
        </div>

        {!user && (
          <div className="nexo-card rounded-2xl p-6 text-sm flex items-center gap-3">
            <ShieldAlert className="h-5 w-5 text-[#ff5500]" />
            <span>
              Entre com uma conta de administrador em{' '}
              <Link href="/login" className="text-[#ff5500] font-semibold">
                /login
              </Link>{' '}
              para ver este painel.
            </span>
          </div>
        )}

        {user && error && (
          <div className="nexo-card rounded-2xl p-6 text-sm flex items-center gap-3">
            <ShieldAlert className="h-5 w-5 text-[#ff5500]" />
            <span>{error}</span>
          </div>
        )}

        {data && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
              <div className="nexo-card rounded-2xl p-5 space-y-2">
                <div className="flex items-center justify-between text-xs nexo-text-secondary">
                  <span>Saldo no Asaas</span>
                  <DollarSign className="h-4 w-4 text-[#ff5500]" />
                </div>
                <div className="font-heading text-2xl">
                  {data.asaas.balanceBrl === null
                    ? 'Indisponível'
                    : formatBrl(data.asaas.balanceBrl)}
                </div>
                <p className="text-[11px] nexo-text-secondary">
                  {data.asaas.error ??
                    (data.asaas.environment === 'SANDBOX'
                      ? 'Ambiente de testes (sandbox)'
                      : 'Ambiente de produção')}
                </p>
              </div>

              <div className="nexo-card rounded-2xl p-5 space-y-2">
                <div className="text-xs nexo-text-secondary">Saídas de hoje</div>
                <div className="font-heading text-2xl">
                  {data.limits.spentTodayBrl === null
                    ? 'Indisponível'
                    : formatBrl(data.limits.spentTodayBrl)}
                </div>
                <p className="text-[11px] nexo-text-secondary">
                  {available === null
                    ? 'Total não lido: novas saídas estão bloqueadas.'
                    : `Disponível: ${formatBrl(available)} de ${formatBrl(data.limits.dailyBrl)}`}
                </p>
              </div>

              <div className="nexo-card rounded-2xl p-5 space-y-2">
                <div className="text-xs nexo-text-secondary">Limite por operação</div>
                <div className="font-heading text-2xl">
                  {formatBrl(data.limits.perOperationBrl)}
                </div>
                <p className="text-[11px] nexo-text-secondary">
                  Período {data.limits.period === 'NIGHT' ? 'noturno' : 'diurno'} em vigor
                </p>
              </div>

              <div className="nexo-card rounded-2xl p-5 space-y-2">
                <div className="text-xs nexo-text-secondary">Acesso</div>
                <div className="font-heading text-2xl">
                  {data.access.holdersCount} titular(es)
                </div>
                <p className="text-[11px] nexo-text-secondary">
                  {data.access.adminsCount} administrador(es) • webhooks liquidados por esta
                  instância: {data.webhooks.processedByThisInstance}
                </p>
              </div>
            </div>

            <section className="nexo-card rounded-3xl p-6">
              <h2 className="font-heading text-lg mb-2">Configuração do servidor</h2>
              <StatusRow
                label="Gateway Asaas"
                ok={data.asaas.configured && data.asaas.balanceBrl !== null}
                detail={
                  data.asaas.configured
                    ? 'Chave configurada.'
                    : 'ASAAS_API_KEY ausente: nenhuma operação financeira funciona.'
                }
              />
              <StatusRow
                label="Titulares"
                ok={data.access.holdersCount > 0}
                detail={
                  data.access.holdersCount > 0
                    ? 'NEXO_TRANSFER_ALLOWED_UIDS configurada.'
                    : 'Lista vazia: ninguém movimenta a conta.'
                }
              />
              <StatusRow
                label={`Assistente ${data.configuration.assistantName}`}
                ok={data.configuration.geminiKey}
                detail={
                  data.configuration.geminiKey
                    ? `Modelo ${data.configuration.assistantModel}.`
                    : 'GEMINI_API_KEY ausente: o assistente responde 503.'
                }
              />
              <StatusRow
                label="Webhook Asaas"
                ok={data.configuration.asaasWebhookToken}
                detail={
                  data.configuration.asaasWebhookToken
                    ? 'Token configurado.'
                    : 'ASAAS_WEBHOOK_TOKEN ausente: eventos reais são recusados.'
                }
              />
              <StatusRow
                label="Open Finance (Pluggy)"
                ok={data.configuration.pluggyCredentials && data.configuration.pluggyWebhookSecret}
                detail={
                  !data.configuration.pluggyCredentials
                    ? 'Credenciais Pluggy ausentes.'
                    : data.configuration.pluggyWebhookSecret
                      ? 'Credenciais e segredo do webhook configurados.'
                      : 'PLUGGY_WEBHOOK_SECRET ausente: eventos reais são recusados.'
                }
              />
              <StatusRow
                label="Firebase Admin"
                ok={data.configuration.firebaseAdmin}
                detail={
                  data.configuration.firebaseAdmin
                    ? 'Service account ativa: limite diário e idempotência valem entre instâncias; audit_logs no Firestore.'
                    : 'FIREBASE_SERVICE_ACCOUNT_KEY ausente: proteção só em memória e auditoria apenas no log.'
                }
              />
              <StatusRow
                label="E-mail (Resend)"
                ok={data.configuration.resendKey}
                detail={
                  data.configuration.resendKey
                    ? 'Comprovantes e alertas de segurança ativos.'
                    : 'RESEND_API_KEY ausente: nenhum e-mail é enviado.'
                }
              />
              <StatusRow
                label="Simulação de webhooks"
                ok={!data.configuration.webhookSimulation}
                detail={
                  data.configuration.webhookSimulation
                    ? 'Ligada. Desligue em produção.'
                    : 'Desligada.'
                }
              />
              <p className="text-[11px] nexo-text-secondary mt-4">
                Consulta feita em {new Date(data.generatedAtIso).toLocaleString('pt-BR')}.
              </p>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
