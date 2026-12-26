import { DestroyRef, Directive, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { NamedTabLink } from './named-tab';

/** The name of the one browser tab the token maker opens the image library in. */
export const LIBRARY_TAB = 'rrpg-library';

/** What is said when the tab named for the library shows another site and no new tab could be opened either. */
export const LIBRARY_TAB_TAKEN_TEXT =
  'The image library tab is showing another site, so the library could not open there.';

/** Where a tab that added pictures to the image library tells the browser's other tabs. */
const CHANNEL = 'rrpg.library';

/**
 * A link to the image library from a page with work that leaving it would lose
 * (`<a href="#/library" appLibraryTab>`): it opens in the library's tab, the same one each time (see NamedTabLink).
 */
@Directive({ selector: 'a[appLibraryTab]' })
export class LibraryTabLink extends NamedTabLink {
  protected readonly name = LIBRARY_TAB;
  protected readonly takenText = LIBRARY_TAB_TAKEN_TEXT;
}

/** Tells the image library open in the browser's other tabs that pictures were added to it. */
export function tellLibraryTabs(): void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage('added');
  channel.close();
}

/** For the image library page, called where {@code inject} works: calls back when another tab added pictures. */
export function onLibraryAdded(added: () => void): void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = added;
  inject(DestroyRef).onDestroy(() => channel.close());
}

/**
 * For the app, called where {@code inject} works: a tab gives up the library tab's name as soon as it shows another
 * page than the library (a board, a token maker, the home page the library sent a signed-out user to), so that the next
 * link to the library does not take that page away.
 */
export function keepLibraryTabForLibrary(): void {
  inject(Router)
    .events.pipe(takeUntilDestroyed())
    .subscribe((event) => {
      if (
        event instanceof NavigationEnd &&
        window.name === LIBRARY_TAB &&
        !/^\/library([?#]|$)/.test(event.urlAfterRedirects)
      ) {
        window.name = '';
      }
    });
}
