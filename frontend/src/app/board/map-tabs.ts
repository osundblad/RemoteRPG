import { Component, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { MapInfo } from '../core/models';
import { Icon } from '../ui/icon';

/** The drag data type of a map tab, so only tabs can be dropped on tabs. */
const TAB_TYPE = 'application/x-rrpg-map-tab';

/**
 * Tabs for switching between the maps of the campaign. The game master also gets a checkbox per tab that shows
 * or hides the map for the players, a plus button for new maps, a delete button, and double-click renames. The GM
 * moves a tab by dragging it onto another one, or with Alt+Left/Right while it has focus.
 */
@Component({
  selector: 'app-map-tabs',
  imports: [Icon],
  template: `
    <div class="strip" role="tablist" aria-label="Maps">
      @for (map of maps(); track map.id) {
        <div
          class="tab"
          role="presentation"
          [class.active]="map.id === activeId()"
          [class.hidden-map]="isGm() && !map.revealed"
          [class.pinged]="pinged().has(map.id)"
          [class.drop-before]="dropAt()?.id === map.id && !dropAt()?.after"
          [class.drop-after]="dropAt()?.id === map.id && dropAt()?.after"
          [attr.draggable]="isGm() && editing() !== map.id ? 'true' : null"
          (dragstart)="onDragStart($event, map)"
          (dragover)="onDragOver($event, map)"
          (dragleave)="onDragLeave($event)"
          (drop)="onDrop($event, map)"
          (dragend)="dropAt.set(null)"
        >
          @if (pinged().get(map.id); as color) {
            <span class="ping" [style.background]="color" title="Someone pinged this map"></span>
          }
          @if (isGm()) {
            <input
              type="checkbox"
              class="reveal"
              [checked]="map.revealed"
              [attr.aria-label]="'Show ' + map.name + ' to players'"
              title="Visible to players"
              (change)="revealedChange.emit({ id: map.id, revealed: checked($event) })"
            />
          }
          @if (editing() === map.id) {
            <input
              #rename
              class="rename"
              type="text"
              maxlength="50"
              [value]="map.name"
              [attr.aria-label]="'Name of ' + map.name"
              (keydown.enter)="commitRename(map, rename.value)"
              (keydown.escape)="editing.set(null)"
              (blur)="commitRename(map, rename.value)"
            />
          } @else {
            <button
              type="button"
              class="name ellipsis"
              role="tab"
              [attr.aria-selected]="map.id === activeId()"
              [attr.data-map-id]="map.id"
              [title]="
                isGm()
                  ? map.name + ' — double-click or F2 to rename; drag, or Alt+arrow keys, to move'
                  : map.name
              "
              (click)="selected.emit(map.id)"
              (dblclick)="startRename(map)"
              (keydown.f2)="startRename(map)"
              (keydown.alt.arrowleft)="nudge($event, map, -1)"
              (keydown.alt.arrowright)="nudge($event, map, 1)"
            >
              {{ map.name }}
            </button>
          }
          @if (isGm() && maps().length > 1) {
            <button
              type="button"
              class="trash"
              [attr.aria-label]="'Delete map ' + map.name"
              [title]="'Delete map ' + map.name"
              (click)="removeRequested.emit(map)"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          }
        </div>
      }
      @if (isGm()) {
        <button
          type="button"
          class="add"
          aria-label="Add map"
          title="Add map"
          (click)="added.emit()"
        >
          +
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      background: var(--bg);
      padding: var(--space-xs) var(--space-md) 0;
      border-bottom: 1px solid var(--tint);
    }
    .strip {
      display: flex;
      align-items: flex-end;
      gap: var(--space-xs);
      overflow-x: auto;
    }
    .tab {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      padding: var(--space-xs) var(--space-sm);
      background: var(--panel);
      border: 1px solid var(--tint);
      border-bottom: none;
      border-radius: var(--radius) var(--radius) 0 0;
      color: var(--muted);
      white-space: nowrap;
    }
    .tab.active {
      background: var(--field);
      color: var(--text);
      box-shadow: inset 0 -2px 0 var(--accent);
    }
    /* Someone pinged the map: an edge as strong as a field's, beside the blinking dot in the pinger's colour. */
    .tab.pinged {
      border-color: var(--field-border);
    }
    .tab[draggable='true'] {
      cursor: grab;
    }
    .tab.drop-before {
      box-shadow: inset 3px 0 0 var(--accent);
    }
    .tab.drop-after {
      box-shadow: inset -3px 0 0 var(--accent);
    }
    .ping {
      width: 0.55rem;
      height: 0.55rem;
      border-radius: 50%;
      animation: ping-blink 0.7s ease-in-out infinite alternate;
    }
    @keyframes ping-blink {
      from {
        opacity: 1;
        transform: scale(1.15);
      }
      to {
        opacity: 0.35;
        transform: scale(0.8);
      }
    }
    .tab.hidden-map .name {
      font-style: italic;
      opacity: 0.7;
    }
    .name,
    .trash,
    .add {
      background: none;
      border: none;
      padding: var(--space-2xs) var(--space-xs);
    }
    .name,
    .add {
      color: inherit;
    }
    /* A long name is cut short so the tab stays a tab; its tooltip has all of it. */
    .name {
      max-width: 14rem;
    }
    .add {
      font-size: var(--text-xl);
      line-height: 1;
      align-self: center;
    }
    .reveal {
      margin: 0;
      padding: 0;
      width: 1rem;
      height: 1rem;
    }
    .rename {
      padding: var(--space-2xs) var(--space-xs);
      width: 9rem;
    }
  `,
})
export class MapTabs {
  readonly maps = input.required<readonly MapInfo[]>();
  readonly activeId = input<string | null>(null);
  readonly isGm = input(false);
  /** Maps someone pinged lately while another map was shown, with the pinger's colour. */
  readonly pinged = input<ReadonlyMap<string, string>>(new Map());

  readonly selected = output<string>();
  readonly revealedChange = output<{ id: string; revealed: boolean }>();
  readonly added = output<void>();
  readonly renamed = output<{ id: string; name: string }>();
  readonly removeRequested = output<MapInfo>();
  /** GM only: the tabs were put in a new order; lists every map id, the leftmost first. */
  readonly reordered = output<string[]>();

  protected readonly editing = signal<string | null>(null);
  /** Where a tab dragged over another one would land, for the drop marker. */
  protected readonly dropAt = signal<{ id: string; after: boolean } | null>(null);
  private readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('rename');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected onDragStart(event: DragEvent, map: MapInfo): void {
    if (!this.isGm() || !event.dataTransfer) {
      return;
    }
    event.dataTransfer.setData(TAB_TYPE, map.id);
    event.dataTransfer.effectAllowed = 'move';
  }

  protected onDragOver(event: DragEvent, map: MapInfo): void {
    if (!this.isGm() || !event.dataTransfer?.types.includes(TAB_TYPE)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    this.dropAt.set({ id: map.id, after: isRightHalf(event) });
  }

  protected onDragLeave(event: DragEvent): void {
    const tab = event.currentTarget as HTMLElement;
    if (!tab.contains(event.relatedTarget as Node | null)) {
      this.dropAt.set(null);
    }
  }

  protected onDrop(event: DragEvent, target: MapInfo): void {
    this.dropAt.set(null);
    const dragged = this.isGm() ? event.dataTransfer?.getData(TAB_TYPE) : '';
    if (!dragged) {
      return;
    }
    event.preventDefault();
    const order = this.maps()
      .map((m) => m.id)
      .filter((id) => id !== dragged);
    order.splice(order.indexOf(target.id) + (isRightHalf(event) ? 1 : 0), 0, dragged);
    this.emitOrder(order);
  }

  protected nudge(event: Event, map: MapInfo, delta: -1 | 1): void {
    if (!this.isGm()) {
      return;
    }
    event.preventDefault();
    const order = this.maps().map((m) => m.id);
    const from = order.indexOf(map.id);
    const to = from + delta;
    if (to < 0 || to >= order.length) {
      return;
    }
    [order[from], order[to]] = [order[to], order[from]];
    this.emitOrder(order);
    // Moving the tab in the DOM drops its focus; give it back once it is in its new place.
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(`button.name[data-map-id="${map.id}"]`)
        ?.focus(),
    );
  }

  private emitOrder(order: string[]): void {
    if (order.some((id, i) => id !== this.maps()[i]?.id)) {
      this.reordered.emit(order);
    }
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected startRename(map: MapInfo): void {
    if (!this.isGm()) {
      return;
    }
    this.editing.set(map.id);
    // The input only exists after the next render.
    setTimeout(() => {
      const input = this.renameInput()?.nativeElement;
      input?.focus();
      input?.select();
    });
  }

  protected commitRename(map: MapInfo, value: string): void {
    if (this.editing() !== map.id) {
      return; // Enter already committed; the blur that follows removing the input is ignored
    }
    this.editing.set(null);
    const name = value.trim();
    if (name && name !== map.name) {
      this.renamed.emit({ id: map.id, name });
    }
  }
}

function isRightHalf(event: DragEvent): boolean {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return event.clientX > rect.left + rect.width / 2;
}
