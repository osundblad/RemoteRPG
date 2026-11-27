import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { THUMBNAIL_SIZE } from '../../core/api-urls';
import { keyLabel, SettingsService } from '../../core/settings.service';
import { isTyping } from '../typing';
import { Floor, ImageInfo, LibraryImage } from '../../core/models';
import { FLOOR_TEXTURES } from '../../backgrounds/floor-tile';
import { LibraryPicker } from '../../library/library-picker';
import { BoardActions } from '../../pages/board/board-actions';
import {
  BoardFloors,
  FloorLook,
  MAX_SOFT_EDGE,
  MAX_TILE_SQUARES,
  MIN_TILE_SQUARES,
} from '../../pages/board/board-floors';
import { numberOf } from '../../ui/dom-events';
import { Icon } from '../../ui/icon';
import { moveItem, ReorderHandle, ReorderRow, RowReorder } from '../../ui/row-reorder';
import { FloorSwatch } from '../floor-swatch';
import { GRID_SIZE } from '../pixi/board-context';
import { RetryingPicture } from '../../ui/retrying-picture';

/** A setting of a floor as a field: in which unit it is shown, and how far it goes. */
interface LookField {
  key: keyof FloorLook;
  label: string;
  title: string;
  min: number;
  max: number;
  step: number;
  /** How many of the field's units one of the floor's is. */
  unit: number;
}

const FIELDS: readonly LookField[] = [
  {
    key: 'tileSquares',
    label: 'Repeat',
    title: 'How many squares the texture covers before it repeats',
    min: MIN_TILE_SQUARES,
    max: MAX_TILE_SQUARES,
    step: 0.25,
    unit: 1,
  },
  {
    key: 'rotation',
    label: 'Turn °',
    title: 'How far the texture is turned, in degrees',
    min: -360,
    max: 360,
    step: 15,
    unit: 1,
  },
  {
    key: 'offsetX',
    label: 'Shift →',
    title: 'How many squares the texture is shifted to the right',
    min: -40,
    max: 40,
    step: 0.05,
    unit: 1 / GRID_SIZE,
  },
  {
    key: 'offsetY',
    label: 'Shift ↓',
    title: 'How many squares the texture is shifted down',
    min: -40,
    max: 40,
    step: 0.05,
    unit: 1 / GRID_SIZE,
  },
  {
    key: 'softEdge',
    label: 'Soft edge',
    title: 'How many squares in from its edge the floor fades; 0 for a sharp edge',
    min: 0,
    max: MAX_SOFT_EDGE,
    step: 0.25,
    unit: 1,
  },
  {
    key: 'opacity',
    label: 'Opacity %',
    title: 'How solid the floor is, in percent',
    min: 10,
    max: 100,
    step: 5,
    unit: 100,
  },
];

/**
 * The Floors section of the tools panel, below its tools: the textures, the settings of the floor selected or else of the
 * next one, and the map's floors, the top one first. For the GM.
 */
