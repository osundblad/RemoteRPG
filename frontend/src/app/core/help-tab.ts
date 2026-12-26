import { Directive } from '@angular/core';
import { NamedTabLink } from './named-tab';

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
 * the same one each time, opened by a script so that its Board button can close it again and show the game (see
 * NamedTabLink).
 */
@Directive({ selector: 'a[appHelpTab]' })
export class HelpTabLink extends NamedTabLink {
  protected readonly name = HELP_TAB;
  protected readonly takenText = HELP_TAB_TAKEN_TEXT;
}
