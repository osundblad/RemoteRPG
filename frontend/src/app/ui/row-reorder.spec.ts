import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { moveItem, ReorderHandle, ReorderRow, RowReorder } from './row-reorder';

const TYPE = 'application/x-test-row';

/**
 * A drag event over a row 100 pixels wide and 20 high at the top left of the page, {@code y} pixels down and
 * {@code x} pixels in.
 */
function dragEvent(y: number, data: Record<string, string> = {}, x = 0) {
  const store = { ...data };
  return {
    clientX: x,
    clientY: y,
    currentTarget: {
      getBoundingClientRect: () => ({ top: 0, height: 20, left: 0, width: 100 }),
      contains: () => false,
    },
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
    expect(start.dataTransfer!.setDragImage).toHaveBeenCalled();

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
    press('ArrowLeft', 1);
    press('ArrowRight', 1);
    expect(moves).toEqual([
      [1, 0],
      [1, 2],
    ]);
  });

  it('keeps the focus on a row moved with the keys in a list shown a page at a time', () => {
    vi.useFakeTimers();
    const list = document.createElement('ul');
    list.innerHTML = '<li><button data-reorder-handle></button></li>'.repeat(3);
    document.body.append(list);
    const handles = [...list.querySelectorAll('button')];
    const reorder = new RowReorder(
      'x',
      () => undefined,
      'vertical',
      () => 200,
    );
    const event = new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true });
    Object.defineProperty(event, 'currentTarget', { value: handles[0] });

    reorder.key(event, 200, 203);
    vi.runAllTimers();

    expect(document.activeElement).toBe(handles[1]);
    list.remove();
    vi.useRealTimers();
  });

  it('leaves the drag picture to the browser when the row is dragged itself, not by a handle', () => {
    const { reorder } = setup();
    const row = document.createElement('div');
    const event = dragEvent(0);
    Object.defineProperty(event, 'currentTarget', { value: row });
    reorder.start(event, 1, row);
    expect(event.dataTransfer!.getData(TYPE)).toBe('1');
    expect(event.dataTransfer!.setDragImage).not.toHaveBeenCalled();
  });

  describe('side by side', () => {
    function across() {
      const moves: [number, number][] = [];
      const reorder = new RowReorder(TYPE, (from, to) => moves.push([from, to]), 'horizontal');
      return { reorder, moves };
    }

    it('marks where a row would land: left or right of the row it is over', () => {
      const { reorder } = across();
      reorder.over(dragEvent(15, { [TYPE]: '0' }, 30), 2);
      expect(reorder.dropAt()).toEqual({ index: 2, after: false });
      reorder.over(dragEvent(5, { [TYPE]: '0' }, 70), 2);
      expect(reorder.dropAt()).toEqual({ index: 2, after: true });
    });

    it('drops a row left or right of another one', () => {
      const { reorder, moves } = across();
      reorder.drop(dragEvent(5, { [TYPE]: '0' }, 70), 2); // right of the third row
      reorder.drop(dragEvent(15, { [TYPE]: '3' }, 30), 1); // left of the second row
      expect(moves).toEqual([
        [0, 2],
        [3, 1],
      ]);
    });

    it('moves a row one place with Alt+Left/Right, not with Alt+Up/Down', () => {
      const { reorder, moves } = across();
      const handle = document.createElement('button');
      const press = (k: string, index: number) => {
        const event = new KeyboardEvent('keydown', { key: k, altKey: true });
        Object.defineProperty(event, 'currentTarget', { value: handle });
        reorder.key(event, index, 3);
      };
      press('ArrowLeft', 1);
      press('ArrowRight', 1);
      press('ArrowLeft', 0);
      press('ArrowRight', 2);
      press('ArrowUp', 1);
      press('ArrowDown', 1);
      expect(moves).toEqual([
        [1, 0],
        [1, 2],
      ]);
    });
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

  /** Lets the focus move to the handle in the moved row's new place. */
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  it('gives each row a labeled handle', () => {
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

  it('moves a row with Alt+Down on its handle, keeping its focus, but not past the end', async () => {
    const { fixture, root } = setup();
    const handle = (i: number) => root.querySelectorAll<HTMLElement>('[data-reorder-handle]')[i];
    const altDown = () => new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true });
    handle(1).focus();
    handle(1).dispatchEvent(altDown());
    fixture.detectChanges();
    expect(fixture.componentInstance.items()).toEqual(['a', 'c', 'b']);
    await settle();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Move b');
    handle(2).dispatchEvent(altDown());
    expect(fixture.componentInstance.items()).toEqual(['a', 'c', 'b']);
  });

  it('gives a compact row a bare, small grip', () => {
    @Component({
      imports: [ReorderRow, ReorderHandle],
      template: `
        <div role="list">
          <div role="listitem" [appReorderRow]="reorder" [reorderIndex]="0" [reorderCount]="1">
            <app-reorder-handle compact label="Move a" />
          </div>
        </div>
      `,
    })
    class Compact {
      readonly reorder = new RowReorder(TYPE, () => undefined);
    }
    const fixture = TestBed.createComponent(Compact);
    fixture.detectChanges();
    const handle = (fixture.nativeElement as HTMLElement).querySelector('[data-reorder-handle]')!;
    expect(handle.classList).toContain('compact');
    expect(setup().root.querySelector('[data-reorder-handle]')!.classList).not.toContain('compact');
  });
});

describe('ReorderRow side by side', () => {
  /** Tabs that are dragged themselves and move with Alt+Left/Right on their own button. */
  @Component({
    imports: [ReorderRow],
    template: `
      <div role="tablist">
        @for (item of items(); track item; let i = $index) {
          <button
            #tab
            role="tab"
            draggable="true"
            data-reorder-handle
            [appReorderRow]="reorder"
            [reorderIndex]="i"
            [reorderCount]="items().length"
            (dragstart)="reorder.start($event, i, tab)"
            (keydown)="reorder.key($event, i, items().length)"
          >
            {{ item }}
          </button>
        }
      </div>
    `,
  })
  class Tabs {
    readonly items = signal(['a', 'b', 'c']);
    readonly reorder = new RowReorder(
      TYPE,
      (from, to) => this.items.update((list) => moveItem(list, from, to)),
      'horizontal',
    );
  }

  function setup() {
    const fixture = TestBed.createComponent(Tabs);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, root, tabs: () => [...root.querySelectorAll<HTMLElement>('[role=tab]')] };
  }

  it('marks the tab a dragged tab would land at with a line left or right of it', () => {
    const { fixture, tabs } = setup();
    fixture.componentInstance.reorder.dropAt.set({ index: 1, after: true });
    fixture.detectChanges();
    expect(tabs().map((t) => t.className)).toEqual(['', 'drop-right', '']);
    fixture.componentInstance.reorder.dropAt.set({ index: 0, after: false });
    fixture.detectChanges();
    expect(tabs().map((t) => t.className)).toEqual(['drop-left', '', '']);
  });

  it('moves the focused tab with Alt+Left/Right, and the focus goes along', async () => {
    const { fixture, tabs } = setup();
    tabs()[0].focus();
    tabs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.items()).toEqual(['b', 'a', 'c']);
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.activeElement?.textContent?.trim()).toBe('a');
  });
});
