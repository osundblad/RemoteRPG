import { FileButton } from '../../ui/file-button';
import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { centerKeys, centerTitle } from '../center-hint';
import { addsToSelection } from '../selection-keys';
import { SettingsService } from '../../core/settings.service';
import { THUMBNAIL_SIZE } from '../../core/api-urls';
import { MapObject } from '../../core/models';
import { ObjectDraft } from '../../core/object-yaml';
import { PendingNewOnMap } from '../../core/pending-new-on-map';
import { BoardActions } from '../../pages/board/board-actions';
import { Icon } from '../../ui/icon';
import { ReorderHandle, ReorderRow, RowReorder } from '../../ui/row-reorder';
import { scrollToSelected } from '../../ui/scroll-into-list';
import { DescriptionTip } from '../description-tip';
import { DescriptionView } from '../description-view';
import { solidColor } from '../color';
import { MAX_STAIRS_TAG, stairsName } from '../stairs-ways';
import { ObjectMenu, ObjectMenuChoice, stackEnds } from '../object-menu';
import { CARD_CORNER_STYLES } from './card-corner-styles';
import { ENTITY_ROW_STYLES, LIST_FILTER_FROM } from './entity-row-styles';
import { NewObjectForm } from './object/new-object-form';
import { ObjectEditor } from './object/object-editor';
import { valueOf } from '../../ui/dom-events';
import { RetryingPicture } from '../../ui/retrying-picture';
import { SteadyDoubleClick } from '../../ui/steady-double-click';

export type { ObjectImage, ObjectPictureFile } from './object/object-editor';
export type { NewObject } from './object/new-object-form';

/**
 * The objects on the shown map; hovering a row shows the object's description, clicking it selects the object, whose
 * description is shown below the list, and double-clicking it also centers the map on it. The GM also gets a form for
 * placing a new object and, from a row's edit button, the editor of an object (name, description, picture, shape and
 * size, rotation, whether players may move and turn it, whether they can see it and whether it blocks the PCs' view).
 * The list is the stacking order: objects higher up are drawn on top, and the GM restacks them by dragging a row's grip
 * (or with Alt+Up/Down on it). Players, with {@link readOnly}, only see the objects revealed to them.
 */
