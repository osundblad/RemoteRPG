import { Component, input, output } from '@angular/core';
import { Participant, Token } from '../core/models';
import { Icon } from '../ui/icon';
import { valueOf } from '../ui/dom-events';

/** A PC given to a player who just joined. */
export interface PcGiven {
  participantId: string;
  tokenId: string;
}

/**
 * GM: a notice at the top of the board for each player who joined the campaign for the first time, with a choice to
 * give them a PC right away: one of the shown map's PCs that nobody controls yet, or a new PC for them (the add form,
 * with them picked under Controlled by). Giving a PC, or its close button, puts the notice away.
 */
@Component({
  selector: 'app-join-notices',
  imports: [Icon],
  template: `
    @for (p of players(); track p.id) {
      <div class="notice floating" role="status">
        <span
          ><strong>{{ p.displayName }}</strong> joined.</span
        >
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
    :host {
      position: absolute;
      top: var(--space-md);
      /* In the middle of the part of the board the panels leave in sight. */
      left: calc(
        var(--cover-left, 0px) + (100% - var(--cover-left, 0px) - var(--cover-right, 0px)) / 2
      );
      transform: translateX(-50%);
      z-index: var(--z-board-notice);
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .notice {
      display: flex;
      align-items: center;
      gap: var(--space-md);
      padding: var(--space-sm) var(--space-md);
      white-space: nowrap;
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
