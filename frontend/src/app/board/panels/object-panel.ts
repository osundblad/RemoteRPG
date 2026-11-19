import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { THUMBNAIL_SIZE } from '../../core/api.service';
import {
  ImageInfo,
  ImageUrlBuilder,
  MapObject,
  MAX_VISION_RADIUS,
  UpdateObjectCommand,
} from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { Icon } from '../../ui/icon';
import { DescriptionTip } from '../description-tip';
import { DescriptionView } from '../description-view';
import { ImageColorSelector } from '../image-color-selector';
import { solidColor } from '../color-box';
import { ObjectMenu, ObjectMenuChoice, restacked } from '../object-menu';

/** How opaque darkness starts, so that the players see the floor where their PCs see into it. */
export const DARKNESS_OPACITY = 0.6;

/** What the add-object form produces; the page uploads the picture if needed and places the object. */
export interface NewObject {
  name: string;
  width: number;
  height: number;
  /** A disc {@link width} squares across; {@link height} is then the same. */
  round: boolean;
  /** An image to upload first, or an existing object image to reuse; at most one is set, none for a plain shape. */
  image: File | null;
  imageId: string | null;
  /** As #rrggbb; the object is drawn in it when it has no image. */
  color: string;
}

/** A picture uploaded for the selected object, to set once stored. */
export interface ObjectPictureFile {
  objectId: string;
  file: File;
}

/** The drag data type of an object row, so only object rows can be dropped on object rows. */
const OBJECT_TYPE = 'application/x-rrpg-object';
/** With more objects than this, a filter field is offered above the list, as for tokens. */
export const OBJECT_FILTER_FROM = 10;

const MIN_SIZE = 0.1;
const MAX_SIZE = 50;

/**
 * The objects on the shown map; hovering a row shows the object's description, and the selected object's description
 * is shown below the list. The GM also gets a form for placing a new object and, from a row's edit button, the editor
 * of an object (name, description, picture, shape and size, rotation, whether players may move and turn it, whether
 * they can see it and whether it blocks the PCs' view). The list is the stacking order: objects higher up are drawn
 * on top, and the GM restacks them by dragging a row (or with the arrow keys on its grip). Players, with
 * {@link readOnly}, only see the objects revealed to them.
 */
