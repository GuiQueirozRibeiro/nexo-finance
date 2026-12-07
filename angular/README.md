# Nexo Console (Angular 22)

Console corporativo e de segurança bancária do Nexo Finance. Projeto da disciplina
Aplicações Corporativas com Angular, dentro do repositório `nexo-finance`.

- Angular 22.3: standalone, zoneless (sem zone.js), Signals, controle de fluxo `@if`/`@for`, Vitest.
- Angular Material 3 com o tema Nexo (preto, branco e laranja #FF5500).
- Reaproveita o domínio do portal Next por aliases: `@nexo/core/*`, `@nexo/domain/*`, `@nexo/data/*`.
  Importe arquivos específicos, nunca os barrels (`src/core/index.ts` puxa código de navegador).
- Consome o BFF `https://nexo.eximiatech.com.br` (CORS já libera `console.nexo.eximiatech.com.br` e `localhost:4200`).

## Comandos

```bash
npm install
npm start          # http://localhost:4200
npm test           # Vitest, uma execução
npm run build      # dist/nexo-console/browser
```

## Estrutura

- `src/app/core/config`: `NEXO_API_CONFIG`, `NAVIGATION_CONFIRM`, `FIREBASE_WEB_CONFIG` (InjectionToken).
- `src/app/core/services`: `AuthService` (Firebase e Modo Demonstração com RBAC), `AuditTrailService`,
  `BankingApiService`, `RiskMonitorService` (RxJS), `FinanceStoreService` (Signals).
- `src/app/core/guards`: `authGuard`, `roleGuard` (CanMatch), `unsavedChangesGuard`.
- `src/app/core/interceptors`: idempotência, correlação e auditoria, erros de segurança, token.
- `src/app/shared`: pipes de máscara e moeda, diretiva `[nexoRiskHighlight]`, `KpiCard`, `RiskBadge`, `ConfirmActionDialog`, `TransactionTable`.
- `src/app/features`: uma pasta por tela, com `.ts`, `.html`, `.css` e `.spec.ts`.
- `src/app/testing`: helpers de teste (fora do build da aplicação).

## Rotas

| Rota | Proteção | Conteúdo |
|---|---|---|
| `/login` | `guestGuard` | Login Firebase (papel validado no BFF) e Modo Demonstração |
| `/dashboard` | `authGuard` | KPIs, limites, alertas, status do sistema (admin) |
| `/pix` | `authGuard`, `unsavedChangesGuard` | Transferência com validação de domínio, limite no BFF e idempotência |
| `/extrato`, `/extrato/:id` | `authGuard` | Busca reativa e comprovante |
| `/antifraude` | `roleGuard` (admin_banco, analista_risco) | Fila de risco com aprovar e bloquear |
| `/auditoria` | `authGuard` | Trilha com `X-Correlation-Id` |
| `/arquitetura-angular` | `authGuard` | Mapa dos 16 itens da rubrica |

## Deploy (Vercel)

Projeto com `Root Directory = angular` e a opção "Include files outside the Root Directory in
the Build Step" ligada (por causa dos aliases `../src`). O `vercel.json` usa
`scripts/vercel-build.mjs`, que injeta as variáveis `NEXT_PUBLIC_FIREBASE_*` no build.
Sem elas, o console sobe só com o Modo Demonstração.
