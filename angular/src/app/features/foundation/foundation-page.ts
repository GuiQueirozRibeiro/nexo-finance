import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ROLE_LABELS, NEXO_ROLES, type NexoRole } from '../../core/models/rbac';
import { AuthService } from '../../core/services/auth.service';
import { FinanceStoreService } from '../../core/services/finance-store.service';
import { BrlCurrencyPipe } from '../../shared/pipes/brl-currency.pipe';
import { KpiCard } from '../../shared/components/kpi-card/kpi-card';

/**
 * Página provisória do Bloco 2: prova que a fundação funciona (sessão demo,
 * store com Signals, pipes e componentes). Sai quando o shell do Bloco 3 entrar.
 */
@Component({
  selector: 'nexo-foundation-page',
  imports: [MatButtonModule, KpiCard, BrlCurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page">
      <header>
        <h1>Nexo Console <span class="accent">corporativo</span></h1>
        <p>Fundação Angular 22: standalone, zoneless, Signals e Material.</p>
      </header>

      @if (auth.session(); as session) {
        <p>Sessão: <strong>{{ session.displayName }}</strong></p>
        <section class="grid">
          <nexo-kpi-card label="Saldo total" [value]="store.totalBalance() | brlCurrency" />
          <nexo-kpi-card label="Entradas" [value]="store.incomeTotal() | brlCurrency" trend="up" hint="Últimos dias" />
          <nexo-kpi-card label="Saídas" [value]="store.outflowTotal() | brlCurrency" trend="down" hint="Últimos dias" />
          <nexo-kpi-card label="Limite restante hoje" [value]="store.dailyRemaining() | brlCurrency" />
        </section>
        <button mat-button type="button" (click)="auth.signOut()">Sair</button>
      } @else {
        <p>Escolha um perfil para o Modo Demonstração:</p>
        <div class="roles">
          @for (role of roles; track role) {
            <button mat-flat-button type="button" (click)="enter(role)">{{ labels[role] }}</button>
          }
        </div>
      }
      <p class="state">Estado dos dados: {{ stateLabel() }}</p>
    </main>
  `,
  styles: `
    .page { max-width: 960px; margin: 0 auto; padding: 32px 16px; display: flex; flex-direction: column; gap: 16px; }
    .accent { color: var(--nexo-orange); }
    .grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); }
    .roles { display: flex; flex-wrap: wrap; gap: 8px; }
    .state { color: var(--nexo-muted); font-size: 0.8rem; }
  `,
})
export class FoundationPage {
  protected readonly auth = inject(AuthService);
  protected readonly store = inject(FinanceStoreService);
  protected readonly roles = NEXO_ROLES;
  protected readonly labels = ROLE_LABELS;
  protected readonly stateLabel = computed(() => this.store.state());

  constructor() {
    if (this.auth.isAuthenticated()) this.store.load();
  }

  protected enter(role: NexoRole): void {
    this.auth.startDemo(role);
    this.store.load();
  }
}
