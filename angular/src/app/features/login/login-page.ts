import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router } from '@angular/router';
import { NEXO_ROLES, type NexoRole, ROLE_LABELS } from '../../core/models/rbac';
import { AuthService } from '../../core/services/auth.service';

const ROLE_DESCRIPTIONS: Readonly<Record<NexoRole, string>> = {
  admin_banco: 'Tudo, incluindo status do sistema e antifraude.',
  analista_risco: 'Fila antifraude e auditoria.',
  operador_tesouraria: 'PIX, extrato e dashboard. Sem antifraude.',
};

/** Só aceita caminhos internos: evita redirecionamento aberto via `returnUrl`. */
export function safeReturnUrl(value: string | null | undefined): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/dashboard';
}

@Component({
  selector: 'nexo-login-page',
  imports: [
    ReactiveFormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './login-page.html',
  styleUrl: './login-page.css',
})
export class LoginPage {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Query params ligados por `withComponentInputBinding()`. */
  readonly returnUrl = input<string>();
  readonly motivo = input<string>();

  protected readonly roles = NEXO_ROLES;
  protected readonly roleLabels = ROLE_LABELS;
  protected readonly roleDescriptions = ROLE_DESCRIPTIONS;
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly hidePassword = signal(true);

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
  });

  protected async submit(): Promise<void> {
    if (this.form.invalid || this.loading()) {
      this.form.markAllAsTouched();
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    try {
      const { email, password } = this.form.getRawValue();
      await this.auth.signInWithEmail(email, password);
      await this.router.navigateByUrl(safeReturnUrl(this.returnUrl()));
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Não foi possível entrar.');
      this.form.controls.password.reset();
    } finally {
      this.loading.set(false);
    }
  }

  protected async enterDemo(role: NexoRole): Promise<void> {
    this.auth.startDemo(role);
    await this.router.navigateByUrl(safeReturnUrl(this.returnUrl()));
  }
}
