import { FileButton } from '../../ui/file-button';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  signal,
  untracked,
} from '@angular/core';
import {
  BoardGrowth,
  GridShape,
  MapInfo,
  MapState,
  SquareScale,
  TokenSnap,
  VttImported,
  VttImportOptions,
} from '../../core/models';
import { squareProblem as problemOf } from '../../core/distances-file';
import { SquareScaleFields } from '../square-scale-fields';
import { SettingsService } from '../../core/settings.service';
import { Router } from '@angular/router';
import { BackgroundDesigns } from '../../core/background-designs.service';
import { BoardActions } from '../../pages/board/board-actions';
import { Anchor, growthForAnchor, changesSize, growthToFit, SQUARE_PX } from '../board-growth';
import { ConfirmDialog } from '../confirm-dialog';
import { ColorPicker } from '../color-picker';
import { isOnlyLight, isOnlyObstacle } from '../object-alpha';
import { ImageColorSelector } from '../image-color-selector';
import { VttImportDialog } from '../vtt-import-dialog';
import { NoticeService } from '../../ui/notices';
import { Icon } from '../../ui/icon';
import { SegmentedControl, SegmentOption } from '../../ui/segmented-control';
import { BoardAxis, gridPitch, hexCount, isHexes, squaresForHexes } from '../../core/hexes';
import { HEX_SNAP_CHOICES, SNAP_CHOICES } from '../tool-buttons';
import { checkedOf, numberOf } from '../../ui/dom-events';
import { elevationRangeOf, keepsOnTheGround, MAX_ELEVATION } from '../elevation';
import { lengthText } from '../distances';
import { readNumberField } from '../../core/number-field';
import { sameJson } from '../../core/same-json';
import { MAX_IMAGE_OFFSET, MAX_SCALE_PERCENT, MIN_SCALE_PERCENT } from '../line-up';

export { SQUARE_PX } from '../board-growth';
export const MAX_SQUARES = 200;
/** Grid opacity slider range in percent; the server accepts the same range. */
export const MIN_OPACITY_PERCENT = 5;

