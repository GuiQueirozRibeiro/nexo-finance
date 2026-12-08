'use client';

import { type FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, LifeBuoy, Trash2 } from 'lucide-react';
import { FirebaseClientManager, type NexoAuthUser } from '@/core';
import { NEXO_CONTACT_EMAIL } from '@/core/constants/contact';

interface ApiError {
  readonly error: string;
  readonly reason: string | null;
}

async function callAccountApi(path: string, method: 'POST' | 'DELETE', body?: unknown) {
  const res = await fetch(path, {
    method,
    // A exclusão exige token recente: renova antes de enviar.
    headers: await FirebaseClientManager.buildApiHeaders({ forceRefresh: method === 'DELETE' }),
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const data: unknown = await res.json().catch(() => null);
  if (res.ok) return { ok: true as const, data };
  const record = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
  const error: ApiError = {
    error: typeof record.error === 'string' ? record.error : `Falha ao falar com o servidor (HTTP ${res.status}).`,
    reason: typeof record.reason === 'string' ? record.reason : null,
  };
  return { ok: false as const, error };
}

type Step = 'closed' | 'password' | 'code' | 'deleting';

interface Props {
  readonly authUser: NexoAuthUser | null;
  readonly onExportData: () => void;
}

/**
 * Encerramento da conta no portal: baixar os dados, falar com o suporte ou
 * excluir a conta. A exclusão pede a senha, um código enviado por e-mail e a
 * palavra EXCLUIR. Conta de demonstração (anônima) só precisa da palavra.
 */
export function AccountDeletionPanel({ authUser, onExportData }: Props) {
  const router = useRouter();
  const [step, setStep] = useState<Step>('closed');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [showSupport, setShowSupport] = useState(false);
  const [busy, setBusy] = useState(false);

  const isAnonymous = authUser?.isAnonymous ?? true;
  const supportHref = `mailto:${NEXO_CONTACT_EMAIL}?subject=${encodeURIComponent('Exclusão de conta Nexo')}`;

  const start = () => {
    setMessage(null);
    setShowSupport(false);
    setPassword('');
    setCode('');
    setConfirmation('');
    setStep(isAnonymous ? 'code' : 'password');
  };

  const fail = (error: ApiError | string) => {
    const text = typeof error === 'string' ? error : error.error;
    const reason = typeof error === 'string' ? null : error.reason;
    setMessage(text);
    setShowSupport(reason === 'balance' || reason === 'pending' || reason === 'unavailable');
  };

  const sendCode = async (event?: FormEvent) => {
    event?.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      if (step === 'password') {
        const reauth = await FirebaseClientManager.reauthenticateWithPassword(password);
        if (reauth.isLeft()) {
          fail(reauth.value.message);
          return;
        }
      }
      const result = await callAccountApi('/api/v1/mobile/account/deletion-code', 'POST');
      if (!result.ok) {
        fail(result.error);
        return;
      }
      const data = result.data as { emailMasked?: string; expiresInMinutes?: number };
      setPassword('');
      setStep('code');
      setMessage(
        `Enviamos um código para ${data.emailMasked ?? 'seu e-mail'}. Ele vale ${data.expiresInMinutes ?? 10} minutos.`,
      );
    } finally {
      setBusy(false);
    }
  };

  const confirmDeletion = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    setStep('deleting');
    try {
      const result = await callAccountApi('/api/v1/mobile/account', 'DELETE', {
        confirmation: confirmation.trim().toUpperCase(),
        ...(isAnonymous ? {} : { code: code.trim() }),
      });
      if (!result.ok) {
        setStep('code');
        fail(result.error);
        return;
      }
      await FirebaseClientManager.logout().catch(() => undefined);
      router.replace('/login?conta=excluida');
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    'w-full rounded-xl nexo-elevated px-3 py-2 text-xs outline-none focus:ring-1 focus:ring-red-500/50';

  return (
    <section className="rounded-3xl nexo-card p-6 sm:p-8 space-y-4 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h3 className="font-heading text-base">Encerrar a conta</h3>
          <p className="nexo-text-secondary mt-1 max-w-2xl">
            A exclusão apaga seu perfil, suas tabelas, caixinhas, aparelhos e preferências, e não pode ser
            desfeita. Registros de transações e de segurança ficam guardados pelo prazo legal, sem seu nome,
            e-mail ou IP. Antes, você pode baixar uma cópia dos seus dados (LGPD).
          </p>
        </div>
        <div className="flex flex-wrap gap-2 self-start">
          <button
            type="button"
            onClick={onExportData}
            className="inline-flex items-center gap-2 rounded-full nexo-elevated px-4 py-2 text-xs font-medium hover:text-[#ff5500] transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Baixar meus dados</span>
          </button>
          <a
            href={supportHref}
            className="inline-flex items-center gap-2 rounded-full nexo-elevated px-4 py-2 text-xs font-medium hover:text-[#ff5500] transition-colors"
          >
            <LifeBuoy className="h-3.5 w-3.5" />
            <span>Falar com o suporte</span>
          </a>
          {step === 'closed' && (
            <button
              type="button"
              onClick={start}
              className="inline-flex items-center gap-2 rounded-full border border-red-500/30 px-4 py-2 text-xs font-medium text-red-500 hover:bg-red-500/10 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Excluir minha conta</span>
            </button>
          )}
        </div>
      </div>

      {step === 'password' && (
        <form onSubmit={sendCode} className="max-w-md space-y-3 rounded-2xl border border-red-500/20 p-4">
          <label className="block space-y-1">
            <span className="font-medium">Confirme sua senha</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
              required
            />
          </label>
          <p className="nexo-text-secondary">Depois enviamos um código para o e-mail da conta.</p>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy || password.length === 0}
              className="rounded-full bg-red-500 px-4 py-2 font-medium text-white disabled:opacity-50"
            >
              {busy ? 'Conferindo...' : 'Enviar código'}
            </button>
            <button type="button" onClick={() => setStep('closed')} className="rounded-full nexo-elevated px-4 py-2">
              Cancelar
            </button>
          </div>
        </form>
      )}

      {(step === 'code' || step === 'deleting') && (
        <form onSubmit={confirmDeletion} className="max-w-md space-y-3 rounded-2xl border border-red-500/20 p-4">
          {!isAnonymous && (
            <label className="block space-y-1">
              <span className="font-medium">Código recebido por e-mail</span>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                className={`${inputClass} tracking-[0.4em]`}
                required
              />
            </label>
          )}
          <label className="block space-y-1">
            <span className="font-medium">Digite EXCLUIR para confirmar</span>
            <input
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              className={inputClass}
              autoCapitalize="characters"
              required
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={
                busy || confirmation.trim().toUpperCase() !== 'EXCLUIR' || (!isAnonymous && code.length !== 6)
              }
              className="rounded-full bg-red-500 px-4 py-2 font-medium text-white disabled:opacity-50"
            >
              {step === 'deleting' ? 'Excluindo...' : 'Excluir definitivamente'}
            </button>
            {!isAnonymous && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void sendCode()}
                className="rounded-full nexo-elevated px-4 py-2 disabled:opacity-50"
              >
                Reenviar código
              </button>
            )}
            <button type="button" onClick={() => setStep('closed')} className="rounded-full nexo-elevated px-4 py-2">
              Cancelar
            </button>
          </div>
        </form>
      )}

      {message && (
        <p className="text-xs font-medium text-[#ff5500]" role="alert">
          {message}{' '}
          {showSupport && (
            <a href={supportHref} className="underline">
              Falar com o suporte
            </a>
          )}
        </p>
      )}
    </section>
  );
}
