import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { THUMBNAIL_SIZE } from '../../core/api-urls';
import { BackgroundDesigns } from '../../core/background-designs.service';
import { gridPitch, hexCount, isHexes } from '../../core/hexes';
import { MapInfo, VttImportOptions } from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { BoardActions } from '../../pages/board/board-actions';
import { numberOf } from '../../ui/dom-events';
import { Icon } from '../../ui/icon';
import { RetryingPicture } from '../../ui/retrying-picture';
import { SQUARE_PX } from '../board-growth';
import type { BoardBox } from '../rect';
import { ColorPicker } from '../color-picker';
import { ConfirmDialog } from '../confirm-dialog';
import { ImageSelector } from '../image-selector';
import { mapFileKind } from '../map-file-kind';
import { VttImportDialog } from '../vtt-import-dialog';
import { MAX_IMAGE_OFFSET, MAX_SCALE_PERCENT, MIN_SCALE_PERCENT } from '../line-up';
import { fittedBoard, mismatchOf, mismatchWords, PictureOnBoard, shrinks } from '../picture-fit';
import { leftOffWords } from '../pixi/off-board';
import { MAP_FOLDS_KEY, SheetSection } from './sheet-section';
import { LimitsService } from '../../core/limits';

/**
 * GM: the background of the map being shown, first in the Map section: its picture (uploaded, from the campaign's or
 * the library, or generated), how the picture lies on the grid (folded under Fit to the grid), and the board's color.
 */