@Component({
  selector: 'app-object-panel',
  imports: [
    SteadyDoubleClick,
    FileButton,
    DescriptionTip,
    DescriptionView,
    Icon,
    NewObjectForm,
    ObjectEditor,
    ObjectMenu,
    ReorderHandle,
    ReorderRow,
    RetryingPicture,
  ],
  template: `
    @if (menuTarget(); as target) {
      <app-object-menu
        [objectLabel]="targetsName(target.object)"
        [count]="target.group.length"
        [atFront]="target.atFront"
        [atBack]="target.atBack"
        [revealed]="target.object.revealed"
        [locked]="target.object.locked"
        [x]="menu()!.x"
        [y]="menu()!.y"
        (chosen)="menuChosen(target, $event)"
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
        (input)="filter.set(valueOf($event))"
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
        @for (o of shown(); track o.id; let i = $index) {
          <div
            #row
            role="listitem"
            class="row"
            [appReorderRow]="reorder"
            [reorderIndex]="i"
            [reorderCount]="shown().length"
            [class.selected]="o.id === selected()?.id || marked().has(o.id)"
            [class.unrevealed]="!o.revealed"
            [attr.aria-current]="o.id === selected()?.id ? 'true' : null"
            (contextmenu)="openMenu($event, o)"
          >
            <app-description-tip [anchor]="row" [description]="o.description" />
            @if (!readOnly()) {
              <app-reorder-handle compact [label]="'Move ' + o.name + ' up or down'" />
            }
            <button
              type="button"
              class="pick"
              [attr.aria-label]="'Select ' + label(o)"
              [title]="centerTitle(o.name ?? '', centerKey())"
              [attr.aria-keyshortcuts]="centerKeys(centerKey())"
              (click)="pick($event, o)"
              (appSteadyDoubleClick)="actions.centerObject(o)"
            >
              @if (o.imageId) {
                <img
                  class="swatch"
                  [appPicture]="actions.imageUrl(o.imageId, thumbnailSize)"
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
              <span class="name">{{ label(o) }}</span>
            </button>
            @if (!readOnly()) {
              <span class="extra">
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
                <button
                  type="button"
                  class="action trash"
                  [attr.aria-label]="'Delete ' + targetsName(o)"
                  title="Delete the object. Ctrl+Delete (Cmd+Delete on a Mac) deletes those selected."
                  (click)="actions.removeObjects(targets(o))"
                >
                  <app-icon name="trash" [size]="14" />
                </button>
              </span>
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
                [class.locked]="o.locked"
                [attr.aria-label]="(o.locked ? 'Unlock ' : 'Lock ') + targetsName(o)"
                [attr.aria-pressed]="o.locked"
                [title]="
                  o.locked
                    ? 'Locked in place: nobody moves it on the map. Click to unlock it.'
                    : 'Click to lock it in place, so nobody moves it on the map.'
                "
                (click)="lock(o)"
              >
                <app-icon [name]="o.locked ? 'lock' : 'lock-open'" [size]="14" />
              </button>
              @if (o.light; as light) {
                <button
                  type="button"
                  class="action"
                  [attr.aria-label]="(light.lit ? 'Put out ' : 'Light ') + targetsName(o)"
                  [attr.aria-pressed]="light.lit"
                  [title]="light.lit ? 'Lit. Click to put it out.' : 'Out. Click to light it.'"
                  (click)="setLit(o, !light.lit)"
                >
                  <app-icon [name]="light.lit ? 'light-on' : 'light-off'" [size]="14" />
                </button>
              }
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
          [class.active]="!!actions.stairsInHand()"
          [attr.aria-pressed]="!!actions.stairsInHand()"
          title="Join two places on the map, so that PCs and NPCs can go from one to the other"
          (click)="actions.takeStairsInHand(!actions.stairsInHand())"
        >
          + Stairs
        </button>
        <button
          type="button"
          class="small"
          appFileButton
          accept=".zip,application/zip"
          fileInputName="importFile"
          title="Objects made on the object generator page: placed hidden in the middle of your view"
          (picked)="onImport($event)"
        >
          Import objects (zip)
        </button>
      </div>
      @if (actions.stairsInHand(); as stairs) {
        <div class="stairs">
          <p class="hint" aria-live="polite">
            @if (stairs.foot) {
              Now click the top.
            } @else {
              Click the foot of the stairs, then the top. Escape cancels.
            }
          </p>
          <label title="The two get the same tag, which joins them"
            >Tag
            <input
              name="stairsTag"
              autocomplete="off"
              [attr.maxlength]="maxTag"
              [value]="actions.nextStairsTag()"
              (change)="setTag($event)"
            />
          </label>
        </div>
      }
      <p class="make">
        <a href="#/objects">Make objects</a> on the object generator page, or find pictures in the
        <a href="#/library">image library</a>.
      </p>
    }

    @if (selected(); as o) {
      @if (readOnly() || o.id !== editingId()) {
        <fieldset class="view">
          @if (readOnly()) {
            <legend class="ellipsis" [title]="o.name ?? ''">{{ o.name }}</legend>
          } @else {
            <legend
              class="ellipsis editable"
              tabindex="0"
              [title]="(o.name ?? '') + ': double-click to edit'"
              (dblclick)="editRequested.emit(o)"
              (keydown.f2)="editRequested.emit(o)"
            >
              {{ o.name }}
            </legend>
            <button
              type="button"
              class="corner icon"
              [attr.aria-label]="'Edit ' + o.name"
              title="Edit the name, description and look"
              (click)="editRequested.emit(o)"
            >
              <app-icon name="edit" [size]="14" />
            </button>
          }
          <app-description-view [text]="o.description" />
        </fieldset>
      } @else {
        <app-object-editor [object]="o" [objects]="objects()" (done)="done.emit()" />
      }
    }

    <app-new-object-form [open]="adding() && !readOnly()" [start]="start()" />
  `,
  styles: [
    ENTITY_ROW_STYLES,
    CARD_CORNER_STYLES,
    `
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
      /* Shift+click selects a range of rows, not their text. */
      .row {
        user-select: none;
      }
      /* A closed padlock stands out from the open ones, which are gray like the row's other buttons. */
      .action.locked {
        color: var(--text);
      }
      .swatch.round {
        border-radius: 50%;
      }
      .new {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-xs);
      }
      .new button {
        flex: 1;
        white-space: nowrap;
      }
      .stairs {
        display: flex;
        align-items: center;
        gap: var(--space-sm);
      }
      .stairs p {
        flex: 1;
      }
      .stairs label {
        display: flex;
        align-items: center;
        gap: var(--space-xs);
      }
      .stairs input {
        width: 4rem;
      }
      .make {
        margin: var(--space-xs) 0 0;
        font-size: var(--text-xs);
        color: var(--muted);
      }
    `,
  ],
})
export class ObjectPanel {
  /** For see-through colors in color boxes. */
  protected readonly solidColor = solidColor;
  protected readonly centerTitle = centerTitle;
  protected readonly centerKeys = centerKeys;
  private readonly settings = inject(SettingsService);
  /** The key that centers the map on the selected object, as set on the settings page. */
  protected readonly centerKey = computed(() => this.settings.shortcuts().center);

