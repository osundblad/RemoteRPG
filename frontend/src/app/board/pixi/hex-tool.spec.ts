import { describe, expect, it, vi } from 'vitest';
import { fakeBoard, renderState } from '../../../testing/pixi-board';
import { travelMap } from '../../../testing/travel-map';
import { hexCenter, hexCorners } from '../../core/hexes';
import { Land } from '../../travel/land';
import { LandGrid } from '../../travel/land-grid';
import type { Viewer } from './board-context';
import { HexTool } from './hex-tool';
import { LandLayer } from './land-layer';

const grid = new LandGrid('HEX_FLAT', 8, 6);
const at = (index: number) => hexCenter('HEX_FLAT', grid.hex(index));

function setup(viewer: Partial<Viewer> = {}, explored: number[] = []) {
  const travel = Land.changed(travelMap(), { explored });
  const state = renderState({ travel, gridShape: 'HEX_FLAT' });
  const { board, callbacks } = fakeBoard({ tool: 'explore', ...viewer }, state);
  const layer = new LandLayer();
  layer.sync(state);
  return { tool: new HexTool(board, layer), layer, callbacks, board };
}

describe('HexTool', () => {
  it('marks the hexes gone over as explored, jumping over none, in one go', () => {
    const { tool, layer, callbacks } = setup();
    expect(tool.press(at(3))).toBe(true);
    tool.follow(at(3 + 2 * 8));
    expect(layer.land!.isExplored(11)).toBe(true);
    expect(callbacks.exploreHexes).not.toHaveBeenCalled();
    tool.end();
    expect(callbacks.exploreHexes).toHaveBeenCalledExactlyOnceWith('m1', [3, 11, 19], true);
  });

  it('marks only those that are not so already', () => {
    const { tool, callbacks } = setup({ tool: 'unexplore' }, [3]);
    tool.press(at(3));
    tool.follow(at(11));
    tool.end();
    expect(callbacks.exploreHexes).toHaveBeenCalledWith('m1', [3], false);
    callbacks.exploreHexes.mockClear();
    tool.press(at(20));
    tool.end();
    expect(callbacks.exploreHexes).not.toHaveBeenCalled();
  });

  it('shows the map as it was when the stroke is dropped', () => {
    const { tool, layer, callbacks } = setup();
    tool.press(at(3));
    tool.cancel();
    expect(layer.land!.isExplored(3)).toBe(false);
    tool.end();
    expect(callbacks.exploreHexes).not.toHaveBeenCalled();
  });

  it('puts a site in the hex pressed, on the map alone', () => {
    const { tool, callbacks } = setup({ tool: 'site' });
    expect(tool.press(at(5))).toBe(false);
    expect(callbacks.placeSite).toHaveBeenCalledExactlyOnceWith(5, 0);
    tool.press({ x: -500, y: -500 });
    expect(callbacks.placeSite).toHaveBeenCalledOnce();
  });

  it('puts a site at the corner pressed near, but in the middle when the map is small on the screen', () => {
    const { tool, callbacks, board } = setup({ tool: 'site' });
    const corner = hexCorners('HEX_FLAT', grid.hex(11))[2];
    const middle = at(11);
    const near = {
      x: middle.x + (corner.x - middle.x) * 0.8,
      y: middle.y + (corner.y - middle.y) * 0.8,
    };
    tool.press(near);
    expect(callbacks.placeSite).toHaveBeenLastCalledWith(11, 3);
    vi.spyOn(board.view, 'scale', 'get').mockReturnValue(0.3);
    tool.press(near);
    expect(callbacks.placeSite).toHaveBeenLastCalledWith(11, 0);
  });

  it('shows the sign where it would go before the press', () => {
    const { tool } = setup({ tool: 'site' });
    const corner = hexCorners('HEX_FLAT', grid.hex(11))[2];
    tool.follow({ x: corner.x - 2, y: corner.y - 2 });
    expect(
      tool.outline.context.instructions.filter(({ action }) => action === 'fill'),
    ).toHaveLength(1);
    tool.leave();
    expect(tool.outline.context.instructions).toHaveLength(0);
  });

  it('is the GM’s alone', () => {
    const { tool, callbacks } = setup({ isGm: false, tool: 'site' });
    expect(tool.press(at(5))).toBe(false);
    expect(callbacks.placeSite).not.toHaveBeenCalled();
  });
});
