import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';

export type KpiTrend = 'up' | 'down' | 'flat';

/** Cartão de indicador do dashboard. Clicável quando alguém escuta `selected`. */
@Component({
  selector: 'nexo-kpi-card',
  imports: [MatCardModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined" class="kpi" role="button" tabindex="0"
      (click)="selected.emit(id())" (keydown.enter)="selected.emit(id())">
      <span class="kpi__label">{{ label() }}</span>
      <strong class="kpi__value">{{ value() }}</strong>
      @if (hint()) {
        <span class="kpi__hint" [class]="'kpi__hint kpi__hint--' + trend()">
          @switch (trend()) {
            @case ('up') { <mat-icon inline>trending_up</mat-icon> }
            @case ('down') { <mat-icon inline>trending_down</mat-icon> }
          }
          {{ hint() }}
        </span>
      }
    </mat-card>
  `,
  styles: `
    .kpi { padding: 16px; display: flex; flex-direction: column; gap: 6px; cursor: pointer; }
    .kpi:focus-visible { outline: 2px solid var(--nexo-orange); }
    .kpi__label { color: var(--nexo-muted); font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi__value { font-size: 1.6rem; font-weight: 600; }
    .kpi__hint { font-size: 0.8rem; color: var(--nexo-muted); }
    .kpi__hint--up { color: var(--nexo-risk-low); }
    .kpi__hint--down { color: var(--nexo-risk-high); }
  `,
})
export class KpiCard {
  readonly id = input<string>('');
  readonly label = input.required<string>();
  readonly value = input.required<string | number>();
  readonly hint = input<string>('');
  readonly trend = input<KpiTrend>('flat');
  readonly selected = output<string>();
}
