import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import type { AuditTrailEntry } from '../../core/models/audit';
import { AuditTrailService } from '../../core/services/audit-trail.service';

export type OutcomeFilter = AuditTrailEntry['outcome'] | 'all';

/** Trilha gerada pelo `correlationAuditInterceptor` e pelos eventos de segurança. */
@Component({
  selector: 'nexo-auditoria-page',
  imports: [FormsModule, DatePipe, MatCardModule, MatTableModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './auditoria-page.html',
  styleUrl: './auditoria-page.css',
})
export class AuditoriaPage {
  protected readonly audit = inject(AuditTrailService);

  /** Ligados por two-way binding `[(ngModel)]` no template. */
  protected readonly outcome = signal<OutcomeFilter>('all');
  protected readonly correlation = signal('');

  protected readonly columns = ['time', 'category', 'action', 'status', 'duration', 'correlation'];

  protected readonly filtered = computed(() => {
    const outcome = this.outcome();
    const term = this.correlation().trim().toLowerCase();
    return this.audit
      .entries()
      .filter((e) => outcome === 'all' || e.outcome === outcome)
      .filter((e) => !term || (e.correlationId ?? '').toLowerCase().includes(term));
  });
}