/** The background picture and the size (in squares) of the map being shown. */
@Component({
  selector: 'app-map-panel',
  imports: [
    FileButton,
    ColorPicker,
    Icon,
    ImageColorSelector,
    VttImportDialog,
    ConfirmDialog,
    SquareScaleFields,
    SegmentedControl,
  ],
  template: `
    <fieldset>
      <legend>Background</legend>
      <app-image-color-selector
        imageType="BACKGROUND"
        titleOnlyWithImage
        colorLabel="Background color"
        colorName="backgroundColor"
        colorTitle="The color of the board wherever the image does not cover it"
        [loadImages]="actions.loadBackgrounds"
        [imageUrl]="actions.imageUrl"
        [currentImageId]="map()?.mapImageId ?? null"
        [resetKey]="map()?.id ?? null"
        [clearable]="!!map()?.mapImageId"
        [color]="map()?.backgroundColor ?? '#2b2d36'"
        (fileChosen)="actions.uploadMap($event)"
        (imageChosen)="actions.chooseBackground($event.id)"
        (cleared)="actions.clearBackground()"
        (colorChange)="actions.setBackgroundColor($event)"
      />
      <button
        type="button"
        title="Make a seamless background of grass, stone, water and more, the size of the board, on a page of its own"
        [disabled]="!map()"
        (click)="openGenerator()"
      >
        {{ map() && designs.has(map()!.id) ? 'Edit background...' : 'Generate background...' }}
      </button>
      <button
        type="button"
        appFileButton
        accept=".dd2vtt,.df2vtt,.uvtt,.zip,application/zip"
        fileInputName="vttFile"
        title="A map from Dungeondraft or another map maker in the Universal VTT format (.dd2vtt, .df2vtt, .uvtt, or a zip with one): its picture, size, walls, doors, windows and lights"
        [disabled]="!map() || importing()"
        (picked)="onVttFile($event)"
      >
        {{ importing() ? 'Importing...' : 'Import dd2vtt...' }}
      </button>
      @if (toImport(); as chosen) {
        <app-vtt-import-dialog
          [fileName]="chosen.file.name"
          [hasPicture]="!!map()?.mapImageId"
          [hexes]="hexes()"
          [hasWalls]="hasWalls()"
          [hasLights]="hasLights()"
          [hasFloors]="!!map()?.floors?.length"
          (confirmed)="importVtt(chosen, $event)"
          (cancelled)="toImport.set(null)"
        />
      }
      <!-- Lining the picture up with the grid: only there once the map has a picture. -->
      @if (map()?.mapImageId) {
        <div class="field">
          <div class="field-head">
            <label for="map-image-scale">Image scale: {{ scalePercent() }}%</label>
            <button
              type="button"
              class="icon"
              aria-label="Reset image scale"
              title="Back to the image's natural size (100%)"
              [disabled]="!map()?.mapImageId || scalePercent() === 100"
              (click)="resetScale()"
            >
              <app-icon name="reset" [size]="14" />
            </button>
          </div>
          <input
            id="map-image-scale"
            type="range"
            [min]="minScale"
            [max]="maxScale"
            step="1"
            [value]="scalePercent()"
            [disabled]="!map()?.mapImageId"
            (pointerdown)="dragging = true"
            (pointerup)="dragging = false"
            (input)="onScale($event)"
            (change)="dragging = false; onScale($event)"
          />
        </div>
        <div class="size">
          <label class="field"
            >Exact scale (%)
            <input
              type="number"
              [min]="minScale"
              [max]="maxScale"
              step="0.01"
              aria-label="Exact image scale"
              [value]="scalePercent()"
              [disabled]="!map()?.mapImageId"
              (focus)="typingScale = true"
              (blur)="typingScale = false; showScale($event)"
              (input)="onExactScale($event)"
            />
          </label>
          <label class="field"
            >{{ hexes() ? 'Hexes' : 'Squares' }}
            <input
              type="number"
              min="0.5"
              [max]="max"
              step="0.5"
              [attr.aria-label]="'Image width in ' + cells()"
              [title]="
                hexes()
                  ? 'How many hexes across the image is, middle to middle; changing it scales the image to match the grid. Line up the grid... fits a picture with hexes of its own.'
                  : 'How many squares wide the image is; changing it scales the image to match the grid'
              "
              [value]="squaresShown()"
              [disabled]="!map()?.mapImageId"
              (focus)="startSquares()"
              (blur)="endSquares($event)"
              (input)="onSquares($event)"
            />
          </label>
        </div>
        @if (calibrateMessage()) {
          <p class="problem">{{ calibrateMessage() }}</p>
        }
        <div class="field offset-group" role="group" aria-labelledby="map-image-offset">
          <span id="map-image-offset">Offset (px)</span>
          <div class="offset">
            <label
              >X
              <input
                type="number"
                [min]="-maxOffset"
                [max]="maxOffset"
                step="1"
                aria-label="Image X offset"
                [value]="offsetX()"
                [disabled]="!map()?.mapImageId"
                (focus)="typing = true"
                (blur)="typing = false"
                (input)="onOffset('x', $event)"
              />
            </label>
            <label
              >Y
              <input
                type="number"
                [min]="-maxOffset"
                [max]="maxOffset"
                step="1"
                aria-label="Image Y offset"
                [value]="offsetY()"
                [disabled]="!map()?.mapImageId"
                (focus)="typing = true"
                (blur)="typing = false"
                (input)="onOffset('y', $event)"
              />
            </label>
            <button
              type="button"
              class="icon"
              aria-label="Reset image position"
              title="Back to the board's original top-left corner (0, 0)"
              [disabled]="!map()?.mapImageId || (offsetX() === 0 && offsetY() === 0)"
              (click)="resetOffset()"
            >
              <app-icon name="reset" [size]="14" />
            </button>
          </div>
        </div>
        @if (actions.lineUpState(); as lineUp) {
          <div class="line-up" role="group" aria-label="Line up the grid">
            @if (lineUp.step === 'count') {
              <label class="field"
                >How many {{ cells() }} apart?
                <input
                  #steps
                  type="number"
                  min="1"
                  step="1"
                  [attr.aria-label]="'How many ' + cells() + ' apart'"
                  [value]="lineUpGuess()"
                  (keydown.enter)="actions.finishLineUp(steps.valueAsNumber)"
                />
              </label>
              @if (lineUpProblem(); as problem) {
                <p class="problem">{{ problem }}</p>
              }
              <div class="line-up-actions">
                <button type="button" (click)="actions.finishLineUp(steps.valueAsNumber)">
                  Line up
                </button>
                <button type="button" (click)="actions.cancelLineUp()">Cancel</button>
              </div>
            } @else {
              <p>
                @if (lineUp.step === 'first') {
                  Click the middle of a {{ cell() }} in the picture, near an edge.
                } @else {
                  Now click the middle of one far away along a straight line of {{ cells() }}.
                }
              </p>
              @if (lineUpProblem(); as problem) {
                <p class="problem">{{ problem }}</p>
              }
              <div class="line-up-actions">
                <button type="button" (click)="actions.cancelLineUp()">Cancel</button>
              </div>
            }
          </div>
        } @else {
          <button
            type="button"
            class="line-up-start"
            [title]="lineUpTitle()"
            (click)="actions.startLineUp()"
          >
            Line up the grid...
          </button>
        }
      }
    </fieldset>
    <fieldset class="grid" [class.off]="!gridOn()">
      <legend>Grid</legend>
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
    </fieldset>
    <fieldset>
      <legend>Size</legend>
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
    </fieldset>
    <app-confirm-dialog
      [open]="!!pendingFit()"
      heading="Fit the board to its content?"
      [message]="fitQuestion()"
      confirmLabel="Fit"
      (confirmed)="confirmFit()"
      (cancelled)="pendingFit.set(null)"
    />
    <fieldset class="scale">
      <legend>Scale</legend>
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
    </fieldset>
    <fieldset class="hatching" [class.off]="!hatchingOn()">
      <legend>Dyson hatching</legend>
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
    </fieldset>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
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
    .offset-group {
      margin-top: 0.6rem;
    }
    .offset {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .offset label {
      flex: 1;
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      min-width: 0;
    }
    .offset input {
      flex: 1;
      min-width: 0;
      width: 100%;
    }
    .field-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-sm);
    }
    /* The reset buttons, a little lower than other icon buttons, to fit by a label. */
    button.icon {
      padding: var(--space-2xs) var(--space-xs);
    }
    .grow-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
    fieldset {
      margin-top: 0.2rem;
    }
    fieldset.grid.off label:not(.check),
    fieldset.hatching.off label:not(.check) {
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
    .line-up-start {
      margin-top: 0.6rem;
    }
    .line-up {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      margin-top: 0.6rem;
      padding: var(--space-sm);
      border: 1px solid var(--accent);
      border-radius: var(--radius);
    }
    .line-up p {
      margin: 0;
    }
    .line-up-actions {
      display: flex;
      gap: var(--space-xs);
    }
  `,
})
export class MapPanel {
  protected readonly settings = inject(SettingsService);
  /** The map being shown. */
  readonly map = input<(MapInfo & Partial<Pick<MapState, 'walls' | 'objects' | 'floors'>>) | null>(
    null,
  );
  /**
   * Changes the map's picture, grid and size (whole squares added on each side; negative numbers, from Fit to content,
   * remove squares), searches the background images, and reads the picture's natural size and the area covered by
   * everything on the board.
   */
  protected readonly actions = inject(BoardActions);
  private readonly router = inject(Router);
  /** The maps' background designs: a map with one has its background edited rather than generated anew. */
  protected readonly designs = inject(BackgroundDesigns);
  /** The map whose design was asked for last, so each is asked for once. */
  private designAskedFor: string | null = null;