@Component({
  selector: 'app-object-panel',
  imports: [DescriptionTip, DescriptionView, Icon, ImageColorSelector, ObjectMenu],
  template: `
    @if (menuTarget(); as target) {
      <app-object-menu
        [objectLabel]="target.object.name ?? ''"
        [atFront]="target.atFront"
        [atBack]="target.atBack"
        [x]="menu()!.x"
        [y]="menu()!.y"
        (chosen)="menuChosen(target.object.id, $event)"
        (closed)="menu.set(null)"
      />
    }
    @if (objects().length > filterFrom) {
      <input
        type="search"
        class="filter"
        placeholder="Filter objects"
        aria-label="Filter objects"
        [value]="filter()"
        (input)="filter.set(inputValue($event))"
      />
    }
    @if (objects().length === 0) {
      <p class="hint">No objects on this map.</p>
    } @else {
      <div
        class="list"
        role="list"
        aria-label="Objects"
        [attr.title]="readOnly() ? null : 'Objects higher up are drawn on top of those below'"
      >
        @for (o of shown(); track o.id) {
          <div
            #row
            role="listitem"
            class="row"
            [attr.draggable]="readOnly() ? null : 'true'"
            [class.selected]="o.id === selected()?.id || marked().has(o.id)"
            [class.unrevealed]="!o.revealed"
            [class.drop-before]="dropAt()?.id === o.id && !dropAt()?.after"
            [class.drop-after]="dropAt()?.id === o.id && dropAt()?.after"
            [attr.aria-current]="o.id === selected()?.id ? 'true' : null"
            (dragstart)="onDragStart($event, o)"
            (dragover)="onDragOver($event, o)"
            (dragleave)="onDragLeave($event, o)"
            (drop)="onDrop($event, o)"
            (dragend)="dropAt.set(null)"
            (contextmenu)="openMenu($event, o)"
          >
            <app-description-tip [anchor]="row" [description]="o.description" />
            @if (!readOnly()) {
              <span
                class="grip"
                role="button"
                tabindex="0"
                [attr.aria-label]="'Move ' + o.name + ' up or down'"
                title="Drag to draw it above or below other objects, or use the arrow keys"
                (keydown.arrowup)="nudge($event, o, -1)"
                (keydown.arrowdown)="nudge($event, o, 1)"
              >
                <app-icon name="grip" [size]="12" />
              </span>
            }
            <button
              type="button"
              class="pick"
              [attr.aria-label]="'Select ' + o.name"
              (click)="pick($event, o)"
              (dblclick)="centered.emit(o)"
            >
              @if (o.imageId) {
                <img
                  class="swatch"
                  [src]="imageUrl()(o.imageId, thumbnailSize)"
                  alt=""
                  loading="lazy"
                />
              } @else {
                <span
                  class="swatch plain color-box"
                  [class.round]="o.round"
                  [style.--color]="o.color"
                  [style.--color-solid]="solidColor(o.color)"
                ></span>
              }
              <span class="name">{{ o.name }}</span>
            </button>
            @if (!readOnly()) {
              <button
                type="button"
                class="action"
                [attr.aria-label]="(o.revealed ? 'Hide ' : 'Reveal ') + targetsName(o)"
                [title]="
                  o.revealed
                    ? 'Shown to the players. Click to hide it from them.'
                    : 'Hidden from the players. Click to reveal it to them.'
                "
                (click)="reveal(o)"
              >
                <app-icon [name]="o.revealed ? 'eye' : 'eye-off'" [size]="14" />
              </button>
              <button
                type="button"
                class="action"
                [class.active]="o.id === editingId()"
                [attr.aria-label]="'Edit ' + o.name"
                [attr.aria-pressed]="o.id === editingId()"
                title="Edit the name, description and look"
                (click)="editRequested.emit(o)"
              >
                <app-icon name="edit" [size]="14" />
              </button>
            }
            <button
              type="button"
              class="action"
              [attr.aria-label]="'Center map on ' + o.name"
              title="Center the map on it"
              (click)="centered.emit(o)"
            >
              <app-icon name="locate" [size]="14" />
            </button>
            @if (!readOnly()) {
              <button
                type="button"
                class="action trash"
                [attr.aria-label]="'Delete ' + targetsName(o)"
                title="Delete the object"
                (click)="removed.emit(targets(o))"
              >
                <app-icon name="trash" [size]="14" />
              </button>
            }
          </div>
        }
        @if (filter() && shown().length === 0) {
          <p class="hint">No object matches.</p>
        }
      </div>
    }

    @if (!readOnly()) {
      <div class="new">
        <button
          type="button"
          class="small"
          aria-label="New object"
          [class.active]="adding()"
          [attr.aria-pressed]="adding()"
          title="Place an image on the map, like a table or a chest"
          (click)="toggleAdding()"
        >
          + Object
        </button>
        <button
          type="button"
          class="small"
          title="Objects made on the object generator page: placed hidden in the middle of your view"
          (click)="importFile.click()"
        >
          Import objects (zip)
        </button>
        <input
          #importFile
          type="file"
          hidden
          accept=".zip,application/zip"
          aria-label="Objects zip file"
          (change)="onImport($event)"
        />
      </div>
      <p class="make">
        <a href="#/objects">Make objects</a> on the object generator page, or find pictures in the
        <a href="#/library">image library</a>.
      </p>
    }

    @if (selected(); as o) {
      @if (readOnly() || o.id !== editingId()) {
        <fieldset class="view">
          <legend>{{ o.name }}</legend>
          <app-description-view [text]="o.description" />
        </fieldset>
      } @else {
        <fieldset>
          <legend>Edit {{ o.name }}</legend>
          <label class="field"
            >Name
            <input maxlength="50" [value]="o.name" (change)="onName(o, $event)" />
          </label>
          <label class="field"
            >Description
            <textarea
              rows="5"
              maxlength="2000"
              [value]="o.description ?? ''"
              (change)="onDescription(o, $event)"
            ></textarea>
          </label>
          <p class="hint">
            Shown to the players once the object is revealed. Markdown: **bold**, *italic*, - lists,
            [links](url).
          </p>
          <app-image-color-selector
            imageType="OBJECT"
            [colorTitle]="colorTitle"
            [loadImages]="loadObjectImages()"
            [imageUrl]="imageUrl()"
            [currentImageId]="o.imageId"
            [resetKey]="o.id"
            [clearable]="!!o.imageId"
            [color]="o.color"
            (fileChosen)="pictureChosen.emit({ objectId: o.id, file: $event })"
            (imageChosen)="changed.emit(command(o, { imageId: $event.id }))"
            (cleared)="changed.emit(command(o, { imageId: null }))"
            (colorChange)="changed.emit(command(o, { color: $event }))"
          />
          <div class="shape" role="radiogroup" aria-label="Shape">
            <label class="field check">
              <input
                type="radio"
                [name]="'shape-' + o.id"
                [checked]="!o.round"
                (change)="changed.emit(command(o, { round: false }))"
              />
              Rectangle
            </label>
            <label class="field check" [title]="circleTitle">
              <input
                type="radio"
                [name]="'shape-' + o.id"
                [checked]="o.round"
                (change)="changed.emit(command(o, { round: true }))"
              />
              Circle
            </label>
          </div>
          <div class="size">
            @if (o.round) {
              <label class="field"
                >Diameter (squares)
                <input
                  type="number"
                  [min]="minSize"
                  [max]="maxSize"
                  step="0.05"
                  [value]="o.width"
                  (change)="onSize(o, 'width', $event)"
                />
              </label>
            } @else {
              <label class="field"
                >Width (squares)
                <input
                  type="number"
                  [min]="minSize"
                  [max]="maxSize"
                  step="0.05"
                  [value]="o.width"
                  (change)="onSize(o, 'width', $event)"
                />
              </label>
              <label class="field"
                >Height (squares)
                <input
                  type="number"
                  [min]="minSize"
                  [max]="maxSize"
                  step="0.05"
                  [value]="o.height"
                  (change)="onSize(o, 'height', $event)"
                />
              </label>
            }
          </div>
          <label class="field"
            >Rotation (degrees)
            <input type="number" step="15" [value]="o.rotation" (change)="onRotation(o, $event)" />
          </label>
          <label class="field" title="How see-through the object is drawn, its image included"
            >Opacity (%)
            <input
              type="number"
              min="10"
              max="100"
              step="10"
              [value]="percent(o.opacity)"
              (change)="onOpacity(o, $event)"
            />
          </label>
          <label class="field check">
            <input
              type="checkbox"
              [checked]="o.playersCanMove"
              (change)="changed.emit(command(o, { playersCanMove: checked($event) }))"
            />
            Players can move and turn it
          </label>
          <label class="field check">
            <input
              type="checkbox"
              [checked]="o.revealed"
              (change)="changed.emit(command(o, { revealed: checked($event) }))"
            />
            Shown to the players
          </label>
          <label
            class="field check"
            title="With fog of war, the PCs cannot see past it, like a boulder or a tall bookcase"
          >
            <input
              type="checkbox"
              [checked]="o.blocksVision"
              (change)="changed.emit(command(o, { blocksVision: checked($event) }))"
            />
            Blocks field of vision
          </label>
          <label
            class="field check"
            title="With fog of war, the PCs see only a few squares into it, from inside or outside, like magical darkness"
          >
            <input
              type="checkbox"
              [checked]="o.visionLimit !== null"
              (change)="onDarkness(o, $event)"
            />
            Darkness
          </label>
          @if (o.visionLimit !== null) {
            <label class="field"
              >Vision inside (squares)
              <input
                type="number"
                min="0"
                [max]="maxVision"
                step="1"
                [value]="o.visionLimit"
                (change)="onVisionLimit(o, $event)"
              />
            </label>
          }
          <button type="button" class="done" (click)="done.emit()">Done</button>
        </fieldset>
      }
    }

    @if (adding()) {
      <fieldset>
        <legend>{{ name().trim() || 'New object' }}</legend>
        <label class="field"
          >Name
          <input
            maxlength="50"
            aria-label="Name"
            [value]="name()"
            (input)="name.set(inputValue($event))"
          />
        </label>
        <app-image-color-selector
          imageType="OBJECT"
          [colorTitle]="colorTitle"
          [loadImages]="loadObjectImages()"
          [imageUrl]="imageUrl()"
          [resetKey]="resetKey()"
          [color]="color()"
          (fileChosen)="chooseFile($event)"
          (imageChosen)="chooseImage($event)"
          (colorChange)="color.set($event)"
        />
        <div class="shape" role="radiogroup" aria-label="Shape">
          <label class="field check">
            <input
              type="radio"
              name="new-object-shape"
              [checked]="!round()"
              (change)="round.set(false)"
            />
            Rectangle
          </label>
          <label class="field check" [title]="circleTitle">
            <input
              type="radio"
              name="new-object-shape"
              [checked]="round()"
              (change)="round.set(true)"
            />
            Circle
          </label>
        </div>
        <div class="size">
          @if (round()) {
            <label class="field"
              >Diameter (squares)
              <input
                type="number"
                [min]="minSize"
                [max]="maxSize"
                step="0.05"
                [value]="width()"
                (input)="width.set(numberValue($event))"
              />
            </label>
          } @else {
            <label class="field"
              >Width (squares)
              <input
                type="number"
                [min]="minSize"
                [max]="maxSize"
                step="0.05"
                [value]="width()"
                (input)="width.set(numberValue($event))"
              />
            </label>
            <label class="field"
              >Height (squares)
              <input
                type="number"
                [min]="minSize"
                [max]="maxSize"
                step="0.05"
                [value]="height()"
                (input)="height.set(numberValue($event))"
              />
            </label>
          }
        </div>
        <p class="hint">New objects are hidden from the players until you reveal them.</p>
        <button type="button" [disabled]="!canAdd()" (click)="submit()">Add to board</button>
      </fieldset>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    p {
      margin: 0;
    }
    .list {
      display: flex;
      flex-direction: column;
      max-height: 14rem;
      overflow-y: auto;
    }
    .filter {
      padding: var(--space-xs) var(--space-sm);
      font-size: var(--text-sm);
    }
    .row {
      display: flex;
      user-select: none;
      align-items: center;
      gap: var(--space-2xs);
      padding-right: var(--space-xs);
      border: 1px solid transparent;
      border-radius: var(--radius-sm);
    }
    .row:hover {
      background: #ffffff0d;
    }
    .row.selected {
      background: #5b7cfa33;
      border-color: var(--accent);
    }
    .row.unrevealed .pick {
      opacity: 0.55;
    }
    .grip {
      flex: none;
      display: inline-flex;
      padding: var(--space-2xs);
      color: var(--muted);
      cursor: grab;
    }
    .grip:hover,
    .grip:focus-visible {
      color: var(--text);
    }
    .pick {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-xs) var(--space-xs);
      text-align: left;
      font-size: var(--text-sm);
      background: none;
      border-color: transparent;
    }
    .action {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: var(--space-xs);
      background: none;
      border-color: transparent;
      color: var(--muted);
    }
    .action:hover,
    .action.active {
      color: var(--text);
    }
    textarea {
      resize: vertical;
      font-family: inherit;
    }
    .done {
      align-self: flex-end;
    }
    .swatch {
      flex: none;
      width: 1rem;
      height: 1rem;
      object-fit: cover;
      border: 1px solid var(--border-strong);
    }
    .swatch.plain {
      box-sizing: border-box;
    }
    .swatch.round {
      border-radius: 50%;
    }
    .name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    fieldset {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
      margin: 0;
      padding: var(--space-sm) var(--space-sm) var(--space-sm);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
    }
    legend {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 600;
    }
    .size {
      display: flex;
      gap: var(--space-sm);
    }
    .shape {
      display: flex;
      gap: var(--space-lg);
    }
    .size .field {
      flex: 1;
      min-width: 0;
    }
    .size input {
      width: 100%;
    }
    .new {
      display: flex;
      gap: var(--space-xs);
    }
    .new button {
      flex: 1;
    }
    .make {
      margin: var(--space-xs) 0 0;
      font-size: var(--text-xs);
      color: var(--muted);
    }
  `,
})
export class ObjectPanel {
  /** For see-through colors in color boxes. */
  protected readonly solidColor = solidColor;

