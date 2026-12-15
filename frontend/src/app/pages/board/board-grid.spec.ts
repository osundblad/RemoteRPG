import { WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { GridShape, MapState } from '../../core/models';
import { NoticeService } from '../../ui/notices';
import { base, setupBoardCommands } from '../../../testing/board-commands';

/** The first map, called Cave, with Pip and two more on it. */
function cave() {
  const set = setupBoardCommands();
  set.maps.update((all) =>
    all.map((m, i) =>
      i === 0
        ? {
            ...m,
            name: 'Cave',
            tokens: [
              { ...base, id: 'pip', label: 'Pip', x: 105, y: 105 },
              { ...base, id: 'orc', label: 'Orc', x: 175, y: 105 },
              { ...base, id: 'bat', label: 'Bat', x: 245, y: 105 },
            ],
          }
        : m,
    ),
  );
  return { ...set, notices: TestBed.inject(NoticeService) };
}

/** The server's echo: the tokens moved first, then the map with its new grid. */
function echo(
  maps: WritableSignal<MapState[]>,
  shape: GridShape,
  moved: Record<string, { x: number; y: number }>,
) {
  const move = (m: MapState) => ({
    ...m,
    tokens: m.tokens.map((t) => ({ ...t, ...(moved[t.id] ?? {}) })),
  });
  maps.update((all) => all.map((m, i) => (i === 0 ? move(m) : m)));
  TestBed.tick();
  maps.update((all) => all.map((m, i) => (i === 0 ? { ...m, gridShape: shape } : m)));
  TestBed.tick();
}

describe('BoardGrid', () => {
  it('shows the shown map grid, squares for a map from before hexes', () => {
    const { grid, maps } = cave();
    expect(grid.shape()).toBe('SQUARES');
    maps.update((all) => all.map((m, i) => (i === 0 ? { ...m, gridShape: 'HEX_POINTY' } : m)));
    expect(grid.shape()).toBe('HEX_POINTY');
  });

  it('sends the new shape, and once it is back tells how many moved, with Undo putting them back exactly', () => {
    const { grid, store, maps, notices } = cave();

    grid.setShape('HEX_FLAT');
    expect(store.setGridShape).toHaveBeenCalledExactlyOnceWith('HEX_FLAT', null, 'm1');
    // Not told before the map shows hexes: the moves may still be on their way.
    echo(maps, 'SQUARES', { pip: { x: 106.6, y: 105 } });
    expect(notices.notices()).toEqual([]);
    echo(maps, 'HEX_FLAT', { orc: { x: 181.9, y: 140 } });

    const [told] = notices.notices();
    expect([told.text, told.action?.label]).toEqual([
      'Cave has hexes now. 2 PCs and NPCs moved into the nearest hexes.',
      'Undo',
    ]);
    notices.act(told.id);
    expect(store.setGridShape).toHaveBeenLastCalledWith(
      'SQUARES',
      [
        { tokenId: 'pip', x: 105, y: 105 },
        { tokenId: 'orc', x: 175, y: 105 },
      ],
      'm1',
    );
  });

  it('names the one moved, says nothing when none moved, and sends nothing for the shape the map has', () => {
    const { grid, store, maps, notices } = cave();

    grid.setShape('SQUARES');
    expect(store.setGridShape).not.toHaveBeenCalled();

    grid.setShape('HEX_POINTY');
    echo(maps, 'HEX_POINTY', {});
    expect(notices.notices()).toEqual([]);

    grid.setShape('HEX_FLAT');
    echo(maps, 'HEX_FLAT', { bat: { x: 250, y: 100 } });
    expect(notices.notices().map((n) => n.text)).toEqual([
      'Cave has flat-top hexes now. Bat moved into the nearest hex.',
    ]);

    notices.dismiss(notices.notices()[0].id);
    grid.setShape('SQUARES');
    echo(maps, 'SQUARES', { bat: { x: 245, y: 105 } });
    expect(notices.notices().map((n) => n.text)).toEqual([
      'Cave has squares now. Bat moved into the nearest square.',
    ]);
  });

  it('lets the notice go when changes one after the other bring everybody back where they were', () => {
    const { grid, maps, notices } = cave();

    grid.setShape('HEX_FLAT');
    echo(maps, 'HEX_FLAT', { bat: { x: 250, y: 100 } });
    grid.setShape('SQUARES');
    echo(maps, 'SQUARES', { bat: { x: 245, y: 105 } });

    expect(notices.notices()).toEqual([]);
  });

  it('takes changes made one after the other back together, to the grid before the first', () => {
    const { grid, store, maps, notices } = cave();

    grid.setShape('HEX_FLAT');
    echo(maps, 'HEX_FLAT', { pip: { x: 110, y: 100 } });
    grid.setShape('HEX_POINTY');
    echo(maps, 'HEX_POINTY', { pip: { x: 112, y: 98 }, orc: { x: 180, y: 110 } });

    // Told from the grid before the first change, which Undo goes back to.
    expect(notices.notices().map((n) => n.text)).toEqual([
      'Cave has hexes now. 2 PCs and NPCs moved into the nearest hexes.',
    ]);
    notices.act(notices.notices()[0].id);
    expect(store.setGridShape).toHaveBeenLastCalledWith(
      'SQUARES',
      [
        { tokenId: 'pip', x: 105, y: 105 },
        { tokenId: 'orc', x: 175, y: 105 },
      ],
      'm1',
    );
  });

  it('starts afresh once the notice is gone', () => {
    const { grid, store, maps, notices } = cave();

    grid.setShape('HEX_FLAT');
    echo(maps, 'HEX_FLAT', { pip: { x: 110, y: 100 } });
    notices.dismiss(notices.notices()[0].id);
    grid.setShape('SQUARES');
    echo(maps, 'SQUARES', { pip: { x: 105, y: 105 } });

    notices.act(notices.notices()[0].id);
    expect(store.setGridShape).toHaveBeenLastCalledWith(
      'HEX_FLAT',
      [{ tokenId: 'pip', x: 110, y: 100 }],
      'm1',
    );
  });
});
