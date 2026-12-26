import { Container, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { fakeBoard, renderState } from '../../../testing/pixi-board';
import { PLAIN_LAND, travelMap } from '../../../testing/travel-map';
import { hexCenter } from '../../core/hexes';
import { Brush, FIRST_BRUSH } from '../../travel/brush';
import { FOREST, HILLS, SEA } from '../../travel/land-kinds';
import { Land } from '../../travel/land';
import { DIRECTIONS, LandGrid } from '../../travel/land-grid';
import type { Viewer } from './board-context';
import { LandLayer, lineBetween } from './land-layer';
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
