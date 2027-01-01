import { Container, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { fakeBoard, renderState } from '../../../testing/pixi-board';
import { PLAIN_LAND, TRAVEL_TIMES, travelMap, travelSite } from '../../../testing/travel-map';
import { hexCenter, hexCorners } from '../../core/hexes';
import type { Point } from '../../core/point';
import type { TravelSite } from '../../core/models';
import { Brush, FIRST_BRUSH } from '../../travel/brush';
import { FOREST, HILLS, SEA } from '../../travel/land-kinds';
import { Land } from '../../travel/land';
import { DIRECTIONS, LandGrid } from '../../travel/land-grid';
import { atCorner, wayIn, wholeSide } from '../../travel/roads';
import type { Viewer } from './board-context';
import { LandLayer } from './land-layer';
import { lineBetween } from '../../travel/line-between';
import { LandTool } from './land-tool';

const grid = new LandGrid('HEX_FLAT', 8, 6);
const MIDDLE = 2 * 8 + 3;
const at = (index: number) => hexCenter('HEX_FLAT', grid.hex(index));
const below = MIDDLE + 8;

function setup(brush: Partial<Brush> = {}, travel = travelMap(), viewer: Partial<Viewer> = {}) {
  const state = renderState({ travel, gridShape: 'HEX_FLAT' });
  const { board, callbacks } = fakeBoard({ tool: 'land', ...viewer }, state);
  const layer = new LandLayer();
  layer.sync(state);
  const tool = new LandTool(board, layer);
  tool.setBrush({ ...FIRST_BRUSH, reach: 0, ...brush });
  /** The map after the last painting sent. */
  const after = () => {
    const [mapId, hexes] = callbacks.paintLand.mock.lastCall!;
    expect(mapId).toBe('m1');
    return { hexes: hexes.hexes, land: Land.of(Land.painted(travel, hexes)) };
  };
  return { tool, layer, callbacks, after };
}

describe('LandTool', () => {
  it('paints a hex pressed, and sends it when let go of', () => {
    const { tool, layer, callbacks, after } = setup({ terrain: HILLS, vegetation: FOREST });
    expect(tool.press(at(MIDDLE))).toBe(true);
    expect(layer.land!.at(MIDDLE).terrain).toBe(HILLS);
    expect(callbacks.paintLand).not.toHaveBeenCalled();

    tool.end();
    expect(after().hexes).toEqual([MIDDLE]);
    expect(after().land.at(MIDDLE)).toEqual({ ...PLAIN_LAND, terrain: HILLS, vegetation: FOREST });
  });

  it('erases land to what the map was made of, and heights to the usual ones, over the brush’s size', () => {
    const hill = { ...PLAIN_LAND, terrain: HILLS, vegetation: FOREST, altitude: 900 };
    const map = travelMap({ [MIDDLE]: hill, [below]: hill });
    const rules = { exploredAround: 1, times: TRAVEL_TIMES, encounters: [], base: 'SEA' };
    const land = setup({ how: 'erase', reach: 1 }, { ...map, rules });
    land.tool.press(at(MIDDLE));
    land.tool.end();
    expect(land.after().hexes).toHaveLength(7);
    expect(land.after().land.at(below)).toMatchObject({
      terrain: SEA,
      vegetation: 0,
      altitude: 900,
    });

    const height = setup({ what: 'height', how: 'erase' }, map);
    height.tool.press(at(MIDDLE));
    height.tool.end();
    expect(height.after().land.at(MIDDLE)).toEqual({ ...hill, altitude: PLAIN_LAND.altitude });
  });

  it('ends the stroke as it is when the brush becomes another in the middle of it', () => {
    const { tool, callbacks, after } = setup(
      { how: 'erase', what: 'height' },
      travelMap({ [MIDDLE]: { altitude: 900 } }),
    );
    tool.press(at(MIDDLE));
    tool.setBrush({ ...FIRST_BRUSH, what: 'height' });
    expect(after().land.at(MIDDLE).altitude).toBe(PLAIN_LAND.altitude);
    tool.follow(at(below));
    tool.end();
    expect(callbacks.paintLand).toHaveBeenCalledOnce();
  });

  it("sends the roads along the sides only when some go under water, so that a co-GM's stay", () => {
    const land = setup({ terrain: HILLS });
    land.tool.press(at(MIDDLE));
    land.tool.end();
    expect(land.callbacks.paintLand.mock.lastCall![1].sideRoads).toBeUndefined();

    const drowned = setup({ terrain: SEA }, travelMap({ [MIDDLE]: { sideRoads: 0b100 } }));
    drowned.tool.press(at(MIDDLE));
    drowned.tool.end();
    expect(drowned.after().land.at(MIDDLE).sideRoads).toBe(0);
  });

  it('draws the rivers and roads anew when a site is moved, not when its text changes', () => {
    const { layer } = setup();
    const roads = () =>
      layer.layer.children[1].children.flatMap((coat) => [...(coat as Container).children]);
    const show = (site: Partial<TravelSite>) =>
      layer.sync(
        renderState({
          travel: { ...travelMap({ 9: { sideRoads: wholeSide(0) } }), sites: [travelSite(site)] },
          gridShape: 'HEX_FLAT',
        }),
      );
    show({ hex: 9 });
    const drawn = roads();
    expect(drawn).not.toHaveLength(0);
    show({ hex: 9, name: 'Weisdorf', playerText: 'Burned down' });
    expect(roads()).toEqual(drawn);
    show({ hex: 9, place: 3 });
    expect(roads().some((mesh) => drawn.includes(mesh))).toBe(false);
  });

  it('jumps over no hex in a quick stroke, and sends it as one', () => {
    const { tool, callbacks, after } = setup();
    tool.press(at(MIDDLE));
    tool.follow(at(MIDDLE + 3 * 8));
    tool.end();
    expect(after().hexes).toEqual([MIDDLE, below, below + 8, below + 16]);
    expect(callbacks.paintLand).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when nothing changed, nor when the stroke is dropped', () => {
    const { tool, layer, callbacks } = setup({ terrain: null, vegetation: null });
    tool.press(at(MIDDLE));
    tool.end();
    tool.setBrush({ ...FIRST_BRUSH });
    tool.press(at(MIDDLE));
    tool.cancel();
    tool.end();
    expect(callbacks.paintLand).not.toHaveBeenCalled();
    expect(layer.land!.at(MIDDLE)).toEqual(PLAIN_LAND);
  });

  it('fills the hexes that look the same with one click', () => {
    const { tool, after } = setup({ how: 'fill', terrain: SEA });
    expect(tool.press(at(MIDDLE))).toBe(false);
    expect(after().hexes).toHaveLength(48);
  });

  it('takes up what a hex has', () => {
    const travel = travelMap({ [MIDDLE]: { terrain: HILLS, vegetation: FOREST } });
    const { tool, callbacks } = setup({ how: 'pick' }, travel);
    tool.press(at(MIDDLE));
    expect(callbacks.pickUpLand).toHaveBeenCalledWith(
      expect.objectContaining({ how: 'brush', terrain: HILLS, vegetation: FOREST }),
    );
  });

  it('draws a road from hex to hex, and takes the roads of a hex away', () => {
    const { tool, after } = setup({ what: 'road' });
    tool.press(at(MIDDLE));
    tool.follow(at(below));
    tool.end();
    const road = grid.between(MIDDLE, below, 'road')!;
    expect(after().land.at(road.index).lines).toBe(road.bit);

    const drawn = travelMap({ [road.index]: { lines: road.bit | 1 } });
    const erasing = setup({ what: 'road', how: 'erase' }, drawn);
    erasing.tool.press(at(below));
    erasing.tool.end();
    expect(erasing.after().land.at(road.index).lines).toBe(1); // the river stays
  });

  describe('with a road along the sides', () => {
    const sides = (hex: number, land: Land) => land.at(hex).sideRoads;
    /** A point just inside a hex, by the middle of the side it shares with a neighbor. */
    const inside = (hex: number, next: number) => {
      const [a, b] = lineBetween(grid, hex, next, 'river');
      const middle = at(hex);
      return {
        x: (a.x + b.x) / 2 + (middle.x - (a.x + b.x) / 2) * 0.15,
        y: (a.y + b.y) / 2 + (middle.y - (a.y + b.y) / 2) * 0.15,
      };
    };

    it('draws one piece with a click, on the side of the line that was pressed', () => {
      const { tool, after } = setup({ what: 'road', road: 'sides' });
      tool.press(inside(MIDDLE, below));
      tool.end();
      expect(after().hexes).toEqual([MIDDLE]);
      expect(sides(MIDDLE, after().land)).toBe(wholeSide(grid.sideTo(MIDDLE, below)));
      tool.press(inside(below, MIDDLE));
      tool.end();
      expect(after().hexes).toEqual([below]);
    });

    it('goes round on the bank it was begun on, whichever side the pointer strays to', () => {
      const { tool, after } = setup({ what: 'road', road: 'sides' });
      // Along the lower sides of a row of hexes, straying below the line on the way.
      const row = [17, 18, 19, 20, 21];
      tool.press(inside(row[0], row[0] + 8));
      row.slice(1).forEach((hex) => tool.follow(inside(hex + 8, hex)));
      tool.end();
      const { hexes, land } = after();
      expect(hexes.length).toBeGreaterThan(3);
      const kept = hexes.filter((hex) => row.includes(hex));
      expect(kept).toEqual(hexes);
      hexes.forEach((hex) => expect(sides(hex, land)).not.toBe(0));
    });

    it('lies on the land beside water, and not between two hexes of water', () => {
      const shore = travelMap({ [below]: { terrain: SEA } });
      const { tool, after } = setup({ what: 'road', road: 'sides' }, shore);
      tool.press(inside(below, MIDDLE));
      tool.end();
      expect(after().hexes).toEqual([MIDDLE]);

      const sea = travelMap({ [below]: { terrain: SEA }, [MIDDLE]: { terrain: SEA } });
      const drowned = setup({ what: 'road', road: 'sides' }, sea);
      drowned.tool.press(inside(MIDDLE, below));
      drowned.tool.end();
      expect(drowned.callbacks.paintLand).not.toHaveBeenCalled();
    });

    it('is shown before the press, and erased piece by piece, the nearest first', () => {
      const { tool } = setup({ what: 'road', road: 'sides' });
      tool.follow(inside(MIDDLE, below));
      expect(tool.outline.bounds.width).toBeGreaterThan(0);

      const side = grid.sideTo(MIDDLE, below);
      const road = grid.between(MIDDLE, below, 'road')!;
      const both = travelMap({
        [road.index]: { lines: road.bit, sideRoads: wholeSide(side) | wholeSide(side + 3) },
      });
      const erasing = setup({ what: 'road', how: 'erase' }, both);
      const [a] = lineBetween(grid, MIDDLE, below, 'river');
      erasing.tool.press({ x: a.x, y: a.y });
      erasing.tool.end();
      const { land } = erasing.after();
      expect(sides(MIDDLE, land)).toBe(wholeSide(side + 3));
      expect(land.at(road.index).lines).toBe(road.bit);
    });

    describe('that joins one through the hexes', () => {
      const corners = hexCorners('HEX_FLAT', grid.hex(MIDDLE));
      const side = grid.sideTo(MIDDLE, below);
      const road = grid.between(MIDDLE, below, 'road')!;
      const crossed = () => travelMap({ [road.index]: { lines: road.bit } });
      const [first, last] = [corners[(side + 1) % 6], corners[(side + 2) % 6]];
      /** A point some of the way from the middle of the hex to another one. */
      const out = (to: Point, share: number) => between(at(MIDDLE), to, share);
      const between = (a: Point, b: Point, share: number) => ({
        x: a.x + (b.x - a.x) * share,
        y: a.y + (b.y - a.y) * share,
      });
      const drawn = (points: Point[], travel = travelMap()) => {
        const made = setup({ what: 'road', road: 'sides' }, travel);
        made.tool.press(points[0]);
        points.slice(1).forEach((point) => made.tool.follow(point));
        made.tool.end();
        return made;
      };

      it.each([0, 1, 2, 3, 4, 5])('goes from corner %i in to the middle, and back out', (i) => {
        const inward = drawn([out(corners[i], 0.9), at(MIDDLE)]);
        expect(inward.after().hexes).toEqual([MIDDLE]);
        expect(sides(MIDDLE, inward.after().land)).toBe(wayIn(i));
        const outward = drawn([at(MIDDLE), out(corners[i], 0.9)]);
        expect(sides(MIDDLE, outward.after().land)).toBe(wayIn(i));
      });

      it('goes on through the middle to another corner, and along a side from there', () => {
        const { after } = drawn([
          out(corners[0], 0.9),
          at(MIDDLE),
          out(first, 0.95),
          out(last, 0.95),
        ]);
        expect(sides(MIDDLE, after().land)).toBe(wayIn(0) | wayIn(side + 1) | wholeSide(side));
      });

      it('takes the way in back when it goes out as it came, but not one that was there', () => {
        const wrongTurn = [out(first, 0.9), at(MIDDLE), out(first, 0.95), out(last, 0.95)];
        expect(sides(MIDDLE, drawn(wrongTurn).after().land)).toBe(wholeSide(side));
        const there = travelMap({ [MIDDLE]: { sideRoads: wayIn(side + 1) } });
        expect(sides(MIDDLE, drawn(wrongTurn, there).after().land)).toBe(
          wayIn(side + 1) | wholeSide(side),
        );
        const { callbacks } = drawn([at(MIDDLE), out(first, 0.9), at(MIDDLE)]);
        expect(callbacks.paintLand).not.toHaveBeenCalled();
      });

      it('does not go in while it follows the sides, though it cuts the corners', () => {
        const round = [0, 1, 2, 3, 4, 5, 0].map((i) => out(corners[i], 0.75));
        const all = sides(MIDDLE, drawn(round).after().land);
        expect([0, 1, 2, 3, 4, 5].filter((i) => all & wayIn(i))).toEqual([]);
        expect(all).not.toBe(0);
      });

      it('never goes in to the middle past a river, nor to one in water', () => {
        const river = grid.between(MIDDLE, below, 'river')!;
        const beside = between(first, at(MIDDLE), 0.1);
        const along = [between(last, at(MIDDLE), 0.1), beside, at(below)];
        const { after } = drawn(along, travelMap({ [river.index]: { lines: river.bit } }));
        expect(after().hexes).toEqual([MIDDLE]);
        const { callbacks } = drawn(
          [out(corners[0], 0.9), at(MIDDLE)],
          travelMap({ [MIDDLE]: { terrain: SEA } }),
        );
        expect(callbacks.paintLand).not.toHaveBeenCalled();
      });

      it.each([
        ['before it is there', 0.45],
        ['just past it', 0.6],
      ])('stops at the crossing when let go of %s', (_, share) => {
        const alongIt = (part: number) => between(at(MIDDLE), between(first, last, part), 0.85);
        const { after } = drawn([alongIt(0), alongIt(share)], crossed());
        expect(sides(MIDDLE, after().land)).toBe(wholeSide(side) & atCorner(side + 1));
        const on = drawn([alongIt(0), alongIt(share), alongIt(1)], crossed());
        expect(sides(MIDDLE, on.after().land)).toBe(wholeSide(side));
        const open = drawn([alongIt(0), alongIt(0.6)]);
        expect(sides(MIDDLE, open.after().land)).toBe(wholeSide(side)); // nothing crosses it
      });

      it('begins at the crossing, towards either end', () => {
        const crossing = between(at(MIDDLE), between(first, last, 0.5), 0.8);
        for (const [end, corner] of [
          [first, side + 1],
          [last, side + 2],
        ] as const) {
          const { after } = drawn([crossing, out(end, 0.95)], crossed());
          expect(sides(MIDDLE, after().land)).toBe(wholeSide(side) & atCorner(corner));
        }
        expect(sides(MIDDLE, drawn([crossing], crossed()).after().land)).toBe(wholeSide(side));
      });

      it('is drawn by a click between the middle and a corner, but not in the middle', () => {
        expect(sides(MIDDLE, drawn([out(corners[4], 0.5)]).after().land)).toBe(wayIn(4));
        expect(drawn([at(MIDDLE)]).callbacks.paintLand).not.toHaveBeenCalled();
      });

      it('shows a dot in the middle and at a crossing, before the press and during it', () => {
        const { tool } = setup({ what: 'road', road: 'sides' }, crossed());
        const crossing = between(at(MIDDLE), between(first, last, 0.5), 0.8);
        const middleOf = ({ outline }: LandTool) => {
          const { x, y, width, height } = outline.bounds;
          return { x: x + width / 2, y: y + height / 2, width };
        };
        const isDotAt = ({ x, y }: Point) => {
          const dot = middleOf(tool);
          expect(dot.width).toBeGreaterThan(5);
          expect(Math.hypot(dot.x - x, dot.y - y)).toBeLessThan(1);
        };
        tool.follow(at(MIDDLE));
        isDotAt(at(MIDDLE));
        tool.press(out(first, 0.95));
        tool.follow(at(MIDDLE));
        isDotAt(at(MIDDLE));
        tool.cancel();
        tool.press(out(first, 0.95));
        tool.follow(crossing);
        const dot = middleOf(tool);
        expect(Math.hypot(dot.x - crossing.x, dot.y - crossing.y)).toBeLessThan(2);
      });

      it('is taken away as it was drawn, a half as a half', () => {
        const half = wholeSide(side) & atCorner(side + 1);
        const land = travelMap({ [MIDDLE]: { sideRoads: half | wayIn(side + 1) } });
        const { tool, after } = setup({ what: 'road', how: 'erase' }, land);
        tool.press(between(at(MIDDLE), between(first, last, 0.4), 0.8));
        tool.end();
        expect(sides(MIDDLE, after().land)).toBe(wayIn(side + 1));
      });
    });
  });

  it('paints plain on plain where there is a picture under the map', () => {
    const { tool, after } = setup(
      { terrain: null, vegetation: null },
      travelMap({ [MIDDLE]: { painted: 0 } }),
    );
    tool.press(at(MIDDLE));
    tool.end();
    expect(after().hexes).toEqual([MIDDLE]);
    expect(after().land.at(MIDDLE).painted).toBe(1);
  });

  it('draws a river along the side the pointer is near, and none from the middle of a hex', () => {
    const { tool, callbacks, after } = setup({ what: 'river' });
    tool.press(at(MIDDLE));
    tool.end();
    expect(callbacks.paintLand).not.toHaveBeenCalled();

    const [a, b] = lineBetween(grid, MIDDLE, below, 'river');
    const side = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 1 };
    tool.press(side);
    tool.end();
    const river = grid.between(MIDDLE, below, 'river')!;
    expect(after().land.at(river.index).lines).toBe(river.bit);
  });

  it('draws a river that hangs together, however the pointer is dragged', () => {
    const { tool, after } = setup({ what: 'river' });
    const from = at(9);
    const to = at(4 * 8 + 6);
    tool.press(from);
    tool.follow({ x: (from.x + to.x) / 2 + 20, y: (from.y + to.y) / 2 - 15 });
    tool.follow(to);
    tool.end();

    const { land } = after();
    const ends = new Map<string, number>();
    for (let index = 0; index < grid.size; index++) {
      DIRECTIONS.forEach((_, d) => {
        if (land.at(index).lines & (1 << d)) {
          for (const { x, y } of lineBetween(grid, index, grid.next(index, d), 'river')) {
            const key = `${Math.round(x)},${Math.round(y)}`;
            ends.set(key, (ends.get(key) ?? 0) + 1);
          }
        }
      });
    }
    // One line: two ends, and each corner between them has two of its sides.
    expect([...ends.values()].filter((n) => n === 1)).toHaveLength(2);
    expect([...ends.values()].every((n) => n <= 2)).toBe(true);
    expect(ends.size).toBeGreaterThan(5);
  });

  it('takes away the river along the side the pointer is near', () => {
    const river = grid.between(MIDDLE, below, 'river')!;
    const drawn = travelMap({ [river.index]: { lines: river.bit } });
    const { tool, after } = setup({ what: 'river', how: 'erase' }, drawn);
    const [a, b] = lineBetween(grid, MIDDLE, below, 'river');
    tool.press({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    tool.end();
    expect(after().land.at(river.index).lines).toBe(0);
  });

  it('is only for the GM, on a map with a land, and on its hexes', () => {
    const player = setup({}, travelMap(), { isGm: false });
    expect(player.tool.press(at(MIDDLE))).toBe(false);
    const { tool, layer } = setup();
    expect(tool.press({ x: -500, y: -500 })).toBe(false);
    layer.sync(renderState());
    expect(tool.active()).toBe(false);
    expect(tool.press(at(MIDDLE))).toBe(false);
  });

  it('outlines what it would paint, until the pointer leaves', () => {
    const { tool } = setup();
    tool.follow(at(MIDDLE));
    expect(tool.outline.bounds.width).toBeGreaterThan(0);
    tool.leave();
    expect(tool.outline.bounds.width).toBe(0);
  });
});

describe('LandLayer', () => {
  const tiles = (layer: LandLayer) => (layer.layer.children[0] as Container).children as Sprite[];
  const labels = (layer: LandLayer) => (layer.layer.children[3] as Container).children;

  it('has a tile for each hex, and changes only those painted', () => {
    const travel = travelMap();
    const { layer } = setup({}, travel);
    expect(tiles(layer)).toHaveLength(48);
    const [first, second] = tiles(layer).map((tile) => tile.texture);
    expect(first).toBe(second); // cut from one picture, once

    const next = travelMap({ 1: { terrain: SEA } });
    layer.sync(renderState({ travel: next, gridShape: 'HEX_FLAT' }));
    expect(tiles(layer)[0].texture).toBe(first);
    expect(tiles(layer)[1].texture).not.toBe(first);
  });

  it('keeps what was painted in sight until the map has it, and then shows the map', () => {
    const { tool, layer } = setup({ terrain: HILLS });
    tool.press(at(MIDDLE));
    tool.end();
    expect(layer.land!.at(MIDDLE).terrain).toBe(HILLS);
    layer.sync(renderState({ travel: travelMap(), gridShape: 'HEX_FLAT' }));
    expect(layer.land!.at(MIDDLE)).toEqual(PLAIN_LAND);
  });

  it('shows over a picture the painted hexes thinner, and only the edges of the others', () => {
    const { layer } = setup({}, travelMap({ 1: { painted: 0 } }));
    const plain = tiles(layer)[1].texture;
    layer.setOverPicture(0.6);
    expect(
      tiles(layer)
        .map((tile) => tile.alpha)
        .slice(0, 3),
    ).toEqual([0.6, 1, 0.6]);
    expect(tiles(layer)[1].texture).not.toBe(plain);
    layer.setOverPicture(null);
    expect(tiles(layer)[1].texture).toBe(plain);
    expect(tiles(layer)[0].alpha).toBe(1);
  });

  it('writes the heights while asked to, but none in a hex not explored', () => {
    const { layer } = setup({}, travelMap({ 0: { terrain: 0 } }));
    layer.showHeights(true);
    expect(labels(layer)).toHaveLength(47);
    layer.showHeights(false);
    expect(labels(layer)).toHaveLength(0);
  });

  it('shows the GM the hexes not explored darker, but for while they paint', () => {
    const layer = new LandLayer();
    const travel = Land.changed(travelMap(), { explored: [MIDDLE] });
    const state = renderState({ travel, gridShape: 'HEX_FLAT' });
    layer.sync(state);
    const tint = (index: number) => (layer.layer.children[0].children[index] as Sprite).tint;
    expect(tint(MIDDLE)).toBe(0xffffff);
    expect(tint(below)).toBeLessThan(0xffffff);
    layer.setExploredDraft(new Map([[below, true]]));
    expect(tint(below)).toBe(0xffffff);
    layer.setExploredDraft(new Map());
    layer.setPainting(true);
    expect(tint(below)).toBe(0xffffff);
    layer.setPainting(false);
    expect(tint(below)).toBeLessThan(0xffffff);
    layer.sync({ ...state, isGm: false });
    expect(tint(below)).toBe(0xffffff);
  });

  it('is empty on a map without a land', () => {
    const { layer } = setup();
    layer.sync(renderState());
    expect(layer.layer.visible).toBe(false);
    expect(layer.land).toBeNull();
    expect(tiles(layer)).toHaveLength(0);
    layer.destroy();
  });
});
