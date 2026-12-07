import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { PixKeyValidator } from '@nexo/domain/entities/pix-operation.entity';
import { DEMO_STATEMENT } from '../data/demo-fixtures';
import { CONSOLE_ROLE_RESOLVER } from '../config/console-role-resolver';
import type { NexoRole } from '../models/rbac';
import { AuditTrailService } from './audit-trail.service';
import { AuthService, NO_CONSOLE_ROLE_MESSAGE } from './auth.service';
import { BankingApiService } from './banking-api.service';
import { FinanceStoreService } from './finance-store.service';
import { RiskMonitorService } from './risk-monitor.service';

describe('núcleo compartilhado com o Next (@nexo/domain)', () => {
  it('reaproveita o PixKeyValidator do domínio', () => {
    expect(PixKeyValidator.validate('EMAIL', 'Contato@Nexo.com').isRight()).toBe(true);
    expect(PixKeyValidator.validate('CPF', '123').isLeft()).toBe(true);
  });
});

describe('serviços do console', () => {
  let serverRole: NexoRole | null = null;
  beforeEach(() => {
    sessionStorage.clear();
    serverRole = null;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CONSOLE_ROLE_RESOLVER, useValue: async (token: string) => (token === 't' ? serverRole : null) },
      ],
    });
  });

  it('AuthService: papel vem do BFF e conta sem papel é recusada', async () => {
    const auth = TestBed.inject(AuthService);
    const user = { uid: 'x', email: 'x@y.com', displayName: null, getIdToken: async () => 't' };

    serverRole = 'admin_banco';
    await auth.adoptFirebaseUser(user);
    expect(auth.role()).toBe('admin_banco');

    serverRole = null;
    await expect(auth.adoptFirebaseUser(user)).rejects.toThrow(NO_CONSOLE_ROLE_MESSAGE);
    expect(auth.isAuthenticated()).toBe(false);
    expect(await auth.getIdToken()).toBeNull();
  });

  it('AuthService: demonstração não tem token e sobrevive ao recarregar', async () => {
    const auth = TestBed.inject(AuthService);
    auth.startDemo('admin_banco');
    expect(await auth.getIdToken()).toBeNull();
    expect(JSON.parse(sessionStorage.getItem('nexo.console.demo-session')!).role).toBe('admin_banco');
  });

  it('BankingApiService em demonstração não chama o BFF', async () => {
    TestBed.inject(AuthService).startDemo('operador_tesouraria');
    const api = TestBed.inject(BankingApiService);
    const result = await firstValueFrom(api.createPixTransfer({ amount: 10, pixKey: 'a@b.com', pixKeyType: 'EMAIL', description: 'x' }));
    expect(result.provider).toBe('DEMO');
  });

  it('RiskMonitorService sinaliza madrugada, valor alto e contraparte nova', () => {
    const risk = TestBed.inject(RiskMonitorService);
    const created = risk.evaluate(DEMO_STATEMENT.transactions, {
      perTransferLimitBrl: 5_000,
      knownCounterparts: new Set(['fornecedor beta', 'energia distribuidora']),
    });
    const suspicious = created.find((a) => a.transactionId === 'demo-tx-4');
    expect(suspicious?.level).toBe('high');
    expect(risk.decide(suspicious!.id, 'blocked')).toBe(true);
    expect(risk.decide(suspicious!.id, 'approved')).toBe(false);
  });

  it('RiskMonitorService trata data inválida como suspeita', () => {
    const risk = TestBed.inject(RiskMonitorService);
    const { score, reasons } = risk.score(
      { id: 'x', title: 'PIX', merchantName: 'Conhecido', amount: -10, type: 'PIX_TRANSFER', categoryLabel: '', dateIso: 'lixo' },
      { perTransferLimitBrl: 5_000, knownCounterparts: new Set(['conhecido']) },
    );
    expect(score).toBeGreaterThanOrEqual(40);
    expect(reasons).toContain('Data da operação inválida');
  });

  it('RiskMonitorService não trata contraparte em branco como conhecida', () => {
    const risk = TestBed.inject(RiskMonitorService);
    const { reasons } = risk.score(
      { id: 'y', title: 'PIX', merchantName: '   ', amount: -10, type: 'PIX_TRANSFER', categoryLabel: '', dateIso: '2026-12-07T15:00:00Z' },
      { perTransferLimitBrl: 5_000, knownCounterparts: new Set(['']) },
    );
    expect(reasons).toContain('Contraparte sem identificação');
  });

  it('FinanceStoreService: troca de usuário limpa dados, trilha local e carga em andamento', async () => {
    const auth = TestBed.inject(AuthService);
    auth.startDemo('admin_banco');
    const store = TestBed.inject(FinanceStoreService);
    const audit = TestBed.inject(AuditTrailService);
    TestBed.tick();
    store.load();
    await new Promise((r) => setTimeout(r, 300));
    expect(store.state()).toBe('ready');
    audit.recordSecurity('evento-do-primeiro-usuario');

    store.load(); // carga em andamento no momento da troca
    auth.startDemo('operador_tesouraria');
    TestBed.tick();
    expect(store.statement()).toBeNull();
    expect(audit.entries().some((e) => e.action === 'evento-do-primeiro-usuario')).toBe(false);

    await new Promise((r) => setTimeout(r, 300));
    expect(store.statement()).toBeNull(); // resposta atrasada descartada
    expect(store.state()).toBe('idle');
  });

  it('FinanceStoreService calcula KPIs com computed()', async () => {
    TestBed.inject(AuthService).startDemo('admin_banco');
    const store = TestBed.inject(FinanceStoreService);
    store.load();
    await new Promise((r) => setTimeout(r, 300));
    expect(store.state()).toBe('ready');
    expect(store.totalBalance()).toBeCloseTo(173_250.37);
    expect(store.dailyRemaining()).toBe(16_520);
    store.registerOutflow(520);
    expect(store.dailyRemaining()).toBe(16_000);
  });
});
