'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, Send, Sparkles, Square, Trash2, WifiOff } from 'lucide-react';
import type { DeepReadonly, NexoAuthUser } from '@/core';
import type { AssistantPixAction } from '@/data/datasources/assistant-chat.datasource';
import type { AssistantMessage, FinanceViewModel } from '@/presentation/viewmodel/finance.viewmodel';

/** Nome legível das ferramentas que o modelo consulta no servidor. */
const TOOL_LABELS: Readonly<Record<string, string>> = {
  visao_geral: 'lendo seu resumo financeiro',
  gastos_por_categoria: 'somando gastos por categoria',
  evolucao_mensal: 'comparando os últimos meses',
  buscar_transacoes: 'consultando o extrato',
  assinaturas_recorrentes: 'conferindo assinaturas',
  cobrancas_duplicadas: 'procurando cobranças duplicadas',
  projecao_de_saldo: 'projetando seu saldo',
  simular_investimento: 'simulando com o CDI do Banco Central',
  preparar_pix: 'preparando uma proposta de PIX',
};

export const QUICK_PROMPTS: readonly string[] = [
  'Qual foi meu maior gasto este mês?',
  'Tenho cobrança duplicada?',
  'Quanto gasto por mês com assinaturas?',
  'Qual é meu saldo consolidado?',
  'Como estão meus centros de custo?',
];

function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

export interface AssistantPanelProps {
  readonly viewModel: FinanceViewModel;
  readonly history: DeepReadonly<readonly AssistantMessage[]>;
  readonly authUser: NexoAuthUser | null;
  /** Abre o fluxo de PIX já preenchido. O envio continua exigindo confirmação. */
  readonly onReviewPix: (proposal: AssistantPixAction) => void;
}

/**
 * Conversa com o assistente real (`/api/assistant/chat`, Gemini, streaming).
 * O contexto financeiro é lido no servidor a partir do token: o navegador não
 * envia saldo nem extrato.
 */
export function AssistantPanel({ viewModel, history, authUser, onReviewPix }: AssistantPanelProps) {
  const [input, setInput] = useState('');
  const online = useOnlineStatus();
  const busy = history.some((m) => m.status === 'streaming');
  const listRef = useRef<HTMLDivElement>(null);
  const canChat = authUser !== null && !authUser.isAnonymous;

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [history]);

  const ask = (question: string) => {
    if (!question.trim() || busy || !canChat) return;
    void viewModel.askAssistant(question);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(input);
    setInput('');
  };

  return (
    <section className="rounded-3xl nexo-card p-6 sm:p-8 space-y-6" aria-label="Assistente financeiro">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="text-xs uppercase tracking-wider text-[#ff5500] font-medium block mb-1">Assistente com IA</span>
          <h2 className="font-heading text-2xl">Converse sobre suas finanças</h2>
          <p className="text-xs nexo-text-muted mt-1 max-w-2xl">
            As respostas usam seus dados reais, lidos no servidor a cada pergunta. O assistente pode sugerir um PIX,
            mas nada é enviado sem a sua confirmação.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {online ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#ff5500] font-medium">
              <span className="h-2 w-2 rounded-full bg-[#ff5500]" /> Online
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-amber-500 font-medium" role="status">
              <WifiOff className="h-3.5 w-3.5" /> Sem conexão
            </span>
          )}
          <button
            type="button"
            onClick={() => viewModel.clearAssistantHistory()}
            disabled={history.length <= 1}
            className="inline-flex items-center gap-1 rounded-full nexo-elevated px-3 py-1.5 text-xs nexo-text-secondary hover:text-[#ff5500] disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" /> Limpar
          </button>
        </div>
      </div>

      {!canChat && (
        <div className="rounded-2xl nexo-elevated p-4 text-xs flex items-center justify-between gap-3">
          <span>O assistente usa os dados da sua conta. Entre com e-mail e senha para conversar.</span>
          <Link href="/login" className="rounded-full bg-[#ff5500] px-4 py-2 font-medium text-white shrink-0">
            Entrar
          </Link>
        </div>
      )}

      <div ref={listRef} className="space-y-3 min-h-[260px] max-h-[460px] overflow-y-auto pr-2" aria-live="polite">
        {history.map((msg) => (
          <div
            key={msg.id}
            className={`rounded-2xl p-4 text-sm leading-relaxed max-w-2xl whitespace-pre-wrap ${
              msg.sender === 'USER'
                ? 'bg-[#ff5500] text-white ml-auto'
                : msg.status === 'error'
                  ? 'mr-auto border border-amber-500/40 bg-amber-500/10'
                  : 'nexo-elevated mr-auto border border-[var(--border-subtle)]'
            }`}
          >
            <div className="font-semibold text-[10px] uppercase tracking-wider mb-1 opacity-80">
              {msg.sender === 'USER' ? 'Você' : 'Assistente Nexo'}
            </div>
            {msg.text}
            {msg.status === 'streaming' && (
              <span className="inline-flex items-center gap-1.5 text-xs nexo-text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {msg.toolName ? (TOOL_LABELS[msg.toolName] ?? 'consultando seus dados') : msg.text ? '' : 'pensando'}
              </span>
            )}
            {msg.pixProposal && (
              <div className="mt-3 rounded-xl border border-[#ff5500]/40 p-3 text-xs space-y-2">
                <p>
                  <strong>Proposta de PIX:</strong>{' '}
                  {msg.pixProposal.amountBrl.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} para a chave{' '}
                  <code>{msg.pixProposal.pixKey}</code>
                </p>
                <button
                  type="button"
                  onClick={() => msg.pixProposal && onReviewPix(msg.pixProposal)}
                  className="rounded-full bg-[#ff5500] px-3.5 py-1.5 font-medium text-white"
                >
                  Revisar e confirmar no PIX
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-subtle)]">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={busy || !canChat}
            onClick={() => ask(q)}
            className="rounded-full nexo-elevated px-3.5 py-1.5 text-xs nexo-text-secondary hover:text-[#ff5500] disabled:opacity-40 transition-colors"
          >
            <Sparkles className="inline h-3 w-3 mr-1" />
            {q}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="flex gap-2">
        <input
          type="text"
          value={input}
          maxLength={2000}
          onChange={(e) => setInput(e.target.value)}
          disabled={!canChat}
          placeholder={online ? 'Pergunte sobre gastos, assinaturas, faturas...' : 'Sem conexão: tente de novo quando voltar'}
          aria-label="Mensagem para o assistente"
          className="flex-1 rounded-full nexo-elevated px-5 py-3 text-sm focus:outline-none focus:border-[#ff5500] disabled:opacity-50"
        />
        {busy ? (
          <button
            type="button"
            onClick={() => viewModel.stopAssistant()}
            className="inline-flex items-center gap-2 rounded-full nexo-elevated px-5 py-3 text-xs font-medium"
          >
            <Square className="h-3.5 w-3.5" /> Parar
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canChat || !input.trim()}
            className="inline-flex items-center gap-2 rounded-full bg-[#ff5500] px-6 py-3 text-xs font-medium text-white disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" /> Perguntar
          </button>
        )}
      </form>
    </section>
  );
}
