import { Component, inject, input } from '@angular/core';
import { SessionSettings } from '../../core/models';
import { BoardActions } from '../../pages/board/board-actions';
import { InfoTip } from '../../ui/info-tip';
import { checkedOf } from '../../ui/dom-events';

/**
 * GM: the rules of the whole campaign, what the players may do. Sends only the rule whose checkbox changes, so the
 * others stay as they are on the server. The options of each map (fog of war, turns, states) are in the Map panel (see MapRulesPanel).
 */
@Component({
  selector: 'app-rules-panel',
  imports: [InfoTip],
  template: `
    <fieldset>
      <legend>Players</legend>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Players can move all PC tokens"
          [checked]="settings().playersMoveAnyPc"
          (change)="change({ playersMoveAnyPc: checkedOf($event) })"
        />
        Can move all PC tokens
      </label>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Players can add tokens"
          aria-describedby="player-tokens-info"
          [checked]="settings().playersAddTokens"
          (change)="change({ playersAddTokens: checkedOf($event) })"
        />
        <span
          >Can add tokens
          <app-info-tip
            tipId="player-tokens-info"
            label="About tokens added by players"
            text="Tokens added by players are PC tokens, assigned to the player who added them."
            (click)="$event.preventDefault()"
        /></span>
      </label>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Players can draw"
          [checked]="settings().playersDraw"
          (change)="change({ playersDraw: checkedOf($event) })"
        />
        Can draw
      </label>
    </fieldset>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }

    fieldset {
      margin-top: 0.2rem;
    }
  `,
})
export class RulesPanel {
  readonly settings = input.required<SessionSettings>();

  private readonly actions = inject(BoardActions);

  protected readonly checkedOf = checkedOf;

  protected change(update: Partial<SessionSettings>): void {
    this.actions.updateSettings(update);
  }
}
