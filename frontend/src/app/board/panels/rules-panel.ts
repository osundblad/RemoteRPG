import { Component, input, output } from '@angular/core';
import { SessionSettings } from '../../core/models';
import { InfoTip } from '../../ui/info-tip';

/**
 * GM: the rules of the whole campaign, what the players may do. Emits the complete new settings whenever one checkbox
 * changes. The options of each map (fog of war, turns, states) are in the Map panel (see MapRulesPanel).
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
          (change)="change({ playersMoveAnyPc: checked($event) })"
        />
        Can move all PC tokens
      </label>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Players can add tokens"
          aria-describedby="player-tokens-info"
          [checked]="settings().playersAddTokens"
          (change)="change({ playersAddTokens: checked($event) })"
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
          (change)="change({ playersDraw: checked($event) })"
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
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
      margin: 0.2rem 0 0;
      padding: var(--space-sm) var(--space-sm);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
    }
  `,
})
export class RulesPanel {
  readonly settings = input.required<SessionSettings>();
  readonly settingsChange = output<SessionSettings>();

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected change(update: Partial<SessionSettings>): void {
    this.settingsChange.emit({ ...this.settings(), ...update });
  }
}
