import { Component, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AdminApiService } from '../core/admin-api.service';
import { errorText } from '../core/api-error';
import { AdminMessages, TestMessageSent } from '../core/models';

/** What the page says once Telegram has answered, or has not. */
const TRIED: Record<TestMessageSent, string> = {
  TAKEN: 'Sent. Look in Telegram.',
  REFUSED:
    'Telegram did not take the message. Open the bot in Telegram, unblock or start it, and try again.',
  NOT_NOW: 'The server could not reach Telegram. Try again in a few minutes.',
  NO_ANSWER: 'Telegram did not answer in time. Look there whether the message came.',
  NO_BOT: 'The server has no bot to send messages with.',
};

/**
 * The messages the server's bot sends the admin who is looking, on the Users page: whether they are told when the
 * server cannot use its database, saved as it is ticked, and a message to try whether they arrive. Not shown on a
 * server without a bot.
 */
@Component({
  selector: 'app-admin-messages',
  imports: [RouterLink],
  template: `
    @if (error() || messages()?.bot) {
      <section class="messages" aria-labelledby="messages-heading">
        <h2 id="messages-heading">Telegram messages to you</h2>
        @if (messages(); as mine) {
          @if (mine.connected) {
            <label>
              <input
                #outages
                type="checkbox"
                aria-describedby="outages-hint"
                [checked]="mine.outages"
                [disabled]="busy()"
                (change)="choose(outages.checked)"
              />
              Message me when RemoteRPG can't use its database
            </label>
            <p class="muted hint" id="outages-hint">
              One message when it stops working, one when it works again. None comes if the whole
              server is down.
            </p>
            <p class="muted">You also get a message when somebody new waits for approval.</p>
            <div class="row">
              <button type="button" [disabled]="busy()" (click)="test()">
                Send a test message
              </button>
              <span role="status" [class.problem]="tried() !== null && tried() !== 'TAKEN'">{{
                testing() ? 'Sending...' : triedText()
              }}</span>
            </div>
          } @else {
            <p>
              To get messages when somebody new waits for approval, or when the database stops
              working, add Telegram to your <a routerLink="/ways">ways to sign in</a>.
            </p>
          }
        }
        @if (error(); as message) {
          <p class="problem" role="alert">{{ message }}</p>
        }
      </section>
    }
  `,
  styles: `
    .messages {
      margin-top: var(--space-lg);
      max-width: 40rem;
    }
    .muted {
      color: var(--muted);
    }
    .hint {
      margin-top: var(--space-xs);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
    }
  `,
})
export class AdminMessagesSection implements OnInit {
  private readonly adminApi = inject(AdminApiService);
  private readonly outages = viewChild<ElementRef<HTMLInputElement>>('outages');

  protected readonly messages = signal<AdminMessages | null>(null);
  protected readonly busy = signal(false);
  protected readonly testing = signal(false);
  protected readonly tried = signal<TestMessageSent | null>(null);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    await this.run(async () => {
      this.messages.set(await firstValueFrom(this.adminApi.adminMessages()));
    }, 'Could not load which messages you get.');
  }

  protected triedText(): string {
    const tried = this.tried();
    return tried === null ? '' : TRIED[tried];
  }

  /**
   * Saves the choice. The click has ticked the box by itself, which the binding does not undo when saving fails (what
   * it is bound to did not change), so it is set back here.
   */
  protected async choose(outages: boolean): Promise<void> {
    this.tried.set(null);
    await this.run(async () => {
      this.messages.set(await firstValueFrom(this.adminApi.setOutageMessages(outages)));
    }, 'Could not save your choice.');
    const box = this.outages()?.nativeElement;
    if (box) {
      box.checked = !!this.messages()?.outages;
    }
  }

  protected async test(): Promise<void> {
    this.tried.set(null);
    this.testing.set(true);
    await this.run(async () => {
      this.tried.set((await firstValueFrom(this.adminApi.sendTestMessage())).sent);
    }, 'Could not send a test message.');
    this.testing.set(false);
  }

  private async run(work: () => Promise<void>, failure: string): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await work();
    } catch (e) {
      this.error.set(errorText(e, failure));
    } finally {
      this.busy.set(false);
    }
  }
}
