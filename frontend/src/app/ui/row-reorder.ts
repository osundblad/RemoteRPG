import {
  booleanAttribute,
  Component,
  computed,
  Directive,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { Icon } from './icon';

/**
 * The list with the item at {@code from} moved to {@code to} (its index in the new list); unchanged when
 * {@code from} is no item of it.
 */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const copy = list.slice();
  if (!Number.isInteger(from) || from < 0 || from >= list.length) {
    return copy;
  }
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/** Which way the rows of a reordered list run: down a column, or side by side like tabs. */
export type ReorderOrientation = 'vertical' | 'horizontal';

/** The element around the rows of a list, in which the keyboard finds a moved row's handle again. */
const LIST = 'ul, ol, [role="list"], [role="tablist"], [role="toolbar"]';

/**
 * Reordering the rows of a list by dragging a handle in the row (native drag and drop), or with Alt+Up/Down while the
 * handle has focus. Rows side by side (the {@code horizontal} orientation, like tabs) move with Alt+Left/Right and
 * are dropped left or right of another one. Rows are only dropped on rows of the same list, told apart by
 * {@code type}. {@link dropAt} tells where a dragged row would land, for the drop marker.
 *
 * In the template the row carries {@link ReorderRow} and holds a {@link ReorderHandle}:
 * {@code <li [appReorderRow]="reorder" [reorderIndex]="i" [reorderCount]="list().length">}. A row that is dragged
 * itself (a tab, an icon button) carries {@link ReorderRow} too, is draggable and gets {@code start} and {@code end};
 * the element in it that takes the keys (or the row) carries {@code data-reorder-handle} and gets {@code key}.
 */
export class RowReorder {
  readonly dropAt = signal<{ index: number; after: boolean } | null>(null);

  constructor(
    private readonly type: string,
    private readonly moved: (from: number, to: number) => void,
    readonly orientation: ReorderOrientation = 'vertical',
    /** The place in the list of the first row shown, for a list shown a page at a time. */
    private readonly firstShown: () => number = () => 0,
  ) {}

  start(event: DragEvent, index: number, row: HTMLElement): void {
    if (!event.dataTransfer) {
      return;
    }
    event.dataTransfer.setData(this.type, String(index));
    event.dataTransfer.effectAllowed = 'move';
    // Dragged by its handle, the whole row goes along under the pointer; a row dragged itself already does.
    if (event.currentTarget !== row) {
      event.dataTransfer.setDragImage?.(row, 16, row.offsetHeight / 2);
    }
  }

  over(event: DragEvent, index: number): void {
    if (!event.dataTransfer?.types.includes(this.type)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    this.dropAt.set({ index, after: this.inSecondHalf(event) });
  }

  /** Clears the marker once the pointer leaves the row, not when it moves onto something inside the row. */
  leave(event: DragEvent): void {
    const row = event.currentTarget as HTMLElement;
    if (!row.contains(event.relatedTarget as Node | null)) {
      this.dropAt.set(null);
    }
  }

  drop(event: DragEvent, index: number): void {
    this.dropAt.set(null);
    const data = event.dataTransfer?.getData(this.type);
    if (!data) {
      return;
    }
    event.preventDefault();
    const from = Number(data);
    if (!Number.isInteger(from) || from < 0) {
      return; // not a row of this list (a drag from elsewhere that carries the same type)
    }
    const place = index + (this.inSecondHalf(event) ? 1 : 0);
    const to = from < place ? place - 1 : place;
    if (to !== from) {
      this.moved(from, to);
    }
  }

  end(): void {
    this.dropAt.set(null);
  }

  /**
   * Alt+Up/Down (Alt+Left/Right for rows side by side) moves the row one place; the handle keeps the focus in the
   * row's new place.
   */
  key(event: KeyboardEvent, index: number, count: number): void {
    const [back, on] =
      this.orientation === 'vertical' ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    if (!event.altKey || (event.key !== back && event.key !== on)) {
      return;
    }
    event.preventDefault();
    const to = index + (event.key === back ? -1 : 1);
    if (to < 0 || to >= count) {
      return;
    }
    const list = (event.currentTarget as HTMLElement).closest(LIST);
    this.moved(index, to);
    setTimeout(() =>
      list?.querySelectorAll<HTMLElement>('[data-reorder-handle]')[to - this.firstShown()]?.focus(),
    );
  }

  /** Whether the pointer is in the lower half of the row it is over (the right half, side by side). */
  private inSecondHalf(event: DragEvent): boolean {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return this.orientation === 'vertical'
      ? event.clientY > rect.top + rect.height / 2
      : event.clientX > rect.left + rect.width / 2;
  }
}

/**
 * A row of a list reordered with {@link RowReorder}: takes drops and shows the drop marker, a line above or below the
 * row (the global {@code drop-before} and {@code drop-after} classes), or left or right of it when the rows are side
 * by side ({@code drop-left} and {@code drop-right}). Holds a {@link ReorderHandle} to drag it by, or is dragged itself.
 */
@Directive({
  selector: '[appReorderRow]',
  host: {
    '[class.drop-before]': 'marker() === "drop-before"',
    '[class.drop-after]': 'marker() === "drop-after"',
    '[class.drop-left]': 'marker() === "drop-left"',
    '[class.drop-right]': 'marker() === "drop-right"',
    '(dragover)': 'reorder().over($event, reorderIndex())',
    '(dragleave)': 'reorder().leave($event)',
    '(drop)': 'reorder().drop($event, reorderIndex())',
  },
})
export class ReorderRow {
  /** The list's reordering, shared by all its rows. */
  readonly reorder = input.required<RowReorder>({ alias: 'appReorderRow' });
  /** The row's place in the list. */
  readonly reorderIndex = input.required<number>();
  /** How many rows the list has, so Alt+Down stops at the end. */
  readonly reorderCount = input.required<number>();
  /** The row's element, which the grip drags and the drop line marks. */
  readonly element: HTMLElement = inject(ElementRef).nativeElement;

  /** The class of the drop line on this row, while a dragged row would land next to it. */
  protected readonly marker = computed(() => {
    const at = this.reorder().dropAt();
    if (at?.index !== this.reorderIndex()) {
      return null;
    }
    if (this.reorder().orientation === 'horizontal') {
      return at.after ? 'drop-right' : 'drop-left';
    }
    return at.after ? 'drop-after' : 'drop-before';
  });
}

/**
 * The grip that drags its {@link ReorderRow}, or moves it with Alt+Up/Down. In a row of small bare icon buttons (the
 * board's lists) it is {@code compact}, as bare and small as they are.
 */
@Component({
  selector: 'app-reorder-handle',
  imports: [Icon],
  template: `
    <button
      type="button"
      class="icon handle"
      [class.compact]="compact()"
      draggable="true"
      data-reorder-handle
      [attr.aria-label]="label()"
      title="Drag, or Alt+Up/Down, to move"
      (dragstart)="row.reorder().start($event, row.reorderIndex(), row.element)"
      (dragend)="row.reorder().end()"
      (keydown)="row.reorder().key($event, row.reorderIndex(), row.reorderCount())"
    >
      <app-icon name="grip" [size]="compact() ? 12 : 16" />
    </button>
  `,
  styles: `
    :host {
      display: contents;
    }
    .handle {
      cursor: grab;
      color: var(--muted);
    }
    .handle.compact {
      flex: none;
      padding: var(--space-2xs);
      background: none;
      border-color: transparent;
    }
    .handle.compact:hover,
    .handle.compact:focus-visible {
      color: var(--text);
    }
  `,
})
export class ReorderHandle {
  /** What the button says to screen readers, e.g. "Move Strength". */
  readonly label = input.required<string>();
  /** Bare and small, for a row of small bare icon buttons. */
  readonly compact = input(false, { transform: booleanAttribute });
  protected readonly row = inject(ReorderRow);
}
