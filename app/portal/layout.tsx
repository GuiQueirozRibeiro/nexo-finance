import type { ReactNode } from 'react';
import { PortalAuthGate } from '@/presentation/view/auth/portal-auth-gate';

/** Todo o `/portal/*` exige sessão: sem ela, o visitante vai para `/login`. */
export default function PortalLayout({ children }: { readonly children: ReactNode }) {
  return <PortalAuthGate>{children}</PortalAuthGate>;
}
