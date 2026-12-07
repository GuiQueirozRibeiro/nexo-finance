# Projeto de Disciplina: Aplicações Corporativas com Angular

**Aluno:** Guilherme Queiroz Ribeiro  
**Professor:** Kennedy Carvalho  
**Disciplina:** Aplicações Corporativas com Angular [26E4_3]  
**Entrega:** 14/12/2026  
**Console em produção:** [https://console.nexo.eximiatech.com.br](https://console.nexo.eximiatech.com.br)  
**BFF e portal (Next.js):** [https://nexo.eximiatech.com.br](https://nexo.eximiatech.com.br)  
**Repositório:** [https://github.com/GuiQueirozRibeiro/nexo-finance](https://github.com/GuiQueirozRibeiro/nexo-finance) (pasta `angular/`)  
**Uso de IA:** Sinal Amarelo, com registro e análise crítica na seção 8.

---

## 1. Visão geral e justificativa

O **Nexo Console** é o console corporativo e de segurança bancária do Nexo Finance, a conta digital com PIX real (Asaas) e Open Finance (Pluggy) desenvolvida na disciplina anterior de TypeScript. O portal do cliente continua em Next.js. O console em Angular atende outro público: a operação do banco (tesouraria, risco e administração).

A escolha de um console bancário, em vez de uma loja de exemplo, foi deliberada:

- **Segurança visível na arquitetura.** Um console que movimenta dinheiro precisa de controle de acesso por papel, token enviado só para origens confiáveis, idempotência em operações financeiras e trilha de auditoria. Esses requisitos exercitam guards, interceptors, injeção de dependência e RxJS com propósito real.
- **API real.** O console consome o mesmo BFF do portal e do app mobile (`nexo.eximiatech.com.br`). Não há back-end falso. Para avaliação sem conta bancária existe o **Modo Demonstração**, isolado do BFF (testado: em demonstração nenhuma chamada HTTP sai).
- **Portfólio.** O mesmo domínio já existe em web (Next.js) e mobile (React Native). O console mostra o domínio reaproveitado em um terceiro cliente.

### Telas

| Rota | Função | Proteção |
|---|---|---|
| `/login` | Entrada com Firebase Auth ou Modo Demonstração | `guestGuard` |
| `/dashboard` | KPIs, volume PIX, alertas de risco, status do sistema (admin) | `authGuard` |
| `/pix` | Transferência PIX com formulário reativo, confirmação e idempotência | `authGuard`, `unsavedChangesGuard` |
| `/extrato` e `/extrato/:id` | Busca reativa e comprovante por rota dinâmica | `authGuard` |
| `/antifraude` | Fila de transações sinalizadas, bloquear ou liberar | `roleGuard(['admin_banco', 'analista_risco'])` com `CanMatch` |
| `/auditoria` | Trilha local com `X-Correlation-Id`, status e latência | `authGuard` |
| `/arquitetura-angular` | Vitrine didática dos 16 itens da rubrica e demo de XSS | `authGuard` |

---

## 2. Stack e padrões do Angular 22

| Item | Decisão |
|---|---|
| Versão | Angular **22.3** (CLI 22.3.0, Material 22.3.2). A aula usou 22.2.7; não há diferença de API nos recursos usados. |
| Criação | `ng new` (standalone e zoneless por padrão), `ng generate ai-config` (gerou `CLAUDE.md`, `.gemini/` e `.mcp.json` com o MCP do Angular CLI) e `ng add @angular/material`. |
| Componentes | Standalone, sem `NgModule`. Arquivos `nome.ts`, `nome.html`, `nome.css` e `nome.spec.ts`. |
| Detecção de mudança | **Zoneless** (sem `zone.js`), guiada por signals. `OnPush` é o padrão do Angular 22, então não é declarado. |
| Reatividade | `signal()`, `computed()`, `input()`, `output()`; RxJS onde há fluxo no tempo; `toSignal()` e `toObservable()` como ponte. |
| Templates | Controle de fluxo nativo: `@if`, `@for` com `track` e `@empty`, `@switch`. Sem `*ngIf` e `*ngFor`. |
| Testes | **Vitest** pelo builder `@angular/build:unit-test` (`ng test`), com `jsdom`. Sem Karma e Jasmine. |
| HTTP | `provideHttpClient(withFetch(), withInterceptors([...]))` com 4 interceptors funcionais. |

---

## 3. Arquitetura e reaproveitamento do domínio de TypeScript

```
angular/src/app/
├── core/                      infraestrutura e segurança (singleton)
│   ├── config/                InjectionTokens: BFF, Firebase, papel, confirmação
│   ├── guards/                auth, guest, role (CanMatch), unsavedChanges
│   ├── interceptors/          idempotency, correlationAudit, securityError, authToken
│   ├── models/                contratos tipados do BFF, RBAC, risco, auditoria
│   └── services/              Auth, BankingApi, FinanceStore, RiskMonitor, AuditTrail, Theme
├── shared/                    UI reutilizável, sem regra de negócio
│   ├── components/            KpiCard, RiskBadge, TransactionTable, ConfirmActionDialog
│   ├── directives/            [nexoRiskHighlight]
│   └── pipes/                 maskCpf, maskPixKey, brlCurrency
├── features/                  uma pasta por tela, carregada sob demanda
└── testing/                   helpers de teste
```

**Reaproveitamento real.** O `tsconfig.json` do console aponta `@nexo/core/*`, `@nexo/domain/*` e `@nexo/data/*` para `../src/*`, a mesma base da disciplina de TypeScript. O console usa de fato:

- `PixKeyValidator` (`@nexo/domain/entities/pix-operation.entity`): validação de chave PIX no formulário, no pipe de mascaramento e na página de arquitetura. A regra é a mesma do portal e do servidor.
- `PixKeyType` (`@nexo/domain/entities/financial-primitives`): tipos dos contratos.
- `@/core/kernel`: `Either`, `Failure` e tipos avançados, sem dependência de navegador.

`@nexo/data` está mapeado, mas **não é usado**: a camada de dados do portal depende de `localStorage` e do SDK do Firebase do Next. O console tem seu próprio `BankingApiService` sobre `HttpClient`.

---

## 4. Os 16 itens da rubrica

### Competência 1: Base Angular, CLI, data binding e diretivas

| Item | Como foi atendido | Arquivos |
|---|---|---|
| **1.1** Projeto via Angular CLI | `ng new` (CLI 22.3), standalone e zoneless; `ng generate ai-config`; `ng add @angular/material`; build `@angular/build:application`. | `angular.json`, `src/main.ts`, `src/app/app.config.ts` |
| **1.2** Componentes com responsabilidade clara | Cada tela tem `.ts`, `.html`, `.css` e `.spec.ts`. Telas orquestram; componentes de `shared/` só apresentam e emitem eventos. | `features/pix/pix-page.*`, `features/extrato/extrato-page.*` |
| **1.3** Data binding completo | Interpolação `{{ }}`, property `[ ]`, event `( )` em todas as telas; two-way `[(ngModel)]` ligado a signals nos filtros da auditoria e na demo de XSS. | `features/auditoria/auditoria-page.html`, `features/arquitetura/arquitetura-page.html` |
| **1.4** Diretivas e controle de fluxo | `@if`, `@for` com `track` e `@empty`, `@switch`; diretiva de atributo própria `[nexoRiskHighlight]`, com bindings no objeto `host` (sem `@HostBinding`), que reage a um signal de pontuação. | `shared/directives/risk-highlight.directive.ts`, `features/dashboard/dashboard-page.html` |

### Competência 2: Arquitetura modular, serviços e injeção de dependência

| Item | Como foi atendido | Arquivos |
|---|---|---|
| **2.1** Componentes reutilizáveis | `KpiCard`, `RiskBadge`, `TransactionTable` e `ConfirmActionDialog`, com `input()` e `output()`. A mesma tabela serve ao extrato, ao dashboard e à antifraude. | `shared/components/` |
| **2.2** Serviços de negócio | `AuthService` (sessão e papel), `BankingApiService` (BFF tipado), `FinanceStoreService` (estado), `RiskMonitorService` (regras de alerta), `AuditTrailService` (trilha), `ThemeService` e `StatementSearchService`. | `core/services/`, `features/extrato/statement-search.service.ts` |
| **2.3** Injeção de dependência | `inject()` em todo o código (sem injeção por construtor), `providedIn: 'root'` e 5 `InjectionToken`: `NEXO_API_CONFIG`, `FIREBASE_WEB_CONFIG`, `FIREBASE_GATEWAY`, `CONSOLE_ROLE_RESOLVER` e `NAVIGATION_CONFIRM`. Os testes trocam esses tokens por fakes. Comunicação entre componentes por `input()`, `output()` e serviços com signals. | `core/config/` |
| **2.4** Estrutura modular por domínio | `core/` (infraestrutura e segurança), `shared/` (UI), `features/` (uma pasta por tela), domínio vindo de `@nexo/domain`. | `src/app/core`, `src/app/shared`, `src/app/features` |

### Competência 3: Formulários reativos, HttpClient, RxJS e estado

| Item | Como foi atendido | Arquivos |
|---|---|---|
| **3.1** Formulários reativos | `FormBuilder` tipado no `/pix` e no `/login`. Validador síncrono de chave (usa o `PixKeyValidator` do domínio conforme o tipo escolhido), validador de valor (positivo, até 2 casas) e **validador assíncrono** que consulta o limite disponível no BFF depois que a digitação para. Falha fechada: se o limite não pode ser lido, o envio é bloqueado. Mensagem de erro por campo. | `features/pix/pix-validators.ts`, `features/pix/pix-page.html` |
| **3.2** HttpClient tipado e interceptors | `http.get<StatementResponse>()`, `http.get<SystemStatusResponse>()` e `http.post<PixTransferResponse>()` contra o BFF real; 4 interceptors funcionais (seção 5). | `core/services/banking-api.service.ts`, `core/interceptors/` |
| **3.3** RxJS | Busca do extrato com `debounceTime`, `distinctUntilChanged`, `combineLatest` (texto e tipo) e `switchMap` (cancela a busca anterior); `BehaviorSubject` no monitor de risco; `retry` com recuo exponencial e `catchError` no interceptor de erros. | `features/extrato/extrato-page.ts`, `core/services/risk-monitor.service.ts`, `core/interceptors/security-error.interceptor.ts` |
| **3.4** Estado previsível | `FinanceStoreService` e `AuthService` com `signal()` privados e leitura por `computed()`; KPIs derivados com `computed()`. Na troca de usuário, o store limpa dados e trilha local e cancela a carga em andamento. | `core/services/finance-store.service.ts`, `core/services/auth.service.ts` |

### Competência 4: Roteamento, UI responsiva, testes e crítica de IA

| Item | Como foi atendido | Arquivos |
|---|---|---|
| **4.1** Roteamento avançado | `loadComponent` em todas as telas (cada uma é um chunk); rota dinâmica `/extrato/:id` com `withComponentInputBinding()`; `authGuard` (CanActivate e CanActivateChild, guarda `returnUrl`), `guestGuard`, `roleGuard` com `CanMatch` (sem o papel, o chunk da tela nem é baixado) e `unsavedChangesGuard` (CanDeactivate). | `app.routes.ts`, `core/guards/` |
| **4.2** UI responsiva com Material | Material 3 com tema Nexo (preto, branco e `#FF5500`), sidenav que vira gaveta no celular (`BreakpointObserver`), tema claro e escuro, cards, tabelas, formulários e diálogos de confirmação. | `material-theme.scss`, `features/shell/` |
| **4.3** Testes Vitest | 59 testes em 16 arquivos, unitários e de integração (seção 6). | `**/*.spec.ts` |
| **4.4** Documentação e crítica de IA | Este documento, com decisões de arquitetura e análise do uso de IA (seção 8). A página `/arquitetura-angular` mostra o mesmo mapa dentro do console. | `docs/guilhermeribeiro_aplicacoescorporativascomangular_pd.pdf` |

---

## 5. Arquitetura de segurança

### 5.1 Sessão e RBAC decididos no servidor

- O login usa Firebase Auth. Depois dele, o `AuthService` pergunta o papel ao BFF (`GET /api/console/session`). O servidor devolve `admin_banco` para UIDs em `NEXO_ADMIN_UIDS` e `operador_tesouraria` para titulares autorizados; qualquer outra conta recebe **403**, e o console faz `signOut` no Firebase. O papel nunca é decidido pelo cliente.
- Ao recarregar a página, `provideAppInitializer` restaura a sessão e **revalida o papel** antes de qualquer guard rodar.
- `roleGuard` usa `CanMatchFn`: sem o papel, a rota não casa, o código da tela não é baixado e a negativa é registrada na auditoria.
- `returnUrl` só aceita caminhos internos (teste "returnUrl externo é ignorado").

### 5.2 Os 4 interceptors e a ordem da cadeia

A ordem foi escolhida para o comportamento de nova tentativa ficar correto:

1. **`idempotencyInterceptor`**: gera `X-Idempotency-Key` (UUID) só em POST marcado como operação financeira (`HttpContextToken`). Como fica antes do retry, uma nova tentativa reaproveita a mesma chave, e o BFF recusa a duplicata. Um duplo clique não vira dois PIX.
2. **`correlationAuditInterceptor`**: um `X-Correlation-Id` por operação, mede latência e grava método, rota e status final na trilha. O BFF devolve e grava o mesmo id em `audit_logs`, ligando a tela ao registro do servidor.
3. **`securityErrorInterceptor`**: repete **só métodos seguros** (GET) em 0, 429, 502, 503 e 504, respeitando `Retry-After`. Um POST de PIX nunca é reenviado. Traduz 401 (encerra a sessão), 403 (audita) e 429 em mensagens fixas; erro 5xx vira texto genérico, sem stack nem corpo do servidor.
4. **`authTokenInterceptor`**: injeta `Authorization: Bearer` com token novo a cada tentativa e **só para a origem exata do BFF**. A comparação é por `URL.origin`, não por prefixo de texto, então `https://nexo.eximiatech.com.br.evil.com` não recebe o token.

### 5.3 XSS, sanitização e CSP

- Nenhum uso de `bypassSecurityTrust*`. O único `[innerHTML]` está na demo de `/arquitetura-angular`, que mostra o mesmo texto malicioso por interpolação (texto cru) e por `[innerHTML]` (o Angular remove o `onerror`). O teste confirma que o atributo não chega ao DOM.
- Dados sensíveis passam por pipes: `maskCpf` mostra só os dígitos do meio, `maskPixKey` mascara cada tipo de chave.
- **Content-Security-Policy** em produção (`angular/vercel.json`), conferida no domínio publicado:

```
default-src 'self'; script-src 'self';
style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com;
img-src 'self' data:;
connect-src 'self' https://nexo.eximiatech.com.br https://identitytoolkit.googleapis.com https://securetoken.googleapis.com;
frame-src https://nexo-eximiatech.firebaseapp.com;
object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests
```

- `script-src 'self'` sem `unsafe-inline`: para isso, o `inlineCritical` do build foi desligado, porque ele injetava um `<script>` inline. `style-src 'unsafe-inline'` continua necessário porque Angular e Material injetam `<style>` em tempo de execução. Também há `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy` e `Permissions-Policy`.

### 5.4 Limites do console

O console **não substitui** as travas do servidor. Limite diário, horário noturno, idempotência e conferência de titular são aplicados no BFF. A antifraude do console é uma fila de revisão; a tela diz isso ao operador.

---

## 6. Evidências dos testes (Vitest)

Comando `npm test` (`ng test --watch=false`) em 07/12/2026:

```
 Test Files  16 passed (16)
      Tests  59 passed (59)
   Duration  2.17s
```

| Arquivo | Testes | O que cobre |
|---|---|---|
| `core/interceptors/interceptors.spec.ts` | 7 | Bearer só para o BFF (e não para origem parecida); idempotência só em POST financeiro; correlação com status e latência; 401 encerra sessão; 403 e 429 com mensagem fixa e 5xx sem detalhe; 422 mostra a mensagem de negócio; repete GET em 503 e nunca repete POST. Integração com `HttpTestingController`. |
| `core/services/services.spec.ts` | 9 | Reuso do `PixKeyValidator` do domínio; papel vindo do BFF e conta sem papel recusada; demonstração sem token; `BankingApiService` em demonstração não chama o BFF; regras do monitor de risco (madrugada, valor alto, contraparte nova, data inválida, contraparte em branco); KPIs com `computed()`; troca de usuário limpa dados e cancela carga. |
| `features/login/login-page.spec.ts` | 8 | 403 do servidor faz signOut; titular volta ao `returnUrl` interno; senha errada; Modo Demonstração; `returnUrl` externo ignorado; restauração da sessão ao recarregar (revalida papel, 403, sem usuário). |
| `features/pix/pix-validators.spec.ts` | 6 | Chave por tipo, valor, limite assíncrono (dentro, acima por operação e acima do dia, falha fechada, espera a digitação). |
| `core/guards/guards.spec.ts` | 4 | `authGuard` com e sem sessão; `roleGuard` libera, nega e audita; `unsavedChangesGuard` pergunta só com alteração pendente. |
| `shared/pipes/pipes.spec.ts` | 4 | Máscara de CPF, máscara de chave PIX por tipo e por dedução, moeda BRL. |
| `features/shell/shell.spec.ts` | 3 | Badge DEMO e menu sem antifraude para operador; admin real com antifraude; sair leva ao login. |
| `features/antifraude/antifraude-page.spec.ts` | 3 | Fila sinalizada; bloquear com confirmação grava auditoria; cancelar não decide nada. |
| `features/dashboard/dashboard-page.spec.ts` | 3 | KPIs, status do sistema para admin, aviso quando o `roleGuard` negou acesso. |
| `features/extrato/extrato-page.spec.ts` | 3 | Filtro só depois do debounce; `combineLatest` de texto e tipo; busca em descrição, contraparte e categoria. |
| `features/pix/pix-page.spec.ts` | 2 | **Fluxo integrado**: preenche, valida no servidor, confirma, envia com `X-Idempotency-Key` e atualiza o store; chave inválida bloqueia sem chamar o BFF. |
| `features/extrato/extrato-detail-page.spec.ts` | 2 | Comprovante da rota `/extrato/:id`; id inexistente. |
| `features/arquitetura/arquitetura-page.spec.ts` | 2 | 16 itens da rubrica, 4 por competência; `[innerHTML]` sanitizado. |
| `features/auditoria/auditoria-page.spec.ts` | 1 | Filtro por resultado e `correlationId`. |
| `shared/directives/risk-highlight.directive.spec.ts` | 1 | Classe e rótulo conforme a pontuação, reagindo ao signal. |
| `app.spec.ts` | 1 | Componente raiz criado sem `zone.js`. |

Build de produção (`ng build`): bundle inicial de **342 kB brutos, 92 kB transferidos**, com cada tela em um chunk separado.

---

## 7. Decisões de arquitetura e trade-offs

1. **Signals para estado, RxJS para tempo.** Estado de tela e derivações ficam em signals (`computed()` não precisa de `subscribe` nem de `unsubscribe`). RxJS fica onde há tempo e cancelamento: debounce da busca, `switchMap`, retry com recuo. A ponte é `toSignal()` e `toObservable()`.
2. **Papel decidido no servidor.** Um papel guardado só no cliente pode ser alterado no DevTools. O console pergunta ao BFF a cada login e a cada recarga; sem resposta válida, não há sessão.
3. **Retry só em GET.** Repetir um POST de PIX depois de um timeout pode duplicar a transferência se o primeiro pedido tiver chegado. A idempotência protege o servidor, mas o console nem tenta.
4. **Modo Demonstração isolado.** Permite avaliar o console sem conta real. Ele não tem token, não chama o BFF (testado) e aparece com selo DEMO no menu.
5. **`analista_risco` só na demonstração.** Em produção, o BFF hoje só conhece administradores e titulares. Ter analista real exigiria uma terceira lista no servidor; ficou fora do escopo.
6. **`@nexo/data` fora do console.** Ele depende de `localStorage` e do Firebase do Next. Reaproveitar o domínio (regras) foi útil; reaproveitar a camada de dados acoplaria o console ao portal.

---

## 8. Uso de IA: registro e análise crítica (Sinal Amarelo)

### 8.1 Como a IA foi usada

- **Ferramentas:** Claude Code (Anthropic) para planejar, escrever código e testes e revisar segurança; Antigravity (Google) para orquestrar os blocos de trabalho e revisar os relatórios de cada bloco. O `ng generate ai-config` gerou as instruções do Angular 22 (`CLAUDE.md`) e o MCP do Angular CLI, que serviram de referência para o agente.
- **Fluxo:** cada bloco começou com um plano e perguntas. Eu decidi os pontos abertos (ex.: RBAC por lista de UIDs no servidor). O agente implementou, rodou typecheck, testes e build, e entregou um relatório para revisão antes do push.
- **Responsabilidade:** todo o código foi lido, executado e testado antes de ser aceito. As decisões de produto e de segurança foram minhas.

### 8.2 Onde a IA acelerou

- Estrutura inicial do projeto, rotas lazy, os 4 interceptors e os 4 guards, com testes, em uma fração do tempo manual.
- Testes de integração com `HttpTestingController` cobrindo casos de borda que eu provavelmente não teria escrito no prazo (origem parecida com a do BFF, `Retry-After`, POST nunca repetido).
- Tema Material 3 com a identidade do Nexo e a página `/arquitetura-angular`.

### 8.3 O que a IA errou ou sugeriu de forma frágil, e como foi corrigido

| Problema | Como apareceu | Correção |
|---|---|---|
| Import do domínio puxava o Firebase e o PWA para o console | Os arquivos de `src/domain` importavam o barrel `@/core`, que reexporta `firebase-client` e `pwa-manager`. Importar `PixKeyValidator` levaria tudo isso para o bundle do Angular. | Criado `src/core/kernel.ts`, só com o que é puro (`Either`, `Failure`, enums, tipos). O domínio passou a importar o kernel. |
| Sessão real não voltava ao recarregar | A primeira versão restaurava só o Modo Demonstração. Encontrado na revisão do relatório do bloco. | `onAuthStateChanged` no `AuthService` e `provideAppInitializer`, revalidando o papel no BFF antes dos guards. |
| Monitor de risco aceitava dados ruins | Revisão automática de segurança: data inválida não gerava alerta, valor não numérico passava como baixo, contraparte em branco contava como conhecida. | Regras invertidas para falhar fechado, com um teste para cada caso. |
| Trilha de auditoria vazava entre usuários | Revisão de segurança: na mesma aba, o próximo usuário via a trilha local do anterior, e uma resposta atrasada podia preencher a tela errada. | Troca de uid limpa a trilha e cancela a carga em andamento (teste dedicado). |
| `inlineCritical` incompatível com CSP | Ao aplicar `script-src 'self'`, o build gerava um `<script>` inline para CSS crítico. | `inlineCritical` desligado. Testado servindo o build com os mesmos cabeçalhos. |
| Padrão antigo: `OnPush` explícito | Três componentes declaravam `changeDetection: ChangeDetectionStrategy.OnPush`, que já é o padrão do Angular 22 (o próprio `CLAUDE.md` do `ai-config` pede para não declarar). | Removido na revisão final. Os 59 testes continuaram passando. |
| Versão e nome do arquivo no plano | O plano gerado citava Angular 22.2 e outro nome de PDF. | Documentado 22.3, a versão instalada, e usado o nome exato pedido pelo Moodle. |

Padrões antigos que **não** entraram, por instrução explícita no plano e no `CLAUDE.md`: `NgModule`, `*ngIf` e `*ngFor`, `@Input()` e `@Output()` com decorator, `@HostBinding`, injeção por construtor, `zone.js`, Karma e Jasmine. Uma busca no código do console confirma que nenhum deles aparece (os únicos `NgModule` importados são os módulos do próprio Angular Material).

### 8.4 Validações feitas

- Typecheck, 59 testes e build de produção a cada bloco, e de novo na entrega.
- Teste de CSP com o build servido localmente e navegação real (Playwright): o login chama o Firebase sem bloqueio; a única violação registrada é a esperada, na demo de XSS.
- Cabeçalhos de segurança conferidos no domínio publicado.
- Revisões de segurança depois de cada push, com as correções acima.

### 8.5 Limites e o que fica

- O `@defer` não foi usado: as telas já são lazy por rota, e nenhuma tem bloco pesado abaixo da dobra.
- `analista_risco` existe só na demonstração (item 7.5).
- O risco de aceitar código gerado sem entender é real. A defesa adotada foi exigir teste para cada regra de segurança e ler cada mudança antes do push. Os erros da tabela 8.3 só foram encontrados por causa disso.

---

## 9. Como executar

```bash
cd angular
npm ci
npm start           # http://localhost:4200 (Modo Demonstração disponível no login)
npm test            # 59 testes Vitest
npm run build       # build de produção em dist/nexo-console
```
