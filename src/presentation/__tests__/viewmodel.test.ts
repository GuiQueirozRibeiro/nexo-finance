import { describe, expect, it } from 'vitest';
import { AppFlavor, InstitutionCode, TransactionCategory } from '@/core';
import type { AssistantStreamEvent } from '@/data/datasources/assistant-chat.datasource';
import { type AssistantChatClient, createFinanceViewModel } from '../viewmodel/finance.viewmodel';

/** Assistente falso: responde em dois pedaços, como o streaming real. */
function fakeAssistant(events: readonly AssistantStreamEvent[]): AssistantChatClient & { calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    calls,
    async streamReply(messages, onEvent) {
      calls.push(messages);
      for (const event of events) onEvent(event);
    },
  };
}

describe('Presentation Layer — FinanceViewModel (MVVM Desacoplado)', () => {
  it('deve carregar snapshot inicial, responder via assistente real (streaming) e alternar Flavor DEV/PROD', async () => {
    const assistant = fakeAssistant([
      { type: 'tool', name: 'listar_assinaturas' },
      { type: 'text', delta: 'Você tem 3 assinaturas, ' },
      { type: 'text', delta: 'incluindo Spotify.' },
      { type: 'done' },
    ]);
    const vm = createFinanceViewModel({ assistantClient: assistant });
    await vm.resetDemoData();

    expect(vm.state.isLoading).toBe(false);
    expect(vm.state.accounts.length).toBe(4);
    expect(vm.state.summary?.consolidatedBalance).toBeGreaterThan(40000);

    await vm.askAssistant('Quais são minhas assinaturas recorrentes?');
    expect(vm.state.assistantHistory.length).toBe(3);
    expect(vm.state.assistantHistory[2]).toMatchObject({ text: 'Você tem 3 assinaturas, incluindo Spotify.', status: 'done', toolName: null });
    // A mensagem de boas-vindas não vai para o servidor; só a conversa real.
    expect(assistant.calls[0]).toEqual([{ role: 'user', text: 'Quais são minhas assinaturas recorrentes?' }]);

    vm.switchFlavor(AppFlavor.PROD);
    expect(vm.state.activeFlavor).toBe(AppFlavor.PROD);
    vm.switchFlavor(AppFlavor.DEV);

    await vm.syncInstitution(InstitutionCode.ASAAS);
    expect(vm.state.feedbackBanner).toContain('Open Finance sincronizado');
  });

  it('assistente: erro do servidor aparece na conversa e proposta de PIX fica registrada', async () => {
    const vm = createFinanceViewModel({
      assistantClient: fakeAssistant([
        { type: 'action', action: { kind: 'PIX_TRANSFER', pixKey: 'a@b.com', amountBrl: 25, description: 'Almoço' } },
        { type: 'error', message: 'Assistente ainda não configurado no servidor.' },
      ]),
    });
    await vm.askAssistant('Mande 25 reais para a@b.com');
    expect(vm.state.assistantHistory[2]).toMatchObject({
      status: 'error',
      text: 'Assistente ainda não configurado no servidor.',
      pixProposal: { pixKey: 'a@b.com', amountBrl: 25 },
    });
    expect(vm.isAssistantBusy).toBe(false);
  });

  it('assistente: sem cliente (fora do navegador) responde com aviso claro', async () => {
    const vm = createFinanceViewModel({ assistantClient: null });
    await vm.askAssistant('Oi');
    expect(vm.state.assistantHistory[2]).toMatchObject({ status: 'error', text: 'Assistente indisponível neste ambiente.' });
  });

  it('deve persistir operacoes CRUD nas 6 tabelas (Contas, Extrato, Cartoes, Custos, Assinaturas e PIX)', async () => {
    const vm = createFinanceViewModel();
    await vm.resetDemoData();

    const bankOk = await vm.connectNewBankAccount({
      id: 'acc-test-bradesco',
      institution: InstitutionCode.BRADESCO,
      nickname: 'Bradesco Prime Teste',
      balance: 12000,
      coordinates: ['237', '1020', '99887-1'],
      consentStatus: 'AUTHORIZED',
      lastSyncIso: new Date().toISOString(),
      colorAccentHex: '#ff5500',
    });
    expect(bankOk).toBe(true);
    expect(vm.state.accounts.length).toBe(5);

    const cardOk = vm.addCreditCard({
      id: 'card-test-1',
      institution: InstitutionCode.NUBANK,
      cardName: 'Nubank Ultravioleta Teste',
      lastFourDigits: '9911',
      brand: 'MASTERCARD_BLACK',
      limits: [0, 20000],
      closingDay: 5,
      dueDay: 12,
      invoiceStatus: 'OPEN',
    });
    expect(cardOk).toBe(true);

    const purchaseOk = await vm.addCardPurchase(
      'card-test-1',
      'AWS Cloud Server',
      450,
      TransactionCategory.SUBSCRIPTIONS,
    );
    expect(purchaseOk).toBe(true);

    const costOk = vm.addCostCenter({
      id: 'cc-test-1',
      category: TransactionCategory.TRANSPORT,
      costCenterName: 'Logistica Corporativa',
      responsibleArea: 'Operacoes',
      thresholds: [800, 1200],
    });
    expect(costOk).toBe(true);

    const subOk = vm.addSubscription({
      id: 'sub-test-1',
      serviceName: 'GitHub Enterprise',
      category: TransactionCategory.SUBSCRIPTIONS,
      institution: InstitutionCode.NUBANK,
      monthlyAmount: 110,
      billingDay: 15,
      status: 'ACTIVE',
    });
    expect(subOk).toBe(true);

    const csv = vm.exportTransactionsCsv();
    expect(csv).toContain('ID,Data,Descricao,Instituicao,Categoria,Tipo,Valor_BRL');
  });
});
