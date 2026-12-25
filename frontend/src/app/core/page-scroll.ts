import { ViewportScroller } from '@angular/common';
import { DestroyRef, DOCUMENT, inject, Injectable } from '@angular/core';
import { NavigationEnd, NavigationStart, Router, Scroll } from '@angular/router';
import { pathOf } from './path-of';

/** How long a page gone back to may take to be as long as it was, while its content loads. */
export const SCROLL_BACK_WAIT_MS = 1500;
/** How often it is tried until then. */
const SCROLL_BACK_EVERY_MS = 50;
/** What a reader does to scroll by themselves, which nothing may then undo. */
const READER_SCROLLS = ['wheel', 'touchmove', 'pointerdown', 'keydown'];

/**
 * Opens every page at its top, and one gone back to where it was left. The browser does so for documents, but the
 * app's pages are all one document to it: a page opened by a link would keep the scroll of the page before it, and
 * start with its heading out of sight.
 *
 * Only another page counts, not a change of the address the page shown makes itself (the section of the help being
 * read, an opened table). The top comes before the new page is drawn, so one that is opened at a section of its own
 * still goes there. The Router's own way (`scrollPositionRestoration`) would go to the top in both cases; it is on
 * for its Scroll events, which know where a page was left.
 */
@Injectable({ providedIn: 'root' })
export class PageScroll {
  private readonly router = inject(Router);
  private readonly scroller = inject(ViewportScroller);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  private started = false;
  /** The page shown; null until the first one is, whose scroll the browser keeps over a reload. */
  private shown: string | null = null;
  /** Whether the page being opened was left before, by the browser's Back or Forward. */
  private returning = false;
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
        this.stopScrollingBack?.();
        this.returning = event.restoredState !== null && event.restoredState !== undefined;
      } else if (event instanceof NavigationEnd) {
        const page = pathOf(event.urlAfterRedirects);
        if (this.shown !== null && page !== this.shown) {
          this.scroller.scrollToPosition([0, 0], { behavior: 'instant' });
        }
        this.shown = page;
      } else if (event instanceof Scroll && this.returning && event.position) {
        this.scrollBack(event.position);
      }
    });
    this.destroyRef.onDestroy(() => {
      navigation.unsubscribe();
      this.stopScrollingBack?.();
    });
  }

  /** Scrolls to where a page was left, again while its content loads, until it is there or the reader scrolls. */
  private scrollBack(position: [number, number]): void {
    const until = Date.now() + SCROLL_BACK_WAIT_MS;
    const stop = () => {
      clearInterval(every);
      READER_SCROLLS.forEach((type) => this.document.removeEventListener(type, stop, true));
    };
    const scroll = () => {
      this.scroller.scrollToPosition(position, { behavior: 'instant' });
      // A page zoomed in the browser is scrolled to parts of a pixel
      if (this.scroller.getScrollPosition()[1] >= position[1] - 1 || Date.now() >= until) {
        stop();
      }
    };
    const every = setInterval(scroll, SCROLL_BACK_EVERY_MS);
    READER_SCROLLS.forEach((type) => this.document.addEventListener(type, stop, true));
    this.stopScrollingBack = stop;
    scroll();
  }
}
