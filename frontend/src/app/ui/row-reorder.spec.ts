import { describe, expect, it, vi } from 'vitest';
import { moveItem, RowReorder } from './row-reorder';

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
