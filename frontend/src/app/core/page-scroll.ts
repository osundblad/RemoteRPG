import { ViewportScroller } from '@angular/common';
import { afterNextRender, DestroyRef, DOCUMENT, inject, Injectable, Injector } from '@angular/core';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { pathOf } from './path-of';
import { readJson, remove, writeJson } from './storage';

/** How long a page gone back to may take to be as long as it was, while its content loads. */
export const SCROLL_BACK_WAIT_MS = 3000;
/** How often it is tried until then. */
const SCROLL_BACK_EVERY_MS = 50;
/** What a reader does to scroll by themselves, which nothing may then undo. */
const READER_SCROLLS = ['wheel', 'touchmove', 'pointerdown', 'keydown'];
/**
 * Has the browser leave the scroll as it is when something above the window grows (styles.css). It would follow what is
 * in the window otherwise, and end far from where the page was left as the pictures come in.
 */
const STAY_CLASS = 'scroll-stays';

/** Where the tab notes the page it showed and its place as it reloads or goes to another site. */
const RELOAD_KEY = 'rrpg.pageScroll';

/** Where a page was left. */
interface Left {
  readonly page: string;
  readonly position: [number, number];
}

function isLeft(value: unknown): value is Left {
  const { page, position } = (value ?? {}) as Partial<Left>;
  return (
    typeof page === 'string' &&
    Array.isArray(position) &&
    position.length === 2 &&
    position.every(Number.isFinite)
  );
}

/**
 * Where the tab was before a reload, or before Back from another site; not for an address opened anew. The note is used
 * once, so that a tab that ended without noting its place (a crash) does not find an older one.
 */
function leftBeforeLoading(): Left | undefined {
  const [loading] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const left = readJson<Left | null>(RELOAD_KEY, isLeft, null, 'session');
  remove(RELOAD_KEY, 'session');
  return left && loading && loading.type !== 'navigate' ? left : undefined;
}

/**
 * Opens every page at its top, and one gone back (or forward) to where it was left. The browser does so for documents,
 * but the app's pages are all one document to it: a page opened by a link would keep the scroll of the page before it,
 * and start with its heading out of sight.
 *
 * Only another page counts, not a change of the address the page shown makes itself (the section of the help being
 * read, an opened table). The top comes before the new page is drawn, so one that is opened at a section of its own
 * still goes there. The Router's own way (`withInMemoryScrolling`) would go to the top in both cases, and takes the
 * place the browser has scrolled to on Back for where the page being left was.
 */
@Injectable({ providedIn: 'root' })
export class PageScroll {
  private readonly router = inject(Router);
  private readonly scroller = inject(ViewportScroller);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  private started = false;
  /** The page shown; null until the first one is. */
  private shown: string | null = null;
  /** The navigation that opened the page shown, which its entry in the browser's history names. */
  private shownBy = 0;
  /** Where pages were left, by the navigation that opened them. */
  private readonly left = new Map<number, Left>();
  /** The navigation that opened the page the browser's Back or Forward goes to; null for a page opened anew. */
  private returningTo: number | null = null;
  /** The page shown being scrolled back to where it was left, until the reader does something. */
  private scrollingBack: {
    /** Where the page is, or is on its way to. */
    readonly place: () => [number, number];
    readonly stop: () => void;
  } | null = null;

  /** Starts watching; the app's root component calls it once. */
  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    const navigation = this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.leave();
        this.returningTo = event.restoredState?.navigationId ?? null;
      } else if (event instanceof NavigationEnd) {
        this.arrive(event);
      }
    });
    // The browser is to scroll nothing itself: on Back it would before the place of the page left has been noted, and
    // after a reload only as far as the page reaches at that moment, often before the app has drawn it.
    this.scroller.setHistoryScrollRestoration('manual');
    const window = this.document.defaultView;
    const note = () => {
      const place = this.place();
      // Reloaded again before a page was shown: what was noted the first time still holds
      if (place) {
        writeJson(RELOAD_KEY, place, 'session');
      }
    };
    window?.addEventListener('pagehide', note);
    this.destroyRef.onDestroy(() => {
      navigation.unsubscribe();
      window?.removeEventListener('pagehide', note);
      this.scrollingBack?.stop();
    });
  }

  /** Where the page shown is, or is on its way back to; null before the first one is shown. */
  private place(): Left | null {
    return this.shown === null
      ? null
      : {
          page: this.shown,
          position: this.scrollingBack?.place() ?? this.scroller.getScrollPosition(),
        };
  }

  /** The page shown is about to be left: notes where it is. */
  private leave(): void {
    const place = this.place();
    if (place) {
      this.left.set(this.shownBy, place);
    }
  }

  private arrive(event: NavigationEnd): void {
    const page = pathOf(event.urlAfterRedirects);
    const left =
      this.shown === null
        ? leftBeforeLoading()
        : this.returningTo === null
          ? undefined
          : this.left.get(this.returningTo);
    // A page that only changes its address, as some do while they load, is still scrolled back
    if (this.shown !== null && page !== this.shown) {
      this.scrollingBack?.stop();
      this.scroller.scrollToPosition([0, 0], { behavior: 'instant' });
    }
    this.shown = page;
    this.shownBy = event.id;
    // Navigations are numbered from 1 again after a reload, so the number alone may be another page's
    if (left?.page === page) {
      this.scrollBack(left.position);
    }
  }

  /**
   * Scrolls to where a page was left once it is drawn, and again while its content loads, until it is there or the
   * reader scrolls. The pictures may come later: until the reader does something, the page stays where it is.
   */
  private scrollBack(position: [number, number]): void {
    this.scrollingBack?.stop();
    const root = this.document.documentElement;
    const until = Date.now() + SCROLL_BACK_WAIT_MS;
    let arrived = false;
    const arrive = () => {
      arrived = true;
      clearInterval(every);
    };
    const stop = () => {
      arrive();
      this.scrollingBack = null;
      root.classList.remove(STAY_CLASS);
      READER_SCROLLS.forEach((type) => this.document.removeEventListener(type, stop, true));
    };
    const scroll = () => {
      if (arrived) {
        return;
      }
      this.scroller.scrollToPosition(position, { behavior: 'instant' });
      // A page zoomed in the browser is scrolled to parts of a pixel
      if (Math.abs(this.scroller.getScrollPosition()[1] - position[1]) <= 1) {
        arrive();
      } else if (Date.now() >= until) {
        stop();
      }
    };
    const every = setInterval(scroll, SCROLL_BACK_EVERY_MS);
    root.classList.add(STAY_CLASS);
    READER_SCROLLS.forEach((type) => this.document.addEventListener(type, stop, true));
    this.scrollingBack = {
      place: () => (arrived ? this.scroller.getScrollPosition() : position),
      stop,
    };
    afterNextRender(scroll, { injector: this.injector });
  }
}
