import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { type RiskLevel, riskLevelFromScore } from '../../../core/models/risk';

const LABELS: Record<RiskLevel, string> = { low: 'Baixo', medium: 'Médio', high: 'Alto' };

@Component({
  selector: 'nexo-risk-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="badge" [class]="'badge badge--' + level()" [attr.aria-label]="'Risco ' + text()">
      {{ text() }}@if (score() !== null) {<small>· {{ score() }}</small>}
    </span>
  `,
  styles: `
    .badge { white-space: nowrap; display: inline-flex; align-items: center; gap: 4px; padding: 2px 10px; border-radius: 999px; font-size: 0.75rem; font-weight: 600; }
    .badge--low { background: rgb(34 197 94 / 15%); color: var(--nexo-risk-low); }
    .badge--medium { background: rgb(245 158 11 / 15%); color: var(--nexo-risk-medium); }
    .badge--high { background: rgb(239 68 68 / 15%); color: var(--nexo-risk-high); }
  `,
})
export class RiskBadge {
  readonly score = input<number | null>(null);
  readonly levelInput = input<RiskLevel | null>(null, { alias: 'level' });

  readonly level = computed<RiskLevel>(() => {
    const explicit = this.levelInput();
    if (explicit) return explicit;
    const score = this.score();
    return score === null ? 'low' : riskLevelFromScore(score);
  });

  readonly text = computed(() => LABELS[this.level()]);
}
