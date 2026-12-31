import { describe, expect, it, vi } from 'vitest';
import { fakeBoard, renderState } from '../../../testing/pixi-board';
import { travelMap, travelSite } from '../../../testing/travel-map';
import { hexCenter, hexCorners } from '../../core/hexes';
import type { TravelSite } from '../../core/models';
import type { Point } from '../../core/point';
import { Brush, FIRST_BRUSH } from '../../travel/brush';
import { LandGrid } from '../../travel/land-grid';
import type { Viewer } from './board-context';
import { LandLayer } from './land-layer';
import { SiteTool } from './site-tool';
import { TravelLayer } from './travel-layer';

const grid = new LandGrid('HEX_FLAT', 8, 6);
const at = (index: number) => hexCenter('HEX_FLAT', grid.hex(index));

function setup(
  brush: Partial<Brush> = {},
  viewer: Partial<Viewer> = {},
  cave: Partial<TravelSite> = { hex: 20 },
) {
  const travel = {
    ...travelMap(),
    sites: [travelSite({ id: 'town', hex: 11 }), travelSite({ id: 'cave', ...cave })],
  };
  const state = renderState({ travel, gridShape: 'HEX_FLAT' });
  const { board, callbacks } = fakeBoard({ tool: 'land', ...viewer }, state);
  const layer = new LandLayer();
  layer.sync(state);
  const signs = new TravelLayer(board);
  signs.sync({ travel, selectedPartyId: null, tokenImageUrl: (id) => id }, grid);
  const tool = new SiteTool(board, layer, signs);
  tool.setBrush({ ...FIRST_BRUSH, what: 'site', ...brush });
  const town = signs.layer.children[0].children[0];
  const drag = (to: number) => {
    tool.press(at(11));
    tool.follow(at(to));
  };
  return { tool, callbacks, town, drag };
}

describe('SiteTool', () => {
  it('drags a site to another hex, its sign with the pointer and then in its new place', () => {
    const { tool, callbacks, town, drag } = setup();
    expect(tool.press(at(11))).toBe(true);
    const half = { x: (at(11).x + at(13).x) / 2, y: at(11).y };
    tool.follow(half);
    expect({ x: town.x, y: town.y }).toEqual(half);
    drag(13);
    tool.end();
    expect(callbacks.moveSite).toHaveBeenCalledExactlyOnceWith('town', 13, 0);
    expect({ x: town.x, y: town.y }).toEqual({ x: at(13).x, y: at(13).y });
  });

  it('puts the sign back where another site is, off the map, and when the drag is called off', () => {
    const { tool, callbacks, town, drag } = setup();
    const home = { x: at(11).x, y: at(11).y };
    drag(20);
    tool.end();
    expect(callbacks.moveSite).toHaveBeenCalledExactlyOnceWith('town', 20, 0); // who takes it says why not
    expect({ x: town.x, y: town.y }).toEqual(home);

    callbacks.moveSite.mockClear();
    tool.press(at(11));
    tool.follow({ x: -900, y: -900 });
    tool.end();
    drag(13);
    expect(tool.cancel()).toBe(true);
    expect({ x: town.x, y: town.y }).toEqual(home);
    tool.end();
    expect(tool.cancel()).toBe(false);
    expect(callbacks.moveSite).not.toHaveBeenCalled();
  });

  it('drags a site to any corner of its hex, also one that a site beside it stands at', () => {
    const corners = (index: number) => hexCorners('HEX_FLAT', grid.hex(index));
    const same = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1;
    corners(11).forEach((corner, i) => {
      const beside = grid
        .around(11, 1)
        .find((hex) => hex !== 11 && corners(hex).some((c) => same(c, corner)))!;
      const place = 1 + corners(beside).findIndex((c) => same(c, corner));
      const { tool, callbacks } = setup({}, {}, { hex: beside, place });
      tool.press(at(11));
      tool.follow({
        x: at(11).x + (corner.x - at(11).x) * 0.9,
        y: at(11).y + (corner.y - at(11).y) * 0.9,
      });
      tool.end();
      expect(callbacks.moveSite).toHaveBeenCalledExactlyOnceWith('town', 11, i + 1);
    });
  });

  it('opens a site double-clicked, moving nothing when the hand shakes', () => {
    const { tool, callbacks } = setup();
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const click = () => {
      tool.press(at(11));
      tool.follow({ x: at(11).x + 2, y: at(11).y });
      tool.end();
    };
    click();
    expect(callbacks.openHex).not.toHaveBeenCalled();
    now.mockReturnValue(1_200);
    click();
    expect(callbacks.openHex).toHaveBeenCalledExactlyOnceWith(11);
    expect(callbacks.moveSite).not.toHaveBeenCalled();
  });

  it('puts a new site in the hex clicked', () => {
    const { tool, callbacks } = setup();
    expect(tool.press(at(5))).toBe(false);
    expect(callbacks.placeSite).toHaveBeenCalledExactlyOnceWith(5, 0);
  });

  it('deletes only the site clicked with the eraser, and adds none', () => {
    const { tool, callbacks } = setup({ how: 'erase' });
    expect(tool.press(at(5))).toBe(false);
    expect(tool.press(at(11))).toBe(false);
    expect(callbacks.removeSite).toHaveBeenCalledExactlyOnceWith('town');
    expect(callbacks.placeSite).not.toHaveBeenCalled();
  });

  it('shows by the pointer what a press would do', () => {
    const { tool } = setup();
    tool.follow(at(5));
    expect(tool.cursor()).toBe('crosshair');
    tool.follow(at(11));
    expect(tool.cursor()).toBe('grab');
    expect(tool.outline.context.instructions.length).toBeGreaterThan(0);
    tool.press(at(11));
    expect(tool.cursor()).toBe('grabbing');
    tool.cancel();
    tool.setBrush({ ...FIRST_BRUSH, what: 'site', how: 'erase' });
    expect(tool.cursor()).toBe('pointer');
    tool.leave();
    expect(tool.outline.context.instructions).toHaveLength(0);
  });

  it('is in hand only for the GM, and only while the sites are what is painted', () => {
    expect(setup().tool.active()).toBe(true);
    expect(setup({ what: 'road' }).tool.active()).toBe(false);
    expect(setup({}, { isGm: false }).tool.active()).toBe(false);
    expect(setup({}, { tool: 'select' }).tool.active()).toBe(false);
  });
});
