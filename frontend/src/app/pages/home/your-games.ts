import { Component, input, output } from '@angular/core';
import { loginPictureUrl } from '../../core/auth-api.service';
import { SessionInfo } from '../../core/models';
import { Icon } from '../../ui/icon';
import { RetryingPicture } from '../../ui/retrying-picture';

/** How large a campaign's picture is asked for, in pixels on its shorter side: sharp on a high-density screen. */
export const GAME_PICTURE_SIZE = 128;

/** Entering one of the games, as a player when a GM asks to. */
export interface EnterGame {
  login: SessionInfo;
  asPlayer: boolean;
}

/**
 * The games this browser is in, and the signed-in user's from other devices, for entering one in this tab: each with
 * the campaign's picture (or a die where it has none), its name and its game master. A GM may also enter as a player,
 * with only a player's rights. With none, it says how to join one.
 */
@Component({
  selector: 'app-your-games',
  imports: [Icon, RetryingPicture],
  template: `
    <div class="heading">
      <app-icon name="dice" [size]="28" />
      <h2 id="your-games-heading">Your games</h2>
    </div>
    <p class="lead">Games you have previously joined.</p>
    @if (logins().length) {
      <ul>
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
            <span class="who">
              <strong class="name">{{ login.sessionName }}</strong>
              <span class="gm">{{ gameMasterLine(login) }}</span>
            </span>
            <span class="actions">
              <button
                type="button"
                class="primary enter"
                [attr.aria-label]="'Enter ' + login.sessionName + ' as ' + login.displayName"
                (click)="enter.emit({ login, asPlayer: false })"
              >
                Enter game <app-icon name="chevron-right" [size]="18" />
              </button>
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
    } @else {
      <p class="empty">
        You have not joined any games yet. Enter the invitation code your Game Master sent you
        above.
      </p>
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
      list-style: none;
      margin: var(--space-sm) 0 0;
      padding: 0;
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
    .actions {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: var(--space-xs);
      flex: none;
      padding-right: var(--space-sm);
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
  readonly enter = output<EnterGame>();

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
