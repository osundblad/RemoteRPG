import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { provideBoardStore } from '../../testing/board-store';
import { ApplicationRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree, withHashLocation } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';
import { plannedSession, schedule } from '../../testing/schedule';

import { AuthService } from '../core/auth.service';
import { AuthStatus, ServerRole, SessionInfo, SiteNotice, TrashedCampaign } from '../core/models';
import { SiteNotices } from '../core/site-notices';
import { RejoinKeysService } from '../core/rejoin-keys.service';
import { setTabParticipant, tabParticipant } from '../core/tab-login';
import { LEAVE_FOR, TELEGRAM_NONCE_KEY } from '../core/telegram-sign-in';
import { PRELOAD_BOARD_PAGE } from './board-page.loader';
import {
  ACCOUNT_DELETED_KEY,
  GM_TOOLS_OPEN_KEY,
  DEV_BUILD,
  HomePage,
  SIGN_IN_REMOVED_KEY,
  SIGNING_IN_KEY,
} from './home-page';
import { KNOWN_SIGN_INS_KEY } from './home/new-sign-ins';
import { signInWay } from '../../testing/sign-in-ways';
import { NoticeService } from '../ui/notices';
import { BROWSER_TOOLS_KEY } from '../core/tool-defaults';

/** The browser's remembered rejoin keys, as the page uses them. */
const rejoinKeys = { get: vi.fn((_: string) => null), remember: vi.fn(), forgetSession: vi.fn() };

/** The page last rendered. */
let page: ComponentFixture<HomePage>;
/** Stands in for fetching the board's page, which the specs here never open. */
const preloadBoardPage = vi.fn();

async function render(
  status: AuthStatus,
  logins: SessionInfo[] = [],
  store: Record<string, unknown> = { restore: async () => false },
  navigate = async (_: unknown) => true,
  api: Record<string, unknown> = {},
  devBuild = false,
  code?: string,
  leaveFor: (url: string) => void = vi.fn(),
  key?: string,
  denied?: string,
  refused?: string,
  ways?: boolean,
  users?: boolean,
) {
  TestBed.configureTestingModule({
    providers: [
      { provide: DEV_BUILD, useValue: devBuild },
      { provide: LEAVE_FOR, useValue: leaveFor },
      { provide: PRELOAD_BOARD_PAGE, useValue: preloadBoardPage },
      ...provideApi({
        authStatus: () => of(status),
        me: () => throwError(() => new Error('no session')),
        logins: () => of(logins),
        trash: () => of([]),
        enterLogin: (participantId: string) =>
          of(logins.find((l) => l.participantId === participantId)),
        ...api,
      }),
      ...provideBoardStore(store),
      // Hash routing, as in the app: links read #/... there too.
      provideRouter([], withHashLocation()),
      { provide: RejoinKeysService, useValue: rejoinKeys },
    ],
  });
  vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(navigate);
  preloadBoardPage.mockClear();
  const fixture = (page = TestBed.createComponent(HomePage));
  if (code) {
    fixture.componentRef.setInput('code', code);
  }
  if (key) {
    fixture.componentRef.setInput('key', key);
  }
  if (denied !== undefined) {
    fixture.componentRef.setInput('denied', denied);
  }
  if (refused !== undefined) {
    fixture.componentRef.setInput('refused', refused);
  }
  if (ways !== undefined) {
    fixture.componentRef.setInput('ways', ways);
  }
  if (users !== undefined) {
    fixture.componentRef.setInput('users', users);
  }
  fixture.detectChanges();
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
  await new Promise((resolve) => setTimeout(resolve));
  return fixture.nativeElement as HTMLElement;
}

/** What was told in notices, kind and words. */
function told(): string[] {
  return TestBed.inject(NoticeService)
    .notices()
    .map((n) => `${n.kind}: ${n.text}`);
}

/** The signed-in account menu's items, by what they say. */
function menuItems(el: HTMLElement): HTMLElement[] {
  return [...el.querySelectorAll<HTMLElement>('app-account-menu [role="menuitem"]')];
}

/** The account menu's item that says {@code label}. */
function menuItem(el: HTMLElement, label: string): HTMLElement {
  return menuItems(el).find((i) => i.textContent?.trim() === label)!;
}

/** The name on the account menu's button. */
function menuName(el: HTMLElement): string | undefined {
  return el.querySelector('app-account-menu button.trigger')?.textContent?.trim();
}

describe('HomePage tools for new campaigns', () => {
  afterEach(() => localStorage.clear());

  it("says in the create form what a guest's campaign starts with, changes it in place, and sends it", async () => {
    localStorage.setItem(BROWSER_TOOLS_KEY, JSON.stringify(['SHEET', 'DRAW']));
    const createSession = vi.fn(() => of({ sessionId: 's', participantId: 'p' } as SessionInfo));
    const el = await render(
      { loginRequired: false, canHost: true, email: null },
      [],
      { restore: async () => false, enter: vi.fn() },
      undefined,
      { createSession },
    );
    const summary = () =>
      el
        .querySelector('form.create app-new-campaign-tools summary')
        ?.textContent?.replace(/\s+/g, ' ');
    expect(summary()).toContain('Tools on the board: Draw and Sheet');

    const clocks = [...el.querySelectorAll('form.create app-new-campaign-tools label')]
      .find((l) => l.querySelector('.name')?.textContent?.trim() === 'Clocks')!
      .querySelector('input') as HTMLInputElement;
    clocks.click();
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
    expect(summary()).toContain('Tools on the board: Draw, Clocks and Sheet');

    const set = (name: string, value: string) => {
      const input = el.querySelector(`input[name="${name}"]`) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    set('sessionName', 'Lost Mine');
    set('gmName', 'Morgan');
    TestBed.tick();
    (el.querySelector('form.create') as HTMLFormElement).requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));
    expect(createSession).toHaveBeenCalledExactlyOnceWith('Lost Mine', 'Morgan', [
      'DRAW',
      'CLOCKS',
      'SHEET',
    ]);
  });

  it("fetches the board's page while the server makes the campaign, not after it has", async () => {
    const made = new Subject<SessionInfo>();
    const createSession = vi.fn(() => made);
    const navigate = vi.fn(async (_: unknown) => true);
    const el = await render(
      { loginRequired: false, canHost: true, email: null },
      [],
      { restore: async () => false, enter: vi.fn() },
      navigate,
      { createSession },
    );
    // A visit of the home page alone fetches nothing of the board.
    expect(preloadBoardPage).not.toHaveBeenCalled();
    const set = (name: string, value: string) => {
      const input = el.querySelector(`input[name="${name}"]`) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    set('sessionName', 'Lost Mine');
    set('gmName', 'Morgan');
    TestBed.tick();

    (el.querySelector('form.create') as HTMLFormElement).requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));

    expect(createSession).toHaveBeenCalledOnce();
    expect(preloadBoardPage).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalledWith(['/board']); // the server has not answered yet
    made.next({ sessionId: 's', participantId: 'p' } as SessionInfo);
    made.complete();
    await new Promise((resolve) => setTimeout(resolve));
    expect(navigate).toHaveBeenCalledWith(['/board']);
    expect(preloadBoardPage).toHaveBeenCalledOnce();
  });

  it('starts with Draw while nothing is chosen, and sends no tools for a signed-in user', async () => {
    const createSession = vi.fn(() => of({ sessionId: 's', participantId: 'p' } as SessionInfo));
    const el = await render(
      { loginRequired: true, canHost: true, email: 'a@example.com', displayName: 'Ada' },
      [],
      { restore: async () => false, enter: vi.fn() },
      undefined,
      { createSession, userSettings: () => of({ newCampaignTools: null }) },
    );
    expect(
      el.querySelector('app-new-campaign-tools summary')?.textContent?.replace(/\s+/g, ' '),
    ).toContain('Tools on the board: Draw');
    const name = el.querySelector('input[name="sessionName"]') as HTMLInputElement;
    name.value = 'Lost Mine';
    name.dispatchEvent(new Event('input'));
    TestBed.tick();
    (el.querySelector('form.create') as HTMLFormElement).requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));
    expect(createSession).toHaveBeenCalledExactlyOnceWith('Lost Mine', null, undefined);
  });
});

describe('HomePage links', () => {
  it('groups the links at the bottom: the help and the guides, the tools, then what is about the app', async () => {
    const el = await render({ loginRequired: false, canHost: true, email: null });

    const groups = [...el.querySelectorAll('app-home-footer nav ul')].map((group) => [
      group.getAttribute('aria-label'),
      ...[...group.querySelectorAll('a')].map(
        (a) => `${a.textContent?.trim()} ${a.getAttribute('href')}`,
      ),
    ]);
    expect(groups).toEqual([
      ['Help', 'Help #/help', 'Step-by-step guides #/guide'],
      [
        'Tools',
        'Background generator #/backgrounds',
        'Object generator #/objects',
        'Token maker #/tokens',
        'Picture tool #/picture-tool',
        'Image library #/library',
      ],
      ['About RemoteRPG', 'About #/about', 'Terms & privacy #/terms', 'Feedback #/feedback'],
    ]);
    // What each is for, as its title.
    expect(
      el.querySelector('app-home-footer a[href="#/objects"]')?.getAttribute('title'),
    ).toContain('for your maps');
  });

  it('has Help in the upper right corner, and no account menu where nobody signs in', async () => {
    const el = await render({ loginRequired: false, canHost: true, email: null });

    const help = el.querySelector<HTMLAnchorElement>('nav.corner a.help-link')!;
    expect(help.textContent?.trim()).toBe('Help');
    expect(help.getAttribute('href')).toBe('#/help');
    expect(el.querySelector('app-account-menu')).toBeNull();
  });

  it('has Feedback first in the upper right corner, in the same tab, as quiet as the tea', async () => {
    const el = await render({ loginRequired: false, canHost: true, email: null });
    const first = el.querySelector('nav.corner')!.firstElementChild!;
    const link = first.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('#/feedback');
    expect(link.hasAttribute('target')).toBe(false);
    expect(link.classList).toContain('quiet-link');
    expect(first.nextElementSibling?.tagName).toBe('APP-TEA-LINK');
  });

  it('has a link for buying the developer a tea before Help, opening their page in a new tab', async () => {
    const el = await render({ loginRequired: false, canHost: true, email: null });

    const corner = el.querySelector('nav.corner')!;
    expect(corner.getAttribute('aria-label')).toBe('Help, account and support');
    const tea = corner.querySelector<HTMLAnchorElement>('a.tea-link')!;
    expect(tea.closest('app-tea-link')?.nextElementSibling?.classList.contains('help-link')).toBe(
      true,
    );
    // A screen reader also hears that it opens a new tab; the title tooltip does not reach everyone.
    expect(tea.textContent?.replace(/\s+/g, ' ').trim()).toBe('Buy me a tea (opens in a new tab)');
    expect(tea.querySelector('.sr-only')?.textContent?.trim()).toBe('(opens in a new tab)');
    expect(tea.getAttribute('href')).toBe('https://buymeacoffee.com/osundblad');
    expect(tea.target).toBe('_blank');
    expect(tea.rel).toBe('noopener noreferrer');
  });

  it('has Sign in beside Help for a guest, with each way to sign in and the terms', async () => {
    const el = await render({
      loginRequired: true,
      canHost: false,
      email: null,
      providers: ['GOOGLE', 'DISCORD', 'TELEGRAM'],
      telegramBotId: '123456',
    });

    const corner = el.querySelector('nav.corner')!;
    expect(corner.querySelector('a.help-link')?.getAttribute('href')).toBe('#/help');
    const menu = corner.querySelector('app-account-menu')!;
    expect(menu.querySelector('button.trigger')?.textContent?.trim()).toBe('Sign in');
    expect([...menu.querySelectorAll('a.button')].map((a) => a.textContent?.trim())).toEqual([
      'Sign in with Google',
      'Sign in with Discord',
      'Sign in with Telegram',
    ]);
    expect(menu.querySelector('.hint')?.textContent).toContain(
      'see your campaigns on every device',
    );
    expect(menu.querySelector('a[href="#/terms"]')).not.toBeNull();
    expect(menu.querySelector('.sign-out')).toBeNull();
  });

  it("has the signed-in user's name on the menu, which holds their account", async () => {
    const el = await render({
      loginRequired: true,
      canHost: true,
      email: 'olle@example.com',
      role: 'USER',
      displayName: 'Olle',
    });

    const menu = el.querySelector('app-account-menu')!;
    expect(menuName(el)).toBe('Olle');
    expect(menu.querySelector('button.trigger')?.getAttribute('aria-haspopup')).toBe('menu');
    expect(menu.querySelector('#account-menu-panel')?.getAttribute('role')).toBe('menu');
    expect(menuItems(el).map((i) => i.textContent?.trim())).toEqual([
      'Settings',
      'Change your name...',
      'Your calendar address...',
      'Sign out',
      'Delete account...',
    ]);
    expect(menuItem(el, 'Sign out').title).toBe('Sign out on this browser, and of its campaigns');
    expect(menu.querySelector('[role="separator"]')).not.toBeNull();
    // Signed in, Settings is in the menu rather than beside Help.
    expect(el.querySelector('.corner a[href="#/settings?from=home"]')).toBeNull();
  });

  it('ends the menu of an approved user with the version the server runs, and leaves the heading alone', async () => {
    const el = await render({
      loginRequired: true,
      canHost: true,
      email: 'olle@example.com',
      role: 'USER',
      displayName: 'Olle',
      version: {
        builtAt: '2026-12-15T05:41:23Z',
        commit: 'c570d8df0123456789abcdef0123456789abcdef',
      },
    });

    const panel = el.querySelector('app-account-menu .panel')!;
    const version = panel.lastElementChild!;
    expect(version.matches('p.version')).toBe(true);
    expect(version.textContent?.trim()).toBe('Version 2026-12-15 · c570d8df');
    expect(version.getAttribute('title')).toBe('Built 2026-12-15 05:41 UTC from commit c570d8df');
    expect(el.querySelectorAll('.version')).toHaveLength(1);
    expect(el.querySelector('header .brand')?.textContent).not.toContain('Version');
  });

  it('shows no version where the server tells none: not signed in, waiting for approval, or no sign-in at all', async () => {
    for (const status of [
      { loginRequired: true, canHost: false, email: null },
      {
        loginRequired: true,
        canHost: false,
        email: 'new@example.com',
        role: 'PENDING',
        displayName: 'New',
        version: null,
      },
      { loginRequired: false, canHost: true, email: null },
    ] satisfies AuthStatus[]) {
      TestBed.resetTestingModule();
      const el = await render(status);

      expect(el.querySelector('.version')).toBeNull();
      expect(el.textContent).not.toContain('Version');
    }
  });

  it('opens Settings for no campaign from the menu', async () => {
    const navigate = vi.fn(async (..._: unknown[]) => true);
    const el = await render(
      {
        loginRequired: true,
        canHost: true,
        email: 'o@example.com',
        role: 'USER',
        displayName: 'Olle',
      },
      [],
      undefined,
      navigate,
    );
    const settings = menuItem(el, 'Settings');
    expect(settings.title).toContain('the tools your new campaigns start with');
    settings.click();
    expect(navigate).toHaveBeenCalledWith(['/settings'], { queryParams: { from: 'home' } });
  });

  it('has Settings beside Help without an account, guest or not yet signed in', async () => {
    for (const status of [
      { loginRequired: false, canHost: true, email: null },
      { loginRequired: true, canHost: false, email: null },
    ] as AuthStatus[]) {
      const el = await render(status);
      const link = el.querySelector<HTMLAnchorElement>('.corner a[href="#/settings?from=home"]');
      expect(link?.textContent?.trim()).toBe('Settings');
      expect(menuItems(el)).toEqual([]);
      TestBed.resetTestingModule();
    }
  });

  it('offers the made-up users in a development build, in the menu', async () => {
    const el = await render(
      {
        loginRequired: true,
        canHost: true,
        email: 'o@example.com',
        role: 'USER',
        displayName: 'Olle',
      },
      [],
      undefined,
      undefined,
      {},
      true,
    );
    expect(menuItem(el, 'Development sign-in').getAttribute('href')).toBe('/api/auth/dev');
  });

  it("offers the signed-in user their calendar address, with all their games' sessions", async () => {
    const el = await render(
      {
        loginRequired: true,
        canHost: true,
        email: 'olle@example.com',
        role: 'USER',
        displayName: 'Olle',
      },
      [],
      undefined,
      undefined,
      { myFeed: () => of({ path: '/api/calendar.ics?key=k1', kind: 'ACCOUNT' }) },
    );
    const item = menuItem(el, 'Your calendar address...');
    expect(item.title).toBe("Puts all your campaigns' sessions in your calendar, kept up to date");

    item.click();
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.inject(ApplicationRef).tick();

    expect(el.querySelector('app-calendar-address-dialog input[name=address]')).not.toBeNull();
    el.querySelector<HTMLButtonElement>(
      'app-calendar-address-dialog app-modal-actions button',
    )!.click();
    TestBed.inject(ApplicationRef).tick();
    expect(el.querySelector('app-calendar-address-dialog')).toBeNull();
  });

  it('opens them in the app, without loading the page again', async () => {
    const el = await render({ loginRequired: false, canHost: true, email: null });
    const router = TestBed.inject(Router);
    const navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    (el.querySelector('app-home-footer a') as HTMLAnchorElement).click();

    expect(router.serializeUrl(navigateByUrl.mock.calls[0][0] as UrlTree)).toBe('/help');
  });
});

