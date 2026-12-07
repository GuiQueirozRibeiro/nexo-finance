import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import type { EnvironmentProviders, Provider } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { NEXO_API_CONFIG } from '../core/config/api-config.token';
import { CONSOLE_ROLE_RESOLVER } from '../core/config/console-role-resolver';
import { FIREBASE_GATEWAY, type FirebaseGateway, type FirebaseUserLike } from '../core/config/firebase-gateway';
import { authTokenInterceptor } from '../core/interceptors/auth-token.interceptor';
import { correlationAuditInterceptor } from '../core/interceptors/correlation-audit.interceptor';
import { idempotencyInterceptor } from '../core/interceptors/idempotency.interceptor';
import { securityErrorInterceptor } from '../core/interceptors/security-error.interceptor';
import type { NexoRole } from '../core/models/rbac';

export const BFF = 'https://nexo.eximiatech.com.br';

export function fakeUser(uid = 'u1', token = 'token-firebase'): FirebaseUserLike {
  return { uid, email: `${uid}@nexo.com`, displayName: null, getIdToken: async () => token };
}

export interface FakeGateway extends FirebaseGateway {
  signOutCalls: number;
}

export function fakeGateway(options: { restored?: FirebaseUserLike | null; signIn?: FirebaseUserLike } = {}): FakeGateway {
  const gateway: FakeGateway = {
    signOutCalls: 0,
    async signIn() {
      if (!options.signIn) throw new Error('auth/invalid-credential');
      return options.signIn;
    },
    async signOut() {
      gateway.signOutCalls += 1;
    },
    async waitForUser() {
      return options.restored ?? null;
    },
  };
  return gateway;
}

/** Diálogo de confirmação que responde sozinho. */
export function autoConfirmDialog(answer: boolean) {
  const open = vi.fn(() => ({ afterClosed: () => of(answer) }));
  return { provider: { provide: MatDialog, useValue: { open } } as Provider, open };
}

/** Providers do console contra o BFF real (HttpTestingController) com a cadeia de interceptors. */
export function consoleTestProviders(options: {
  role?: NexoRole | null;
  gateway?: FirebaseGateway | null;
} = {}): (Provider | EnvironmentProviders)[] {
  return [
    provideRouter([]),
    provideHttpClient(
      withInterceptors([idempotencyInterceptor, correlationAuditInterceptor, securityErrorInterceptor, authTokenInterceptor]),
    ),
    provideHttpClientTesting(),
    { provide: NEXO_API_CONFIG, useValue: { bffBaseUrl: BFF, mode: 'production', trustedOrigins: [BFF] } },
    { provide: CONSOLE_ROLE_RESOLVER, useValue: async () => options.role ?? null },
    { provide: FIREBASE_GATEWAY, useValue: options.gateway ?? null },
  ];
}
