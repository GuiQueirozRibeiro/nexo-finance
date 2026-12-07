'use client';

/**
 * Guarda de todo o `/portal/*`: sem sessão do Firebase Auth (conta ou anônima),
 * vai direto para `/login`. Enquanto o Firebase lê a sessão salva no navegador,
 * mostra só um carregamento, sem nenhum dado.
 */

import { usePathname, useRouter } from 'next/navigation';
import { Fragment, type ReactNode, useEffect, useState } from 'react';
import { FirebaseClientManager, type NexoAuthUser } from '@/core';

type GateState =
  | { readonly kind: 'checking' }
  | { readonly kind: 'signed-in'; readonly user: NexoAuthUser }
  | { readonly kind: 'signed-out' };

export function PortalAuthGate({ children }: { readonly children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [gate, setGate] = useState<GateState>({ kind: 'checking' });

  useEffect(() => {
    return FirebaseClientManager.subscribe((user) => {
      setGate(user ? { kind: 'signed-in', user } : { kind: 'signed-out' });
    });
  }, []);

  useEffect(() => {
    if (gate.kind !== 'signed-out') return;
    const next = pathname && pathname !== '/portal' ? `?next=${encodeURIComponent(pathname)}` : '';
    router.replace(`/login${next}`);
  }, [gate.kind, pathname, router]);

  if (gate.kind !== 'signed-in') {
    return (
      <div
        className="min-h-screen nexo-page flex items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <div className="flex flex-col items-center gap-3 text-xs nexo-text-muted">
          <span className="h-8 w-8 rounded-full border-2 border-[#ff5500]/30 border-t-[#ff5500] animate-spin" />
          <span>{gate.kind === 'checking' ? 'Verificando sua sessão...' : 'Redirecionando para o login...'}</span>
        </div>
      </div>
    );
  }

  // A chave pelo uid monta o portal de novo quando a conta muda: nenhum estado
  // em memória da conta anterior sobrevive.
  return <Fragment key={gate.user.uid}>{children}</Fragment>;
}