@Component({
  selector: 'app-floor-panel',
  imports: [FloorSwatch, Icon, LibraryPicker, ReorderHandle, ReorderRow, RetryingPicture],
  host: {
    '(document:keydown)': 'onKeydown($event)',
    '(document:keyup)': 'onKeyup($event)',
    '(window:blur)': 'removing.set(false)',
  },
  template: `
    @if (floors.refusal(); as why) {
      <p class="refusal" role="alert">{{ why }}</p>
    }
    <div class="textures" role="group" aria-label="Textures" [class.removing]="removing()">
      @for (material of materials; track material.id) {
        <button
          type="button"
          class="texture"
          [class.active]="isMaterial(material.id)"
          [attr.aria-pressed]="isMaterial(material.id)"
          [attr.aria-label]="material.label"
          [title]="material.label"
          (click)="pickMaterial(material.id)"
        >
          <app-floor-swatch [material]="material" />
        </button>
      }
      <!-- The campaign's own: deleted with a click while the erase key is held, as the GM's own dice buttons. -->
      @for (image of ownTextures(); track image.id) {
        <button
          type="button"
          class="texture own"
          [class.active]="isImage(image.id)"
          [attr.aria-pressed]="isImage(image.id)"
          [attr.aria-label]="removing() ? 'Delete texture ' + image.name : image.name"
          [title]="ownTitle(image)"
          (click)="onOwn(image, $event)"
        >
          <img [appPicture]="actions.imageUrl(image.id, thumbnailSize)" alt="" loading="lazy" />
        </button>
      }
    </div>
    <div class="own">
      <label
        class="file"
        title="Upload a picture as a texture, best one that repeats without a seam"
      >
        <span class="file-button"><app-icon name="image" [size]="14" /> Upload</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          class="sr-only"
          aria-label="Upload a texture"
          (change)="onFile($event)"
        />
      </label>
      <button
        type="button"
        class="small"
        title="Choose a texture from the image library"
        (click)="picking.set(true)"
      >
        Library
      </button>
    </div>
    @if (picking()) {
      <app-library-picker (picked)="fromLibrary($event)" (cancelled)="picking.set(false)" />
    }
    @if (floors.busy(); as name) {
      <p class="hint" role="status">Getting {{ name }}…</p>
    }

    <div class="settings" role="group" [attr.aria-label]="heading()">
      <span class="heading ellipsis" [title]="heading()">{{ heading() }}</span>
      @for (field of fields; track field.key) {
        <label class="setting" [title]="field.title"
          ><span class="ellipsis">{{ field.label }}</span>
          <input
            type="number"
            [min]="field.min"
            [max]="field.max"
            [step]="field.step"
            [value]="shown(field)"
            (change)="set(field, $event)"
          />
        </label>
      }
    </div>

    @if (floors.topFirst(); as list) {
      @if (list.length) {
        <ul class="floors" aria-label="Floors on this map">
          @for (floor of list; track floor.id; let i = $index) {
            <li
              [class.selected]="floor.id === floors.selectedId()"
              [appReorderRow]="reorder"
              [reorderIndex]="i"
              [reorderCount]="list.length"
            >
              <app-reorder-handle compact [label]="'Move ' + floor.name" />
              @if (renaming() === floor.id) {
                <input
                  class="rename"
                  aria-label="Floor name"
                  maxlength="50"
                  [value]="floor.name"
                  #name
                  (keydown.enter)="endRename(floor, name.value)"
                  (keydown.escape)="renaming.set(null)"
                  (blur)="endRename(floor, name.value)"
                />
              } @else {
                <button
                  type="button"
                  class="pick ellipsis"
                  [attr.aria-pressed]="floor.id === floors.selectedId()"
                  [attr.aria-label]="'Select ' + floor.name"
                  [title]="floor.name + ': click to edit it, double-click to rename it'"
                  (click)="pickFloor(floor)"
                  (dblclick)="startRename(floor)"
                  (keydown.f2)="startRename(floor)"
                >
                  {{ floor.name }}
                </button>
                <button
                  type="button"
                  class="trash"
                  [attr.aria-label]="'Delete ' + floor.name"
                  title="Delete the floor"
                  (click)="floors.remove(floor)"
                >
                  <app-icon name="trash" [size]="14" />
                </button>
              }
            </li>
          }
        </ul>
      } @else {
        <p class="hint">No floors on this map.</p>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
    }
    .textures {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(1.8rem, 1fr));
      gap: var(--space-2xs);
      max-height: 11rem;
      overflow-y: auto;
    }
    .texture {
      padding: 0;
      aspect-ratio: 1;
      min-width: 0;
      overflow: hidden;
    }
    .texture.active {
      outline: 2px solid var(--accent-text);
      outline-offset: -2px;
    }
    /* While the erase key is held, the campaign's own textures are taken away with a click; the app's stay. */
    .removing .texture.own {
      outline: 2px solid var(--error-strong);
      outline-offset: -2px;
      cursor: not-allowed;
    }
    .removing .texture.own img {
      opacity: 0.6;
    }
    .texture img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .own {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
    .file-button {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2xs);
      padding: var(--space-2xs) var(--space-sm);
      font-size: var(--text-sm);
      background: var(--field);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      cursor: pointer;
    }
    .file-button:hover {
      border-color: var(--accent);
    }
    .file:has(:focus-visible) .file-button {
      outline: 2px solid var(--accent-text);
      outline-offset: 2px;
    }
    .settings {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
    }
    .heading {
      font-size: var(--text-sm);
      font-weight: 600;
    }
    .setting {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-xs);
      font-size: var(--text-sm);
    }
    .setting span {
      min-width: 0;
    }
    .setting input {
      flex: none;
      width: 3.4rem;
      padding: var(--space-2xs) var(--space-xs);
      font-size: var(--text-sm);
    }
    .floors {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
    }
    .floors li {
      display: flex;
      align-items: center;
      border: 1px solid transparent;
      border-radius: var(--radius-sm);
    }
    .floors li:hover {
      background: var(--tint-hover);
    }
    .floors li.selected {
      background: color-mix(in srgb, var(--accent) 20%, transparent);
      border-color: var(--accent);
    }
    .floors .pick {
      flex: 1;
      min-width: 0;
      padding: var(--space-2xs);
      text-align: left;
      font-size: var(--text-sm);
      background: none;
      border-color: transparent;
    }
    .floors .rename {
      flex: 1;
      min-width: 0;
      padding: var(--space-2xs);
      font-size: var(--text-sm);
    }
    .floors .trash {
      flex: none;
      display: inline-flex;
      padding: var(--space-2xs);
      border: none;
      background: none;
    }
    .refusal {
      margin: 0;
      font-size: var(--text-sm);
      color: var(--warning);
    }
    .hint {
      margin: 0;
      font-size: var(--text-sm);
      color: var(--muted);
    }
  `,
})
export class FloorPanel {
  protected readonly floors = inject(BoardFloors);
  protected readonly actions = inject(BoardActions);