  /** A Universal VTT file chosen elsewhere (the getting-started card); null again once the panel asks about it. */
  readonly vttFile = model<File | null>(null);

  /** Which map is shown: unlike the map itself, the same while things on it change. */
  private readonly mapId = computed(() => this.map()?.id);

  /** A Universal VTT file chosen to import, and the map it was chosen for, while the dialog asks how. */
  protected readonly toImport = linkedSignal<string | undefined, VttChoice | null>({
    source: this.mapId,
    computation: () => null,
  });
  /** Whether the map has walls, or objects that are nothing but obstacles. */
  protected readonly hasWalls = computed(
    () => !!this.map()?.walls?.length || !!this.map()?.objects?.some(isOnlyObstacle),
  );
  /** Whether the map has objects that are nothing but a light. */
  protected readonly hasLights = computed(() => !!this.map()?.objects?.some(isOnlyLight));
  /** A file is being imported. */
  protected readonly importing = signal(false);
  /** What an import brought in, told in a notice. */
  private readonly notices = inject(NoticeService);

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
  protected readonly maxOffset = MAX_IMAGE_OFFSET;
  /** Set while an offset field has focus, so offsets echoed back by the server do not overwrite what is typed. */
  protected typing = false;
  protected readonly offsetX = signal(0);
  protected readonly offsetY = signal(0);
  protected readonly minScale = MIN_SCALE_PERCENT;
  protected readonly maxScale = MAX_SCALE_PERCENT;
  /** Set while the slider is held, so scale values echoed back by the server do not move it under the pointer. */
  protected dragging = false;
  /** Set while the exact scale field has focus, so values echoed back by the server do not overwrite what is typed. */
  protected typingScale = false;
  protected readonly scalePercent = signal(100);
  private readonly serverScale = computed(() => roundScale((this.map()?.imageScale ?? 1) * 100));
  /**
   * Set while the squares field has focus. It then keeps showing the value it had on focus, so the width worked out
   * from each new scale does not overwrite what is typed.
   */
  private typingSquares = false;
  private squaresOnFocus: number | null = null;
  /** A scale the typed squares asked for that is outside the allowed range; explained when the field is left. */
  private squaresOutOfRange: number | null = null;
  /** Why the typed squares could not be used; cleared by the next change to the map. */
  protected readonly calibrateMessage = linkedSignal<MapInfo | null, string | null>({
    source: () => this.map(),
    computation: () => null,
  });

