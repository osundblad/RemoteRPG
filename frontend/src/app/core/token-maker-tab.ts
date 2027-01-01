import { computed, DestroyRef, Directive, inject, Injectable, signal } from '@angular/core';
import { BoardStore } from './board.store';
import { ImageInfo } from './models';
import { keepTabNameFor, NamedTabLink } from './named-tab';

/** What the names of the tabs the token maker is opened in from a campaign start with; whose tab it is follows. */
export const TOKEN_MAKER_TAB = 'rrpg-tokens-';

/** What is said when the tab named for the token maker shows another site and no new tab could be opened either. */
export const TOKEN_MAKER_TAB_TAKEN_TEXT =
  'The Token maker tab is showing another site, so the Token maker could not open there.';

/** Where a page that added pictures to a campaign tells the browser's other tabs. */
const CHANNEL = 'rrpg.tokens';

/** How many of the tokens added last are offered without a search. */
const MAX_JUST_ADDED = 5;

/** Pictures added to a campaign, in the order they were made. */
interface AddedTokens {
  readonly campaign: string;
  readonly images: readonly ImageInfo[];
}

/**
 * A link from a campaign to the token maker (`<a href="#/tokens" appTokenMakerTab>`): it opens beside the game, in the
 * same tab each time (see NamedTabLink). A tab stays in the campaign, and with the login, it was opened with, so every
 * participant of this browser has a tab of their own: tokens never go to the campaign another board is in.
 */
@Directive({ selector: 'a[appTokenMakerTab]' })
export class TokenMakerTabLink extends NamedTabLink {
  private readonly store = inject(BoardStore);
  protected readonly takenText = TOKEN_MAKER_TAB_TAKEN_TEXT;
  protected override readonly sameTabWithCtrl = true;

  protected get name(): string {
    return TOKEN_MAKER_TAB + (this.store.me()?.participantId ?? '');
  }
}

/** Whether this tab is a token maker a campaign opened, which has a place to go back to. */
export function inTokenMakerTab(): boolean {
  return window.name.startsWith(TOKEN_MAKER_TAB);
}

/** For the app, called where {@code inject} works: a tab gives up the token maker's name once it shows another page. */
export function keepTokenMakerTabForTokenMaker(): void {
  keepTabNameFor(inTokenMakerTab, 'tokens');
}

/** Tells the browser's other tabs which pictures were added to the campaign (none when it had them all already). */
export function tellTokensAdded(campaign: string, images: readonly ImageInfo[]): void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage({ campaign, images } satisfies AddedTokens);
  channel.close();
}

/**
 * The pictures the token maker or the picture tool, in another tab, has added to this tab's campaign since the page was
 * loaded. Only its GM is shown them, as the campaign's pictures are the GM's: a player's tab in the same browser hears of them too.
 */
@Injectable({ providedIn: 'root' })
export class JustAddedTokens {
  private readonly store = inject(BoardStore);
  private readonly heard = signal<readonly AddedTokens[]>([]);

  private readonly own = computed(() => {
    const campaign = this.store.isGm() ? this.store.me()?.sessionId : null;
    return campaign ? this.heard().filter((added) => added.campaign === campaign) : [];
  });
  /** The tokens among them, the newest first, each once and a few at most. */
  readonly images = computed(() => {
    const tokens = this.own().flatMap((added) => added.images.filter((i) => i.type === 'TOKEN'));
    const newest = new Map(tokens.reverse().map((image) => [image.id, image]));
    return [...newest.values()].slice(0, MAX_JUST_ADDED);
  });
  /** How many times pictures of any kind were added: when it grows, a list of the campaign's pictures read before is out of date. */
  readonly times = computed(() => this.own().length);

  constructor() {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = ({ data }: MessageEvent<AddedTokens>) =>
      this.heard.update((heard) => [...heard, data]);
    inject(DestroyRef).onDestroy(() => channel.close());
  }
}
