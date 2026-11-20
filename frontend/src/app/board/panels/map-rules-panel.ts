import { Component, computed, input, output, signal } from '@angular/core';
import { MapInfo, MAX_VISION_RADIUS, Token } from '../../core/models';
import { ConfirmDialog } from '../confirm-dialog';
import { InfoTip } from '../../ui/info-tip';

/**
 * GM: the options of the shown map in the Map panel: fog of war (with its default vision, the PCs that see nothing
 * and the reset of what the players explored), turns and PC/NPC states.
 * Each map has its own; what applies to the whole campaign is under Rules.
 */
@Component({
  selector: 'app-map-rules-panel',
  imports: [ConfirmDialog, InfoTip],
  template: `
    @let m = map();
    <fieldset>
      <legend>Fog of war</legend>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Fog of war"
          aria-describedby="fog-info"
          [checked]="m.fogEnabled"
          (change)="changeFog({ fogEnabled: checked($event) })"
        />
        <span
          >Enable
          <app-info-tip
            tipId="fog-info"
            label="About fog of war"
            text="Players only see what is within the active vision range of their PCs."
            (click)="$event.preventDefault()"
        /></span>
      </label>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Auto Update FoW"
          aria-describedby="auto-fog-info"
          [checked]="m.autoRecalculateFog"
          [disabled]="!m.fogEnabled"
          (change)="changeFog({ autoRecalculateFog: checked($event) })"
        />
        <span
          >Auto update
          <app-info-tip
            tipId="auto-fog-info"
            label="About auto update"
            text="Without auto update, moving a PC reveals nothing until you recalculate the field of vision."
            (click)="$event.preventDefault()"
        /></span>
      </label>
      <label class="field">
        <span
          >Default vision (squares)
          <app-info-tip
            tipId="default-vision-info"
            label="About default vision"
            text="The vision a PC on this map gets when you activate its vision. PCs that already see keep their own."
            (click)="$event.preventDefault()"
        /></span>
        <input
          type="number"
          min="1"
          [max]="maxVision"
          aria-label="Default vision"
          aria-describedby="default-vision-info"
          [value]="m.defaultVisionRadius"
          (change)="changeDefaultVision($event)"
        />
      </label>
      @if (m.fogEnabled) {
        @if (pcsWithoutVision().length) {
          <p class="hint" role="status">
            {{ blindNames() }} {{ pcsWithoutVision().length === 1 ? 'sees' : 'see' }} nothing:
            vision is off.
          </p>
          <button type="button" class="small" (click)="activateVision.emit(blindIds())">
            Activate all ({{ m.defaultVisionRadius }} squares)
          </button>
        }
        <button
          type="button"
          class="small"
          title="Forget everything the players have explored. With Auto update they keep what the PCs can see right now; without it they see nothing until you press Update FoW"
          (click)="confirmingReset.set(true)"
        >
          Reset explored areas...
        </button>
      }
    </fieldset>
    <app-confirm-dialog
      [open]="confirmingReset()"
      heading="Reset explored areas?"
      message="The players forget everything they have explored on this map. This cannot be undone."
      confirmLabel="Reset"
      (confirmed)="confirmingReset.set(false); resetExploration.emit()"
      (cancelled)="confirmingReset.set(false)"
    />
    <fieldset>
      <legend>Turns</legend>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Track turns"
          aria-describedby="turns-info"
          [checked]="m.turnsEnabled"
          (change)="turnsEnabledChange.emit(checked($event))"
        />
        <span
          >Track turns
          <app-info-tip
            tipId="turns-info"
            label="About turns"
            text="Counts the turns on this map and marks the PCs and NPCs that have acted. New turn clears the marks. Turning it on starts at Turn 1."
            (click)="$event.preventDefault()"
        /></span>
      </label>
    </fieldset>
    <fieldset>
      <legend>States</legend>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Track states"
          aria-describedby="states-rule-info"
          [checked]="m.statesEnabled"
          (change)="statesEnabledChange.emit(checked($event))"
        />
        <span
          >Track states
          <app-info-tip
            tipId="states-rule-info"
            label="About states"
            text="Shows the PCs' and NPCs' states (stunned, prone, ...) on this map. Shift+click a PC or NPC to set them. The list of states is edited on the Campaign page."
            (click)="$event.preventDefault()"
        /></span>
      </label>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Turns left for the GM only"
          aria-describedby="state-turns-info"
          [checked]="m.stateTurnsGmOnly"
          [disabled]="!m.statesEnabled"
          (change)="stateTurnsGmOnlyChange.emit(checked($event))"
        />
        <span
          >Turns left for the GM only
          <app-info-tip
            tipId="state-turns-info"
            label="About turns left"
            text="The players see which states their PCs and NPCs are in, but not how many turns they have left."
            (click)="$event.preventDefault()"
        /></span>
      </label>
    </fieldset>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }

    fieldset > .hint {
      margin: 0;
    }

    fieldset > button {
      align-self: flex-start;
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
export class MapRulesPanel {
  /** The shown map's PCs whose vision is off, who see nothing while fog of war is on. */
  readonly pcsWithoutVision = input<readonly Token[]>([]);
  /** Activate the vision (the map's default) of these PCs. */
  readonly activateVision = output<string[]>();
  /** Forget what the players have explored on the map (asked first). */
  readonly resetExploration = output<void>();
  protected readonly confirmingReset = signal(false);
  /** "Ada", "Ada and Bo", "Ada, Bo and Cy". */
  protected readonly blindNames = computed(() => {
    const names = this.pcsWithoutVision().map((t) => t.label);
    return names.length < 2
      ? names.join('')
      : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  });
  protected readonly blindIds = computed(() => this.pcsWithoutVision().map((t) => t.id));

  /** The map being shown, whose options these are. */
  readonly map = input.required<MapInfo>();
  readonly fogSettingsChange = output<{ fogEnabled: boolean; autoRecalculateFog: boolean }>();
  /** The vision, in squares, PCs on the shown map get when their vision is activated. */
  readonly defaultVisionChange = output<number>();
  /** Turns turn tracking on the shown map on or off. */
  readonly turnsEnabledChange = output<boolean>();
  /** Turns the PC/NPC states on the shown map on or off. */
  readonly statesEnabledChange = output<boolean>();
  /** Whether the turns left on states are shown to the GM only, on the shown map. */
  readonly stateTurnsGmOnlyChange = output<boolean>();

  protected readonly maxVision = MAX_VISION_RADIUS;

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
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

  /** Sends a whole number of squares within range; anything else puts the map's current value back in the field. */
  protected changeDefaultVision(event: Event): void {
    const map = this.map();
    const field = event.target as HTMLInputElement;
    const value = Number(field.value);
    if (!map) {
      return;
    }
    if (field.value === '' || !Number.isFinite(value)) {
      field.value = String(map.defaultVisionRadius);
      return;
    }
    const radius = Math.max(1, Math.min(MAX_VISION_RADIUS, Math.round(value)));
    field.value = String(radius);
    if (radius !== map.defaultVisionRadius) {
      this.defaultVisionChange.emit(radius);
    }
  }
}
