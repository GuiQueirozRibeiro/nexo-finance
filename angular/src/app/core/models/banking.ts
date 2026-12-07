/**
 * Contratos HTTP do BFF (`app/api/**` do Next). Espelham as respostas reais.
 * Os tipos de domínio (chave PIX, transação) vêm de `@nexo/domain`.
 */
import type { PixKeyType } from '@nexo/domain/entities/financial-primitives';

export interface BalanceResponse {
  readonly balance: number;
  readonly provider: 'ASAAS_API' | 'DEMO';
}

export interface TransferLimitsResponse {
  readonly perTransferBrl: number;
  readonly dailyBrl: number;
  /** `null` quando o BFF não conseguiu ler o total do dia (saídas bloqueadas). */
  readonly spentTodayBrl: number | null;
}

export interface PixTransferInput {
  readonly amount: number;
  readonly pixKey: string;
  readonly pixKeyType: PixKeyType;
  readonly description: string;
}

export interface PixTransferResponse {
  readonly transferId: string;
  readonly status: string;
  readonly endToEndId: string | null;
  readonly receiptUrl: string | null;
  readonly provider: 'ASAAS_API' | 'DEMO';
}

export interface StatementAccount {
  readonly id: string;
  readonly nickname: string;
  readonly institutionName: string;
  readonly balance: number;
  readonly consentStatus: string;
  readonly lastSyncIso: string;
}

export type StatementTransactionType = 'INCOME' | 'EXPENSE' | 'PIX_TRANSFER';

export interface StatementTransaction {
  readonly id: string;
  readonly title: string;
  readonly merchantName: string;
  readonly amount: number;
  readonly type: StatementTransactionType;
  readonly categoryLabel: string;
  readonly dateIso: string;
}

export interface StatementResponse {
  readonly accounts: readonly StatementAccount[];
  readonly transactions: readonly StatementTransaction[];
  readonly updatedAtIso: string;
}

/** Subconjunto de `AdminSystemStatusResponse` usado pelo console. */
export interface SystemStatusResponse {
  readonly generatedAtIso: string;
  readonly asaas: {
    readonly configured: boolean;
    readonly environment: 'PRODUCTION' | 'SANDBOX' | null;
    readonly balanceBrl: number | null;
    readonly error: string | null;
  };
  readonly limits: {
    readonly period: 'DAY' | 'NIGHT';
    readonly perOperationBrl: number;
    readonly dailyBrl: number;
    readonly spentTodayBrl: number | null;
  };
  readonly configuration: Readonly<Record<string, string | boolean>>;
}
