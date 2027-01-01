import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { MAX_BACKGROUND_SQUARES } from '../backgrounds/background-renderer';
import { BackgroundDesigner, BOUNDARY_STYLES } from '../backgrounds/background-designer';
import { BackgroundRendering } from '../backgrounds/background-rendering';
import {
  BackgroundDesign,
  CurveMode,
  designOf,
  Feature,
  FeatureKind,
  usableBase,
  usableDesign,
  usableFeature,
} from '../backgrounds/design';
import {
  changeFeature,
  removeFeature,
  reorder,
  sameWidthAllAlong,
  setMode,
  setPointWidth,
} from '../backgrounds/design-edits';
import { DesignHistory } from '../backgrounds/design-history';
import { MaterialSelect } from '../backgrounds/material-select';
import { SQUARE } from '../backgrounds/materials';
import { BackgroundSettings, PATCH_SIZES } from '../backgrounds/settings';
import { newSeed } from '../objects/noise';
import { BackgroundDesigns } from '../core/background-designs.service';
import { BoardStore } from '../core/board.store';
import { pictureOfMap, PictureUploads } from '../uploads/picture-uploads.service';
import { MapCommands } from '../core/commands/map-commands';
import { downloadBlob } from '../core/download';
import { readString, writeJson } from '../core/storage';
import { tabParticipant } from '../core/tab-login';
import { uploadFailure } from '../core/upload-failure';
import { checkedOf, valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { FeedbackLink } from '../ui/feedback-link';
import { PageHeader } from '../ui/page-header';
import { FITTED, View } from '../ui/pan-zoom';

/** Where the page keeps what is being made, in this browser only. */
export const DRAFT_KEY = 'rrpg.backgroundDesigner';

/** What each kind of feature is called. */
const KIND_NAMES: Record<FeatureKind, string> = {
  road: 'Road',
  river: 'River',
  lake: 'Lake',
  area: 'Area',
  boundary: 'Boundary',
};

/** A whole number of squares within what a generated background allows. */
function squares(value: number): number {
  return Math.min(MAX_BACKGROUND_SQUARES, Math.max(1, Math.round(value) || 1));
}

/** What a kept text holds; null for nothing kept, or what is not JSON. */
function parsed(text: string | null): unknown {
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The design kept in this browser, or a new one: of its settings where only those were kept. */
function draft(): BackgroundDesign {
  const raw = parsed(readString(DRAFT_KEY));
  return usableDesign(raw) ?? designOf({ ...usableBase(raw), seed: newSeed() });
}

/**
 * The background generator: a seamless map background of grass, stone, water and more, with roads, rivers, lakes,
 * areas of another ground and fences drawn on it, shown as it will look and zoomed and moved as the board is. Opened
 * from a map (`?map=`), its GM makes it that map's background, which keeps the design to open again; anyone can
 * download it. Open to everybody, as the object generator is: it draws in the browser.
 */
@Component({
  selector: 'app-background-generator-page',
  imports: [PageHeader, FeedbackLink, BackgroundDesigner, Icon, MaterialSelect, NgTemplateOutlet],
  template: `
    <main class="page">
      <app-page-header
        heading="Background generator"
        subtitle="Seamless map backgrounds of grass, stone, water and more, with roads, rivers, lakes, fields and walls drawn on them. Make one a map's background, or download it."
      >
        <app-feedback-link newTab />
      </app-page-header>
      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      <div class="layout">
        <section class="side" aria-label="The background">
          <h2>Ground</h2>
          <label class="field"
            >Material
            <app-material-select
              label="Material"
              [value]="base().material"
              (chosen)="setBase({ material: $event ?? base().material })"
            />
          </label>
          <label class="field"
            >Patches of
            <app-material-select
              label="Patch material"
              none="None"
              [value]="base().patch"
              (chosen)="setBase({ patch: $event })"
            />
          </label>
          <label class="field"
            >Patches cover: {{ amountPercent() }}%
            <input
              type="range"
              aria-label="Patch amount"
              min="5"
              max="95"
              step="5"
              [value]="amountPercent()"
              [disabled]="!base().patch"
              (input)="setBase({ patchAmount: +valueOf($event) / 100 })"
            />
          </label>
          <label
            class="field"
            title="Smaller patches are more, covering as much of the ground; larger ones fewer"
            >Patch size: {{ patchSizePercent() }}%
            <input
              type="range"
              aria-label="Patch size"
              [min]="patchSteps.least"
              [max]="patchSteps.most"
              step="0.25"
              [value]="patchSizeStep()"
              [disabled]="!base().patch"
              (input)="setBase({ patchSize: 2 ** +valueOf($event) })"
            />
          </label>
          <div class="pair">
            <label class="field"
              >Width
              <input
                type="number"
                aria-label="Background width in squares"
                min="1"
                [max]="max"
                step="1"
                [value]="base().widthSquares"
                (change)="setBase({ widthSquares: squares(+valueOf($event)) })"
              />
            </label>
            <label class="field"
              >Height
              <input
                type="number"
                aria-label="Background height in squares"
                min="1"
                [max]="max"
                step="1"
                [value]="base().heightSquares"
                (change)="setBase({ heightSquares: squares(+valueOf($event)) })"
              />
            </label>
          </div>
          <p class="hint">
            {{ base().widthSquares }} × {{ base().heightSquares }} squares, at most {{ max }} each
            way.
          </p>
          @if (boardDiffers(); as board) {
            <button
              type="button"
              title="The size of the map's board now, which the design was not made for"
              (click)="setBase({ widthSquares: board.width, heightSquares: board.height })"
            >
              Match the board ({{ board.width }} × {{ board.height }})
            </button>
          }
          <button
            type="button"
            title="The same settings, drawn differently"
            [disabled]="busy()"
            (click)="setBase({ seed: nextSeed() })"
          >
            <app-icon name="dice" [size]="16" /> New design
          </button>

          <h2>Features</h2>
          <label
            class="check"
            title="Fences, walls and hedges cast their shadows to the bottom right, the light coming from the top left"
          >
            <input
              type="checkbox"
              aria-label="Shadows"
              [checked]="base().shadows !== false"
              (change)="setBase({ shadows: checkedOf($event) })"
            />
            Shadows of fences, walls and hedges
          </label>
          @if (design().features.length === 0) {
            <p class="hint">
              None yet: draw roads, rivers, lakes, areas and fences with the tools over the picture.
            </p>
          } @else {
            <ul class="plain-list features" aria-label="Features, the topmost first">
              @for (f of listed(); track f.id) {
                <li [class.chosen]="f.id === selected()">
                  <button
                    type="button"
                    class="name"
                    [attr.aria-pressed]="f.id === selected()"
                    (click)="selected.set(f.id)"
                  >
                    {{ nameOf(f) }}
                  </button>
                  <button
                    type="button"
                    class="icon"
                    [attr.aria-label]="(f.hidden ? 'Show ' : 'Hide ') + nameOf(f)"
                    [title]="
                      f.hidden
                        ? 'Left out of the picture: show it'
                        : 'Leave it out of the picture for now'
                    "
                    (click)="setFeature(f.id, { hidden: !f.hidden })"
                  >
                    <app-icon [name]="f.hidden ? 'eye-off' : 'eye'" [size]="16" />
                  </button>
                  <button
                    type="button"
                    class="icon"
                    [attr.aria-label]="'Raise ' + nameOf(f)"
                    title="Over the feature above it"
                    [disabled]="$first"
                    (click)="change(reorder(design(), f.id, 1))"
                  >
                    <app-icon name="chevron-up" [size]="16" />
                  </button>
                  <button
                    type="button"
                    class="icon"
                    [attr.aria-label]="'Lower ' + nameOf(f)"
                    title="Under the feature below it"
                    [disabled]="$last"
                    (click)="change(reorder(design(), f.id, -1))"
                  >
                    <app-icon name="chevron-down" [size]="16" />
                  </button>
                  <button
                    type="button"
                    class="icon"
                    [attr.aria-label]="'Delete ' + nameOf(f)"
                    title="Delete it"
                    (click)="deleteFeature(f.id)"
                  >
                    <app-icon name="trash" [size]="16" />
                  </button>
                </li>
              }
            </ul>
          }

          @if (chosen(); as f) {
            <h2>{{ kindNames[f.kind] }}</h2>
            <label class="field"
              >Name
              <input
                type="text"
                aria-label="Feature name"
                maxlength="80"
                [value]="f.name"
                [placeholder]="nameOf(f)"
                (change)="setFeature(f.id, { name: valueOf($event) })"
              />
            </label>
            <div class="modes" role="group" aria-label="Curve">
              <button
                type="button"
                class="icon"
                aria-label="Smooth through its points"
                title="Smooth through its points"
                [class.active]="f.curve.mode === 'smooth'"
                [attr.aria-pressed]="f.curve.mode === 'smooth'"
                (click)="setCurveMode(f, 'smooth')"
              >
                <app-icon name="curve-smooth" [size]="18" />
              </button>
              <button
                type="button"
                class="icon"
                aria-label="Bézier handles"
                title="Bézier handles: drag them to bend the curve; Alt for a corner"
                [class.active]="f.curve.mode === 'bezier'"
                [attr.aria-pressed]="f.curve.mode === 'bezier'"
                (click)="setCurveMode(f, 'bezier')"
              >
                <app-icon name="curve-bezier" [size]="18" />
              </button>
              @if (f.kind === 'road' || f.kind === 'river' || f.kind === 'boundary') {
                <label
                  class="check"
                  [title]="
                    f.curve.points.length < 3
                      ? 'Going round takes three points at least'
                      : 'From its last point back to its first'
                  "
                  ><input
                    type="checkbox"
                    aria-label="Round"
                    [checked]="f.curve.closed"
                    [disabled]="f.curve.points.length < 3"
                    (change)="setClosed(f, checkedOf($event))"
                  />
                  Round</label
                >
              }
            </div>
            @if (markedWidth(); as m) {
              <label class="field"
                >Width at point {{ m.index + 1 }}
                <input
                  type="number"
                  aria-label="Width at the marked point in squares"
                  min="0.05"
                  step="0.1"
                  [value]="m.width"
                  (change)="setPointWidthAt(f, m.index, +valueOf($event))"
                />
              </label>
            }
            @if (hasOwnWidths()) {
              <button
                type="button"
                title="The width set for the whole of it, at every point"
                (click)="sameWidth(f)"
              >
                Same width all along
              </button>
            }
            @switch (f.kind) {
              @case ('road') {
                <label class="field"
                  >Surface
                  <app-material-select
                    label="Road surface"
                    [value]="f.material"
                    (chosen)="setFeature(f.id, { material: $event })"
                  />
                </label>
                <div class="pair">
                  <label class="field"
                    >Width
                    <input
                      type="number"
                      aria-label="Width in squares"
                      min="0.1"
                      step="0.1"
                      [value]="f.width"
                      (change)="setFeature(f.id, { width: +valueOf($event) })"
                    />
                  </label>
                  <label class="field"
                    >Verge
                    <input
                      type="number"
                      aria-label="Verge in squares"
                      min="0"
                      step="0.1"
                      [value]="f.verge"
                      (change)="setFeature(f.id, { verge: +valueOf($event) })"
                    />
                  </label>
                </div>
                <label class="field"
                  >Ragged edges
                  <input
                    type="range"
                    aria-label="Roughness"
                    min="0"
                    max="1"
                    step="0.05"
                    [value]="f.roughness"
                    (change)="setFeature(f.id, { roughness: +valueOf($event) })"
                  />
                </label>
              }
              @case ('river') {
                <div class="pair">
                  <label class="field"
                    >Width
                    <input
                      type="number"
                      aria-label="Width in squares"
                      min="0.1"
                      step="0.1"
                      [value]="f.width"
                      (change)="setFeature(f.id, { width: +valueOf($event) })"
                    />
                  </label>
                  <label class="field"
                    >Shallows
                    <input
                      type="number"
                      aria-label="Shallows in squares"
                      min="0"
                      step="0.1"
                      [value]="f.shallows"
                      (change)="setFeature(f.id, { shallows: +valueOf($event) })"
                    />
                  </label>
                </div>
                <ng-container *ngTemplateOutlet="bank; context: { $implicit: f }" />
              }
              @case ('lake') {
                <label class="field"
                  >Shallows
                  <input
                    type="number"
                    aria-label="Shallows in squares"
                    min="0"
                    step="0.1"
                    [value]="f.shallows"
                    (change)="setFeature(f.id, { shallows: +valueOf($event) })"
                  />
                </label>
                <ng-container *ngTemplateOutlet="bank; context: { $implicit: f }" />
                <label class="field"
                  >Ragged shore
                  <input
                    type="range"
                    aria-label="Roughness"
                    min="0"
                    max="1"
                    step="0.05"
                    [value]="f.roughness"
                    (change)="setFeature(f.id, { roughness: +valueOf($event) })"
                  />
                </label>
              }
              @case ('area') {
                <label class="field"
                  >Ground
                  <app-material-select
                    label="Area ground"
                    [value]="f.material"
                    (chosen)="setFeature(f.id, { material: $event })"
                  />
                </label>
                <div class="pair">
                  <label class="field"
                    >Edge
                    <select
                      aria-label="Edge"
                      (change)="setFeature(f.id, { edge: valueOf($event) })"
                    >
                      <option value="ragged" [selected]="f.edge === 'ragged'">Ragged</option>
                      <option value="soft" [selected]="f.edge === 'soft'">Soft</option>
                    </select>
                  </label>
                  <label class="field"
                    >Edge width
                    <input
                      type="number"
                      aria-label="Edge width in squares"
                      min="0"
                      step="0.1"
                      [value]="f.edgeWidth"
                      (change)="setFeature(f.id, { edgeWidth: +valueOf($event) })"
                    />
                  </label>
                </div>
              }
              @case ('boundary') {
                <label class="field"
                  >Kind
                  <select
                    aria-label="Boundary"
                    (change)="setFeature(f.id, { style: valueOf($event) })"
                  >
                    @for (b of boundaryStyles; track b.id) {
                      <option [value]="b.id" [selected]="b.id === f.style">{{ b.label }}</option>
                    }
                  </select>
                </label>
                <div class="pair">
                  <label class="field"
                    >Width
                    <input
                      type="number"
                      aria-label="Width in squares"
                      min="0.05"
                      step="0.05"
                      [value]="f.width"
                      (change)="setFeature(f.id, { width: +valueOf($event) })"
                    />
                  </label>
                  <label class="field"
                    >Height
                    <input
                      type="number"
                      aria-label="Height in squares"
                      min="0"
                      step="0.1"
                      [value]="f.height"
                      (change)="setFeature(f.id, { height: +valueOf($event) })"
                    />
                  </label>
                </div>
              }
            }
          }

          <h2>Picture</h2>
          <p class="hint">{{ useHint() }}</p>
          @if (otherPicture()) {
            <p class="hint">The map's picture now was not made from this design.</p>
          }
          <div class="actions">
            @if (canUse()) {
              <button type="button" class="primary" [disabled]="busy()" (click)="useAsBackground()">
                Use as the map's background
              </button>
            }
            <button
              type="button"
              [class.primary]="!canUse()"
              [disabled]="busy()"
              (click)="download()"
            >
              Download
            </button>
          </div>
          @if (progress() !== null) {
            <p class="hint" aria-live="polite">Generating... {{ progress() }}%</p>
          }
          @if (note(); as done) {
            <p class="note" aria-live="polite">{{ done }}</p>
          }
        </section>
        <section class="editor" aria-label="The background's editor">
          <app-background-designer
            [history]="history"
            [(selected)]="selected"
            [(marked)]="marked"
            [(view)]="view"
          />
        </section>
      </div>
      <ng-template #bank let-f>
        <div class="pair">
          <label class="field"
            >Bank
            <app-material-select
              label="Bank"
              none="None"
              [value]="f.bank"
              (chosen)="setFeature(f.id, { bank: $event })"
            />
          </label>
          <label class="field"
            >Bank width
            <input
              type="number"
              aria-label="Bank width in squares"
              min="0"
              step="0.1"
              [value]="f.bankWidth"
              (change)="setFeature(f.id, { bankWidth: +valueOf($event) })"
            />
          </label>
        </div>
      </ng-template>
    </main>
  `,
  styles: `
    /* As wide as the window: the editor takes what the settings leave. */
    main {
      --page-width: 100vw;
    }
    .layout {
      display: flex;
      align-items: flex-start;
      gap: var(--space-md);
    }
    section {
      box-sizing: border-box;
      padding: var(--space-lg);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel);
    }
    .side {
      flex: 0 0 21rem;
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .side h2 {
      margin: var(--space-sm) 0 0;
      font-size: var(--text-md);
    }
    .side h2:first-child {
      margin-top: 0;
    }
    .editor {
      flex: 1 1 0;
      min-width: 0;
      position: sticky;
      top: var(--space-md);
    }
    .pair {
      display: flex;
      gap: var(--space-sm);
    }
    .pair .field {
      flex: 1;
      min-width: 0;
    }
    .features {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .features li {
      display: flex;
      align-items: center;
      gap: 2px;
      border-radius: var(--radius-sm);
    }
    .features li.chosen {
      background: var(--panel-strong);
    }
    .features .name {
      flex: 1;
      min-width: 0;
      text-align: left;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      border-color: transparent;
      background: transparent;
    }
    .icon {
      min-width: 2rem;
      padding: 0 var(--space-xs);
    }
    .modes {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .modes .check {
      margin-left: var(--space-sm);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
    }
    .hint,
    .note {
      margin: 0;
    }
    /* A narrow window: the settings over the editor. */
    @media (max-width: 900px) {
      .layout {
        flex-direction: column;
        align-items: stretch;
      }
      .side {
        flex: none;
      }
      .editor {
        position: static;
      }
    }
  `,
})
export class BackgroundGeneratorPage {
  /** The map the background is for, from the address (`?map=`); none when opened on its own. */
  readonly map = input<string>();

  private readonly store = inject(BoardStore);
  private readonly mapCommands = inject(MapCommands);
  private readonly pictures = inject(PictureUploads);
  private readonly rendering = inject(BackgroundRendering);
  private readonly designs = inject(BackgroundDesigns);

  protected readonly max = MAX_BACKGROUND_SQUARES;
  protected readonly squares = squares;
  protected readonly valueOf = valueOf;
  protected readonly checkedOf = checkedOf;
  protected readonly reorder = reorder;
  protected readonly kindNames = KIND_NAMES;
  protected readonly boundaryStyles = BOUNDARY_STYLES;

  /** The design being made and its steps, shared with the editor. */
  readonly history = new DesignHistory(draft());
  /** The design as it is now. */
  readonly design = this.history.design;
  /** The ground's settings. */
  readonly base = computed(() => this.design().base);
  /** The chosen feature's id; null for none. */
  protected readonly selected = signal<string | null>(null);
  /** How the editor is zoomed and moved. */
  protected readonly view = signal<View>(FITTED);

  /** The map named in the address, once the board has it; null without one, or while the board loads. */
  protected readonly target = computed(
    () => this.store.board()?.maps.find((m) => m.id === this.map()) ?? null,
  );
  /** Whether the background can go straight onto the map: the GM's, opened from it. */
  protected readonly canUse = computed(() => this.store.isGm() && this.target() !== null);
  /** The size of the target map's board, in squares; null without one. */
  private readonly boardSquares = computed(() => {
    const map = this.target();
    return map
      ? { width: squares(map.worldWidth / SQUARE), height: squares(map.worldHeight / SQUARE) }
      : null;
  });
  /** The board's size, when the design is not of it: offered to match. */
  protected readonly boardDiffers = computed(() => {
    const board = this.boardSquares();
    const base = this.base();
    return board && (board.width !== base.widthSquares || board.height !== base.heightSquares)
      ? board
      : null;
  });
  protected readonly amountPercent = computed(() => Math.round(this.base().patchAmount * 100));
  /** The patch size slider's ends: halving and doubling steps, a quarter to four times the usual size. */
  protected readonly patchSteps = {
    least: Math.log2(PATCH_SIZES.least),
    most: Math.log2(PATCH_SIZES.most),
  };
  /** Where the patch size is on its slider, which halves and doubles it in even steps. */
  protected readonly patchSizeStep = computed(() => Math.log2(this.base().patchSize ?? 1));
  protected readonly patchSizePercent = computed(() =>
    Math.round((this.base().patchSize ?? 1) * 100),
  );
  /** The features as the list shows them: the topmost (drawn last) first. */
  protected readonly listed = computed(() => [...this.design().features].reverse());
  /** The chosen feature; null for none. */
  protected readonly chosen = computed(
    () => this.design().features.find((f) => f.id === this.selected()) ?? null,
  );
  /** The chosen feature's marked point; null for none. */
  protected readonly marked = signal<number | null>(null);
  /** The marked point of a feature that has a width, and its width there; null otherwise. */
  protected readonly markedWidth = computed(() => {
    const feature = this.chosen();
    const index = this.marked();
    const point = index === null ? undefined : feature?.curve.points[index];
    return feature && point && 'width' in feature
      ? { index: index!, width: point.width ?? feature.width }
      : null;
  });
  /** Whether the chosen feature has points of a width of their own. */
  protected readonly hasOwnWidths = computed(
    () => this.chosen()?.curve.points.some((p) => p.width !== undefined) ?? false,
  );

  /** The map the page was last started from, so it is started from once. */
  private openedFor: string | null = null;
  /** The picture the map's design was used for last; null when not known. */
  private readonly designImage = signal<string | null>(null);
  /** Whether the map's picture is not the one made from its design last (the GM chose another since). */
  protected readonly otherPicture = computed(() => {
    const image = this.designImage();
    return image !== null && this.target()?.mapImageId !== image;
  });

  /** Percent done while generating, null otherwise. */
  protected readonly progress = signal<number | null>(null);
  protected readonly busy = computed(() => this.progress() !== null);
  protected readonly error = signal<string | null>(null);
  /** What was done last, to say so. */
  protected readonly note = signal<string | null>(null);

  /** What the finished picture is for: the map it can go onto, or why it cannot. */
  protected readonly useHint = computed(() => {
    const map = this.target();
    if (map && this.canUse()) {
      return map.mapImageId
        ? `It replaces the picture of ${map.name}, and the board takes its size.`
        : `It becomes the picture of ${map.name}, and the board takes its size.`;
    }
    if (!this.map()) {
      return "Download it, and choose it as a map's picture in the Map panel; opened from the Map panel, it goes straight onto the map.";
    }
    if (this.store.board() === null && tabParticipant()) {
      return 'The board is still loading.';
    }
    return map
      ? "Only the game master can make it the map's background; download it instead."
      : 'That map is not in this campaign; download the picture instead.';
  });

  constructor() {
    // This page is open to everybody, so nothing has restored the login after a reload; a tab in no campaign stays so.
    if (tabParticipant()) {
      void this.store.restore();
    }
    effect(() => writeJson(DRAFT_KEY, this.design()));
    // Once the board has the map: its design for its GM, otherwise the board's size.
    effect(() => {
      const map = this.target();
      if (map && this.openedFor !== map.id) {
        this.openedFor = map.id;
        untracked(() => void this.open(map.id));
      }
    });
  }

  /** Starts from the map: its design where its GM has one, otherwise the ground as last made, the board's size. */
  private async open(mapId: string): Promise<void> {
    if (this.store.isGm()) {
      try {
        const stored = await this.designs.load(mapId);
        if (stored) {
          this.history.reset(stored.design);
          this.designImage.set(stored.imageId);
          this.selected.set(null);
          return;
        }
      } catch {
        // Without its design, the page starts from what it has.
      }
    }
    const board = this.boardSquares();
    if (board) {
      this.history.reset(
        designOf({ ...this.base(), widthSquares: board.width, heightSquares: board.height }),
      );
      this.selected.set(null);
    }
  }

  /** A change of the design, a step of its own. */
  protected change(next: BackgroundDesign): void {
    this.history.change(next);
  }

  /** The ground's settings changed, each kept within its limits. */
  protected setBase(changes: Partial<BackgroundSettings>): void {
    const design = this.design();
    this.change({ ...design, base: usableBase({ ...design.base, ...changes }) });
  }

  /** A feature's settings changed, each kept within its limits. */
  protected setFeature(id: string, changes: Record<string, unknown>): void {
    this.change(
      changeFeature(this.design(), id, (f) => usableFeature({ ...f, ...changes }, 0) ?? f),
    );
  }

  /** The feature drawn smooth through its points, or with handles. */
  protected setCurveMode(feature: Feature, mode: CurveMode): void {
    this.change(changeFeature(this.design(), feature.id, (f) => setMode(f, mode)));
  }

  /** A road, river or boundary made to go round, or to end. */
  protected setClosed(feature: Feature, closed: boolean): void {
    this.setFeature(feature.id, { curve: { ...feature.curve, closed } });
  }

  /** The feature's width at one of its points: of its own, eased to and from its neighbors'. */
  protected setPointWidthAt(feature: Feature, index: number, width: number): void {
    if (Number.isFinite(width) && width > 0) {
      this.change(
        changeFeature(this.design(), feature.id, (f) =>
          setPointWidth(f, index, Math.min(20, Math.max(0.05, width))),
        ),
      );
    }
  }

  /** The feature as wide all along as its own width. */
  protected sameWidth(feature: Feature): void {
    this.change(changeFeature(this.design(), feature.id, (f) => sameWidthAllAlong(f)));
  }

  protected deleteFeature(id: string): void {
    this.change(removeFeature(this.design(), id));
    if (this.selected() === id) {
      this.selected.set(null);
    }
  }

  /** What the list calls a feature: its name, or its kind and how manieth of its kind it is. */
  protected nameOf(feature: Feature): string {
    if (feature.name) {
      return feature.name;
    }
    const same = this.design().features.filter((f) => f.kind === feature.kind);
    const kind =
      feature.kind === 'boundary'
        ? BOUNDARY_STYLES.find((b) => b.id === feature.style)!.label
        : KIND_NAMES[feature.kind];
    return same.length > 1 ? `${kind} ${same.indexOf(feature) + 1}` : kind;
  }

  /** A seed for the next design: random, but never the same as the current one. */
  protected nextSeed(): number {
    const seed = newSeed();
    return seed === this.base().seed ? (seed + 1) >>> 0 : seed;
  }

  /** Generates the picture and makes it the background of the map the page was opened from. */
  protected async useAsBackground(): Promise<void> {
    const map = this.target();
    if (!map) {
      return;
    }
    const design = this.design();
    const campaign = this.store.me()?.sessionId;
    const isLatest = this.pictures.choose(pictureOfMap(map.id));
    const file = await this.generate(design);
    if (!file || this.store.me()?.sessionId !== campaign) {
      return; // or it was for the campaign left since
    }
    let imageId: string | null;
    try {
      imageId = await this.mapCommands.setMapImage(file, map.id, undefined, isLatest);
    } catch (e) {
      this.error.set(uploadFailure('background', e));
      return;
    }
    if (!imageId) {
      this.note.set(`Another picture was chosen for ${map.name} meanwhile.`);
      return;
    }
    this.note.set(`Now the background of ${map.name}.`);
    try {
      await this.designs.save(map.id, design, imageId);
      this.designImage.set(imageId);
    } catch {
      this.error.set(
        `The picture is the background of ${map.name}, but its design could not be kept to open again.`,
      );
    }
  }

  /** Generates the picture and saves it as a file. */
  protected async download(): Promise<void> {
    const file = await this.generate(this.design());
    if (file) {
      downloadBlob(file.name, file);
      this.note.set(`Downloaded ${file.name}.`);
    }
  }

  /** Renders the whole picture at full size, showing the progress; null when it could not. */
  private async generate(design: BackgroundDesign): Promise<File | null> {
    this.error.set(null);
    this.note.set(null);
    this.progress.set(0);
    try {
      return await this.rendering.generate(design, (done) =>
        this.progress.set(Math.round(done * 100)),
      );
    } catch {
      this.error.set('Could not generate the background; try a smaller size.');
      return null;
    } finally {
      this.progress.set(null);
    }
  }
}
