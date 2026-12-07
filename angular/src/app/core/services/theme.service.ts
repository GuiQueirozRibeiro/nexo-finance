import { DOCUMENT, Injectable, effect, inject, signal } from '@angular/core';

export type NexoTheme = 'dark' | 'light';
const STORAGE_KEY = 'nexo.console.theme';

/** Tema claro ou escuro. Um `effect()` aplica `data-theme` no `<html>`. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  readonly theme = signal<NexoTheme>(readStored());

  constructor() {
    effect(() => {
      const theme = this.theme();
      this.document.documentElement.setAttribute('data-theme', theme);
      try {
        localStorage.setItem(STORAGE_KEY, theme);
      } catch {
        // Armazenamento bloqueado: o tema vale só nesta aba.
      }
    });
  }

  toggle(): void {
    this.theme.update((t) => (t === 'dark' ? 'light' : 'dark'));
  }
}

function readStored(): NexoTheme {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}
