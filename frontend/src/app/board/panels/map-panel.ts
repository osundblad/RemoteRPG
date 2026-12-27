import { Component, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { BoardGrowth, GridShape, MapInfo, SquareScale, TokenSnap } from '../../core/models';
import { squareProblem as problemOf } from '../../core/distances-file';
import { SquareScaleFields } from '../square-scale-fields';
import { SettingsService } from '../../core/settings.service';
import { BoardActions } from '../../pages/board/board-actions';
import { Anchor, growthForAnchor, changesSize, growthToFit, SQUARE_PX } from '../board-growth';
import { ConfirmDialog } from '../confirm-dialog';
import { ColorPicker } from '../color-picker';
import { SegmentedControl, SegmentOption } from '../../ui/segmented-control';
import { BoardAxis, hexCount, isHexes, squaresForHexes } from '../../core/hexes';
import { HEX_SNAP_CHOICES, SNAP_CHOICES } from '../tool-buttons';
import { checkedOf, numberOf } from '../../ui/dom-events';
import { elevationRangeOf, keepsOnTheGround, MAX_ELEVATION } from '../elevation';
import { formatAmount, lengthText } from '../distances';
import { readNumberField } from '../../core/number-field';
import { sameJson } from '../../core/same-json';
import { MAP_FOLDS_KEY, SheetSection } from './sheet-section';
import { LimitsService } from '../../core/limits';

export { SQUARE_PX } from '../board-growth';
/** Grid opacity slider range in percent; the server accepts the same range. */
export const MIN_OPACITY_PERCENT = 5;

/**
 * GM: the grid, size, scale (with the room above and below the ground) and Dyson hatching of the map being shown, in
 * the Map section, each folded under a line that says how it stands.
 */
@Component({
  selector: 'app-map-panel',
  imports: [ColorPicker, ConfirmDialog, SquareScaleFields, SegmentedControl, SheetSection],
  template: `
    <app-sheet-section
      class="grid"
      [class.off]="!gridOn()"
      role="group"
      aria-label="Grid"
      heading="Grid"
      [summary]="gridSummary()"
      rememberAs="grid"
      [rememberIn]="foldsKey"
      startFolded
    >
      <!-- Before the lines' checkbox, which governs only what follows it: a picture with its own grid wants snapping too. -->
      @if (map()) {
        <div class="field shape">
          <app-segmented-control
            label="Grid shape"
            [options]="shapeChoices"
            [value]="shapeKind()"
            (picked)="pickShape($event)"
          />
          @if (hexes()) {
            <app-segmented-control
              label="Hex orientation"
              fitWords
              [options]="orientationChoices"
              [value]="actions.gridShape()"
              (picked)="actions.setGridShape($event)"
            />
            <p class="shape-note">Pick the one your picture has.</p>
          }
        </div>
        <div class="field placement">
          <span>Token placement</span>
          <app-segmented-control
            label="Token placement"
            [options]="placementChoices()"
            [value]="placementShown()"
            (picked)="setTokenSnap($event)"
          />
          <p class="placement-note">
            Where everybody's tokens land when let go; they move freely while dragged.
          </p>
          @if (hexes() && actions.tokenSnap() === 'FREE') {
            <p class="hint">
              Tokens land anywhere. Pick Grid under Token placement to keep them in the hexes.
            </p>
          }
        </div>
        <label
          class="field check"
          title="Players' tokens stop at walls, closed doors and windows when dragged across them. Your own drags pass, unless you take Move, walls stop in Play."
        >
          <input
            type="checkbox"
            name="walls-stop-tokens"
            [checked]="wallsStop()"
            (change)="actions.setWallsStopTokens(checkedOf($event))"
          />
          Walls stop players' tokens
        </label>
        @if (wallsStop()) {
          <label
            class="field check sub"
            title="A token dragged past a wall takes the shortest way round the walls the player knows; a closed door still stops it."
          >
            <input
              type="checkbox"
              name="walls-route-tokens"
              [checked]="wallsRoute()"
              (change)="actions.setWallsRouteTokens(checkedOf($event))"
            />
            Players' tokens go round walls
          </label>
        }
      }
      <label
        class="field check"
        title="Untick when the picture has its own grid; tokens still snap to it."
      >
        <input
          type="checkbox"
          [checked]="map()?.showGrid ?? true"
          (change)="actions.setGridVisible(checkedOf($event))"
        />
        Show grid lines
      </label>
      <label class="field"
        >Grid opacity: {{ opacityPercent() }}%
        <input
          type="range"
          [min]="minOpacity"
          max="100"
          step="1"
          [value]="opacityPercent()"
          [disabled]="!gridOn()"
          (pointerdown)="draggingOpacity = true"
          (pointerup)="draggingOpacity = false"
          (input)="onOpacity($event)"
          (change)="draggingOpacity = false; onOpacity($event)"
        />
      </label>
      <label class="field"
        >Grid color
        <app-color-picker
          name="gridColor"
          [color]="map()?.gridColor ?? '#ffffff'"
          [swatches]="settings.gridPaletteColors()"
          [disabled]="!gridOn()"
          (colorChange)="actions.setGridColor($event)"
        />
      </label>
    </app-sheet-section>
    <app-sheet-section
      role="group"
      aria-label="Size"
      heading="Size"
      [summary]="sizeSummary()"
      rememberAs="size"
      [rememberIn]="foldsKey"
      startFolded
    >
      <div class="size">
        <label class="field"
          >Width
          <input
            type="number"
            [attr.aria-label]="'Board width in ' + cells()"
            [min]="currentColumns()"
            [max]="maxColumns()"
            step="1"
            [value]="columns()"
            (input)="columns.set(numberOf($event))"
          />
        </label>
        <label class="field"
          >Height
          <input
            type="number"
            [attr.aria-label]="'Board height in ' + cells()"
            [min]="currentRows()"
            [max]="maxRows()"
            step="1"
            [value]="rows()"
            (input)="rows.set(numberOf($event))"
          />
        </label>
      </div>
      <div class="grow">
        <div class="anchor-box">
          <span class="anchor-label" aria-hidden="true">Keep in place</span>
          <div class="anchor" role="group" aria-label="Part of the board that stays in place">
            @for (cell of anchorCells; track cell.label) {
              <button
                type="button"
                class="cell"
                [class.active]="isAnchor(cell)"
                [attr.aria-label]="'Keep ' + cell.label + ' in place'"
                [attr.aria-pressed]="isAnchor(cell)"
                [title]="'Grow away from the ' + cell.label"
                (click)="anchor.set(cell)"
              ></button>
            }
          </div>
        </div>
        <div class="grow-actions">
          <button type="button" [disabled]="!canApply()" (click)="apply()">Set size</button>
          <button type="button" [disabled]="!map()" (click)="fit()">Fit to content...</button>
        </div>
      </div>
      @if (shrinking() || fitMessage()) {
        <p [class.hint]="!shrinking()" [class.problem]="shrinking()">
          @if (shrinking()) {
            Set size can only grow the board; Fit to content also shrinks it.
          } @else {
            {{ fitMessage() }}
          }
        </p>
      }
    </app-sheet-section>
    <app-sheet-section
      class="scale"
      role="group"
      aria-label="Scale"
      heading="Scale"
      [summary]="scaleSummary()"
      rememberAs="scale"
      [rememberIn]="foldsKey"
      startFolded
    >
      <app-square-scale-fields
        label="Map square"
        [hexes]="hexes()"
        [scale]="actions.square()"
        [disabled]="!map()"
        (committed)="setSquare($event)"
      />
      @if (squareProblem()) {
        <p class="problem">{{ squareProblem() }}</p>
      }
      @if (map()?.scale) {
        <button
          type="button"
          class="small"
          title="Measure this map with the campaign's squares again, as set on the Campaign page"
          (click)="resetSquare()"
        >
          Campaign's
        </button>
      } @else {
        <p class="scale-note">
          The campaign's, until you give this map its own: a land, a ship's deck.
        </p>
      }
      <!-- The room above and below the ground: lengths of this map, in its squares or hexes. -->
      <label class="field limit" [title]="highestTitle()">
        <span
          >Highest above the ground ({{ cells() }})
          @if (limitLength(range().highest); as length) {
            <span class="length">· {{ length }}</span>
          }
        </span>
        <input
          type="number"
          name="highestAbove"
          min="0"
          [max]="maxElevation"
          step="1"
          [value]="range().highest"
          [disabled]="!map()"
          (change)="onLimit($event, 'highest')"
        />
      </label>
      <label
        class="field limit"
        title="How far below the ground a PC/NPC may go on this map: under water, down a chasm. Players and the keys stay within it; you may type any height in the editor."
      >
        <span
          >Deepest below the ground ({{ cells() }})
          @if (limitLength(range().deepest); as length) {
            <span class="length">· {{ length }}</span>
          }
        </span>
        <input
          type="number"
          name="deepestBelow"
          min="0"
          [max]="maxElevation"
          step="1"
          [value]="range().deepest"
          [disabled]="!map()"
          (change)="onLimit($event, 'deepest')"
        />
      </label>
      @if (map() && keepsOnTheGround(range())) {
        <p class="ground-note">
          Everybody stays on the ground on this map, until you give it room: fliers, a lake, a
          chasm.
        </p>
      }
    </app-sheet-section>
    <app-sheet-section
      class="hatching"
      [class.off]="!hatchingOn()"
      role="group"
      aria-label="Dyson hatching"
      heading="Dyson hatching"
      [summary]="hatchingOn() ? 'on' : 'off'"
      rememberAs="hatching"
      [rememberIn]="foldsKey"
      startFolded
    >
      <label
        class="field check"
        title="As on Dyson Logos's dungeon maps: a band of short strokes in the rock along the outside of the thin walls that bound a floor. Everybody sees it; the players only along the walls they know."
      >
        <input
          type="checkbox"
          name="hatching"
          [checked]="hatchingOn()"
          (change)="actions.setHatching(checkedOf($event))"
        />
        <!-- What it needs said in the label itself, as without floors or thin walls nothing is hatched. -->
        <span
          >Hatch outside <strong>floored</strong> areas enclosed by
          <strong>thin</strong> walls</span
        >
      </label>
      <label class="field"
        >Hatching color
        <app-color-picker
          name="hatchingColor"
          [color]="map()?.hatchingColor ?? defaultHatchingColor"
          [swatches]="settings.wallPaletteColors()"
          [disabled]="!hatchingOn()"
          (colorChange)="actions.setHatchingColor($event)"
        />
      </label>
      @if (map()?.hatchingColor) {
        <button
          type="button"
          class="small"
          [disabled]="!hatchingOn()"
          title="Hatch in the colors of the walls it lies along again"
          (click)="actions.setHatchingColor(null)"
        >
          Walls' colors
        </button>
      } @else {
        <p class="hatching-note">In the colors of the walls it lies along, until you pick one.</p>
      }
    </app-sheet-section>
    <app-confirm-dialog
      [open]="!!pendingFit()"
      heading="Fit the board to its content?"
      [message]="fitQuestion()"
      confirmLabel="Fit"
      (confirmed)="confirmFit()"
      (canceled)="pendingFit.set(null)"
    />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    /* An option that only counts while the one above it is on, set under it. */
    .sub {
      margin-left: var(--space-lg);
    }
    .size {
      display: flex;
      gap: var(--space-sm);
    }
    .size .field {
      flex: 1;
    }
    /* The squares to keep in place, the buttons below them: side by side they ran out of a narrow sidebar. */
    .grow {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--space-sm);
    }
    /* The grid of squares is not self-explanatory: a caption over it says what picking one does. */
    .anchor-box {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      flex: none;
    }
    .anchor-label {
      font-size: var(--text-xs);
      color: var(--muted);
      white-space: nowrap;
    }
    .anchor {
      display: grid;
      grid-template-columns: repeat(3, 1.3rem);
      grid-template-rows: repeat(3, 1.3rem);
      gap: 2px;
      flex: none;
    }
    .anchor .cell {
      padding: 0;
      min-width: 0;
      border: 1px solid var(--field-border);
      border-radius: var(--radius-sm);
      background: transparent;
    }
    /* The square kept in place: the look of a pressed button, filled to its edge. */
    .anchor .cell.active {
      background: var(--accent-fill);
      border-color: transparent;
    }
    .grow-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
    app-sheet-section {
      --section-gap: var(--space-sm);
    }
    /* The dialogs open over the page: no room of their own between the parts while closed. */
    app-confirm-dialog {
      display: contents;
    }
    .grid.off label:not(.check),
    .hatching.off label:not(.check) {
      opacity: 0.45;
    }
    .shape {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    .hatching-note,
    .shape-note,
    .placement-note,
    .scale-note,
    .ground-note {
      margin: 0;
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .size input,
    .limit input {
      width: 100%;
    }
    .limit .length {
      white-space: nowrap;
    }
    p.problem {
      margin: 0;
    }
  `,
})
export class MapPanel {
  private readonly limits = inject(LimitsService).limits;
  protected readonly settings = inject(SettingsService);
  /** The map being shown. */
  readonly map = input<MapInfo | null>(null);
  /**
   * Changes the map's grid, size (whole squares added on each side; negative numbers, from Fit to content, remove
   * squares), scale and hatching, and reads the area covered by everything on the board.
   */
  protected readonly actions = inject(BoardActions);
  /** Where the Map section remembers its folded parts. */
  protected readonly foldsKey = MAP_FOLDS_KEY;

  /** Which map is shown: unlike the map itself, the same while things on it change. */
  private readonly mapId = computed(() => this.map()?.id);

  /** Why the square typed last was not saved, until another is or the map changes. */
  protected readonly squareProblem = linkedSignal<string | undefined, string | null>({
    source: this.mapId,
    computation: () => null,
  });

  protected readonly gridOn = computed(() => this.map()?.showGrid ?? true);
  protected readonly hatchingOn = computed(() => this.map()?.hatching ?? false);
  /** The color the hatching picker starts from while the hatching is in the walls' colors: black, as Dyson's ink. */
  protected readonly defaultHatchingColor = '#000000';
  protected readonly minOpacity = MIN_OPACITY_PERCENT;
  /** Set while the opacity slider is held, so values echoed back by the server do not move it under the pointer. */
  protected draggingOpacity = false;
  protected readonly opacityPercent = signal(50);
  private readonly serverOpacity = computed(() =>
    Math.round((this.map()?.gridOpacity ?? 0.5) * 100),
  );

  /** The most squares the board has across, and down. */
  protected readonly max = computed(() => this.limits().mapSquares);
  protected readonly anchorCells: readonly AnchorCell[] = ANCHOR_CELLS;
  /** The part of the board that stays in place when it grows; the center by default, so it grows on all sides. */
  protected readonly anchor = signal<AnchorCell>(ANCHOR_CELLS[4]);
  /**
   * Fit to content as worked out, waiting for the GM to confirm it: the squares to add (negative: take away) on each
   * side. Forgotten with another map.
   */
  protected readonly pendingFit = linkedSignal<MapInfo | null, BoardGrowth | null>({
    source: () => this.map(),
    computation: () => null,
  });
  /** What confirming Fit to content does to the board, in words. */
  protected readonly fitQuestion = computed(() => {
    const growth = this.pendingFit();
    const m = this.map();
    if (!growth || !m) {
      return '';
    }
    const width = (squaresOf(m.worldWidth) + growth.left + growth.right) * SQUARE_PX;
    const height = (squaresOf(m.worldHeight) + growth.top + growth.bottom) * SQUARE_PX;
    const parts = [
      `The board becomes ${this.cellsOf(width, 'across')} by ${this.cellsOf(height, 'down')} ` +
        `${this.cells()} (now ${this.cellsOf(m.worldWidth, 'across')} by ` +
        `${this.cellsOf(m.worldHeight, 'down')}), around the PCs/NPCs, objects, walls, floors, drawings and notes on it.`,
    ];
    if (m.mapImageId) {
      parts.push(
        "The map's picture is cut off at the new edges: it stays, and Set size shows more of it again.",
      );
    }
    const shrinks = growth.left < 0 || growth.top < 0 || growth.right < 0 || growth.bottom < 0;
    if (shrinks && m.fogEnabled) {
      parts.push('What the PCs explored on the squares taken away is forgotten.');
    }
    return parts.join(' ');
  });
  /** Shown after Fit to content when there was nothing to do; cleared by the next change to the map. */
  protected readonly fitMessage = linkedSignal<MapInfo | null, string | null>({
    source: () => this.map(),
    computation: () => null,
  });

  // The inputs show the map's size and can be edited; a new size from the server (or another map) replaces them.

  /** What the board is counted in: squares, or on a hex map the hexes it shows (one cut off counting). */
  protected readonly cells = computed(() => (this.hexes() ? 'hexes' : 'squares'));
  protected readonly highestTitle = computed(
    () =>
      `The most a PC/NPC's Above the ground may be on this map: where its feet are, so a cave 3 ${this.cells()} high ` +
      'is 2. Players and the keys stay within it; you may type any height in the editor.',
  );
  /** How many squares or hexes a board this many pixels long shows along an axis. */
  private cellsOf(pixels: number | undefined, axis: BoardAxis): number {
    const shape = this.actions.gridShape();
    return isHexes(shape) && pixels !== undefined
      ? hexCount(shape, pixels, axis)
      : squaresOf(pixels);
  }
  /** How many squares long a board must be along an axis to show this many squares or hexes. */
  private squaresFor(cells: number, axis: BoardAxis): number {
    const shape = this.actions.gridShape();
    return isHexes(shape) ? squaresForHexes(shape, cells, axis) : cells;
  }
  /** The most squares or hexes the board may have along an axis. */
  protected readonly maxColumns = computed(() => this.cellsOf(this.max() * SQUARE_PX, 'across'));
  protected readonly maxRows = computed(() => this.cellsOf(this.max() * SQUARE_PX, 'down'));
  protected readonly currentColumns = computed(() =>
    this.cellsOf(this.map()?.worldWidth, 'across'),
  );
  protected readonly currentRows = computed(() => this.cellsOf(this.map()?.worldHeight, 'down'));
  protected readonly columns = linkedSignal(() => this.currentColumns());
  protected readonly rows = linkedSignal(() => this.currentRows());
  protected readonly shrinking = computed(
    () => this.columns() < this.currentColumns() || this.rows() < this.currentRows(),
  );

  /** Walls stop the players' tokens on the map. */
  protected readonly wallsStop = computed(() => !!this.map()?.wallsStopTokens);

  /** The players' tokens go round the walls that stop them (missing: yes). */
  protected readonly wallsRoute = computed(() => this.map()?.wallsRouteTokens !== false);

  /**
   * The grid folded: "Squares · snap to grid · walls stop players", "Hexes, flat top · free placement · no lines".
   */
  protected readonly gridSummary = computed(() => {
    const shape = this.actions.gridShape();
    const kind = !isHexes(shape)
      ? 'Squares'
      : shape === 'HEX_POINTY'
        ? 'Hexes, pointy top'
        : 'Hexes, flat top';
    const parts = [kind, PLACEMENT_WORDS[this.placementShown()]];
    return [
      ...parts,
      ...(this.wallsStop() ? ['walls stop players'] : []),
      ...(this.gridOn() ? [] : ['no lines']),
    ].join(' · ');
  });
  /** The size folded: "44 × 18 squares". */
  protected readonly sizeSummary = computed(() =>
    this.map() ? `${this.currentColumns()} × ${this.currentRows()} ${this.cells()}` : null,
  );
  /** The scale folded: a square's (or hex's) length and the room above and below, "1.5 m · up 4, down 10". */
  protected readonly scaleSummary = computed(() => {
    const square = this.actions.square();
    const unit = square.unit.trim();
    const length = unit ? `${formatAmount(square.size)} ${unit}` : null;
    const { highest, deepest } = this.range();
    const room = keepsOnTheGround(this.range())
      ? 'on the ground'
      : [...(highest ? [`up ${highest}`] : []), ...(deepest ? [`down ${deepest}`] : [])].join(', ');
    return [...(length ? [length] : []), room].join(' · ');
  });

  constructor() {
    effect(() => {
      const fromServer = this.serverOpacity();
      if (!this.draggingOpacity) {
        this.opacityPercent.set(fromServer);
      }
    });
  }

  protected readonly canApply = computed(() => {
    const columns = this.columns();
    const rows = this.rows();
    return (
      this.map() !== null &&
      valid(columns, this.maxColumns()) &&
      valid(rows, this.maxRows()) &&
      !this.shrinking() &&
      (columns !== this.currentColumns() || rows !== this.currentRows())
    );
  });

  protected isAnchor(cell: AnchorCell): boolean {
    const anchor = this.anchor();
    return anchor.column === cell.column && anchor.row === cell.row;
  }

  protected onOpacity(event: Event): void {
    const percent = numberOf(event);
    if (Number.isFinite(percent) && percent !== this.opacityPercent()) {
      this.opacityPercent.set(percent);
      this.actions.setGridOpacity(percent / 100);
    }
  }

  protected readonly checkedOf = checkedOf;
  protected readonly numberOf = numberOf;

  /** Gives the map its own square, as typed; one the server would refuse is not sent, and the panel says why. */
  protected setSquare(scale: SquareScale): void {
    const problem = problemOf(scale);
    this.squareProblem.set(problem);
    if (!problem) {
      this.actions.setScale({ size: scale.size, unit: scale.unit.trim() });
    }
  }

  /** Whether the map's grid is hexes. */
  protected readonly hexes = computed(() => isHexes(this.actions.gridShape()));

  /** The kind of grid picked, squares or hexes, whichever way the hexes lie. */
  protected readonly shapeKind = computed<'SQUARES' | 'HEXES'>(() =>
    this.hexes() ? 'HEXES' : 'SQUARES',
  );

  protected readonly shapeChoices: readonly SegmentOption<'SQUARES' | 'HEXES'>[] = [
    {
      value: 'SQUARES',
      label: 'Squares',
      text: 'Squares',
      title: 'Squares: a grid of squares, as on most battle maps',
    },
    {
      value: 'HEXES',
      label: 'Hexes',
      text: 'Hexes',
      title:
        'Hexes: a grid of hexes, as on overland and many printed maps; tokens land in them, and the ruler and the templates count them',
    },
  ];

  protected readonly orientationChoices: readonly SegmentOption<GridShape>[] = [
    {
      value: 'HEX_FLAT',
      label: 'Flat top',
      text: 'Flat top',
      icon: 'hex-flat',
      title: 'Flat top: hexes in columns, a flat side at the top, as on most overland maps',
    },
    {
      value: 'HEX_POINTY',
      label: 'Pointy top',
      text: 'Pointy top',
      icon: 'hex-pointy',
      title: 'Pointy top: hexes in rows, a corner at the top',
    },
  ];

  /** Where tokens may land, in the words of the map's grid: on hexes there is no Half. */
  protected readonly placementChoices = computed(() =>
    this.hexes() ? HEX_SNAP_CHOICES : SNAP_CHOICES,
  );

  /** The placement shown: on hexes a map on Half lands tokens as on Grid, so it shows as Grid. */
  protected readonly placementShown = computed(() =>
    this.hexes() && this.actions.tokenSnap() === 'HALF' ? 'GRID' : this.actions.tokenSnap(),
  );

  /** Makes the grid squares, or hexes (with a flat top until the GM picks the other). */
  protected pickShape(kind: 'SQUARES' | 'HEXES'): void {
    if (kind === 'SQUARES') {
      this.actions.setGridShape('SQUARES');
    } else if (!this.hexes()) {
      this.actions.setGridShape('HEX_FLAT');
    }
  }

  protected readonly maxElevation = MAX_ELEVATION;
  protected readonly keepsOnTheGround = keepsOnTheGround;
  /** How far above and below the ground the map lets its PCs/NPCs go. */
  protected readonly range = computed(() => elevationRangeOf(this.map()), { equal: sameJson });

  /** A limit's length in the map's unit, "9 m"; none for 0 or a map without a unit. */
  protected limitLength(squares: number): string | null {
    return squares ? lengthText(squares, this.actions.square()) : null;
  }

  /**
   * Gives the map as much room above or below the ground as typed, in whole squares, sending that limit alone (the
   * other may be on its way): a minus typed below counts as the depth it means, and a cleared field puts it back.
   */
  protected onLimit(event: Event, which: 'highest' | 'deepest'): void {
    const field = event.target as HTMLInputElement;
    field.value = field.value.trim().replace(/^-/, '');
    const range = this.range();
    const squares = readNumberField(field, {
      current: range[which],
      min: 0,
      max: MAX_ELEVATION,
      decimals: 0,
    });
    if (squares !== null) {
      this.actions.setElevationLimits(
        which === 'highest' ? { highestAbove: squares } : { deepestBelow: squares },
      );
    }
  }

  /** Sets where everybody's tokens land on this map; picking the placement in force sends nothing. */
  protected setTokenSnap(tokenSnap: TokenSnap): void {
    if (tokenSnap !== this.actions.tokenSnap()) {
      this.actions.setTokenSnap(tokenSnap);
    }
  }

  /** Measures the map with the campaign's squares again. */
  protected resetSquare(): void {
    this.squareProblem.set(null);
    this.actions.setScale(null);
  }

  protected apply(): void {
    if (this.canApply()) {
      this.fitMessage.set(null);
      const map = this.map();
      this.actions.growMap(
        growthForAnchor(
          this.squaresFor(this.columns(), 'across') - squaresOf(map?.worldWidth),
          this.squaresFor(this.rows(), 'down') - squaresOf(map?.worldHeight),
          this.anchor(),
        ),
      );
    }
  }

  /**
   * Fits the board to what is placed on the map (not its picture, which the new edges cut off): grows it on whichever
   * sides something sticks out and removes empty edge rows and columns, once the GM confirms it.
   */
  protected fit(): void {
    const m = this.map();
    if (!m) {
      return;
    }
    const content = this.actions.contentBounds();
    if (!content) {
      this.fitMessage.set(
        'There is nothing on the board to fit it to (its picture does not count).',
      );
      return;
    }
    const growth = growthToFit(m, content);
    if (!changesSize(growth)) {
      this.fitMessage.set('The board already fits the content.');
      return;
    }
    const columns = squaresOf(m.worldWidth) + growth.left + growth.right;
    const rows = squaresOf(m.worldHeight) + growth.top + growth.bottom;
    const max = this.max();
    if (columns > max || rows > max) {
      this.fitMessage.set(`The content does not fit on ${max} by ${max} squares.`);
      return;
    }
    this.fitMessage.set(null);
    this.pendingFit.set(growth);
  }

  /** The GM confirmed Fit to content: the board takes its new size. */
  protected confirmFit(): void {
    const growth = this.pendingFit();
    this.pendingFit.set(null);
    if (growth) {
      this.actions.growMap(growth);
    }
  }
}

/** Where tokens land, in the words of a folded Grid. */
const PLACEMENT_WORDS: Record<TokenSnap, string> = {
  FREE: 'free placement',
  HALF: 'half squares',
  GRID: 'snap to grid',
};

interface AnchorCell extends Anchor {
  label: string;
}

const ANCHOR_CELLS: readonly AnchorCell[] = [
  { column: 0, row: 0, label: 'top left' },
  { column: 1, row: 0, label: 'top' },
  { column: 2, row: 0, label: 'top right' },
  { column: 0, row: 1, label: 'left' },
  { column: 1, row: 1, label: 'center' },
  { column: 2, row: 1, label: 'right' },
  { column: 0, row: 2, label: 'bottom left' },
  { column: 1, row: 2, label: 'bottom' },
  { column: 2, row: 2, label: 'bottom right' },
];

function squaresOf(pixels: number | undefined): number {
  return pixels === undefined ? 0 : Math.round(pixels / SQUARE_PX);
}

/** Whether a typed number of squares or hexes is whole and at most {@code max}. */
function valid(cells: number, max: number): boolean {
  return Number.isInteger(cells) && cells <= max;
}