  readonly objects = input.required<readonly MapObject[]>();
  readonly selected = input<MapObject | null>(null);
  /** For players: only the list, and the selected object's description; nothing to change. */
  readonly readOnly = input(false);
  /** The object whose editor is open, instead of its formatted description. */
  readonly editingId = input<string | null>(null);
  /** The edit button of an object. */
  readonly editRequested = output<MapObject>();
  /** The Done button of the editor: back to the formatted description. */
  readonly done = output<void>();
  /** Loads the campaign's object images on demand, for reusing an existing picture. */
  readonly loadObjectImages = input<() => Promise<readonly ImageInfo[]>>(() => Promise.resolve([]));
  readonly imageUrl = input<ImageUrlBuilder>(() => '');

  /** An object picked in the list, to select; null to clear the selection for a new object. */
  readonly picked = output<string | null>();
  readonly centered = output<MapObject>();
  /** The trash button: its object, or every selected object when it is one of several selected. */
  readonly removed = output<MapObject[]>();
  readonly added = output<NewObject>();
  /** A zip from the object generator page, to import onto the map. */
  readonly imported = output<File>();
  readonly changed = output<UpdateObjectCommand>();
  readonly rotated = output<{ objectId: string; rotation: number }>();
  readonly pictureChosen = output<ObjectPictureFile>();
  /** The objects restacked: every id, the top one first. */
  readonly reordered = output<string[]>();
  /** An object to copy, from its right-click menu. */
  readonly duplicated = output<string>();

