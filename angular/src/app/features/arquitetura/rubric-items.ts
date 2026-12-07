/** Mapa dos 16 itens da rubrica da disciplina para o código deste console. */
export interface RubricItem {
  readonly id: string;
  readonly competency: 1 | 2 | 3 | 4;
  readonly title: string;
  readonly how: string;
  readonly files: readonly string[];
}

export const COMPETENCIES: Readonly<Record<RubricItem['competency'], string>> = {
  1: 'Base Angular, CLI, data binding e diretivas',
  2: 'Arquitetura modular, serviços e injeção de dependência',
  3: 'Formulários reativos, HttpClient, RxJS e estado',
  4: 'Roteamento, UI responsiva, testes e crítica de IA',
};

export const RUBRIC_ITEMS: readonly RubricItem[] = [
  { id: '1.1', competency: 1, title: 'Projeto via Angular CLI', how: 'Criado com ng new (CLI 22.3), standalone e zoneless; ng generate ai-config e ng add @angular/material.', files: ['angular.json', 'src/main.ts', 'src/app/app.config.ts'] },
  { id: '1.2', competency: 1, title: 'Componentes com responsabilidade clara', how: 'Cada tela tem .ts, .html, .css e .spec.ts; componentes de apresentação ficam em shared/.', files: ['features/pix/pix-page.*', 'features/extrato/extrato-page.*'] },
  { id: '1.3', competency: 1, title: 'Data binding completo', how: 'Interpolação, property binding, event binding e two-way com [(ngModel)] ligado a signals na auditoria e nesta página.', files: ['features/auditoria/auditoria-page.html', 'features/arquitetura/arquitetura-page.html'] },
  { id: '1.4', competency: 1, title: 'Controle de fluxo e diretiva de atributo', how: '@if, @for com track, @switch e @empty; diretiva própria [nexoRiskHighlight] com host bindings.', files: ['shared/directives/risk-highlight.directive.ts', 'features/dashboard/dashboard-page.html'] },
  { id: '2.1', competency: 2, title: 'Componentes reutilizáveis', how: 'KpiCard, RiskBadge, ConfirmActionDialog e TransactionTable com input() e output().', files: ['shared/components/'] },
  { id: '2.2', competency: 2, title: 'Serviços com a lógica de negócio', how: 'AuthService, BankingApiService, RiskMonitorService, AuditTrailService, FinanceStoreService e ThemeService.', files: ['core/services/'] },
  { id: '2.3', competency: 2, title: 'Injeção de dependência', how: 'inject(), providedIn root e InjectionToken para BFF, Firebase, confirmação de navegação e resolução de papel (trocados nos testes).', files: ['core/config/'] },
  { id: '2.4', competency: 2, title: 'Estrutura modular por domínio', how: 'core/ (infra e segurança), shared/ (UI reutilizável), features/ (uma pasta por tela). O domínio vem de @nexo/domain.', files: ['src/app/core', 'src/app/shared', 'src/app/features'] },
  { id: '3.1', competency: 3, title: 'Formulários reativos', how: 'FormBuilder tipado, validador síncrono com PixKeyValidator do domínio, validador assíncrono de limite no BFF e mensagens de erro por campo.', files: ['features/pix/pix-validators.ts', 'features/pix/pix-page.html'] },
  { id: '3.2', competency: 3, title: 'HttpClient tipado e interceptors', how: 'http.get<T>() e http.post<T>() contra o BFF real; 4 interceptors funcionais (idempotência, correlação, erros, token).', files: ['core/services/banking-api.service.ts', 'core/interceptors/'] },
  { id: '3.3', competency: 3, title: 'RxJS', how: 'debounceTime, distinctUntilChanged, combineLatest e switchMap na busca do extrato; BehaviorSubject no monitor de risco; retry e catchError nos erros.', files: ['features/extrato/extrato-page.ts', 'core/services/risk-monitor.service.ts'] },
  { id: '3.4', competency: 3, title: 'Estado previsível', how: 'Signals e computed() no FinanceStoreService e no AuthService; toSignal() faz a ponte com RxJS.', files: ['core/services/finance-store.service.ts'] },
  { id: '4.1', competency: 4, title: 'Roteamento avançado', how: 'loadComponent em todas as telas, rota dinâmica /extrato/:id, authGuard, roleGuard (CanMatch), unsavedChangesGuard e guestGuard.', files: ['app.routes.ts', 'core/guards/'] },
  { id: '4.2', competency: 4, title: 'UI responsiva com Material', how: 'Material 3 com tema Nexo (preto, branco, #FF5500), sidenav que vira gaveta no celular, tema claro e escuro.', files: ['material-theme.scss', 'features/shell/'] },
  { id: '4.3', competency: 4, title: 'Testes Vitest', how: 'Unitários e de integração: pipes, diretiva, guards, interceptors (HttpTestingController), validadores, fluxo PIX, extrato, antifraude e sessão.', files: ['**/*.spec.ts'] },
  { id: '4.4', competency: 4, title: 'Documentação e crítica de IA', how: 'PDF da disciplina com decisões de arquitetura e análise honesta do uso de IA (o que acelerou e o que precisou ser corrigido).', files: ['guilhermeribeiro_aplicacoescorporativascomangular_pd.pdf'] },
];
