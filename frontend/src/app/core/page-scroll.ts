import { ViewportScroller } from '@angular/common';
import { afterNextRender, DestroyRef, DOCUMENT, inject, Injectable, Injector } from '@angular/core';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { pathOf } from './path-of';

/** How long a page gone back to may take to be as long as it was, while its content loads. */
export const SCROLL_BACK_WAIT_MS = 1500;
/** How often it is tried until then. */
const SCROLL_BACK_EVERY_MS = 50;
/** What a reader does first of all, to scroll by themselves (which nothing may then undo) or to follow a link. */
const READER_ACTS = ['wheel', 'touchmove', 'pointerdown', 'keydown'];

/** Where a page was left. */
interface Left {
  readonly page: string;
  readonly position: [number, number];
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
  /** The page shown; null until the first one is, whose scroll the browser keeps over a reload. */
  private shown: string | null = null;
  /** The navigation that opened the page shown, which its entry in the browser's history names. */
  private shownBy = 0;
  /** Where pages were left, by the navigation that opened them. */
  private readonly left = new Map<number, Left>();
  /** The navigation that opened the page the browser's Back or Forward goes to; null for a page opened anew. */
  private returningTo: number | null = null;
  /** Ends scrolling back to where a page was left, while that goes on. */
  private stopScrollingBack: (() => void) | null = null;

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
    // The browser scrolls nothing on Back while the app runs: it would before the place of the page left has been
    // noted. It does find its place by itself after a reload, so it is asked only once the reader does something, and
    // no longer as the tab reloads or goes to another site.
    const window = this.document.defaultView;
    const takeOver = () => {
      this.scroller.setHistoryScrollRestoration('manual');
      READER_ACTS.forEach((type) => this.document.removeEventListener(type, takeOver, true));
    };
    const waitForReader = () =>
      READER_ACTS.forEach((type) => this.document.addEventListener(type, takeOver, true));
    const giveBack = () => {
      this.scroller.setHistoryScrollRestoration('auto');
      waitForReader();
    };
    waitForReader();
    window?.addEventListener('pagehide', giveBack);
    this.destroyRef.onDestroy(() => {
      navigation.unsubscribe();
      window?.removeEventListener('pagehide', giveBack);
      READER_ACTS.forEach((type) => this.document.removeEventListener(type, takeOver, true));
      this.stopScrollingBack?.();
    });
  }

  /** The page shown is about to be left: notes where it is. */
  private leave(): void {
    this.stopScrollingBack?.();
    if (this.shown !== null) {
      const position = this.scroller.getScrollPosition();
      this.left.set(this.shownBy, { page: this.shown, position });
    }
  }

  private arrive(event: NavigationEnd): void {
    const page = pathOf(event.urlAfterRedirects);
    const left = this.returningTo === null ? undefined : this.left.get(this.returningTo);
    if (this.shown !== null && page !== this.shown) {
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
   * reader scrolls.
   */
  private scrollBack(position: [number, number]): void {
    const until = Date.now() + SCROLL_BACK_WAIT_MS;
    let done = false;
    const stop = () => {
      done = true;
      clearInterval(every);
      READER_ACTS.forEach((type) => this.document.removeEventListener(type, stop, true));
    };
    const scroll = () => {
      if (done) {
        return;
      }
      this.scroller.scrollToPosition(position, { behavior: 'instant' });
      // A page zoomed in the browser is scrolled to parts of a pixel
      const there = Math.abs(this.scroller.getScrollPosition()[1] - position[1]) <= 1;
      if (there || Date.now() >= until) {
        stop();
      }
    };
    const every = setInterval(scroll, SCROLL_BACK_EVERY_MS);
    READER_ACTS.forEach((type) => this.document.addEventListener(type, stop, true));
    this.stopScrollingBack = stop;
    afterNextRender(scroll, { injector: this.injector });
  }
}