  protected readonly thumbnailSize = THUMBNAIL_SIZE;
  protected readonly minSize = MIN_SIZE;
  protected readonly maxSize = MAX_SIZE;
  protected readonly maxVision = MAX_VISION_RADIUS;

  /** The objects as listed: the one drawn on top first. */
  protected readonly stack = computed(() => [...this.objects()].reverse());
  protected readonly filterFrom = OBJECT_FILTER_FROM;
  protected readonly filter = signal('');
  /** The rows listed: those whose name matches the filter, when there are enough objects for one. */
  protected readonly shown = computed(() => {
    const needle =
      this.objects().length > OBJECT_FILTER_FROM ? this.filter().trim().toLowerCase() : '';
    return needle
      ? this.stack().filter((o) => (o.name ?? '').toLowerCase().includes(needle))
      : this.stack();
  });
  /**
   * The GM's selection in the list: Ctrl/Cmd+click adds or takes away one object, Shift+click a range from the last
   * one clicked. The eye and trash buttons of a selected row act on all of them. The selection on the map follows
   * the last one clicked.
   */
  protected readonly marked = signal<ReadonlySet<string>>(new Set());
  private anchorId: string | null = null;
  /** The object this list last asked to select, so a selection made on the map can be told apart. */
  private pickedHere: string | null = null;
  /** Where a row dragged over another one would land, for the drop marker. */
  protected readonly dropAt = signal<{ id: string; after: boolean } | null>(null);

