import { Injectable, inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { type Observable, map } from 'rxjs';
import type { StatementTransaction, StatementTransactionType } from '../../core/models/banking';
import { FinanceStoreService } from '../../core/services/finance-store.service';

export type TypeFilter = StatementTransactionType | 'ALL';

export interface StatementQuery {
  readonly term: string;
  readonly type: TypeFilter;
}

export function matchesQuery(tx: StatementTransaction, query: StatementQuery): boolean {
  if (query.type !== 'ALL' && tx.type !== query.type) return false;
  if (!query.term) return true;
  const haystack = `${tx.title} ${tx.merchantName} ${tx.categoryLabel}`.toLowerCase();
  return haystack.includes(query.term);
}

/**
 * Busca no extrato. Devolve um Observable para a tela poder usar `switchMap`
 * (cancela a busca anterior); amanhã a mesma assinatura pode ir ao BFF.
 */
@Injectable({ providedIn: 'root' })
export class StatementSearchService {
  private readonly transactions$ = toObservable(inject(FinanceStoreService).transactions);

  search(query: StatementQuery): Observable<readonly StatementTransaction[]> {
    return this.transactions$.pipe(map((list) => list.filter((tx) => matchesQuery(tx, query))));
  }
}
