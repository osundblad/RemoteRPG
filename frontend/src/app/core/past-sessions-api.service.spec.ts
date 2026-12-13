import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { setupHttp } from '../../testing/http';
import { PastSessionsApiService } from './past-sessions-api.service';

describe('PastSessionsApiService', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());
  const setup = () => setupHttp(PastSessionsApiService);
  const from = '2026-12-20T16:00:00Z';
  const to = '2026-12-20T23:00:00Z';

  it('asks for the past sessions, and one’s log by its time span', () => {
    const { api, http } = setup();

    api.list('s 1').subscribe();
    expect(http.expectOne('/api/sessions/s%201/past-sessions').request.method).toBe('GET');

    api.log('s1', from, to).subscribe();
    const log = http.expectOne((r) => r.url === '/api/sessions/s1/past-sessions/log');
    expect(log.request.method).toBe('GET');
    expect([log.request.params.get('from'), log.request.params.get('to')]).toEqual([from, to]);
  });

  it('deletes a log and puts it back, as the GM', () => {
    const { api, http } = setup();

    api.delete('s1', from, to).subscribe();
    const deleted = http.expectOne('/api/sessions/s1/past-sessions/delete');
    expect(deleted.request.method).toBe('POST');
    expect(deleted.request.body).toEqual({ from, to });

    api.restore('s1', '2026-12-21T12:00:00Z').subscribe();
    const restored = http.expectOne('/api/sessions/s1/past-sessions/restore');
    expect(restored.request.method).toBe('POST');
    expect(restored.request.body).toEqual({ deletedAt: '2026-12-21T12:00:00Z' });
  });
});
