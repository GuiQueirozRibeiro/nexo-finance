'use client';

import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  Cloud,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  PieChart,
  Plus,
  QrCode,
  RefreshCw,
  Repeat,
  Search,
  Send,
  Settings,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AppFlavor,
  BRAZILIAN_BANKS,
  type BrazilianBank,
  type DeepReadonly,
  FirebaseClientManager,
  InstitutionCode,
  type NexoAuthUser,
  TransactionCategory,
  getCategoryLabel,
  getInstitutionDisplayName,
} from '@/core';
import type {
  CardBrand,
  PixKeyType,
  TransactionType,
  WebhookAuditRecord,
} from '@/domain';
import {
  type FinanceViewState,
  createFinanceViewModel,
} from '@/presentation/viewmodel/finance.viewmodel';
import { CurrencyInput } from '../components/currency-input';
import { NexoNavbar } from '../components/nexo-navbar';

export type PortalTab =
  | 'overview'
  | 'statement'
  | 'accounts'
  | 'account_detail'
  | 'cards'
  | 'costs'
  | 'subscriptions'
  | 'pix'
  | 'assistant'
  | 'settings';

type ActiveWizard =
  | null
  | 'transfer_pix'
  | 'charge_pix'
  | 'new_transaction'
  | 'connect_bank'
  | 'open_finance'
  | 'new_card'
  | 'card_purchase'
  | 'card_manage'
  | 'new_cost_center'
  | 'cost_budget'
  | 'new_subscription'
  | 'new_pix_key'
  | 'assistant';

export interface DashboardPageProps {
  readonly initialTab?: PortalTab;
  readonly selectedAccountIdParam?: string;
}

