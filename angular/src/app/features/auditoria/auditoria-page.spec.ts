import { TestBed } from '@angular/core/testing';
import { AuditTrailService } from '../../core/services/audit-trail.service';
import { consoleTestProviders } from '../../testing/test-helpers';
import { AuditoriaPage } from './auditoria-page';

describe('AuditoriaPage', () => {
  it('filtra por resultado e correlationId', async () => {
    TestBed.configureTestingModule({ providers: consoleTestProviders() });
    const audit = TestBed.inject(AuditTrailService);
    audit.record({ category: 'http', action: 'GET /a', correlationId: 'abc-111', method: 'GET', url: '/a', status: 200, durationMs: 5, outcome: 'success' });
    audit.record({ category: 'http', action: 'POST /b', correlationId: 'xyz-222', method: 'POST', url: '/b', status: 403, durationMs: 9, outcome: 'refused' });
    const fixture = TestBed.createComponent(AuditoriaPage);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('tr.mat-mdc-row')).toHaveLength(2);

    const input = el.querySelector<HTMLInputElement>('[data-testid=correlation-filter]')!;
    input.value = 'xyz';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(el.querySelectorAll('tr.mat-mdc-row')).toHaveLength(1);
    expect(el.textContent).toContain('POST /b');
  });
});
