import { TestBed } from '@angular/core/testing';
import { ArquiteturaPage } from './arquitetura-page';
import { RUBRIC_ITEMS } from './rubric-items';

describe('ArquiteturaPage', () => {
  it('lista os 16 itens da rubrica, 4 por competência', () => {
    expect(RUBRIC_ITEMS).toHaveLength(16);
    for (const c of [1, 2, 3, 4]) {
      expect(RUBRIC_ITEMS.filter((i) => i.competency === c)).toHaveLength(4);
    }
  });

  it('sanitiza o [innerHTML] e valida chave com o domínio compartilhado', async () => {
    const fixture = TestBed.createComponent(ArquiteturaPage);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid=xss-text]')?.textContent).toContain('onerror');
    const html = el.querySelector('[data-testid=xss-html]')!;
    expect(html.innerHTML).not.toContain('onerror');
    expect(html.querySelector('b')?.textContent).toBe('texto em negrito');
    expect(el.querySelector('[data-testid=demo-result]')?.textContent).toContain('Válida');
  });
});
