import { Component, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { loginCampaignUrl, loginPictureUrl } from '../../core/auth-api.service';
import { HomeRecap, Schedule, SessionInfo } from '../../core/models';
import { SessionSchedule } from '../../schedule/session-schedule';
import { downloadUrl } from '../../core/download';
import { Icon } from '../../ui/icon';
import { Menu, MenuItem } from '../../ui/menu';
import { RecapReader } from './recap-reader';
import { RetryingPicture } from '../../ui/retrying-picture';

/** How large a campaign's picture is asked for, in pixels on its shorter side: sharp on a high-density screen. */
export const GAME_PICTURE_SIZE = 128;

/** A game's planned sessions after a change made on its row. */
export interface GameScheduleChange {
  participantId: string;
  schedule: Schedule;
}

/** Entering one of the games, as a player when a GM asks to. */
export interface EnterGame {
  login: SessionInfo;
  asPlayer: boolean;
}

/**
 * The games this browser is in, and the signed-in user's from other devices, for entering one in this tab: each with
 * the campaign's picture (or a die where it has none), its name, its game master and its planned sessions (which its
 * GM plans here too, and a player says they can't make), and a link to the latest recap until the next session ends. A GM may also
 * enter as a player, with only a player's rights; who may delete a campaign (its owner) downloads and deletes it from
 * the row's menu.
 * With none, it says how to join one.
 */
@Component({
  selector: 'app-your-games',
  imports: [Icon, Menu, MenuItem, RetryingPicture, SessionSchedule, RecapReader],
  template: `
    <div class="heading">
      <app-icon name="dice" [size]="28" />
      <h2 #heading id="your-games-heading" tabindex="-1">Your campaigns</h2>
    </div>
    <p class="lead">Campaigns you run or play in.</p>
    @if (logins().length) {
      <ul class="plain-list">
        @for (login of logins(); track login.participantId) {
          <li class="game">
            @if (login.imageId) {
              <img
                class="picture"
                [appPicture]="pictureUrl(login)"
                alt=""
                width="128"
                height="80"
              />
            } @else {
              <span class="picture none" aria-hidden="true"
                ><app-icon name="dice" [size]="32"
              /></span>
            }
            <div class="who">
              <strong class="name">{{ login.sessionName }}</strong>
              <span class="gm">{{ gameMasterLine(login) }}</span>
              @if (schedules().get(login.participantId); as schedule) {
                <app-session-schedule
                  class="sessions"
                  [participantId]="login.participantId"
                  [schedule]="schedule"
                  [campaignName]="login.sessionName"
                  [displayName]="login.displayName"
                  (changed)="
                    scheduleChanged.emit({ participantId: login.participantId, schedule: $event })
                  "
                />
                @if (schedule.recap; as recap) {
                  <button
                    type="button"
                    class="link recap"
                    title="Read what happened last time"
                    (click)="read(recap)"
                  >
                    <app-icon name="handout" [size]="14" /> {{ recap.title || 'Recap' }}
                  </button>
                }
              }
            </div>
            <span class="actions">
              <span class="main">
                @if (login.mayDelete) {
                  <app-menu
                    class="more"
                    [label]="'More for ' + login.sessionName"
                    icon="more"
                    title="More: download or delete the campaign"
                    [iconOnly]="true"
                  >
                    <button
                      appMenuItem
                      title="Everything in the campaign, its pictures too, as one file"
                      (click)="download(login)"
                    >
                      <app-icon name="export" [size]="16" /> Download campaign
                    </button>
                    <div role="separator"></div>
                    <button appMenuItem (click)="delete.emit(login)">
                      <app-icon name="trash" [size]="16" /> Delete campaign...
                    </button>
                  </app-menu>
                }
                <button
                  type="button"
                  class="primary enter"
                  [attr.aria-label]="'Enter ' + login.sessionName + ' as ' + login.displayName"
                  (click)="enter.emit({ login, asPlayer: false })"
                >
                  Enter <app-icon name="chevron-right" [size]="18" />
                </button>
              </span>
              @if (login.role === 'GM') {
                <button
                  type="button"
                  class="link as-player"
                  [attr.aria-label]="'Enter ' + login.sessionName + ' as a player'"
                  title="Enter with only a player's rights, to see and do what your players can"
                  (click)="enter.emit({ login, asPlayer: true })"
                >
                  Enter as a player
                </button>
              }
            </span>
          </li>
        }
      </ul>
    } @else if (failed()) {
      <p class="empty failed" role="alert">
        Your campaigns could not be loaded.
        <button type="button" class="link" (click)="retry.emit()">Try again</button>
      </p>
    } @else {
      <p class="empty">
        You are not in any campaigns yet. Enter the invitation code your Game Master sent you above.
      </p>
    }
    @if (reading(); as recap) {
      <app-recap-reader [recap]="recap.recap" [html]="recap.html" (closed)="reading.set(null)" />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .heading {
      display: flex;
      align-items: center;
      gap: var(--space-md);
    }
    h2 {
      margin: 0;
      font-size: 1.6rem;
    }
    .lead,
    .empty {
      margin: 0;
      color: var(--muted);
    }
    .empty {
      padding: var(--space-lg);
      border: 1px dashed var(--border-strong);
      border-radius: var(--radius-lg);
      margin-top: var(--space-sm);
    }
    ul {
      margin: var(--space-sm) 0 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-md);
    }
    .game {
      display: flex;
      align-items: center;
      gap: var(--space-lg);
      padding: var(--space-sm);
      background: var(--panel-sunken);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
    }
    .picture {
      width: 8rem;
      height: 5rem;
      flex: none;
      object-fit: cover;
      border-radius: var(--radius);
    }
    .picture.none {
      display: grid;
      place-items: center;
      background: var(--panel-strong);
      color: var(--muted);
    }
    .who {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      flex: 1;
      min-width: 0;
    }
    .name {
      font-size: var(--text-lg);
      overflow-wrap: anywhere;
    }
    .gm {
      color: var(--muted);
    }
    .sessions {
      margin-top: var(--space-xs);
      font-size: var(--text-sm);
    }
    .recap {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2xs);
      align-self: flex-start;
      font-size: var(--text-sm);
    }
    .actions {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: var(--space-xs);
      flex: none;
      padding-right: var(--space-sm);
    }
    .main {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .enter {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      padding: var(--space-sm) var(--space-lg);
      font-size: var(--text-md);
      font-weight: 600;
      border-radius: var(--radius);
    }
    .as-player {
      font-size: var(--text-sm);
    }
    @media (max-width: 600px) {
      .game {
        flex-wrap: wrap;
      }
      .actions {
        align-items: stretch;
        width: 100%;
        padding: 0;
      }
    }
  `,
})
export class YourGames {
  readonly logins = input.required<readonly SessionInfo[]>();
  /** Whether the games could not be read: the list says so, with a button to try again, rather than that there are none. */
  readonly failed = input(false);
  /** Try again was pressed, after the games could not be read. */
  readonly retry = output<void>();
  /** The games' planned sessions, by login; a row without any shows none. */
  readonly schedules = input<ReadonlyMap<string, Schedule>>(new Map());
  readonly enter = output<EnterGame>();
  readonly scheduleChanged = output<GameScheduleChange>();
  /** Delete campaign... was chosen on a row: the page asks to confirm it. */
  readonly delete = output<SessionInfo>();
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  /** The recap being read, from a game's link to its latest one; null when none is open. */
  protected readonly reading = signal<{ recap: HomeRecap; html: SafeHtml } | null>(null);
  private readonly sanitizer = inject(DomSanitizer);

  /**
   * Opens a recap to read. The Markdown renderer is loaded then, not with the home page, which it would make larger;
   * its HTML is cleaned by DOMPurify.
   */
  protected async read(recap: HomeRecap): Promise<void> {
    const { markdownHtml } = await import('../../core/markdown.pipe');
    this.reading.set({
      recap,
      html: this.sanitizer.bypassSecurityTrustHtml(markdownHtml(recap.text)),
    });
  }

  /** Puts the focus on the list's heading, e.g. when the row that had it is gone. */
  focusList(): void {
    this.heading().nativeElement.focus();
  }

  protected download(login: SessionInfo): void {
    downloadUrl(loginCampaignUrl(login.participantId));
  }

  protected pictureUrl(login: SessionInfo): string {
    return loginPictureUrl(login.participantId, login.imageId!, GAME_PICTURE_SIZE);
  }

  /**
   * Who runs the game: the user, when they are its game master (or one of them, the list naming the owner's), else
   * the game master by name, with the name the user plays as.
   */
  protected gameMasterLine(login: SessionInfo): string {
    const gm = login.gmName;
    if (login.role === 'GM') {
      return !gm || gm === login.displayName
        ? 'You are the Game Master'
        : `Game Master: ${gm} · you are a Game Master too`;
    }
    return gm
      ? `Game Master: ${gm} · you play as ${login.displayName}`
      : `You play as ${login.displayName}`;
  }
}
