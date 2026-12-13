import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorText } from '../core/api-error';
import { ANNOUNCED_MS, DISCORD_SETUP_QUERY, DiscordChannel } from '../core/discord-channel.service';
import { NoticeService } from '../ui/notices';

/** How often the button looks at the clock, to offer announcing again once a while has passed. */
const TICK_MS = 15_000;

/**
 * GM, in the People box: the campaign's Discord channel, once one is connected (on the Campaign page). While it takes
 * messages, a button announces in it that the session is starting, with a link to the game, mentioning the players who
 * sign in with Discord and are not on the board yet; for a while after, it says it was posted, so nobody posts it
 * twice. After Discord said its webhook was deleted, it says that posting stopped. Either way a link leads to the
 * channel's setup on the Campaign page; a GM who never connected one sees nothing here.
 */
@Component({
  selector: 'app-discord-announce',
  imports: [RouterLink],
  template: `
    @if (state(); as s) {
      <section class="discord" aria-label="Discord">
        <h3>Discord</h3>
        @if (s === 'connected') {
          <div class="row">
            <button
              type="button"
              class="small"
              [disabled]="busy() || recently()"
              title="Post in the campaign's Discord channel that the session is starting, mentioning the players who aren't on the board yet"
              (click)="announce()"
            >
              {{ recently() ? 'Posted in Discord' : busy() ? 'Posting...' : 'Announce on Discord' }}
            </button>
            <a
              routerLink="/campaign"
              [queryParams]="setupQuery"
              title="The channel and what it posts, on the Campaign page"
              >Set up</a
            >
          </div>
        } @else {
          <p class="problem">Posts stopped: the webhook was deleted.</p>
          <a
            routerLink="/campaign"
            [queryParams]="setupQuery"
            title="Make a new webhook in Discord and connect it, on the Campaign page"
            >Connect a new webhook</a
          >
        }
      </section>
    }
  `,
  styles: `
    .discord {
      margin-bottom: var(--space-md);
      padding-bottom: var(--space-md);
      border-bottom: 1px solid var(--border);
      font-size: var(--text-sm);
    }
    h3 {
      margin: 0 0 var(--space-sm);
      font-size: var(--text-sm);
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-md);
    }
    .problem {
      margin: 0 0 var(--space-xs);
    }
  `,
})
export class DiscordAnnounce {
  private readonly discord = inject(DiscordChannel);
  private readonly now = signal(Date.now());
  protected readonly busy = signal(false);
  /** Why Discord did not take the announcement. */
  private readonly notices = inject(NoticeService);
  protected readonly setupQuery = DISCORD_SETUP_QUERY;

  /**
   * The channel, for the GM's People box: connected (taking messages), stopped (its webhook deleted in Discord), or
   * null when there is none to show (none connected, or the server has Discord turned off).
   */
  protected readonly state = computed(() => {
    const settings = this.discord.settings();
    if (!settings?.available || !settings.connected) {
      return null;
    }
    return settings.stoppedAt ? 'stopped' : 'connected';
  });
  /** Whether the session's start was announced a moment ago. */
  protected readonly recently = computed(() => {
    const at = this.discord.announcedAt();
    return at !== null && this.now() - at < ANNOUNCED_MS;
  });

  constructor() {
    const tick = setInterval(() => this.now.set(Date.now()), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
  }

  protected async announce(): Promise<void> {
    this.busy.set(true);
    try {
      const result = await this.discord.announce();
      this.now.set(Date.now());
      if (!result.posted) {
        this.notices.error(result.why ?? "Discord didn't take the message.");
      }
    } catch (error) {
      this.notices.error(errorText(error, "Couldn't post in Discord."));
    } finally {
      this.busy.set(false);
    }
  }
}
