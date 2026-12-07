import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../core/services/auth.service';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { consoleTestProviders } from '../../testing/test-helpers';
import { ExtratoPage, SEARCH_DEBOUNCE_MS } from './extrato-page';
import { matchesQuery } from './statement-search.service';

describe('ExtratoPage: busca reativa', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: consoleTestProviders() });
    TestBed.inject(AuthService).startDemo('operador_tesouraria');
  });
  afterEach(() => vi.useRealTimers());

  async function setup() {
    const fixture = TestBed.createComponent(ExtratoPage);
    await vi.advanceTimersByTimeAsync(300); // carga do extrato demo
    expect(TestBed.inject(FinanceStoreService).state()).toBe('ready');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    return fixture.componentInstance;
  }

  it('filtra pelo texto só depois do debounce', async () => {
    const page = await setup();
    expect(page.results()).toHaveLength(5);

    page.search.setValue('ALFA');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS - 50);
    expect(page.results()).toHaveLength(5);
    await vi.advanceTimersByTimeAsync(50);
    expect(page.results().map((t) => t.id)).toEqual(['demo-tx-1']);
  });

  it('combina texto e tipo (combineLatest)', async () => {
    const page = await setup();
    page.typeFilter.setValue('PIX_TRANSFER');
    await vi.advanceTimersByTimeAsync(0);
    expect(page.results().every((t) => t.type === 'PIX_TRANSFER')).toBe(true);
    expect(page.results()).toHaveLength(2);

    page.search.setValue('desconhecida');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    expect(page.results().map((t) => t.id)).toEqual(['demo-tx-4']);
  });

  it('matchesQuery procura em descrição, contraparte e categoria', () => {
    const tx = { id: '1', title: 'Boleto', merchantName: 'Energia', amount: -1, type: 'EXPENSE' as const, categoryLabel: 'Utilidades', dateIso: '' };
    expect(matchesQuery(tx, { term: 'utilid', type: 'ALL' })).toBe(true);
    expect(matchesQuery(tx, { term: 'energia', type: 'INCOME' })).toBe(false);
  });
});
