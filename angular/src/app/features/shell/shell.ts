import { BreakpointObserver } from '@angular/cdk/layout';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { map } from 'rxjs';
import type { NexoRole } from '../../core/models/rbac';
import { AuthService } from '../../core/services/auth.service';
import { RiskMonitorService } from '../../core/services/risk-monitor.service';
import { ThemeService } from '../../core/services/theme.service';

interface NavItem {
  readonly path: string;
  readonly label: string;
  readonly icon: string;
  /** Sem `roles`, todos os papéis veem o item. */
  readonly roles?: readonly NexoRole[];
}

export const NAV_ITEMS: readonly NavItem[] = [
  { path: '/dashboard', label: 'Dashboard', icon: 'space_dashboard' },
  { path: '/pix', label: 'PIX', icon: 'currency_exchange' },
  { path: '/extrato', label: 'Extrato', icon: 'receipt_long' },
  { path: '/antifraude', label: 'Antifraude', icon: 'gpp_maybe', roles: ['admin_banco', 'analista_risco'] },
  { path: '/auditoria', label: 'Auditoria', icon: 'policy' },
  { path: '/arquitetura-angular', label: 'Arquitetura Angular', icon: 'school' },
];

/** Layout corporativo: sidenav responsiva e toolbar com ambiente, usuário e papel. */
@Component({
  selector: 'nexo-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatSidenavModule,
    MatToolbarModule,
    MatListModule,
    MatIconModule,
    MatButtonModule,
    MatTooltipModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.html',
  styleUrl: './shell.css',
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  private readonly router = inject(Router);

  protected readonly isHandset = toSignal(
    inject(BreakpointObserver).observe('(max-width: 899px)').pipe(map((r) => r.matches)),
    { initialValue: false },
  );

  protected readonly pendingAlerts = toSignal(inject(RiskMonitorService).pendingCount$, {
    initialValue: 0,
  });

  protected readonly navItems = computed(() =>
    NAV_ITEMS.filter((item) => !item.roles || this.auth.hasAnyRole(item.roles)),
  );

  protected readonly environmentLabel = computed(() => (this.auth.isDemo() ? 'DEMO' : 'PROD'));

  protected async logout(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigate(['/login']);
  }
}
