import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
} from '@angular/core';
import { MapInfo, MapLight, MAX_VISION_RADIUS, Token } from '../../core/models';
import { lengthText } from '../distances';
import { readNumberField } from '../../core/number-field';
import { BoardActions } from '../../pages/board/board-actions';
import { isHexes } from '../../core/hexes';
import { ColorPicker } from '../color-picker';
import { namesText } from '../pc-arrival';
import { ConfirmDialog } from '../confirm-dialog';
import { brightness } from '../color';
import { InfoTip } from '../../ui/info-tip';
import { checkedOf } from '../../ui/dom-events';
import { MAP_FOLDS_KEY, SheetSection } from './sheet-section';

/** What a dark map looks like where nothing lights it, until the GM chooses (as the server's default). */
const DEFAULT_AMBIENT_LIGHT = '#1c1e2c';
/** How bright it must be for the PCs to see without lights, in percent, until the GM chooses (the same). */
const DEFAULT_AMBIENT_SIGHT = 25;
/** Pitch dark, a cave, night, moonlight, dusk and a dim room. */
const AMBIENT_COLORS = ['#000000', '#141414', '#1c1e2c', '#39456b', '#6b5560', '#8c8478'];

/**
 * GM: how the shown map is seen, in the Map section after its background: fog of war (with its default vision, the PCs
 * that see nothing and the reset of what the players explored) and whether it is dark. Each folds, and starts open
 * while it is on, as these are what a GM changes during play. Each map has its own; what players may do in the whole
 * campaign is in the top bar (see PlayerRules).
 */