describe('HomePage notices', () => {
  const answer = (notices: SiteNotice[]) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(notices))),
    );
  afterEach(() => vi.unstubAllGlobals());
  const visitor = { loginRequired: true, canHost: false, email: null };

  it("shows the admins' notices above the form to join, the most severe first as they come", async () => {
    answer([
      { id: 'w', level: 'WARNING', text: 'Restart at **18:00**' },
      { id: 'i', level: 'INFO', text: 'Hex maps' },
    ]);
    const el = await render(visitor);
    await vi.waitFor(() => {
      TestBed.tick();
      expect(el.querySelectorAll('app-site-notice-card')).toHaveLength(2);
    });

    const cards = [...el.querySelectorAll('app-site-notice-card')];
    expect(cards.map((card) => card.classList.contains('warning'))).toEqual([true, false]);
    expect(cards[0].querySelector('strong')?.textContent).toBe('18:00');
    const region = el.querySelector('.site-notices')!;
    expect(region.getAttribute('role')).toBe('status');
    expect(
      region.compareDocumentPosition(el.querySelector('form.join')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('keeps what is typed, and where, when a notice comes while the page is open', async () => {
    answer([]);
    const el = await render(visitor);
    document.body.append(el);
    const field = el.querySelector<HTMLInputElement>('form.join input')!;
    field.focus();
    field.value = 'ABC';
    expect(el.querySelector('.site-notices.none')).not.toBeNull(); // there already, to be read out

    answer([{ id: 'w', level: 'WARNING', text: 'Restart at 18:00' }]);
    await TestBed.inject(SiteNotices).check(true);
    await vi.waitFor(() => {
      TestBed.tick();
      expect(el.querySelector('app-site-notice-card')).not.toBeNull();
    });

    expect(el.querySelector('form.join input')).toBe(field);
    expect(field.value).toBe('ABC');
    expect(document.activeElement).toBe(field);
    el.remove();
  });
});

describe('HomePage heading', () => {
  it('shows the logo beside the name', async () => {
    const el = await render({ loginRequired: false, canHost: true, email: null });

    const logo = el.querySelector('h1 img.logo') as HTMLImageElement;
    expect(logo.getAttribute('src')).toBe('logo.svg');
    expect(logo.getAttribute('alt')).toBe(''); // the heading's text names it
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('RemoteRPG');
  });

  it('says under the name what it is, and that it is open source and free', async () => {
    const el = await render({ loginRequired: false, canHost: true, email: null });

    expect(el.querySelector('.tagline')?.textContent?.trim().replace(/\s+/g, ' ')).toBe(
      'Your shared tabletop for online paper RPGs. Open source, completely free, and ready to play.',
    );
  });
});

describe('HomePage hosting gate', () => {
  it('shows the sign-in and hides the create form when hosting needs sign-in', async () => {
    const el = await render({
      loginRequired: true,
      canHost: false,
      email: null,
      providers: ['GOOGLE'],
    });

    const link = el.querySelector('.gm-tools a.button') as HTMLAnchorElement;
    expect(link?.getAttribute('href')).toBe('/oauth2/authorization/google');
    expect(link.textContent).toContain('Sign in with Google');
    expect(el.querySelector('input[name="sessionName"]')).toBeNull();
    expect(el.querySelector('app-create-from-file')).toBeNull();
  });

  it('offers only the ways the server lists: Discord alone, without Google', async () => {
    const el = await render({
      loginRequired: true,
      canHost: false,
      email: null,
      providers: ['DISCORD'],
    });

    const links = [...el.querySelectorAll('.gm-tools a.button')] as HTMLAnchorElement[];
    expect(links.map((a) => a.textContent?.trim())).toEqual(['Sign in with Discord']);
    expect(links[0].getAttribute('href')).toBe('/oauth2/authorization/discord');
    expect(el.querySelector('a[href="/oauth2/authorization/google"]')).toBeNull();
  });

  it('offers no way to sign in that the server does not list', async () => {
    const el = await render({ loginRequired: true, canHost: false, email: null });

    expect(el.querySelector('a[href^="/oauth2/authorization/"]')).toBeNull();
  });

  it('says under Join that joining accepts the terms of use, linked, to guests and the invited too', async () => {
    const el = await render({ loginRequired: true, canHost: false, email: null });

    const hint = el.querySelector('form.join .terms');
    expect(hint?.textContent).toContain('Joining means you accept');
    expect(hint?.querySelector('a')?.getAttribute('href')).toBe('#/terms');
    TestBed.resetTestingModule();

    const invited = await render(
      { loginRequired: true, canHost: false, email: null },
      [],
      undefined,
      undefined,
      { invite: () => of({ sessionName: 'Tomb' }) },
      false,
      'ABCD2345',
    );
    expect(invited.querySelector('form.join .terms a')?.getAttribute('href')).toBe('#/terms');
  });

  it('says beside the sign-in that signing in accepts the terms of use, linked', async () => {
    const el = await render({
      loginRequired: true,
      canHost: false,
      email: null,
      providers: ['GOOGLE'],
    });

    const hint = [...el.querySelectorAll('.card .hint')].find((p) =>
      p.textContent?.includes('Signing in means you accept'),
    );
    expect(hint?.querySelector('a')?.getAttribute('href')).toBe('#/terms');
  });

  it('says the account is blocked when the server refused a sign-in (#/?denied), and drops that from the address', async () => {
    const navigate = vi.fn(async (_: unknown) => true);
    const el = await render(
      { loginRequired: true, canHost: false, email: null },
      [],
      undefined,
      navigate,
      {},
      false,
      undefined,
      vi.fn(),
      undefined,
      '',
    );

    expect(el.textContent).toContain('That account is blocked.');
    expect(el.textContent).not.toContain('Google account');
    expect(navigate).toHaveBeenCalledWith([], {
      queryParams: { denied: null, refused: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });

  it('says nothing of a blocked account without denied in the address', async () => {
    const el = await render({ loginRequired: true, canHost: false, email: null });

    expect(el.textContent).not.toContain('blocked');
  });

  it('offers each way to sign in the server has, Telegram through its login page', async () => {
    const el = await render({
      loginRequired: true,
      canHost: false,
      email: null,
      providers: ['GOOGLE', 'DISCORD', 'TELEGRAM'],
      telegramBotId: '123456',
    });

    const links = [...el.querySelectorAll('.gm-tools a.button')] as HTMLAnchorElement[];
    expect(links.map((a) => a.textContent?.trim())).toEqual([
      'Sign in with Google',
      'Sign in with Discord',
      'Sign in with Telegram',
    ]);
    expect(links[1].getAttribute('href')).toBe('/oauth2/authorization/discord');
    const telegram = new URL(links[2].getAttribute('href')!);
    expect(telegram.origin).toBe('https://oauth.telegram.org');
    expect(telegram.searchParams.get('bot_id')).toBe('123456');
    expect(telegram.searchParams.get('return_to')).toBe(`${location.origin}/telegram-login.html`);
  });

  describe('signing in with Telegram', () => {
    const status: AuthStatus = {
      loginRequired: true,
      canHost: false,
      email: null,
      providers: ['GOOGLE', 'TELEGRAM'],
      telegramBotId: '123456',
    };
    afterEach(() => sessionStorage.clear());

    function telegramLink(el: HTMLElement): HTMLAnchorElement {
      return [...el.querySelectorAll('a.button')].find((a) =>
        a.textContent?.includes('Telegram'),
      ) as HTMLAnchorElement;
    }

    it("starts it on the server and keeps the nonce in this tab before leaving for Telegram's page", async () => {
      const leaveFor = vi.fn();
      const startTelegramSignIn = vi.fn(() => of({ nonce: 'tab-nonce' }));
      const el = await render(
        status,
        [],
        undefined,
        undefined,
        { startTelegramSignIn },
        false,
        undefined,
        leaveFor,
      );
      const link = telegramLink(el);

      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      link.dispatchEvent(click);
      await TestBed.inject(ApplicationRef).whenStable();

      expect(click.defaultPrevented).toBe(true);
      expect(startTelegramSignIn).toHaveBeenCalledOnce();
      expect(sessionStorage.getItem(TELEGRAM_NONCE_KEY)).toBe('tab-nonce');
      expect(leaveFor).toHaveBeenCalledWith(link.getAttribute('href'));
    });

    it('stays and says so when the server cannot start it', async () => {
      const leaveFor = vi.fn();
      const startTelegramSignIn = () => throwError(() => new Error('down'));
      const el = await render(
        status,
        [],
        undefined,
        undefined,
        { startTelegramSignIn },
        false,
        undefined,
        leaveFor,
      );

      telegramLink(el).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await TestBed.inject(ApplicationRef).whenStable();

      expect(leaveFor).not.toHaveBeenCalled();
      expect(sessionStorage.getItem(TELEGRAM_NONCE_KEY)).toBeNull();
      expect(told()).toEqual(['error: Could not start signing in with Telegram. Try again.']);
    });

    it('leaves the other sign-in links to the browser', async () => {
      const startTelegramSignIn = vi.fn();
      const el = await render(status, [], undefined, undefined, { startTelegramSignIn });
      const google = el.querySelector('a.button') as HTMLAnchorElement;
      // The browser would follow the link; stop it here, after the page's own handler has run.
      google.addEventListener('click', (event) => {
        expect(event.defaultPrevented).toBe(false);
        event.preventDefault();
      });

      google.click();

      expect(startTelegramSignIn).not.toHaveBeenCalled();
    });
  });

  describe('for the Users page', () => {
    const signedOut: AuthStatus = {
      loginRequired: true,
      canHost: false,
      email: null,
      role: null,
      providers: ['GOOGLE', 'DISCORD', 'TELEGRAM'],
      telegramBotId: '42',
    };
    const as = (role: ServerRole): AuthStatus => ({
      ...signedOut,
      canHost: true,
      email: 'olle@example.com',
      displayName: 'Olle',
      role,
    });
    const navigate = vi.fn(async (_: unknown) => true);

    beforeEach(() => navigate.mockClear());

    function show(
      status: AuthStatus,
      { users = true, api = {}, denied = undefined as string | undefined } = {},
    ) {
      const store = { restore: async () => true };
      return render(
        status,
        [],
        store,
        navigate,
        api,
        false,
        undefined,
        vi.fn(),
        undefined,
        denied,
        undefined,
        undefined,
        users,
      );
    }
    const box = (el: HTMLElement) => el.querySelector('app-sign-in-for-users');

    it('asks a signed-out visitor to sign in, with Telegram first, and remembers what they came for', async () => {
      const el = await show(signedOut);

      const links = [...box(el)!.querySelectorAll('a')];
      expect(links.map((a) => a.textContent?.trim())).toEqual([
        'Sign in with Telegram',
        'Sign in with Google',
        'Sign in with Discord',
      ]);
      expect(links.filter((a) => a.classList.contains('primary'))).toEqual([links[0]]);
      expect(box(el)!.textContent).toContain('another way may create a new account');
      expect(sessionStorage.getItem(SIGNING_IN_KEY)).toBe('users');
      expect(navigate).not.toHaveBeenCalled();
    });

    it('opens the Users page once back from signing in, rather than the game the tab was in', async () => {
      sessionStorage.setItem(SIGNING_IN_KEY, 'users');
      await show(as('ADMIN'), { users: false });

      expect(navigate.mock.calls).toEqual([[['/admin/users'], { replaceUrl: true }]]);
      expect(sessionStorage.getItem(SIGNING_IN_KEY)).toBeNull();
    });

    it.each([
      ['refused', ''],
      ['given up', undefined],
    ])('stays on the home page after a sign-in %s', async (_, denied) => {
      sessionStorage.setItem(SIGNING_IN_KEY, 'users');
      await show(signedOut, { users: false, denied });

      expect(navigate.mock.calls.filter(([to]) => String(to).includes('users'))).toEqual([]);
      expect(sessionStorage.getItem(SIGNING_IN_KEY)).toBeNull();
    });

    it('tells somebody who is no admin why it stays closed', async () => {
      const el = await show(as('USER'));

      expect(box(el)!.textContent).toContain(
        'Only admins can open Users. You are signed in as Olle.',
      );
      expect(box(el)!.querySelector('a')).toBeNull();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('goes on to the Users page as soon as a server that was away says it is an admin', async () => {
      let away = true;
      const el = await show(signedOut, {
        api: {
          authStatus: () => (away ? throwError(() => new Error('offline')) : of(as('ADMIN'))),
        },
      });
      expect(box(el)!.textContent).toContain('Checking whether you are signed in');
      const auth = TestBed.inject(AuthService);
      await auth.refresh();
      await auth.refresh();
      page.detectChanges();
      expect(box(el)!.textContent).toContain("Can't reach the server");
      expect(navigate).not.toHaveBeenCalled();

      away = false;
      box(el)!.querySelector('button')!.click();
      await new Promise((resolve) => setTimeout(resolve));
      page.detectChanges();

      expect(navigate).toHaveBeenCalledWith(['/admin/users'], { replaceUrl: true });
      expect(sessionStorage.getItem(SIGNING_IN_KEY)).toBeNull();
    });

    it('is not mentioned on the ordinary home page', async () => {
      expect(box(await show(signedOut, { users: false }))).toBeNull();
    });
  });

  describe('the ways to sign in', () => {
    const signedIn: AuthStatus = {
      loginRequired: true,
      canHost: true,
      email: 'olle@example.com',
      role: 'USER',
      providers: ['GOOGLE', 'DISCORD'],
      signInMethods: ['GOOGLE'],
      displayName: 'Olle',
    };
    const google = signInWay('GOOGLE', { email: 'olle@example.com', current: true });
    const discord = signInWay('DISCORD', { name: 'olle' });

    async function show(
      api: Record<string, unknown>,
      leaveFor = vi.fn(),
      status = signedIn,
      refused?: string,
      ways?: boolean,
    ) {
      const el = await render(
        status,
        [],
        undefined,
        undefined,
        api,
        false,
        undefined,
        leaveFor,
        undefined,
        undefined,
        refused,
        ways,
      );
      return el;
    }

    async function settled(): Promise<void> {
      await TestBed.inject(ApplicationRef).whenStable();
      TestBed.inject(ApplicationRef).tick();
    }

    async function press(el: HTMLElement, label: string): Promise<void> {
      [...el.querySelectorAll('button')]
        .find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label)!
        .click();
      await settled();
    }

    const dialog = (el: HTMLElement) => el.querySelector('app-sign-in-ways-dialog');
    /** What is told of new ones. */
    const newOnes = (el: HTMLElement) =>
      el.querySelector('app-new-sign-ins')?.textContent?.replace(/\s+/g, ' ').trim();
    const signedOut: AuthStatus = { ...signedIn, displayName: null, role: null, signInMethods: [] };

    afterEach(() => {
      sessionStorage.removeItem(SIGNING_IN_KEY);
      sessionStorage.removeItem(SIGN_IN_REMOVED_KEY);
      localStorage.removeItem(KNOWN_SIGN_INS_KEY);
    });

    it('are opened from the account menu, which says what they are', async () => {
      const el = await show({ signInWays: () => of([google, discord]) });
      const item = menuItem(el, 'Ways to sign in...');
      expect(item.title).toBe('See, add or remove how you sign in: Google, Discord');

      item.click();
      await settled();

      expect(dialog(el)?.textContent).toContain('olle@example.com');
    });

    it('adds another only after telling the server so', async () => {
      const leaveFor = vi.fn();
      const addNextSignIn = vi.fn((_?: string) => of(undefined));
      const el = await show({ signInWays: () => of([google]), addNextSignIn }, leaveFor);
      await press(el, 'Ways to sign in...');

      await press(el, 'Add Discord');

      expect(addNextSignIn).toHaveBeenCalledExactlyOnceWith(undefined);
      expect(leaveFor).toHaveBeenCalledWith('/oauth2/authorization/discord');
      expect(sessionStorage.getItem(SIGNING_IN_KEY)).toBe('add:DISCORD');
    });

    it('open again once another is added, saying which one is used now', async () => {
      sessionStorage.setItem(SIGNING_IN_KEY, 'add:DISCORD');

      const el = await show({ signInWays: () => of([google, discord]) }, vi.fn(), {
        ...signedIn,
        signInMethods: ['GOOGLE', 'DISCORD'],
      });
      await settled();

      expect(dialog(el)?.textContent).toContain('Discord added. You are now signed in with it');
      expect(sessionStorage.getItem(SIGNING_IN_KEY)).toBeNull();
    });

    it('says after adding one when the first may be removed, and tells of the new one only at the next visit', async () => {
      sessionStorage.setItem(SIGNING_IN_KEY, 'add:DISCORD');
      const wait = {
        removal: 'WAIT',
        removableAt: '2027-01-01T12:00:00Z',
        current: false,
      } as const;
      const lately = new Date().toISOString();
      const api = {
        signInWays: () =>
          of([
            { ...google, ...wait },
            { ...discord, current: true, addedAt: lately },
          ]),
      };
      const both: AuthStatus = { ...signedIn, signInMethods: ['GOOGLE', 'DISCORD'] };

      const el = await show(api, vi.fn(), both);
      await settled();
      expect(dialog(el)?.textContent).toContain('Want to remove Google? You can after 2027-01-01.');
      expect(newOnes(el)).toBe('');

      TestBed.resetTestingModule();
      expect(newOnes(await show(api, vi.fn(), both))).toContain(
        'has been able to sign in to your account since',
      );
    });

    it('a new one is told of, with the first to sign in with to remove it, until the user says it was them', async () => {
      const leaveFor = vi.fn();
      const addNextSignIn = vi.fn((_?: string) => of(undefined));
      const ways = [
        { ...google, current: false, removal: 'WAIT' as const },
        { ...discord, current: true, addedAt: new Date().toISOString() },
      ];
      const el = await show({ signInWays: () => of(ways), addNextSignIn }, leaveFor, {
        ...signedIn,
        signInMethods: ['GOOGLE', 'DISCORD'],
      });

      await press(el, 'Sign in with Google to remove it');
      expect(addNextSignIn).toHaveBeenCalledExactlyOnceWith(google.id);
      expect(leaveFor).toHaveBeenCalledWith('/oauth2/authorization/google');

      document.body.append(el);
      el.querySelector<HTMLButtonElement>('app-new-sign-ins .mine')!.click();
      await settled();
      expect(newOnes(el)).toBe('');
      expect(document.activeElement).toBe(el.querySelector('h1'));
      el.remove();
    });

    it('are not asked for on each visit by somebody with only one', async () => {
      const signInWays = vi.fn(() => of([google]));

      expect(newOnes(await show({ signInWays }))).toBe('');

      expect(signInWays).not.toHaveBeenCalled();
    });

    it('open from the link in a message, once', async () => {
      const replaceState = vi.spyOn(Location.prototype, 'replaceState');
      const el = await show(
        { signInWays: () => of([google, discord]) },
        vi.fn(),
        signedIn,
        undefined,
        true,
      );
      await settled();

      expect(dialog(el)?.textContent).toContain('olle@example.com');
      expect(replaceState).toHaveBeenCalledExactlyOnceWith('/');
      replaceState.mockRestore();
    });

    it('ask who comes by the link to sign in first, then open', async () => {
      const el = await show({}, vi.fn(), signedOut, undefined, true);
      const section = el.querySelector('app-sign-in-for-ways')!;
      expect(section.textContent).toContain('Use a way you had before');
      const link = [...section.querySelectorAll('a')].find((a) =>
        a.textContent?.includes('Google'),
      )!;
      link.addEventListener('click', (event) => event.preventDefault());
      link.click();
      await settled();
      expect(sessionStorage.getItem(SIGNING_IN_KEY)).toBe('show');

      TestBed.resetTestingModule();
      const back = await show({ signInWays: () => of([google, discord]) });
      await settled();
      expect(dialog(back)).not.toBeNull();
    });

    it('stay closed when none was added, as when it was canceled', async () => {
      sessionStorage.setItem(SIGNING_IN_KEY, 'add:DISCORD');

      expect(dialog(await show({}))).toBeNull();
    });

    it('signs in once more with the one to remove, and opens them again after', async () => {
      const leaveFor = vi.fn();
      const addNextSignIn = vi.fn((_?: string) => of(undefined));
      const signInWays = () => of([{ ...google, removal: 'SIGN_IN_AGAIN' as const }, discord]);
      const el = await show({ signInWays, addNextSignIn }, leaveFor);
      await press(el, 'Ways to sign in...');
      await press(el, 'Sign in again with Google, olle@example.com to remove it');
      expect(addNextSignIn).toHaveBeenCalledExactlyOnceWith(google.id);
      expect(leaveFor).toHaveBeenCalledWith('/oauth2/authorization/google');

      TestBed.resetTestingModule();
      const back = await show({ signInWays: () => of([google, discord]) });
      await settled();
      expect(dialog(back)).not.toBeNull();
    });

    it('removes one, and shows those left', async () => {
      const removeSignInWay = vi.fn((_: string) => of(undefined));
      let left = [google, discord];
      const el = await show({ signInWays: () => of(left), removeSignInWay });
      await press(el, 'Ways to sign in...');
      await press(el, 'Remove Discord, named "olle"');
      left = [{ ...google, removal: 'LAST' }];
      await press(el, 'Remove Discord');

      expect(removeSignInWay).toHaveBeenCalledExactlyOnceWith(discord.id);
      expect(dialog(el)?.textContent).toContain('Discord (named "olle") removed.');
      expect(dialog(el)?.querySelectorAll('li')).toHaveLength(1);
    });

    it('says why one could not be removed, with the list as it is now', async () => {
      const removeSignInWay = () =>
        throwError(
          () => new HttpErrorResponse({ status: 409, error: { message: 'Sign in with it again' } }),
        );
      const el = await show({ signInWays: () => of([google, discord]), removeSignInWay });
      await press(el, 'Ways to sign in...');
      await press(el, 'Remove Discord, named "olle"');
      await press(el, 'Remove Discord');

      expect(dialog(el)?.querySelector('[role="alert"]')?.textContent).toContain(
        'Sign in with it again',
      );
      expect(dialog(el)?.querySelectorAll('li')).toHaveLength(2);
    });

    it('starts afresh once the one in use is removed, and says which to sign in with', async () => {
      const leaveFor = vi.fn();
      setTabParticipant('participant-1');
      const el = await show(
        { signInWays: () => of([google, discord]), removeSignInWay: () => of(undefined) },
        leaveFor,
      );
      await press(el, 'Ways to sign in...');
      await press(el, 'Remove Google, olle@example.com');
      await press(el, 'Remove Google and sign out');

      expect(tabParticipant()).toBeNull();
      expect(leaveFor).toHaveBeenCalledWith('/');
      TestBed.resetTestingModule();
      const after = await show({}, vi.fn(), { ...signedIn, displayName: null, role: null });
      expect(after.querySelector('.banner.warning')?.textContent).toContain(
        'To get back to your campaigns, sign in with Discord (named "olle").',
      );
      expect(sessionStorage.getItem(SIGN_IN_REMOVED_KEY)).toBeNull();
    });

    it.each([
      [true, 'an admin removed Telegram from your account'],
      [false, 'Telegram was removed from your account'],
    ])('tell a browser signed out by it why (by an admin: %s)', async (byAdmin, why) => {
      const el = await show({}, vi.fn(), {
        loginRequired: true,
        canHost: false,
        email: null,
        removedSignIn: { provider: 'TELEGRAM', byAdmin },
      });

      expect(el.querySelector('.banner.warning')?.textContent).toContain(why);
    });

    it.each([
      ['taken', 'already has its own RemoteRPG account'],
      ['different', 'Nothing was changed'],
      ['often', 'Not you? Sign in with your oldest one'],
      ['something-else', 'did not work'],
    ])('say why a sign-in was refused (%s), and stay closed', async (refused, why) => {
      sessionStorage.setItem(SIGNING_IN_KEY, 'again');

      const el = await show({}, vi.fn(), signedIn, refused);

      expect(told().join()).toContain(why);
      expect(dialog(el)).toBeNull();
      expect(sessionStorage.getItem(SIGNING_IN_KEY)).toBeNull();
    });

    describe('An account with as many ways to sign in as it may have', () => {
      const PROVIDERS = ['GOOGLE', 'GOOGLE', 'DISCORD', 'DISCORD', 'DISCORD'] as const;
      const five = PROVIDERS.map((provider, n) =>
        signInWay(provider, { id: `way-${n}`, email: `olle${n}@example.com`, current: n === 0 }),
      );
      const withTelegram: AuthStatus = {
        ...signedIn,
        providers: ['GOOGLE', 'DISCORD', 'TELEGRAM'],
        telegramBotId: '123456',
      };

      it('says with the list that nothing was added when one more is refused', async () => {
        sessionStorage.setItem(SIGNING_IN_KEY, 'add:TELEGRAM');

        const el = await show({ signInWays: () => of(five) }, vi.fn(), withTelegram, 'full');
        await settled();

        expect(dialog(el)?.querySelector('[role="alert"]')?.textContent).toContain(
          'Nothing was added',
        );
        expect(dialog(el)?.textContent).toContain('at most 5 ways to sign in');
        expect(told()).toEqual([]);
        expect(sessionStorage.getItem(SIGNING_IN_KEY)).toBeNull();
      });

      it('says so in a notice to somebody signed out meanwhile', async () => {
        const el = await show({}, vi.fn(), { ...signedIn, displayName: null, role: null }, 'full');

        expect(told().join()).toContain('Nothing was added');
        expect(dialog(el)).toBeNull();
      });

      it('says on the page, to stay, what to do when an account with its email signs in', async () => {
        const el = await show(
          {},
          vi.fn(),
          { ...signedIn, displayName: null, role: null },
          'email-full',
        );

        const said = el.querySelector('.banner.error[role="alert"]')?.textContent;
        expect(said).toContain('You already have a RemoteRPG account with this email');
        expect(said).toContain('(5)');
        expect(said).toContain('Ask an admin of this server to make room');
        expect(told()).toEqual([]);
      });

      it.each([
        [five, true],
        [five.slice(0, 4), false],
        [[...five, signInWay('GOOGLE', { id: 'sixth' })], false],
      ])('says that there is room again once there is (%#)', async (ways, room) => {
        let now = ways;
        const el = await show(
          { signInWays: () => of(now), removeSignInWay: () => of(undefined) },
          vi.fn(),
          withTelegram,
        );
        await press(el, 'Ways to sign in...');
        await press(el, 'Remove Discord, olle3@example.com');
        now = ways.filter((way) => way.id !== 'way-3');
        await press(el, 'Remove Discord');

        const said = dialog(el)?.querySelector('.banner.success')?.textContent;
        expect(said).toContain('Discord (olle3@example.com) removed.');
        expect(said?.includes('You can add another now.')).toBe(room);
      });
    });
  });

  it('signs out of the account and the campaigns, and starts afresh', async () => {
    const leaveFor = vi.fn();
    const signOut = vi.fn(() => of(undefined));
    setTabParticipant('participant-1');
    const el = await render(
      {
        loginRequired: true,
        canHost: true,
        email: 'olle@example.com',
        role: 'USER',
        displayName: 'Olle',
      },
      [],
      undefined,
      undefined,
      { signOut },
      false,
      undefined,
      leaveFor,
    );
    const button = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Sign out'),
    )!;

    button.click();
    await TestBed.inject(ApplicationRef).whenStable();

    expect(signOut).toHaveBeenCalledOnce();
    expect(tabParticipant()).toBeNull();
    expect(leaveFor).toHaveBeenCalledWith('/');
  });

  it('tells when signing out failed, and stays', async () => {
    const leaveFor = vi.fn();
    const el = await render(
      {
        loginRequired: true,
        canHost: true,
        email: 'olle@example.com',
        role: 'USER',
        displayName: 'Olle',
      },
      [],
      undefined,
      undefined,
      { signOut: () => throwError(() => new Error('offline')) },
      false,
      undefined,
      leaveFor,
    );

    [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Sign out'))!.click();
    await TestBed.inject(ApplicationRef).whenStable();

    expect(told()).toEqual(['error: Could not sign out. Try again.']);
    expect(leaveFor).not.toHaveBeenCalled();
  });

  describe('deleting the account', () => {
    const signedIn: AuthStatus = {
      loginRequired: true,
      canHost: true,
      email: 'olle@example.com',
      role: 'USER',
      displayName: 'Olle',
    };
    const preview = {
      displayName: 'Olle',
      ownedCampaigns: ['Mine'],
      sharedCampaigns: [],
      trashedCampaigns: [],
      otherCampaigns: [],
      tableProjects: [],
    };

    async function openDialog(api: Record<string, unknown>, leaveFor = vi.fn()) {
      const el = await render(signedIn, [], undefined, undefined, api, false, undefined, leaveFor);
      const link = el.querySelector<HTMLButtonElement>('button.delete-account')!;
      link.click();
      await TestBed.inject(ApplicationRef).whenStable();
      TestBed.inject(ApplicationRef).tick();
      return el;
    }

    function confirm(el: HTMLElement): void {
      const field = el.querySelector<HTMLInputElement>('input[name="confirmName"]')!;
      field.value = 'Olle';
      field.dispatchEvent(new Event('input'));
      TestBed.inject(ApplicationRef).tick();
      [...el.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Delete account')!
        .click();
    }

    afterEach(() => sessionStorage.removeItem(ACCOUNT_DELETED_KEY));

    it('is gray for a superadmin and says why, and choosing it only leaves the menu open', async () => {
      const accountDeletion = vi.fn(() => of(preview));
      const el = await render({ ...signedIn, role: 'SUPERADMIN' }, [], undefined, undefined, {
        accountDeletion,
      });
      el.querySelector<HTMLButtonElement>('app-account-menu button.trigger')!.click();
      TestBed.inject(ApplicationRef).tick();
      const item = el.querySelector<HTMLButtonElement>('button.delete-account')!;
      expect(item.getAttribute('aria-disabled')).toBe('true');
      expect(item.disabled).toBe(false); // the arrow keys pass by a disabled one
      expect(item.querySelector('.name')?.textContent?.trim()).toBe('Delete account...');
      expect(item.querySelector('.why')?.textContent).toBe(
        "Not while you are a superadmin in the server's configuration",
      );

      item.click();
      await TestBed.inject(ApplicationRef).whenStable();
      TestBed.inject(ApplicationRef).tick();

      expect(accountDeletion).not.toHaveBeenCalled();
      expect(el.querySelector('app-delete-account-dialog')).toBeNull();
      expect(el.querySelector<HTMLElement>('#account-menu-panel')!.hidden).toBe(false);
    });

    it.each<ServerRole>(['PENDING', 'USER', 'ADMIN'])(
      'can be chosen by a user (%s)',
      async (role) => {
        const el = await render({ ...signedIn, role });
        const item = el.querySelector<HTMLButtonElement>('button.delete-account')!;
        expect(item.hasAttribute('aria-disabled')).toBe(false);
        expect(item.textContent?.trim()).toBe('Delete account...');
      },
    );

    it('is offered beside Sign out, and asks first, saying what goes with it', async () => {
      const deleteAccount = vi.fn(() => of(undefined));
      const el = await openDialog({ accountDeletion: () => of(preview), deleteAccount });

      expect(el.querySelector('app-delete-account-dialog')?.textContent).toContain('Mine');
      expect(deleteAccount).not.toHaveBeenCalled();
    });

    it('deletes it, leaves the campaign, and starts afresh saying so', async () => {
      const leaveFor = vi.fn();
      const deleteAccount = vi.fn(() => of(undefined));
      setTabParticipant('participant-1');
      const el = await openDialog({ accountDeletion: () => of(preview), deleteAccount }, leaveFor);

      confirm(el);
      await TestBed.inject(ApplicationRef).whenStable();

      expect(deleteAccount).toHaveBeenCalledOnce();
      expect(tabParticipant()).toBeNull();
      expect(sessionStorage.getItem(ACCOUNT_DELETED_KEY)).toBe('1');
      expect(leaveFor).toHaveBeenCalledWith('/');
    });

    it('says that it is not certain when no answer came', async () => {
      const lost = new HttpErrorResponse({ status: 0, error: new TypeError('Failed to fetch') });
      const deleteAccount = () => throwError(() => lost);
      const el = await openDialog({ accountDeletion: () => of(preview), deleteAccount }, vi.fn());

      confirm(el);
      await TestBed.inject(ApplicationRef).whenStable();
      TestBed.inject(ApplicationRef).tick();

      expect(el.querySelector('app-delete-account-dialog [role="alert"]')?.textContent).toContain(
        'not certain whether your account was deleted',
      );
    });

    it('asks what becomes of a campaign somebody joined meanwhile, when the server refuses', async () => {
      const river = { name: 'The River', players: 1, gameMasters: [], offeredTo: null };
      const accountDeletion = vi
        .fn()
        .mockReturnValueOnce(of(preview))
        .mockReturnValue(of({ ...preview, sharedCampaigns: [river] }));
      const deleteAccount = vi.fn(() =>
        throwError(
          () => new HttpErrorResponse({ status: 409, error: { message: 'Others are in it' } }),
        ),
      );
      const el = await openDialog({ accountDeletion, deleteAccount });

      confirm(el);
      await TestBed.inject(ApplicationRef).whenStable();
      TestBed.inject(ApplicationRef).tick();

      expect(deleteAccount).toHaveBeenCalledExactlyOnceWith(null);
      expect(el.querySelector('app-delete-account-dialog .shared')?.textContent).toContain(
        'The River: 1 player',
      );
      expect(el.querySelector('app-delete-account-dialog [role="alert"]')?.textContent).toContain(
        'Others are in it',
      );
    });

    it('says why it failed, and stays', async () => {
      const leaveFor = vi.fn();
      const deleteAccount = vi.fn(() =>
        throwError(() => new HttpErrorResponse({ status: 500, error: { message: 'Broken' } })),
      );
      const el = await openDialog({ accountDeletion: () => of(preview), deleteAccount }, leaveFor);

      confirm(el);
      await TestBed.inject(ApplicationRef).whenStable();
      TestBed.inject(ApplicationRef).tick();

      expect(leaveFor).not.toHaveBeenCalled();
      expect(el.querySelector('app-delete-account-dialog [role="alert"]')).not.toBeNull();
    });

    it('says once, after the page loads anew, that the account is gone', async () => {
      sessionStorage.setItem(ACCOUNT_DELETED_KEY, '1');

      const el = await render({ loginRequired: true, canHost: false, email: null });

      expect(el.querySelector('.banner.success')?.textContent).toContain(
        'Your account has been deleted.',
      );
      expect(sessionStorage.getItem(ACCOUNT_DELETED_KEY)).toBeNull();
    });
  });

  it('offers no sign-out to somebody not signed in', async () => {
    const el = await render({ loginRequired: true, canHost: false, email: null });

    expect(
      [...el.querySelectorAll('button')].some((b) => b.textContent?.includes('Sign out')),
    ).toBe(false);
  });

  it('shows the create form for an allowed, signed-in host', async () => {
    const el = await render({
      loginRequired: true,
      canHost: true,
      email: 'olle@eris.se',
      role: 'USER',
      displayName: 'Olle',
    });

    expect(el.querySelector('input[name="sessionName"]')).not.toBeNull();
    expect(el.querySelector('a.button')).toBeNull();
    expect(menuName(el)).toBe('Olle');
    // Signed in, they are not asked for a name: their display name is used.
    expect(el.querySelector('input[name="gmName"]')).toBeNull();
    expect(el.querySelector('input[name="playerName"]')).toBeNull();
    expect(el.textContent).toContain('You join as Olle.');
  });

  it.each([
    [2, 'All campaigns (2 without an owner)'],
    [0, 'All campaigns'],
  ])('tells an admin how many campaigns have no owner: %s', async (count, link) => {
    const el = await render(
      {
        loginRequired: true,
        canHost: true,
        email: 'a@example.com',
        role: 'ADMIN',
        displayName: 'A',
      },
      [],
      undefined,
      undefined,
      { ownerlessCampaigns: () => of({ count }) },
    );
    await TestBed.inject(ApplicationRef).whenStable();
    TestBed.inject(ApplicationRef).tick();
    expect(el.querySelector('a[href="#/admin"]')?.textContent?.trim()).toBe(link);
  });

  it("has the server's pages in an admin's menu, and nowhere else on the page", async () => {
    const admin = await render({
      loginRequired: true,
      canHost: true,
      email: 'boss@example.com',
      role: 'ADMIN',
      displayName: 'Boss',
    });
    expect(menuItems(admin).map((i) => i.textContent?.trim())).toEqual([
      'Settings',
      'Change your name...',
      'Your calendar address...',
      'All campaigns',
      'Manage users',
      'Sign out',
      'Delete account...',
    ]);
    expect(menuItem(admin, 'All campaigns').getAttribute('href')).toBe('#/admin');
    expect(menuItem(admin, 'Manage users').getAttribute('href')).toBe('#/admin/users');
    expect(admin.querySelectorAll('a[href^="#/admin"]')).toHaveLength(2);
    expect(admin.querySelectorAll('app-account-menu [role="separator"]')).toHaveLength(2);
    TestBed.resetTestingModule();

    const user = await render({
      loginRequired: true,
      canHost: true,
      email: 'u@example.com',
      role: 'USER',
      displayName: 'U',
    });
    expect(user.querySelector('a[href^="#/admin"]')).toBeNull();
  });

  it.each([
    ['who must sign in first', { loginRequired: true, canHost: false, email: null }],
    [
      'whose account waits for approval',
      { loginRequired: true, canHost: false, email: 'new@example.com', role: 'PENDING' },
    ],
    ['who may create a game', { loginRequired: false, canHost: true, email: null }],
  ] as const)('leads a Game Master %s to the step-by-step guides', async (_who, status) => {
    const el = await render(status);

    const hint = el.querySelector('.gm-tools .hint.guides');
    expect(hint?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'New to running a game? The step-by-step guides take it one topic at a time.',
    );
    expect(hint?.querySelector('a')?.getAttribute('href')).toBe('#/guide');
  });

  it('says a signed-in account waits for approval, with no create form or sign-in', async () => {
    const el = await render({
      loginRequired: true,
      canHost: false,
      email: 'new@example.com',
      role: 'PENDING',
      displayName: 'Newbie',
    });

    expect(menuName(el)).toBe('Newbie');
    expect(el.textContent).toContain('waiting for an admin to approve it');
    expect(el.querySelector('input[name="sessionName"]')).toBeNull();
    expect(el.querySelector('app-create-from-file')).toBeNull();
    expect(el.querySelector('a.button')).toBeNull();
  });

  it('asks for the sign-in status again on each visit, so an approval shows without a reload', async () => {
    const pending = {
      loginRequired: true,
      canHost: false,
      email: 'new@example.com',
      role: 'PENDING',
      displayName: 'Newbie',
    } as const;
    const authStatus = vi
      .fn()
      .mockReturnValueOnce(of(pending))
      .mockReturnValue(of({ ...pending, canHost: true, role: 'USER' }));
    const first = await render(pending, [], undefined, undefined, { authStatus });
    expect(first.textContent).toContain('waiting for an admin to approve it');

    const again = TestBed.createComponent(HomePage); // back on the home page later, same app
    again.detectChanges();
    await again.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    again.detectChanges();
    const el = again.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('waiting for an admin to approve it');
    expect(el.querySelector('input[name="sessionName"]')).not.toBeNull();
  });

  it('shows the create form with no sign-in when hosting is open, and Create from file under it', async () => {
    const el = await render({ loginRequired: false, canHost: true, email: null });

    expect(el.querySelector('input[name="sessionName"]')).not.toBeNull();
    expect(el.querySelector('form.create + app-create-from-file')).not.toBeNull();
    expect(el.querySelector('a.button')).toBeNull();
  });
});

describe('HomePage development sign-in', () => {
  const link = (el: HTMLElement) => el.querySelector('a[href="/api/auth/dev"]');

  it('is offered in a development build when the server asks for sign-in, signed in or not', async () => {
    expect(
      link(
        await render(
          { loginRequired: true, canHost: false, email: null },
          [],
          undefined,
          undefined,
          {},
          true,
        ),
      ),
    ).not.toBeNull();
    TestBed.resetTestingModule();

    const signedIn = await render(
      {
        loginRequired: true,
        canHost: true,
        email: 'a@dev.test',
        role: 'ADMIN',
        displayName: 'Ada',
      },
      [],
      undefined,
      undefined,
      {},
      true,
    );
    expect(link(signedIn)?.textContent).toContain('Development sign-in');
  });

  it('is not offered in a production build, or where nobody signs in', async () => {
    expect(link(await render({ loginRequired: true, canHost: false, email: null }))).toBeNull();
    TestBed.resetTestingModule();

    expect(
      link(
        await render(
          { loginRequired: false, canHost: true, email: null },
          [],
          undefined,
          undefined,
          {},
          true,
        ),
      ),
    ).toBeNull();
  });
});

describe('HomePage display name', () => {
  const signedIn = {
    loginRequired: true,
    canHost: true,
    email: 'olle@example.com',
    role: 'USER',
    displayName: 'Olle',
  } as const;

  it('lets a signed-in user change their name, and says why the server refused one', async () => {
    // The server's sign-in status has the name once it is saved; the page asks for it again after saving.
    let status: AuthStatus = signedIn;
    const authStatus = vi.fn(() => of(status));
    const setDisplayName = vi
      .fn()
      .mockReturnValueOnce(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 400,
              error: { message: "Names that look like an admin's are only for admins" },
            }),
        ),
      )
      .mockImplementationOnce(() => {
        status = { ...signedIn, displayName: 'Olle the Bold' };
        return of({ displayName: 'Olle the Bold' });
      });
    const el = await render(signedIn, [], undefined, undefined, { setDisplayName, authStatus });
    const change = () => menuItem(el, 'Change your name...');
    const save = async (name: string) => {
      const field = el.querySelector('input[name="displayName"]') as HTMLInputElement;
      field.value = name;
      (field.closest('form') as HTMLFormElement).requestSubmit();
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
    };

    change().click();
    TestBed.tick();
    await save('Admin');
    // Under the name being typed, not in the banner at the top.
    expect(el.querySelector('app-change-name-dialog [role="alert"]')?.textContent).toBe(
      "Names that look like an admin's are only for admins",
    );
    expect(el.querySelector('.banner.error')).toBeNull();

    expect(authStatus).toHaveBeenCalledTimes(1); // a refused name changes nothing

    await save('  Olle the Bold ');
    expect(setDisplayName).toHaveBeenLastCalledWith('  Olle the Bold ');
    expect(authStatus).toHaveBeenCalledTimes(2);
    expect(TestBed.inject(AuthService).displayName()).toBe('Olle the Bold');
    expect(menuName(el)).toBe('Olle the Bold');
    expect(el.querySelector('app-change-name-dialog')).toBeNull();
  });

  it('opens the name selected in a dialog from the menu, and Escape leaves it as it was with the focus back on the menu', async () => {
    const setDisplayName = vi.fn(() => of({ displayName: 'Olle the Bold' }));
    const el = await render(signedIn, [], undefined, undefined, { setDisplayName });
    document.body.appendChild(el);
    try {
      const trigger = el.querySelector<HTMLButtonElement>('app-account-menu button.trigger')!;
      const field = () => el.querySelector<HTMLInputElement>('input[name="displayName"]');
      trigger.click();
      TestBed.tick();
      menuItem(el, 'Change your name...').click();
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve));
      expect(el.querySelector<HTMLElement>('#account-menu-panel')!.hidden).toBe(true);
      expect(document.activeElement).toBe(field());
      expect(field()!.value).toBe('Olle');
      expect([field()!.selectionStart, field()!.selectionEnd]).toEqual([0, 4]);

      field()!.value = 'Olle the Bold';
      field()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      TestBed.tick();

      expect(field()).toBeNull();
      expect(setDisplayName).not.toHaveBeenCalled();
      expect(menuName(el)).toBe('Olle');
      expect(document.activeElement).toBe(trigger);
    } finally {
      el.remove();
    }
  });

  it('saves a new name without creating the campaign whose name is typed in', async () => {
    const setDisplayName = vi.fn(() => of({ displayName: 'Olle the Bold' }));
    const createSession = vi.fn(() => of({ sessionId: 's', participantId: 'p' } as SessionInfo));
    const el = await render(signedIn, [], undefined, undefined, {
      setDisplayName,
      createSession,
    });
    const campaign = el.querySelector('input[name="sessionName"]') as HTMLInputElement;
    campaign.value = 'Dragon Hunt';
    campaign.dispatchEvent(new Event('input'));
    menuItem(el, 'Change your name...').click();
    TestBed.tick();

    const field = el.querySelector('input[name="displayName"]') as HTMLInputElement;
    const nameForm = field.closest('form') as HTMLFormElement;
    expect(nameForm.parentElement?.closest('form')).toBeNull(); // forms do not nest
    field.value = 'Olle the Bold';
    nameForm.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));

    expect(setDisplayName).toHaveBeenCalledWith('Olle the Bold');
    expect(createSession).not.toHaveBeenCalled();
  });

  it('joins a signed-in user under their display name, without asking for one', async () => {
    const joinSession = vi.fn(() => of({ sessionId: 's', participantId: 'p' } as SessionInfo));
    const el = await render(
      signedIn,
      [],
      { restore: async () => false, enter: vi.fn() },
      undefined,
      {
        joinSession,
      },
    );
    const code = el.querySelector('input[name="joinCode"]') as HTMLInputElement;
    code.value = 'ABCD2345';
    code.dispatchEvent(new Event('input'));
    TestBed.tick();

    (code.closest('form') as HTMLFormElement).requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));

    expect(joinSession).toHaveBeenCalledWith('ABCD2345', null, null);
  });
});