  readonly objects = input.required<readonly MapObject[]>();
  readonly selected = input<MapObject | null>(null);
  /** For players: only the list, and the selected object's description; nothing to change. */
  readonly readOnly = input(false);
  /** The object whose editor is open, instead of its formatted description. */
  readonly editingId = input<string | null>(null);
  /** The edit button of an object, on its row or its card, or a double-click or F2 on the card's name. */
  readonly editRequested = output<MapObject>();
  /** Done, or Escape, in the editor: back to the formatted description. */
  readonly done = output<void>();

  /**
   * Selects (null clears the selection, for a new object), centers on, imports (a zip from the object generator page),
   * reveals, restacks (every id, the top one first), copies and removes objects (the trash button: its object, or
   * every selected object when it is one of several selected). The editor and the new object form below use it too.
   */
  protected readonly actions = inject(BoardActions);

  protected readonly thumbnailSize = THUMBNAIL_SIZE;

  /** The objects as listed: the one drawn on top first. */
  protected readonly stack = computed(() => [...this.objects()].reverse());
  protected readonly filterFrom = LIST_FILTER_FROM;
  protected readonly filter = signal('');
  /** The rows listed: those whose name matches the filter, when there are enough objects for one. */
  protected readonly shown = computed(() => {
    const needle =
      this.objects().length > LIST_FILTER_FROM ? this.filter().trim().toLowerCase() : '';
    return needle
      ? this.stack().filter((o) => (o.name ?? '').toLowerCase().includes(needle))
      : this.stack();
  });
  /**
   * The GM's selection, shared with the map: Ctrl/Cmd+click on a row adds or takes away one object, Shift+click a
   * range from the last one clicked. The eye, lock and trash buttons and the menu of a selected row act on all of
   * them.
   */
  protected readonly marked = this.actions.selectedObjectIds;
  private anchorId: string | null = null;
  /**
   * The GM restacks the objects by dragging a row's grip, or with Alt+Up/Down on it. With a filter, the row moves past
   * the rows shown; the ones filtered out keep their places.
   */
  protected readonly reorder = new RowReorder('application/x-rrpg-object', (from, to) => {
    const shown = this.shown();
    this.emitOrder(
      movedTo(
        this.stack().map((o) => o.id),
        shown[from].id,
        shown[to].id,
        to > from,
      ),
    );
  });

  /** The row the GM right-clicked, for its menu, and where. */
  protected readonly menu = signal<{ id: string; x: number; y: number } | null>(null);
  /**
   * The object right-clicked and those the menu acts on: it, and the others selected with it. Closes by itself when
   * the object goes away.
   */
  protected readonly menuTarget = computed(() => {
    const menu = this.menu();
    const objects = this.objects();
    const object = menu ? objects.find((o) => o.id === menu.id) : undefined;
    if (!object) {
      return null;
    }
    const group = this.targets(object);
    const ends = stackEnds(
      objects.map((o) => o.id),
      new Set(group.map((o) => o.id)),
    );
    return { object, group, ...ends };
  });

  /** An object rolled on a table, to fill the form for a new one in with. */
  protected readonly start = signal<ObjectDraft | null>(null);
  /** The form for placing a new object is open; the side panel folds a pinned Dice away below it. */
  readonly adding = model(false);

  /** An object's name in the list: for the GM stairs' with where they go, as those made on the map are all "Stairs". */
  protected label(object: MapObject): string {
    return this.readOnly() ? (object.name ?? '') : stairsName(object);
  }

  protected readonly maxTag = MAX_STAIRS_TAG;

