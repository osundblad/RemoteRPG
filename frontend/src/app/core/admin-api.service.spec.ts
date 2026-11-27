import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { setupHttp } from '../../testing/http';
import { AdminApiService } from './admin-api.service';
import { setTabParticipant } from './tab-login';

describe('AdminApiService', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    setTabParticipant(null);
  });
  const setup = () => setupHttp(AdminApiService);

  it('name the tab login in download and image URLs, which a plain link or <img> cannot send as a header', () => {
    const { api } = setup();
    expect(api.exportSessionUrl('s1')).toBe('/api/admin/sessions/s1/export');

    setTabParticipant('p1');
    expect(api.adminImageUrl('s1', 'i1', 64)).toBe(
      '/api/admin/sessions/s1/images/i1/data?size=64&participant=p1',
    );
    expect(api.exportSessionUrl('s1')).toBe('/api/admin/sessions/s1/export?participant=p1');
  });

  it('imports pictures into a campaign as the kind given', () => {
    const { api, http } = setup();
    const file = new File(['png'], 'orc.png');

    api.importImages('s1', file, 'OBJECT').subscribe();

    http.expectOne('/api/admin/sessions/s1/images/import?type=OBJECT');
  });
});
