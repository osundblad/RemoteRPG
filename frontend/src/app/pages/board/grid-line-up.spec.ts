import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { travelMap } from '../../../testing/travel-map';
import { TravelCommands } from '../../core/commands/travel-commands';
import { hexCenter } from '../../core/hexes';
import { GridShape } from '../../core/models';
import { NoticeService } from '../../ui/notices';
import { setupBoardCommands } from '../../../testing/board-commands';

/** The first map, called Cave, with a picture at 80% from (10, 20) and the given grid. */
function cave(gridShape: GridShape = 'SQUARES') {
  const set = setupBoardCommands();
  set.maps.update((all) =>
    all.map((m, i) =>
      i === 0
        ? {
            ...m,
            name: 'Cave',
            gridShape,
            mapImageId: 'pic',
            imageScale: 0.8,
            imageOffsetX: 10,
            imageOffsetY: 20,
          }
        : m,
    ),
  );
  TestBed.tick();
  return { ...set, notices: TestBed.inject(NoticeService) };
}

describe('GridLineUp', () => {
  it('waits for two clicks and the count, then scales and moves the picture, with Undo putting it back', () => {
    const { lineUp, store, notices } = cave();

    lineUp.start();
    expect(lineUp.state()).toEqual({ step: 'first' });
    expect(lineUp.picking()).toBe(true);
    lineUp.pick({ x: 110, y: 120 });
    // Eight of the picture's squares to the right, 40 pixels apart at 80%.
    lineUp.pick({ x: 110 + 8 * 40, y: 121 });
    expect(lineUp.state()).toMatchObject({ step: 'count', guess: 5 });
    expect(lineUp.picking()).toBe(false);

    lineUp.finish(8);

    expect(store.setImageScale).toHaveBeenCalledExactlyOnceWith(1.4, 'm1');
    const [x, y] = store.setImageOffset.mock.calls[0];
    // The first click's point of the picture now lies on the middle of a square.
    const u = (110 - 10) / 0.8;
    const v = (120 - 20) / 0.8;
    expect((x + u * 1.4 - 35) % 70).toBeCloseTo(0, 0);
    expect((y + v * 1.4 - 35) % 70).toBeCloseTo(0, 0);
    expect(lineUp.state()).toBeNull();

    const [told] = notices.notices();
    expect([told.text, told.action?.label]).toEqual([
      "Cave's picture is lined up with the grid now (scale 140%).",
      'Undo',
    ]);
    notices.act(told.id);
    expect(store.setImageScale).toHaveBeenLastCalledWith(0.8, 'm1');
    expect(store.setImageOffset).toHaveBeenLastCalledWith(10, 20, 'm1');
  });

  it('asks again for a second click too near the first or off the lines of hexes', () => {
    const { lineUp } = cave('HEX_POINTY');
    lineUp.start();
    const first = hexCenter('HEX_POINTY', { q: 1, r: 1 });
    lineUp.pick(first);

    lineUp.pick({ x: first.x + 10, y: first.y });
    expect(lineUp.state()).toMatchObject({
      step: 'second',
      problem: 'That is the hex clicked first: click one far away.',
    });
    lineUp.pick({ x: first.x, y: first.y + 500 });
    expect(lineUp.state()).toMatchObject({
      step: 'second',
      problem:
        'That one is not on a straight line of hexes from the first: click one along a line through their sides.',
    });
    lineUp.pick(hexCenter('HEX_POINTY', { q: 1 + 6, r: 1 }));
    expect(lineUp.state()).toMatchObject({ step: 'count', guess: 6, problem: null });
  });

  it('refuses a count that is not whole or needs a scale out of range, keeping the step', () => {
    const { lineUp, store } = cave();
    lineUp.start();
    lineUp.pick({ x: 100, y: 100 });
    lineUp.pick({ x: 100, y: 800 });

    lineUp.finish(2.5);
    expect(lineUp.state()).toMatchObject({
      step: 'count',
      problem: 'Type how many squares apart they are, a whole number.',
    });
    lineUp.finish(100);
    expect(lineUp.state()).toMatchObject({
      step: 'count',
      problem: 'That needs a scale of 800%; the scale can be 10% to 400%.',
    });
    expect(store.setImageScale).not.toHaveBeenCalled();
  });

  it('stops when another map is shown, its picture goes or the GM looks as a player', () => {
    const { lineUp, shownMap, maps, store } = cave();
    lineUp.start();
    shownMap.set('m2');
    TestBed.tick();
    expect(lineUp.state()).toBeNull();

    shownMap.set('m1');
    lineUp.start();
    maps.update((all) => all.map((m, i) => (i === 0 ? { ...m, mapImageId: null } : m)));
    TestBed.tick();
    expect(lineUp.state()).toBeNull();
    lineUp.start();
    expect(lineUp.state()).toBeNull(); // no picture to line up

    maps.update((all) => all.map((m, i) => (i === 0 ? { ...m, mapImageId: 'pic' } : m)));
    lineUp.start();
    store.seesAsGm.set(false);
    TestBed.tick();
    expect(lineUp.state()).toBeNull();
  });

  it('lines up the picture a travel map is painted over, further than a background can be scaled', () => {
    const set = cave('HEX_FLAT');
    const setPicture = vi
      .spyOn(TestBed.inject(TravelCommands), 'setPicture')
      .mockReturnValue(undefined);
    const picture = { imageId: 'land', scale: 0.05, x: 0, y: 0 };
    set.maps.update((all) =>
      all.map((m, i) =>
        i === 0 ? { ...m, mapImageId: null, travel: { ...travelMap(), picture } } : m,
      ),
    );
    TestBed.tick();
    const { lineUp, notices, store } = set;
    lineUp.start();
    const first = hexCenter('HEX_FLAT', { q: 1, r: 1 });
    lineUp.pick(first);
    lineUp.pick({ x: first.x, y: first.y + 140 });
    lineUp.finish(4);
    const [mapId, placed] = setPicture.mock.lastCall!;
    expect([mapId, placed.imageId, placed.scale]).toEqual(['m1', 'land', 0.1]);
    expect(store.setImageScale).not.toHaveBeenCalled();
    notices.act(notices.notices()[0].id);
    expect(setPicture).toHaveBeenLastCalledWith('m1', picture);
  });
});