@Component({
  selector: 'app-map-background-panel',
  imports: [
    ColorPicker,
    ConfirmDialog,
    Icon,
    ImageSelector,
    RetryingPicture,
    SheetSection,
    VttImportDialog,
  ],
  template: `
    <app-sheet-section
      role="group"
      aria-label="Background"
      heading="Background"
      rememberAs="background"
      [rememberIn]="foldsKey"
    >
      <!-- What the map shows now; the ways to get another picture below it, then how it lies on the grid. -->
      <div class="picture">
        @if (map()?.mapImageId; as imageId) {
          <img
            class="thumb"
            [appPicture]="actions.imageUrl(imageId, thumbnailSize)"
            alt=""
            width="64"
            height="64"
            decoding="async"
          />
          <div class="picture-text">
            <span class="ellipsis" [title]="pictureName() ?? ''">{{
              pictureName() ?? 'Picture'
            }}</span>
            @if (designMatches()) {
              <span class="hint"
                >Made with the background generator ·
                <button type="button" class="link" (click)="openGenerator()">Edit...</button></span
              >
            }
          </div>
          <button
            type="button"
            class="icon trash"
            aria-label="Remove picture"
            title="Remove picture"
            (click)="confirmingRemove.set(true)"
          >
            <app-icon name="trash" [size]="16" />
          </button>
        } @else {
          <div class="thumb none" aria-hidden="true"></div>
          <div class="picture-text">
            <span>No picture</span>
            <span class="hint">The board shows its color.</span>
          </div>
        }
      </div>
      <app-confirm-dialog
        [open]="confirmingRemove()"
        heading="Remove picture?"
        message="The picture will be removed from this map. The board keeps its size."
        confirmLabel="Remove picture"
        (confirmed)="removePicture()"
        (canceled)="confirmingRemove.set(false)"
      />
      <app-image-selector
        imageType="BACKGROUND"
        [loadImages]="actions.loadBackgrounds"
        [imageUrl]="actions.imageUrl"
        [currentImageId]="map()?.mapImageId ?? null"
        [resetKey]="map()?.id ?? null"
        [acceptMapFiles]="true"
        (fileChosen)="uploadPicture($event)"
        (mapFileChosen)="importMapFile($event)"
        (imageChosen)="choosePicture($event.id)"
      >
        <button
          type="button"
          extraButton
          title="Make a seamless background of grass, stone, water and more, the size of the board, on a page of its own"
          [disabled]="!map()"
          (click)="openGenerator()"
        >
          Generate...
        </button>
      </app-image-selector>
      @if (!map()?.mapImageId) {
        <p class="hint">
          Upload... takes a DD2VTT or RemoteRPG map too: it becomes a new map, in place of this one
          while it is empty.
        </p>
      }
      @if (vttFile(); as file) {
        <app-vtt-import-dialog
          [fileName]="file.name"
          [replacesBlank]="vttReplacesBlank()"
          (confirmed)="importVtt(file, $event)"
          (canceled)="vttFile.set(null)"
        />
      }
      <!-- Lining the picture up with the grid: only there once the map has a picture. -->
      @if (map()?.mapImageId) {
        <details class="fit" [open]="fitOpen()" (toggle)="onFitToggle($event)">
          <summary>
            Fit to the grid
            @if (pictureAcross(); as across) {
              · {{ across }} {{ hexes() ? 'hexes across' : 'squares wide' }}
            }
            · {{ scalePercent() }}%
          </summary>
          <div class="fit-body">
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
              <button type="button" [title]="lineUpTitle()" (click)="actions.startLineUp()">
                Line up the grid...
              </button>
            }
            <div class="size">
              <label class="field"
                >{{ hexes() ? 'Hexes across' : 'Width in squares' }}
                <input
                  type="number"
                  min="0.5"
                  [max]="max()"
                  step="0.5"
                  [attr.aria-label]="'Image width in ' + cells()"
                  [title]="
                    hexes()
                      ? 'How many hexes across the image is, middle to middle; changing it scales the image to match the grid. Line up the grid... fits a picture with hexes of its own.'
                      : 'How many squares wide the image is; changing it scales the image to match the grid'
                  "
                  [value]="squaresShown()"
                  (focus)="startSquares()"
                  (blur)="endSquares($event)"
                  (input)="onSquares($event)"
                />
              </label>
              <div class="field">
                <div class="field-head">
                  <label for="map-image-exact-scale">Scale (%)</label>
                  <button
                    type="button"
                    class="icon"
                    aria-label="Reset image scale"
                    title="Back to the image's natural size (100%)"
                    [disabled]="scalePercent() === 100"
                    (click)="resetScale()"
                  >
                    <app-icon name="reset" [size]="14" />
                  </button>
                </div>
                <input
                  id="map-image-exact-scale"
                  type="number"
                  [min]="minScale"
                  [max]="maxScale"
                  step="0.01"
                  aria-label="Exact image scale"
                  [value]="scalePercent()"
                  (focus)="typingScale = true"
                  (blur)="typingScale = false; showScale($event)"
                  (input)="onExactScale($event)"
                />
              </div>
            </div>
            @if (calibrateMessage()) {
              <p class="problem">{{ calibrateMessage() }}</p>
            }
            <input
              id="map-image-scale"
              type="range"
              aria-label="Image scale"
              [min]="minScale"
              [max]="maxScale"
              step="1"
              [value]="scalePercent()"
              (pointerdown)="dragging = true"
              (pointerup)="dragging = false"
              (input)="onScale($event)"
              (change)="dragging = false; onScale($event)"
            />
            <!-- The button that makes the board show all of the picture, and whether it does: by the scale, which changes it. -->
            @if (boardFit(); as fit) {
              <div class="board-fit" role="group" aria-label="Fit the board">
                <button
                  type="button"
                  title="Fit the board to the picture: the whole squares around it, so all of it shows; the picture and the grid stay where they are"
                  [disabled]="!fit.possible"
                  (click)="fitBoard()"
                >
                  Fit the board
                </button>
                <p class="hint" aria-live="polite">{{ fit.words }}</p>
              </div>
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
                    (focus)="typing = true"
                    (blur)="typing = false"
                    (input)="onOffset('y', $event)"
                  />
                </label>
                <button
                  type="button"
                  class="icon"
                  aria-label="Reset image position"
                  title="Back to the top-left corner where a new picture starts (0, 0)"
                  [disabled]="offsetX() === 0 && offsetY() === 0"
                  (click)="resetOffset()"
                >
                  <app-icon name="reset" [size]="14" />
                </button>
              </div>
            </div>
          </div>
        </details>
        <app-confirm-dialog
          [open]="!!pendingFit()"
          heading="Fit the board to the picture?"
          [message]="pendingFit() ?? ''"
          confirmLabel="Fit the board"
          (confirmed)="confirmFit()"
          (canceled)="pendingFit.set(null)"
        />
      }
      <label class="field"
        >Board color
        <app-color-picker
          name="backgroundColor"
          title="Shows wherever the picture doesn't cover the board, and around it"
          [color]="map()?.backgroundColor ?? '#2b2d36'"
          [swatches]="backgroundSwatches()"
          (colorChange)="actions.setBackgroundColor($event)"
        />
      </label>
    </app-sheet-section>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
    }
    /*
     * Width in squares and Scale side by side, on one line: their fields end together, and Scale's label sits at the
     * bottom of its row beside the reset icon, so the two labels share a baseline however each wraps.
     */
    .size {
      display: flex;
      align-items: flex-end;
      gap: var(--space-sm);
    }
    .size .field-head {
      align-items: flex-end;
    }
    .size .field {
      flex: 1;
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
    /* The map's picture as it is now: a thumbnail, its name, and the trashcan that removes it. */
    .picture {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      min-width: 0;
    }
    .thumb {
      flex: none;
      width: 4rem;
      height: 4rem;
      object-fit: cover;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
    }
    .thumb.none {
      background: var(--field);
    }
    .picture-text {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      min-width: 0;
    }
    .picture .trash {
      flex: none;
      padding: var(--space-xs);
    }
    /* Lining the picture up with the grid, folded under one line that says how it lies now. */
    details.fit {
      border-top: 1px solid var(--border);
      padding-top: var(--space-xs);
    }
    details.fit summary {
      cursor: pointer;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .fit-body {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      margin-top: var(--space-sm);
    }
    .fit-body input[type='range'] {
      width: 100%;
    }
    .fit-body .offset-group {
      margin-top: 0;
    }
    .line-up {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      padding: var(--space-sm);
      border: 1px solid var(--accent);
      border-radius: var(--radius);
    }
    .line-up p {
      margin: 0;
    }
    .board-fit {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--space-xs);
    }
    .board-fit p {
      margin: 0;
    }
    .line-up-actions {
      display: flex;
      gap: var(--space-xs);
    }
  `,
})
export class MapBackgroundPanel {
  private readonly limits = inject(LimitsService).limits;
  protected readonly settings = inject(SettingsService);
  /** The map being shown. */
  readonly map = input<MapInfo | null>(null);
  /** Changes the map's picture, its scale and offset and the board's color, and lines the grid up. */
  protected readonly actions = inject(BoardActions);
  /** Where the Map section remembers its folded parts. */
  protected readonly foldsKey = MAP_FOLDS_KEY;
  private readonly router = inject(Router);
  /** The maps' background designs: a map with one has its background edited rather than generated anew. */
  protected readonly designs = inject(BackgroundDesigns);
  /** The map whose design was asked for last, so each is asked for once. */
  private designAskedFor: string | null = null;

