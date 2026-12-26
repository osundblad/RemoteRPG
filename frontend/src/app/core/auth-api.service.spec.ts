import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { setupHttp } from '../../testing/http';
import { AuthApiService, trashedCampaignUrl } from './auth-api.service';

describe('AuthApiService', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());
  const setup = () => setupHttp(AuthApiService);

  it("asks what deleting the user's own account takes with it, and deletes it", () => {
    const { api, http } = setup();

    api.accountDeletion().subscribe();
    expect(http.expectOne('/api/me/account').request.method).toBe('GET');
    api.deleteAccount(null).subscribe();
    expect(http.expectOne('/api/me/account').request.method).toBe('DELETE');
    api.deleteAccount('DELETE').subscribe();
    expect(http.expectOne('/api/me/account?shared=DELETE').request.method).toBe('DELETE');
  });

  it("reads and saves the user's own settings", () => {
    const { api, http } = setup();

    api.userSettings().subscribe();
    expect(http.expectOne('/api/me/settings').request.method).toBe('GET');
    api.saveUserSettings({ newCampaignTools: ['DRAW'] }).subscribe();
    const save = http.expectOne('/api/me/settings').request;
    expect(save.method).toBe('PUT');
    expect(save.body).toEqual({ newCampaignTools: ['DRAW'] });
  });

  it("creates a campaign with a guest's tools, and without any for a signed-in user", () => {
    const { api, http } = setup();

    api.createSession('Lost Mine', 'Morgan', ['DRAW', 'SHEET']).subscribe();
    expect(http.expectOne('/api/sessions').request.body).toEqual({
      sessionName: 'Lost Mine',
      displayName: 'Morgan',
      tools: ['DRAW', 'SHEET'],
    });
    api.createSession('Lost Mine', null).subscribe();
    expect(http.expectOne('/api/sessions').request.body).toEqual({
      sessionName: 'Lost Mine',
      displayName: null,
    });
  });

  it('enters one of the account’s logins, as a player when asked', () => {
    const { api, http } = setup();

    api.enterLogin('p 1/2', true).subscribe();

    const request = http.expectOne((r) => r.url === '/api/me/logins/p%201%2F2');
    expect(request.request.method).toBe('POST');
    expect(request.request.params.get('asPlayer')).toBe('true');
  });

  it('deletes the campaign of a login, told first what goes with it', () => {
    const { api, http } = setup();

    api.campaignDeletion('p 1').subscribe();
    const asked = http.expectOne('/api/me/logins/p%201/campaign/deletion');
    expect(asked.request.method).toBe('GET');

    api.deleteCampaign('p 1').subscribe();
    expect(http.expectOne('/api/me/logins/p%201/campaign').request.method).toBe('DELETE');
  });

  it('restores a campaign from the trash, or deletes it for good after a last download', () => {
    const { api, http } = setup();

    api.trash().subscribe();
    expect(http.expectOne('/api/me/trash').request.method).toBe('GET');
    api.restoreCampaign('p 1').subscribe();
    expect(http.expectOne('/api/me/logins/p%201/campaign/restore').request.method).toBe('POST');
    api.deleteCampaignForGood('p 1').subscribe();
    expect(http.expectOne('/api/me/logins/p%201/campaign/for-good').request.method).toBe('DELETE');
    expect(trashedCampaignUrl('p 1')).toBe('/api/me/logins/p%201/campaign/trash-export');
  });

  it('renames a campaign from its row', () => {
    const { api, http } = setup();

    api.renameCampaign('p 1', 'Dark Woods').subscribe();
    const { method, body } = http.expectOne('/api/me/logins/p%201/campaign/name').request;
    expect([method, body]).toEqual(['PUT', { name: 'Dark Woods' }]);
  });

  it('archives a campaign for the caller, and leaves one', () => {
    const { api, http } = setup();

    api.archiveCampaign('p 1', true).subscribe();
    const archived = http.expectOne('/api/me/logins/p%201/campaign/archived?archived=true');
    expect(archived.request.method).toBe('PUT');
    api.leaveCampaign('p 1').subscribe();
    expect(http.expectOne('/api/me/logins/p%201/campaign/leave').request.method).toBe('POST');
  });

  it('accepts a campaign offered to the caller, and says no to one', () => {
    const { api, http } = setup();

    api.acceptCampaign('p 1').subscribe();
    api.declineCampaign('p 1').subscribe();
    const answers = http.match('/api/me/logins/p%201/campaign/offer');
    expect(answers.map((a) => a.request.method)).toEqual(['POST', 'DELETE']);
  });

  it('asks for a new rejoin key with a POST, as it voids the one before', () => {
    const { api, http } = setup();

    api.rejoinKey('s1', 'p1').subscribe();

    const request = http.expectOne('/api/sessions/s1/participants/p1/rejoin-key');
    expect(request.request.method).toBe('POST');
  });

  it("asks for an invite's campaign with the code as a parameter, which the access log leaves out", () => {
    const { api, http } = setup();

    api.invite('AB/CD 12').subscribe();

    const request = http.expectOne((r) => r.url === '/api/sessions/invite');
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('code')).toBe('AB/CD 12');
    expect(request.request.urlWithParams).toBe('/api/sessions/invite?code=AB/CD%2012');
  });

  it('joins a campaign by its code, coming back with a key when there is one', () => {
    const { api, http } = setup();

    api.joinSession('CODE1234', 'Cara').subscribe();
    api.joinSession('CODE1234', null, 'key').subscribe();

    const [fresh, back] = http.match('/api/sessions/join');
    expect(fresh.request.body).toEqual({
      joinCode: 'CODE1234',
      displayName: 'Cara',
      rejoinKey: null,
    });
    expect(back.request.body).toEqual({
      joinCode: 'CODE1234',
      displayName: null,
      rejoinKey: 'key',
    });
  });
});
