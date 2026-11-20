import { Component, input, output } from '@angular/core';
import { Participant, Token } from '../core/models';

/** A PC given to a player who just joined. */
export interface PcGiven {
  participantId: string;
  tokenId: string;
}

/**
 * GM: a notice at the top of the board for each player who joined the campaign for the first time, with a choice to
 * give them a PC right away: one of the shown map's PCs that nobody controls yet, or a new PC for them (the add form,
 * with them picked under Controlled by). Giving a PC, or ×, puts the notice away.
 */
@Component({
  selector: 'app-join-notices',
  template: `
    @for (p of players(); track p.id) {
      <div class="notice" role="status">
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
          class="small"
          [attr.aria-label]="'Put away the notice about ' + p.displayName"
          title="Put this notice away"
          (click)="dismissed.emit(p.id)"
        >
          ×
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      position: absolute;
      top: var(--space-md);
      left: 50%;
      transform: translateX(-50%);
      z-index: 6;
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .notice {
      display: flex;
      align-items: center;
      gap: var(--space-md);
      padding: var(--space-sm) var(--space-md);
      background: var(--panel);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
      box-shadow: 0 4px 16px #0008;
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
    const value = (event.target as HTMLSelectElement).value;
    if (value === 'new') {
      this.newPcFor.emit(player.id);
    } else if (value) {
      this.pcGiven.emit({ participantId: player.id, tokenId: value });
    }
  }
}
