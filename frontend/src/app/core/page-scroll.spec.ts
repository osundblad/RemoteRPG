import { ViewportScroller } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, NavigationStart, Router, Scroll } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageScroll, SCROLL_BACK_WAIT_MS } from './page-scroll';

describe('PageScroll', () => {
  const events = new Subject<unknown>();
  /** Where the window is scrolled to, and the farthest its page can be. */
  let at: number;
  let longest: number;
  let id: number;

  beforeEach(() => {
    vi.useFakeTimers();
    at = 0;
    longest = 2000;
    id = 0;
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { events } },
        {
          provide: ViewportScroller,
          useValue: {
            getScrollPosition: () => [0, at],
            scrollToPosition: ([, y]: [number, number]) => (at = Math.min(y, longest)),
          },
        },
      ],
    });
    TestBed.inject(PageScroll).start();
  });
  afterEach(() => vi.useRealTimers());

  function open(url: string): void {
    events.next(new NavigationStart(++id, url));
    events.next(new NavigationEnd(id, url, url));
    events.next(new Scroll(new NavigationEnd(id, url, url), null, null));
  }
  /** The browser's Back to a page left where given; null when that is not known (since before a reload). */
  function back(url: string, y: number | null): void {
    events.next(new NavigationStart(++id, url, 'popstate', { navigationId: 1 }));
    events.next(new NavigationEnd(id, url, url));
    events.next(new Scroll(new NavigationEnd(id, url, url), y === null ? null : [0, y], null));
  }

  it('opens another page at its top', () => {
    open('/');
    at = 900;

    open('/backgrounds?map=a');

    expect(at).toBe(0);
  });

  it('leaves the first page where the browser has it after a reload', () => {
    at = 900;

    open('/help');

    expect(at).toBe(900);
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

  it('goes back to where a page was left', () => {
    open('/');
    open('/about');

    back('/', 900);

    expect(at).toBe(900);
  });

  it('opens a page gone back to at its top when where it was left is not known', () => {
    open('/about');
    at = 300;

    back('/', null);

    expect(at).toBe(0);
  });

  it('gets there once the content of the page has loaded, and lets go of it then', () => {
    open('/');
    open('/about');
    longest = 100;
    back('/', 900);
    expect(at).toBe(100);

    longest = 2000;
    vi.advanceTimersByTime(200);
    expect(at).toBe(900);

    at = 400;
    vi.advanceTimersByTime(SCROLL_BACK_WAIT_MS);
    expect(at).toBe(400);
  });

  it('gives up on a page that stays shorter', () => {
    open('/');
    open('/about');
    longest = 100;
    back('/', 900);
    vi.advanceTimersByTime(SCROLL_BACK_WAIT_MS + 100);

    longest = 2000;
    vi.advanceTimersByTime(1000);

    expect(at).toBe(100);
  });

  it.each(['wheel', 'touchmove', 'pointerdown', 'keydown'])(
    'leaves the scrolling to the reader from their first %s',
    (type) => {
      open('/');
      open('/about');
      longest = 100;
      back('/', 900);

      document.dispatchEvent(new Event(type));
      longest = 2000;
      vi.advanceTimersByTime(1000);

      expect(at).toBe(100);
    },
  );

  it('stops scrolling back when another page is opened', () => {
    open('/');
    open('/about');
    longest = 100;
    back('/', 900);

    open('/help');
    longest = 2000;
    vi.advanceTimersByTime(1000);

    expect(at).toBe(0);
  });
});