@Component({
  selector: 'app-map-rules-panel',
  imports: [ColorPicker, ConfirmDialog, InfoTip, SheetSection],
  template: `
    @let m = map();
    <app-sheet-section
      role="group"
      aria-label="Fog of war"
      heading="Fog of war"
      [summary]="fogSummary()"
      rememberAs="fog"
      [rememberIn]="foldsKey"
      [startFolded]="!m.fogEnabled"
      [resetKey]="m.id"
    >
      <!-- Folded or not, as nothing else on the board says why a player sees nothing. -->
      @if (m.fogEnabled && pcsWithoutVision().length) {
        <div sectionLead class="blind">
          <p class="hint" role="status">
            {{ blindNames() }} {{ pcsWithoutVision().length === 1 ? 'sees' : 'see' }} nothing:
            vision is off.
            @if (inCorner()) {
              Drag
              {{
                pcsWithoutVision().length === 1
                  ? blindNames() + ' to the start'
                  : 'them to where they start'
              }}
              first, or the players explore the corner.
            }
          </p>
          <button
            type="button"
            class="small"
            [title]="activateTitle()"
            (click)="actions.activateVision(blindIds())"
          >
            {{ inCorner() ? 'Activate here' : 'Activate all' }} ({{ m.defaultVisionRadius }}
            squares)
          </button>
        </div>
      }
      <!-- On the heading's line, to switch without unfolding: the one fog setting a GM changes in play. -->
      <label sectionActions class="switch">
        <input
          type="checkbox"
          aria-label="Fog of war"
          aria-describedby="fog-info"
          [checked]="m.fogEnabled"
          (change)="changeFog({ fogEnabled: checkedOf($event) })"
        />
        <span
          >On
          <app-info-tip
            tipId="fog-info"
            label="About fog of war"
            text="Players only see what is within the active vision range of their PCs."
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
            text="The fog follows the PCs. Without it, moving a PC reveals nothing until you press Update FoW."
        /></span>
      </label>
      @if (m.fogEnabled && m.autoRecalculateFog) {
        <label class="field check sub">
          <input
            type="checkbox"
            aria-label="Explore along the way"
            aria-describedby="explore-way-info"
            [checked]="m.exploreAlongWay !== false"
            (change)="actions.setExploreAlongWay(checkedOf($event))"
          />
          <span
            >Explore along the way
            <app-info-tip
              tipId="explore-way-info"
              label="About exploring along the way"
              text="Players also explore what a PC passes, such as a room behind an open door. The way is straight from start to end, or by your waypoints. If it goes through a wall or closed door, only where the PC lands is explored."
          /></span>
        </label>
      }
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
        <button
          type="button"
          class="small"
          title="Forget everything the players have explored. With Auto update they keep what the PCs can see right now; without it they see nothing until you press Update FoW"
          (click)="confirmingReset.set(true)"
        >
          Reset explored areas...
        </button>
      }
    </app-sheet-section>
    <app-sheet-section
      role="group"
      aria-label="Light"
      heading="Light"
      rememberAs="light"
      [rememberIn]="foldsKey"
      [startFolded]="!m.dark"
      [resetKey]="m.id"
    >
      <!-- On the heading's line, as night falls during play. -->
      <label sectionActions class="switch">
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
        /></span>
      </label>
      @if (!m.dark) {
        <p class="hint">
          Everything on the map is lit. On a dark map the PCs see by objects that give light, lights
          carried and dark sight.
        </p>
      } @else {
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
          /></span>
        </label>
      }
    </app-sheet-section>
    <app-confirm-dialog
      [open]="confirmingReset()"
      heading="Reset explored areas?"
      message="The players forget everything they have explored on this map. This cannot be undone."
      confirmLabel="Reset"
      (confirmed)="confirmingReset.set(false); actions.resetExploration()"
      (canceled)="confirmingReset.set(false)"
    />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }

    app-sheet-section {
      --section-gap: var(--space-sm);
    }
    /* An option that only counts while the one above it is on, set under it. */
    .sub {
      margin-left: var(--space-lg);
    }
    /* The dialogs open over the page: no room of their own between the parts while closed. */
    app-confirm-dialog {
      display: contents;
    }

    app-sheet-section button,
    .blind button {
      align-self: flex-start;
    }

    /* A part's box on its heading's line, at the end of it: on, or dark. */
    .switch {
      display: flex;
      align-items: center;
      gap: var(--space-2xs);
      margin-left: auto;
      font-size: var(--text-sm);
      cursor: pointer;
    }

    .hint {
      margin: 0;
    }

    /* The PCs who see nothing, under Fog of war's heading whether it is folded or not. */
    .blind {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      margin-bottom: var(--space-xs);
    }

    .blind p {
      margin: 0;
    }
  `,
})
export class MapRulesPanel {
  /** The shown map's PCs whose vision is off, who see nothing while fog of war is on. */
  readonly pcsWithoutVision = input<readonly Token[]>([]);
  /** Changes the map's options, activates the vision of PCs and forgets what was explored (asked first). */
  protected readonly actions = inject(BoardActions);
  /** Where the Map section remembers its folded parts. */
  protected readonly foldsKey = MAP_FOLDS_KEY;
  /** Whether the shown map has hexes, which lengths are counted in. */
  protected readonly hexes = computed(() => isHexes(this.actions.gridShape()));
  protected readonly lengthText = lengthText;
  protected readonly confirmingReset = signal(false);
  /** "Ada", "Ada and Bo", "Ada, Bo and Cy". */
  protected readonly blindNames = computed(() =>
    namesText(this.pcsWithoutVision().map((t) => t.label)),
  );
  /** Whether nobody sees yet and all these PCs wait in the corner, which they would explore from there. */
  protected readonly inCorner = computed(() =>
    this.pcsWithoutVision().every((t) => this.actions.visionPlace(t.id) === 'CORNER'),
  );
  /** Whom Activate all brings to the party from the corner. */
  protected readonly activateTitle = computed(() => {
    const names = this.pcsWithoutVision()
      .filter((t) => this.actions.visionPlace(t.id) === 'PARTY')
      .map((t) => t.label);
    return names.length ? `Brings ${namesText(names)} to the party first` : '';
  });
  protected readonly blindIds = computed(() => this.pcsWithoutVision().map((t) => t.id));

  /** The map being shown, whose options these are. */
  readonly map = input.required<MapInfo>();

  /** Beside fog of war's box on its heading's line: whether it updates by itself. */
  protected readonly fogSummary = computed(() => {
    const map = this.map();
    return map.fogEnabled && map.autoRecalculateFog ? 'auto update' : null;
  });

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

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /**
   * Shows the Fog of war switch to someone sent to it (Getting started's Walls and fog of war): in view and focused, on
   * its heading's line, folded or not.
   */
  revealFog(): void {
    afterNextRender(
      () => {
        const fog = this.host.nativeElement.querySelector<HTMLElement>(
          '[aria-label="Fog of war"][role="group"]',
        );
        fog?.scrollIntoView?.({ block: 'nearest' });
        fog?.querySelector<HTMLInputElement>('input[aria-label="Fog of war"]')?.focus();
      },
      { injector: this.injector },
    );
  }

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
