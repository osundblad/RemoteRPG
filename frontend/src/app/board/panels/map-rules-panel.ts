import { Component, computed, inject, input, signal } from '@angular/core';
import { MapInfo, MapLight, MAX_VISION_RADIUS, Token } from '../../core/models';
import { lengthText } from '../distances';
import { readNumberField } from '../../core/number-field';
import { BoardActions } from '../../pages/board/board-actions';
import { isHexes } from '../../core/hexes';
import { ColorPicker } from '../color-picker';
import { ConfirmDialog } from '../confirm-dialog';
import { brightness } from '../geometry';
import { InfoTip } from '../../ui/info-tip';
import { checkedOf } from '../../ui/dom-events';

/** What a dark map looks like where nothing lights it, until the GM chooses (as the server's default). */
const DEFAULT_AMBIENT_LIGHT = '#1c1e2c';
/** How bright it must be for the PCs to see without lights, in percent, until the GM chooses (the same). */
const DEFAULT_AMBIENT_SIGHT = 25;
/** Pitch dark, a cave, night, moonlight, dusk and a dim room. */
const AMBIENT_COLORS = ['#000000', '#141414', '#1c1e2c', '#39456b', '#6b5560', '#8c8478'];

/**
 * GM: the options of the shown map in the Map panel: fog of war (with its default vision, the PCs that see nothing
 * and the reset of what the players explored), whether it is dark, turns and PC/NPC states.
 * Each map has its own; what players may do in the whole campaign is in the top bar (see PlayerRules).
 */
