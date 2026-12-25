import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { routes } from '../app.routes';
import { AuthService } from '../core/auth.service';
import { AppVersion, AuthStatus, SessionInfo } from '../core/models';
import { FeedbackPage, feedbackLinks } from './feedback-page';

const VERSION: AppVersion = { builtAt: '2026-12-15T05:41:00Z', commit: 'c570d8df0123456789' };

const me: SessionInfo = {
  sessionId: 's',
  sessionName: 'Dragons',
  joinCode: 'ABCD2345',
  participantId: 'p',
  displayName: 'Ada',
  role: 'GM',
  rejoinKey: 'secret-key',
};

/** The page, on a server that tells its version or not, for a tab in a campaign or not. */
function render(version: AppVersion | null = null, inCampaign = false) {
  const load = vi.fn(() => Promise.resolve(null));
  TestBed.configureTestingModule({
    providers: [
      ...provideBoardStore({ me: signal(inCampaign ? me : null) }),
      {
        provide: AuthService,
        useValue: {
          status: signal({ email: 'ada@example.com', displayName: 'Ada', version } as AuthStatus),
          load,
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(FeedbackPage);
  fixture.detectChanges();
  return { el: fixture.nativeElement as HTMLElement, load };
}

/** The page's link with the words. */
function link(el: HTMLElement, words: string): HTMLAnchorElement {
  return [...el.querySelectorAll('a')].find((a) => a.textContent?.includes(words))!;
}

describe('FeedbackPage', () => {
  afterEach(() => history.replaceState(null, '', location.pathname));

  it('is open to everybody, without a guard, marked among the support pages', () => {
    const route = routes.find((r) => r.path === 'feedback');
    expect(route?.loadComponent).toBeDefined();
    expect(route?.canActivate).toBeUndefined();
    const { el } = render();
    expect(el.querySelector('h1')?.textContent).toBe('Feedback');
    expect(el.querySelector('app-support-nav a[aria-current]')?.textContent).toBe('Feedback');
    expect(el.querySelector('app-support-nav.end a.back')?.getAttribute('href')).toBe('#/');
  });

  it('offers email first, with the address to read and copy, then GitHub, said to be public', () => {
    const { el } = render();
    const headings = [...el.querySelectorAll('h2')].map((h) => h.textContent);
    expect(headings).toEqual(['Send an email', 'Write on GitHub', 'Is it something else?']);
    expect(link(el, 'Write an email').getAttribute('href')).toBe(
      'mailto:remoterpg@eris.se?subject=RemoteRPG%20feedback',
    );
    expect(el.querySelector('.address')?.textContent).toBe('remoterpg@eris.se');
    expect(
      el.querySelector('app-copy-button button[aria-label="Copy the email address"]'),
    ).not.toBeNull();
    expect(link(el, 'Write on GitHub').textContent).toContain('(public)');
    expect(link(el, 'Write on GitHub').getAttribute('href')).toBe(
      'https://github.com/osundblad/RemoteRPG/issues/new',
    );
  });

  it('fills in the version when the server tells it, and says so', () => {
    const { el, load } = render(VERSION);
    expect(load).toHaveBeenCalled(); // in a tab of its own, nothing else has asked
    const mail = new URL(link(el, 'Write an email').href);
    expect(mail.searchParams.get('body')).toBe('\r\n\r\nVersion 2026-12-15 · c570d8df');
    const issue = new URL(link(el, 'Write on GitHub').href);
    expect(issue.searchParams.get('body')).toBe('\n\nVersion 2026-12-15 · c570d8df');
    expect([...issue.searchParams.keys()]).toEqual(['body']); // the title is theirs to write
    expect(el.querySelector('.filled-in')?.textContent).toContain('2026-12-15 · c570d8df');
  });

  it('says nothing of a version it does not know, as for a guest', () => {
    const { el } = render();
    expect(el.querySelector('.filled-in')).toBeNull();
    expect(el.textContent).not.toContain('ersion');
  });

  it('puts nothing of the user, the campaign or the address of the page in a link', () => {
    history.replaceState(null, '', '#/join/ABCD2345');
    const { el } = render(VERSION, true);
    const hrefs = [...el.querySelectorAll('a')].map((a) => a.getAttribute('href')).join(' ');
    for (const secret of ['ABCD2345', 'Dragons', 'Ada', 'ada', 'secret-key', location.host]) {
      expect(hrefs, secret).not.toContain(secret);
    }
    expect(feedbackLinks(null).issue).not.toContain('?');
  });

  it('says beside the way to write in public that a security hole is reported in private', () => {
    const { el } = render();
    const heading = [...el.querySelectorAll('h2')].find(
      (h) => h.textContent === 'Write on GitHub',
    )!;
    const first = heading.nextElementSibling!;
    expect(first.textContent).toContain('not for a security hole');
    expect(first.querySelector('a')?.getAttribute('href')).toBe(
      'https://github.com/osundblad/RemoteRPG/security/advisories/new',
    );
  });

  it('names what must not be seen in a screenshot', () => {
    const text = render().el.textContent!.replace(/\s+/g, ' ');
    for (const secret of [
      'invitation codes',
      'rejoin links',
      'calendar addresses',
      'Discord webhook links',
      'email addresses',
    ]) {
      expect(text).toContain(secret);
    }
  });

  it('tells a mail site nothing of where the mail was started', () => {
    expect(link(render().el, 'Write an email').rel).toBe('noreferrer');
  });

  it('opens other sites in new tabs, as the page may be in the help tab the board uses', () => {
    const { el } = render();
    const outside = [...el.querySelectorAll<HTMLAnchorElement>('a[href^="https:"]')];
    expect(outside).toHaveLength(4);
    for (const a of outside) {
      expect([a.target, a.rel]).toEqual(['_blank', 'noopener noreferrer']);
      expect(a.querySelector('.sr-only')?.textContent).toContain('opens in a new tab');
    }
  });

  it('says where to turn with what is not for the maker, a security hole in private', () => {
    const { el } = render();
    const elsewhere = el.querySelector<HTMLElement>('.elsewhere')!;
    expect(elsewhere.textContent).toContain('ask your Game Master');
    expect(elsewhere.querySelector('a[href="#/terms"]')).not.toBeNull();
    expect(link(elsewhere, 'report it privately').getAttribute('href')).toBe(
      'https://github.com/osundblad/RemoteRPG/security/advisories/new',
    );
  });
});
