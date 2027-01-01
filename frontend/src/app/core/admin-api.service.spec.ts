import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { setupHttp } from '../../testing/http';
import { AdminApiService } from './admin-api.service';
import { setTabParticipant } from './tab-login';
import { ImageInfo } from './models';

describe('AdminApiService', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    setTabParticipant(null);
  });
  const setup = () => setupHttp(AdminApiService);

  it('reads, puts up, changes, takes down and puts back the notices of the home page', () => {
    const { api, http } = setup();
    const notice = { level: 'WARNING', text: 'Restart at 18:00', takeDownAt: null } as const;
    const sent = (method: string, url: string) => http.expectOne({ method, url }).request.body;

    api.siteNotices().subscribe();
    expect(sent('GET', '/api/admin/notices')).toBeNull();
    api.putUpNotice(notice).subscribe();
    expect(sent('POST', '/api/admin/notices')).toEqual(notice);
    api.changeNotice('n1', notice).subscribe();
    expect(sent('PUT', '/api/admin/notices/n1')).toEqual(notice);
    api.takeDownNotice('n1').subscribe();
    expect(sent('DELETE', '/api/admin/notices/n1')).toBeNull();
    api.putBackNotice('n1').subscribe();
    expect(sent('POST', '/api/admin/notices/n1/put-back')).toBeNull();
  });

  it('reads and saves which messages the admin gets on Telegram, and sends one to try', () => {
    const { api, http } = setup();

    api.adminMessages().subscribe();
    expect(http.expectOne('/api/admin/messages').request.method).toBe('GET');
    api.setOutageMessages(false).subscribe();
    const saved = http.expectOne('/api/admin/messages').request;
    expect([saved.method, saved.body]).toEqual(['PUT', { outages: false }]);
    api.sendTestMessage().subscribe();
    expect(http.expectOne('/api/admin/messages/test').request.method).toBe('POST');
  });

  it("asks what deleting a user's account takes with it, and deletes it", () => {
    const { api, http } = setup();

    api.userDeletion('u1').subscribe();
    expect(http.expectOne('/api/admin/users/u1/deletion').request.method).toBe('GET');
    api.deleteUser('u1', null).subscribe();
    expect(http.expectOne('/api/admin/users/u1').request.method).toBe('DELETE');
    api.deleteUser('u1', 'LEAVE').subscribe();
    expect(http.expectOne('/api/admin/users/u1?shared=LEAVE').request.method).toBe('DELETE');
  });

  it('counts the campaigns nobody owns', () => {
    const { api, http } = setup();

    api.ownerlessCampaigns().subscribe();
    expect(http.expectOne('/api/admin/sessions/ownerless').request.method).toBe('GET');
  });

  it('renames a campaign, asks who it can be given to, and gives it to one of them', () => {
    const { api, http } = setup();

    api.renameCampaign('s1', 'Dark Woods').subscribe();
    const renamed = http.expectOne('/api/admin/sessions/s1/name').request;
    expect([renamed.method, renamed.body]).toEqual(['PUT', { name: 'Dark Woods' }]);
    api.newOwnerChoices('s1').subscribe();
    expect(http.expectOne('/api/admin/sessions/s1/new-owners').request.method).toBe('GET');
    api.setCampaignOwner('s1', 'u1').subscribe();
    const given = http.expectOne('/api/admin/sessions/s1/owner').request;
    expect([given.method, given.body]).toEqual(['PUT', { userId: 'u1' }]);
  });

  it('asks what deleting a campaign takes with it, and deletes it', () => {
    const { api, http } = setup();

    api.sessionDeletion('s1').subscribe();
    expect(http.expectOne('/api/admin/sessions/s1/deletion').request.method).toBe('GET');
    api.deleteAdminSession('s1').subscribe();
    expect(http.expectOne('/api/admin/sessions/s1').request.method).toBe('DELETE');
  });

  it('lists the trash, restores a campaign from it, and deletes one for good', () => {
    const { api, http } = setup();

    api.trashedSessions().subscribe();
    expect(http.expectOne('/api/admin/sessions/trash').request.method).toBe('GET');
    api.restoreSession('s1').subscribe();
    expect(http.expectOne('/api/admin/sessions/s1/restore').request.method).toBe('POST');
    api.deleteSessionForGood('s1').subscribe();
    expect(http.expectOne('/api/admin/sessions/s1/for-good').request.method).toBe('DELETE');
  });

  it('name the tab login in download and image URLs, which a plain link or <img> cannot send as a header', () => {
    const { api } = setup();
    expect(api.exportSessionUrl('s1')).toBe('/api/admin/sessions/s1/export');

    setTabParticipant('p1');
    expect(api.adminImageUrl('s1', 'i1', 64)).toBe(
      '/api/admin/sessions/s1/images/i1/data?size=64&participant=p1',
    );
    expect(api.exportSessionUrl('s1')).toBe('/api/admin/sessions/s1/export?participant=p1');
  });

  it("reads a campaign's pictures and their numbers, and deletes the unused ones given", () => {
    const { api, http } = setup();

    api.campaignPictures('s1').subscribe();
    expect(http.expectOne('/api/admin/sessions/s1/pictures').request.method).toBe('GET');
    api.picturesSummary('s1').subscribe();
    expect(http.expectOne('/api/admin/sessions/s1/pictures/summary').request.method).toBe('GET');
    api.deleteUnusedImages('s1', ['i1', 'i2']).subscribe();
    const request = http.expectOne('/api/admin/sessions/s1/images/delete-unused');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ ids: ['i1', 'i2'] });
  });

  it('imports pictures into a campaign as the kind given', () => {
    const { api, http } = setup();
    const file = new File(['png'], 'orc.png');

    api.importImages('s1', file, 'OBJECT').subscribe();

    http.expectOne('/api/admin/sessions/s1/images/import?type=OBJECT');
  });
  it('reads a picture as a file, puts a smaller one in its place, and takes that back', async () => {
    const { api, http } = setup();
    const waiting = api.imageFile('s1', {
      id: 'i1',
      name: 'Orc',
      contentType: 'image/png',
    } as ImageInfo);
    http
      .expectOne((r) => r.url.startsWith('/api/admin/sessions/s1/images/i1/data'))
      .flush(new Blob(['png']));
    const file = await waiting;
    expect([file.name, file.type, file.size]).toEqual(['Orc', 'image/png', 3]);

    api.makeImageSmaller('s1', 'i1', file).subscribe();
    const sent = http.expectOne('/api/admin/sessions/s1/images/i1/smaller').request;
    expect((sent.body as FormData).get('file')).toBeInstanceOf(File);

    api.putOriginalImageBack('s1', 'i2', 'i1').subscribe();
    http.expectOne('/api/admin/sessions/s1/images/i2/original/i1');
  });
});