  protected readonly max = MAX_SQUARES;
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
  /** Opens the background generator, in this tab, for the map shown. */
  protected openGenerator(): void {
    const map = this.map();
    if (map) {
      void this.router.navigate(['/backgrounds'], { queryParams: { map: map.id } });
    }
  }

  /** What the board is counted in: squares, or on a hex map the hexes it shows (one cut off counting). */
  protected readonly cells = computed(() => (this.hexes() ? 'hexes' : 'squares'));
  protected readonly highestTitle = computed(
    () =>
      `The most a PC/NPC's Above the ground may be on this map: where its feet are, so a cave 3 ${this.cells()} high ` +
      'is 2. Players and the keys stay within it; you may type any height in the editor.',
  );
  /** One square or hex, in words. */
  protected readonly cell = computed(() => (this.hexes() ? 'hex' : 'square'));
  /** The steps Line up the grid... guessed between the two clicks, for the GM to check. */
  protected readonly lineUpGuess = computed(() => {
    const state = this.actions.lineUpState();
    return state?.step === 'count' ? state.guess : null;
  });
  /** Why the last click or count of Line up the grid... could not be used. */
  protected readonly lineUpProblem = computed(() => {
    const state = this.actions.lineUpState();
    return state && state.step !== 'first' ? state.problem : null;
  });
  protected readonly lineUpTitle = computed(
    () =>
      `Scales and moves the picture so the grid lies on the one drawn in it: click the middles of two ${this.cells()} ` +
      `far apart, then say how many ${this.cells()} apart they are`,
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
  protected readonly maxColumns = computed(() => this.cellsOf(MAX_SQUARES * SQUARE_PX, 'across'));
  protected readonly maxRows = computed(() => this.cellsOf(MAX_SQUARES * SQUARE_PX, 'down'));
  protected readonly currentColumns = computed(() =>
    this.cellsOf(this.map()?.worldWidth, 'across'),
  );
  protected readonly currentRows = computed(() => this.cellsOf(this.map()?.worldHeight, 'down'));
  protected readonly columns = linkedSignal(() => this.currentColumns());
  protected readonly rows = linkedSignal(() => this.currentRows());
  protected readonly shrinking = computed(
    () => this.columns() < this.currentColumns() || this.rows() < this.currentRows(),
  );

  constructor() {
    // Whether the shown map has a background design, for the button's name: asked once per map.
    effect(() => {
      const mapId = this.map()?.id;
      if (mapId && mapId !== this.designAskedFor) {
        this.designAskedFor = mapId;
        untracked(() => this.designs.load(mapId).catch(() => null));
      }
    });
    effect(() => {
      const file = this.vttFile();
      const mapId = this.map()?.id;
      // Not while another is being imported, as the button.
      if (file && mapId && !this.importing()) {
        untracked(() => {
          this.vttFile.set(null);
          this.toImport.set({ file, mapId });
        });
      }
    });
    effect(() => {
      const fromServer = this.serverScale();
      if (!this.dragging && !this.typingScale) {
        this.scalePercent.set(fromServer);
      }
    });
    effect(() => {
      const fromServer = this.serverOpacity();
      if (!this.draggingOpacity) {
        this.opacityPercent.set(fromServer);
      }
    });
    effect(() => {
      const m = this.map();
      const x = m?.imageOffsetX ?? 0;
      const y = m?.imageOffsetY ?? 0;
      if (!this.typing) {
        this.offsetX.set(x);
        this.offsetY.set(y);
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

  protected onVttFile(files: File[]): void {
    const [file] = files;
    const mapId = this.map()?.id;
    if (file && mapId) {
      this.toImport.set({ file, mapId });
    }
  }

  protected async importVtt({ file, mapId }: VttChoice, options: VttImportOptions): Promise<void> {
    this.toImport.set(null);
    this.importing.set(true);
    try {
      const done = await this.actions.importVtt(mapId, file, options);
      if (done) {
        this.notices.success(importedText(done));
      }
    } finally {
      this.importing.set(false);
    }
  }

  protected isAnchor(cell: AnchorCell): boolean {
    const anchor = this.anchor();
    return anchor.column === cell.column && anchor.row === cell.row;
  }

  protected onScale(event: Event): void {
    const percent = numberOf(event);
    if (Number.isFinite(percent)) {
      this.setScale(percent);
    }
  }

  protected onExactScale(event: Event): void {
    const percent = roundScale(numberOf(event));
    if (Number.isFinite(percent) && percent >= MIN_SCALE_PERCENT && percent <= MAX_SCALE_PERCENT) {
      this.setScale(percent);
    } // otherwise an empty, half-typed or out of range value: wait for more, or for blur to show the scale again
  }

  /** Puts the current scale back in the field, replacing whatever unusable value was left there. */
  protected showScale(event: Event): void {
    (event.target as HTMLInputElement).value = String(this.scalePercent());
  }

  /** How many squares wide the picture is at the current scale; empty until the picture has loaded. */
  protected squaresShown(): number | null {
    if (this.typingSquares) {
      return this.squaresOnFocus;
    }
    const width = this.pictureWidth();
    return width === null
      ? null
      : roundScale(((this.scalePercent() / 100) * width) / this.pitchAcross());
  }

  protected startSquares(): void {
    this.squaresOnFocus = this.squaresShown();
    this.squaresOutOfRange = null;
    this.typingSquares = true;
  }

  /** Scales the picture so it is as many squares wide as typed. */
  protected onSquares(event: Event): void {
    const squares = numberOf(event);
    const width = this.pictureWidth();
    if (!(squares > 0) || width === null) {
      return; // an empty or half-typed field, or no picture yet
    }
    const percent = roundScale(((squares * this.pitchAcross()) / width) * 100);
    if (percent < MIN_SCALE_PERCENT || percent > MAX_SCALE_PERCENT) {
      this.squaresOutOfRange = percent; // maybe half-typed: only explained if the field is left like this
      return;
    }
    this.squaresOutOfRange = null;
    this.calibrateMessage.set(null);
    this.setScale(percent);
  }

  /** Explains a width that could not be used, and puts the picture's actual width back in the field. */
  protected endSquares(event: Event): void {
    this.typingSquares = false;
    if (this.squaresOutOfRange !== null) {
      this.calibrateMessage.set(
        `That needs a scale of ${this.squaresOutOfRange}%; the scale can be ${MIN_SCALE_PERCENT}% to ${MAX_SCALE_PERCENT}%.`,
      );
      this.squaresOutOfRange = null;
    }
    (event.target as HTMLInputElement).value = String(this.squaresShown() ?? '');
  }

  /** How far apart the middles of the map's squares or hexes are across the board, in pixels. */
  private pitchAcross(): number {
    return gridPitch(this.actions.gridShape(), 'across');
  }

  private pictureWidth(): number | null {
    const size = this.actions.pictureSize();
    return size && size.width > 0 ? size.width : null;
  }

  private setScale(percent: number): void {
    if (percent !== this.scalePercent()) {
      this.scalePercent.set(percent);
      this.actions.setImageScale(percent / 100);
    }
  }

  protected onOpacity(event: Event): void {
    const percent = numberOf(event);
    if (Number.isFinite(percent) && percent !== this.opacityPercent()) {
      this.opacityPercent.set(percent);
      this.actions.setGridOpacity(percent / 100);
    }
  }

  protected onOffset(axis: 'x' | 'y', event: Event): void {
    const raw = numberOf(event);
    if (!Number.isFinite(raw)) {
      return; // an empty or half-typed field: wait for a number
    }
    const value = Math.max(-MAX_IMAGE_OFFSET, Math.min(MAX_IMAGE_OFFSET, Math.round(raw)));
    (axis === 'x' ? this.offsetX : this.offsetY).set(value);
    this.actions.setImageOffset(this.offsetX(), this.offsetY());
  }

  protected resetOffset(): void {
    this.offsetX.set(0);
    this.offsetY.set(0);
    this.actions.setImageOffset(0, 0);
  }

  protected resetScale(): void {
    this.scalePercent.set(100);
    this.actions.setImageScale(1);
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
    if (columns > MAX_SQUARES || rows > MAX_SQUARES) {
      this.fitMessage.set(`The content does not fit on ${MAX_SQUARES} by ${MAX_SQUARES} squares.`);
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

/** A Universal VTT file and the map to import it on. */
interface VttChoice {
  file: File;
  mapId: string;
}

/** What was imported, in words: "Imported 70 walls, 35 obstacles, 8 doors and 17 lights." */
function importedText(done: VttImported): string {
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
  const parts = [
    count(done.walls, 'wall'),
    ...(done.obstacles ? [count(done.obstacles, 'obstacle')] : []),
    count(done.doors, 'door'),
    ...(done.windows ? [count(done.windows, 'window')] : []),
    ...(done.lights ? [count(done.lights, 'light')] : []),
  ];
  const all = `Imported ${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}.`;
  return done.lightsLeftOut
    ? `${all} ${count(done.lightsLeftOut, 'light')} had no place on the map.`
    : all;
}

interface AnchorCell extends Anchor {
  label: string;
}

const ANCHOR_CELLS: readonly AnchorCell[] = [
  { column: 0, row: 0, label: 'top left' },
  { column: 1, row: 0, label: 'top' },
  { column: 2, row: 0, label: 'top right' },
  { column: 0, row: 1, label: 'left' },
  { column: 1, row: 1, label: 'centre' },
  { column: 2, row: 1, label: 'right' },
  { column: 0, row: 2, label: 'bottom left' },
  { column: 1, row: 2, label: 'bottom' },
  { column: 2, row: 2, label: 'bottom right' },
];

function squaresOf(pixels: number | undefined): number {
  return pixels === undefined ? 0 : Math.round(pixels / SQUARE_PX);
}

/** Scale percentages (and the picture width in squares) are kept to two decimals; 0.01% is what the server stores. */
function roundScale(percent: number): number {
  return Math.round(percent * 100) / 100;
}

/** Whether a typed number of squares or hexes is whole and at most {@code max}. */
function valid(cells: number, max: number): boolean {
  return Number.isInteger(cells) && cells <= max;
}
