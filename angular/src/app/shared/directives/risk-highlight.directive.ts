import { Directive, computed, input } from '@angular/core';
import { type RiskLevel, riskLevelFromScore } from '../../core/models/risk';

/**
 * Diretiva de atributo: `<tr [nexoRiskHighlight]="alerta.score">`.
 * Aceita a pontuação (0 a 100) ou o nível e aplica a classe e o rótulo acessível.
 */
@Directive({
  selector: '[nexoRiskHighlight]',
  host: {
    class: 'nexo-risk',
    '[class.nexo-risk--low]': "level() === 'low'",
    '[class.nexo-risk--medium]': "level() === 'medium'",
    '[class.nexo-risk--high]': "level() === 'high'",
    '[attr.data-risk]': 'level()',
    '[attr.aria-description]': 'ariaText()',
  },
})
export class RiskHighlightDirective {
  readonly nexoRiskHighlight = input.required<RiskLevel | number>();

  readonly level = computed<RiskLevel>(() => {
    const value = this.nexoRiskHighlight();
    return typeof value === 'number' ? riskLevelFromScore(value) : value;
  });

  protected readonly ariaText = computed(() => {
    const labels: Record<RiskLevel, string> = {
      low: 'Risco baixo',
      medium: 'Risco médio',
      high: 'Risco alto',
    };
    return labels[this.level()];
  });
}
