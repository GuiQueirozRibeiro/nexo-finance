/**
 * Dados fictícios do Modo Demonstração. Nenhum valor aqui chega ao BFF.
 */
import type {
  BalanceResponse,
  StatementResponse,
  SystemStatusResponse,
  TransferLimitsResponse,
} from '../models/banking';

export const DEMO_BALANCE: BalanceResponse = { balance: 48_250.37, provider: 'DEMO' };

export const DEMO_LIMITS: TransferLimitsResponse = {
  perTransferBrl: 5_000,
  dailyBrl: 20_000,
  spentTodayBrl: 3_480,
};

export const DEMO_STATEMENT: StatementResponse = {
  updatedAtIso: '2026-12-07T12:00:00.000Z',
  accounts: [
    {
      id: 'demo-acc-1',
      nickname: 'Conta Operacional',
      institutionName: 'Nexo (Asaas)',
      balance: 48_250.37,
      consentStatus: 'AUTHORIZED',
      lastSyncIso: '2026-12-07T11:58:00.000Z',
    },
    {
      id: 'demo-acc-2',
      nickname: 'Reserva de Caixa',
      institutionName: 'Banco do Brasil',
      balance: 125_000,
      consentStatus: 'AUTHORIZED',
      lastSyncIso: '2026-12-07T09:10:00.000Z',
    },
  ],
  transactions: [
    { id: 'demo-tx-1', title: 'PIX recebido', merchantName: 'Cliente Alfa Ltda', amount: 12_500, type: 'INCOME', categoryLabel: 'Receitas', dateIso: '2026-12-07T10:15:00.000Z' },
    { id: 'demo-tx-2', title: 'PIX enviado', merchantName: 'Fornecedor Beta', amount: -3_480, type: 'PIX_TRANSFER', categoryLabel: 'Fornecedores', dateIso: '2026-12-07T09:40:00.000Z' },
    { id: 'demo-tx-3', title: 'Boleto pago', merchantName: 'Energia Distribuidora', amount: -1_920.55, type: 'EXPENSE', categoryLabel: 'Utilidades', dateIso: '2026-12-06T16:05:00.000Z' },
    { id: 'demo-tx-4', title: 'PIX enviado', merchantName: 'Conta desconhecida', amount: -9_800, type: 'PIX_TRANSFER', categoryLabel: 'Transferências', dateIso: '2026-12-06T05:31:00.000Z' },
    { id: 'demo-tx-5', title: 'PIX recebido', merchantName: 'Cliente Gama SA', amount: 4_300, type: 'INCOME', categoryLabel: 'Receitas', dateIso: '2026-12-05T14:22:00.000Z' },
  ],
};

export const DEMO_SYSTEM_STATUS: SystemStatusResponse = {
  generatedAtIso: '2026-12-07T12:00:00.000Z',
  asaas: { configured: true, environment: 'SANDBOX', balanceBrl: 48_250.37, error: null },
  limits: { period: 'DAY', perOperationBrl: 5_000, dailyBrl: 20_000, spentTodayBrl: 3_480 },
  configuration: { assistantName: 'Nexo IA', firebaseAdmin: true, resendKey: true },
};