  /** Which map is shown: unlike the map itself, the same while things on it change. */
  private readonly mapId = computed(() => this.map()?.id);

  protected readonly thumbnailSize = THUMBNAIL_SIZE;
  /** The picker of the map's picture, which knows the picture's name. */
  private readonly picker = viewChild(ImageSelector);
  /** The name of the map's picture; null until known. */
  protected readonly pictureName = computed(() => this.picker()?.currentName() ?? null);
  /** Whether the map's picture is the one the background generator made last for it, so Edit... goes on from there. */
  protected readonly designMatches = computed(() => {
    const m = this.map();
    return !!m && this.designs.madeFrom(m.id, m.mapImageId);
  });
  /** The background palette set up on the settings page, for the board color. */
  protected readonly backgroundSwatches = computed(() => this.settings.palette('background')());
  /** Whether the GM is asked to confirm removing the picture. */
  protected readonly confirmingRemove = signal(false);
  /**
   * Whether Fit to the grid is open: closed for each map shown, opened by a picture chosen here (which most often needs
   * lining up) and while the grid is being lined up; the GM opens and closes it too.
   */
  protected readonly fitOpen = linkedSignal<string | undefined, boolean>({
    source: this.mapId,
    computation: () => false,
  });

  /** The most squares wide the picture may be made. */
  protected readonly max = computed(() => this.limits().mapSquares);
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

