'use client';

import { PluggyConnect } from 'react-pluggy-connect';

export interface PluggyConnectWidgetProps {
  readonly connectToken: string;
  readonly includeSandbox?: boolean;
  /** Recebe o `item.id` real criado pela Pluggy. */
  readonly onItemConnected: (itemId: string) => void;
  readonly onClose: () => void;
  readonly onError: (message: string) => void;
}

/**
 * Widget oficial da Pluggy (SDK `react-pluggy-connect`). Abre o Connect em
 * modal e devolve o item real no `onSuccess`; o portal nunca inventa itemId.
 * Carregado só no navegador (`next/dynamic` com `ssr: false`).
 */
export default function PluggyConnectWidget({
  connectToken,
  includeSandbox,
  onItemConnected,
  onClose,
  onError,
}: PluggyConnectWidgetProps) {
  return (
    <PluggyConnect
      connectToken={connectToken}
      includeSandbox={includeSandbox}
      onSuccess={({ item }) => onItemConnected(item.id)}
      onError={({ message }) => onError(message)}
      onClose={onClose}
      onLoadError={() => onError('Não foi possível carregar o Pluggy Connect.')}
    />
  );
}