  /** The tag for the next stairs; a cleared field gets the next free letter back. */
  protected setTag(event: Event): void {
    const field = event.target as HTMLInputElement;
    this.actions.setNextStairsTag(field.value);
    field.value = this.actions.nextStairsTag();
  }

  protected onImport(files: File[]): void {
    const [file] = files;
    if (file) {
      this.actions.importObjects(file);
    }
  }

  constructor() {
    // The selected object's row (of several, the one picked last) is scrolled into view, unless the filter hides it.
    // Keyed on the id alone: the object itself changes with every move of it, which must not scroll the list back.
    scrollToSelected(
      computed(() => this.selected()?.id ?? null),
      inject(ElementRef),
    );
    // Selecting an object closes the add form, so clearing the selection later does not bring it back.
    effect(() => {
      if (this.selected()) {
        this.adding.set(false);
      }
    });
    const pending = inject(PendingNewOnMap);
    effect(() => {
      if (pending.hasObject()) {
        untracked(() => {
          this.actions.selectObject(null);
          this.start.set(pending.takeObject());
          this.adding.set(true);
        });
      }
    });
  }

  /**
   * A click on a row's name: selects just it; for the GM, with Ctrl/Cmd adds it or takes it away, and with Shift selects
   * the rows from the last one clicked. The one clicked becomes the primary one, whose card shows.
   */
  protected pick(event: MouseEvent, o: MapObject): void {
    const ids = this.shown().map((s) => s.id);
    if (!this.readOnly() && event.shiftKey && this.anchorId && ids.includes(this.anchorId)) {
      const [from, to] = [ids.indexOf(this.anchorId), ids.indexOf(o.id)].sort((a, b) => a - b);
      const range = ids.slice(from, to + 1).filter((id) => id !== o.id);
      this.actions.selectObjects([...range, o.id]);
    } else if (!this.readOnly() && addsToSelection(event)) {
      this.anchorId = o.id;
      this.actions.toggleObject(o.id);
    } else {
      this.anchorId = o.id;
      this.actions.selectObject(o.id);
    }
  }

  /**
   * The objects a row's eye, lock and trash buttons and its menu act on: every selected one listed, if it is one of
   * several.
   */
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

  /**
   * Locks the row's object in place, or unlocks it, with the others selected along with it: all of them are locked
   * unless the row's object already is.
   */
  protected lock(o: MapObject): void {
    this.actions.lockObjects(this.targets(o), !o.locked);
  }

  /** Reveals the row's object, or hides it, with the others selected along with it. */
  protected reveal(o: MapObject): void {
    this.actions.revealObjects(this.targets(o), !o.revealed);
  }

  /** Lights the row's object, or puts it out, with the others selected along with it that shine. */
  protected setLit(o: MapObject, lit: boolean): void {
    this.actions.lightObjects(this.targets(o), lit);
  }

  protected toggleAdding(): void {
    const next = !this.adding();
    if (next) {
      this.actions.selectObject(null);
    }
    this.adding.set(next);
  }

  /**
   * A right click on a row, for the GM: opens its menu, for the objects selected with it, or, for a row outside the
   * selection, selects just it first.
   */
  protected openMenu(event: MouseEvent, o: MapObject): void {
    if (this.readOnly()) {
      return;
    }
    event.preventDefault();
    if (!this.marked().has(o.id)) {
      this.anchorId = o.id;
      this.actions.selectObject(o.id);
    }
    this.menu.set({ id: o.id, x: event.clientX, y: event.clientY });
  }

  /**
   * Restacks, duplicates, shows or hides, or locks or unlocks (as the object right-clicked is not) the objects of the
   * menu.
   */
  protected menuChosen(
    target: { object: MapObject; group: MapObject[] },
    choice: ObjectMenuChoice,
  ): void {
    if (choice === 'duplicate') {
      this.actions.duplicateObjects(target.group);
    } else if (choice === 'reveal') {
      this.actions.revealObjects(target.group, !target.object.revealed);
    } else if (choice === 'lock') {
      this.actions.lockObjects(target.group, !target.object.locked);
    } else {
      this.actions.restackObjects(target.group, choice);
    }
  }

  private emitOrder(topFirst: string[]): void {
    const current = this.stack().map((o) => o.id);
    if (topFirst.some((id, i) => id !== current[i])) {
      this.actions.reorderObjects(topFirst);
    }
  }

  protected readonly valueOf = valueOf;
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
