import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { PixKeyType } from '@nexo/domain/entities/financial-primitives';
import { PixKeyValidator } from '@nexo/domain/entities/pix-operation.entity';
import { COMPETENCIES, RUBRIC_ITEMS, type RubricItem } from './rubric-items';

type CompetencyFilter = RubricItem['competency'] | 0;

/** Vitrine didática: rubrica, segurança e reaproveitamento do domínio. */
@Component({
  selector: 'nexo-arquitetura-page',
  imports: [FormsModule, MatCardModule, MatExpansionModule, MatButtonToggleModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './arquitetura-page.html',
  styleUrl: './arquitetura-page.css',
})
export class ArquiteturaPage {
  protected readonly competencies = COMPETENCIES;
  protected readonly competencyIds = [1, 2, 3, 4] as const;
  protected readonly filter = signal<CompetencyFilter>(0);
  protected readonly items = computed(() =>
    this.filter() === 0 ? RUBRIC_ITEMS : RUBRIC_ITEMS.filter((i) => i.competency === this.filter()),
  );

  /** Demonstração de XSS: o mesmo texto por interpolação e por [innerHTML]. */
  protected readonly xssInput = signal('<img src="x" onerror="alert(\'xss\')"> <b>texto em negrito</b>');

  /** Demonstração do domínio compartilhado com o portal Next. */
  protected readonly demoType = signal<PixKeyType>('EMAIL');
  protected readonly demoKey = signal('contato@eximiatech.com.br');
  protected readonly demoResult = computed(() =>
    PixKeyValidator.validate(this.demoType(), this.demoKey()).fold(
      (failure) => ({ ok: false, text: failure.message }),
      (value) => ({ ok: true, text: `Válida: ${value}` }),
    ),
  );
}
