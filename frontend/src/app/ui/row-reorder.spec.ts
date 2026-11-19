import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { moveItem, ReorderHandle, ReorderRow, RowReorder } from './row-reorder';

const TYPE = 'application/x-test-row';

/** A drag event over a 20 pixel high row at the top of the page, {@code y} pixels down. */
function dragEvent(y: number, data: Record<string, string> = {}) {
  const store = { ...data };
  return {
    clientY: y,
    currentTarget: { getBoundingClientRect: () => ({ top: 0, height: 20 }), contains: () => false },
    relatedTarget: null,
    preventDefault: vi.fn(),
    dataTransfer: {
      types: Object.keys(store),
      getData: (type: string) => store[type] ?? '',
      setData: (type: string, value: string) => (store[type] = value),
      setDragImage: vi.fn(),
      effectAllowed: '',
      dropEffect: '',
    },
  } as unknown as DragEvent;
}

describe('moveItem', () => {
  it('moves an item to its index in the new list', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
  });

  it('leaves the list as it is for an item that is not in it', () => {
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], NaN, 0)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], -1, 0)).toEqual(['a', 'b']);
  });
});

describe('RowReorder', () => {
  function setup() {
    const moves: [number, number][] = [];
    const reorder = new RowReorder(TYPE, (from, to) => moves.push([from, to]));
    return { reorder, moves };
  }

  it('marks where a row would land: above or below the row it is over', () => {
    const { reorder } = setup();
    reorder.over(dragEvent(5, { [TYPE]: '0' }), 2);
    expect(reorder.dropAt()).toEqual({ index: 2, after: false });
    reorder.over(dragEvent(15, { [TYPE]: '0' }), 2);
    expect(reorder.dropAt()).toEqual({ index: 2, after: true });
    reorder.end();
    expect(reorder.dropAt()).toBeNull();
  });

  it('ignores drags from elsewhere', () => {
    const { reorder, moves } = setup();
    const event = dragEvent(5, { 'text/plain': 'hello' });
    reorder.over(event, 1);
    reorder.drop(event, 1);
    expect(reorder.dropAt()).toBeNull();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(moves).toEqual([]);
  });

  it('drops a row above or below another one', () => {
    const { reorder, moves } = setup();
    const start = dragEvent(0);
    reorder.start(start, 0, {} as HTMLElement);
    expect(start.dataTransfer!.getData(TYPE)).toBe('0');

    reorder.drop(dragEvent(15, { [TYPE]: '0' }), 2); // below the third row
    reorder.drop(dragEvent(5, { [TYPE]: '3' }), 1); // above the second row
    reorder.drop(dragEvent(15, { [TYPE]: '1' }), 0); // just below the first: where it already is
    expect(moves).toEqual([
      [0, 2],
      [3, 1],
    ]);
  });

  it('moves a row one place with Alt+Up/Down, within the list', () => {
    const { reorder, moves } = setup();
    const handle = document.createElement('button');
    const press = (k: string, index: number, altKey = true) => {
      const event = new KeyboardEvent('keydown', { key: k, altKey });
      Object.defineProperty(event, 'currentTarget', { value: handle });
      reorder.key(event, index, 3);
    };
    press('ArrowUp', 1);
    press('ArrowDown', 1);
    press('ArrowUp', 0);
    press('ArrowDown', 2);
    press('ArrowDown', 0, false);
    expect(moves).toEqual([
      [1, 0],
      [1, 2],
    ]);
  });
});

describe('ReorderRow and ReorderHandle', () => {
  @Component({
    imports: [ReorderRow, ReorderHandle],
    template: `
      <ul>
        @for (item of items(); track item; let i = $index) {
          <li [appReorderRow]="reorder" [reorderIndex]="i" [reorderCount]="items().length">
            <app-reorder-handle [label]="'Move ' + item" />
            {{ item }}
          </li>
        }
      </ul>
    `,
  })
  class Host {
    readonly items = signal(['a', 'b', 'c']);
    readonly reorder = new RowReorder(TYPE, (from, to) =>
      this.items.update((list) => moveItem(list, from, to)),
    );
  }

  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, root, rows: () => [...root.querySelectorAll('li')] };
  }

  it('gives each row a labelled handle', () => {
    const handles = [...setup().root.querySelectorAll('[data-reorder-handle]')];
    expect(handles.map((h) => h.getAttribute('aria-label'))).toEqual([
      'Move a',
      'Move b',
      'Move c',
    ]);
  });

  it('marks the row a dragged row would land at', () => {
    const { fixture, rows } = setup();
    fixture.componentInstance.reorder.dropAt.set({ index: 1, after: true });
    fixture.detectChanges();
    expect(rows().map((r) => r.className)).toEqual(['', 'drop-after', '']);
    fixture.componentInstance.reorder.dropAt.set({ index: 0, after: false });
    fixture.detectChanges();
    expect(rows().map((r) => r.className)).toEqual(['drop-before', '', '']);
  });

  it('moves a row with Alt+Down on its handle, but not past the end', () => {
    const { fixture, root } = setup();
    const handle = (i: number) => root.querySelectorAll('[data-reorder-handle]')[i];
    const altDown = () => new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true });
    handle(1).dispatchEvent(altDown());
    fixture.detectChanges();
    expect(fixture.componentInstance.items()).toEqual(['a', 'c', 'b']);
    handle(2).dispatchEvent(altDown());
    expect(fixture.componentInstance.items()).toEqual(['a', 'c', 'b']);
  });
});
