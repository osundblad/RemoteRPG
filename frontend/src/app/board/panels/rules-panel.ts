import { Component, input, output } from '@angular/core';
import { MapInfo, SessionSettings } from '../../core/models';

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

    @if (map(); as m) {
      <label class="field check">
        <input
          type="checkbox"
          [checked]="m.fogEnabled"
          (change)="changeFog({ fogEnabled: checked($event) })"
        />
        Fog of war
      </label>
      <label class="field check">
        <input
          type="checkbox"
          [checked]="m.autoRecalculateFog"
          [disabled]="!m.fogEnabled"
          (change)="changeFog({ autoRecalculateFog: checked($event) })"
        />
        Auto Update FoW
      </label>
      <p class="hint">
        Fog is set per map ({{ m.name }}). Players only get what their PCs have seen. Without auto
        update, moving a PC reveals nothing until you press Update FoW in the left menu.
      </p>
    }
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
  /** The map being shown; the fog options belong to it. */
  readonly map = input<MapInfo | null>(null);
  readonly settingsChange = output<SessionSettings>();
  readonly fogSettingsChange = output<{ fogEnabled: boolean; autoRecalculateFog: boolean }>();

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected change(update: Partial<SessionSettings>): void {
    this.settingsChange.emit({ ...this.settings(), ...update });
  }

  protected changeFog(update: Partial<{ fogEnabled: boolean; autoRecalculateFog: boolean }>): void {
    const map = this.map();
    if (map) {
      this.fogSettingsChange.emit({
        fogEnabled: map.fogEnabled,
        autoRecalculateFog: map.autoRecalculateFog,
        ...update,
      });
    }
  }
}
