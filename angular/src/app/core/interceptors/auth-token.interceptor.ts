import type { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { from, switchMap } from 'rxjs';
import { NEXO_API_CONFIG } from '../config/api-config.token';
import { AuthService } from '../services/auth.service';
import { isTrustedUrl } from './trusted-origin';

/** Injeta `Authorization: Bearer` só para o BFF confiável. */
export const authTokenInterceptor: HttpInterceptorFn = (req, next) => {
  const config = inject(NEXO_API_CONFIG);
  if (!isTrustedUrl(req.url, config)) {
    // Nunca repassa credencial para terceiros, mesmo que alguém a tenha posto.
    return next(req.headers.has('Authorization') ? req.clone({ headers: req.headers.delete('Authorization') }) : req);
  }
  const auth = inject(AuthService);
  return from(auth.getIdToken()).pipe(
    switchMap((token) =>
      next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req),
    ),
  );
};