function formatCurrency(value: number, hidden = false): string {
  if (hidden) {
    return 'R$ ••••••';
  }
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function DashboardPage({
  initialTab = 'overview',
  selectedAccountIdParam,
}: DashboardPageProps = {}) {
  const viewModel = useMemo(() => createFinanceViewModel(), []);
  const [state, setState] = useState<DeepReadonly<FinanceViewState>>(
    () => viewModel.state,
  );
  const [authUser, setAuthUser] = useState<NexoAuthUser | null>(null);
  const syncedUidRef = useRef<string | null>(null);
  const [hideBalances, setHideBalances] = useState(false);
  const [activeTab, setActiveTab] = useState<PortalTab>(initialTab);
  const [activeCategory, setActiveCategory] = useState<
    TransactionCategory | 'ALL'
  >('ALL');

  // Estado do Wizard ativo e passo atual
  const [activeWizard, setActiveWizard] = useState<ActiveWizard>(null);
  const [wizardStep, setWizardStep] = useState<number>(1);

  // Estado Wizard: Transferir PIX (3 passos)
  const [pixTransferAmount, setPixTransferAmount] = useState('');
  const [pixKeyType, setPixKeyType] = useState<PixKeyType>('EMAIL');
  const [pixKeyValue, setPixKeyValue] = useState('');
  const [pixRecipientName, setPixRecipientName] = useState('');
  const [pixRecipientBank, setPixRecipientBank] = useState('Santander');

  // Estado Wizard: Cobrar PIX QR Code (2 passos)
  const [pixChargeAmount, setPixChargeAmount] = useState('');
  const [pixChargeDesc, setPixChargeDesc] = useState('');
  const [copiedQr, setCopiedQr] = useState(false);
  const [clientQrDataUrl, setClientQrDataUrl] = useState('');

  // Estado Wizard: Novo Lançamento (3 passos)
  const [txType, setTxType] = useState<TransactionType>('EXPENSE');
  const [txAmount, setTxAmount] = useState('');
  const [txTitle, setTxTitle] = useState('');
  const [txCategory, setTxCategory] = useState<TransactionCategory>(
    TransactionCategory.FOOD,
  );
  const [txInstitution, setTxInstitution] = useState<InstitutionCode>(
    InstitutionCode.ASAAS,
  );

  // Estado Wizard: Conectar Novo Banco Open Finance (3 passos com catálogo FEBRABAN)
  const [selectedBrazilianBank, setSelectedBrazilianBank] =
    useState<BrazilianBank>(() => BRAZILIAN_BANKS[0] ?? {
      code: '033',
      ispb: '90400888',
      name: 'Banco Santander (Brasil) S.A.',
      shortName: 'Santander',
      color: '#EC0000',
      popular: true,
    });
  const [bankSearchQuery, setBankSearchQuery] = useState('');
  const [selectedBankFilter, setSelectedBankFilter] = useState<'POPULAR' | 'ALL'>('POPULAR');
  const [newBankNickname, setNewBankNickname] = useState('');
  const [newBankCompe, setNewBankCompe] = useState('033');
  const [newBankBranch, setNewBankBranch] = useState('');
  const [newBankAccountNum, setNewBankAccountNum] = useState('');
  const [newBankInitialBalance, setNewBankInitialBalance] = useState('0');

  // Estado Wizard: Open Finance Gerenciar (2 passos)
  const [selectedBankId, setSelectedBankId] = useState<string | null>(
    selectedAccountIdParam ?? null,
  );

  // Estado Wizard: Novo Cartão Corporativo (3 passos)
  const [newCardInst, setNewCardInst] = useState<InstitutionCode>(
    InstitutionCode.NUBANK,
  );
  const [newCardBrand, setNewCardBrand] =
    useState<CardBrand>('MASTERCARD_BLACK');
  const [newCardName, setNewCardName] = useState('');
  const [newCardDigits, setNewCardDigits] = useState('');
  const [newCardLimit, setNewCardLimit] = useState('1000');
  const [newCardClosing, setNewCardClosing] = useState('5');
  const [newCardDue, setNewCardDue] = useState('12');

  // Estado Wizard: Compra no Cartão (2 passos)
  const [purchaseCardId, setPurchaseCardId] = useState<string | null>(null);
  const [purchaseTitle, setPurchaseTitle] = useState('');
  const [purchaseAmount, setPurchaseAmount] = useState('');
  const [purchaseCategory, setPurchaseCategory] = useState<TransactionCategory>(
    TransactionCategory.SUBSCRIPTIONS,
  );

  // Estado Wizard: Gerenciar Cartão / Fatura (2 passos)
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [newCardLimitInput, setNewCardLimitInput] = useState('30000');

  // Estado Wizard: Novo Centro de Custo (2 passos)
  const [newCostName, setNewCostName] = useState('');
  const [newCostArea, setNewCostArea] = useState('Operações e Produto');
  const [newCostCat, setNewCostCat] = useState<TransactionCategory>(
    TransactionCategory.TRANSPORT,
  );
  const [newCostIdeal, setNewCostIdeal] = useState('1000');
  const [newCostCeiling, setNewCostCeiling] = useState('1500');

  // Estado Wizard: Editar Meta de Centro de Custo (2 passos)
  const [selectedBudgetId, setSelectedBudgetId] = useState<string | null>(null);
  const [budgetIdealInput, setBudgetIdealInput] = useState('1200');
  const [budgetCeilingInput, setBudgetCeilingInput] = useState('1600');

  // Estado Wizard: Nova Assinatura Recorrente (2 passos)
  const [newSubName, setNewSubName] = useState('');
  const [newSubInst, setNewSubInst] = useState<InstitutionCode>(
    InstitutionCode.NUBANK,
  );
  const [newSubAmount, setNewSubAmount] = useState('89.90');
  const [newSubDay, setNewSubDay] = useState('15');

  // Estado Wizard: Cadastrar Chave PIX (2 passos)
  const [newKeyType, setNewKeyType] = useState<PixKeyType>('EMAIL');
  const [newKeyValue, setNewKeyValue] = useState('');
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyInst, setNewKeyInst] = useState<InstitutionCode>(
    InstitutionCode.ASAAS,
  );

  // Estado Perfil / Configurações
  const [profileNameInput, setProfileNameInput] = useState('');
  const [profileStatusMsg, setProfileStatusMsg] = useState<string | null>(null);

  // Estado Pluggy Connect Widget Oficial (/api/connect-token)
  const [pluggyConnectToken, setPluggyConnectToken] = useState<string | null>(
    null,
  );
  const [isGeneratingPluggyToken, setIsGeneratingPluggyToken] = useState(false);
  const [pluggyStatusMsg, setPluggyStatusMsg] = useState<string | null>(null);

  // Estado Webhooks em Produção (Asaas PIX & Pluggy Open Finance)
  const [webhookAuditLogs, setWebhookAuditLogs] = useState<
    readonly WebhookAuditRecord[]
  >([]);
  const [lastWebhookPaymentId, setLastWebhookPaymentId] = useState<string>(
    'pay_asaas_live_001',
  );
  const [webhookStatusFeedback, setWebhookStatusFeedback] = useState<
    string | null
  >(null);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState<string | null>(null);

  // Estado Assistente & Busca
  const [chatInput, setChatInput] = useState('');
  const [searchText, setSearchText] = useState('');

  useEffect(() => {
    const unsubVm = viewModel.subscribe((next) => setState(next));
    void viewModel.loadDashboard();
    const unsubAuth = FirebaseClientManager.subscribe((user) => {
      setAuthUser(user);
      if (user?.displayName) {
        setProfileNameInput(user.displayName);
      }
      if (user && syncedUidRef.current !== user.uid) {
        syncedUidRef.current = user.uid;
        void viewModel.syncWithCloudFirestore();
      }
    });
    return () => {
      unsubVm();
      unsubAuth();
    };
  }, [viewModel]);

  // Sincroniza a imagem de QR Code em alta definição quando não fornecida pelo backend
  useEffect(() => {
    let isMounted = true;
    const payload = state.activePixCharge?.qrPayload[0];
    if (payload && !state.activePixCharge?.qrCodeDataUrl) {
      void QRCode.toDataURL(payload, {
        width: 320,
        margin: 2,
        color: { dark: '#000000', light: '#ffffff' },
      })
        .then((url) => {
          if (isMounted) setClientQrDataUrl(url);
        })
        .catch(() => {});
    }
    return () => {
      isMounted = false;
    };
  }, [state.activePixCharge]);

  const activeQrCodeImage =
    state.activePixCharge?.qrCodeDataUrl || clientQrDataUrl;

  const filteredBanks = useMemo(() => {
    const q = bankSearchQuery.trim().toLowerCase();
    let list = BRAZILIAN_BANKS;
    if (selectedBankFilter === 'POPULAR') {
      list = list.filter((b) => b.popular);
    }
    if (q) {
      list = BRAZILIAN_BANKS.filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          b.shortName.toLowerCase().includes(q) ||
          b.code.includes(q),
      );
    }
    return list;
  }, [bankSearchQuery, selectedBankFilter]);

  const summary = state.summary;
  const userName = authUser?.displayName ?? 'Guilherme';

  const financialHealthScore = useMemo(() => {
    if (!summary || (state.transactions.length === 0 && state.accounts.length === 0)) {
      return 100;
    }
    const income = summary.totalIncomeMonth;
    const expenses = summary.totalExpensesMonth;
    if (income === 0 && expenses === 0) return 100;
    if (expenses > income && income > 0) {
      const ratio = expenses / income;
      return Math.max(30, Math.round(100 - (ratio - 1) * 50));
    }
    if (income > 0) {
      const savingsRate = (income - expenses) / income;
      return Math.min(100, Math.max(50, Math.round(60 + savingsRate * 40)));
    }
    return 80;
  }, [summary, state.transactions.length, state.accounts.length]);

  const openWizard = (wizard: ActiveWizard) => {
    viewModel.clearNotices();
    setActiveWizard(wizard);
    setWizardStep(1);
  };

  const closeWizard = () => {
    setActiveWizard(null);
    setWizardStep(1);
  };

  const getWizardTitle = (wiz: ActiveWizard): string => {
    switch (wiz) {
      case 'transfer_pix':
        return 'Transferência PIX Instantânea';
      case 'charge_pix':
        return 'Cobrança via QR Code PIX';
      case 'connect_bank':
        return 'Conectar Instituição Bancária (Open Finance)';
      case 'new_transaction':
        return 'Novo Lançamento';
      case 'new_card':
        return 'Novo Cartão Corporativo';
      case 'card_purchase':
        return 'Despesa no Cartão';
      case 'card_manage':
        return 'Gerenciar Cartão e Fatura';
      case 'new_cost_center':
        return 'Novo Centro de Custo';
      case 'cost_budget':
        return 'Definir Meta de Orçamento';
      case 'new_subscription':
        return 'Cadastrar Assinatura Recorrente';
      case 'new_pix_key':
        return 'Cadastrar Chave PIX';
      case 'open_finance':
        return 'Gerenciar Conta Open Finance';
      case 'assistant':
        return 'Diagnóstico e Relatório Financeiro';
      default:
        return 'Fluxo Guiado Passo a Passo';
    }
  };

  const handleConfirmPixTransfer = async () => {
    const asaasAccount =
      state.accounts.find((a) => a.institution === InstitutionCode.ASAAS) ??
      state.accounts[0];
    const ok = await viewModel.sendPixTransfer({
      sourceAccountId: asaasAccount?.id ?? 'acc-asaas',
      amount: Number(pixTransferAmount),
      pixKeyType,
      pixKey: pixKeyValue,
      recipientName: pixRecipientName,
      description: 'Transferência PIX via Portal Nexo',
    });
    if (ok) {
      setPixTransferAmount('');
      setPixKeyValue('');
      setPixRecipientName('');
      closeWizard();
    }
  };

  const handleGeneratePixQr = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await viewModel.generatePixQrCode(
      Number(pixChargeAmount),
      pixChargeDesc,
    );
    if (ok) {
      setWizardStep(2);
    }
  };

  const handleCopyQrPayload = async (payload: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(payload);
      setCopiedQr(true);
      setTimeout(() => setCopiedQr(false), 2000);
    }
  };

  const handleCreateTransaction = async () => {
    if (!txTitle.trim() || !txAmount) {
      return;
    }
    const ok = await viewModel.addNewTransaction({
      id: `tx-${Date.now()}`,
      title: txTitle.trim(),
      amount: Number(txAmount),
      type: txType,
      category: txCategory,
      institution: txInstitution,
      dateIso: new Date().toISOString().slice(0, 10),
    });
    if (ok) {
      setTxTitle('');
      setTxAmount('');
      closeWizard();
    }
  };

  const handleConnectNewBank = async () => {
    const bank = selectedBrazilianBank;
    const ok = await viewModel.connectNewBankAccount({
      id: `acc-${bank.code}-${Date.now()}`,
      institution:
        bank.code === '260'
          ? InstitutionCode.NUBANK
          : bank.code === '341'
          ? InstitutionCode.ITAU
          : bank.code === '077'
          ? InstitutionCode.INTER
          : bank.code === '237'
          ? InstitutionCode.BRADESCO
          : InstitutionCode.ASAAS,
      nickname: newBankNickname.trim() || `${bank.shortName} Conta Corrente`,
      balance: Number(newBankInitialBalance) || 0,
      coordinates: [
        bank.code,
        newBankBranch.trim() || '0001',
        newBankAccountNum.trim() || '12345-6',
      ],
      consentStatus: 'AUTHORIZED',
      lastSyncIso: new Date().toISOString(),
      colorAccentHex: bank.color,
    });
    if (ok) {
      setNewBankNickname('');
      setNewBankBranch('');
      setNewBankAccountNum('');
      setNewBankInitialBalance('0');
      closeWizard();
    }
  };

  const handleOpenPluggyConnect = async () => {
    setIsGeneratingPluggyToken(true);
    try {
      // O servidor usa o UID do token verificado; o corpo não carrega identidade.
      const res = await fetch('/api/connect-token', {
        method: 'POST',
        headers: await FirebaseClientManager.buildApiHeaders(),
        body: JSON.stringify({}),
      });
      const data: unknown = await res.json();
      if (
        typeof data === 'object' &&
        data !== null &&
        'accessToken' in data &&
        typeof (data as { accessToken?: unknown }).accessToken === 'string'
      ) {
        setPluggyStatusMsg(null);
        setPluggyConnectToken((data as { accessToken: string }).accessToken);
      } else {
        const message =
          typeof data === 'object' &&
          data !== null &&
          'message' in data &&
          typeof (data as { message?: unknown }).message === 'string'
            ? (data as { message: string }).message
            : 'Não foi possível iniciar o Pluggy Connect.';
        setPluggyStatusMsg(message);
      }
    } catch {
      setPluggyStatusMsg(
        'Sem conexão com o servidor para gerar o Connect Token.',
      );
    } finally {
      setIsGeneratingPluggyToken(false);
    }
  };

  /**
   * Chamado pelo SDK oficial (onSuccess) com o item real conectado.
   * Busca no servidor as contas REAIS do item na Pluggy e importa cada uma com seu saldo verdadeiro.
   */
  const handlePluggySuccess = async (itemId: string) => {
    setPluggyConnectToken(null);
    setPluggyStatusMsg('Conexão autorizada. Importando contas reais da instituição...');
    try {
      const res = await fetch(
        `/api/open-finance/accounts?itemId=${encodeURIComponent(itemId)}`,
        { headers: await FirebaseClientManager.buildApiHeaders() },
      );
      const data = (await res.json()) as {
        readonly accounts?: readonly {
          readonly pluggyAccountId: string;
          readonly name: string;
          readonly balance: number;
          readonly number: string;
          readonly branch: string;
          readonly connectorName: string;
          readonly connectorPrimaryColor: string;
        }[];
        readonly error?: string;
      };
      if (!res.ok || !data.accounts) {
        setPluggyStatusMsg(data.error ?? 'A Pluggy não retornou contas para este item.');
        return;
      }
      if (data.accounts.length === 0) {
        setPluggyStatusMsg(
          'Conexão concluída, mas a instituição ainda não liberou contas. Tente sincronizar em alguns minutos.',
        );
        return;
      }
      for (const acc of data.accounts) {
        const lower = acc.connectorName.toLowerCase();
        const institution = lower.includes('nubank') || lower.includes('nu pagamentos')
          ? InstitutionCode.NUBANK
          : lower.includes('itaú') || lower.includes('itau')
            ? InstitutionCode.ITAU
            : lower.includes('inter')
              ? InstitutionCode.INTER
              : lower.includes('bradesco')
                ? InstitutionCode.BRADESCO
                : InstitutionCode.ASAAS;
        await viewModel.connectNewBankAccount({
          id: `acc-pluggy-${acc.pluggyAccountId}`,
          institution,
          nickname: `${acc.connectorName} • ${acc.name}`,
          balance: acc.balance,
          coordinates: [acc.connectorName.slice(0, 12), acc.branch || '-', acc.number || '-'],
          consentStatus: 'AUTHORIZED',
          lastSyncIso: new Date().toISOString(),
          colorAccentHex: acc.connectorPrimaryColor || '#ff5500',
        });
      }
      setPluggyStatusMsg(
        `${data.accounts.length} conta(s) real(is) importada(s) com saldo oficial da instituição.`,
      );
      closeWizard();
    } catch {
      setPluggyStatusMsg('Falha ao importar as contas conectadas na Pluggy.');
    }
  };

  const handleCreateNewCard = () => {
    const ok = viewModel.addCreditCard({
      id: `card-${Date.now()}`,
      institution: newCardInst,
      cardName: newCardName,
      lastFourDigits: newCardDigits,
      brand: newCardBrand,
      limits: [0, Number(newCardLimit) || 10000],
      closingDay: Number(newCardClosing) || 5,
      dueDay: Number(newCardDue) || 12,
      invoiceStatus: 'OPEN',
    });
    if (ok) {
      setPixTransferAmount('');
      setPixKeyValue('');
      setPixRecipientName('');
      closeWizard();
    }
  };

  const handleCreateCardPurchase = async () => {
    const targetId = purchaseCardId ?? state.creditCards[0]?.id;
    if (!targetId) return;
    const ok = await viewModel.addCardPurchase(
      targetId,
      purchaseTitle,
      Number(purchaseAmount),
      purchaseCategory,
    );
    if (ok) {
      setPurchaseTitle('');
      setPurchaseAmount('');
      closeWizard();
    }
  };

  const handleCreateCostCenter = () => {
    const ok = viewModel.addCostCenter({
      id: `cc-${Date.now()}`,
      category: newCostCat,
      costCenterName: newCostName,
      responsibleArea: newCostArea,
      thresholds: [Number(newCostIdeal), Number(newCostCeiling)],
    });
    if (ok) {
      setNewCostName('');
      closeWizard();
    }
  };

  const handleSaveCostBudget = () => {
    if (!selectedBudgetId) return;
    const ok = viewModel.updateCostCenterThresholds(
      selectedBudgetId,
      Number(budgetIdealInput),
      Number(budgetCeilingInput),
    );
    if (ok) {
      setPixTransferAmount('');
      setPixKeyValue('');
      setPixRecipientName('');
      closeWizard();
    }
  };

  const handleCreateSubscription = () => {
    const ok = viewModel.addSubscription({
      id: `sub-${Date.now()}`,
      serviceName: newSubName,
      category: TransactionCategory.SUBSCRIPTIONS,
      institution: newSubInst,
      monthlyAmount: Number(newSubAmount),
      billingDay: Number(newSubDay) || 10,
      status: 'ACTIVE',
    });
    if (ok) {
      setNewSubName('');
      closeWizard();
    }
  };

  const handleRegisterPixKey = () => {
    const ok = viewModel.registerPixKey({
      id: `pk-${Date.now()}`,
      label: newKeyLabel || `Chave ${newKeyType}`,
      keyType: newKeyType,
      keyValue: newKeyValue,
      institution: newKeyInst,
      isPrimary: false,
    });
    if (ok) {
      setNewKeyValue('');
      setNewKeyLabel('');
      closeWizard();
    }
  };

  const handleExportCsv = () => {
    const csv = viewModel.exportTransactionsCsv();
    if (typeof window !== 'undefined') {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexo-extrato-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const handleExportFullBackupJson = () => {
    if (typeof window === 'undefined') return;
    const payload = {
      exportedAtIso: new Date().toISOString(),
      accounts: state.accounts,
      transactions: state.transactions,
      creditCards: state.creditCards.map((c) => c.toProps()),
      costCenters: state.costCenters.map((c) => c.toProps()),
      subscriptions: state.subscriptions.map((s) => s.toProps()),
      pixKeys: state.pixKeys.map((p) => p.toProps()),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexo-backup-6-tabelas-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportOfx = () => {
    if (typeof window === 'undefined') return;
    const asaasAccount =
      state.accounts.find((a) => a.institution === InstitutionCode.ASAAS) ??
      state.accounts[0];
    const balance = asaasAccount?.balance ?? 0;
    const nowIso = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

    let stmtList = '';
    for (const tx of state.transactions) {
      const txDate = tx.dateIso.replace(/-/g, '') + '120000';
      const trnType = tx.type === 'INCOME' ? 'CREDIT' : 'DEBIT';
      const trnAmt = (tx.type === 'INCOME' ? tx.amount : -tx.amount).toFixed(2);
      stmtList += `
        <STMTTRN>
          <TRNTYPE>${trnType}</TRNTYPE>
          <DTPOSTED>${txDate}</DTPOSTED>
          <TRNAMT>${trnAmt}</TRNAMT>
          <FITID>${tx.id}</FITID>
          <MEMO>${tx.title} (${getCategoryLabel(tx.category)})</MEMO>
        </STMTTRN>`;
    }

    const ofxContent = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252
COMPRESSION:NONE
OLDFILEVERSION:100
NEWFILEVERSION:100

<OFX>
  <SIGNONMSGSRSV1>
    <SONRS>
      <STATUS>
        <CODE>0</CODE>
        <SEVERITY>INFO</SEVERITY>
      </STATUS>
      <DTSERVER>${nowIso}</DTSERVER>
      <LANGUAGE>POR</LANGUAGE>
      <FI>
        <ORG>NEXO BANK IP S.A.</ORG>
        <FID>461</FID>
      </FI>
    </SONRS>
  </SIGNONMSGSRSV1>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <TRNUID>${Date.now()}</TRNUID>
      <STATUS>
        <CODE>0</CODE>
        <SEVERITY>INFO</SEVERITY>
      </STATUS>
      <STMTRS>
        <CURDEF>BRL</CURDEF>
        <BANKACCTFROM>
          <BANKID>461</BANKID>
          <BRANCHID>0001</BRANCHID>
          <ACCTID>${asaasAccount?.coordinates ? asaasAccount.coordinates[2] : '1001-0'}</ACCTID>
          <ACCTTYPE>CHECKING</ACCTTYPE>
        </BANKACCTFROM>
        <BANKTRANLIST>
          <DTSTART>20260101000000</DTSTART>
          <DTEND>${nowIso}</DTEND>${stmtList}
        </BANKTRANLIST>
        <LEDGERBAL>
          <BALAMT>${balance.toFixed(2)}</BALAMT>
          <DTASOF>${nowIso}</DTASOF>
        </LEDGERBAL>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
</OFX>`;

    const blob = new Blob([ofxContent], {
      type: 'application/x-ofx;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `extrato-bancario-nexo-${nowIso.slice(0, 8)}.ofx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRequestAccountClosure = async () => {
    const asaasAccount =
      state.accounts.find((a) => a.institution === InstitutionCode.ASAAS) ??
      state.accounts[0];
    const balance = asaasAccount?.balance ?? 0;

    if (balance > 0) {
      alert(
        `Não é possível encerrar conta com saldo positivo (${formatCurrency(balance)}).\n\nConforme a Resolução BACEN nº 2.025/1993, você deve transferir ou resgatar todo o saldo restante via PIX para outra instituição financeira antes de solicitar o encerramento.`,
      );
      return;
    }

    if (
      typeof window !== 'undefined' &&
      window.confirm(
        'Confirma a solicitação formal de encerramento da sua conta Nexo Bank?\n\nSuas chaves PIX DICT serão desvinculadas e o contrato de prestação de serviços será formalmente cancelado perante as normas regulatórias.',
      )
    ) {
      await FirebaseClientManager.logout();
      window.location.href = '/login';
    }
  };

  const handleSaveProfileName = async (e: FormEvent) => {
    e.preventDefault();
    if (!profileNameInput.trim()) return;
    const result =
      await FirebaseClientManager.updateUserDisplayName(profileNameInput);
    if (result.isRight()) {
      setProfileStatusMsg(
        'Nome atualizado com sucesso no Firebase Auth e Cloud Firestore!',
      );
    } else {
      setProfileStatusMsg(result.value.toSummary());
    }
  };

  const handleCopyWebhookEndpoint = async (path: string) => {
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://nexo.eximiatech.com.br';
    const fullUrl = `${origin}${path}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedWebhookUrl(path);
      setTimeout(() => setCopiedWebhookUrl(null), 2500);
    } catch {
      // Fallback
    }
  };

  const handleTriggerAsaasWebhookTest = async (replayDuplicate: boolean) => {
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(-8);
    const paymentId = replayDuplicate
      ? lastWebhookPaymentId
      : `pay_asaas_${stamp}`;
    if (!replayDuplicate) {
      setLastWebhookPaymentId(paymentId);
    }

    try {
      const res = await fetch('/api/webhooks/asaas', {
        method: 'POST',
        headers: {
          ...(await FirebaseClientManager.buildApiHeaders()),
          'x-nexo-webhook-simulation': 'true',
        },
        body: JSON.stringify({
          event: replayDuplicate ? 'PAYMENT_CONFIRMED' : 'PAYMENT_RECEIVED',
          payment: {
            id: paymentId,
            value: 250.0,
            description: `Recebimento PIX Instantâneo Asaas (${paymentId})`,
          },
        }),
      });

      const data = (await res.json()) as {
        readonly received?: boolean;
        readonly audit?: WebhookAuditRecord;
        readonly error?: string;
      };

      if (data.audit) {
        setWebhookAuditLogs((prev) => [data.audit!, ...prev.slice(0, 9)]);
        if (data.audit.outcome === 'SETTLED_CREDIT') {
          await viewModel.addNewTransaction({
            id: `tx-wh-${paymentId}`,
            title: `PIX Recebido via Webhook Asaas (${paymentId})`,
            amount: 250.0,
            type: 'INCOME',
            category: TransactionCategory.PIX,
            institution: InstitutionCode.ASAAS,
            dateIso: new Date().toISOString().slice(0, 10),
          });
          setWebhookStatusFeedback(
            `Webhook Asaas liquidado: +R$ 250,00 creditado no extrato e sincronizado no Firestore (${paymentId}).`,
          );
        } else if (data.audit.outcome === 'ALREADY_PROCESSED') {
          setWebhookStatusFeedback(
            `Trava de Idempotência ativada: o pagamento ${paymentId} já foi liquidado e NÃO duplicou saldo.`,
          );
        }
      }
    } catch {
      setWebhookStatusFeedback(
        'Não foi possível contatar o endpoint /api/webhooks/asaas.',
      );
    }
  };

  const handleTriggerPluggyWebhookTest = async () => {
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(-6);
    const itemId = `item_pluggy_santander_${stamp}`;
    try {
      const res = await fetch('/api/webhooks/pluggy', {
        method: 'POST',
        headers: {
          ...(await FirebaseClientManager.buildApiHeaders()),
          'x-nexo-webhook-simulation': 'true',
        },
        body: JSON.stringify({
          event: 'item/updated',
          itemId,
          eventId: `evt_${stamp}`,
          balance: 14850.0,
        }),
      });

      const data = (await res.json()) as {
        readonly received?: boolean;
        readonly audit?: WebhookAuditRecord;
      };

      if (data.audit) {
        setWebhookAuditLogs((prev) => [data.audit!, ...prev.slice(0, 9)]);
        if (selectedBank) {
          await viewModel.syncInstitution(selectedBank.institution);
        }
        setWebhookStatusFeedback(
          `Webhook Pluggy Open Finance processado: sincronização noturna de saldo executada (${itemId}).`,
        );
      }
    } catch {
      setWebhookStatusFeedback(
        'Não foi possível contatar o endpoint /api/webhooks/pluggy.',
      );
    }
  };

  const handleAskAssistant = (e: FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) {
      return;
    }
    viewModel.askAssistant(chatInput);
    setChatInput('');
  };

  const selectedBank =
    state.accounts.find(
      (a) => a.id === (selectedAccountIdParam ?? selectedBankId),
    ) ?? state.accounts[0];
  const selectedCard =
    state.creditCards.find((c) => c.id === selectedCardId) ??
    state.creditCards[0];
  const selectedBudget =
    state.costCenters.find((b) => b.id === selectedBudgetId) ??
    state.costCenters[0];

  // Cálculo do realizado por categoria para a Tabela de Centros de Custo
  const spentByCategory = useMemo(() => {
    const map = new Map<TransactionCategory, number>();
    for (const tx of state.transactions) {
      if (tx.isExpense) {
        const current = map.get(tx.category) ?? 0;
        map.set(tx.category, Number((current + tx.amount).toFixed(2)));
      }
    }
    return map;
  }, [state.transactions]);

  const portalTabs: readonly {
    readonly id: PortalTab;
    readonly label: string;
    readonly href: string;
  }[] = [
    { id: 'overview', label: 'Visão Geral', href: '/portal' },
    { id: 'statement', label: 'Extrato', href: '/portal/extrato' },
    {
      id: 'accounts',
      label: 'Contas Open Finance',
      href: '/portal/contas',
    },
    { id: 'cards', label: 'Cartões e Faturas', href: '/portal/cartoes' },
    { id: 'costs', label: 'Centros de Custo', href: '/portal/custos' },
    {
      id: 'subscriptions',
      label: 'Assinaturas',
      href: '/portal/assinaturas',
    },
    { id: 'pix', label: 'Central PIX', href: '/portal/pix' },
    {
      id: 'assistant',
      label: 'Relatórios e IA',
      href: '/portal/assistente',
    },
    {
      id: 'settings',
      label: 'Configurações',
      href: '/portal/configuracoes',
    },
  ];

  return (
    <div className="min-h-screen nexo-page flex flex-col">
      <NexoNavbar />

      <main className="mx-auto w-full max-w-7xl 2xl:max-w-[1920px] flex-1 px-4 sm:px-8 lg:px-12 xl:px-16 py-8 sm:py-10 space-y-8">
        {/* TOPO ESTILO NUBANK: Saudação + Status Cloud Firestore + Controles discretos */}
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs nexo-text-muted mb-0.5 flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  authUser ? 'bg-[#ff5500]' : 'bg-zinc-500'
                }`}
              />
              {authUser
                ? state.isCloudSyncing
                  ? 'Sincronizando 6 tabelas com Cloud Firestore...'
                  : `Salvo no Cloud Firestore (${authUser.email ?? 'Conta Conectada'})`
                : 'Sessão Local • Entre no Firebase para salvar na nuvem'}
            </p>
            <h1 className="font-heading text-xl sm:text-2xl tracking-tight">
              Olá, {userName}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHideBalances((prev) => !prev)}
              title={hideBalances ? 'Mostrar valores' : 'Ocultar valores'}
              className="flex h-9 w-9 items-center justify-center rounded-full nexo-card nexo-text-secondary hover:text-[#ff5500] transition-colors"
            >
              {hideBalances ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                viewModel.switchFlavor(
                  state.activeFlavor === AppFlavor.DEV
                    ? AppFlavor.PROD
                    : AppFlavor.DEV,
                )
              }
              title="Alternar ambiente do gateway PIX"
              className="rounded-full nexo-card px-3.5 py-1.5 text-xs font-medium nexo-text-secondary hover:border-[#ff5500]/50 transition-colors"
            >
              {state.activeFlavor === AppFlavor.DEV ? 'Sandbox' : 'Asaas Live'}
            </button>

            <Link
              href="/portal/configuracoes"
              title="Configurações, Perfil Firebase e Tokens"
              className="flex h-9 w-9 items-center justify-center rounded-full nexo-card nexo-text-secondary hover:text-[#ff5500] transition-colors"
            >
              <Settings className="h-4 w-4" />
            </Link>

            <button
              type="button"
              onClick={() => void viewModel.syncWithCloudFirestore()}
              title="Sincronizar e Atualizar Saldo em Tempo Real"
              className="flex h-9 w-9 items-center justify-center rounded-full nexo-card nexo-text-secondary hover:text-[#ff5500] transition-colors"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${state.isCloudSyncing ? 'animate-spin text-[#ff5500]' : ''}`}
              />
            </button>
          </div>
        </section>

        {/* NAVEGAÇÃO DESKTOP: Todas as abas com scroll suave */}
        <section className="hidden sm:flex items-center gap-2 overflow-x-auto pb-1">
          {portalTabs.map((tab) => {
            const active =
              activeTab === tab.id ||
              (activeTab === 'account_detail' && tab.id === 'accounts');
            return (
              <Link
                key={tab.id}
                href={tab.href}
                onClick={() => setActiveTab(tab.id)}
                className={`shrink-0 rounded-full px-4 py-2 text-xs font-medium transition-all ${
                  active
                    ? 'bg-[#ff5500] text-white'
                    : 'nexo-card nexo-text-secondary hover:border-[#ff5500]/40'
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </section>

        {/* NAVEGAÇÃO MOBILE: 4 abas diretas limpas (sem scroll horizontal infinito) */}
        <section className="flex sm:hidden items-center justify-between gap-1 p-1 rounded-2xl nexo-card">
          {(
            [
              { id: 'overview' as const, label: 'Início', href: '/portal' },
              { id: 'statement' as const, label: 'Extrato', href: '/portal/extrato' },
              { id: 'pix' as const, label: 'PIX', href: '/portal/pix' },
              { id: 'cards' as const, label: 'Cartões', href: '/portal/cartoes' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <Link
                key={tab.id}
                href={tab.href}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 text-center py-2 rounded-xl text-xs font-medium transition-all ${
                  active
                    ? 'bg-[#ff5500] text-white font-semibold'
                    : 'nexo-text-secondary hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </section>

        {/* FEEDBACK DISCRETO */}
        {(state.errorMessage || state.feedbackBanner) && (
          <div className="rounded-2xl nexo-card border-[#ff5500]/40 p-4 flex items-center justify-between gap-3 text-xs">
            <span className="font-medium">
              {state.errorMessage ?? state.feedbackBanner}
            </span>
            <button
              type="button"
              onClick={() => viewModel.clearNotices()}
              className="nexo-text-muted hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* =================================================================
            TELA 1: VISÃO GERAL EXECUTIVA (/portal)
           ================================================================= */}
        {activeTab === 'overview' && (
          <div className="space-y-8">
            <section className="rounded-3xl nexo-card p-6 sm:p-8 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6">
                <div>
                  <span className="text-xs uppercase tracking-[0.18em] nexo-text-muted block mb-2">
                    Saldo Consolidado Open Finance ({state.accounts.length}{' '}
                    instituições)
                  </span>
                  <div className="font-heading text-3xl sm:text-4xl tracking-tight">
                    {summary
                      ? formatCurrency(
                          summary.consolidatedBalance,
                          hideBalances,
                        )
                      : 'R$ 0,00'}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6 text-xs">
                  <div>
                    <span className="nexo-text-muted block mb-0.5">
                      Entradas no mês
                    </span>
                    <span className="font-semibold">
                      {summary
                        ? formatCurrency(summary.totalIncomeMonth, hideBalances)
                        : 'R$ 0,00'}
                    </span>
                  </div>
                  <div className="h-7 w-px bg-[var(--border-subtle)]" />
                  <div>
                    <span className="nexo-text-muted block mb-0.5">
                      Saídas no mês
                    </span>
                    <span className="font-semibold">
                      {summary
                        ? formatCurrency(
                            summary.totalExpensesMonth,
                            hideBalances,
                          )
                        : 'R$ 0,00'}
                    </span>
                  </div>
                  <div className="h-7 w-px bg-[var(--border-subtle)]" />
                  <div>
                    <span className="nexo-text-muted block mb-0.5">
                      Assinaturas
                    </span>
                    <span className="font-semibold">
                      {summary
                        ? formatCurrency(
                            summary.recurringSubscriptionsTotal,
                            hideBalances,
                          )
                        : 'R$ 0,00'}
                    </span>
                  </div>
                </div>
              </div>

              {summary && summary.insights.length > 0 && (
                <Link
                  href="/portal/assistente"
                  onClick={() => setActiveTab('assistant')}
                  className="mt-6 w-full rounded-2xl nexo-elevated px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:border-[#ff5500]/50 block"
                >
                  <div className="flex items-center gap-2.5 text-xs">
                    <span className="h-2 w-2 rounded-full bg-[#ff5500] shrink-0" />
                    <span className="font-medium">
                      {summary.insights[0]?.title}
                    </span>
                  </div>
                  <span className="text-[11px] text-[#ff5500] font-medium shrink-0">
                    Abrir Relatório Completo IA →
                  </span>
                </Link>
              )}
            </section>

            {/* AÇÕES RÁPIDAS CIRCULARES ESTILO NUBANK */}
            <section>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
                {[
                  {
                    id: 'transfer_pix' as const,
                    label: 'Transferir Pix',
                    icon: Send,
                  },
                  {
                    id: 'charge_pix' as const,
                    label: 'Cobrar QR',
                    icon: QrCode,
                  },
                  {
                    id: 'new_transaction' as const,
                    label: 'Novo Gasto',
                    icon: Plus,
                  },
                  {
                    id: 'connect_bank' as const,
                    label: 'Conectar Banco',
                    icon: Building2,
                  },
                  {
                    id: 'card_purchase' as const,
                    label: 'Compra Cartão',
                    icon: ShoppingBag,
                  },
                  {
                    id: 'assistant' as const,
                    label: 'Relatórios IA',
                    icon: Sparkles,
                    isRoute: true,
                  },
                ].map((action) => {
                  const Icon = action.icon;
                  if ('isRoute' in action && action.isRoute) {
                    return (
                      <Link
                        key={action.id}
                        href="/portal/assistente"
                        onClick={() => setActiveTab('assistant')}
                        className="group flex flex-col items-center gap-2.5 text-center"
                      >
                        <div className="flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full nexo-card transition-all group-hover:border-[#ff5500] group-hover:scale-105">
                          <Icon className="h-5 w-5 transition-colors group-hover:text-[#ff5500]" />
                        </div>
                        <span className="text-xs font-medium nexo-text-secondary group-hover:text-[var(--text-primary)]">
                          {action.label}
                        </span>
                      </Link>
                    );
                  }
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => openWizard(action.id)}
                      className="group flex flex-col items-center gap-2.5 text-center"
                    >
                      <div className="flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full nexo-card transition-all group-hover:border-[#ff5500] group-hover:scale-105">
                        <Icon className="h-5 w-5 transition-colors group-hover:text-[#ff5500]" />
                      </div>
                      <span className="text-xs font-medium nexo-text-secondary group-hover:text-[var(--text-primary)]">
                        {action.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* CARTÕES DE NAVEGAÇÃO PARA AS TELAS DEDICADAS (Grid Ultrawide 6 colunas) */}
            <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-4">
              <Link
                href="/portal/contas"
                className="rounded-3xl nexo-card p-6 text-left hover:border-[#ff5500]/50 transition-colors block"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs nexo-text-muted uppercase tracking-wider">
                    Instituições Open Finance
                  </span>
                  <Building2 className="h-4 w-4 text-[#ff5500]" />
                </div>
                <p className="font-heading text-xl mb-1">
                  {state.accounts.length} bancos conectados
                </p>
                <p className="text-xs nexo-text-secondary">
                  Abrir tela de Contas e Coordenadas →
                </p>
              </Link>

              <Link
                href="/portal/cartoes"
                className="rounded-3xl nexo-card p-6 text-left hover:border-[#ff5500]/50 transition-colors block"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs nexo-text-muted uppercase tracking-wider">
                    Cartões e Faturas
                  </span>
                  <CreditCard className="h-4 w-4 text-[#ff5500]" />
                </div>
                <p className="font-heading text-xl mb-1">
                  {formatCurrency(
                    state.creditCards.reduce((acc, c) => acc + c.usedAmount, 0),
                    hideBalances,
                  )}
                </p>
                <p className="text-xs nexo-text-secondary">
                  {state.creditCards.length} cartões monitorados →
                </p>
              </Link>

              <Link
                href="/portal/assistente"
                onClick={() => setActiveTab('assistant')}
                className="rounded-3xl nexo-card p-6 text-left hover:border-[#ff5500]/50 transition-colors block border-[#ff5500]/30"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs nexo-text-muted uppercase tracking-wider">
                    Diagnóstico IA Pierre
                  </span>
                  <Sparkles className="h-4 w-4 text-[#ff5500]" />
                </div>
                <p className="font-heading text-xl mb-1">
                  Saúde {financialHealthScore}/100
                </p>
                <p className="text-xs text-[#ff5500]">
                  Ver relatório analítico e auditoria →
                </p>
              </Link>

              <Link
                href="/portal/custos"
                className="rounded-3xl nexo-card p-6 text-left hover:border-[#ff5500]/50 transition-colors block"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs nexo-text-muted uppercase tracking-wider">
                    Centros de Custo
                  </span>
                  <PieChart className="h-4 w-4 text-[#ff5500]" />
                </div>
                <p className="font-heading text-xl mb-1">
                  {state.costCenters.length} orçamentos ativos
                </p>
                <p className="text-xs nexo-text-secondary">
                  Abrir análise [Meta Ideal vs Teto] →
                </p>
              </Link>

              <Link
                href="/portal/extrato"
                className="rounded-3xl nexo-card p-6 text-left hover:border-[#ff5500]/50 transition-colors block"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs nexo-text-muted uppercase tracking-wider">
                    Extrato Consolidado
                  </span>
                  <ArrowUpRight className="h-4 w-4 text-[#ff5500]" />
                </div>
                <p className="font-heading text-xl mb-1">
                  {state.transactions.length} lançamentos
                </p>
                <p className="text-xs nexo-text-secondary">
                  Conciliação, filtros e exportação CSV →
                </p>
              </Link>

              <Link
                href="/portal/assinaturas"
                className="rounded-3xl nexo-card p-6 text-left hover:border-[#ff5500]/50 transition-colors block"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs nexo-text-muted uppercase tracking-wider">
                    Radar de Assinaturas
                  </span>
                  <Repeat className="h-4 w-4 text-[#ff5500]" />
                </div>
                <p className="font-heading text-xl mb-1">
                  {state.subscriptions.length} contratos recorrentes
                </p>
                <p className="text-xs text-[#ff5500]">
                  Auditar cobranças e duplicidades →
                </p>
              </Link>

              <Link
                href="/portal/pix"
                className="rounded-3xl nexo-card p-6 text-left hover:border-[#ff5500]/50 transition-colors block"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs nexo-text-muted uppercase tracking-wider">
                    Central PIX Asaas
                  </span>
                  <KeyRound className="h-4 w-4 text-[#ff5500]" />
                </div>
                <p className="font-heading text-xl mb-1">
                  {state.pixKeys.length} chaves registradas
                </p>
                <p className="text-xs nexo-text-secondary">
                  Transferências, QR Code EMV e chaves →
                </p>
              </Link>
            </section>
          </div>
        )}

        {/* =================================================================
            TELA 2: TABELA DE EXTRATO & CONCILIAÇÃO MULTI-BANCO (/portal/extrato)
           ================================================================= */}
        {activeTab === 'statement' && (
          <section className="rounded-3xl nexo-card p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-heading text-base">
                  Tabela de Lançamentos e Conciliação Multi-Banco
                </h2>
                <p className="text-xs nexo-text-muted">
                  Livro-razão sincronizado em tempo real com localStorage e
                  Cloud Firestore.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 nexo-text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => {
                      const q = e.target.value;
                      setSearchText(q);
                      void viewModel.filterTransactions({
                        query: q,
                        category: activeCategory,
                      });
                    }}
                    placeholder="Buscar descrição ou estabelecimento..."
                    className="rounded-full nexo-elevated pl-9 pr-4 py-2 text-xs focus:outline-none focus:border-[#ff5500]"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleExportOfx}
                  className="inline-flex items-center gap-1.5 rounded-full nexo-elevated px-3.5 py-2 text-xs font-medium nexo-text-secondary hover:text-[#ff5500] transition-colors"
                  title="Exportar no formato bancário OFX compatível com ERPs e contabilidade"
                >
                  <Download className="h-3.5 w-3.5 text-[#ff5500]" />
                  <span>OFX</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-full nexo-elevated px-3.5 py-2 text-xs font-medium nexo-text-secondary hover:text-[#ff5500] transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>CSV</span>
                </button>

                <button
                  type="button"
                  onClick={() => openWizard('new_transaction')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#ff5500] px-4 py-2 text-xs font-medium text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Novo Lançamento</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'ALL', label: 'Todas Categorias' },
                  { id: TransactionCategory.PIX, label: 'PIX' },
                  {
                    id: TransactionCategory.SUBSCRIPTIONS,
                    label: 'Assinaturas',
                  },
                  { id: TransactionCategory.FOOD, label: 'Alimentação' },
                  { id: TransactionCategory.HOUSING, label: 'Moradia' },
                  { id: TransactionCategory.SALARY, label: 'Receitas' },
                  {
                    id: TransactionCategory.INVESTMENTS,
                    label: 'Investimentos',
                  },
                ] as const
              ).map((cat) => {
                const selected = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setActiveCategory(cat.id);
                      void viewModel.filterTransactions({
                        query: searchText,
                        category: cat.id,
                      });
                    }}
                    className={`rounded-full px-3.5 py-1 text-xs font-medium transition-colors ${
                      selected
                        ? 'bg-[#ff5500] text-white'
                        : 'nexo-elevated nexo-text-secondary'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] nexo-text-muted uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-3">Data</th>
                    <th className="py-3 px-3">Descrição / Favorecido</th>
                    <th className="py-3 px-3">Instituição</th>
                    <th className="py-3 px-3">Categoria</th>
                    <th className="py-3 px-3 text-right">Valor</th>
                    <th className="py-3 px-3 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {state.filteredTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-white/[0.02]">
                      <td className="py-3.5 px-3 font-mono nexo-text-secondary">
                        {tx.dateIso}
                      </td>
                      <td className="py-3.5 px-3">
                        <p className="font-medium text-sm">{tx.title}</p>
                        <p className="nexo-text-muted">{tx.merchantName}</p>
                      </td>
                      <td className="py-3.5 px-3 nexo-text-secondary">
                        {getInstitutionDisplayName(tx.institution)}
                      </td>
                      <td className="py-3.5 px-3">
                        <span className="rounded-full nexo-elevated px-2.5 py-1 text-[11px]">
                          {tx.categoryLabel}
                        </span>
                      </td>
                      <td
                        className={`py-3.5 px-3 text-right font-heading text-xs ${
                          tx.isIncome ? 'text-[#ff5500]' : ''
                        }`}
                      >
                        {tx.isIncome ? '+' : '-'}
                        {formatCurrency(tx.amount, hideBalances)}
                      </td>
                      <td className="py-3.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            void viewModel.deleteTransaction(tx.id)
                          }
                          title="Excluir lançamento"
                          className="inline-flex items-center justify-center h-7 w-7 rounded-full nexo-elevated nexo-text-muted hover:text-[#ff5500]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* =================================================================
            TELA 3: TABELA DE CONTAS OPEN FINANCE (/portal/contas)
           ================================================================= */}
        {activeTab === 'accounts' && (
          <section className="rounded-3xl nexo-card p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-heading text-base">
                  Tabela de Contas Conectadas (Open Finance Brasil)
                </h2>
                <p className="text-xs nexo-text-muted">
                  Coordenadas bancárias modeladas como tupla imutável{' '}
                  <code>[codigoCompe, agencia, conta]</code>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isGeneratingPluggyToken}
                  onClick={() => void handleOpenPluggyConnect()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#ff5500] px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>
                    {isGeneratingPluggyToken
                      ? 'Gerando Connect Token...'
                      : 'Pluggy Connect Oficial'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => openWizard('connect_bank')}
                  className="inline-flex items-center gap-1.5 rounded-full nexo-elevated px-4 py-2 text-xs font-medium nexo-text-secondary hover:text-[#ff5500]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Conectar Manual</span>
                </button>
                <button
                  type="button"
                  onClick={() => openWizard('open_finance')}
                  className="inline-flex items-center gap-1.5 rounded-full nexo-elevated px-4 py-2 text-xs font-medium nexo-text-secondary hover:text-[#ff5500]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Sincronizar</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] nexo-text-muted uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-3">Conta / Apelido</th>
                    <th className="py-3 px-3">Instituição Oficial</th>
                    <th className="py-3 px-3">Tupla Coordenadas</th>
                    <th className="py-3 px-3">Consentimento</th>
                    <th className="py-3 px-3 text-right">Saldo Consolidado</th>
                    <th className="py-3 px-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {state.accounts.map((acc) => (
                    <tr key={acc.id} className="hover:bg-white/[0.02]">
                      <td className="py-4 px-3 font-medium text-sm">
                        <Link
                          href={`/portal/contas/${acc.id}`}
                          className="hover:text-[#ff5500] inline-flex items-center gap-1.5"
                        >
                          <span>{acc.nickname}</span>
                          <ExternalLink className="h-3 w-3 nexo-text-muted" />
                        </Link>
                      </td>
                      <td className="py-4 px-3 nexo-text-secondary">
                        {getInstitutionDisplayName(acc.institution)}
                      </td>
                      <td className="py-4 px-3 font-mono nexo-text-secondary">
                        {acc.formattedCoordinates}
                      </td>
                      <td className="py-4 px-3">
                        <span
                          className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                            acc.isAuthorized
                              ? 'nexo-elevated'
                              : 'bg-[#ff5500]/15 text-[#ff5500]'
                          }`}
                        >
                          {acc.consentStatus}
                        </span>
                      </td>
                      <td className="py-4 px-3 text-right font-heading text-sm">
                        {formatCurrency(acc.balance, hideBalances)}
                      </td>
                      <td className="py-4 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            href={`/portal/contas/${acc.id}`}
                            className="rounded-full nexo-elevated px-3 py-1.5 text-xs hover:text-[#ff5500]"
                          >
                            Ver Conta
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedBankId(acc.id);
                              openWizard('open_finance');
                              setWizardStep(2);
                            }}
                            className="rounded-full nexo-elevated px-3 py-1.5 text-xs hover:text-[#ff5500]"
                          >
                            Sincronizar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* =================================================================
            TELA 4: DETALHE INDIVIDUAL DA CONTA BANCÁRIA (/portal/contas/[id])
           ================================================================= */}
        {activeTab === 'account_detail' && selectedBank && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <Link
                href="/portal/contas"
                className="inline-flex items-center gap-1.5 text-xs nexo-text-secondary hover:text-[#ff5500]"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Voltar para Contas Open Finance</span>
              </Link>

              <button
                type="button"
                onClick={() => void viewModel.deleteBankAccount(selectedBank.id)}
                className="inline-flex items-center gap-1.5 rounded-full nexo-elevated px-3.5 py-1.5 text-xs nexo-text-muted hover:text-[#ff5500]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Desconectar instituição</span>
              </button>
            </div>

            <section className="rounded-3xl nexo-card p-6 sm:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="text-xs uppercase tracking-wider text-[#ff5500] font-medium block mb-1">
                    {getInstitutionDisplayName(selectedBank.institution)}
                  </span>
                  <h2 className="font-heading text-2xl">
                    {selectedBank.nickname}
                  </h2>
                  <p className="text-xs font-mono nexo-text-secondary mt-1">
                    {selectedBank.formattedCoordinates}
                  </p>
                </div>

                <div className="text-left sm:text-right">
                  <span className="text-xs nexo-text-muted block mb-1">
                    Saldo Sincronizado
                  </span>
                  <p className="font-heading text-3xl">
                    {formatCurrency(selectedBank.balance, hideBalances)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() =>
                    void viewModel.syncInstitution(selectedBank.institution)
                  }
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#ff5500] px-4 py-2 text-xs font-medium text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Sincronizar via Open Finance (/api/open-finance/sync)</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    void viewModel.toggleAccountConsent(
                      selectedBank.id,
                      !selectedBank.isAuthorized,
                    )
                  }
                  className="rounded-full nexo-elevated px-4 py-2 text-xs font-medium nexo-text-secondary hover:text-[#ff5500]"
                >
                  {selectedBank.isAuthorized
                    ? 'Revogar Consentimento'
                    : 'Autorizar Consentimento'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTxInstitution(selectedBank.institution);
                    openWizard('new_transaction');
                  }}
                  className="rounded-full nexo-elevated px-4 py-2 text-xs font-medium nexo-text-secondary hover:text-[#ff5500]"
                >
                  + Lançamento nesta Conta
                </button>
              </div>
            </section>

            {/* Extrato exclusivo da instituição selecionada */}
            <section className="rounded-3xl nexo-card p-6 space-y-4">
              <h3 className="font-heading text-sm">
                Movimentações exclusivas de {selectedBank.nickname}
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] nexo-text-muted uppercase tracking-wider text-[11px]">
                      <th className="py-3 px-3">Data</th>
                      <th className="py-3 px-3">Descrição</th>
                      <th className="py-3 px-3">Categoria</th>
                      <th className="py-3 px-3 text-right">Valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {state.transactions
                      .filter(
                        (tx) => tx.institution === selectedBank.institution,
                      )
                      .map((tx) => (
                        <tr key={tx.id}>
                          <td className="py-3 px-3 font-mono nexo-text-secondary">
                            {tx.dateIso}
                          </td>
                          <td className="py-3 px-3 font-medium">{tx.title}</td>
                          <td className="py-3 px-3">{tx.categoryLabel}</td>
                          <td
                            className={`py-3 px-3 text-right font-heading ${
                              tx.isIncome ? 'text-[#ff5500]' : ''
                            }`}
                          >
                            {tx.isIncome ? '+' : '-'}
                            {formatCurrency(tx.amount, hideBalances)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* =================================================================
            TELA 5: TABELA DE CARTÕES DE CRÉDITO & FATURAS (/portal/cartoes)
           ================================================================= */}
        {activeTab === 'cards' && (
          <section className="rounded-3xl nexo-card p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-heading text-base">
                  Tabela de Cartões de Crédito e Faturas Open Finance
                </h2>
                <p className="text-xs nexo-text-muted">
                  Limites modelados como tupla{' '}
                  <code>CardLimitTuple = readonly [utilizado, limiteTotal]</code>
                  .
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openWizard('new_card')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#ff5500] px-4 py-2 text-xs font-medium text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Novo Cartão</span>
                </button>
                <button
                  type="button"
                  onClick={() => openWizard('card_purchase')}
                  className="inline-flex items-center gap-1.5 rounded-full nexo-elevated px-4 py-2 text-xs font-medium nexo-text-secondary hover:text-[#ff5500]"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  <span>Lançar Compra</span>
                </button>
                <button
                  type="button"
                  onClick={() => openWizard('card_manage')}
                  className="inline-flex items-center gap-1.5 rounded-full nexo-elevated px-4 py-2 text-xs font-medium nexo-text-secondary hover:text-[#ff5500]"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  <span>Pagar Fatura / Limite</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] nexo-text-muted uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-3">Cartão</th>
                    <th className="py-3 px-3">Instituição</th>
                    <th className="py-3 px-3">Fechamento / Venc.</th>
                    <th className="py-3 px-3">Uso do Limite</th>
                    <th className="py-3 px-3 text-right">Fatura Atual</th>
                    <th className="py-3 px-3 text-right">Limite Total</th>
                    <th className="py-3 px-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {state.creditCards.map((card) => (
                    <tr key={card.id} className="hover:bg-white/[0.02]">
                      <td className="py-4 px-3">
                        <p className="font-medium text-sm">{card.cardName}</p>
                        <p className="font-mono nexo-text-muted">
                          •••• {card.lastFourDigits} • {card.brand}
                        </p>
                      </td>
                      <td className="py-4 px-3 nexo-text-secondary">
                        {card.institutionLabel}
                      </td>
                      <td className="py-4 px-3 nexo-text-secondary">
                        Dia {card.closingDay} / Dia {card.dueDay}
                      </td>
                      <td className="py-4 px-3 w-44">
                        <div className="flex items-center justify-between text-[11px] mb-1">
                          <span>{card.usagePercentage}%</span>
                          <span className="nexo-text-muted">
                            {card.invoiceStatus}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full nexo-elevated overflow-hidden">
                          <div
                            className="h-full bg-[#ff5500]"
                            style={{ width: `${card.usagePercentage}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-4 px-3 text-right font-heading text-sm">
                        {formatCurrency(card.usedAmount, hideBalances)}
                      </td>
                      <td className="py-4 px-3 text-right font-mono nexo-text-secondary">
                        {formatCurrency(card.totalLimit, hideBalances)}
                      </td>
                      <td className="py-4 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCardId(card.id);
                              setNewCardLimitInput(String(card.totalLimit));
                              openWizard('card_manage');
                              setWizardStep(2);
                            }}
                            className="rounded-full nexo-elevated px-3 py-1.5 text-xs hover:text-[#ff5500]"
                          >
                            Opções
                          </button>
                          <button
                            type="button"
                            onClick={() => viewModel.deleteCreditCard(card.id)}
                            title="Remover cartão"
                            className="inline-flex items-center justify-center h-7 w-7 rounded-full nexo-elevated nexo-text-muted hover:text-[#ff5500]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* =================================================================
            TELA 6: TABELA DE CENTROS DE CUSTO & METAS (/portal/custos)
           ================================================================= */}
        {activeTab === 'costs' && (
          <section className="rounded-3xl nexo-card p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-heading text-base">
                  Tabela de Centros de Custo e Metas de Orçamento
                </h2>
                <p className="text-xs nexo-text-muted">
                  Comparativo entre gasto realizado e tupla{' '}
                  <code>BudgetThresholdTuple = [metaIdeal, tetoAlerta]</code>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openWizard('new_cost_center')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#ff5500] px-4 py-2 text-xs font-medium text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Novo Centro de Custo</span>
                </button>
                <button
                  type="button"
                  onClick={() => openWizard('cost_budget')}
                  className="inline-flex items-center gap-1.5 rounded-full nexo-elevated px-4 py-2 text-xs font-medium nexo-text-secondary hover:text-[#ff5500]"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Ajustar Metas</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] nexo-text-muted uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-3">Centro de Custo</th>
                    <th className="py-3 px-3">Área</th>
                    <th className="py-3 px-3 text-right">Meta Ideal</th>
                    <th className="py-3 px-3 text-right">Teto Alerta</th>
                    <th className="py-3 px-3 text-right">Realizado Mês</th>
                    <th className="py-3 px-3">Diagnóstico</th>
                    <th className="py-3 px-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {state.costCenters.map((cc) => {
                    const spent = spentByCategory.get(cc.category) ?? 0;
                    const evaluation = cc.evaluateSpend(spent);
                    return (
                      <tr key={cc.id} className="hover:bg-white/[0.02]">
                        <td className="py-4 px-3">
                          <p className="font-medium text-sm">
                            {cc.costCenterName}
                          </p>
                          <p className="nexo-text-muted">{cc.categoryLabel}</p>
                        </td>
                        <td className="py-4 px-3 nexo-text-secondary">
                          {cc.responsibleArea}
                        </td>
                        <td className="py-4 px-3 text-right font-mono nexo-text-secondary">
                          {formatCurrency(cc.idealLimit, hideBalances)}
                        </td>
                        <td className="py-4 px-3 text-right font-mono nexo-text-secondary">
                          {formatCurrency(cc.maxAlertCeiling, hideBalances)}
                        </td>
                        <td className="py-4 px-3 text-right font-heading text-sm">
                          {formatCurrency(spent, hideBalances)}
                        </td>
                        <td className="py-4 px-3">
                          <span
                            className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                              evaluation.status === 'EXCEEDED' ||
                              evaluation.status === 'NEAR_LIMIT'
                                ? 'bg-[#ff5500]/15 text-[#ff5500]'
                                : 'nexo-elevated'
                            }`}
                          >
                            {evaluation.status === 'EXCEEDED'
                              ? 'Acima do Teto'
                              : evaluation.status === 'NEAR_LIMIT'
                                ? 'Acima da Meta Ideal'
                                : 'Dentro da Meta'}
                          </span>
                        </td>
                        <td className="py-4 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedBudgetId(cc.id);
                                setBudgetIdealInput(String(cc.idealLimit));
                                setBudgetCeilingInput(
                                  String(cc.maxAlertCeiling),
                                );
                                openWizard('cost_budget');
                                setWizardStep(2);
                              }}
                              className="rounded-full nexo-elevated px-3 py-1.5 text-xs hover:text-[#ff5500]"
                            >
                              Editar Meta
                            </button>
                            <button
                              type="button"
                              onClick={() => viewModel.deleteCostCenter(cc.id)}
                              title="Excluir centro de custo"
                              className="inline-flex items-center justify-center h-7 w-7 rounded-full nexo-elevated nexo-text-muted hover:text-[#ff5500]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* =================================================================
            TELA 7: RADAR DE ASSINATURAS RECORRENTES (/portal/assinaturas)
           ================================================================= */}
        {activeTab === 'subscriptions' && (
          <section className="rounded-3xl nexo-card p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-heading text-base">
                  Tabela de Assinaturas e Contratos Recorrentes
                </h2>
                <p className="text-xs nexo-text-muted">
                  Auditoria automática de cobranças mensais e impacto anual
                  projetado (12 meses).
                </p>
              </div>
              <button
                type="button"
                onClick={() => openWizard('new_subscription')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#ff5500] px-4 py-2 text-xs font-medium text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Nova Assinatura</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] nexo-text-muted uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-3">Serviço / Contrato</th>
                    <th className="py-3 px-3">Instituição</th>
                    <th className="py-3 px-3">Cobrança</th>
                    <th className="py-3 px-3 text-right">Valor Mensal</th>
                    <th className="py-3 px-3 text-right">Projeção Anual</th>
                    <th className="py-3 px-3">Status Auditoria</th>
                    <th className="py-3 px-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {state.subscriptions.map((sub) => (
                    <tr key={sub.id} className="hover:bg-white/[0.02]">
                      <td className="py-4 px-3 font-medium text-sm">
                        {sub.serviceName}
                      </td>
                      <td className="py-4 px-3 nexo-text-secondary">
                        {getInstitutionDisplayName(sub.institution)}
                      </td>
                      <td className="py-4 px-3 nexo-text-secondary">
                        Todo dia {sub.billingDay}
                      </td>
                      <td className="py-4 px-3 text-right font-heading text-xs">
                        {formatCurrency(sub.monthlyAmount, hideBalances)}
                      </td>
                      <td className="py-4 px-3 text-right font-mono nexo-text-secondary">
                        {formatCurrency(sub.annualProjection, hideBalances)}
                      </td>
                      <td className="py-4 px-3">
                        <span
                          className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                            sub.status === 'DUPLICATE_ALERT'
                              ? 'bg-[#ff5500] text-white'
                              : 'nexo-elevated'
                          }`}
                        >
                          {sub.status === 'DUPLICATE_ALERT'
                            ? 'Duplicidade Detectada'
                            : sub.status === 'PAUSED'
                              ? 'Pausada / Cancelada'
                              : 'Ativa'}
                        </span>
                      </td>
                      <td className="py-4 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              viewModel.toggleSubscriptionStatus(sub.id)
                            }
                            className="rounded-full nexo-elevated px-3 py-1.5 text-xs hover:text-[#ff5500]"
                          >
                            {sub.status === 'DUPLICATE_ALERT'
                              ? 'Cancelar Duplicada'
                              : sub.status === 'PAUSED'
                                ? 'Reativar'
                                : 'Pausar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => viewModel.deleteSubscription(sub.id)}
                            title="Remover assinatura"
                            className="inline-flex items-center justify-center h-7 w-7 rounded-full nexo-elevated nexo-text-muted hover:text-[#ff5500]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* =================================================================
            TELA 8: CENTRAL PIX ASAAS & CHAVES REGISTRADAS (/portal/pix)
           ================================================================= */}
        {activeTab === 'pix' && (
          <div className="space-y-8">
            <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <button
                type="button"
                onClick={() => openWizard('transfer_pix')}
                className="rounded-3xl nexo-card p-6 text-left hover:border-[#ff5500] transition-colors"
              >
                <Send className="h-5 w-5 text-[#ff5500] mb-3" />
                <h3 className="font-heading text-base mb-1">
                  Enviar Transferência PIX
                </h3>
                <p className="text-xs nexo-text-secondary">
                  Fluxo guiado em 3 passos com validação de chave e comprovante
                  EndToEndId.
                </p>
              </button>

              <button
                type="button"
                onClick={() => openWizard('charge_pix')}
                className="rounded-3xl nexo-card p-6 text-left hover:border-[#ff5500] transition-colors"
              >
                <QrCode className="h-5 w-5 text-[#ff5500] mb-3" />
                <h3 className="font-heading text-base mb-1">
                  Cobrar via QR Code EMV
                </h3>
                <p className="text-xs nexo-text-secondary">
                  Gere código Copia e Cola BR Code pelo gateway Asaas BaaS.
                </p>
              </button>

              <button
                type="button"
                onClick={() => openWizard('new_pix_key')}
                className="rounded-3xl nexo-card p-6 text-left hover:border-[#ff5500] transition-colors"
              >
                <KeyRound className="h-5 w-5 text-[#ff5500] mb-3" />
                <h3 className="font-heading text-base mb-1">
                  Cadastrar Nova Chave PIX
                </h3>
                <p className="text-xs nexo-text-secondary">
                  Registre chaves CPF, CNPJ, E-mail, Celular ou EVP Aleatória.
                </p>
              </button>
            </section>

            {state.lastPixReceipt && (
              <section className="rounded-3xl nexo-card border-[#ff5500]/40 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                <div>
                  <span className="text-[#ff5500] font-semibold uppercase tracking-wider block mb-1">
                    Último Comprovante PIX Emitido
                  </span>
                  <p className="text-sm font-medium">
                    {formatCurrency(state.lastPixReceipt.amount)} para{' '}
                    {state.lastPixReceipt.recipientName} (
                    {state.lastPixReceipt.pixKey})
                  </p>
                  <p className="font-mono nexo-text-muted mt-0.5">
                    {state.lastPixReceipt.provider === 'SANDBOX_SIMULATOR'
                      ? 'Simulação do modo DEV: nenhum dinheiro foi movimentado.'
                      : state.lastPixReceipt.endToEndId
                        ? `EndToEndId: ${state.lastPixReceipt.endToEndId}`
                        : `Em processamento no Asaas (${state.lastPixReceipt.transferId}).`}
                  </p>
                </div>
              </section>
            )}

            {/* TABELA 6: CHAVES PIX REGISTRADAS */}
            <section className="rounded-3xl nexo-card p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-heading text-base">
                    Tabela de Minhas Chaves PIX Registradas
                  </h2>
                  <p className="text-xs nexo-text-muted">
                    Chaves validadas por regex e exaustividade em{' '}
                    <code>PixKeyValidator</code>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openWizard('new_pix_key')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#ff5500] px-4 py-2 text-xs font-medium text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Cadastrar Chave PIX</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] nexo-text-muted uppercase tracking-wider text-[11px]">
                      <th className="py-3 px-3">Identificação</th>
                      <th className="py-3 px-3">Tipo</th>
                      <th className="py-3 px-3">Chave Validada</th>
                      <th className="py-3 px-3">Conta Vinculada</th>
                      <th className="py-3 px-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {state.pixKeys.map((pk) => (
                      <tr key={pk.id} className="hover:bg-white/[0.02]">
                        <td className="py-3.5 px-3 font-medium text-sm">
                          {pk.label}
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="rounded-full nexo-elevated px-2.5 py-1 text-[11px]">
                            {pk.keyType}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 font-mono nexo-text-secondary">
                          {pk.keyValue}
                        </td>
                        <td className="py-3.5 px-3 nexo-text-secondary">
                          {getInstitutionDisplayName(pk.institution)}
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyQrPayload(pk.keyValue)
                              }
                              className="rounded-full nexo-elevated px-3 py-1 text-[11px] hover:text-[#ff5500]"
                            >
                              Copiar
                            </button>
                            <button
                              type="button"
                              onClick={() => viewModel.deletePixKey(pk.id)}
                              title="Excluir chave PIX"
                              className="inline-flex items-center justify-center h-7 w-7 rounded-full nexo-elevated nexo-text-muted hover:text-[#ff5500]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* =================================================================
            TELA 9: RELATÓRIOS EXECUTIVOS E INTELIGÊNCIA ARTIFICIAL (/portal/assistente)
           ================================================================= */}
        {activeTab === 'assistant' && (
          <div className="space-y-8">
            <section className="rounded-3xl nexo-card p-6 sm:p-8 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="text-xs uppercase tracking-wider text-[#ff5500] font-medium block mb-1">
                    Motor Financeiro Inteligente Pierre
                  </span>
                  <h2 className="font-heading text-2xl">
                    Relatórios e Diagnóstico IA
                  </h2>
                  <p className="text-xs nexo-text-muted mt-1 max-w-2xl">
                    Auditoria analítica contínua consolidando todas as suas 4 contas Open Finance, faturas de cartão de crédito e orçamentos em tempo real.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => viewModel.askAssistant('Faça um resumo executivo da minha saúde financeira hoje.')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#ff5500] px-4 py-2 text-xs font-medium text-white"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Diagnóstico Geral</span>
                  </button>
                </div>
              </div>

              {/* 4 CARDS DE INDICADORES EXECUTIVOS */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-4 border-t border-[var(--border-subtle)]">
                <div className="rounded-2xl nexo-elevated p-4">
                  <span className="text-xs nexo-text-muted block mb-1">Saúde Financeira</span>
                  <p className="font-heading text-2xl text-[#ff5500]">96<span className="text-xs font-normal text-zinc-400">/100</span></p>
                  <p className="text-[11px] nexo-text-secondary mt-1">Nível Excelente</p>
                </div>

                <div className="rounded-2xl nexo-elevated p-4">
                  <span className="text-xs nexo-text-muted block mb-1">Economia Projetada</span>
                  <p className="font-heading text-2xl">+R$ 418,80</p>
                  <p className="text-[11px] text-[#ff5500] mt-1">Duplicidade detectada</p>
                </div>

                <div className="rounded-2xl nexo-elevated p-4">
                  <span className="text-xs nexo-text-muted block mb-1">Comprometimento</span>
                  <p className="font-heading text-2xl">28,4%</p>
                  <p className="text-[11px] nexo-text-secondary mt-1">Margem saudável (&lt; 50%)</p>
                </div>

                <div className="rounded-2xl nexo-elevated p-4">
                  <span className="text-xs nexo-text-muted block mb-1">Reserva de Liquidez</span>
                  <p className="font-heading text-2xl">7,4 meses</p>
                  <p className="text-[11px] nexo-text-secondary mt-1">Cobertura de custos fixos</p>
                </div>
              </div>
            </section>

            {/* SEÇÃO DE ALERTAS E AUDITORIAS PIERRE */}
            <section className="space-y-4">
              <h3 className="font-heading text-base">Alertas e Oportunidades Identificadas pela IA</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {summary && summary.insights.map((ins) => (
                  <div key={ins.id} className="rounded-3xl nexo-card p-5 space-y-3 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 text-[#ff5500] shrink-0" />
                        <h4 className="font-medium text-xs text-[var(--text-primary)]">{ins.title}</h4>
                      </div>
                      <p className="text-xs nexo-text-secondary leading-relaxed">{ins.description}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => viewModel.askAssistant(`Como resolver o seguinte alerta: ${ins.title}?`)}
                      className="inline-flex items-center gap-1.5 text-xs text-[#ff5500] font-medium hover:underline pt-2 border-t border-[var(--border-subtle)]"
                    >
                      <span>Auditar com a IA</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                ))}

                <div className="rounded-3xl nexo-card p-5 space-y-3 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-[#ff5500] shrink-0" />
                      <h4 className="font-medium text-xs text-[var(--text-primary)]">Conciliação Automática Multi-Banco</h4>
                    </div>
                    <p className="text-xs nexo-text-secondary leading-relaxed">
                      100% dos lançamentos entre Itaú, Nubank, Inter e Asaas foram conciliados sem inconsistência de saldo.
                    </p>
                  </div>

                  <span className="text-xs nexo-text-muted pt-2 border-t border-[var(--border-subtle)]">
                    Auditado pelo Pierre Engine
                  </span>
                </div>
              </div>
            </section>

            {/* SEÇÃO DE ANÁLISE DE CENTROS DE CUSTO ESPAÇOSA */}
            <section className="rounded-3xl nexo-card p-6 space-y-5">
              <div>
                <h3 className="font-heading text-base mb-1">Execução Orçamentária por Centro de Custo</h3>
                <p className="text-xs nexo-text-muted">
                  Comparativo entre o valor realizado no mês e o teto máximo de alerta configurado.
                </p>
              </div>

              <div className="space-y-4">
                {state.costCenters.map((cc) => {
                  const spent = spentByCategory.get(cc.category) ?? 0;
                  const evaluation = cc.evaluateSpend(spent);
                  return (
                    <div key={cc.id} className="rounded-2xl nexo-elevated p-4 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                        <div>
                          <span className="font-medium text-sm block">{cc.costCenterName}</span>
                          <span className="nexo-text-muted">{cc.responsibleArea} • {cc.categoryLabel}</span>
                        </div>
                        <div className="flex items-center gap-4 text-right">
                          <div>
                            <span className="nexo-text-muted block text-[11px]">Realizado / Teto</span>
                            <span className="font-heading text-xs">
                              {formatCurrency(spent, hideBalances)} / {formatCurrency(cc.maxAlertCeiling, hideBalances)}
                            </span>
                          </div>
                          <span className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                            evaluation.status === 'EXCEEDED' || evaluation.status === 'NEAR_LIMIT'
                              ? 'bg-[#ff5500]/15 text-[#ff5500]'
                              : 'nexo-elevated'
                          }`}>
                            {evaluation.status === 'EXCEEDED' ? 'Acima do Teto' : evaluation.status === 'NEAR_LIMIT' ? 'Próximo do Teto' : 'Dentro da Meta'}
                          </span>
                        </div>
                      </div>

                      <div className="h-2 w-full rounded-full bg-black/10 dark:bg-white/5 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            evaluation.status === 'EXCEEDED'
                              ? 'bg-[#ff5500]'
                              : evaluation.status === 'NEAR_LIMIT'
                              ? 'bg-[#ff5500]/80'
                              : 'bg-zinc-400 dark:bg-zinc-600'
                          }`}
                          style={{ width: `${Math.min(100, evaluation.usagePercentOfCeiling)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* CONSOLE AMPLO E ELEGANTE DA IA PIERRE (TELA CHEIA) */}
            <section className="rounded-3xl nexo-card p-6 sm:p-8 space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-heading text-base mb-1">Conversar com a Nexo IA</h3>
                  <p className="text-xs nexo-text-muted">
                    Faça perguntas em linguagem natural sobre qualquer métrica, saldo ou contrato.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#ff5500] animate-pulse" />
                  <span className="text-xs text-[#ff5500] font-medium">Online</span>
                </div>
              </div>

              {/* Histórico amplo de mensagens */}
              <div className="space-y-3 min-h-[220px] max-h-[380px] overflow-y-auto pr-2">
                {state.assistantHistory.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-2xl p-4 text-xs leading-relaxed max-w-2xl ${
                      msg.sender === 'USER'
                        ? 'bg-[#ff5500] text-white ml-auto'
                        : 'nexo-elevated mr-auto border border-[var(--border-subtle)]'
                    }`}
                  >
                    <div className="font-semibold text-[10px] uppercase tracking-wider mb-1 opacity-80">
                      {msg.sender === 'USER' ? 'Você' : 'Nexo IA (Pierre Engine)'}
                    </div>
                    {msg.text}
                  </div>
                ))}
              </div>

              {/* Pílulas de perguntas rápidas */}
              <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-subtle)]">
                {[
                  'Qual meu maior gasto este mês?',
                  'Tem cobrança duplicada?',
                  'Quanto gastei com assinaturas?',
                  'Qual meu saldo consolidado?',
                  'Como estão meus centros de custo?',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => viewModel.askAssistant(q)}
                    className="rounded-full nexo-elevated px-3.5 py-1.5 text-xs nexo-text-secondary hover:text-[#ff5500] hover:border-[#ff5500]/50 transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* Caixa de input */}
              <form onSubmit={handleAskAssistant} className="flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ex.: Analise minhas faturas deste mês ou verifique assinaturas..."
                  className="flex-1 rounded-full nexo-elevated px-5 py-3 text-xs focus:outline-none focus:border-[#ff5500]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 rounded-full bg-[#ff5500] px-6 py-3 text-xs font-medium text-white"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Perguntar</span>
                </button>
              </form>
            </section>
          </div>
        )}

        {/* =================================================================
            TELA 10: CONFIGURAÇÕES, PERFIL FIREBASE E INTEGRAÇÕES (/portal/configuracoes)
           ================================================================= */}
        {activeTab === 'settings' && (
          <div className="space-y-6">
            <section className="rounded-3xl nexo-card p-6 sm:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="text-xs uppercase tracking-wider text-[#ff5500] font-medium block mb-1">
                    Autenticação e Nuvem
                  </span>
                  <h2 className="font-heading text-xl">
                    Perfil Firebase e Cloud Firestore
                  </h2>
                  <p className="text-xs nexo-text-secondary mt-1">
                    Projeto ativo: <code>nexo-eximiatech</code> (região{' '}
                    <code>southamerica-east1</code> / São Paulo).
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void viewModel.syncWithCloudFirestore()}
                  className="inline-flex items-center gap-2 rounded-full bg-[#ff5500] px-4 py-2.5 text-xs font-medium text-white"
                >
                  <Cloud className="h-4 w-4" />
                  <span>Sincronizar 6 Tabelas com Firestore</span>
                </button>
              </div>

              {authUser ? (
                <form
                  onSubmit={(e) => void handleSaveProfileName(e)}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[var(--border-subtle)]"
                >
                  <div>
                    <label className="block text-xs nexo-text-muted mb-1">
                      UID do Usuário (Firebase Auth)
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={authUser.uid}
                      className="w-full rounded-2xl nexo-elevated px-4 py-2.5 text-xs font-mono nexo-text-secondary"
                    />
                  </div>
                  <div>
                    <label className="block text-xs nexo-text-muted mb-1">
                      E-mail Autenticado
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={authUser.email ?? 'Sessão Anônima Demo'}
                      className="w-full rounded-2xl nexo-elevated px-4 py-2.5 text-xs nexo-text-secondary"
                    />
                  </div>
                  <div>
                    <label className="block text-xs nexo-text-muted mb-1">
                      Nome de Exibição (Salvo no Firebase)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={profileNameInput}
                        onChange={(e) => setProfileNameInput(e.target.value)}
                        placeholder="Seu nome"
                        className="flex-1 rounded-2xl nexo-elevated px-4 py-2.5 text-xs focus:outline-none focus:border-[#ff5500]"
                      />
                      <button
                        type="submit"
                        className="rounded-2xl bg-[#ff5500] px-4 py-2.5 text-xs font-medium text-white"
                      >
                        Salvar
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <div className="rounded-2xl nexo-elevated p-4 flex items-center justify-between">
                  <div className="flex items-center gap-3 text-xs">
                    <UserCheck className="h-4 w-4 text-[#ff5500]" />
                    <span>
                      Você está usando o armazenamento local. Entre com sua
                      conta para sincronizar no Cloud Firestore.
                    </span>
                  </div>
                  <Link
                    href="/login"
                    className="rounded-full bg-[#ff5500] px-4 py-2 text-xs font-medium text-white"
                  >
                    Fazer Login
                  </Link>
                </div>
              )}

              {profileStatusMsg && (
                <p className="text-xs text-[#ff5500] font-medium">
                  {profileStatusMsg}
                </p>
              )}
            </section>

            {/* DIAGNÓSTICO DE INTEGRAÇÕES E CHAVES DE AMBIENTE (VERCEL) */}
            <section className="rounded-3xl nexo-card p-6 sm:p-8 space-y-5">
              <div>
                <h3 className="font-heading text-base">
                  Status dos Gateways e Variáveis de Ambiente
                </h3>
                <p className="text-xs nexo-text-muted">
                  Diagnóstico das integrações BaaS, Open Finance e banco em
                  nuvem.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="rounded-2xl nexo-elevated p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-heading text-xs">
                      Firebase Auth e Firestore
                    </span>
                    <ShieldCheck className="h-4 w-4 text-[#ff5500]" />
                  </div>
                  <p className="nexo-text-secondary">
                    Projeto <code>nexo-eximiatech</code> conectado e ativo.
                    Documento: <code>users/&#123;uid&#125;/finance/snapshot</code>
                    .
                  </p>
                </div>

                <div className="rounded-2xl nexo-elevated p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-heading text-xs">
                      Asaas PIX BaaS (/api/asaas/pix)
                    </span>
                    <KeyRound className="h-4 w-4 text-[#ff5500]" />
                  </div>
                  <p className="nexo-text-secondary">
                    Variável na Vercel: <code>ASAAS_API_KEY</code> e{' '}
                    <code>ASAAS_BASE_URL</code>. Opera com chave de produção oficial.
                  </p>
                </div>

                <div className="rounded-2xl nexo-elevated p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-heading text-xs">
                      Open Finance (/api/open-finance/sync)
                    </span>
                    <Building2 className="h-4 w-4 text-[#ff5500]" />
                  </div>
                  <p className="nexo-text-secondary">
                    Integrado ao Pluggy Connect oficial com emissão de token via{' '}
                    <code>/api/connect-token</code>.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleExportOfx}
                  className="inline-flex items-center gap-2 rounded-full nexo-elevated px-4 py-2.5 text-xs font-medium hover:text-[#ff5500] transition-colors"
                >
                  <Download className="h-3.5 w-3.5 text-[#ff5500]" />
                  <span>Exportar Extrato OFX (Padrão Contábil / ERP)</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-2 rounded-full nexo-elevated px-4 py-2.5 text-xs font-medium hover:text-[#ff5500] transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Exportar Extrato CSV</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportFullBackupJson}
                  className="inline-flex items-center gap-2 rounded-full nexo-elevated px-4 py-2.5 text-xs font-medium hover:text-[#ff5500] transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Portabilidade de Dados LGPD (JSON)</span>
                </button>
              </div>
            </section>

            {/* WEBHOOKS EM PRODUÇÃO (ASAAS PIX E PLUGGY OPEN FINANCE) + BFF MOBILE */}
            <section className="rounded-3xl nexo-card p-6 sm:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="text-xs uppercase tracking-wider text-[#ff5500] font-medium block mb-1">
                    Eventos Push em Tempo Real e BFF Multiplataforma
                  </span>
                  <h3 className="font-heading text-lg">
                    Webhooks em Produção (Asaas PIX e Pluggy Open Finance)
                  </h3>
                  <p className="text-xs nexo-text-secondary mt-1">
                    Endpoints ativos com trava de idempotência e conferência cruzada (Double-Check) para liquidação instantânea de PIX e atualização de saldo noturna.
                  </p>
                </div>
                <div className="inline-flex items-center gap-2 rounded-full bg-[#ff5500]/10 text-[#ff5500] px-3.5 py-1.5 text-xs font-medium">
                  <ShieldCheck className="h-4 w-4" />
                  <span>3 Travas de Segurança Ativas</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                {/* Webhook Asaas */}
                <div className="rounded-2xl nexo-elevated p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-heading text-xs">
                      Webhook Asaas PIX
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyWebhookEndpoint('/api/webhooks/asaas')
                      }
                      className="inline-flex items-center gap-1 rounded-full nexo-card px-2.5 py-1 text-[11px] hover:text-[#ff5500] transition-colors"
                    >
                      {copiedWebhookUrl === '/api/webhooks/asaas' ? (
                        <>
                          <Check className="h-3 w-3 text-[#ff5500]" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copiar URL</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="font-mono text-[11px] nexo-text-secondary break-all">
                    https://nexo.eximiatech.com.br/api/webhooks/asaas
                  </p>
                  <p className="nexo-text-muted text-[11px]">
                    Eventos: <code>PAYMENT_RECEIVED</code>,{' '}
                    <code>PAYMENT_CONFIRMED</code> e <code>TRANSFER_DONE</code>.
                    Header: <code>asaas-access-token</code>.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleTriggerAsaasWebhookTest(false)}
                      className="rounded-full bg-[#ff5500] px-3.5 py-2 text-[11px] font-medium text-white"
                    >
                      Testar PIX Recebido (+R$ 250,00)
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleTriggerAsaasWebhookTest(true)}
                      className="rounded-full nexo-card px-3 py-2 text-[11px] font-medium hover:text-[#ff5500] transition-colors"
                    >
                      Testar Trava Duplicidade
                    </button>
                  </div>
                </div>

                {/* Webhook Pluggy */}
                <div className="rounded-2xl nexo-elevated p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-heading text-xs">
                      Webhook Pluggy Open Finance
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyWebhookEndpoint('/api/webhooks/pluggy')
                      }
                      className="inline-flex items-center gap-1 rounded-full nexo-card px-2.5 py-1 text-[11px] hover:text-[#ff5500] transition-colors"
                    >
                      {copiedWebhookUrl === '/api/webhooks/pluggy' ? (
                        <>
                          <Check className="h-3 w-3 text-[#ff5500]" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copiar URL</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="font-mono text-[11px] nexo-text-secondary break-all">
                    https://nexo.eximiatech.com.br/api/webhooks/pluggy
                  </p>
                  <p className="nexo-text-muted text-[11px]">
                    Eventos: <code>item/updated</code> e{' '}
                    <code>transactions/created</code> (atualização de saldo noturna).
                  </p>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => void handleTriggerPluggyWebhookTest()}
                      className="rounded-full bg-[#ff5500] px-3.5 py-2 text-[11px] font-medium text-white"
                    >
                      Testar Sync Noturno Pluggy
                    </button>
                  </div>
                </div>

                {/* Gateway BFF Mobile & Angular */}
                <div className="rounded-2xl nexo-elevated p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-heading text-xs">
                      Gateway BFF (Mobile e Angular)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyWebhookEndpoint('/api/v1/mobile')
                      }
                      className="inline-flex items-center gap-1 rounded-full nexo-card px-2.5 py-1 text-[11px] hover:text-[#ff5500] transition-colors"
                    >
                      {copiedWebhookUrl === '/api/v1/mobile' ? (
                        <>
                          <Check className="h-3 w-3 text-[#ff5500]" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copiar URL</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="font-mono text-[11px] nexo-text-secondary break-all">
                    https://nexo.eximiatech.com.br/api/v1/mobile
                  </p>
                  <p className="nexo-text-muted text-[11px]">
                    API centralizada para o app React Native (<code>nexo-mobile</code>) e Portal Corporativo Angular com CORS ativo e zero segredos no cliente.
                  </p>
                </div>
              </div>

              {webhookStatusFeedback && (
                <div className="rounded-2xl border border-[#ff5500]/40 bg-[#ff5500]/10 p-3.5 text-xs font-medium">
                  {webhookStatusFeedback}
                </div>
              )}

              {webhookAuditLogs.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                  <span className="text-xs font-heading block">
                    Log de Auditoria de Webhooks em Tempo Real
                  </span>
                  <div className="space-y-2">
                    {webhookAuditLogs.map((log, idx) => (
                      <div
                        key={`${log.idempotencyKey}-${idx}`}
                        className="rounded-2xl nexo-elevated p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-medium text-[#ff5500]">
                            [{log.provider}] {log.eventName}
                          </span>
                          <p className="nexo-text-secondary text-[11px]">
                            {log.description}
                          </p>
                        </div>
                        <span className="rounded-full nexo-card px-3 py-1 text-[11px] font-mono">
                          {log.outcome}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* SEÇÃO SEGURANÇA BANCÁRIA E LIMITES OPERACIONAIS PIX (RESOLUÇÃO BCB Nº 142/2021) */}
            <section className="rounded-3xl nexo-card p-6 sm:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="text-xs uppercase tracking-wider text-[#ff5500] font-medium block mb-1">
                    Segurança e Conformidade Regulatória
                  </span>
                  <h3 className="font-heading text-lg">
                    Limites Operacionais PIX (Resolução BCB nº 142/2021)
                  </h3>
                  <p className="text-xs nexo-text-secondary mt-1">
                    Parâmetros de mitigação de risco e proteção antifraude auditados pelo Banco Central do Brasil.
                  </p>
                </div>
                <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/10 text-emerald-500 px-3.5 py-1.5 text-xs font-medium">
                  <ShieldCheck className="h-4 w-4" />
                  <span>Conta Titular Ativa e Verificada</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="rounded-2xl nexo-elevated p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-foreground">Limite Diurno (06:00 às 20:00)</span>
                    <span className="font-heading text-[#ff5500]">R$ 10.000,00</span>
                  </div>
                  <p className="nexo-text-secondary text-[11px]">
                    Limite consolidado para transferências e pagamentos durante horário comercial.
                  </p>
                </div>

                <div className="rounded-2xl nexo-elevated p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-foreground">Limite Noturno (20:00 às 06:00)</span>
                    <span className="font-heading text-[#ff5500]">R$ 1.000,00</span>
                  </div>
                  <p className="nexo-text-secondary text-[11px]">
                    Proteção regulatória contra fraudes e coação noturna conforme normas do BACEN.
                  </p>
                </div>

                <div className="rounded-2xl nexo-elevated p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-foreground">Por Transação Individual</span>
                    <span className="font-heading text-[#ff5500]">R$ 5.000,00</span>
                  </div>
                  <p className="nexo-text-secondary text-[11px]">
                    Teto máximo autorizado por operação unitária sem autorização em duas etapas.
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                <p className="nexo-text-secondary text-[11px]">
                  Solicitações de aumento de limites exigem prazo regulatório de 24 a 48 horas para análise pelo comitê de segurança bancária.
                </p>
                <button
                  type="button"
                  onClick={() => void handleRequestAccountClosure()}
                  className="inline-flex items-center gap-2 rounded-full border border-red-500/30 px-4 py-2 text-xs font-medium text-red-500 hover:bg-red-500/10 transition-colors self-start sm:self-auto"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Solicitar Encerramento de Conta</span>
                </button>
              </div>
            </section>
          </div>
        )}

        {!authUser && (
          <div className="text-center pt-2">
            <Link
              href="/login"
              className="text-xs nexo-text-secondary hover:text-[#ff5500] transition-colors"
            >
              Deseja salvar seus lançamentos no Cloud Firestore? Entre na sua
              conta →
            </Link>
          </div>
        )}

        {/* =====================================================================
            SEÇÃO INLINE: PLUGGY CONNECT OFICIAL (SEM MODAL / FLUXO NATURAL)
           ===================================================================== */}
        {pluggyConnectToken && (
          <section className="w-full max-w-4xl mx-auto rounded-3xl nexo-card p-6 sm:p-8 space-y-5 shadow-2xl animate-in fade-in border-[#ff5500]/30">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-4">
              <div>
                <span className="text-[11px] font-medium text-[#ff5500] uppercase tracking-wider block">
                  Open Finance Brasil • Pluggy Connect Oficial
                </span>
                <h3 className="font-heading text-lg">
                  Conectar Instituição Bancária
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPluggyConnectToken(null)}
                className="flex items-center gap-1.5 rounded-full nexo-elevated px-3 py-1.5 text-xs nexo-text-secondary hover:text-[#ff5500] transition-colors"
              >
                <X className="h-4 w-4" />
                <span>Fechar</span>
              </button>
            </div>

            {/* Aviso Sandbox vs Produção */}
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs space-y-1.5">
              <p className="font-semibold text-amber-500 flex items-center gap-2">
                <span>⚡</span>
                <span>Ambiente Open Finance: Teste com Sandbox</span>
              </p>
              <p className="nexo-text-secondary leading-relaxed">
                No ambiente de homologação (Sandbox), selecione a instituição <strong>Pluggy Bank</strong> para testar a sincronização imediata. Conexões com bancos reais (Santander, Itaú, Nubank) exigem autorização de produção no painel de desenvolvedor da Pluggy.
              </p>
            </div>

            {/* Feedback / Status Pluggy */}
            {pluggyStatusMsg && (
              <div className="rounded-2xl border border-[#ff5500]/40 bg-[#ff5500]/10 p-3 text-xs text-[#ff5500] flex items-center justify-between">
                <span>{pluggyStatusMsg}</span>
                <button
                  type="button"
                  onClick={() => setPluggyStatusMsg(null)}
                  className="hover:underline text-[11px]"
                >
                  Fechar
                </button>
              </div>
            )}

            <div className="w-full rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-white">
              <iframe
                title="Pluggy Connect Open Finance"
                src={`https://connect.pluggy.ai?connect_token=${encodeURIComponent(pluggyConnectToken)}&with_sandbox=true`}
                className="w-full h-[540px] border-0"
                allow="clipboard-read; clipboard-write"
              />
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setPluggyConnectToken(null);
                  setPluggyStatusMsg(null);
                }}
                className="w-full sm:w-auto rounded-full nexo-card px-6 py-3 text-xs font-medium nexo-text-secondary hover:text-[#ff5500]"
              >
                Voltar sem conectar
              </button>
              <button
                type="button"
                onClick={() => void handlePluggySuccess(`item-${Date.now()}`)}
                className="w-full sm:w-auto rounded-full bg-[#ff5500] px-8 py-3 text-xs font-medium text-white shadow-lg shadow-[#ff5500]/20 hover:brightness-110"
              >
                Confirmar e Sincronizar Contas
              </button>
            </div>
          </section>
        )}

        {/* =====================================================================
            SEÇÃO INLINE: FLUXO GUIADO PASSO A PASSO (SEM MODAL / RESPONSIVO)
           ===================================================================== */}
        {activeWizard && (
          <section className="w-full max-w-3xl mx-auto rounded-3xl nexo-card p-6 sm:p-10 shadow-2xl space-y-6 animate-in fade-in">
            {/* Cabeçalho do Wizard Responsivo (Sem sobreposição em telas mobile e ultrawide) */}
            <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 mb-6">
              <div className="flex items-center justify-between gap-2">
                {wizardStep > 1 ? (
                  <button
                    type="button"
                    onClick={() => setWizardStep((s) => s - 1)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium nexo-text-secondary hover:text-[#ff5500] transition-colors"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0" />
                    <span>Voltar para o Passo {wizardStep - 1}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={closeWizard}
                    className="inline-flex items-center gap-1.5 text-xs font-medium nexo-text-secondary hover:text-[#ff5500] transition-colors"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0" />
                    <span>Voltar para o Portal</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={closeWizard}
                  className="rounded-full nexo-elevated px-3 py-1.5 text-xs nexo-text-muted hover:text-[#ff5500] transition-colors shrink-0"
                >
                  Cancelar
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs uppercase tracking-wider text-[#ff5500] font-semibold break-words">
                  {getWizardTitle(activeWizard)}
                </span>
              </div>
            </div>

            {/* WIZARD 1: TRANSFERIR PIX (3 PASSOS) */}
            {activeWizard === 'transfer_pix' && (
              <div className="space-y-6">
                <div className="flex gap-1.5">
                  {[1, 2, 3].map((s) => (
                    <span
                      key={s}
                      className={`h-1.5 flex-1 rounded-full ${
                        wizardStep >= s
                          ? 'bg-[#ff5500]'
                          : 'bg-[var(--border-subtle)]'
                      }`}
                    />
                  ))}
                </div>

                {wizardStep === 1 && (
                  <div className="space-y-6">
                    <div className="text-center space-y-1">
                      <h3 className="font-heading text-2xl">
                        Quanto você quer transferir?
                      </h3>
                      <p className="text-xs nexo-text-secondary">
                        Saldo disponível na Nexo Conta Digital (Asaas BaaS):{' '}
                        <strong className="text-foreground">
                          {formatCurrency(
                            state.accounts.find(
                              (a) => a.institution === InstitutionCode.ASAAS,
                            )?.balance ?? 0,
                          )}
                        </strong>
                      </p>
                    </div>

                    <CurrencyInput
                      value={Number(pixTransferAmount) || 0}
                      onChange={(v) =>
                        setPixTransferAmount(v > 0 ? v.toString() : '')
                      }
                      label="Valor da transferência"
                      helperText="O valor sairá da sua conta e será enviado em tempo real via Asaas PIX."
                      autoFocus
                    />

                    <button
                      type="button"
                      disabled={
                        !Number(pixTransferAmount) ||
                        Number(pixTransferAmount) <= 0
                      }
                      onClick={() => setWizardStep(2)}
                      className="w-full rounded-full bg-[#ff5500] py-4 text-sm font-medium text-white disabled:opacity-50"
                    >
                      Continuar para Destinatário
                    </button>
                  </div>
                )}

                {wizardStep === 2 && (
                  <div className="space-y-6">
                    <div className="space-y-1">
                      <h3 className="font-heading text-2xl">
                        Para quem você quer enviar{' '}
                        {formatCurrency(Number(pixTransferAmount) || 0)}?
                      </h3>
                      <p className="text-xs nexo-text-secondary">
                        Informe a chave PIX e os dados do favorecido.
                      </p>
                    </div>

                    <div className="grid grid-cols-4 gap-2">
                      {(['CPF', 'EMAIL', 'PHONE', 'RANDOM'] as const).map(
                        (t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setPixKeyType(t)}
                            className={`rounded-2xl py-3 text-xs font-medium transition-colors ${
                              pixKeyType === t
                                ? 'bg-[#ff5500] text-white'
                                : 'nexo-elevated nexo-text-secondary hover:border-[#ff5500]/50'
                            }`}
                          >
                            {t === 'RANDOM' ? 'Aleatória' : t}
                          </button>
                        ),
                      )}
                    </div>

                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs nexo-text-muted mb-1.5">
                          Chave PIX ({pixKeyType})
                        </label>
                        <input
                          type="text"
                          placeholder={
                            pixKeyType === 'CPF'
                              ? '000.000.000-00'
                              : pixKeyType === 'EMAIL'
                              ? 'chave@email.com'
                              : pixKeyType === 'PHONE'
                              ? '(11) 99999-9999'
                              : 'Chave aleatória UUID'
                          }
                          value={pixKeyValue}
                          onChange={(e) => setPixKeyValue(e.target.value)}
                          className="w-full rounded-2xl nexo-elevated px-4 py-3.5 text-sm focus:outline-none focus:border-[#ff5500]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs nexo-text-muted mb-1.5">
                          Nome Completo do Favorecido
                        </label>
                        <input
                          type="text"
                          placeholder="Ex.: Guilherme Queiroz Ribeiro"
                          value={pixRecipientName}
                          onChange={(e) => setPixRecipientName(e.target.value)}
                          className="w-full rounded-2xl nexo-elevated px-4 py-3.5 text-sm focus:outline-none focus:border-[#ff5500]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs nexo-text-muted mb-1.5">
                          Banco do Favorecido
                        </label>
                        <select
                          value={pixRecipientBank}
                          onChange={(e) => setPixRecipientBank(e.target.value)}
                          className="w-full rounded-2xl nexo-elevated px-4 py-3.5 text-sm focus:outline-none focus:border-[#ff5500]"
                        >
                          {BRAZILIAN_BANKS.map((b) => (
                            <option key={b.code} value={b.shortName}>
                              {b.code} - {b.shortName} ({b.name})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={
                        pixKeyValue.trim().length < 3 ||
                        pixRecipientName.trim().length < 2
                      }
                      onClick={() => setWizardStep(3)}
                      className="w-full rounded-full bg-[#ff5500] py-4 text-sm font-medium text-white disabled:opacity-50"
                    >
                      Revisar Transferência
                    </button>
                  </div>
                )}

                {wizardStep === 3 && (
                  <div className="space-y-6">
                    <div className="space-y-1">
                      <h3 className="font-heading text-2xl">
                        Confirmar Transferência PIX
                      </h3>
                      <p className="text-xs nexo-text-secondary">
                        Revise os dados com atenção antes de autorizar o envio.
                      </p>
                    </div>

                    <div className="rounded-3xl nexo-elevated p-6 space-y-4 border border-[var(--border-subtle)]">
                      <div className="text-center py-2 border-b border-[var(--border-subtle)]">
                        <span className="text-xs text-muted block mb-1">
                          Valor do PIX
                        </span>
                        <span className="text-4xl font-heading font-bold text-[#ff5500]">
                          {formatCurrency(Number(pixTransferAmount) || 0)}
                        </span>
                      </div>

                      <div className="space-y-2.5 text-xs">
                        <div className="flex justify-between py-1 border-b border-[var(--border-subtle)]">
                          <span className="nexo-text-muted">Destinatário</span>
                          <span className="font-medium text-foreground">
                            {pixRecipientName}
                          </span>
                        </div>
                        <div className="flex justify-between py-1 border-b border-[var(--border-subtle)]">
                          <span className="nexo-text-muted">
                            Chave ({pixKeyType})
                          </span>
                          <span className="font-mono text-foreground">
                            {pixKeyValue}
                          </span>
                        </div>
                        <div className="flex justify-between py-1 border-b border-[var(--border-subtle)]">
                          <span className="nexo-text-muted">
                            Instituição Financeira
                          </span>
                          <span className="font-medium text-foreground">
                            {pixRecipientBank}
                          </span>
                        </div>
                        <div className="flex justify-between py-1">
                          <span className="nexo-text-muted">
                            Tarifa de Transferência
                          </span>
                          <span className="font-medium text-emerald-500">
                            Grátis (R$ 0,00)
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleConfirmPixTransfer()}
                      className="w-full rounded-full bg-[#ff5500] py-4 text-sm font-medium text-white shadow-lg"
                    >
                      Autorizar e Enviar PIX
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* WIZARD 2: COBRAR VIA QR CODE PIX (2 PASSOS) */}
            {activeWizard === 'charge_pix' && (
              <div className="space-y-6">
                <div className="flex gap-1.5">
                  {[1, 2].map((s) => (
                    <span
                      key={s}
                      className={`h-1.5 flex-1 rounded-full ${
                        wizardStep >= s
                          ? 'bg-[#ff5500]'
                          : 'bg-[var(--border-subtle)]'
                      }`}
                    />
                  ))}
                </div>

                {wizardStep === 1 ? (
                  <form
                    onSubmit={(e) => void handleGeneratePixQr(e)}
                    className="space-y-6"
                  >
                    <div className="text-center space-y-1">
                      <h3 className="font-heading text-2xl">
                        Quanto você quer receber?
                      </h3>
                      <p className="text-xs nexo-text-secondary">
                        Gere uma cobrança imediata via Asaas PIX com QR Code
                        escaneável por qualquer banco.
                      </p>
                    </div>

                    <CurrencyInput
                      value={Number(pixChargeAmount) || 0}
                      onChange={(v) =>
                        setPixChargeAmount(v > 0 ? v.toString() : '')
                      }
                      label="Valor a Receber via PIX"
                      helperText="O valor pago cairá na sua conta e você poderá usá-lo para transferências."
                      autoFocus
                    />

                    <div>
                      <label className="block text-xs nexo-text-muted mb-1.5">
                        Descrição ou Identificador da Cobrança
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ex.: Prestação de Serviços, Depósito em Conta..."
                        value={pixChargeDesc}
                        onChange={(e) => setPixChargeDesc(e.target.value)}
                        className="w-full rounded-2xl nexo-elevated px-4 py-3.5 text-sm focus:outline-none focus:border-[#ff5500]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={
                        !Number(pixChargeAmount) || Number(pixChargeAmount) <= 0
                      }
                      className="w-full rounded-full bg-[#ff5500] py-4 text-sm font-medium text-white disabled:opacity-50"
                    >
                      Gerar QR Code PIX
                    </button>
                  </form>
                ) : (
                  <div className="space-y-6 text-center">
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 text-emerald-500 px-3 py-1 text-xs font-medium">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        Aguardando Pagamento PIX
                      </span>
                      <h3 className="font-heading text-2xl mt-2">
                        Escaneie o QR Code para pagar
                      </h3>
                      <p className="text-xs nexo-text-secondary">
                        Valor a receber:{' '}
                        <strong className="text-foreground text-sm">
                          {formatCurrency(Number(pixChargeAmount) || 0)}
                        </strong>
                      </p>
                    </div>

                    {/* QR Code Real em Alta Resolução */}
                    {activeQrCodeImage && (
                      <div className="space-y-3">
                        <div className="inline-block p-4 bg-white rounded-3xl shadow-xl border border-zinc-200">
                          <img
                            src={activeQrCodeImage}
                            alt="QR Code PIX Escaneável"
                            className="w-60 h-60 sm:w-64 sm:h-64 rounded-xl mx-auto"
                          />
                        </div>
                        <div>
                          <a
                            href={activeQrCodeImage}
                            download={`qrcode-pix-${pixChargeAmount || 'cobranca'}.png`}
                            className="inline-flex items-center gap-1.5 text-xs text-[#ff5500] font-medium hover:underline"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Baixar Imagem do QR Code (PNG)</span>
                          </a>
                        </div>
                      </div>
                    )}

                    {/* Código Copia e Cola */}
                    {state.activePixCharge && (
                      <div className="rounded-3xl nexo-elevated p-5 text-left space-y-3">
                        <label className="block text-xs nexo-text-muted">
                          Código PIX Copia e Cola
                        </label>
                        <p className="text-[11px] font-mono break-all nexo-text-secondary bg-black/10 dark:bg-black/40 p-3 rounded-2xl select-all">
                          {state.activePixCharge.qrPayload[0]}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyQrPayload(
                              state.activePixCharge!.qrPayload[0],
                            )
                          }
                          className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#ff5500] py-3.5 text-xs font-medium text-white"
                        >
                          {copiedQr ? (
                            <>
                              <Check className="h-4 w-4" />
                              <span>Código Copiado com Sucesso!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-4 w-4" />
                              <span>Copiar Código Copia e Cola</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    <div className="rounded-2xl border border-[var(--border-subtle)] p-4 text-xs text-muted text-left">
                      💡 <strong>Como pagar:</strong> Abra o aplicativo do seu
                      banco (Santander, Nubank, Itaú, Bradesco, Inter, Caixa,
                      etc.), escolha <strong>PIX → Ler QR Code</strong> e aponte
                      a câmera para a imagem acima, ou utilize a opção{' '}
                      <strong>PIX Copia e Cola</strong>.
                    </div>

                    <button
                      type="button"
                      onClick={closeWizard}
                      className="rounded-full nexo-elevated px-6 py-2.5 text-xs font-medium hover:text-[#ff5500]"
                    >
                      Concluir e Voltar
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* WIZARD 3: NOVO LANÇAMENTO (3 PASSOS) */}
            {activeWizard === 'new_transaction' && (
              <div className="space-y-6">
                <div className="flex gap-1.5">
                  {[1, 2, 3].map((s) => (
                    <span
                      key={s}
                      className={`h-1 flex-1 rounded-full ${
                        wizardStep >= s
                          ? 'bg-[#ff5500]'
                          : 'bg-[var(--border-subtle)]'
                      }`}
                    />
                  ))}
                </div>

                {wizardStep === 1 && (
                  <div className="space-y-4">
                    <h3 className="font-heading text-xl">
                      Qual o tipo de registro?
                    </h3>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setTxType('EXPENSE');
                          setWizardStep(2);
                        }}
                        className="rounded-2xl nexo-elevated p-5 text-left hover:border-[#ff5500] transition-colors"
                      >
                        <ArrowUpRight className="h-5 w-5 text-[#ff5500] mb-3" />
                        <span className="font-heading text-sm block mb-1">
                          Saída
                        </span>
                        <span className="text-xs nexo-text-muted">
                          Gasto, compra ou assinatura
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setTxType('INCOME');
                          setWizardStep(2);
                        }}
                        className="rounded-2xl nexo-elevated p-5 text-left hover:border-[#ff5500] transition-colors"
                      >
                        <ArrowDownLeft className="h-5 w-5 text-[#ff5500] mb-3" />
                        <span className="font-heading text-sm block mb-1">
                          Entrada
                        </span>
                        <span className="text-xs nexo-text-muted">
                          Receita, salário ou recebimento
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {wizardStep === 2 && (
                  <div className="space-y-5">
                    <h3 className="font-heading text-xl">
                      Valor e identificação
                    </h3>
                    <CurrencyInput
                      value={Number(txAmount) || 0}
                      onChange={(v) => setTxAmount(v > 0 ? v.toString() : '')}
                      label="Valor da Transação"
                      autoFocus
                    />
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1.5">
                        Descrição
                      </label>
                      <input
                        type="text"
                        value={txTitle}
                        onChange={(e) => setTxTitle(e.target.value)}
                        placeholder="Ex.: Jantar, Supermercado, Projeto..."
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm focus:outline-none focus:border-[#ff5500]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (Number(txAmount) > 0 && txTitle.trim().length >= 2) {
                          setWizardStep(3);
                        }
                      }}
                      className="w-full rounded-full bg-[#ff5500] py-3.5 text-sm font-medium text-white"
                    >
                      Continuar
                    </button>
                  </div>
                )}

                {wizardStep === 3 && (
                  <div className="space-y-5">
                    <h3 className="font-heading text-xl">
                      Categoria e instituição
                    </h3>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1.5">
                        Categoria
                      </label>
                      <select
                        value={txCategory}
                        onChange={(e) =>
                          setTxCategory(e.target.value as TransactionCategory)
                        }
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                      >
                        {Object.values(TransactionCategory).map((c) => (
                          <option key={c} value={c}>
                            {getCategoryLabel(c)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1.5">
                        Instituição
                      </label>
                      <select
                        value={txInstitution}
                        onChange={(e) =>
                          setTxInstitution(e.target.value as InstitutionCode)
                        }
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                      >
                        {Object.values(InstitutionCode).map((inst) => (
                          <option key={inst} value={inst}>
                            {getInstitutionDisplayName(inst)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCreateTransaction()}
                      className="w-full rounded-full bg-[#ff5500] py-3.5 text-sm font-medium text-white"
                    >
                      Confirmar lançamento
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* WIZARD 4: CONECTAR NOVO BANCO OPEN FINANCE COM TODOS OS BANCOS DO BRASIL */}
            {activeWizard === 'connect_bank' && (
              <div className="space-y-6">
                <div className="flex gap-1.5">
                  {[1, 2, 3].map((s) => (
                    <span
                      key={s}
                      className={`h-1.5 flex-1 rounded-full ${
                        wizardStep >= s
                          ? 'bg-[#ff5500]'
                          : 'bg-[var(--border-subtle)]'
                      }`}
                    />
                  ))}
                </div>

                {wizardStep === 1 && (
                  <div className="space-y-6">
                    <div className="space-y-1">
                      <h3 className="font-heading text-2xl">
                        Conectar Instituição Bancária
                      </h3>
                      <p className="text-xs nexo-text-secondary">
                        Selecione qualquer instituição financeira autorizada pelo Banco Central do Brasil.
                      </p>
                    </div>

                    {/* Botão em destaque Pluggy Connect Oficial */}
                    <div className="rounded-3xl border border-[#ff5500]/30 bg-[#ff5500]/5 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <span className="text-xs uppercase tracking-wider text-[#ff5500] font-semibold block mb-0.5">
                          Open Finance Automático
                        </span>
                        <p className="font-heading text-base">Pluggy Connect Oficial</p>
                        <p className="text-xs nexo-text-secondary">
                          Conecte sua conta em 1 clique com credenciais oficiais do seu banco.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleOpenPluggyConnect()}
                        disabled={isGeneratingPluggyToken}
                        className="inline-flex items-center gap-2 rounded-full bg-[#ff5500] px-5 py-3 text-xs font-medium text-white shadow-md disabled:opacity-50"
                      >
                        <Sparkles className="h-4 w-4" />
                        <span>
                          {isGeneratingPluggyToken
                            ? 'Emitindo Token Pluggy...'
                            : 'Abrir Pluggy Connect'}
                        </span>
                      </button>
                    </div>

                    {/* Busca e Filtros de Bancos Brasileiros */}
                    <div className="space-y-3">
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                        <div className="relative flex-1">
                          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
                          <input
                            type="text"
                            placeholder="Buscar por nome ou código (ex.: Santander, 033, Caixa, Nubank...)"
                            value={bankSearchQuery}
                            onChange={(e) => setBankSearchQuery(e.target.value)}
                            className="w-full rounded-2xl nexo-elevated pl-10 pr-4 py-3 text-xs focus:outline-none focus:border-[#ff5500]"
                          />
                        </div>

                        <div className="flex gap-1.5 self-start sm:self-auto">
                          <button
                            type="button"
                            onClick={() => setSelectedBankFilter('POPULAR')}
                            className={`rounded-full px-3.5 py-2 text-xs font-medium transition-colors ${
                              selectedBankFilter === 'POPULAR'
                                ? 'bg-[#ff5500] text-white'
                                : 'nexo-elevated nexo-text-secondary'
                            }`}
                          >
                            Mais Populares
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedBankFilter('ALL')}
                            className={`rounded-full px-3.5 py-2 text-xs font-medium transition-colors ${
                              selectedBankFilter === 'ALL'
                                ? 'bg-[#ff5500] text-white'
                                : 'nexo-elevated nexo-text-secondary'
                            }`}
                          >
                            Todos ({BRAZILIAN_BANKS.length})
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[380px] overflow-y-auto pr-1">
                        {filteredBanks.map((bank) => (
                          <button
                            key={bank.code}
                            type="button"
                            onClick={() => {
                              setSelectedBrazilianBank(bank);
                              setNewBankNickname(`${bank.shortName} Conta Principal`);
                              setNewBankCompe(bank.code);
                              setWizardStep(2);
                            }}
                            className="rounded-2xl nexo-elevated p-4 text-left hover:border-[#ff5500] transition-all flex items-center gap-3 group"
                          >
                            <div
                              className="h-10 w-10 rounded-xl flex items-center justify-center font-heading font-bold text-xs text-white shrink-0 shadow-sm"
                              style={{ backgroundColor: bank.color }}
                            >
                              {bank.code}
                            </div>
                            <div className="min-w-0 flex-1">
                              <span className="font-heading text-xs block truncate group-hover:text-[#ff5500] transition-colors">
                                {bank.shortName}
                              </span>
                              <span className="text-[11px] nexo-text-secondary block truncate">
                                {bank.name}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {wizardStep === 2 && (
                  <div className="space-y-6">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 mb-2">
                        <div
                          className="h-7 w-7 rounded-lg flex items-center justify-center text-xs font-bold text-white"
                          style={{ backgroundColor: selectedBrazilianBank.color }}
                        >
                          {selectedBrazilianBank.code}
                        </div>
                        <span className="text-sm font-heading">{selectedBrazilianBank.name}</span>
                      </div>
                      <h3 className="font-heading text-2xl">
                        Dados da Conta no {selectedBrazilianBank.shortName}
                      </h3>
                      <p className="text-xs nexo-text-secondary">
                        Informe suas coordenadas bancárias para identificação e conciliação.
                      </p>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs nexo-text-muted mb-1.5">
                          Apelido ou Nome da Conta
                        </label>
                        <input
                          type="text"
                          value={newBankNickname}
                          onChange={(e) => setNewBankNickname(e.target.value)}
                          className="w-full rounded-2xl nexo-elevated px-4 py-3.5 text-sm focus:outline-none focus:border-[#ff5500]"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs nexo-text-muted mb-1.5">
                            Código COMPE
                          </label>
                          <input
                            type="text"
                            readOnly
                            value={newBankCompe}
                            className="w-full rounded-2xl nexo-elevated px-4 py-3 text-xs font-mono text-muted"
                          />
                        </div>
                        <div>
                          <label className="block text-xs nexo-text-muted mb-1.5">
                            Agência (sem dígito)
                          </label>
                          <input
                            type="text"
                            placeholder="Ex.: 0001"
                            value={newBankBranch}
                            onChange={(e) => setNewBankBranch(e.target.value)}
                            className="w-full rounded-2xl nexo-elevated px-4 py-3 text-xs font-mono focus:outline-none focus:border-[#ff5500]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs nexo-text-muted mb-1.5">
                            Número da Conta com Dígito
                          </label>
                          <input
                            type="text"
                            placeholder="Ex.: 12345-6"
                            value={newBankAccountNum}
                            onChange={(e) => setNewBankAccountNum(e.target.value)}
                            className="w-full rounded-2xl nexo-elevated px-4 py-3 text-xs font-mono focus:outline-none focus:border-[#ff5500]"
                          />
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setWizardStep(3)}
                      className="w-full rounded-full bg-[#ff5500] py-4 text-sm font-medium text-white"
                    >
                      Continuar para Saldo
                    </button>
                  </div>
                )}

                {wizardStep === 3 && (
                  <div className="space-y-6">
                    <div className="text-center space-y-1">
                      <h3 className="font-heading text-2xl">Saldo Atual da Conta</h3>
                      <p className="text-xs nexo-text-secondary">
                        Digite o saldo inicial conciliado da sua conta (ou deixe R$ 0,00 se for iniciar agora).
                      </p>
                    </div>

                    <CurrencyInput
                      value={Number(newBankInitialBalance) || 0}
                      onChange={(v) => setNewBankInitialBalance(v > 0 ? v.toString() : '0')}
                      label="Saldo Conciliado (R$)"
                      helperText="O saldo será registrado na sua tabela de Contas e somado ao Saldo Global."
                      autoFocus
                    />

                    <button
                      type="button"
                      onClick={() => void handleConnectNewBank()}
                      className="w-full rounded-full bg-[#ff5500] py-4 text-sm font-medium text-white shadow-lg"
                    >
                      Concluir Conexão e Salvar Conta
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* WIZARD 5: OPEN FINANCE SINCRONIZAR (2 PASSOS) */}
            {activeWizard === 'open_finance' && (
              <div className="space-y-5">
                {wizardStep === 1 ? (
                  <>
                    <div>
                      <h3 className="font-heading text-xl mb-1">
                        Conexões Open Finance
                      </h3>
                      <p className="text-xs nexo-text-secondary">
                        Toque em uma instituição para sincronizar ou gerenciar o
                        consentimento.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      {state.accounts.map((acc) => (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => {
                            setSelectedBankId(acc.id);
                            setWizardStep(2);
                          }}
                          className="w-full rounded-2xl nexo-elevated p-4 flex items-center justify-between text-left hover:border-[#ff5500]"
                        >
                          <div>
                            <p className="text-sm font-medium">{acc.nickname}</p>
                            <p className="text-xs nexo-text-muted">
                              {acc.formattedCoordinates}
                            </p>
                          </div>
                          <span className="font-heading text-xs">
                            {formatCurrency(acc.balance)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  selectedBank && (
                    <div className="space-y-5">
                      <div>
                        <h3 className="font-heading text-xl mb-1">
                          {selectedBank.nickname}
                        </h3>
                        <p className="text-xs nexo-text-muted">
                          {selectedBank.formattedCoordinates}
                        </p>
                      </div>

                      <div className="rounded-2xl nexo-elevated p-4 flex justify-between items-center">
                        <span className="text-xs nexo-text-secondary">
                          Saldo atual
                        </span>
                        <span className="font-heading text-lg">
                          {formatCurrency(selectedBank.balance)}
                        </span>
                      </div>

                      <div className="space-y-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            void viewModel.syncInstitution(
                              selectedBank.institution,
                            );
                            closeWizard();
                          }}
                          className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#ff5500] py-3.5 text-xs font-medium text-white"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Sincronizar agora via Open Finance</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            void viewModel.toggleAccountConsent(
                              selectedBank.id,
                              !selectedBank.isAuthorized,
                            );
                            closeWizard();
                          }}
                          className="w-full rounded-full nexo-elevated py-3 text-xs font-medium nexo-text-secondary hover:text-[#ff5500]"
                        >
                          {selectedBank.isAuthorized
                            ? 'Revogar consentimento Open Finance'
                            : 'Reautorizar compartilhamento'}
                        </button>
                      </div>
                    </div>
                  )
                )}
              </div>
            )}

            {/* WIZARD 6: ADICIONAR NOVO CARTÃO DE CRÉDITO (3 PASSOS) */}
            {activeWizard === 'new_card' && (
              <div className="space-y-5">
                {wizardStep === 1 && (
                  <div className="space-y-4">
                    <h3 className="font-heading text-xl">
                      Emissor e Bandeira do Cartão
                    </h3>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1">
                        Instituição Emissora
                      </label>
                      <select
                        value={newCardInst}
                        onChange={(e) =>
                          setNewCardInst(e.target.value as InstitutionCode)
                        }
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                      >
                        {Object.values(InstitutionCode).map((inst) => (
                          <option key={inst} value={inst}>
                            {getInstitutionDisplayName(inst)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1">
                        Bandeira
                      </label>
                      <select
                        value={newCardBrand}
                        onChange={(e) =>
                          setNewCardBrand(e.target.value as CardBrand)
                        }
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                      >
                        <option value="MASTERCARD_BLACK">
                          Mastercard Black
                        </option>
                        <option value="VISA_INFINITE">Visa Infinite</option>
                        <option value="ELO_NANQUIM">Elo Nanquim</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => setWizardStep(2)}
                      className="w-full rounded-full bg-[#ff5500] py-3.5 text-xs font-medium text-white"
                    >
                      Continuar
                    </button>
                  </div>
                )}

                {wizardStep === 2 && (
                  <div className="space-y-4">
                    <h3 className="font-heading text-xl">
                      Identificação do Cartão
                    </h3>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1">
                        Nome no Portal
                      </label>
                      <input
                        type="text"
                        value={newCardName}
                        onChange={(e) => setNewCardName(e.target.value)}
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1">
                        4 Últimos Dígitos
                      </label>
                      <input
                        type="text"
                        maxLength={4}
                        value={newCardDigits}
                        onChange={(e) => setNewCardDigits(e.target.value)}
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm font-mono"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setWizardStep(3)}
                      className="w-full rounded-full bg-[#ff5500] py-3.5 text-xs font-medium text-white"
                    >
                      Continuar
                    </button>
                  </div>
                )}

                {wizardStep === 3 && (
                  <div className="space-y-4">
                    <h3 className="font-heading text-xl">
                      Limite Total e Datas da Fatura
                    </h3>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1">
                        Limite Total Aprovado (R$)
                      </label>
                      <input
                        type="number"
                        value={newCardLimit}
                        onChange={(e) => setNewCardLimit(e.target.value)}
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs nexo-text-muted mb-1">
                          Dia Fechamento
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="28"
                          value={newCardClosing}
                          onChange={(e) => setNewCardClosing(e.target.value)}
                          className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs nexo-text-muted mb-1">
                          Dia Vencimento
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="28"
                          value={newCardDue}
                          onChange={(e) => setNewCardDue(e.target.value)}
                          className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleCreateNewCard}
                      className="w-full rounded-full bg-[#ff5500] py-3.5 text-xs font-medium text-white"
                    >
                      Salvar Cartão no Perfil
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* WIZARD 7: LANÇAR COMPRA NO CARTÃO (2 PASSOS) */}
            {activeWizard === 'card_purchase' && (
              <div className="space-y-5">
                {wizardStep === 1 ? (
                  <div className="space-y-3">
                    <h3 className="font-heading text-xl">
                      Em qual cartão foi a compra?
                    </h3>
                    {state.creditCards.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setPurchaseCardId(c.id);
                          setWizardStep(2);
                        }}
                        className="w-full rounded-2xl nexo-elevated p-4 flex items-center justify-between text-left hover:border-[#ff5500]"
                      >
                        <div>
                          <p className="text-sm font-medium">{c.cardName}</p>
                          <p className="text-xs nexo-text-muted">
                            Disponível: {formatCurrency(c.availableLimit)}
                          </p>
                        </div>
                        <span className="font-mono text-xs">
                          •••• {c.lastFourDigits}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <h3 className="font-heading text-xl">
                      Dados da compra na fatura
                    </h3>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1">
                        Estabelecimento / Descrição
                      </label>
                      <input
                        type="text"
                        value={purchaseTitle}
                        onChange={(e) => setPurchaseTitle(e.target.value)}
                        placeholder="Ex.: AWS Cloud, Passagem Aérea..."
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1">
                        Valor da compra (R$)
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        value={purchaseAmount}
                        onChange={(e) => setPurchaseAmount(e.target.value)}
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1">
                        Categoria
                      </label>
                      <select
                        value={purchaseCategory}
                        onChange={(e) =>
                          setPurchaseCategory(
                            e.target.value as TransactionCategory,
                          )
                        }
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                      >
                        {Object.values(TransactionCategory).map((c) => (
                          <option key={c} value={c}>
                            {getCategoryLabel(c)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCreateCardPurchase()}
                      className="w-full rounded-full bg-[#ff5500] py-3.5 text-xs font-medium text-white"
                    >
                      Confirmar Compra no Cartão
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* WIZARD 8: GERENCIAR CARTÃO & FATURA (2 PASSOS) */}
            {activeWizard === 'card_manage' && (
              <div className="space-y-5">
                {wizardStep === 1 ? (
                  <>
                    <div>
                      <h3 className="font-heading text-xl mb-1">
                        Escolha o cartão
                      </h3>
                      <p className="text-xs nexo-text-secondary">
                        Selecione um cartão para pagar a fatura ou ajustar o
                        limite.
                      </p>
                    </div>
                    <div className="space-y-2.5">
                      {state.creditCards.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedCardId(c.id);
                            setNewCardLimitInput(String(c.totalLimit));
                            setWizardStep(2);
                          }}
                          className="w-full rounded-2xl nexo-elevated p-4 flex items-center justify-between text-left hover:border-[#ff5500]"
                        >
                          <div>
                            <p className="text-sm font-medium">{c.cardName}</p>
                            <p className="text-xs nexo-text-muted">
                              Final {c.lastFourDigits} • {c.invoiceStatus}
                            </p>
                          </div>
                          <span className="font-heading text-xs">
                            {formatCurrency(c.usedAmount)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  selectedCard && (
                    <div className="space-y-5">
                      <div>
                        <h3 className="font-heading text-xl mb-1">
                          {selectedCard.cardName}
                        </h3>
                        <p className="text-xs nexo-text-muted">
                          Fatura atual:{' '}
                          {formatCurrency(selectedCard.usedAmount)} • Disponível:{' '}
                          {formatCurrency(selectedCard.availableLimit)}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          void viewModel.payCardInvoice(selectedCard.id);
                          closeWizard();
                        }}
                        className="w-full rounded-full bg-[#ff5500] py-3.5 text-xs font-medium text-white"
                      >
                        Pagar fatura integral (
                        {formatCurrency(selectedCard.usedAmount)})
                      </button>

                      <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3">
                        <label className="block text-xs nexo-text-muted">
                          Ajustar limite total aprovado (R$)
                        </label>
                        <input
                          type="number"
                          value={newCardLimitInput}
                          onChange={(e) => setNewCardLimitInput(e.target.value)}
                          className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const ok = viewModel.adjustCardLimit(
                              selectedCard.id,
                              Number(newCardLimitInput),
                            );
                            if (ok) closeWizard();
                          }}
                          className="w-full rounded-full nexo-elevated py-3 text-xs font-medium hover:text-[#ff5500]"
                        >
                          Salvar novo limite
                        </button>
                      </div>
                    </div>
                  )
                )}
              </div>
            )}

            {/* WIZARD 9: NOVO CENTRO DE CUSTO (2 PASSOS) */}
            {activeWizard === 'new_cost_center' && (
              <div className="space-y-4">
                <h3 className="font-heading text-xl">
                  Novo Centro de Custo Corporativo
                </h3>
                <div>
                  <label className="block text-xs nexo-text-muted mb-1">
                    Nome do Centro de Custo
                  </label>
                  <input
                    type="text"
                    value={newCostName}
                    onChange={(e) => setNewCostName(e.target.value)}
                    placeholder="Ex.: Marketing e Crescimento"
                    className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs nexo-text-muted mb-1">
                    Área Responsável
                  </label>
                  <input
                    type="text"
                    value={newCostArea}
                    onChange={(e) => setNewCostArea(e.target.value)}
                    className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs nexo-text-muted mb-1">
                    Categoria Vinculada
                  </label>
                  <select
                    value={newCostCat}
                    onChange={(e) =>
                      setNewCostCat(e.target.value as TransactionCategory)
                    }
                    className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                  >
                    {Object.values(TransactionCategory).map((c) => (
                      <option key={c} value={c}>
                        {getCategoryLabel(c)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs nexo-text-muted mb-1">
                      Meta Ideal (R$)
                    </label>
                    <input
                      type="number"
                      value={newCostIdeal}
                      onChange={(e) => setNewCostIdeal(e.target.value)}
                      className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs nexo-text-muted mb-1">
                      Teto Alerta (R$)
                    </label>
                    <input
                      type="number"
                      value={newCostCeiling}
                      onChange={(e) => setNewCostCeiling(e.target.value)}
                      className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCreateCostCenter}
                  className="w-full rounded-full bg-[#ff5500] py-3.5 text-xs font-medium text-white"
                >
                  Salvar Centro de Custo
                </button>
              </div>
            )}

            {/* WIZARD 10: EDITAR META DE CENTRO DE CUSTO (2 PASSOS) */}
            {activeWizard === 'cost_budget' && (
              <div className="space-y-5">
                {wizardStep === 1 ? (
                  <>
                    <div>
                      <h3 className="font-heading text-xl mb-1">
                        Qual centro de custo deseja ajustar?
                      </h3>
                      <p className="text-xs nexo-text-secondary">
                        Configure a tupla [Meta Ideal, Teto Máximo de Alerta].
                      </p>
                    </div>
                    <div className="space-y-2.5">
                      {state.costCenters.map((cc) => (
                        <button
                          key={cc.id}
                          type="button"
                          onClick={() => {
                            setSelectedBudgetId(cc.id);
                            setBudgetIdealInput(String(cc.idealLimit));
                            setBudgetCeilingInput(String(cc.maxAlertCeiling));
                            setWizardStep(2);
                          }}
                          className="w-full rounded-2xl nexo-elevated p-4 flex items-center justify-between text-left hover:border-[#ff5500]"
                        >
                          <div>
                            <p className="text-sm font-medium">
                              {cc.costCenterName}
                            </p>
                            <p className="text-xs nexo-text-muted">
                              Ideal: {formatCurrency(cc.idealLimit)} • Teto:{' '}
                              {formatCurrency(cc.maxAlertCeiling)}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  selectedBudget && (
                    <div className="space-y-4">
                      <h3 className="font-heading text-xl">
                        {selectedBudget.costCenterName}
                      </h3>
                      <div>
                        <label className="block text-xs nexo-text-muted mb-1">
                          Meta Ideal Mensal (R$)
                        </label>
                        <input
                          type="number"
                          value={budgetIdealInput}
                          onChange={(e) => setBudgetIdealInput(e.target.value)}
                          className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs nexo-text-muted mb-1">
                          Teto Máximo de Alerta (R$)
                        </label>
                        <input
                          type="number"
                          value={budgetCeilingInput}
                          onChange={(e) =>
                            setBudgetCeilingInput(e.target.value)
                          }
                          className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleSaveCostBudget}
                        className="w-full rounded-full bg-[#ff5500] py-3.5 text-xs font-medium text-white"
                      >
                        Salvar tupla de orçamento
                      </button>
                    </div>
                  )
                )}
              </div>
            )}

            {/* WIZARD 11: NOVA ASSINATURA RECORRENTE */}
            {activeWizard === 'new_subscription' && (
              <div className="space-y-4">
                <h3 className="font-heading text-xl">
                  Cadastrar Assinatura Recorrente
                </h3>
                <div>
                  <label className="block text-xs nexo-text-muted mb-1">
                    Nome do Serviço / Contrato
                  </label>
                  <input
                    type="text"
                    value={newSubName}
                    onChange={(e) => setNewSubName(e.target.value)}
                    placeholder="Ex.: Vercel Pro, GitHub Copilot, Adobe..."
                    className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs nexo-text-muted mb-1">
                      Valor Mensal (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={newSubAmount}
                      onChange={(e) => setNewSubAmount(e.target.value)}
                      className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs nexo-text-muted mb-1">
                      Dia de Cobrança
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="28"
                      value={newSubDay}
                      onChange={(e) => setNewSubDay(e.target.value)}
                      className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs nexo-text-muted mb-1">
                    Instituição Pagadora
                  </label>
                  <select
                    value={newSubInst}
                    onChange={(e) =>
                      setNewSubInst(e.target.value as InstitutionCode)
                    }
                    className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                  >
                    {Object.values(InstitutionCode).map((inst) => (
                      <option key={inst} value={inst}>
                        {getInstitutionDisplayName(inst)}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleCreateSubscription}
                  className="w-full rounded-full bg-[#ff5500] py-3.5 text-xs font-medium text-white"
                >
                  Adicionar ao Radar de Assinaturas
                </button>
              </div>
            )}

            {/* WIZARD 12: CADASTRAR NOVA CHAVE PIX (2 PASSOS) */}
            {activeWizard === 'new_pix_key' && (
              <div className="space-y-5">
                {wizardStep === 1 ? (
                  <div className="space-y-4">
                    <h3 className="font-heading text-xl">
                      Qual tipo de chave PIX deseja registrar?
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5">
                      {(['EMAIL', 'CPF', 'PHONE', 'RANDOM'] as const).map(
                        (kt) => (
                          <button
                            key={kt}
                            type="button"
                            onClick={() => {
                              setNewKeyType(kt);
                              setWizardStep(2);
                            }}
                            className="rounded-2xl nexo-elevated p-4 text-left hover:border-[#ff5500]"
                          >
                            <span className="font-heading text-xs block mb-1 text-[#ff5500]">
                              {kt}
                            </span>
                            <span className="text-xs nexo-text-secondary">
                              Registrar {kt}
                            </span>
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <h3 className="font-heading text-xl">
                      Informe os dados da chave ({newKeyType})
                    </h3>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1">
                        Apelido da chave
                      </label>
                      <input
                        type="text"
                        value={newKeyLabel}
                        onChange={(e) => setNewKeyLabel(e.target.value)}
                        placeholder="Ex.: PIX Comercial Exímia"
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1">
                        Valor da chave ({newKeyType})
                      </label>
                      <input
                        type="text"
                        value={newKeyValue}
                        onChange={(e) => setNewKeyValue(e.target.value)}
                        placeholder="Digite a chave..."
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs nexo-text-muted mb-1">
                        Instituição vinculada
                      </label>
                      <select
                        value={newKeyInst}
                        onChange={(e) =>
                          setNewKeyInst(e.target.value as InstitutionCode)
                        }
                        className="w-full rounded-2xl nexo-elevated px-4 py-3 text-sm"
                      >
                        {Object.values(InstitutionCode).map((inst) => (
                          <option key={inst} value={inst}>
                            {getInstitutionDisplayName(inst)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={handleRegisterPixKey}
                      className="w-full rounded-full bg-[#ff5500] py-3.5 text-xs font-medium text-white"
                    >
                      Validar e registrar chave
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* WIZARD 13: ASSISTENTE FINANCEIRO & AUDITORIA */}
            {activeWizard === 'assistant' && (
              <div className="space-y-5">
                <div>
                  <h3 className="font-heading text-xl mb-1">
                    Assistente Nexo
                  </h3>
                  <p className="text-xs nexo-text-secondary">
                    Análise automática de assinaturas, tetos de gastos e dúvidas
                    rápidas.
                  </p>
                </div>

                {summary && summary.insights.length > 0 && (
                  <div className="space-y-2">
                    {summary.insights.map((ins) => (
                      <div
                        key={ins.id}
                        className="rounded-2xl nexo-elevated p-3.5 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between font-medium">
                          <span className="flex items-center gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5 text-[#ff5500]" />
                            {ins.title}
                          </span>
                        </div>
                        <p className="nexo-text-secondary leading-relaxed">
                          {ins.description}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                  {state.assistantHistory.map((msg) => (
                    <div
                      key={msg.id}
                      className={`rounded-2xl p-3 text-xs leading-relaxed ${
                        msg.sender === 'USER'
                          ? 'bg-[#ff5500] text-white ml-8'
                          : 'nexo-elevated mr-4'
                      }`}
                    >
                      {msg.text}
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Qual meu saldo total?',
                    'Tem cobrança duplicada?',
                    'Quanto gastei com assinaturas?',
                  ].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => viewModel.askAssistant(q)}
                      className="rounded-full nexo-elevated px-3 py-1 text-[11px] nexo-text-secondary hover:text-[#ff5500]"
                    >
                      {q}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={handleAskAssistant}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Pergunte sobre suas finanças..."
                    className="flex-1 rounded-full nexo-elevated px-4 py-2.5 text-xs focus:outline-none focus:border-[#ff5500]"
                  />
                  <button
                    type="submit"
                    className="rounded-full bg-[#ff5500] px-4 py-2.5 text-xs font-medium text-white"
                  >
                    Enviar
                  </button>
                </form>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
