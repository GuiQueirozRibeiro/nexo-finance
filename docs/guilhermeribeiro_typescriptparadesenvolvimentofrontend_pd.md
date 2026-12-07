# Projeto de Disciplina — TypeScript para Desenvolvimento Front-end

**Aluno:** Guilherme Queiroz Ribeiro  
**Professor:** Kennedy Carvalho  
**Disciplina:** TypeScript para Desenvolvimento Front-end [26E4_2]  
**Data de Entrega:** 19/11/2026  
**Deploy em Produção (Vercel / Exímia Tech):** [https://nexo.eximiatech.com.br](https://nexo.eximiatech.com.br)  
**Repositório GitHub:** [https://github.com/GuiQueirozRibeiro/nexo-finance](https://github.com/GuiQueirozRibeiro/nexo-finance)  

---

## 1. Visão Geral, Domínio do Projeto e Justificativa da Escolha

O **Nexo Finance** (desenvolvido sob a chancela da Exímia Tech) é uma plataforma de controle financeiro inteligente e conta digital que unifica o ecossistema do **Open Finance Brasil**, inteligência de análise de gastos e categorização de despesas, emissão de cobranças com **QR Code PIX e transferências bancárias reais via Asaas**.

A escolha de um **sistema bancário/financeiro** como domínio para este projeto foi deliberada: aplicações que lidam com patrimônio e dinheiro real exigem tolerância zero a falhas em tempo de execução. No ecossistema JavaScript tradicional, a coerção implícita de tipos (como `"1000" + 250` resultando em `"1000250"`), valores nulos não tratados que geram `NaN` em cálculos de taxas e a mutação descontrolada de propriedades em objetos compartilhados representam riscos inaceitáveis. A tipagem estática e o sistema de tipos avançado do **TypeScript** fornecem garantias matemáticas em tempo de compilação (*compile-time safety*), assegurando previsibilidade, consistência de contratos e prevenção de bugs antes de qualquer linha de código atingir o ambiente de produção.

A base estrutural do projeto herda as decisões de engenharia consolidadas no projeto de referência **`App_Nasa`**, adotando **Clean Architecture (3 camadas + Core)**, **Princípios SOLID**, **MVVM** e alternância de ambientes (*Flavors* `DEV` e `PROD`). Todo o núcleo de negócios e contratos de dados nas camadas `core/`, `domain/` e `data/` foi implementado em TypeScript puro, completamente desacoplado de navegadores, DOM ou bibliotecas de UI, permitindo seu reaproveitamento direto em aplicações mobile com React Native/Expo e em módulos corporativos futuros.

---

## 2. Arquitetura em Camadas e Princípios SOLID (Além do Escopo da Aula)

O projeto organiza suas responsabilidades em camadas concêntricas e estritas, onde o fluxo de dependência aponta sempre de fora para dentro:

```
┌────────────────────────────────────────────────────────────────────────┐
│  Presentation Layer (MVVM: React 19 + Next.js App Router + ViewModel)  │
│  └─ src/presentation/ (Telas, Componentes Visuais e FinanceViewModel)  │
├────────────────────────────────────────────────────────────────────────┤
│  Data Layer (Modelos de Dados, Mapeamento Defensivo e Integrações)     │
│  └─ src/data/ (TransactionModel, BankAccountModel, Repositories, DS)   │
├────────────────────────────────────────────────────────────────────────┤
│  Domain Layer (Entidades OOP, Contratos e Regras de Negócio Puras)     │
│  └─ src/domain/ (BankAccount, Transaction, UseCases, Repositories Int) │
├────────────────────────────────────────────────────────────────────────┤
│  Core Layer (Infraestrutura Compartilhada Agnóstica de Framework)      │
│  └─ src/core/ (Either, Failure, Types Avançados, Enums, FlavorConfig)  │
└────────────────────────────────────────────────────────────────────────┘
```

### Detalhamento das Camadas
- **`src/core/` (Camada Core):** Base compartilhada agnóstica. Implementa a mônada funcional `Either<Left, Right>` (`Left` representando falha e `Right` sucesso), a hierarquia orientada a objetos de falhas (`Failure`, `ValidationFailure`, `OpenFinanceFailure`, `PixGatewayFailure`), o contrato genérico `IUseCase<SuccessType, Params>`, tipos avançados (*Mapped Types*, *Conditional Types*, *Type Guards* e checagem de exaustividade com `assertNever`), utilitários de ambiente `FlavorConfig` (`AppFlavor.DEV` vs `AppFlavor.PROD`), gerenciamento de tema `ThemeManager` e clientes agnósticos.
- **`src/domain/` (Camada Domain):** Regras de negócio puras em TypeScript estrito. Contém entidades orientadas a objetos com encapsulamento de estado (`BankAccount`, `Transaction`), validadores de domínio (`PixKeyValidator`, `PierreFinancialEngine`), tuplas financeiras imutáveis, interfaces segregadas de repositório (`ITransactionRepository`, `IOpenFinanceRepository`, `IPixGatewayRepository`) e os 7 *UseCases* isolados da aplicação.
- **`src/data/` (Camada Data):** Implementação concreta dos contratos de domínio. Define os modelos `TransactionModel` e `BankAccountModel` (estendendo as entidades de domínio com métodos de desserialização segura `fromUnknown`, serialização `toJson` e imutabilidade com `copyWith`), fontes de dados locais com sincronização em nuvem e adaptadores de integração com gateway bancário.
- **`src/presentation/` (Camada Presentation MVVM):** Controlador `FinanceViewModel` implementado em TypeScript puro (gerenciando o ciclo de vida do estado financeiro via mônadas `Either`) e interface visual construída com React 19 e Next.js App Router.
- **`src/legacy/` (Módulo de Refatoração e Evolução):** Documenta a migração de um algoritmo legado de conciliação financeira em JavaScript puro para uma classe TypeScript segura (`RefactoredReconciliationService`), eliminando falhas de coerção e `NaN`.

### Aplicação dos Princípios SOLID
1. **S — Single Responsibility Principle (Responsabilidade Única):** Cada *UseCase* executa estritamente uma única operação de negócio (`CreatePixChargeUseCase`, `ExecutePixTransferUseCase`, `SearchTransactionsUseCase`, `SyncOpenFinanceInstitutionUseCase`), mantendo coesão máxima.
2. **O — Open/Closed Principle (Aberto/Fechado):** A classe base abstrata `Failure` é aberta para extensão (permitindo derivar `ValidationFailure`, `OpenFinanceFailure` e `PixGatewayFailure` com códigos e severidades específicos) sem que o contrato consumido pelos *UseCases* precise ser alterado.
3. **L — Liskov Substitution Principle (Substituição de Liskov):** As subclasses de falha podem substituir `Failure` em qualquer consumidor da mônada `Either`. Da mesma forma, os modelos de dados da camada `data/` (`TransactionModel extends Transaction`, `BankAccountModel extends BankAccount`) substituem perfeitamente as entidades de domínio sem violar invariantes ou comportamentos esperados.
4. **I — Interface Segregation Principle (Segregação de Interface):** Interfaces específicas e enxutas (`ITransactionRepository`, `IOpenFinanceRepository`, `IPixGatewayRepository` e `IUseCase<SuccessType, Params>`), evitando que qualquer consumidor dependa de métodos que não utiliza.
5. **D — Dependency Inversion Principle (Inversão de Dependência):** As camadas de domínio e apresentação dependem exclusivamente de interfaces abstratas, nunca de implementações concretas. Isso possibilita alternar em tempo real entre o ambiente simulado (`AppFlavor.DEV`) e a API bancária real (`AppFlavor.PROD`) sem alterar uma única linha das regras de negócio.

---

## 3. Contratos de Dados, Validação e Carga Segura de Informações

Em uma aplicação financeira, dados provenientes de APIs externas, armazenamento local ou entradas de formulários não podem ser aceitos sem inspeção rigorosa. O projeto implementa um pipeline defensivo de entrada e validação estruturado em 4 etapas:

1. **Eliminação do `any` e Recepção Defensiva como `unknown`:** A regra `@typescript-eslint/no-explicit-any: "error"` está ativa em todo o projeto. Nenhuma carga de dados assume um tipo prévio; qualquer carga externa ou desserialização de string é tratada como `unknown`.
2. **Parsing Defensivo com `safeJsonParse`:** Em vez de utilizar o `JSON.parse` nativo (que lança exceções não tipadas e retorna `any`), foi construída a função utilitária `safeJsonParse(raw: string): Either<Failure, unknown>`, garantindo que falhas de sintaxe sejam capturadas de forma previsível.
3. **Estreitamento Estrutural com *Custom Type Guards* (`fromUnknown`):** Os métodos de fábrica `TransactionModel.fromUnknown(raw: unknown)` e `BankAccountModel.fromUnknown(raw: unknown)` utilizam predicados de tipo customizados (`isPlainRecord`, `hasStringField`, `hasNumberField`) para verificar passo a passo a existência e o tipo exato de cada atributo antes da instanciação:
   ```typescript
   if (!isPlainRecord(raw) || !hasStringField(raw, 'id') || !hasNumberField(raw, 'amount')) {
     return Either.left(new ValidationFailure('INVALID_STRUCTURE', 'Payload corrompido ou incompleto'));
   }
   ```
4. **Validação de Invariantes de Negócio e Mônada `Either`:** Após a validação estrutural, a entidade `Transaction` valida regras de domínio em `validateProps(props)` (garantindo que montantes sejam estritamente positivos e que formatos de chaves PIX correspondam ao tipo informado via `PixKeyValidator`). O retorno em `Either<Failure, T>` substitui o disparo de `throw`, permitindo que os consumidores tratem o fluxo com pattern matching funcional através do método `.fold(onLeft, onRight)`.

---

## 4. Guia Rápido dos Arquivos Principais para Avaliação

Para facilitar a navegação do professor pelo repositório sem a necessidade de inspecionar manualmente todos os arquivos da árvore, a tabela abaixo mapeia os principais conceitos do TypeScript implementados e os arquivos de referência:

| Conceito / Recurso TypeScript | Arquivo no Repositório | O que observar |
|---|---|---|
| **Mônada Funcional e Generics Puros** | `src/core/either/either.ts` | Classes funcionais genéricas `Either<L, R>`, `Left<L, R>` e `Right<L, R>`, com método `fold<B>()` e preservação total de tipos. |
| **Classes, Herança e Modificadores** | `src/core/errors/failures.ts` | Classe abstrata `Failure`, modificadores `private`, `protected`, `public`, `readonly`, `override` e contador estático `_totalOccurrences`. |
| **Tipos Avançados, Mapped e Conditional** | `src/core/types/advanced-types.ts` | *Mapped Types* (`DeepReadonly<T>`, `EntityPatch<T>`), *Conditional Types* (`FlavorGatewayContract<F>`), `keyof`, `typeof` e `assertNever(x: never): never`. |
| **Enums e Constantes Tipadas** | `src/core/enums/enums.ts` | `enum AppFlavor`, `enum TransactionCategory`, `enum InstitutionCode` e metadados imutáveis com `typeof`. |
| **Encapsulamento Estrito e Mutação Segura** | `src/domain/entities/bank-account.entity.ts` | Atributos privados `_balance` e `_consentStatus`, com métodos de negócio `credit()` e `debit()` que validam consentimento ativo. |
| **Sobrecarga de Funções e Operador Rest** | `src/domain/entities/transaction.entity.ts` | Assinaturas sobrecarregadas de `lookupTransaction`, operador rest `calculateNetBalance(...items)` e validação estática `validateProps`. |
| **Uniões Discriminadas e Tuplas Imutáveis** | `src/domain/entities/financial-primitives.ts` | União discriminada `PaymentMethodDetail` processada por `describePaymentMethod`, e tuplas imutáveis `BankCoordinatesTuple` e `BudgetThresholdTuple`. |
| **Interfaces de Contrato e Interseções (`&`)** | `src/domain/repositories/repositories.ts` | Interseção de tipos em `DomainRecordMetadata = IdentifiableContract & AuditableContract` e segregação de interfaces. |
| **Contrato Genérico de Casos de Uso** | `src/core/usecase/usecase.ts` | Interface genérica `IUseCase<SuccessType, Params>` e classe `NoParams` com construtor privado. |
| **Parsing Seguro de Dados (`unknown`)** | `src/data/models/transaction.model.ts` | `TransactionModel extends Transaction`, método `fromUnknown(raw: unknown)` com *Type Guards* e `copyWith` com operador *spread*. |
| **Evolução e Refatoração (JS → TS)** | `src/legacy/legacy-reconciliation.ts` | Comparativo prático de algoritmo legado em JS contendo bugs de coerção refatorado para TypeScript estrito. |
| **Configuração Estrita do Compilador** | `tsconfig.json` e `tsconfig.build.core.json` | Flags de compilação estritas (`strict`, `noImplicitAny`, `strictNullChecks`, `noImplicitOverride`) e geração de *Source Maps* (`.js.map`). |

---

## 5. Mapeamento Exaustivo das 4 Competências e 16 Itens da Rubrica Oficial

### Competência 1: Tipagem Estática, Inferência, Primitivos, Uniões e Literais
| Item da Rubrica | Status | Onde está demonstrado no código | Como foi implementado |
|---|:---:|---|---|
| **1.1** Tipos primitivos, uniões (`\|`) e literais conforme regras de negócio | **Demonstrou** | `src/domain/entities/financial-primitives.ts` | `TransactionType = 'INCOME' \| 'EXPENSE' \| 'PIX_TRANSFER'`, `PixKeyType = 'CPF' \| 'EMAIL' \| 'PHONE' \| 'RANDOM'`, `FailureSeverity = 'LOW' \| 'MEDIUM' \| 'HIGH'`. |
| **1.2** Uso apropriado de inferência vs. declarações explícitas | **Demonstrou** | `src/domain/entities/transaction.entity.ts`, `src/core/enums/enums.ts` | Tipagem explícita obrigatória em todas as assinaturas públicas, retornos de métodos e interfaces; inferência adotada em constantes imutáveis (`as const`) e acumuladores internos de `reduce`/`filter`. |
| **1.3** Objetos tipados e funções com parâmetros e retornos coerentes | **Demonstrou** | `src/domain/entities/transaction.entity.ts`, `src/domain/usecases/usecases.ts` | Validação de propriedades com `validateProps(props): Either<Failure, Transaction>`, contrato de função `FinancialFeeRule = (amount: number) => number` e métodos com retornos fortemente tipados. |
| **1.4** Combinação de uniões, literais, inferência e funções tipadas | **Demonstrou** | `src/domain/entities/financial-insight.entity.ts`, `src/core/config/flavor-config.ts` | União discriminada `PaymentMethodDetail` estreitada automaticamente por `kind`, classificação de orçamento no `PierreFinancialEngine` e alternância estrita entre perfis `DEV`/`PROD`. |

### Competência 2: Interfaces, Classes OOP, Tuplas e Spread/Rest
| Item da Rubrica | Status | Onde está demonstrado no código | Como foi implementado |
|---|:---:|---|---|
| **2.1** Interfaces coerentes com os contratos exigidos pelo domínio | **Demonstrou** | `src/domain/repositories/repositories.ts`, `src/core/usecase/usecase.ts` | `ITransactionRepository`, `IOpenFinanceRepository`, `IPixGatewayRepository`, `IUseCase<SuccessType, Params>`. |
| **2.2** Arrays, tuplas e operadores spread/rest (`...`) | **Demonstrou** | `src/domain/entities/financial-primitives.ts`, `src/data/models/transaction.model.ts` | Tuplas posicionais imutáveis: `BankCoordinatesTuple = readonly [bankCode: string, branchNumber: string, accountWithDigit: string]`, `BudgetThresholdTuple` e `PixQrPayloadTuple`; operador rest em `calculateNetBalance(...items)` e spread no `copyWith`. |
| **2.3** Classes com encapsulamento, visibilidade e membros estáticos | **Demonstrou** | `src/domain/entities/bank-account.entity.ts`, `src/core/errors/failures.ts` | Atributos `private _balance`, `private _consentStatus`, `protected readonly _rawAmount`, modificador `override` em subclasses, construtores privados em `NoParams`/`FlavorConfig` e membros `static`. |
| **2.4** Articulação entre interfaces, uniões/interseções (`&`), funções e classes | **Demonstrou** | `src/domain/repositories/repositories.ts`, `src/core/either/either.ts` | Interseção de tipos em `DomainRecordMetadata = IdentifiableContract & AuditableContract`, tipo de função de alta ordem `FoldCallback<Input, Output>` e herança de classes com `TransactionModel extends Transaction`. |

### Competência 3: Generics, `unknown` vs `any`, `keyof`/`typeof`, Mapped/Conditional Types e Exaustividade
| Item da Rubrica | Status | Onde está demonstrado no código | Como foi implementado |
|---|:---:|---|---|
| **3.1** Controle de `any` e tratamento seguro de `unknown` | **Demonstrou** | `src/core/types/advanced-types.ts`, `src/data/models/transaction.model.ts` | Regra ESLint `@typescript-eslint/no-explicit-any: "error"`, utilitário `safeJsonParse` e método `fromUnknown(raw: unknown)` validando campos via *Type Guards* antes da atribuição. |
| **3.2** Operadores `keyof`, `typeof` e asserções de tipo seguras | **Demonstrou** | `src/core/types/advanced-types.ts`, `src/core/enums/enums.ts` | Função genérica `getPropertyByKey<T extends object, K extends keyof T>(target: T, key: K): T[K]`, `pickObjectKeys`, e extração de tipo de metadados com `typeof CATEGORY_METADATA`. |
| **3.3** Generics reutilizáveis reduzindo duplicação de código | **Demonstrou** | `src/core/either/either.ts`, `src/core/usecase/usecase.ts` | Classes genéricas `Either<L, R>`, interface `IUseCase<SuccessType, Params>` e método genérico `FlavorConfig.getProfileFor<F extends AppFlavor>(flavor: F)`. |
| **3.4** Mapped Types, Conditional Types e validação de exaustividade (`never`) | **Demonstrou** | `src/core/types/advanced-types.ts`, `src/core/config/flavor-config.ts` | *Mapped Types* (`DeepReadonly<T>`, `EntityPatch<T>`, `FieldValidationMap<T>`), *Conditional Types* (`FlavorGatewayContract<F>`, `UnwrapEitherSuccess<T>`) e função de exaustividade `assertNever(value: never): never` em blocos `default` de switches. |

### Competência 4: Configuração de Ambiente, Compilação, Source Maps, Enums, Refatoração e Avaliação de IA
| Item da Rubrica | Status | Onde está demonstrado no código | Como foi implementado |
|---|:---:|---|---|
| **4.1** Configuração do `tsconfig.json` e funcionamento do compilador | **Demonstrou** | `tsconfig.json`, `tsconfig.build.core.json` | Flags estritas ativas: `strict`, `noImplicitAny`, `strictNullChecks`, `noImplicitOverride`, `noFallthroughCasesInSwitch`; script `npm run build:core` executando o compilador `tsc`. |
| **4.2** Dependências de tipos (`@types/*`) e uso de Source Maps | **Demonstrou** | `package.json`, `tsconfig.build.core.json` | Gestão de pacotes `@types/node`, `@types/react`, `@types/react-dom`; emissão configurada com `"sourceMap": true` e `"declarationMap": true`, gerando `.js.map` e `.d.ts.map` em `dist-core/`. |
| **4.3** Recursos modernos de ECMAScript (`ES2022`) e enums pertinentes | **Demonstrou** | `src/core/enums/enums.ts`, `tsconfig.json` | `target: "ES2022"`, `moduleResolution: "bundler"`, e uso de `enum AppFlavor`, `enum TransactionCategory` e `enum InstitutionCode` com cobertura completa de casos. |
| **4.4** Evidências de refatoração (JS → TS) e análise técnica de sugestões de IA | **Demonstrou** | `src/legacy/legacy-reconciliation.ts`, Tabela da Seção 7 | Documentação e teste unitário da migração de script JS legado com falhas para TS estrito, com registro transparente e análise crítica das soluções de IA. |

---

## 6. Evolução e Refatoração: Caso Real de Migração (JavaScript → TypeScript)

O arquivo `src/legacy/legacy-reconciliation.ts` documenta a refatoração completa de uma rotina real de conciliação financeira originalmente escrita em JavaScript não tipado para a classe `RefactoredReconciliationService`:

1. **Falha de Coerção de Strings:** No código legado em JS, quando `item.amount` era fornecido acidentalmente como string (`"250.50"`), a expressão `saldoAcumulado += item.amount` realizava uma concatenação de strings em vez de adição numérica (`"1000" + "250.50" = "1000250.50"`). Na versão refatorada em TypeScript, o método validador `RefactoredReconciliationService.numeroValido(valor: unknown, campo: string)` rejeita coerções implícitas e assegura em tempo de compilação que apenas valores do tipo primitivo `number` participem de cálculos matemáticos.
2. **Propagação Silenciosa de `NaN`:** A verificação `item.feeOverridePercent !== null` do JavaScript legado permitia a passagem inadvertida de valores `undefined`, resultando na multiplicação `amount * undefined` e propagando `NaN` para o saldo final. A refatoração emprega o estreitamento estrito `typeof item.feeOverridePercent === 'number'`.
3. **Casos Não Tratados em Switches:** A inclusão de novas modalidades financeiras (como `'OPEN_FINANCE_DIRECT'`) passava despercebida no código legado, caindo silenciosamente sem processamento. Na versão TypeScript, a função `resolveTierFeeRate(tier: SettlementTier)` utiliza a checagem exaustiva `assertNever(tier)` no bloco `default`, fazendo o compilador acusar erro se um novo valor de união for adicionado sem o respectivo tratamento.

---

## 7. Registro e Avaliação Crítica do Uso de Inteligência Artificial

Em consonância com as orientações do docente, o uso de Inteligência Artificial foi empregado como acelerador de produtividade na montagem de esqueletos visuais (layouts da interface) e no suporte técnico inicial à integração com serviços externos (como o SDK do Pluggy para Open Finance e a sincronização com Firebase). 

A concepção da arquitetura, os contratos de tipos, as regras de negócio e a segregação de camadas foram baseadas em projetos e estudos arquiteturais anteriores desenvolvidos pelo aluno (como o `App_Nasa`). Todas as sugestões geradas por ferramentas de IA foram submetidas a uma criteriosa avaliação técnica, rejeitando padrões frágeis ou complexidades artificiais:

| Cenário Analisado | Sugestão Inicial da IA | Problema Técnico Identificado | Decisão Crítica Adotada pelo Aluno |
|---|---|---|---|
| **Carga de Dados JSON** | `JSON.parse(raw) as TransactionModel[]` | O uso de asserção direta (`as`) oculta dados corrompidos ou maliciosos em tempo de execução e não instancia os métodos da classe. | **Rejeitada:** Construído utilitário `safeJsonParse` retornando `Either<Failure, unknown>`, validado campo a campo por métodos de fábrica `fromUnknown` com *Custom Type Guards*. |
| **Modelagem de Entidades** | Modelar `BankAccount` como uma interface simples com `balance: number` mutável | Permitiria a alteração direta e descontrolada do saldo em qualquer ponto da View, sem validar se o consentimento do Open Finance estava ativo ou revogado. | **Rejeitada:** Criada classe orientada a objetos com atributos encapsulados `private _balance` e `private _consentStatus`, restringindo mutações a métodos de domínio `credit()` e `debit()`. |
| **Flags do Compilador** | Manter a flag `"erasableSyntaxOnly": true` do template inicial | A flag proibia o uso de construções robustas da linguagem, como `enum` e modificadores de acesso no construtor (`private readonly`). | **Rejeitada:** Configurado `tsconfig.json` e `tsconfig.build.core.json` com tipagem estrita completa (`strict: true`, `noImplicitOverride: true`) e suporte pleno a enums e membros privados. |
| **Tipos Condicionais** | Implementar tipos condicionais recursivos de múltiplos níveis para mapear rotas HTTP | Introduziria alta complexidade cognitiva e lentidão na checagem de tipos sem nenhum benefício prático para as regras de negócio financeiras. | **Rejeitada:** Restringido o uso de tipos condicionais a estruturas claras e diretamente aplicáveis ao domínio, como `FlavorGatewayContract<F>` e `UnwrapEitherSuccess<T>`. |

---

## 8. Procedimentos de Verificação, Compilação e Testes

O projeto conta com automações no `package.json` para validação imediata de todos os requisitos acadêmicos e técnicos:

```bash
# 1. Instalação das dependências e tipagens externas (@types/*)
npm install

# 2. Checagem estática de tipos em modo estrito (sem emissão de arquivos)
npm run typecheck

# 3. Compilação das camadas core, domain, data e legacy com emissão de Source Maps (.js.map)
npm run build:core

# 4. Execução do linter com verificação da proibição de 'any'
npm run lint

# 5. Execução da suíte completa de testes automatizados no Vitest
npm test

# 6. Geração do relatório acadêmico oficial formatado em PDF
npm run generate:pdf

# 7. Execução do servidor de desenvolvimento local
npm run dev
```
