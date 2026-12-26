import { Directive, ElementRef, inject } from '@angular/core';
import { NoticeService } from '../ui/notices';

/**
 * A link that opens its page in one browser tab of a name, the same one each time: a plain click opens it there, by a
 * script. A click with a modifier key or another button is left to the browser (a new tab or window of its own, as the
 * user asked); the link's {@code href} stays, so it can still be copied.
 */
@Directive({
  // rel="noopener" for the clicks left to the browser (with a modifier key, or should one get past the script): a
  // named target, unlike _blank, would otherwise give the tab a handle on this page. window.open does not read it.
  host: { rel: 'noopener', '[attr.target]': 'name', '(click)': 'open($event)' },
})
export abstract class NamedTabLink {
  private readonly link = inject<ElementRef<HTMLAnchorElement>>(ElementRef);
  private readonly notices = inject(NoticeService);
  /** The name of the tab. */
  protected abstract readonly name: string;
  /** What is said when that tab shows another site's page and no new tab could be opened in its place either. */
  protected abstract readonly takenText: string;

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
    const tab = window.open(href, this.name);
    // The tab gets no handle on this page, as rel="noopener" gave none: a page that ever came to be shown in it cannot
    // send this one elsewhere. Done after opening, not with the noopener feature, which would open a tab this page
    // cannot find again by its name (and give no tab back); a tab a script opened may still close itself.
    try {
      if (tab) {
        tab.opener = null;
      }
    } catch {
      // The tab of that name shows another site's page (one typed into it, or a window another site named so), whose
      // opener cannot be set from here, and which the browser need not send to our page either: it opens in a new tab
      // instead, as a click with Ctrl would.
      if (!openNewTab(href)) {
        this.notices.info(this.takenText, {
          label: 'Open in a new tab',
          run: () => openNewTab(href),
        });
      }
    }
  }
}

/**
 * Opens the page in a new tab of its own, with no handle on this one, and says whether it did: a blocked pop-up opens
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
