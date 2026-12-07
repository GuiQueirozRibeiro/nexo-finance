import { inject } from '@angular/core';
import type { CanDeactivateFn } from '@angular/router';
import { NAVIGATION_CONFIRM } from '../config/api-config.token';

/** Telas com formulário financeiro implementam este contrato. */
export interface PendingChangesAware {
  hasPendingChanges(): boolean;
}

export const UNSAVED_CHANGES_MESSAGE =
  'Há uma operação preenchida e não enviada. Deseja sair e descartar?';

export const unsavedChangesGuard: CanDeactivateFn<PendingChangesAware> = (component) => {
  if (!component?.hasPendingChanges()) return true;
  return inject(NAVIGATION_CONFIRM)(UNSAVED_CHANGES_MESSAGE);
};
