import { Component, input, output } from '@angular/core';
import { Participant, Token } from '../core/models';
import { Icon } from '../ui/icon';
import { AdminMark } from './admin-mark';
import { valueOf } from '../ui/dom-events';

/** A PC given to a player who just joined. */
export interface PcGiven {
  participantId: string;
  tokenId: string;
}

/**
 * GM: a notice at the top of the board for each player who joined the campaign for the first time, with a choice to
 * give them a PC right away: one of the shown map's PCs that nobody controls yet, or a new PC for them (the add form,
 * with them picked under Controlled by). Giving a PC, or its close button, puts the notice away. A player who is an admin
 * of the server has the shield by their name, and the notice says so.
 */
@Component({
  selector: 'app-join-notices',
  imports: [Icon, AdminMark],
  template: `
    @for (p of players(); track p.id) {
      <div class="board-notice floating" role="status">
        <span
          ><strong>{{ p.displayName }}</strong>
          @if (p.admin) {
            <app-admin-mark />
          }
          joined.
          @if (p.admin) {
            They are an admin of this server.
          }
        </span>
        <select [attr.aria-label]="'Give ' + p.displayName + ' a PC'" (change)="pick(p, $event)">
          <option value="" selected disabled>Give a PC...</option>
          @for (t of freePcs(); track t.id) {
            <option [value]="t.id">{{ t.label }}</option>
          }
          <option value="new">New PC for {{ p.displayName }}</option>
        </select>
        <button
          type="button"
          class="icon"
          [attr.aria-label]="'Put away the notice about ' + p.displayName"
          title="Put this notice away"
          (click)="dismissed.emit(p.id)"
        >
          <app-icon name="close" [size]="16" />
        </button>
      </div>
    }
  `,
  styles: `
    /* Placed by the page, at the top of the board under any message that something went wrong. */
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    select {
      padding-block: var(--space-xs);
    }
  `,
})
export class JoinNotices {
  /** The players who joined for the first time, oldest first. */
  readonly players = input.required<readonly Participant[]>();
  /** The shown map's PCs that nobody controls yet. */
  readonly freePcs = input.required<readonly Token[]>();
  readonly pcGiven = output<PcGiven>();
  /** A new PC is to be made for this player. */
  readonly newPcFor = output<string>();
  readonly dismissed = output<string>();

  protected pick(player: Participant, event: Event): void {
    const value = valueOf(event);
    if (value === 'new') {
      this.newPcFor.emit(player.id);
    } else if (value) {
      this.pcGiven.emit({ participantId: player.id, tokenId: value });
    }
  }
}