  /** The row the GM right-clicked, for its front and back menu, and where. */
  protected readonly menu = signal<{ id: string; x: number; y: number } | null>(null);
  /** Closes by itself when the object goes away. */
  protected readonly menuTarget = computed(() => {
    const menu = this.menu();
    const objects = this.objects();
    const index = menu ? objects.findIndex((o) => o.id === menu.id) : -1;
    if (index < 0) {
      return null;
    }
    return { object: objects[index], atBack: index === 0, atFront: index === objects.length - 1 };
  });

  protected readonly adding = signal(false);
  protected readonly name = signal('');
  protected readonly width = signal(1);
  protected readonly height = signal(1);
  protected readonly round = signal(false);
  /** New objects start with the first color of the object palette. */
  protected readonly color = signal(inject(SettingsService).objectPaletteColors()[0]);
  protected readonly colorTitle = 'The color of the object when it has no image';
  protected readonly circleTitle = 'A disc as wide as the diameter; the image is cut to a circle';
  private readonly image = signal<File | null>(null);
  private readonly imageId = signal<string | null>(null);
  /** Bumped after each add, so the image selector forgets the name it was showing. */
  protected readonly resetKey = signal(0);

  protected readonly canAdd = computed(
    () =>
      !!this.name().trim() && validSize(this.width()) && (this.round() || validSize(this.height())),
  );

