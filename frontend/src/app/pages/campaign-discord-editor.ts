import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { errorText } from '../core/api-error';
import { DiscordChannel } from '../core/discord-channel.service';
import { SessionReminders } from '../core/models';
import { NoticeService } from '../ui/notices';

/** The time of day of an ISO time in the GM's time zone, on a 24-hour clock (20:14) as the app writes times. */
function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

/**
 * GM: the campaign's Discord channel, which the server posts to: how to make a channel webhook in Discord and paste
 * its link (checked with Discord at once; kept on the server, never shown again), then which webhook it posts as, how
 * posting went, a test message, a new link, disconnecting, and what is posted, each with an example. After Discord said
 * the webhook was deleted, the steps show again for a new one. The session's start is posted from the board's People
 * box.
 */
@Component({
  selector: 'app-campaign-discord-editor',
  imports: [FormsModule],
  template: `
    @if (settings(); as s) {
      @if (s.connected && !s.stoppedAt) {
        <p class="connected">
          Connected: posts as <strong>{{ s.webhookName }}</strong>{{
            s.inThread ? ', in a thread of its channel' : ''
          }}.
        </p>
      } @else if (s.connected) {
        <p class="problem" role="alert">
          Discord stopped taking messages: the webhook was deleted in Discord. Make a new webhook
          and connect it to post again.
        </p>
      }
      @if (s.connected && (s.lastPostedAt || s.lastFailedAt)) {
        <p class="hint posting">
          @if (s.lastPostedAt) {
            Last posted {{ time(s.lastPostedAt) }}.
          }
          @if (s.lastFailedAt && !s.stoppedAt && failedLast()) {
            Last try failed {{ time(s.lastFailedAt) }}: {{ s.lastFailure }}
          }
        </p>
      }
      @if (!s.connected || s.stoppedAt || changing()) {
        <!-- A deleted webhook needs a new one made in Discord, as the first time. -->
        @if (!s.connected || s.stoppedAt) {
          <ol class="steps">
            <li>
              In Discord, open the channel's settings (the gear by its name), then
              <strong>Integrations › Webhooks › New Webhook</strong>. No Integrations there? Ask
              whoever runs the Discord server to make one and send you its link privately.
            </li>
            <li>
              Name it after your campaign if you like, and press <strong>Copy Webhook URL</strong>.
            </li>
            <li>Paste it here and press <strong>Connect</strong>.</li>
          </ol>
        }
        <form class="link" (submit)="$event.preventDefault(); connect()">
          <label>
            <span>Webhook link</span>
            <input
              type="url"
              name="link"
              autocomplete="off"
              spellcheck="false"
              placeholder="https://discord.com/api/webhooks/..."
              [ngModel]="link()"
              (ngModelChange)="link.set($event)"
            />
          </label>
          <button type="submit" class="primary" [disabled]="busy() || !link().trim()">
            {{ busy() ? 'Connecting...' : 'Connect' }}
          </button>
          @if (changing()) {
            <button type="button" (click)="changing.set(false); link.set('')">Cancel</button>
          }
        </form>
        <p class="hint">
          Anyone with this link can post in the channel. RemoteRPG keeps it on the server: players
          never see it, and it isn't in campaign files.
        </p>
      }
      @if (s.connected) {
        <div class="actions">
          @if (!s.stoppedAt) {
            <button
              type="button"
              class="small"
              [disabled]="busy()"
              title="Post a message saying what will be posted here"
              (click)="test()"
            >
              Send test message
            </button>
            @if (!changing()) {
              <button type="button" class="small" (click)="changing.set(true)">Change link</button>
            }
          }
          <button
            type="button"
            class="small"
            [disabled]="busy()"
            title="Post nothing more; the link is forgotten"
            (click)="disconnect()"
          >
            Disconnect
          </button>
        </div>
      }
      <fieldset class="options">
        <legend>Posted in the channel</legend>
        <p class="hint">
          The session's start: <strong>Announce on Discord</strong> in the board's People box,
          mentioning the players not on the board yet.
        </p>
        <label>
          <input
            type="checkbox"
            [checked]="s.options.handouts"
            (change)="setOption('handouts', $any($event.target).checked)"
          />
          A handout you open for all the players
        </label>
        <p class="example">
          📜 New handout: <strong>Letter from the duke</strong>. Read it in the game: …
        </p>
        <label>
          <input
            type="checkbox"
            [checked]="s.options.turnPings"
            (change)="setOption('turnPings', $any($event.target).checked)"
          />
          In a fight, the turn of a PC whose player is away from the board
        </label>
        <p class="example">⚔️ <strong>Vasana</strong>'s turn (round 2): Alice &#64;alice_d</p>
        <p class="hint">
          A session you plan, move or cancel (in the People box, or on the campaign's row of the
          home page): you choose as you save it.
        </p>
        <label class="reminders">
          Before a planned session
          <select
            name="reminders"
            [disabled]="busy()"
            (change)="setReminders($any($event.target).value)"
          >
            @for (choice of reminderChoices; track choice.value) {
              <option [value]="choice.value" [selected]="choice.value === s.options.reminders">
                {{ choice.label }}
              </option>
            }
          </select>
        </label>
        <p class="example">
          ⏰ <strong>Kryptan</strong> starts tomorrow, at 19:00. Open the game: …
        </p>
      </fieldset>
      <p class="hint mentions">
        @if (s.mentioned.length) {
          Mentioned (a ping in Discord): {{ s.mentioned.join(', ') }}.
        }
        @if (s.written.length) {
          {{ s.written.join(', ') }} {{ s.written.length === 1 ? 'signs' : 'sign' }} in another way
          or {{ s.written.length === 1 ? 'is a guest' : 'are guests' }}: their names are written
          instead.
        }
        @if (!s.mentioned.length && !s.written.length) {
          Players who sign in with Discord are mentioned (a ping in Discord); the others' names are
          written.
        }
      </p>
    } @else if (loadFailed()) {
      <p class="problem" role="alert">The Discord channel could not be loaded.</p>
    }
  `,
  styles: `
    p {
      margin: 0 0 var(--space-sm);
    }
    .steps {
      margin: 0 0 var(--space-sm);
      padding-left: 1.4em;
      font-size: var(--text-sm);
    }
    .steps li + li {
      margin-top: var(--space-xs);
    }
    .link {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: var(--space-sm);
      margin-bottom: var(--space-xs);
    }
    .link label {
      display: flex;
      flex: 1 1 22rem;
      flex-direction: column;
      gap: var(--space-xs);
      font-size: var(--text-sm);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
      margin-bottom: var(--space-sm);
    }
    .options {
      margin: var(--space-md) 0 var(--space-sm);
      padding: var(--space-sm) var(--space-md);
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    .options legend {
      padding: 0 var(--space-xs);
      font-size: var(--text-sm);
    }
    .options label {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .options .reminders {
      flex-wrap: wrap;
      gap: var(--space-sm);
    }
    .example {
      margin: 0 0 var(--space-sm) 1.6em;
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
})
export class CampaignDiscordEditor implements OnInit {
  private readonly discord = inject(DiscordChannel);

  protected readonly settings = computed(() => {
    const settings = this.discord.settings();
    return settings?.available ? settings : null;
  });
  /** The link being typed. */
  protected readonly link = signal('');
  /** Whether the GM is pasting another link in place of the one connected. */
  protected readonly changing = signal(false);
  /** Whether Discord is being asked something. */
  protected readonly busy = signal(false);
  protected readonly loadFailed = signal(false);
  /** How the last thing the GM did went, or why it was refused. */
  private readonly notices = inject(NoticeService);
  /** Whether the last message failed, rather than one posted after it. */
  protected readonly failedLast = computed(() => {
    const s = this.settings();
    // As times, not text: "20:31:00Z" sorts after "20:31:00.5Z".
    return (
      !!s?.lastFailedAt &&
      (!s.lastPostedAt || Date.parse(s.lastFailedAt) > Date.parse(s.lastPostedAt))
    );
  });
  protected readonly time = timeOf;

  ngOnInit(): void {
    this.discord.load().catch(() => this.loadFailed.set(true));
  }

  protected async connect(): Promise<void> {
    await this.run(async () => {
      await this.discord.connect(this.link().trim());
      this.link.set('');
      this.changing.set(false);
      this.notices.success('Connected. Send a test message to see it in the channel.');
    }, "Couldn't connect the channel.");
  }

  protected async disconnect(): Promise<void> {
    await this.run(async () => {
      await this.discord.disconnect();
      this.changing.set(false);
      this.notices.success('Disconnected: nothing more is posted, and the link is forgotten.');
    }, "Couldn't disconnect the channel.");
  }

  protected async test(): Promise<void> {
    await this.run(async () => {
      const result = await this.discord.test();
      if (result.posted) {
        this.notices.success('Posted: have a look in the channel.');
      } else if (!result.settings.stoppedAt) {
        // A webhook deleted in Discord is told in red above, as the section now is.
        this.notices.error(result.why ?? "Discord didn't take the message.");
      }
    }, "Couldn't post the test message.");
  }

  /** When a planned session is called to mind in the channel. */
  protected readonly reminderChoices: readonly { value: SessionReminders; label: string }[] = [
    { value: 'DAY_BEFORE', label: 'A reminder the day before' },
    { value: 'TWO_HOURS', label: 'A reminder two hours before' },
    { value: 'BOTH', label: 'Both reminders' },
    { value: 'NONE', label: 'No reminder' },
  ];

  protected async setReminders(reminders: SessionReminders): Promise<void> {
    const settings = this.settings();
    if (!settings) {
      return;
    }
    await this.run(
      () => this.discord.saveOptions({ ...settings.options, reminders }),
      "Couldn't save what is posted.",
    );
  }

  protected async setOption(option: 'handouts' | 'turnPings', on: boolean): Promise<void> {
    const settings = this.settings();
    if (!settings) {
      return;
    }
    await this.run(
      () => this.discord.saveOptions({ ...settings.options, [option]: on }),
      "Couldn't save what is posted.",
    );
  }

  private async run(work: () => Promise<unknown>, fallback: string): Promise<void> {
    this.busy.set(true);
    try {
      await work();
    } catch (error) {
      this.notices.error(errorText(error, fallback));
    } finally {
      this.busy.set(false);
    }
  }
}
