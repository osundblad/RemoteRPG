import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiService } from './api.service';
import { setTabParticipant } from './tab-login';

describe('ApiService image and download URLs', () => {
  afterEach(() => setTabParticipant(null));

  function api(): ApiService {
    TestBed.configureTestingModule({ providers: [provideHttpClient()] });
    return TestBed.inject(ApiService);
  }

  it('name the tab login, which an <img>, fetch or plain link cannot send as a header', () => {
    const service = api();
    expect(service.imageUrl('s1', 'i1')).toBe('/api/sessions/s1/images/i1');
    expect(service.exportSessionUrl('s1')).toBe('/api/admin/sessions/s1/export');

    setTabParticipant('p1');
    expect(service.imageUrl('s1', 'i1')).toBe('/api/sessions/s1/images/i1?participant=p1');
    expect(service.imageUrl('s1', 'i1', 128)).toBe(
      '/api/sessions/s1/images/i1?size=128&participant=p1',
    );
    expect(service.adminImageUrl('s1', 'i1', 64)).toBe(
      '/api/admin/sessions/s1/images/i1/data?size=64&participant=p1',
    );
    expect(service.exportSessionUrl('s1')).toBe('/api/admin/sessions/s1/export?participant=p1');
  });
});
