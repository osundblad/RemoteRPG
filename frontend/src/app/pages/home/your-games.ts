import { RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  Directive,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { loginCampaignUrl, loginPictureUrl } from '../../core/auth-api.service';
import { HomeRecap, Schedule, SessionInfo, TrashedCampaign } from '../../core/models';
import { VIEWER_CLOCK } from '../../core/session-times';
import { trashedWhen } from '../../core/trash-time';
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

/** Moving one of the games out of the way on the user's home page, or back. */
export interface ArchiveGame {
  login: SessionInfo;
  archived: boolean;
}

/** Tells the compiler what the template of a row is given: one of the campaigns. */
@Directive({ selector: 'ng-template[appCampaignRow]' })
export class CampaignRow {
  readonly appCampaignRow = input.required<readonly SessionInfo[]>();

  static ngTemplateContextGuard(
    _: CampaignRow,
    _context: unknown,
  ): _context is { $implicit: SessionInfo } {
    return true;
  }
}

/** Entering one of the games, as a player when a GM asks to. */
export interface EnterGame {
  login: SessionInfo;
  asPlayer: boolean;
}

/**
 * The games this browser is in, and the signed-in user's from other devices, for entering one in this tab: each with
 * the campaign's picture (or a die where it has none), its name, its game master and its planned sessions (which its
 * GM plans here too, and a player says they can't make), and a link to the latest recap until the next session ends. A
 * GM may also enter as a player, with only a player's rights. The row's menu archives the campaign for oneself, and has
 * what the user may do with the whole of it: rename it (a GM), leave it, or download and delete it (its owner). A
 * campaign its owner offers the user says so in its row, where they accept it or not. The
 * archived ones, and the deleted ones that wait in the trash, are folded away below. The page leaves the list out for
 * somebody without any campaign, and says how to get a first one instead.
 */
@Component({
  selector: 'app-your-games',
  imports: [
    RouterLink,
    CampaignRow,
    NgTemplateOutlet,
    Icon,
    Menu,
    MenuItem,
    RetryingPicture,
    SessionSchedule,
    RecapReader,
  ],
  template: `
    <div class="heading">
      <app-icon name="dice" [size]="28" />
      <h2 #heading id="your-games-heading" tabindex="-1">Your campaigns</h2>
    </div>
    <p class="lead">Campaigns you run or play in.</p>
    @if (current().length) {
      <ul class="plain-list">
        @for (login of current(); track login.participantId) {
          <ng-container *ngTemplateOutlet="row; context: { $implicit: login }" />
        }
      </ul>
    } @else if (failed()) {
      <p class="empty failed" role="alert">
        Your campaigns could not be loaded.
        <button type="button" class="link" (click)="retry.emit()">Try again</button>
      </p>
    } @else {
      <p class="empty">No campaigns here now.</p>
    }
    @if (archived().length) {
      <details class="fold archived">
        <summary>
          Archived ({{ archived().length }})
          @if (archivedPlanned(); as planned) {
            <span class="planned"
              >· {{ planned }} {{ planned === 1 ? 'has' : 'have' }} a session planned</span
            >
          }
          @if (archivedOffered(); as offered) {
            <span class="planned"
              >· {{ offered }} {{ offered === 1 ? 'is' : 'are' }} offered to you</span
            >
          }
        </summary>
        <ul class="plain-list">
          @for (login of archived(); track login.participantId) {
            <ng-container *ngTemplateOutlet="row; context: { $implicit: login }" />
          }
        </ul>
      </details>
    }
    @if (trash().length) {
      <details class="fold trash">
        <summary>Trash ({{ trash().length }})</summary>
        <ul class="plain-list">
          @for (campaign of trash(); track campaign.participantId) {
            <li class="game trashed">
              <div class="who">
                <strong class="name">{{ campaign.name }}</strong>
                <span class="gm">{{ when(campaign) }}</span>
                @if (campaign.byAdmin) {
                  <span class="by-admin"
                    >Deleted by an admin of this server. Ask them if you want it back.</span
                  >
                } @else if (awaitingApproval()) {
                  <span class="by-admin"
                    >You can delete it for good once an admin has approved your account.</span
                  >
                }
              </div>
              @if (!campaign.byAdmin) {
                <span class="actions">
                  <span class="main">
                    <button
                      type="button"
                      [attr.aria-label]="'Restore ' + campaign.name"
                      title="Back as it was, for everybody in it"
                      (click)="restore.emit(campaign)"
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      [disabled]="awaitingApproval()"
                      [attr.aria-label]="'Delete ' + campaign.name + ' for good'"
                      (click)="deleteForGood.emit(campaign)"
                    >
                      Delete for good...
                    </button>
                  </span>
                </span>
              }
            </li>
          }
        </ul>
      </details>
    }
    <ng-template #row [appCampaignRow]="current()" let-login>
      <li class="game">
        @if (login.imageId) {
          <img class="picture" [appPicture]="pictureUrl(login)" alt="" width="128" height="80" />
        } @else {
          <span class="picture none" aria-hidden="true"><app-icon name="dice" [size]="32" /></span>
        }
        <div class="who">
          <strong class="name">{{ login.sessionName }}</strong>
          @if (login.ownerless && !login.gmName) {
            <span class="gm ownerless"
              >No Game Master now. An admin of this server can make one of you Game Master:
              <a routerLink="/feedback">ask them</a>.</span
            >
          } @else {
            <span class="gm">{{ gameMasterLine(login) }}</span>
          }
          @if (login.ownerless && login.role === 'GM') {
            <span class="gm ownerless"
              >No owner now. Want to be? <a routerLink="/feedback">Ask an admin</a>.</span
            >
          }
          @if (login.offered) {
            <div class="offered">
              <p>
                {{ login.gmName ?? 'The owner' }} offers you this campaign.
                @if (awaitingApproval()) {
                  You can accept once an admin has approved your account.
                }
              </p>
              @if (!awaitingApproval()) {
                <button
                  type="button"
                  class="small"
                  [attr.aria-label]="'Accept ' + login.sessionName"
                  (click)="accept.emit(login)"
                >
                  Accept...
                </button>
              }
              <button
                type="button"
                class="small"
                [attr.aria-label]="'No thanks to ' + login.sessionName"
                (click)="decline.emit(login)"
              >
                No thanks
              </button>
            </div>
          }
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
            @if (login.mayArchive || login.mayDelete || login.mayRename) {
              <app-menu
                class="more"
                [label]="'More for ' + login.sessionName"
                icon="more"
                [title]="moreTitle(login)"
                [iconOnly]="true"
              >
                @if (login.mayRename) {
                  <button appMenuItem (click)="rename.emit(login)">
                    <app-icon name="edit" [size]="16" /> Rename campaign...
                  </button>
                }
                @if (login.mayDelete) {
                  <button
                    appMenuItem
                    title="Everything in the campaign, its pictures too, as one file"
                    (click)="download(login)"
                  >
                    <app-icon name="export" [size]="16" /> Download campaign
                  </button>
                }
                @if (login.mayArchive) {
                  <button
                    appMenuItem
                    title="For you only: nobody else sees a difference"
                    (click)="archive.emit({ login, archived: !login.archived })"
                  >
                    @if (login.archived) {
                      <app-icon name="revert" [size]="16" /> Move back to your campaigns
                    } @else {
                      <app-icon name="archive" [size]="16" /> Archive campaign
                    }
                  </button>
                }
                @if (login.mayLeave || login.mayDelete) {
                  <div role="separator"></div>
                }
                @if (login.mayLeave) {
                  <button appMenuItem (click)="leave.emit(login)">
                    <app-icon name="leave" [size]="16" /> Leave campaign...
                  </button>
                }
                @if (login.mayDelete && awaitingApproval()) {
                  <!-- Not disabled, so that the keys reach the reason. -->
                  <button appMenuItem class="refused" aria-disabled="true">
                    <span class="what"
                      ><app-icon name="trash" [size]="16" /> Delete campaign...</span
                    >
                    <span class="why">Once an admin has approved your account</span>
                  </button>
                } @else if (login.mayDelete) {
                  <button appMenuItem (click)="delete.emit(login)">
                    <app-icon name="trash" [size]="16" /> Delete campaign...
                  </button>
                }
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
    </ng-template>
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
    /* Out of the way, and folded: a line that opens to rows like those above it. */
    .fold summary {
      cursor: pointer;
      color: var(--muted);
      padding: var(--space-xs) 0;
    }
    .by-admin {
      font-size: var(--text-sm);
    }
    /* A menu item that cannot be chosen says why, under its name: only the name is gray. */
    [role='menuitem'].refused {
      flex-direction: column;
      align-items: stretch;
      gap: 0;
      cursor: not-allowed;
    }
    .refused .what {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      opacity: 0.5;
    }
    .refused .why {
      padding-left: calc(16px + var(--space-sm)); /* under the name, past the icon */
      color: var(--muted);
      font-size: var(--text-xs);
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
    .offered {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs) var(--space-sm);
      margin: var(--space-xs) 0;
    }
    .offered p {
      flex-basis: 100%;
      margin: 0;
      overflow-wrap: anywhere;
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
  /**
   * Whether an admin has yet to approve the user's account, before which they are given no campaign, and delete none of
   * those they own from before.
   */
  readonly awaitingApproval = input(false);
  /** Rename campaign... was chosen on a row: the page asks for the new name. */
  readonly rename = output<SessionInfo>();
  /** Delete campaign... was chosen on a row: the page asks to confirm it. */
  readonly delete = output<SessionInfo>();
  /** Leave campaign... was chosen on a row: the page asks to confirm it. */
  readonly leave = output<SessionInfo>();
  /** Accept... was chosen on a campaign offered to the user: the page asks to confirm it. */
  readonly accept = output<SessionInfo>();
  /** No thanks was chosen on one. */
  readonly decline = output<SessionInfo>();
  /** A campaign is to be archived, or moved back. */
  readonly archive = output<ArchiveGame>();
  /** The user's deleted campaigns, which can still be restored. */
  readonly trash = input<readonly TrashedCampaign[]>([]);
  readonly restore = output<TrashedCampaign>();
  /** Delete for good... was chosen in the trash: the page asks to confirm it. */
  readonly deleteForGood = output<TrashedCampaign>();

  /** The campaigns not archived, and those that are, each in the order they came in. */
  protected readonly current = computed(() => this.logins().filter((l) => !l.archived));
  protected readonly archived = computed(() => this.logins().filter((l) => l.archived));
  /** How many of the archived have a session planned, so that none is missed. */
  protected readonly archivedPlanned = computed(
    () =>
      this.archived().filter((l) =>
        this.schedules()
          .get(l.participantId)
          ?.sessions.some((session) => !session.canceled),
      ).length,
  );
  /** How many of the archived ones are offered to the user, which their folded rows would hide. */
  protected readonly archivedOffered = computed(
    () => this.archived().filter((l) => l.offered).length,
  );
  private readonly zone = inject(VIEWER_CLOCK).zone;

  protected when(campaign: TrashedCampaign): string {
    return trashedWhen(campaign, this.zone, new Date());
  }

  /** What the "..." button holds for this row. */
  protected moreTitle(login: SessionInfo): string {
    const may = [
      login.mayRename && 'rename',
      login.mayDelete && 'download',
      login.mayArchive && 'archive',
      login.mayLeave && 'leave',
      login.mayDelete && !this.awaitingApproval() && 'delete',
    ].filter((word) => !!word);
    const last = may.pop();
    return `More: ${may.length ? may.join(', ') + ' or ' : ''}${last} the campaign`;
  }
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
