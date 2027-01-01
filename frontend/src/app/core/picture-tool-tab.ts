import { Directive, inject } from '@angular/core';
import { BoardStore } from './board.store';
import { keepTabNameFor, NamedTabLink } from './named-tab';
import { tabParticipant } from './tab-login';

/** What the names of the tabs the picture tool is opened in start with; whose tab it is follows. */
export const PICTURE_TOOL_TAB = 'rrpg-picture-tool-';

/** What is said when the tab named for the picture tool shows another site and no new tab could be opened either. */
export const PICTURE_TOOL_TAB_TAKEN_TEXT =
  'The Picture tool tab is showing another site, so the Picture tool could not open there.';

/**
 * A link to the picture tool from a page with work that leaving it would lose
 * (`<a href="#/picture-tool" appPictureToolTab>`): it opens in the same tab each time (see NamedTabLink), which stays in
 * the campaign this one is in, so that pictures can be added to it there.
 */
@Directive({ selector: 'a[appPictureToolTab]' })
export class PictureToolTabLink extends NamedTabLink {
  private readonly store = inject(BoardStore);
  protected readonly takenText = PICTURE_TOOL_TAB_TAKEN_TEXT;
  protected override readonly sameTabWithCtrl = true;

  protected get name(): string {
    // By the tab's login while the page has not read back who it is: each campaign has a tab of its own.
    return PICTURE_TOOL_TAB + (this.store.me()?.participantId ?? tabParticipant() ?? '');
  }
}

/** For the app, called where {@code inject} works: a tab gives up the picture tool's name once it shows another page. */
export function keepPictureToolTabForPictureTool(): void {
  keepTabNameFor(() => window.name.startsWith(PICTURE_TOOL_TAB), 'picture-tool');
}
