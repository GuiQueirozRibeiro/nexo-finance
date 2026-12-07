import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router } from '@angular/router';
import { combineLatest, debounceTime, distinctUntilChanged, map, startWith, switchMap } from 'rxjs';
import type { StatementTransaction } from '../../core/models/banking';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { TransactionTable } from '../../shared/components/transaction-table/transaction-table';
import { StatementSearchService, type TypeFilter } from './statement-search.service';

export const SEARCH_DEBOUNCE_MS = 300;

@Component({
  selector: 'nexo-extrato-page',
  imports: [
    ReactiveFormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatIconModule,
    MatButtonToggleModule,
    MatProgressBarModule,
    TransactionTable,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './extrato-page.html',
  styleUrl: './extrato-page.css',
})
export class ExtratoPage {
  protected readonly store = inject(FinanceStoreService);
  private readonly searchService = inject(StatementSearchService);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);

  readonly search = this.fb.control('');
  readonly typeFilter = this.fb.control<TypeFilter>('ALL');

  /**
   * Busca reativa: o texto espera a pessoa parar de digitar (debounceTime),
   * ignora repetição (distinctUntilChanged), junta com o filtro de tipo
   * (combineLatest) e troca para a busca mais recente (switchMap).
   */
  private readonly term$ = this.search.valueChanges.pipe(
    startWith(this.search.value),
    debounceTime(SEARCH_DEBOUNCE_MS),
    map((term) => term.trim().toLowerCase()),
    distinctUntilChanged(),
  );

  private readonly type$ = this.typeFilter.valueChanges.pipe(startWith(this.typeFilter.value));

  readonly results = toSignal(
    combineLatest([this.term$, this.type$]).pipe(
      switchMap(([term, type]) => this.searchService.search({ term, type })),
    ),
    { initialValue: [] as readonly StatementTransaction[] },
  );

  constructor() {
    if (this.store.state() === 'idle') this.store.load();
  }

  protected open(tx: StatementTransaction): void {
    void this.router.navigate(['/extrato', tx.id]);
  }
}