  /** Opens the background generator, in this tab, for the map shown. */
  protected openGenerator(): void {
    const map = this.map();
    if (map) {
      void this.router.navigate(['/backgrounds'], { queryParams: { map: map.id } });
    }
  }

  /** What the board is counted in: squares, or on a hex map the hexes it shows (one cut off counting). */
  protected readonly cells = computed(() => (this.hexes() ? 'hexes' : 'squares'));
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

  /** Whether the map's grid is hexes. */
  protected readonly hexes = computed(() => isHexes(this.actions.gridShape()));

  /** The map's picture as the GM sees it lie on the board now; null until it has loaded. */
  private readonly pictureOnBoard = computed<PictureOnBoard | null>(() => {
    const size = this.actions.pictureSize();
    return this.map()?.mapImageId && size && size.width > 0 && size.height > 0
      ? {
          width: size.width,
          height: size.height,
          scale: this.scalePercent() / 100,
          offsetX: this.offsetX(),
          offsetY: this.offsetY(),
        }
      : null;
  });

  /** The board as it is now, in board pixels. */
  private readonly board = computed<BoardBox | null>(() => {
    const m = this.map();
    return m
      ? {
          left: m.originX,
          top: m.originY,
          right: m.originX + m.worldWidth,
          bottom: m.originY + m.worldHeight,
        }
      : null;
  });

  /**
   * Whether the board shows all of the picture, in words, and whether Fit the board to the picture can change it: how
   * they differ and the size the board becomes, that it fits, or that the picture needs a larger board than there can
   * be. Null until the picture has loaded.
   */
  protected readonly boardFit = computed<{ words: string; possible: boolean } | null>(() => {
    const picture = this.pictureOnBoard();
    const board = this.board();
    if (!picture || !board) {
      return null;
    }
    const mismatch = mismatchOf(board, picture);
    if (!mismatch) {
      return { words: 'The board fits the picture.', possible: false };
    }
    const fitted = fittedBoard(picture);
    const columns = Math.round((fitted.right - fitted.left) / SQUARE_PX);
    const rows = Math.round((fitted.bottom - fitted.top) / SQUARE_PX);
    const larger =
      fitted.right - fitted.left > board.right - board.left ||
      fitted.bottom - fitted.top > board.bottom - board.top;
    const max = this.max();
    if ((columns > max || rows > max) && larger) {
      return {
        words:
          `${mismatchWords(mismatch)} The picture needs ${columns} by ${rows} squares; a board can be at most ` +
          `${max} by ${max}. Scale it down first.`,
        possible: false,
      };
    }
    return {
      words: `${mismatchWords(mismatch)} The board becomes ${this.sizeWords(fitted)}.`,
      possible: true,
    };
  });

  /** What fitting the board would leave off it, for the GM to confirm; null when nothing is asked. */
  protected readonly pendingFit = linkedSignal<string | undefined, string | null>({
    source: this.mapId,
    computation: () => null,
  });

  /** A board's size as Map › Size counts it: "16 by 12 squares", or on a hex map "16 hexes across by 12 down". */
  private sizeWords(board: BoardBox): string {
    const shape = this.actions.gridShape();
    const width = board.right - board.left;
    const height = board.bottom - board.top;
    return isHexes(shape)
      ? `${hexCount(shape, width, 'across')} hexes across by ${hexCount(shape, height, 'down')} down`
      : `${Math.round(width / SQUARE_PX)} by ${Math.round(height / SQUARE_PX)} squares`;
  }

