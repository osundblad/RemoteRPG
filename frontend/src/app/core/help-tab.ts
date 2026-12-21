import { Directive, ElementRef, inject } from '@angular/core';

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
    const tab = window.open(this.link.nativeElement.href, HELP_TAB);
    // The help tab gets no handle on the board, as rel="noopener" gave none: a page that ever came to be shown in it
    // cannot send the board elsewhere. Done after opening, not with the noopener feature, which would open a tab the
    // board cannot find again by its name (and give no tab back); a tab a script opened may still close itself.
    try {
      if (tab) {
        tab.opener = null;
      }
    } catch {
      // The tab was reused while another site's page was still shown in it, whose opener cannot be set from here;
      // it is on its way to the help page, which the board opened with no handle on it the first time.
    }
  }
}
