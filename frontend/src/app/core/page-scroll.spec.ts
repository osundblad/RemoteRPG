import { ViewportScroller } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageScroll, SCROLL_BACK_WAIT_MS } from './page-scroll';

describe('PageScroll', () => {
  let events: Subject<unknown>;
  /** Where the window is scrolled to, and the farthest its page can be. */
  let at: number;
  let longest: number;
  let id: number;
  const restoration = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    restoration.mockClear();
    events = new Subject();
    longest = 2000;
    start();
  });
  afterEach(() => vi.useRealTimers());

  /** The app's root component starting it, in a tab just loaded. */
  function start(): void {
    at = 0;
    id = 0;
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { events } },
        {
          provide: ViewportScroller,
          useValue: {
            getScrollPosition: () => [0, at],
            scrollToPosition: ([, y]: [number, number]) => (at = Math.min(y, longest)),
            setHistoryScrollRestoration: restoration,
          },
        },
      ],
    });
    TestBed.inject(PageScroll).start();
  }

  /** Opens a page by a link, or the one a navigation opened before, by Back or Forward; answers its navigation. */
  function open(url: string, returningTo?: number): number {
    events.next(
      returningTo === undefined
        ? new NavigationStart(++id, url)
        : new NavigationStart(++id, url, 'popstate', { navigationId: returningTo }),
    );
    events.next(new NavigationEnd(id, url, url));
    TestBed.tick();
    return id;
  }

  /** The home page left far down, then the about page. */
  function homeThenAbout(): number {
    const home = open('/');
    at = 900;
    open('/about');
    return home;
  }

  it('opens another page at its top', () => {
    open('/');
    at = 900;

    open('/backgrounds?map=a');

    expect(at).toBe(0);
  });

  it('has the browser scroll nothing itself', () => {
    expect(restoration.mock.calls).toEqual([['manual']]);
  });

  describe('as the tab is loaded', () => {
    /** The app started in a tab loaded in this way, where one before it was left. */
    function load(type: string, kept: string | null, url: string): void {
      vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
        { type } as PerformanceNavigationTiming,
      ]);
      if (kept !== null) {
        sessionStorage.setItem('rrpg.pageScroll', kept);
      }
      open(url);
    }
    afterEach(() => {
      vi.restoreAllMocks();
      sessionStorage.clear();
    });
    const HELP = JSON.stringify({ page: '/help', position: [0, 900] });

    it('notes where the page is, and finds it again after a reload, once the page is drawn', () => {
      open('/help');
      at = 900;
      window.dispatchEvent(new Event('pagehide'));
      expect(sessionStorage.getItem('rrpg.pageScroll')).toBe(HELP);

      TestBed.resetTestingModule();
      start();
      longest = 0;
      load('reload', null, '/help#maps');
      expect(at).toBe(0);
      longest = 2000;
      vi.advanceTimersByTime(100);

      expect(at).toBe(900);
    });

    it('does so after Back from another site too', () => {
      load('back_forward', HELP, '/help');
      expect(at).toBe(900);
    });

    it('finds it after two reloads in a row, the second before a page is shown', () => {
      sessionStorage.setItem('rrpg.pageScroll', HELP);
      window.dispatchEvent(new Event('pagehide'));

      load('reload', null, '/help');

      expect(at).toBe(900);
    });

    it('notes where it is on its way back to when it is reloaded before it is there', () => {
      longest = 100;
      load('reload', HELP, '/help');
      expect(at).toBe(100);

      window.dispatchEvent(new Event('pagehide'));

      expect(sessionStorage.getItem('rrpg.pageScroll')).toBe(HELP);
    });

    it.each(['reload', 'navigate'])('uses what was noted only once, on %s', (type) => {
      load(type, HELP, '/help');
      expect(sessionStorage.length).toBe(0);
    });

    it.each([
      ['an address opened anew', 'navigate', HELP, '/help'],
      ['another page, as a new version opens', 'reload', HELP, '/terms'],
      ['nothing noted', 'reload', null, '/help'],
      ['no page shown before', 'reload', 'null', '/help'],
      ['a place that is none', 'reload', '{"page":"/help","position":[0,"x"]}', '/help'],
      ['one number', 'reload', '{"page":"/help","position":[900]}', '/help'],
      ['no JSON', 'reload', '{', '/help'],
    ])('opens a page at its top: %s', (_what, type, kept, url) => {
      load(type, kept, url);
      vi.advanceTimersByTime(SCROLL_BACK_WAIT_MS);
      expect(at).toBe(0);
    });
  });

  it.each(['/help#maps', '/help?open=x', '/help'])(
    'stays where it is when the page only changes its address, to %s',
    (url) => {
      open('/help');
      at = 900;

      open(url);

      expect(at).toBe(900);
    },
  );

  it('goes back, and forward again, to where each page was left', () => {
    const home = homeThenAbout();
    at = 300;
    const about = id;

    const homeAgain = open('/', home);
    expect(at).toBe(900);

    const aboutAgain = open('/about', about);
    expect(at).toBe(300);
    open('/', homeAgain);
    expect(at).toBe(900);
    open('/about', aboutAgain);
    expect(at).toBe(300);
  });

  it('returns to the top of a page left there', () => {
    const home = open('/');
    open('/about');
    at = 300;

    open('/', home);

    expect(at).toBe(0);
  });

  it('opens a page gone back to at its top when where it was left is not known', () => {
    open('/about');
    at = 300;

    open('/', 7);

    expect(at).toBe(0);
  });

  it("does not take another page's place, of the same number before a reload", () => {
    const home = homeThenAbout();

    open('/help', home);

    expect(at).toBe(0);
  });

  it('gets there once the content of the page has loaded, and lets go of it then', () => {
    const home = homeThenAbout();
    longest = 100;
    open('/', home);
    expect(at).toBe(100);

    longest = 2000;
    vi.advanceTimersByTime(200);
    expect(at).toBe(900);

    at = 400;
    vi.advanceTimersByTime(SCROLL_BACK_WAIT_MS);
    expect(at).toBe(400);
  });

  it('gets there also when the page changes its own address meanwhile', () => {
    const home = homeThenAbout();
    longest = 100;
    open('/', home);

    open('/?open=x');
    longest = 2000;
    vi.advanceTimersByTime(100);

    expect(at).toBe(900);
  });

  it('remembers where a page was on its way back to when it is left before it is there', () => {
    const home = homeThenAbout();
    const about = id;
    longest = 100;
    const homeAgain = open('/', home);
    open('/about', about);
    longest = 2000;

    open('/', homeAgain);

    expect(at).toBe(900);
  });

  describe('while pictures load, which move what is under them', () => {
    const stays = () => document.documentElement.classList.contains('scroll-stays');

    it('has the browser not follow what they move, until the reader does something', () => {
      open('/', homeThenAbout());
      vi.advanceTimersByTime(SCROLL_BACK_WAIT_MS);
      expect(stays()).toBe(true);

      document.dispatchEvent(new Event('wheel'));
      expect(stays()).toBe(false);
    });

    it('keeps nobody from scrolling, whatever they scroll with', () => {
      const home = homeThenAbout();
      const about = id;
      const homeAgain = open('/', home);
      at = 400; // by the scrollbar, a screen reader or a search in the page
      vi.advanceTimersByTime(SCROLL_BACK_WAIT_MS);
      expect(at).toBe(400);

      open('/about', about);
      open('/', homeAgain);
      expect(at).toBe(400);
    });

    it('ends with another page, a page that stays shorter, and the app', () => {
      open('/', homeThenAbout());
      open('/help');
      expect(stays()).toBe(false);

      const home = homeThenAbout();
      longest = 100;
      open('/', home);
      expect(stays()).toBe(true);
      vi.advanceTimersByTime(SCROLL_BACK_WAIT_MS);
      expect(stays()).toBe(false);

      longest = 2000;
      open('/', homeThenAbout());
      TestBed.resetTestingModule();
      expect(stays()).toBe(false);
    });
  });

  it('gives up on a page that stays shorter', () => {
    const home = homeThenAbout();
    longest = 100;
    open('/', home);
    vi.advanceTimersByTime(SCROLL_BACK_WAIT_MS + 100);

    longest = 2000;
    vi.advanceTimersByTime(1000);

    expect(at).toBe(100);
  });

  it.each(['wheel', 'touchmove', 'pointerdown', 'keydown'])(
    'leaves the scrolling to the reader from their first %s',
    (type) => {
      const home = homeThenAbout();
      longest = 100;
      open('/', home);

      document.dispatchEvent(new Event(type));
      longest = 2000;
      vi.advanceTimersByTime(1000);

      expect(at).toBe(100);
    },
  );

  it('stops scrolling back when another page is opened, also after two quick Backs', () => {
    const home = homeThenAbout();
    at = 500;
    const about = id;
    open('/help');
    longest = 100;
    open('/about', about);
    open('/', home);

    open('/terms');
    longest = 2000;
    vi.advanceTimersByTime(1000);

    expect(at).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ends with the app', () => {
    const home = homeThenAbout();
    longest = 100;
    open('/', home);

    TestBed.resetTestingModule();
    sessionStorage.clear();
    window.dispatchEvent(new Event('pagehide'));

    expect(vi.getTimerCount()).toBe(0);
    expect(events.observed).toBe(false);
    expect(sessionStorage.length).toBe(0);
  });
});
