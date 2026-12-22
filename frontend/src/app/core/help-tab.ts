import { Directive, ElementRef, inject } from '@angular/core';
import { NoticeService } from '../ui/notices';

/**
 * The name of the one browser tab the board opens the support pages in (the help, the step-by-step guides), so that
 * every link from the board reuses it rather than opening another tab each time, and the pages in it know they were
 * opened beside a game.
 */
export const HELP_TAB = 'rrpg-help';

/** Whether this tab is the help tab the board opened, wherever it has gone among the support pages since. */
export function inHelpTab(): boolean {
  return window.name === HELP_TAB;
}

/**
 * What the board says when the tab named for the help shows another site's page and no new tab could be opened in its
 * place either (a blocked pop-up); the notice's button opens one, a click of its own that the browser lets through.
 */
export const HELP_TAB_TAKEN_TEXT =
  'The help tab is showing another site, so the help could not open there.';

/**
 * A link from the board to a support page (`<a href="#/help" appHelpTab>`): a plain click opens it in the help tab,
 * the same one each time, opened by a script so that its Board button can close it again and show the game. A click
 * with a modifier key or another button is left to the browser (a new tab or window of its own, as the user asked);
 * the link's {@code href} stays, so it can still be copied.
 */
@Directive({
  selector: 'a[appHelpTab]',
  // rel="noopener" for the clicks left to the browser (with a modifier key, or should one get past the script): a
  // named target, unlike _blank, would otherwise give the tab a handle on the board. window.open does not read it.
  host: { rel: 'noopener', '[attr.target]': 'name', '(click)': 'open($event)' },
})
export class HelpTabLink {
  private readonly link = inject<ElementRef<HTMLAnchorElement>>(ElementRef);
  private readonly notices = inject(NoticeService);
  protected readonly name = HELP_TAB;

  protected open(event: MouseEvent): void {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    const href = this.link.nativeElement.href;
    const tab = window.open(href, HELP_TAB);
    // The help tab gets no handle on the board, as rel="noopener" gave none: a page that ever came to be shown in it
    // cannot send the board elsewhere. Done after opening, not with the noopener feature, which would open a tab the
    // board cannot find again by its name (and give no tab back); a tab a script opened may still close itself.
    try {
      if (tab) {
        tab.opener = null;
      }
    } catch {
      // The tab of that name shows another site's page (one typed into it, or a window another site named so), whose
      // opener cannot be set from here, and which the browser need not send to the help either: the help opens in a
      // new tab instead, as a click with Ctrl would.
      if (!openNewTab(href)) {
        this.notices.info(HELP_TAB_TAKEN_TEXT, {
          label: 'Open in a new tab',
          run: () => openNewTab(href),
        });
      }
    }
  }
}

/**
 * Opens the page in a new tab of its own, with no handle on the board, and says whether it did: a blocked pop-up opens
 * none.
 */
function openNewTab(href: string): boolean {
  const tab = window.open(href, '_blank');
  if (!tab) {
    return false;
  }
  tab.opener = null;
  return true;
}
