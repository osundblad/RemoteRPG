import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';
import { NoticeService } from '../ui/notices';
import { BoardTool } from './board-tools';
import { FIRST_RETRY_MS } from './auth.service';
import { AuthStatus, UserSettings } from './models';
import { BROWSER_TOOLS_KEY, MOVED_TO_ACCOUNT, ToolDefaults } from './tool-defaults';

const guest: AuthStatus = { loginRequired: false, canHost: true, email: null };
const user: AuthStatus = { loginRequired: true, canHost: true, email: 'a@example.com' };

/** The defaults over a server that answers as given; the account starts with {@code account}. */
function setup(
  status: AuthStatus,
  account: BoardTool[] | null = null,
  save: (s: UserSettings) => Observable<UserSettings> = (s) => of(s),
) {
  const api = {
    authStatus: vi.fn(() => of(status)),
    userSettings: vi.fn(() => of({ newCampaignTools: account })),
    saveUserSettings: vi.fn(save),
  };
  TestBed.configureTestingModule({ providers: [...provideApi(api)] });
  return {
    defaults: TestBed.inject(ToolDefaults),
    api,
    notices: () => TestBed.inject(NoticeService).notices(),
  };
}

describe('ToolDefaults', () => {
  afterEach(() => localStorage.clear());

  it("starts a guest's campaigns with Draw, and sends nothing until they choose", async () => {
    const { defaults, api } = setup(guest);
    await defaults.load();
    expect(defaults.tools()).toEqual(['DRAW']);
    expect(defaults.known()).toBe(true);
    expect(defaults.forNewGuestCampaign()).toBeUndefined();
    expect(api.userSettings).not.toHaveBeenCalled();
  });

  it("keeps a guest's choice in this browser, in the tools' order, and sends it with a new campaign", async () => {
    const { defaults, api } = setup(guest);
    await defaults.save(['SHEET', 'DRAW']);
    expect(defaults.tools()).toEqual(['DRAW', 'SHEET']);
    expect(JSON.parse(localStorage.getItem(BROWSER_TOOLS_KEY)!)).toEqual(['DRAW', 'SHEET']);
    expect(defaults.forNewGuestCampaign()).toEqual(['DRAW', 'SHEET']);
    expect(defaults.savedWithAccount()).toBe(false);
    expect(api.saveUserSettings).not.toHaveBeenCalled();
  });

  it("reads a browser's kept tools, leaving out what is not a tool", () => {
    localStorage.setItem(BROWSER_TOOLS_KEY, JSON.stringify(['NOTES', 'JUKEBOX', 7]));
    expect(setup(guest).defaults.tools()).toEqual(['NOTES']);
  });

  it("reads a signed-in user's from their account, and saves there", async () => {
    const { defaults, api } = setup(user, ['WALLS']);
    expect(defaults.known()).toBe(false);
    await defaults.load();
    expect(defaults.known()).toBe(true);
    expect(defaults.savedWithAccount()).toBe(true);
    expect(defaults.tools()).toEqual(['WALLS']);

    await defaults.add('SHEET');
    expect(api.saveUserSettings).toHaveBeenCalledExactlyOnceWith({
      newCampaignTools: ['WALLS', 'SHEET'],
    });
    expect(defaults.tools()).toEqual(['WALLS', 'SHEET']);
    await defaults.add('SHEET');
    expect(api.saveUserSettings).toHaveBeenCalledTimes(1);
  });

  it("takes the browser's into an account without any, once, with a notice, and forgets them here", async () => {
    localStorage.setItem(BROWSER_TOOLS_KEY, JSON.stringify(['DRAW', 'CLOCKS']));
    const { defaults, api, notices } = setup(user, null);
    await defaults.load();
    expect(api.saveUserSettings).toHaveBeenCalledExactlyOnceWith({
      newCampaignTools: ['DRAW', 'CLOCKS'],
    });
    expect(defaults.tools()).toEqual(['DRAW', 'CLOCKS']);
    expect(localStorage.getItem(BROWSER_TOOLS_KEY)).toBeNull();
    expect(notices().map((n) => n.text)).toEqual([MOVED_TO_ACCOUNT]);
  });

  it("keeps an account's own over the browser's, and forgets the browser's", async () => {
    localStorage.setItem(BROWSER_TOOLS_KEY, JSON.stringify(['CLOCKS']));
    const { defaults, api, notices } = setup(user, ['NOTES']);
    await defaults.load();
    expect(defaults.tools()).toEqual(['NOTES']);
    expect(api.saveUserSettings).not.toHaveBeenCalled();
    expect(localStorage.getItem(BROWSER_TOOLS_KEY)).toBeNull();
    expect(notices()).toEqual([]);
  });

  it('says so when the account could not save them, and keeps what it had', async () => {
    const { defaults, notices } = setup(user, ['NOTES'], () =>
      throwError(() => new Error('offline')),
    );
    await defaults.load();
    await defaults.save(['DRAW']);
    expect(defaults.tools()).toEqual(['NOTES']);
    expect(notices().map((n) => n.kind)).toEqual(['error']);
  });

  it('asks the account again after it could not be read', async () => {
    const { defaults, api } = setup(user, ['NOTES']);
    api.userSettings.mockReturnValueOnce(throwError(() => new Error('offline')));
    await defaults.load();
    expect(defaults.known()).toBe(false);
    await defaults.load();
    expect(defaults.tools()).toEqual(['NOTES']);
    expect(api.userSettings).toHaveBeenCalledTimes(2);
  });

  it('becomes known once the server says who the user is, after it could not be asked at first', async () => {
    vi.useFakeTimers();
    try {
      const { defaults, api } = setup(user, ['WALLS']);
      api.authStatus.mockReturnValueOnce(throwError(() => new Error('restarting')));
      await defaults.load();
      expect(defaults.known()).toBe(false);
      expect(api.userSettings).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS); // the server is asked again, and answers
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(0);
      expect(defaults.known()).toBe(true);
      expect(defaults.tools()).toEqual(['WALLS']);
      expect(api.userSettings).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