  /** A texture was picked for the next floor: a floor is to be drawn. */
  readonly drawRequested = output<void>();
  /** A floor was picked in the list: it is to be edited. */
  readonly editRequested = output<void>();

  protected readonly materials = FLOOR_TEXTURES;
  protected readonly fields = FIELDS;
  protected readonly thumbnailSize = THUMBNAIL_SIZE;
  protected readonly picking = signal(false);
  /** The floor whose name is being edited. */
  protected readonly renaming = signal<string | null>(null);

  private readonly nameField = viewChild<ElementRef<HTMLInputElement>>('name');

  /** The campaign's textures but for those of the app's own. */
  protected readonly ownTextures = computed(() =>
    (this.floors.textures() ?? []).filter((image) => !image.builtin),
  );

  protected readonly heading = computed(() => this.floors.selected()?.name ?? 'Next floor');

  /** The floors are restacked by dragging a row's grip, or with Alt+Up/Down on it. */
  protected readonly reorder = new RowReorder('application/x-rrpg-floor', (from, to) =>
    this.floors.reorder(
      moveItem(
        this.floors.topFirst().map((floor) => floor.id),
        from,
        to,
      ),
    ),
  );

  constructor() {
    // Afresh each time the section is shown: another GM may have added or deleted textures since.
    void this.floors.refreshTextures();
    effect(() => {
      const field = this.nameField()?.nativeElement;
      field?.focus();
      field?.select();
    });
  }

  protected isMaterial(id: string): boolean {
    const texture = this.floors.texture();
    return 'material' in texture && texture.material === id;
  }

  protected isImage(id: string): boolean {
    const texture = this.floors.texture();
    return 'imageId' in texture && texture.imageId === id;
  }

  protected pickMaterial(material: string): void {
    this.picked();
    void this.floors.pick({ material });
  }

  /** Whether the erase key (the end line or wall / hold to erase shortcut) is held down, outside a field. */
  protected readonly removing = signal(false);
  private readonly settings = inject(SettingsService);
  private readonly eraseKey = computed(() => this.settings.shortcuts().endWall);

  protected ownTitle(image: ImageInfo): string {
    return this.removing()
      ? `Delete texture ${image.name}`
      : `${image.name}; hold ${keyLabel(this.eraseKey())} and click to delete`;
  }

  /**
   * A click on one of the campaign's own textures picks it, or deletes it while the erase key is held. Only a pointer
   * click deletes: pressing the erase key (Space) on a focused texture also clicks it, and that must not delete it.
   */
  protected onOwn(image: ImageInfo, event: MouseEvent): void {
    if (this.removing() && event.detail > 0) {
      void this.floors.deleteTexture(image);
    } else {
      this.pickImage(image);
    }
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (this.isEraseKey(event) && !isTyping(event.target)) {
      this.removing.set(true);
    }
  }

  protected onKeyup(event: KeyboardEvent): void {
    if (this.isEraseKey(event)) {
      this.removing.set(false);
    }
  }

  private isEraseKey(event: KeyboardEvent): boolean {
    const key = this.eraseKey();
    return !!key && event.key.toLowerCase() === key;
  }

  protected pickImage(image: ImageInfo): void {
    this.picked();
    void this.floors.pickOwn(image);
  }

  private picked(): void {
    if (!this.floors.selected()) {
      this.drawRequested.emit();
    }
  }

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // so choosing the same file again asks again
    if (file) {
      this.picked();
      void this.floors.upload(file);
    }
  }

  protected fromLibrary(picture: LibraryImage): void {
    this.picking.set(false);
    this.picked();
    void this.floors.useLibrary(picture);
  }

  /** A setting in the field's unit, to two decimals. */
  protected shown(field: LookField): number {
    return Math.round(this.floors.look()[field.key] * field.unit * 100) / 100;
  }

  protected set(field: LookField, event: Event): void {
    const typed = numberOf(event);
    if (Number.isFinite(typed)) {
      const value =
        field.key === 'rotation'
          ? ((typed % 360) + 360) % 360
          : Math.min(field.max, Math.max(field.min, typed));
      this.floors.setLook({ [field.key]: Math.round((value / field.unit) * 100) / 100 });
    }
    (event.target as HTMLInputElement).value = String(this.shown(field));
  }

  protected pickFloor(floor: Floor): void {
    this.floors.select(floor.id);
    this.editRequested.emit();
  }

  protected startRename(floor: Floor): void {
    this.renaming.set(floor.id);
  }

  protected endRename(floor: Floor, name: string): void {
    if (this.renaming() === floor.id) {
      this.renaming.set(null);
      this.floors.rename(floor.id, name);
    }
  }
}
