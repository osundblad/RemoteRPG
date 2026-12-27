import { describe, expect, it } from 'vitest';
import { fakeBoard, renderState } from '../../../testing/pixi-board';
import { travelMap } from '../../../testing/travel-map';
import { hexCenter } from '../../core/hexes';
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
  return { tool: new HexTool(board, layer), layer, callbacks };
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
    expect(callbacks.placeSite).toHaveBeenCalledExactlyOnceWith(5);
    tool.press({ x: -500, y: -500 });
    expect(callbacks.placeSite).toHaveBeenCalledOnce();
  });

  it('is the GM’s alone', () => {
    const { tool, callbacks } = setup({ isGm: false, tool: 'site' });
    expect(tool.press(at(5))).toBe(false);
    expect(callbacks.placeSite).not.toHaveBeenCalled();
  });
});
