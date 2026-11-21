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
import { MapObject } from '../../core/models';
import { BoardActions } from '../../pages/board/board-actions';
import { Icon } from '../../ui/icon';
import { ReorderHandle, ReorderRow, RowReorder } from '../../ui/row-reorder';
import { DescriptionTip } from '../description-tip';
import { DescriptionView } from '../description-view';
import { solidColor } from '../color-box';
import { ObjectMenu, ObjectMenuChoice, restacked } from '../object-menu';
import { CARD_CORNER_STYLES } from './card-corner-styles';
import { ENTITY_ROW_STYLES, LIST_FILTER_FROM } from './entity-row-styles';
import { NewObjectForm } from './object/new-object-form';
import { objectCommand, ObjectEditor } from './object/object-editor';
import { valueOf } from '../../ui/dom-events';

export type { ObjectPictureFile } from './object/object-editor';
export type { NewObject } from './object/new-object-form';

/**
 * The objects on the shown map; hovering a row shows the object's description, and the selected object's description
 * is shown below the list. The GM also gets a form for placing a new object and, from a row's edit button, the editor
 * of an object (name, description, picture, shape and size, rotation, whether players may move and turn it, whether
 * they can see it and whether it blocks the PCs' view). The list is the stacking order: objects higher up are drawn
 * on top, and the GM restacks them by dragging a row's grip (or with Alt+Up/Down on it). Players, with
 * {@link readOnly}, only see the objects revealed to them.
 */
@Component({
  selector: 'app-object-panel',
  imports: [
    DescriptionTip,
    DescriptionView,
    Icon,
    NewObjectForm,
    ObjectEditor,
    ObjectMenu,
    ReorderHandle,
    ReorderRow,
  ],
  template: `
    @if (menuTarget(); as target) {
      <app-object-menu
        [objectLabel]="target.object.name ?? ''"
        [atFront]="target.atFront"
        [atBack]="target.atBack"
        [locked]="target.object.locked"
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
              [attr.aria-label]="'Select ' + o.name"
              (click)="pick($event, o)"
              (dblclick)="actions.centerObject(o)"
            >
              @if (o.imageId) {
                <img
                  class="swatch"
                  [src]="actions.imageUrl(o.imageId, thumbnailSize)"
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
              (click)="actions.centerObject(o)"
            >
              <app-icon name="locate" [size]="14" />
            </button>
            @if (!readOnly()) {
              <button
                type="button"
                class="action trash"
                [attr.aria-label]="'Delete ' + targetsName(o)"
                title="Delete the object"
                (click)="actions.removeObjects(targets(o))"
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
        <app-object-editor [object]="o" (done)="done.emit()" />
      }
    }

    <app-new-object-form [open]="adding()" />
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
      .swatch.round {
        border-radius: 50%;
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
  ],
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
  /** The edit button of an object, on its row or its card, or a double-click or F2 on the card's name. */
  readonly editRequested = output<MapObject>();
  /** Done, or Escape, in the editor: back to the formatted description. */
  readonly done = output<void>();

  /**
   * Selects (null clears the selection, for a new object), centres on, imports (a zip from the object generator page),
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
   * The GM's selection in the list: Ctrl/Cmd+click adds or takes away one object, Shift+click a range from the last
   * one clicked. The eye, lock and trash buttons of a selected row act on all of them. The selection on the map follows
   * the last one clicked.
   */
  protected readonly marked = signal<ReadonlySet<string>>(new Set());
  private anchorId: string | null = null;
  /** The object this list last asked to select, so a selection made on the map can be told apart. */
  private pickedHere: string | null = null;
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

  /** The form for placing a new object is open. */
  protected readonly adding = signal(false);

  protected onImport(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Cleared, so choosing the same file again imports it again.
    input.value = '';
    if (file) {
      this.actions.importObjects(file);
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
    this.actions.selectObject(id);
  }

  /** The objects a row's eye, lock and trash buttons act on: every selected one listed, if it is one of several. */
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
    const locked = !o.locked;
    for (const target of this.targets(o)) {
      if (target.locked !== locked) {
        this.actions.updateObject(objectCommand(target, { locked }));
      }
    }
  }

  /** Reveals the row's object, or hides it, with the others selected along with it. */
  protected reveal(o: MapObject): void {
    const revealed = !o.revealed;
    for (const target of this.targets(o)) {
      if (target.revealed !== revealed) {
        this.actions.updateObject(objectCommand(target, { revealed }));
      }
    }
  }

  protected toggleAdding(): void {
    const next = !this.adding();
    if (next) {
      this.actions.selectObject(null);
    }
    this.adding.set(next);
  }

  /** A right click on a row, for the GM: selects it and opens its menu. */
  protected openMenu(event: MouseEvent, o: MapObject): void {
    if (this.readOnly()) {
      return;
    }
    event.preventDefault();
    this.actions.selectObject(o.id);
    this.menu.set({ id: o.id, x: event.clientX, y: event.clientY });
  }

  protected menuChosen(id: string, choice: ObjectMenuChoice): void {
    if (choice === 'duplicate') {
      this.actions.duplicateObject(id);
      return;
    }
    if (choice === 'lock') {
      const object = this.objects().find((o) => o.id === id);
      if (object) {
        this.actions.updateObject(objectCommand(object, { locked: !object.locked }));
      }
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
