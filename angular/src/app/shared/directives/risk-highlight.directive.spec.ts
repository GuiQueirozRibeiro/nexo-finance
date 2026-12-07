import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { RiskLevel } from '../../core/models/risk';
import { RiskHighlightDirective } from './risk-highlight.directive';

@Component({
  imports: [RiskHighlightDirective],
  template: `<div [nexoRiskHighlight]="value()">linha</div>`,
})
class Host {
  readonly value = signal<RiskLevel | number>(20);
}

describe('RiskHighlightDirective', () => {
  it('aplica classe e rótulo conforme a pontuação e reage ao signal', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement.querySelector('div');
    expect(el.classList).toContain('nexo-risk--low');

    fixture.componentInstance.value.set(85);
    await fixture.whenStable();
    expect(el.classList).toContain('nexo-risk--high');
    expect(el.getAttribute('data-risk')).toBe('high');
    expect(el.getAttribute('aria-description')).toBe('Risco alto');

    fixture.componentInstance.value.set('medium');
    await fixture.whenStable();
    expect(el.classList).toContain('nexo-risk--medium');
  });
});