  protected onImport(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Cleared, so choosing the same file again imports it again.
    input.value = '';
    if (file) {
      this.imported.emit(file);
    }
  }

  constructor() {
    // Selecting an object closes the add form, so clearing the selection later does not bring it back.
    effect(() => {
      if (this.selected()) {
        this.adding.set(false);
      }
    });
    // Selecting an object elsewhere (on the map) starts the list selection over with just that one.
    effect(() => {
      const id = this.selected()?.id ?? null;
      untracked(() => {
        if (id === null) {
          this.marked.set(new Set());
        } else if (id !== this.pickedHere || !this.marked().has(id)) {
          this.marked.set(new Set([id]));
          this.anchorId = id;
        }
      });
    });
  }

  /** A click on a row's name: selects just it, or with Ctrl/Cmd or Shift adds to the GM's selection. */
  protected pick(event: MouseEvent, o: MapObject): void {
    const ids = this.shown().map((s) => s.id);
    if (!this.readOnly() && event.shiftKey && this.anchorId && ids.includes(this.anchorId)) {
      const [from, to] = [ids.indexOf(this.anchorId), ids.indexOf(o.id)].sort((a, b) => a - b);
      this.marked.set(new Set(ids.slice(from, to + 1)));
      this.pickFromList(o.id);
    } else if (!this.readOnly() && (event.ctrlKey || event.metaKey)) {
      const marked = new Set(this.marked());
      this.anchorId = o.id;
      if (marked.delete(o.id)) {
        this.marked.set(marked);
        if (this.selected()?.id === o.id) {
          this.pickFromList([...marked].at(-1) ?? null);
        }
      } else {
        this.marked.set(marked.add(o.id));
        this.pickFromList(o.id);
      }
    } else {
      this.anchorId = o.id;
      this.marked.set(new Set([o.id]));
      this.pickFromList(o.id);
    }
  }

  private pickFromList(id: string | null): void {
    this.pickedHere = id;
    this.picked.emit(id);
  }

  /** The objects a row's eye and trash buttons act on: every selected one listed, if it is one of several. */
  protected targets(o: MapObject): MapObject[] {
    const marked = this.marked();
    if (marked.size < 2 || !marked.has(o.id)) {
      return [o];
    }
    return this.shown().filter((s) => marked.has(s.id));
  }

  protected targetsName(o: MapObject): string {
    const count = this.targets(o).length;
    return count > 1 ? `${count} objects` : (o.name ?? '');
  }

