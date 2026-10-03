import { Component, input, output } from '@angular/core';
import { SessionSettings } from '../../core/models';

/** Game master options. Emits the complete new settings whenever one checkbox changes. */
@Component({
  selector: 'app-rules-panel',
  template: `
    <label class="field check">
      <input
        type="checkbox"
        [checked]="settings().playersMoveAnyPc"
        (change)="change({ playersMoveAnyPc: checked($event) })"
      />
      Players can move all PC tokens
    </label>
    <label class="field check">
      <input
        type="checkbox"
        [checked]="settings().playersAddTokens"
        (change)="change({ playersAddTokens: checked($event) })"
      />
      Players can add tokens
    </label>
    <p class="hint">
      Tokens added by players are PC tokens, assigned to the player who added them.
    </p>
    <label class="field check">
      <input
        type="checkbox"
        [checked]="settings().playersDraw"
        (change)="change({ playersDraw: checked($event) })"
      />
      Players can draw
    </label>

    <label class="field check">
      <input
        type="checkbox"
        [checked]="settings().fogEnabled"
        (change)="change({ fogEnabled: checked($event) })"
      />
      Fog of war
    </label>
    <label class="field check">
      <input
        type="checkbox"
        [checked]="settings().autoRecalculateFog"
        [disabled]="!settings().fogEnabled"
        (change)="change({ autoRecalculateFog: checked($event) })"
      />
      Auto update fog
    </label>
    <p class="hint">
      Players only get what their PCs have seen. Without auto recalculation, moving a PC reveals
      nothing until you press Update fog in the left menu.
    </p>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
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