@Component({
  selector: 'app-map-rules-panel',
  imports: [ColorPicker, ConfirmDialog, InfoTip],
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
          (change)="changeFog({ fogEnabled: checkedOf($event) })"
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
          (change)="changeFog({ autoRecalculateFog: checkedOf($event) })"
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
          >Default vision ({{ hexes() ? 'hexes' : 'squares' }})
          @if (lengthText(m.defaultVisionRadius, actions.square()); as length) {
            <span class="length">· {{ length }}</span>
          }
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
          <button type="button" class="small" (click)="actions.activateVision(blindIds())">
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
      (confirmed)="confirmingReset.set(false); actions.resetExploration()"
      (cancelled)="confirmingReset.set(false)"
    />
    <fieldset>
      <legend>Light</legend>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Dark map"
          aria-describedby="dark-info"
          [checked]="m.dark ?? false"
          (change)="changeLight({ dark: checkedOf($event) })"
        />
        <span
          >Dark
          <app-info-tip
            tipId="dark-info"
            label="About dark maps"
            text="With fog of war, the PCs see only what is lit: by objects that give light, lights carried by PCs and NPCs, and within their own dark sight."
            (click)="$event.preventDefault()"
        /></span>
      </label>
      @if (m.dark) {
        <label class="field" title="What the map looks like where nothing lights it"
          >Ambient light
          <app-color-picker
            name="ambientLight"
            [color]="m.ambientLight ?? defaultAmbient"
            [swatches]="ambientColors"
            (colorChange)="changeLight({ ambientLight: $event })"
          />
        </label>
        <label class="field">
          <span
            >Light to see by (%)
            <app-info-tip
              tipId="see-by-info"
              label="About light to see by"
              text="When the ambient light is at least this bright, the PCs see half their vision without any lights."
              (click)="$event.preventDefault()"
          /></span>
          <input
            type="number"
            name="ambientSight"
            aria-label="Light to see by"
            aria-describedby="see-by-info"
            min="0"
            max="100"
            step="5"
            [value]="ambientSight()"
            (change)="onAmbientSight($event)"
          />
        </label>
        <p class="hint">{{ ambientText() }}</p>
        <label class="field check">
          <input
            type="checkbox"
            aria-label="Picture already lit"
            aria-describedby="baked-info"
            [checked]="m.bakedLighting ?? false"
            (change)="changeLight({ bakedLighting: checkedOf($event) })"
          />
          <span
            >Picture already lit
            <app-info-tip
              tipId="baked-info"
              label="About pictures already lit"
              text="The picture has its light and shadow painted in: none is drawn over it. Light still decides what the PCs see."
              (click)="$event.preventDefault()"
          /></span>
        </label>
      }
    </fieldset>
    <fieldset>
      <legend>Turns</legend>
      <label class="field check">
        <input
          type="checkbox"
          aria-label="Track turns"
          aria-describedby="turns-info"
          [checked]="m.turnsEnabled"
          (change)="actions.setTurnsEnabled(checkedOf($event))"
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
          (change)="actions.setStatesEnabled(checkedOf($event))"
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
          (change)="actions.setStateTurnsGmOnly(checkedOf($event))"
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

    fieldset {
      margin-top: 0.2rem;
    }

    fieldset > button {
      align-self: flex-start;
    }
  `,
})
export class MapRulesPanel {
  /** The shown map's PCs whose vision is off, who see nothing while fog of war is on. */
  readonly pcsWithoutVision = input<readonly Token[]>([]);
  /** Changes the map's options, activates the vision of PCs and forgets what was explored (asked first). */
  protected readonly actions = inject(BoardActions);
  /** Whether the shown map has hexes, which lengths are counted in. */
  protected readonly hexes = computed(() => isHexes(this.actions.gridShape()));
  protected readonly lengthText = lengthText;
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

  protected readonly maxVision = MAX_VISION_RADIUS;
  protected readonly defaultAmbient = DEFAULT_AMBIENT_LIGHT;
  protected readonly ambientColors = AMBIENT_COLORS;

  protected readonly ambientSight = computed(
    () => this.map().ambientSight ?? DEFAULT_AMBIENT_SIGHT,
  );
  /** How bright the ambient light is, and what the PCs see by it. */
  protected readonly ambientText = computed(() => {
    const percent = Math.round(100 * brightness(this.map().ambientLight ?? DEFAULT_AMBIENT_LIGHT));
    const sees = percent >= this.ambientSight() ? 'half their vision' : 'only by dark sight';
    return `The ambient light is ${percent}%: without lights the PCs see ${sees}.`;
  });

  protected changeLight(update: Partial<MapLight>): void {
    const map = this.map();
    this.actions.setMapLight({
      dark: map.dark ?? false,
      ambientLight: map.ambientLight ?? DEFAULT_AMBIENT_LIGHT,
      ambientSight: this.ambientSight(),
      bakedLighting: map.bakedLighting ?? false,
      ...update,
    });
  }

  protected onAmbientSight(event: Event): void {
    const ambientSight = readNumberField(event.target as HTMLInputElement, {
      current: this.ambientSight(),
      min: 0,
      max: 100,
      decimals: 0,
    });
    if (ambientSight !== null) {
      this.changeLight({ ambientSight });
    }
  }

  protected readonly checkedOf = checkedOf;

  protected changeFog(update: Partial<{ fogEnabled: boolean; autoRecalculateFog: boolean }>): void {
    const map = this.map();
    if (map) {
      const fog = {
        fogEnabled: map.fogEnabled,
        autoRecalculateFog: map.autoRecalculateFog,
        ...update,
      };
      this.actions.updateFogSettings(fog.fogEnabled, fog.autoRecalculateFog);
    }
  }

  /**
   * Sends the default vision typed, rounded to whole squares within 1 to the most there is. A cleared field (or one
   * that is not a number) puts the map's current value back.
   */
  protected changeDefaultVision(event: Event): void {
    const map = this.map();
    if (!map) {
      return;
    }
    const radius = readNumberField(event.target as HTMLInputElement, {
      current: map.defaultVisionRadius,
      min: 1,
      max: MAX_VISION_RADIUS,
      decimals: 0,
    });
    if (radius !== null) {
      this.actions.setDefaultVision(radius);
    }
  }
}
