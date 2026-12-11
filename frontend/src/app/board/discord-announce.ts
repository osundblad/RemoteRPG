import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { errorText } from '../core/api-error';
import { ANNOUNCED_MS, DiscordChannel } from '../core/discord-channel.service';
import { FadingMessage } from '../core/fading-message';
import { FadingText } from '../ui/fading-text';

/** How often the button looks at the clock, to offer announcing again once a while has passed. */
const TICK_MS = 15_000;

/**
 * GM, in the People box: announces in the campaign's Discord channel that the session is starting, with a link to the
 * game, mentioning the players who sign in with Discord and are not on the board yet. Shown once a channel that takes
 * messages is connected (on the Campaign page). For a while after, it says it was posted, so nobody posts it twice.
 */
@Component({
  selector: 'app-discord-announce',
  imports: [FadingText],
  template: `
    @if (shown()) {
      <section class="discord" aria-label="Discord">
        <h3>Discord</h3>
        <button
          type="button"
          class="small"
          [disabled]="busy() || recently()"
          title="Post in the campaign's Discord channel that the session is starting, mentioning the players who aren't on the board yet"
          (click)="announce()"
        >
          {{ recently() ? 'Posted in Discord' : busy() ? 'Posting...' : 'Announce on Discord' }}
        </button>
        @if (problem.text(); as text) {
          <p class="problem" role="alert" [appFadingText]="problem">{{ text }}</p>
        }
      </section>
    }
  `,
  styles: `
    .discord {
      margin-bottom: var(--space-md);
      padding-bottom: var(--space-md);
      border-bottom: 1px solid var(--border);
    }
    h3 {
      margin: 0 0 var(--space-sm);
      font-size: var(--text-sm);
    }
    .problem {
      margin: var(--space-sm) 0 0;
      font-size: var(--text-sm);
    }
  `,
})
export class DiscordAnnounce {
  private readonly discord = inject(DiscordChannel);
  private readonly now = signal(Date.now());
  protected readonly busy = signal(false);
  protected readonly problem = new FadingMessage();

  /** Whether a channel that takes messages is connected. */
  protected readonly shown = computed(() => {
    const settings = this.discord.settings();
    return !!settings?.available && settings.connected && !settings.stoppedAt;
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
    this.problem.clear();
    try {
      const result = await this.discord.announce();
      this.now.set(Date.now());
      if (!result.posted) {
        this.problem.show(result.why ?? "Discord didn't take the message.");
      }
    } catch (error) {
      this.problem.show(errorText(error, "Couldn't post in Discord."));
    } finally {
      this.busy.set(false);
    }
  }
}