  /** Reveals the row's object, or hides it, with the others selected along with it. */
  protected reveal(o: MapObject): void {
    const revealed = !o.revealed;
    for (const target of this.targets(o)) {
      if (target.revealed !== revealed) {
        this.changed.emit(this.command(target, { revealed }));
      }
    }
  }

  protected toggleAdding(): void {
    const next = !this.adding();
    if (next) {
      this.picked.emit(null);
    }
    this.adding.set(next);
  }

  protected chooseFile(file: File): void {
    this.image.set(file);
    this.imageId.set(null);
    if (!this.name().trim()) {
      this.name.set(file.name.replace(/\.[^.]+$/, '').slice(0, 50));
    }
  }

  protected chooseImage(image: ImageInfo): void {
    this.imageId.set(image.id);
    this.image.set(null);
    if (!this.name().trim()) {
      this.name.set(image.name.slice(0, 50));
    }
  }

  protected submit(): void {
    if (!this.canAdd()) {
      return;
    }
    const width = roundSize(this.width());
    this.added.emit({
      name: this.name().trim(),
      width,
      height: this.round() ? width : roundSize(this.height()),
      round: this.round(),
      image: this.image(),
      imageId: this.imageId(),
      color: this.color(),
    });
    this.name.set('');
    this.image.set(null);
    this.imageId.set(null);
    this.resetKey.update((n) => n + 1);
  }

  /** The update command for an object with some fields changed. */
  protected command(o: MapObject, change: Partial<UpdateObjectCommand>): UpdateObjectCommand {
    return {
      objectId: o.id,
      name: o.name ?? '',
      imageId: o.imageId,
      width: o.width,
      height: o.height,
      playersCanMove: o.playersCanMove,
      revealed: o.revealed,
      blocksVision: o.blocksVision,
      round: o.round,
      color: o.color,
      description: o.description ?? '',
      visionLimit: o.visionLimit,
      opacity: o.opacity,
      ...change,
    };
  }

  protected onDescription(o: MapObject, event: Event): void {
    const description = (event.target as HTMLTextAreaElement).value.trim();
    if (description !== (o.description ?? '')) {
      this.changed.emit(this.command(o, { description }));
    }
  }

  protected onName(o: MapObject, event: Event): void {
    const input = event.target as HTMLInputElement;
    const name = input.value.trim();
    if (!name) {
      input.value = o.name ?? '';
      return;
    }
    if (name !== o.name) {
      this.changed.emit(this.command(o, { name }));
    }
  }