  /**
   * Fits the board to the picture: at once, unless the board's edge moves in past something placed on it or explored,
   * which the GM is told of first.
   */
  protected fitBoard(): void {
    const picture = this.pictureOnBoard();
    const board = this.board();
    if (!picture || !board) {
      return;
    }
    const fitted = fittedBoard(picture);
    const left = shrinks(board, fitted) ? this.actions.leftOffBoard(fitted) : null;
    const words = left ? leftOffWords(left) : null;
    if (words) {
      this.pendingFit.set(words);
    } else {
      this.actions.fitBoardToPicture();
    }
  }

  /** The GM confirmed fitting the board, leaving what it named off it. */
  protected confirmFit(): void {
    this.pendingFit.set(null);
    this.actions.fitBoardToPicture();
  }

  constructor() {
    // Whether the shown map has a background design, for the button's name: asked once per map.
    effect(() => {
      const mapId = this.map()?.id;
      if (mapId && mapId !== this.designAskedFor) {
        this.designAskedFor = mapId;
        untracked(() => this.designs.load(mapId).catch(() => null));
      }
    });
    // Lining up the grid happens in Fit to the grid, which shows its steps.
    effect(() => {
      if (this.actions.lineUpState()) {
        untracked(() => this.fitOpen.set(true));
      }
    });
    effect(() => {
      const fromServer = this.serverScale();
      if (!this.dragging && !this.typingScale) {
        this.scalePercent.set(fromServer);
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

  /** Makes an uploaded picture the map's, and opens Fit to the grid to line it up. */
  private readonly section = viewChild.required(SheetSection);

  /** Unfolds the Background group, scrolls to it and focuses it (Getting started's Open the Map section). */
  reveal(): void {
    this.section().reveal();
  }

  /** The Universal VTT file chosen with Upload..., while its import dialog is open. */
  protected readonly vttFile = signal<File | null>(null);
  /** Whether the map shown was blank when the file was chosen, so the new map takes its place. */
  protected readonly vttReplacesBlank = signal(false);

  /** A map file chosen with Upload...: a new map, in place of the shown one while that is blank (see BoardMapFiles). */
  protected importMapFile(file: File): void {
    if (mapFileKind(file) === 'rrpg') {
      void this.actions.importMapInPlace(file);
      return;
    }
    this.vttReplacesBlank.set(this.actions.shownMapIsBlank());
    this.vttFile.set(file);
  }

  protected importVtt(file: File, options: VttImportOptions): void {
    this.vttFile.set(null);
    void this.actions.importVttInPlace(file, options);
  }

  protected uploadPicture(file: File): void {
    this.fitOpen.set(true);
    void this.actions.uploadMap(file);
  }

  /** Makes a picture the campaign has (or the library's copy) the map's, and opens Fit to the grid. */
  protected choosePicture(imageId: string): void {
    this.fitOpen.set(true);
    void this.actions.chooseBackground(imageId);
  }

  protected removePicture(): void {
    this.confirmingRemove.set(false);
    void this.actions.clearBackground();
  }

  protected onFitToggle(event: Event): void {
    this.fitOpen.set((event.target as HTMLDetailsElement).open);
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

  /** How many squares wide the picture is at the current scale, as the field shows it; empty until it has loaded. */
  protected squaresShown(): number | null {
    return this.typingSquares ? this.squaresOnFocus : this.pictureAcross();
  }

  /**
   * How many squares wide (on a hex map, hexes across) the picture is at the current scale, for Fit to the grid's
   * summary; null until the picture has loaded.
   */
  protected pictureAcross(): number | null {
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
}

/** Scale percentages (and the picture width in squares) are kept to two decimals; 0.01% is what the server stores. */
function roundScale(percent: number): number {
  return Math.round(percent * 100) / 100;
}
