import { signal } from '@angular/core';

/** The list with the item at {@code from} moved to {@code to} (its index in the new list). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const copy = list.slice();
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/**
 * Reordering the rows of a list by dragging a handle in the row (native drag and drop, like the map tabs), or with
 * Alt+Up/Down while the handle has focus. Rows are only dropped on rows of the same list, told apart by
 * {@code type}. {@link dropAt} tells where a dragged row would land, for the drop marker.
 *
 * In the template: the row gets {@code over}, {@code leave} and {@code drop}; the handle is draggable, carries
 * {@code data-reorder-handle} and gets {@code start}, {@code end} and {@code key}.
 */
export class RowReorder {
  readonly dropAt = signal<{ index: number; after: boolean } | null>(null);

  constructor(
    private readonly type: string,
    private readonly moved: (from: number, to: number) => void,
  ) {}

  start(event: DragEvent, index: number, row: HTMLElement): void {
    if (!event.dataTransfer) {
      return;
    }
    event.dataTransfer.setData(this.type, String(index));
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setDragImage?.(row, 16, row.offsetHeight / 2);
  }

  over(event: DragEvent, index: number): void {
    if (!event.dataTransfer?.types.includes(this.type)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    this.dropAt.set({ index, after: isLowerHalf(event) });
  }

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
    const place = index + (isLowerHalf(event) ? 1 : 0);
    const to = from < place ? place - 1 : place;
    if (to !== from) {
      this.moved(from, to);
    }
  }

  end(): void {
    this.dropAt.set(null);
  }

  /** Alt+Up/Down moves the row one place; the handle keeps the focus in the row's new place. */
  key(event: KeyboardEvent, index: number, count: number): void {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
      return;
    }
    event.preventDefault();
    const to = index + (event.key === 'ArrowUp' ? -1 : 1);
    if (to < 0 || to >= count) {
      return;
    }
    const list = (event.currentTarget as HTMLElement).closest('ul, ol');
    this.moved(index, to);
    setTimeout(() => list?.querySelectorAll<HTMLElement>('[data-reorder-handle]')[to]?.focus());
  }
}

function isLowerHalf(event: DragEvent): boolean {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return event.clientY > rect.top + rect.height / 2;
}
