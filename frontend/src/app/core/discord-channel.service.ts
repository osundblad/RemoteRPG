import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import { BoardStore } from './board.store';
import { CampaignApiService } from './campaign-api.service';
import { DiscordOptions, DiscordPostResult, DiscordSettings } from './models';
import { readString, write } from './storage';

/** How long after the session's start was announced the button says so, so nobody posts it twice. */
export const ANNOUNCED_MS = 5 * 60_000;

/**
 * The query that opens the Campaign page at its Discord section, unfolded: the board's ways to the channel's setup (the
 * People box and the notice that posting stopped).
 */
export const DISCORD_SETUP_QUERY = { open: 'discord' } as const;

/**
 * GM: the campaign's Discord channel, which the server posts to: connected by pasting a channel webhook's link (the
 * server asks Discord about it first, and keeps it to itself), what it posts, a test message, and the session's start.
 * Loaded as it is asked for, and again when the server says it changed (another GM, or Discord stopped taking
 * messages), once it has been loaded.
 */
@Injectable({ providedIn: 'root' })
export class DiscordChannel {
  private readonly api = inject(CampaignApiService);
  private readonly store = inject(BoardStore);
  /** The channel as last heard of, with the campaign it is of. */
  private readonly loaded = signal<{ sessionId: string; settings: DiscordSettings } | null>(null);

  /** The campaign's channel as last heard of; null until it is loaded (in another campaign too). */
  readonly settings = computed(() => {
    const loaded = this.loaded();
    return loaded && loaded.sessionId === this.store.me()?.sessionId ? loaded.settings : null;
  });

  /** When the GM announced the session's start, by campaign; this page's announcements only. */
  private readonly announced = signal<ReadonlyMap<string, number>>(new Map());
  /** Bumped when the GM dismisses the notice that posting stopped, which is kept in the browser. */
  private readonly dismissals = signal(0);

  /** When the session's start was last announced from this page, in milliseconds; null when it was not. */
  readonly announcedAt = computed(() => {
    const sessionId = this.store.me()?.sessionId;
    return sessionId ? (this.announced().get(sessionId) ?? null) : null;
  });

  /**
   * Whether to tell the GM on the board that Discord stopped taking messages (its webhook deleted): until they
   * dismiss it, once for each stop.
   */
  readonly stoppedNotice = computed(() => {
    this.dismissals();
    const stoppedAt = this.settings()?.stoppedAt;
    return !!stoppedAt && readString(this.dismissalKey()) !== stoppedAt;
  });

  constructor() {
    effect(() => {
      if (this.store.discordChanged() > 0 && untracked(this.settings) !== null) {
        void untracked(() => this.load()).catch(() => undefined);
      }
    });
  }

  /** No more notice on the board for this stop of the posting. */
  dismissStopped(): void {
    const stoppedAt = this.settings()?.stoppedAt;
    if (stoppedAt) {
      write(this.dismissalKey(), stoppedAt);
      this.dismissals.update((n) => n + 1);
    }
  }

  private dismissalKey(): string {
    return `rrpg.discordStopped.${this.store.me()?.sessionId ?? ''}`;
  }

  /** Loads the channel from the server. */
  load(): Promise<DiscordSettings> {
    return this.keep((sessionId) => this.api.discord(sessionId));
  }

  /** Connects the channel of a webhook's link; rejects with the server's reason when Discord does not know it. */
  connect(link: string): Promise<DiscordSettings> {
    return this.keep((sessionId) => this.api.connectDiscord(sessionId, link));
  }

  /** Disconnects the channel; the server forgets its link. */
  disconnect(): Promise<DiscordSettings> {
    return this.keep((sessionId) => this.api.disconnectDiscord(sessionId));
  }

  /** Saves what is posted. */
  saveOptions(options: DiscordOptions): Promise<DiscordSettings> {
    return this.keep((sessionId) => this.api.saveDiscordOptions(sessionId, options));
  }

  /** Posts a test message, saying what will be posted. */
  test(): Promise<DiscordPostResult> {
    return this.post('test');
  }

  /** Posts that the session is starting, mentioning the players on Discord not on the board yet. */
  async announce(): Promise<DiscordPostResult> {
    const sessionId = this.store.requireSessionId();
    const result = await this.post('announce');
    if (result.posted) {
      this.announced.update((all) => new Map(all).set(sessionId, Date.now()));
    }
    return result;
  }

  private async post(what: 'test' | 'announce'): Promise<DiscordPostResult> {
    const sessionId = this.store.requireSessionId();
    const result = await firstValueFrom(this.api.postToDiscord(sessionId, what));
    this.loaded.set({ sessionId, settings: result.settings });
    return result;
  }

  /** Asks the server, keeping the channel as it answers, as the campaign's it was asked in. */
  private async keep(
    ask: (sessionId: string) => Observable<DiscordSettings>,
  ): Promise<DiscordSettings> {
    const sessionId = this.store.requireSessionId();
    const settings = await firstValueFrom(ask(sessionId));
    this.loaded.set({ sessionId, settings });
    return settings;
  }
}
