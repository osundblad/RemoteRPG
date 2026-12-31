import { ApplicationRef, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { HELP_TAB } from '../core/help-tab';
import { SessionInfo } from '../core/models';
import { setTabParticipant } from '../core/tab-login';
import { CLOSE_WAIT_MS } from '../ui/back-to-game';
import { SupportNav, SupportPage } from './support-nav';

@Component({
  imports: [SupportNav],
  template: `<app-support-nav [current]="current()" [end]="end()" />`,
})
class Host {
  readonly current = signal<SupportPage | undefined>(undefined);
  readonly end = signal(false);
}

const me: SessionInfo = {
  sessionId: 's',
  sessionName: 'Dragons',
  joinCode: 'ABCD2345',
  participantId: 'p',
  displayName: 'Ada',
  role: 'GM',
  rejoinKey: 'k',
};

/** The bar, on the support page given, for a tab in a campaign or not; at the page's bottom when end. */
function render(current?: SupportPage, inCampaign = false, end = false): HTMLElement {
  TestBed.configureTestingModule({
    providers: provideBoardStore({ me: signal(inCampaign ? me : null) }),
  });
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.current.set(current);
  fixture.componentInstance.end.set(end);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

/** The way back: its word, what it says to a screen reader, and where it goes. */
function back(root: HTMLElement): [string | undefined, string | null, string | null] {
  const link = root.querySelector('a.back');
  return [
    link?.textContent?.trim(),
    link?.getAttribute('aria-label') ?? null,
    link?.getAttribute('href') ?? null,
  ];
}

describe('SupportNav', () => {
  afterEach(() => {
    setTabParticipant(null);
    window.name = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
    // The stand-in for a closing tab, defined on the window itself over the one it inherits
    delete (window as { closed?: boolean }).closed;
  });

  it('links to each support page, with what it is for, in the order of the home page', () => {
    const links = [...render().querySelectorAll('nav a')];
    expect(links.map((a) => `${a.textContent} ${a.getAttribute('href')}`)).toEqual([
      'Help #/help',
      'Step-by-step guides #/guide',
      'Feedback #/feedback',
      'About #/about',
      'Terms & privacy #/terms',
    ]);
    expect(links.map((a) => a.getAttribute('title'))).toEqual([
      'How everything works',
      'One topic a page, with pictures, in a suggested order',
      'Something wrong, confusing or missing? Tell the maker of RemoteRPG',
      'Who made it, and the open source it is made with',
      'The rules of this server, and what it keeps about you',
    ]);
  });

  it('marks the page it is on, and none on a page under one', () => {
    const current = (root: HTMLElement) =>
      [...root.querySelectorAll('nav a[aria-current]')].map((a) => [
        a.textContent,
        a.getAttribute('aria-current'),
      ]);
    expect(current(render('about'))).toEqual([['About', 'page']]);
    TestBed.resetTestingModule();
    expect(current(render())).toEqual([]);
  });

  it('leads back to the home page from a tab in no campaign', () => {
    expect(back(render('help'))).toEqual(['Home', 'Back to the home page', '#/']);
  });

  it('leads back to the board from a tab in a campaign, entered or still to be restored', () => {
    expect(back(render('help', true))).toEqual(['Board', 'Back to board', '#/board']);
    TestBed.resetTestingModule();
    setTabParticipant('p');
    expect(back(render('help'))).toEqual(['Board', 'Back to board', '#/board']);
  });

  it('is only the way back at the bottom of the page, the same as at the top', () => {
    const root = render('help', false, true);
    expect(root.querySelector('app-support-nav')?.classList).toContain('end');
    expect(root.querySelector('nav')).toBeNull();
    expect(back(root)).toEqual(['Home', 'Back to the home page', '#/']);
    TestBed.resetTestingModule();
    expect(back(render('help', true, true))).toEqual(['Board', 'Back to board', '#/board']);
    TestBed.resetTestingModule();
    expect(render('help').querySelector('app-support-nav')?.classList).not.toContain('end');
  });

  describe('in the help tab the board opened', () => {
    /** The bar in the help tab, rendered with the tab's name set as the board's link sets it. */
    function renderInHelpTab(inCampaign: boolean, end = false): HTMLElement {
      window.name = HELP_TAB;
      return render('help', inCampaign, end);
    }

    it('offers Board, which closes the tab, instead of a link that would open a second board or leave the game', () => {
      for (const inCampaign of [false, true]) {
        for (const end of [false, true]) {
          TestBed.resetTestingModule();
          const root = renderInHelpTab(inCampaign, end);
          expect(root.querySelector('a.back')).toBeNull();
          const button = root.querySelector('button.back');
          expect(button?.textContent?.trim()).toBe('Board');
          expect(button?.getAttribute('aria-label')).toBe('Back to the board (closes this tab)');
          expect(button?.getAttribute('title')).toBe(
            'Your game is still open in the tab you came from; this closes the help.',
          );
        }
      }
    });

    it('closes the tab, and says where the game is when the browser keeps it open', () => {
      vi.useFakeTimers();
      const close = vi.spyOn(window, 'close').mockImplementation(() => undefined);
      const root = renderInHelpTab(true);
      (root.querySelector('button.back') as HTMLButtonElement).click();
      expect(close).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(CLOSE_WAIT_MS);
      TestBed.inject(ApplicationRef).tick();
      expect(root.querySelector('button.back')).toBeNull();
      expect(root.querySelector('[role="status"]')?.textContent?.trim()).toBe(
        'Your game is open in the tab you came from. You can close this one.',
      );
    });

    it('says nothing more while the browser is closing the tab', () => {
      vi.useFakeTimers();
      vi.spyOn(window, 'close').mockImplementation(() => undefined);
      Object.defineProperty(window, 'closed', { configurable: true, get: () => true });
      const root = renderInHelpTab(false);
      (root.querySelector('button.back') as HTMLButtonElement).click();
      vi.advanceTimersByTime(CLOSE_WAIT_MS);
      TestBed.inject(ApplicationRef).tick();
      expect(root.querySelector('[role="status"]')).toBeNull();
    });
  });
});
