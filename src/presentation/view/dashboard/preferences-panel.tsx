'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Clock, Mail, ShieldCheck } from 'lucide-react';
import { FirebaseClientManager, type NexoAuthUser } from '@/core';
import { CurrencyInput } from '../components/currency-input';

interface PeriodCaps {
  readonly perTransferBrl: number;
  readonly dailyBrl: number;
}

interface PendingRaise {
  readonly valueBrl: number | null;
  readonly effectiveAtIso: string;
}

export interface PreferencesResponse {
  readonly serverLimits: {
    readonly day: PeriodCaps;
    readonly night: PeriodCaps;
    readonly nightStartHour: number;
    readonly nightEndHour: number;
  };
  readonly preferences: {
    readonly dayDailyLimitBrl: number | null;
    readonly nightDailyLimitBrl: number | null;
    readonly emailReceipts: boolean;
    readonly securityAlerts: true;
    readonly pendingDay: PendingRaise | null;
    readonly pendingNight: PendingRaise | null;
    readonly updatedAtIso: string | null;
  };
}

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const hour = (h: number) => `${String(h).padStart(2, '0')}:00`;
const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

async function callPreferences(method: 'GET' | 'PUT', body?: unknown): Promise<PreferencesResponse> {
  const res = await fetch('/api/preferences', {
    method,
    headers: await FirebaseClientManager.buildApiHeaders(),
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Falha ao falar com o servidor (HTTP ${res.status}).`;
    throw new Error(message);
  }
  return data as PreferencesResponse;
}

/**
 * Limites PIX próprios e e-mails. Tudo é aplicado no servidor: o usuário só
 * consegue ficar abaixo do teto, e aumentos levam 24 horas para valer.
 */
export function PreferencesPanel({ authUser }: { readonly authUser: NexoAuthUser | null }) {
  const [data, setData] = useState<PreferencesResponse | null>(null);
  const [dayLimit, setDayLimit] = useState(0);
  const [nightLimit, setNightLimit] = useState(0);
  const [emailReceipts, setEmailReceipts] = useState(true);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const canEdit = authUser !== null && !authUser.isAnonymous;

  const apply = useCallback((res: PreferencesResponse) => {
    setData(res);
    setDayLimit(res.preferences.dayDailyLimitBrl ?? res.serverLimits.day.dailyBrl);
    setNightLimit(res.preferences.nightDailyLimitBrl ?? res.serverLimits.night.dailyBrl);
    setEmailReceipts(res.preferences.emailReceipts);
  }, []);

  useEffect(() => {
    if (!canEdit) return;
    callPreferences('GET')
      .then(apply)
      .catch((err: unknown) => setStatus({ kind: 'error', text: err instanceof Error ? err.message : 'Falha ao carregar.' }));
  }, [apply, canEdit]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSaving(true);
    setStatus(null);
    try {
      const res = await callPreferences('PUT', {
        dayDailyLimitBrl: dayLimit >= data.serverLimits.day.dailyBrl ? null : dayLimit,
        nightDailyLimitBrl: nightLimit >= data.serverLimits.night.dailyBrl ? null : nightLimit,
        emailReceipts,
      });
      apply(res);
      const scheduled = res.preferences.pendingDay || res.preferences.pendingNight;
      setStatus({
        kind: 'ok',
        text: scheduled
          ? 'Salvo. Reduções já valem; aumentos passam a valer em 24 horas, por segurança.'
          : 'Preferências salvas e aplicadas no servidor.',
      });
    } catch (err) {
      setStatus({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível salvar.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-3xl nexo-card p-6 sm:p-8 space-y-6" aria-label="Limites PIX e notificações">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase tracking-wider text-[#ff5500] font-medium block mb-1">Segurança</span>
          <h3 className="font-heading text-lg">Seus limites PIX e notificações</h3>
          <p className="text-xs nexo-text-secondary mt-1 max-w-2xl">
            Defina um limite diário abaixo do teto da conta. Reduzir vale na hora; aumentar leva 24 horas, para que
            ninguém com acesso indevido consiga subir o limite e sacar em seguida.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/10 text-emerald-500 px-3.5 py-1.5 text-xs font-medium">
          <ShieldCheck className="h-4 w-4" /> Aplicado no servidor
        </div>
      </div>

      {!canEdit ? (
        <p className="rounded-2xl nexo-elevated p-4 text-xs">Entre com sua conta para ajustar limites e notificações.</p>
      ) : !data ? (
        <p className="text-xs nexo-text-muted" role="status">
          {status?.kind === 'error' ? status.text : 'Carregando suas preferências...'}
        </p>
      ) : (
        <form onSubmit={(e) => void save(e)} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {(
              [
                {
                  key: 'day',
                  title: `Diurno (${hour(data.serverLimits.nightEndHour)} às ${hour(data.serverLimits.nightStartHour)})`,
                  caps: data.serverLimits.day,
                  value: dayLimit,
                  set: setDayLimit,
                  pending: data.preferences.pendingDay,
                },
                {
                  key: 'night',
                  title: `Noturno (${hour(data.serverLimits.nightStartHour)} às ${hour(data.serverLimits.nightEndHour)})`,
                  caps: data.serverLimits.night,
                  value: nightLimit,
                  set: setNightLimit,
                  pending: data.preferences.pendingNight,
                },
              ] as const
            ).map((p) => (
              <div key={p.key} className="rounded-2xl nexo-elevated p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{p.title}</span>
                  <span className="nexo-text-muted">Teto: {brl(p.caps.dailyBrl)}/dia</span>
                </div>
                <CurrencyInput
                  label="Seu limite diário"
                  value={p.value}
                  onChange={p.set}
                  maxAmount={p.caps.dailyBrl}
                  helperText={`Por operação: até ${brl(Math.min(p.caps.perTransferBrl, p.value || p.caps.perTransferBrl))}`}
                />
                {p.pending && (
                  <p className="flex items-center gap-1.5 text-amber-500">
                    <Clock className="h-3.5 w-3.5" />
                    Aumento para {p.pending.valueBrl === null ? 'o teto' : brl(p.pending.valueBrl)} vale a partir de{' '}
                    {when(p.pending.effectiveAtIso)}.
                  </p>
                )}
              </div>
            ))}
          </div>

          <div className="rounded-2xl nexo-elevated p-4 space-y-3 text-xs">
            <span className="font-medium flex items-center gap-2">
              <Mail className="h-4 w-4 text-[#ff5500]" /> E-mails ({authUser?.email})
            </span>
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span>Comprovante de cada PIX ou pagamento enviado</span>
              <input
                type="checkbox"
                checked={emailReceipts}
                onChange={(e) => setEmailReceipts(e.target.checked)}
                className="h-4 w-4 accent-[#ff5500]"
              />
            </label>
            <label className="flex items-center justify-between gap-3 opacity-70">
              <span>Alerta de segurança (operação recusada por limite): sempre ativo</span>
              <input type="checkbox" checked readOnly disabled className="h-4 w-4 accent-[#ff5500]" />
            </label>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {status ? (
              <p className={`text-xs font-medium ${status.kind === 'ok' ? 'text-emerald-500' : 'text-red-500'}`} role="status">
                {status.text}
              </p>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={saving}
              className="rounded-full bg-[#ff5500] px-6 py-2.5 text-xs font-medium text-white disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Salvar preferências'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