describe('HomePage rejoin keys', () => {
  afterEach(() => vi.clearAllMocks());

  it("keeps a rejoin link's key out of the address bar and the browser's history", async () => {
    const navigate = vi.fn(async (..._: unknown[]) => true);
    await render(
      { loginRequired: false, canHost: true, email: null },
      [],
      undefined,
      navigate,
      {
        me: () => throwError(() => new Error('no session')),
        invite: () => of({ sessionName: 'Tomb' }),
      },
      false,
      'ABCD2345',
      vi.fn(),
      'the-secret',
    );

    expect(navigate).toHaveBeenCalledWith([], {
      queryParams: { key: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });

  async function joinGetting(rejoinKey: string | null) {
    const joinSession = vi.fn(() =>
      of({ sessionId: 's9', participantId: 'p9', displayName: 'Pia', role: 'PLAYER', rejoinKey }),
    );
    const el = await render(
      { loginRequired: false, canHost: true, email: null },
      [],
      { restore: async () => false, enter: vi.fn() },
      undefined,
      { joinSession },
    );
    const code = el.querySelector('input[name="joinCode"]') as HTMLInputElement;
    code.value = 'ABCD2345';
    code.dispatchEvent(new Event('input'));
    const name = el.querySelector('input[name="playerName"]') as HTMLInputElement;
    name.value = 'Pia';
    name.dispatchEvent(new Event('input'));
    TestBed.tick();
    (code.closest('form') as HTMLFormElement).requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));
    expect(joinSession).toHaveBeenCalled();
  }

  it('remembers the key the server hands out, with the campaign it is for', async () => {
    await joinGetting('new-key');

    expect(rejoinKeys.remember).toHaveBeenCalledWith('ABCD2345', {
      rejoinKey: 'new-key',
      displayName: 'Pia',
      role: 'PLAYER',
      sessionId: 's9',
    });
  });

  it('never replaces a remembered key with none (the server keeps only hashes)', async () => {
    await joinGetting(null);

    expect(rejoinKeys.remember).not.toHaveBeenCalled();
  });
});

describe('HomePage joining', () => {
  async function joinFailingWith(status: number): Promise<HTMLElement> {
    const el = await render(
      { loginRequired: false, canHost: true, email: null },
      [],
      undefined,
      undefined,
      {
        joinSession: () => throwError(() => new HttpErrorResponse({ status })),
      },
    );
    const type = (name: string, text: string) => {
      const input = el.querySelector(`input[name="${name}"]`) as HTMLInputElement;
      input.value = text;
      input.dispatchEvent(new Event('input'));
    };
    type('joinCode', 'ABCD2345');
    type('playerName', 'Alice');
    TestBed.tick();
    (
      el.querySelector('input[name="joinCode"]')!.closest('form') as HTMLFormElement
    ).requestSubmit();
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
    return el;
  }

  it('says when an invitation code is wrong', async () => {
    expect((await joinFailingWith(404)).textContent).toContain(
      'No game found with that invitation code.',
    );
  });

  it("says that it is the server's problem when nobody can join for now", async () => {
    expect((await joinFailingWith(503)).textContent).toContain(
      "You can't join right now: the server has a problem. Try again in a few minutes.",
    );
  });

  it('says when there were too many wrong invitation codes', async () => {
    expect((await joinFailingWith(429)).textContent).toContain('Too many wrong invitation codes.');
  });
});

describe('HomePage games of this browser', () => {
  const login = (sessionName: string, participantId: string, role: 'GM' | 'PLAYER'): SessionInfo =>
    ({
      sessionId: `s-${participantId}`,
      sessionName,
      participantId,
      displayName: 'Olle',
      role,
      mayArchive: true,
    }) as SessionInfo;
  const open = { loginRequired: false, canHost: true, email: null };

  afterEach(() => setTabParticipant(null));

  it("shows each game's planned sessions on its row, and keeps a change made there", async () => {
    const games = [login('Kryptan', 'p1', 'PLAYER'), login('Mine', 'p2', 'GM')];
    const away = schedule({ sessions: [plannedSession({ absentYou: true, absent: ['Olle'] })] });
    const el = await render(open, games, undefined, undefined, {
      schedules: () => of([{ participantId: 'p1', schedule: schedule() }]),
      absent: () => of(away),
    });

    const rows = [...el.querySelectorAll('app-your-games li.game')];
    expect(rows[0].querySelector('app-session-schedule .next')?.textContent).toContain(
      'Next session',
    );
    expect(rows[1].querySelector('app-session-schedule')).toBeNull();

    [...rows[0].querySelectorAll<HTMLButtonElement>('app-session-schedule button')]
      .find((b) => b.textContent?.trim() === "Can't make it")!
      .click();
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.inject(ApplicationRef).tick();

    expect(rows[0].querySelector('.you-absent')?.textContent).toBe("You can't make it");
  });

  describe('deleting a campaign', () => {
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.inject(ApplicationRef).tick();
    };
    const button = (el: HTMLElement, words: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === words,
      );
    const names = (el: HTMLElement) =>
      [...el.querySelectorAll('li.game .name')].map((n) => n.textContent);
    const mine = { ...login('Mine', 'p2', 'GM'), sessionId: 's2', mayDelete: true };
    const preview = { name: 'Mine', others: [], nextSession: null };

    it('asks first, then takes its row away and offers Undo, with the focus on the list', async () => {
      const deleteCampaign = vi.fn(() => of(void 0));
      const campaignDeletion = vi.fn(() => of(preview));
      const el = await render(
        open,
        [login('Kryptan', 'p1', 'PLAYER'), mine],
        undefined,
        undefined,
        {
          campaignDeletion,
          deleteCampaign,
        },
      );
      document.body.append(el);

      button(el, 'Delete campaign...')!.click();
      await settle();
      expect(campaignDeletion).toHaveBeenCalledWith('p2');
      expect(el.querySelector('[role="dialog"] h2')?.textContent).toBe('Delete Mine?');
      expect(deleteCampaign).not.toHaveBeenCalled();

      button(el, 'Delete campaign')!.click();
      await settle();
      await settle();
      expect(deleteCampaign).toHaveBeenCalledWith('p2');
      expect(el.querySelector('[role="dialog"]')).toBeNull();
      expect(names(el)).toEqual(['Kryptan']);
      expect(told()).toEqual(['info: Moved Mine to the trash.']);
      expect(rejoinKeys.forgetSession).not.toHaveBeenCalled(); // it still brings a guest back once restored
      expect(document.activeElement?.id).toBe('your-games-heading');
      el.remove();
    });

    const DAY = 24 * 60 * 60 * 1000;
    const trashed: TrashedCampaign = {
      participantId: 'p2',
      name: 'Mine',
      trashedAt: new Date().toISOString(),
      goneAt: new Date(Date.now() + 30 * DAY).toISOString(),
      byAdmin: false,
      others: false,
    };
    /** Presses the button of the newest notice. */
    const pressNotice = async () => {
      const notices = TestBed.inject(NoticeService);
      notices.act(notices.notices().at(-1)!.id);
      await settle();
      await settle();
    };

    it('restores it with Undo, and from the trash', async () => {
      let logins = [mine];
      let trash: TrashedCampaign[] = [];
      const restoreCampaign = vi.fn(() => {
        logins = [mine];
        trash = [];
        return of(void 0);
      });
      const el = await render(open, [], undefined, undefined, {
        logins: () => of(logins),
        trash: () => of(trash),
        campaignDeletion: () => of(preview),
        deleteCampaign: () => {
          logins = [];
          trash = [trashed];
          return of(void 0);
        },
        restoreCampaign,
      });
      const remove = async () => {
        button(el, 'Delete campaign...')!.click();
        await settle();
        button(el, 'Delete campaign')!.click();
        await settle();
        await settle();
      };

      await remove();
      expect(el.querySelector('details.trash summary')?.textContent?.trim()).toBe('Trash (1)');
      await pressNotice();
      expect(restoreCampaign).toHaveBeenCalledWith('p2');
      expect(told().at(-1)).toBe('success: Restored Mine.');
      expect(names(el)).toEqual(['Mine']);
      expect(el.querySelector('details.trash')).toBeNull();

      await remove();
      button(el, 'Restore')!.click();
      await settle();
      await settle();
      expect(restoreCampaign).toHaveBeenCalledTimes(2);
      expect(names(el)).toEqual(['Mine']);
    });

    it('says why a campaign could not be restored', async () => {
      const el = await render(open, [], undefined, undefined, {
        trash: () => of([trashed]),
        restoreCampaign: () => throwError(() => new Error('down')),
      });
      button(el, 'Restore')!.click();
      await settle();

      expect(told()).toEqual(['error: Could not restore Mine. Try again.']);
      expect(el.querySelector('details.trash')).not.toBeNull();
    });

    it('deletes it for good from the trash, once asked, with a last copy to download', async () => {
      const deleteCampaignForGood = vi
        .fn()
        .mockReturnValueOnce(throwError(() => new Error('down')))
        .mockReturnValue(of(void 0));
      const el = await render(open, [], undefined, undefined, {
        trash: () => of([trashed]),
        deleteCampaignForGood,
      });
      button(el, 'Delete for good...')!.click();
      await settle();
      const dialog = () => el.querySelector('[role="dialog"]');
      expect(dialog()?.querySelector('h2')?.textContent).toBe('Delete Mine for good?');
      expect(dialog()?.querySelector('a[download]')?.getAttribute('href')).toBe(
        '/api/me/logins/p2/campaign/trash-export',
      );

      button(el, 'Delete for good')!.click();
      await settle();
      expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain(
        'Could not delete the campaign',
      );
      button(el, 'Delete for good')!.click();
      await settle();
      expect(deleteCampaignForGood).toHaveBeenCalledWith('p2');
      expect(dialog()).toBeNull();
      expect(el.querySelector('details.trash')).toBeNull();
      expect(told()).toEqual(['success: Deleted Mine for good.']);
    });

    it('archives a campaign without asking, and moves it back with Undo', async () => {
      const archiveCampaign = vi.fn(() => of(void 0));
      const el = await render(open, [mine], undefined, undefined, { archiveCampaign });
      const inArchive = () => !!el.querySelector('details.archived li.game');

      button(el, 'Archive campaign')!.click();
      await settle();
      expect(archiveCampaign).toHaveBeenCalledWith('p2', true);
      expect(inArchive()).toBe(true);
      expect(told()).toEqual(['info: Archived Mine, on your list only.']);

      await pressNotice();
      expect(archiveCampaign).toHaveBeenLastCalledWith('p2', false);
      expect(inArchive()).toBe(false);
      expect(told()).toEqual(['success: Moved Mine back to your campaigns.']);
    });

    it('still takes Undo when the user has gone on to another page', async () => {
      const restoreCampaign = vi.fn(() => of(void 0));
      const el = await render(open, [mine], undefined, undefined, {
        campaignDeletion: () => of(preview),
        deleteCampaign: () => of(void 0),
        restoreCampaign,
      });
      button(el, 'Delete campaign...')!.click();
      await settle();
      button(el, 'Delete campaign')!.click();
      await settle();
      const notices = TestBed.inject(NoticeService);
      const ofDeletion = notices.notices()[0].id;
      page.destroy();

      notices.act(ofDeletion);
      await settle();
      expect(restoreCampaign).toHaveBeenCalledWith('p2');
      expect(told()).toEqual(['success: Restored Mine.']);
    });

    it('leaves the row where it is, and says so, when it could not be archived', async () => {
      const el = await render(open, [mine], undefined, undefined, {
        archiveCampaign: () => throwError(() => new Error('down')),
      });
      button(el, 'Archive campaign')!.click();
      await settle();

      expect(el.querySelector('details.archived')).toBeNull();
      expect(told()).toEqual(['error: Could not archive Mine. Try again.']);
    });

    it('renames a campaign in a dialog, on each of its rows', async () => {
      const gm = { ...mine, mayRename: true };
      const asPlayer = { ...login('Mine', 'p4', 'PLAYER'), sessionId: 's2' };
      const renameCampaign = vi
        .fn()
        .mockReturnValueOnce(throwError(() => new Error('down')))
        .mockReturnValue(of({ name: 'Dark Woods' }));
      const other = { ...login('Kryptan', 'p1', 'PLAYER'), sessionId: 's1' };
      const el = await render(open, [gm, asPlayer, other], undefined, undefined, {
        renameCampaign,
      });
      const dialog = () => el.querySelector('[role="dialog"]');

      button(el, 'Rename campaign...')!.click();
      await settle();
      const field = dialog()!.querySelector<HTMLInputElement>('input')!;
      expect(field.value).toBe('Mine');
      field.value = ' Dark Woods ';
      field.dispatchEvent(new Event('input'));
      await settle();
      button(el, 'Save')!.click();
      await settle();
      expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
        'Could not rename the campaign. Try again.',
      );
      expect(names(el)).toEqual(['Mine', 'Mine', 'Kryptan']);

      button(el, 'Save')!.click();
      await settle();
      expect(renameCampaign).toHaveBeenLastCalledWith('p2', 'Dark Woods');
      expect(dialog()).toBeNull();
      expect(names(el)).toEqual(['Dark Woods', 'Dark Woods', 'Kryptan']);
    });

    describe('offered to the user', () => {
      const offered = {
        ...login('Theirs', 'p3', 'GM'),
        sessionId: 's3',
        gmName: 'Olle',
        offered: true,
      };

      it('is theirs once they accept, with what an owner may do', async () => {
        let logins: SessionInfo[] = [offered];
        const acceptCampaign = vi
          .fn()
          .mockReturnValueOnce(throwError(() => new Error('down')))
          .mockImplementation(() => {
            logins = [{ ...offered, offered: false, owner: true, mayDelete: true }];
            return of(void 0);
          });
        const el = await render(open, [], undefined, undefined, {
          logins: () => of(logins),
          acceptCampaign,
        });

        button(el, 'Accept...')!.click();
        await settle();
        expect(el.querySelector('[role="dialog"] h2')?.textContent).toBe(
          'Become the owner of Theirs?',
        );
        button(el, 'Become owner')!.click();
        await settle();
        expect(el.querySelector('[role="dialog"] [role="alert"]')?.textContent).toBe(
          'Could not accept the campaign. Try again.',
        );

        button(el, 'Become owner')!.click();
        await settle();
        await settle();
        expect(acceptCampaign).toHaveBeenLastCalledWith('p3');
        expect(el.querySelector('[role="dialog"], .offered')).toBeNull();
        expect(button(el, 'Delete campaign...')).toBeDefined();
        expect(told()).toEqual(['success: Theirs is yours now.']);
      });

      it('stays with its owner when they say no, and they stay in it', async () => {
        const declineCampaign = vi
          .fn()
          .mockReturnValueOnce(throwError(() => new Error('down')))
          .mockReturnValue(of(void 0));
        const el = await render(open, [offered], undefined, undefined, { declineCampaign });

        button(el, 'No thanks')!.click();
        await settle();
        expect(told()).toEqual(['error: Could not send your answer. Try again.']);
        expect(el.querySelector('.offered')).not.toBeNull();

        button(el, 'No thanks')!.click();
        await settle();
        expect(declineCampaign).toHaveBeenCalledWith('p3');
        expect(el.querySelector('.offered')).toBeNull();
        expect(names(el)).toEqual(['Theirs']);
        expect(told().at(-1)).toBe(
          'info: You said no to Theirs. You are still a Game Master of it.',
        );
      });
    });

    it('leaves a campaign once asked, and forgets the key that no longer works', async () => {
      const theirs = { ...login('Theirs', 'p3', 'PLAYER'), sessionId: 's3', mayLeave: true };
      const leaveCampaign = vi
        .fn()
        .mockReturnValueOnce(throwError(() => new Error('down')))
        .mockReturnValue(of(void 0));
      const el = await render(open, [theirs], undefined, undefined, { leaveCampaign });

      button(el, 'Leave campaign...')!.click();
      await settle();
      expect(el.querySelector('[role="dialog"] h2')?.textContent).toBe('Leave Theirs?');
      button(el, 'Leave campaign')!.click();
      await settle();
      expect(el.querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain(
        'Could not leave the campaign',
      );

      button(el, 'Leave campaign')!.click();
      await settle();
      expect(leaveCampaign).toHaveBeenCalledWith('p3');
      expect(names(el)).toEqual([]);
      expect(rejoinKeys.forgetSession).toHaveBeenCalledWith('s3');
      expect(told()).toEqual(['success: You left Theirs.']);
    });

    it('keeps the campaign and says why when it could not be deleted', async () => {
      const el = await render(open, [mine], undefined, undefined, {
        campaignDeletion: () => of(preview),
        deleteCampaign: () => throwError(() => new Error('down')),
      });
      button(el, 'Delete campaign...')!.click();
      await settle();
      button(el, 'Delete campaign')!.click();
      await settle();

      expect(el.querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain(
        'Could not delete the campaign',
      );
      expect(button(el, 'Delete campaign')!.disabled).toBe(false);
      button(el, 'Cancel')!.click();
      await settle();
      expect(names(el)).toEqual(['Mine']);
    });

    describe('when no answer comes, or the server fails', () => {
      const lost = new HttpErrorResponse({ status: 0, error: new TypeError('Failed to fetch') });
      const failed = new HttpErrorResponse({ status: 502 });
      const game = { ...mine, mayRename: true, mayLeave: true, offered: true };
      it.each([
        [
          'deleteCampaign',
          ['Delete campaign...', 'Delete campaign'],
          'Mine was moved to the trash',
        ],
        ['deleteCampaignForGood', ['Delete for good...', 'Delete for good'], 'Gone was deleted'],
        ['restoreCampaign', ['Restore'], 'Gone was restored'],
        ['archiveCampaign', ['Archive campaign'], 'Mine was archived'],
        ['renameCampaign', ['Rename campaign...', 'Save'], 'Mine was renamed'],
        ['acceptCampaign', ['Accept...', 'Become owner'], 'Mine is yours now'],
        ['declineCampaign', ['No thanks'], 'your answer arrived'],
        ['leaveCampaign', ['Leave campaign...', 'Leave campaign'], 'you left Mine'],
      ])('says that it is not certain (%s)', async (call, buttons, done) => {
        for (const [error, why] of [
          [lost, 'gave no answer'],
          [failed, 'failed'],
        ] as const) {
          TestBed.resetTestingModule();
          const el = await render(open, [game], undefined, undefined, {
            campaignDeletion: () => of(preview),
            trash: () => of([{ ...trashed, name: 'Gone' }]),
            [call]: () => throwError(() => error),
          });
          for (const words of buttons) {
            button(el, words)!.click();
            await settle();
            const field = el.querySelector<HTMLInputElement>('[role="dialog"] input');
            if (field && call === 'renameCampaign') {
              field.value = 'Dark Woods';
              field.dispatchEvent(new Event('input'));
              await settle();
            }
          }

          const said = el.querySelector('[role="dialog"] [role="alert"]')?.textContent ?? told()[0];
          expect(said?.replace(/^error: /, '').trim()).toBe(
            `The server ${why}, so it is not certain whether ${done}. Load the page again in a moment to be sure.`,
          );
        }
      });
    });

    it('leaves an answer that comes after the dialog was closed', async () => {
      const answer = new Subject<typeof preview>();
      const el = await render(open, [mine], undefined, undefined, {
        campaignDeletion: () => answer,
      });
      button(el, 'Delete campaign...')!.click();
      await settle();
      button(el, 'Close')!.click();
      answer.next(preview);
      await settle();

      expect(el.querySelector('[role="dialog"]')).toBeNull();
    });
  });

  it('shows the games without sessions when those could not be had', async () => {
    const el = await render(open, [login('Kryptan', 'p1', 'PLAYER')], undefined, undefined, {
      schedules: () => throwError(() => new Error('down')),
    });

    expect(el.querySelector('app-your-games li.game')).not.toBeNull();
    expect(el.querySelector('app-session-schedule')).toBeNull();
  });

  it('offers a new tab the games this browser is in, and opens the chosen one in this tab', async () => {
    const enter = vi.fn();
    const navigate = vi.fn(async (_: unknown) => true);
    const restore = vi.fn(async () => true);
    const el = await render(
      open,
      [login('Sasserine', 'p1', 'GM'), login('C1', 'p2', 'PLAYER')],
      { restore, enter },
      navigate,
    );

    expect(restore).not.toHaveBeenCalled();
    expect(preloadBoardPage).not.toHaveBeenCalled();
    const rows = [...el.querySelectorAll('app-your-games li.game')].map((li) =>
      li.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(rows).toEqual([
      'SasserineYou are the Game Master Archive campaign Enter Enter as a player',
      'C1You play as Olle Archive campaign Enter',
    ]);
    (el.querySelector('[aria-label="Enter C1 as Olle"]') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(enter).toHaveBeenCalledWith(expect.objectContaining({ participantId: 'p2' }));
    expect(navigate).toHaveBeenCalledWith(['/board']);
    expect(preloadBoardPage).toHaveBeenCalledOnce(); // with the press, not before
  });

  it('takes a tab that is in a game straight back to it', async () => {
    setTabParticipant('p1');
    const navigate = vi.fn(async (_: unknown) => true);
    let asked = 0;
    const el = await render(
      open,
      [login('Sasserine', 'p1', 'GM')],
      {
        restore: async () => {
          // The board's page is being fetched by the time the server is asked whose tab this is.
          asked = preloadBoardPage.mock.calls.length;
          return true;
        },
      },
      navigate,
    );
    expect(asked).toBe(1);
    expect(navigate).toHaveBeenCalledWith(['/board']);
    expect(el.querySelector('app-your-games li.game')).toBeNull();
    expect(tabParticipant()).toBe('p1');
  });

  it("logs this browser in to a game before opening it, e.g. one of the user's from another device", async () => {
    const enter = vi.fn();
    const enterLogin = vi.fn(() => of(login('Elsewhere', 'p9', 'PLAYER')));
    const el = await render(
      { loginRequired: true, canHost: true, email: 'olle@example.com', role: 'USER' },
      [login('Elsewhere', 'p9', 'PLAYER')],
      { restore: async () => false, enter },
      async () => true,
      { enterLogin },
    );

    expect(el.querySelector('#your-games-heading')?.textContent?.trim()).toBe('Your campaigns');
    (el.querySelector('[aria-label="Enter Elsewhere as Olle"]') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve));

    expect(enterLogin).toHaveBeenCalledWith('p9', false);
    expect(enter).toHaveBeenCalledWith(expect.objectContaining({ participantId: 'p9' }));
  });

  it('lets a GM enter their game as a player', async () => {
    const enter = vi.fn();
    const enterLogin = vi.fn(() => of({ ...login('Sasserine', 'p1', 'PLAYER'), asPlayer: true }));
    const el = await render(
      open,
      [login('Sasserine', 'p1', 'GM')],
      { restore: async () => false, enter },
      async () => true,
      { enterLogin },
    );

    // Enter and the quieter Enter as a player sit together, apart from the campaign's name.
    expect(
      [...el.querySelectorAll('app-your-games li.game .actions button:not(app-menu button)')].map(
        (b) => b.textContent?.trim(),
      ),
    ).toEqual(['Enter', 'Enter as a player']);
    (el.querySelector('[aria-label="Enter Sasserine as a player"]') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve));

    expect(enterLogin).toHaveBeenCalledWith('p1', true);
    expect(enter).toHaveBeenCalledWith(expect.objectContaining({ asPlayer: true }));
  });

  it('says to try again later when the server cannot open a game for now', async () => {
    const el = await render(
      open,
      [login('Gone', 'p3', 'PLAYER')],
      { restore: async () => false, enter: vi.fn() },
      async () => true,
      { enterLogin: () => throwError(() => new HttpErrorResponse({ status: 503 })) },
    );

    (el.querySelector('[aria-label="Enter Gone as Olle"]') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();

    expect(told()).toEqual([
      "error: Can't open Gone right now: the server has a problem. Try again in a few minutes.",
    ]);
  });

  it('says so when a game cannot be opened', async () => {
    const enter = vi.fn();
    const el = await render(
      open,
      [login('Gone', 'p3', 'PLAYER')],
      { restore: async () => false, enter },
      async () => true,
      { enterLogin: () => throwError(() => new Error('404')) },
    );

    (el.querySelector('[aria-label="Enter Gone as Olle"]') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();

    expect(enter).not.toHaveBeenCalled();
    expect(told()).toEqual(['error: Could not open Gone.']);
    expect(el.querySelector('.banner.error')).toBeNull();
  });

  it('leaves the list out when the browser is in no game', async () => {
    const el = await render(open);
    expect(el.querySelector('app-your-games')).toBeNull();
  });
});

describe('HomePage invitation', () => {
  const open: AuthStatus = {
    loginRequired: true,
    canHost: false,
    email: null,
    providers: ['GOOGLE', 'DISCORD'],
  };
  const joinCard = (el: HTMLElement) => el.querySelector('form.join') as HTMLFormElement;
  const game = {
    sessionId: 's1',
    sessionName: 'Kryptan',
    participantId: 'p1',
    displayName: 'Olle',
    role: 'GM',
  } as SessionInfo;

  it('puts joining first for someone who came with an invite link, with the cursor in their name', async () => {
    const el = await render(open, [], undefined, undefined, {}, false, 'abcd2345');

    const card = joinCard(el);
    expect(card.classList).toContain('invited');
    expect(card.querySelector('h2')?.textContent?.trim()).toBe('Join the game');
    expect(card.textContent?.replace(/\s+/g, ' ')).toContain(
      'You have been invited to a game. Enter your name and press Join game.',
    );
    expect((card.querySelector('input[name="joinCode"]') as HTMLInputElement).value).toBe(
      'ABCD2345',
    );
    expect(document.activeElement).toBe(card.querySelector('input[name="playerName"]'));
  });

  it('leaves running a game of their own to one line under the join card', async () => {
    const el = await render(open, [], undefined, undefined, {}, false, 'abcd2345');

    expect([...el.querySelectorAll('h2')].map((h) => h.textContent?.trim())).toEqual([
      'Join the game',
    ]);
    const line = el.querySelector('.run-own') as HTMLElement;
    expect(line.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Run a game of your own? An admin approves new accounts: sign in with Google or sign in with Discord.',
    );
    expect(line.querySelector('a')?.getAttribute('href')).toBe('/oauth2/authorization/google');
  });

  it('shows a visitor who came without an invite the Game Master tools, with signing in to run a game', async () => {
    const el = await render(open);
    expect(el.querySelector('.run-own')).toBeNull();
    const tools = el.querySelector('details.gm-tools') as HTMLDetailsElement;
    expect(tools.querySelector('h2')?.textContent?.trim()).toBe('Run your own game');
    expect(tools.querySelector('a.button')?.textContent?.trim()).toBe('Sign in with Google');
  });

  it("names the campaign the invite link is for, asking the server with the link's code", async () => {
    const invite = vi.fn(() => of({ sessionName: 'Dragons of the North' }));
    const el = await render(open, [], undefined, undefined, { invite }, false, 'abcd2345');

    expect(invite).toHaveBeenCalledWith('ABCD2345');
    const card = joinCard(el);
    expect(card.querySelector('h2')?.textContent?.trim()).toBe('Join Dragons of the North');
    expect(card.textContent?.replace(/\s+/g, ' ')).toContain(
      'You have been invited to Dragons of the North. Enter your name and press Join game.',
    );
  });

  it('says when the invite link no longer works, as its code belongs to no campaign', async () => {
    const invite = vi.fn(() => throwError(() => new HttpErrorResponse({ status: 404 })));
    const el = await render(open, [], undefined, undefined, { invite }, false, 'OLDCODE1');

    expect(joinCard(el).querySelector('[role=alert]')?.textContent).toContain(
      'This invite link does not work any more',
    );
  });

  it('keeps quiet about other failures, such as too many wrong codes', async () => {
    const invite = vi.fn(() => throwError(() => new HttpErrorResponse({ status: 429 })));
    const el = await render(open, [], undefined, undefined, { invite }, false, 'ABCD2345');

    expect(joinCard(el).querySelector('[role=alert]')).toBeNull();
    expect(joinCard(el).querySelector('h2')?.textContent?.trim()).toBe('Join the game');
  });

  it('puts the cursor on Join for an invited user who is signed in, as their name is known', async () => {
    const el = await render(
      { loginRequired: true, canHost: true, email: 'ada@example.com', displayName: 'Ada' },
      [],
      undefined,
      undefined,
      {},
      false,
      'ABCD2345',
    );

    expect(joinCard(el).textContent).toContain('Press Join game to take your seat.');
    expect(document.activeElement?.textContent?.trim()).toBe('Join game');
  });

  it('has joining first, then the games, then the Game Master tools, closed at first', async () => {
    const el = await render({ loginRequired: false, canHost: true, email: null }, [game]);

    expect([...el.querySelectorAll('h2')].map((h) => h.textContent?.trim())).toEqual([
      'Join a game',
      'Your campaigns',
      'Game Master tools',
    ]);
    const card = joinCard(el);
    expect(card.querySelector('label')?.textContent?.trim()).toBe('Invitation code');
    expect((card.querySelector('input[name="joinCode"]') as HTMLInputElement).placeholder).toBe(
      'Enter your invitation code',
    );
    expect(card.textContent).toContain(
      "Don't have a code? Ask your Game Master to send you an invitation.",
    );
    expect((el.querySelector('details.gm-tools') as HTMLDetailsElement).open).toBe(false);
    expect(el.querySelector('.gm-tools summary')?.textContent).toContain('Open tools');
  });

  it('remembers in this browser whether the Game Master tools were left open', async () => {
    localStorage.removeItem(GM_TOOLS_OPEN_KEY);
    const el = await render({ loginRequired: false, canHost: true, email: null }, [game]);
    const tools = el.querySelector('details.gm-tools') as HTMLDetailsElement;

    tools.open = true;
    tools.dispatchEvent(new Event('toggle'));
    TestBed.tick();
    expect(localStorage.getItem(GM_TOOLS_OPEN_KEY)).toBe('1');
    expect(el.querySelector('.gm-tools summary')?.textContent).toContain('Close tools');
    expect(tools.querySelector('form.create input[name="sessionName"]')).not.toBeNull();

    TestBed.resetTestingModule();
    const again = await render({ loginRequired: false, canHost: true, email: null }, [game]);
    expect((again.querySelector('details.gm-tools') as HTMLDetailsElement).open).toBe(true);
    localStorage.removeItem(GM_TOOLS_OPEN_KEY);
  });

  it('keeps the usual order and words without an invite, and asks the server nothing', async () => {
    const invite = vi.fn(() => of({ sessionName: 'X' }));
    const el = await render(open, [], undefined, undefined, { invite });
    expect(invite).not.toHaveBeenCalled();

    const card = joinCard(el);
    expect(card.classList).not.toContain('invited');
    expect(card.querySelector('h2')?.textContent?.trim()).toBe('Join a game');
    expect(card.textContent).not.toContain('invited');
  });
});

describe('HomePage for somebody without any campaign', () => {
  const guest: AuthStatus = { loginRequired: false, canHost: true, email: null };
  const signedOut: AuthStatus = {
    loginRequired: true,
    canHost: false,
    email: null,
    providers: ['GOOGLE', 'DISCORD'],
  };
  const signedIn: AuthStatus = {
    loginRequired: true,
    canHost: true,
    email: 'ada@example.com',
    displayName: 'Ada',
    role: 'USER',
    providers: ['GOOGLE'],
  };
  const mine = {
    sessionId: 's1',
    sessionName: 'Mine',
    participantId: 'p1',
    displayName: 'Ada',
    role: 'GM',
    mayLeave: true,
    mayArchive: true,
  } as SessionInfo;
  const refused = () => throwError(() => new HttpErrorResponse({ status: 500 }));

  const words = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim();
  const card = (el: HTMLElement) => el.querySelector('.gm-tools') as HTMLElement;
  const button = (el: HTMLElement) => card(el).querySelector('.toggle');
  const headings = (el: HTMLElement) => [...el.querySelectorAll('h2')].map((h) => words(h));
  const scrolled = vi.fn();
  /** Presses the card's summary, and waits for the toggle event, which comes after it. */
  const press = async (el: HTMLElement) => {
    card(el).scrollIntoView = scrolled; // jsdom has none
    (card(el).querySelector('summary') as HTMLElement).click();
    await new Promise((resolve) => setTimeout(resolve, 10));
    TestBed.tick();
  };

  beforeEach(() => {
    localStorage.removeItem(GM_TOOLS_OPEN_KEY);
    scrolled.mockClear();
  });
  afterEach(() => localStorage.removeItem(GM_TOOLS_OPEN_KEY));

  it.each([
    ['a guest where anybody may', guest],
    ['an approved user', signedIn],
  ])('offers %s to create their first one, in place of the empty list', async (_, status) => {
    const el = await render(status);

    expect(headings(el)).toEqual(['Join a game', 'Run your own game']);
    expect(words(card(el).querySelector('.lead'))).toBe(
      'A campaign holds your maps, characters and players. Give it a name to start.',
    );
    expect(words(button(el))).toBe('Create your first campaign');
    expect(button(el)?.classList).toContain('primary');
    expect(button(el)?.hasAttribute('aria-hidden')).toBe(false); // it says what a press does
    expect(card(el).textContent).not.toContain('Manage a campaign of yours');
    expect(card(el).querySelector('summary')?.textContent).not.toContain('account');
  });

  it('opens the form in place when pressed, with the cursor in the name', async () => {
    const el = await render(guest);
    document.body.append(el);
    await press(el);

    expect((card(el) as HTMLDetailsElement).open).toBe(true);
    expect(document.activeElement?.getAttribute('name')).toBe('sessionName');
    expect(scrolled).toHaveBeenCalledWith({ block: 'nearest' });
    expect(words(button(el))).toBe('Close');
    expect(button(el)?.classList).not.toContain('primary');
    expect(button(el)?.getAttribute('aria-hidden')).toBe('true');
    el.remove();
  });

  it('leaves the cursor alone when the card was left open, and when it is closed', async () => {
    localStorage.setItem(GM_TOOLS_OPEN_KEY, '1');
    const el = await render(guest);
    document.body.append(el);
    const details = card(el) as HTMLDetailsElement;
    expect(details.open).toBe(true);
    details.dispatchEvent(new Event('toggle')); // as the browser sends for one that is open at first
    expect(document.activeElement?.getAttribute('name')).not.toBe('sessionName');

    await press(el);
    expect(details.open).toBe(false);
    expect(document.activeElement?.getAttribute('name')).not.toBe('sessionName');
    expect(scrolled).not.toHaveBeenCalled();
    el.remove();
  });

  it('tells somebody signed out that it takes an account, with the ways to sign in once pressed', async () => {
    const el = await render(signedOut);
    document.body.append(el);

    expect(headings(el)).toEqual(['Join a game', 'Run your own game']);
    expect(words(card(el).querySelector('.lead'))).toBe(
      'Create an account to create a campaign. An admin approves each new account first.',
    );
    expect(words(button(el))).toBe('Sign in or create an account');

    await press(el);
    const body = card(el).querySelector('.tools-body') as HTMLElement;
    expect(words(body)).toContain(
      'The first time you sign in, your account is created. Once an admin has approved it, you can create campaigns.',
    );
    expect(words(body)).toContain('Already have an account? Sign in the same way as before.');
    expect([...body.querySelectorAll('a.button')].map(words)).toEqual([
      'Sign in with Google',
      'Sign in with Discord',
    ]);
    expect(body.contains(document.activeElement)).toBe(false); // the words come before the ways
    expect(scrolled).toHaveBeenCalledWith({ block: 'nearest' }); // it opened below the window, maybe
    el.remove();
  });

  it('says that the account waits for approval, with nothing to open', async () => {
    const el = await render({ ...signedIn, canHost: false, role: 'PENDING' });

    expect(headings(el)).toEqual(['Join a game', 'Run your own game']);
    expect(words(card(el).querySelector('.lead'))).toBe(
      'Your account is waiting for an admin to approve it. Until then you can join games as a player.',
    );
    expect(card(el).tagName).toBe('SECTION');
    expect(button(el)).toBeNull();
    expect(card(el).querySelector('.guides')).not.toBeNull();
  });

  it('says so where an account is needed and the server offers no way to sign in', async () => {
    const el = await render({ ...signedOut, providers: [] });

    expect(words(card(el).querySelector('.lead'))).toBe(
      'Creating campaigns needs an account, and this server has no way to sign in set up.',
    );
    expect(button(el)).toBeNull();
  });

  it('keeps the button in a development build, whose made-up users are inside', async () => {
    const el = await render({ ...signedOut, providers: [] }, [], undefined, undefined, {}, true);

    expect(words(button(el))).toBe('Sign in or create an account');
    expect(card(el).querySelector('a[href="/api/auth/dev"]')).not.toBeNull();
  });

  it('offers an admin without campaigns a first one, as anybody else', async () => {
    const el = await render({ ...signedIn, role: 'ADMIN' });

    expect(headings(el)).toEqual(['Join a game', 'Run your own game']);
    expect(words(button(el))).toBe('Create your first campaign');
  });

  it('shows neither the list nor the offer until both the campaigns and the trash are read', async () => {
    const logins = new Subject<SessionInfo[]>();
    const trash = new Subject<TrashedCampaign[]>();
    const el = await render(guest, [], undefined, undefined, {
      logins: () => logins,
      trash: () => trash,
    });
    const answer = async <T>(subject: Subject<T>, value: T) => {
      subject.next(value);
      subject.complete();
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
    };
    expect(headings(el)).toEqual(['Join a game', 'Game Master tools']);
    await answer(logins, []);
    expect(headings(el)).toEqual(['Join a game', 'Game Master tools']);
    await answer(trash, []);
    expect(headings(el)).toEqual(['Join a game', 'Run your own game']);
  });

  it('keeps the list and the usual words for somebody whose only campaign is archived or deleted', async () => {
    const archived = await render(signedIn, [{ ...mine, archived: true }]);
    expect(headings(archived)).toEqual(['Join a game', 'Your campaigns', 'Game Master tools']);
    TestBed.resetTestingModule();

    const gone: TrashedCampaign = {
      participantId: 'p1',
      name: 'Gone',
      trashedAt: '2026-12-20T10:00:00Z',
      goneAt: '2027-01-19T10:00:00Z',
      byAdmin: false,
      others: false,
    };
    const trashed = await render(signedIn, [], undefined, undefined, {
      trash: () => of([gone]),
    });
    expect(headings(trashed)).toEqual(['Join a game', 'Your campaigns', 'Game Master tools']);
  });

  it('does not say that there are none when the trash could not be read', async () => {
    const el = await render(signedIn, [], undefined, undefined, { trash: refused });

    expect(headings(el)).toEqual(['Join a game', 'Your campaigns', 'Game Master tools']);
    expect(words(el.querySelector('app-your-games .empty'))).toBe('No campaigns here now.');
  });

  it('keeps the list, with the focus on its heading, once the last campaign was left', async () => {
    const leaveCampaign = vi.fn(() => of(undefined));
    const el = await render(signedIn, [mine], undefined, undefined, { leaveCampaign });
    document.body.append(el);
    const page_ = page.componentInstance as unknown as {
      leaving: { set(value: unknown): void };
      leaveCampaign(): Promise<void>;
    };
    page_.leaving.set({ login: mine, error: null });
    await page_.leaveCampaign();
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));

    expect(headings(el)).toEqual(['Join a game', 'Your campaigns', 'Game Master tools']);
    expect(words(el.querySelector('app-your-games .empty'))).toBe('No campaigns here now.');
    expect(document.activeElement?.id).toBe('your-games-heading');
    el.remove();
  });

  it('offers nothing new to somebody who came by an invite link', async () => {
    const el = await render(guest, [], undefined, undefined, {}, false, 'ABCD2345');

    expect(headings(el)).toEqual(['Join the game', 'Game Master tools']);
    expect(words(button(el))).toBe('Open tools');
  });
});

describe('HomePage Game Master tools before the server has said who the visitor is', () => {
  /** What the page is first rendered with; the server's own answer is held back. */
  const anyone: AuthStatus = { loginRequired: false, canHost: true, email: null };

  /** The page over a server that has not answered yet; {@code answer} answers. */
  async function unanswered() {
    localStorage.setItem(GM_TOOLS_OPEN_KEY, '1');
    const status = new Subject<AuthStatus>();
    const el = await render(anyone, [], undefined, undefined, { authStatus: () => status });
    const tools = el.querySelector('details.gm-tools .tools-body') as HTMLElement;
    const answer = async (s: AuthStatus) => {
      status.next(s);
      status.complete();
      await TestBed.inject(AuthService).load();
      TestBed.tick();
    };
    return { tools, answer };
  }

  afterEach(() => localStorage.removeItem(GM_TOOLS_OPEN_KEY));

  it('offers neither the create form nor the sign-in, only a line saying it is checking', async () => {
    const { tools } = await unanswered();

    expect(tools.querySelector('form.create')).toBeNull();
    expect(tools.querySelector('app-create-from-file')).toBeNull();
    expect(tools.querySelector('.sign-in')).toBeNull();
    const checking = tools.querySelector('.checking');
    expect(checking?.getAttribute('role')).toBe('status');
    expect(checking?.textContent).toContain('Checking whether you can run a game here');
    expect(tools.querySelector('.guides')).not.toBeNull(); // the guides are for anyone
  });

  it('shows a guest the sign-in once the server asks for it, never the create form', async () => {
    const { tools, answer } = await unanswered();
    await answer({ loginRequired: true, canHost: false, email: null, providers: ['GOOGLE'] });

    expect(tools.querySelector('.checking')).toBeNull();
    expect(tools.querySelector('form.create')).toBeNull();
    expect(tools.textContent).toContain('The first time you sign in, your account is created.');
  });

  it('shows the create form once the server says the visitor may host', async () => {
    const { tools, answer } = await unanswered();
    await answer({ loginRequired: false, canHost: true, email: null });

    expect(tools.querySelector('.checking')).toBeNull();
    expect(tools.querySelector('form.create')).not.toBeNull();
    expect(tools.querySelector('app-create-from-file')).not.toBeNull();
  });

  describe('when the server cannot be reached', () => {
    const game = {
      sessionId: 's1',
      sessionName: 'Kryptan',
      participantId: 'p1',
      displayName: 'Olle',
      role: 'PLAYER',
    } as SessionInfo;
    const refused = () => throwError(() => new HttpErrorResponse({ status: 400 }));

    it('says so after the first questions all fail, and Try again asks anew', async () => {
      localStorage.setItem(GM_TOOLS_OPEN_KEY, '1');
      let reachable = false;
      const authStatus = vi.fn(() => (reachable ? of(anyone) : refused()));
      const el = await render(anyone, [], undefined, undefined, { authStatus });
      const auth = TestBed.inject(AuthService);
      while (!auth.unreachable()) {
        await auth.refresh();
      }
      TestBed.tick();
      const tools = el.querySelector('details.gm-tools .tools-body') as HTMLElement;
      const line = tools.querySelector('.unreachable')!;
      expect(line.getAttribute('role')).toBe('alert');
      expect(line.textContent).toContain("Can't reach the server right now. It keeps trying.");
      expect(tools.querySelector('.checking')).toBeNull();
      expect(tools.querySelector('form.create')).toBeNull();

      reachable = true;
      (line.querySelector('button') as HTMLButtonElement).click();
      await auth.load();
      TestBed.tick();
      expect(tools.querySelector('.unreachable')).toBeNull();
      expect(tools.querySelector('form.create')).not.toBeNull();
    });

    it('says the games could not be loaded rather than that there are none, and Try again reads them', async () => {
      let reachable = false;
      const logins = vi.fn(() => (reachable ? of([game]) : refused()));
      const el = await render(anyone, [], undefined, undefined, { logins });
      const games = el.querySelector('app-your-games') as HTMLElement;
      expect(games.querySelector('.failed')?.textContent).toContain(
        'Your campaigns could not be loaded.',
      );
      expect(games.textContent).not.toContain('No campaigns here now.');

      reachable = true;
      (games.querySelector('.failed button') as HTMLButtonElement).click();
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
      expect(games.querySelector('.failed')).toBeNull();
      expect(games.textContent).toContain('Kryptan');
    });

    it('reads the games again once the server answers who the visitor is, and only then', async () => {
      let reachable = false;
      const authStatus = vi.fn(() => (reachable ? of(anyone) : refused()));
      const logins = vi.fn(() => (reachable ? of([game]) : refused()));
      const el = await render(anyone, [], undefined, undefined, { authStatus, logins });
      await new Promise((resolve) => setTimeout(resolve));
      expect(logins).toHaveBeenCalledOnce(); // no answer yet: not asked over and over
      expect(el.querySelector('app-your-games .failed')).not.toBeNull();

      reachable = true;
      await TestBed.inject(AuthService).refresh(); // as the asking again by itself does
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
      expect(logins).toHaveBeenCalledTimes(2);
      expect(el.querySelector('app-your-games')?.textContent).toContain('Kryptan');
    });
  });
});