  protected onSize(o: MapObject, side: 'width' | 'height', event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value);
    if (!validSize(value)) {
      input.value = String(o[side]);
      return;
    }
    this.changed.emit(this.command(o, { [side]: roundSize(value) }));
  }

  /**
   * Turns darkness on, at first with no vision inside it, or off again. Darkness starts see-through, so the players
   * see the floor where their PCs see into it; an object the GM has already faded keeps its opacity.
   */
  protected onDarkness(o: MapObject, event: Event): void {
    if (!this.checked(event)) {
      this.changed.emit(this.command(o, { visionLimit: null }));
      return;
    }
    const opacity = o.opacity === 1 ? DARKNESS_OPACITY : o.opacity;
    this.changed.emit(this.command(o, { visionLimit: 0, opacity }));
  }

  protected percent(opacity: number): number {
    return Math.round(opacity * 100);
  }

  /** A percentage from 10 to 100; anything else puts back the current opacity. */
  protected onOpacity(o: MapObject, event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value);
    if (input.value.trim() === '' || !Number.isFinite(value) || value < 10 || value > 100) {
      input.value = String(this.percent(o.opacity));
      return;
    }
    this.changed.emit(this.command(o, { opacity: Math.round(value) / 100 }));
  }

  /** A whole number of squares from 0 to the longest vision; anything else puts back the current limit. */
  protected onVisionLimit(o: MapObject, event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value);
    if (
      input.value.trim() === '' ||
      !Number.isInteger(value) ||
      value < 0 ||
      value > MAX_VISION_RADIUS
    ) {
      input.value = String(o.visionLimit);
      return;
    }
    this.changed.emit(this.command(o, { visionLimit: value }));
  }

  protected onRotation(o: MapObject, event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value);
    if (!Number.isFinite(value)) {
      input.value = String(o.rotation);
      return;
    }
    const rotation = (((Math.round(value * 100) / 100) % 360) + 360) % 360;
    input.value = String(rotation);
    this.rotated.emit({ objectId: o.id, rotation });
  }

  protected onDragStart(event: DragEvent, o: MapObject): void {
    if (!event.dataTransfer) {
      return;
    }
    event.dataTransfer.setData(OBJECT_TYPE, o.id);
    event.dataTransfer.effectAllowed = 'move';
  }

  protected onDragOver(event: DragEvent, o: MapObject): void {
    if (!event.dataTransfer?.types.includes(OBJECT_TYPE)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    this.dropAt.set({ id: o.id, after: isLowerHalf(event) });
  }

  protected onDragLeave(event: DragEvent, o: MapObject): void {
    const row = event.currentTarget as HTMLElement;
    if (this.dropAt()?.id === o.id && !row.contains(event.relatedTarget as Node | null)) {
      this.dropAt.set(null);
    }
  }

  protected onDrop(event: DragEvent, target: MapObject): void {
    this.dropAt.set(null);
    const id = event.dataTransfer?.getData(OBJECT_TYPE);
    if (!id) {
      return;
    }
    event.preventDefault();
    this.emitOrder(
      movedTo(
        this.stack().map((o) => o.id),
        id,
        target.id,
        isLowerHalf(event),
      ),
    );
  }

  protected nudge(event: Event, o: MapObject, delta: -1 | 1): void {
    event.preventDefault();
    const shown = this.shown().map((s) => s.id);
    const neighbour = shown[shown.indexOf(o.id) + delta];
    const ids = this.stack().map((s) => s.id);
    if (neighbour) {
      this.emitOrder(movedTo(ids, o.id, neighbour, delta > 0));
    }
  }

  /** A right click on a row, for the GM: selects it and opens its menu. */
  protected openMenu(event: MouseEvent, o: MapObject): void {
    if (this.readOnly()) {
      return;
    }
    event.preventDefault();
    this.picked.emit(o.id);
    this.menu.set({ id: o.id, x: event.clientX, y: event.clientY });
  }

  protected menuChosen(id: string, choice: ObjectMenuChoice): void {
    if (choice === 'duplicate') {
      this.duplicated.emit(id);
      return;
    }
    this.emitOrder(
      restacked(
        this.objects().map((o) => o.id),
        id,
        choice,
      ),
    );
  }

  private emitOrder(topFirst: string[]): void {
    const current = this.stack().map((o) => o.id);
    if (topFirst.some((id, i) => id !== current[i])) {
      this.reordered.emit(topFirst);
    }
  }

  protected inputValue(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected numberValue(event: Event): number {
    return Number((event.target as HTMLInputElement).value);
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}

/** {@code ids} with {@code id} moved just before (or after) {@code target}. */
export function movedTo(
  ids: readonly string[],
  id: string,
  target: string,
  after: boolean,
): string[] {
  if (id === target || !ids.includes(id) || !ids.includes(target)) {
    return [...ids];
  }
  const rest = ids.filter((other) => other !== id);
  const index = rest.indexOf(target) + (after ? 1 : 0);
  return [...rest.slice(0, index), id, ...rest.slice(index)];
}

function isLowerHalf(event: DragEvent): boolean {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return event.clientY > rect.top + rect.height / 2;
}

function validSize(value: number): boolean {
  return Number.isFinite(value) && value >= MIN_SIZE && value <= MAX_SIZE;
}

function roundSize(value: number): number {
  return Math.round(value * 100) / 100;
}
