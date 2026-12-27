import { BitmapText, Container, Graphics, Sprite } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { fakeBoard } from '../../../testing/pixi-board';
import { travelMap, travelSite } from '../../../testing/travel-map';
import type { TravelMap } from '../../core/models';
import { drawWay, TravelLayer } from './travel-layer';

const center = (hex: number) => ({ x: hex * 100, y: 50 });

function setup() {
  const { board } = fakeBoard();
  const layer = new TravelLayer(board);
  const show = (fields: Partial<TravelMap>, partyImageUrl: string | null = null) =>
    layer.sync({ travel: { ...travelMap(), ...fields }, partyImageUrl }, center);
  const [sites, party] = layer.layer.children as Container[];
  const names = (of: Container) =>
    of.children.flatMap((c) =>
      c.children.filter((n) => n instanceof BitmapText).map((n) => n.text),
    );
  return { board, layer, show, sites, party, names };
}

const partyIn = (hex: number | null) => ({ hex, name: 'The Few', imageId: null });

describe('TravelLayer', () => {
  it('draws each site in its hex with its name, one hidden from the players fainter', () => {
    const { show, sites, names } = setup();
    show({
      sites: [
        travelSite({ hex: 2 }),
        travelSite({ id: 'cave', hex: 4, name: '', type: 'CAVE', hidden: true }),
      ],
    });
    expect(names(sites)).toEqual(['Weis', 'Cave']);
    expect(sites.children.map((s) => s.x)).toEqual([200, 400]);
    expect(sites.children[1].alpha).toBeLessThan(sites.children[0].alpha);
  });

  it('draws the party once it is somewhere, beside a site in its hex', () => {
    const { show, party, names } = setup();
    show({ party: partyIn(null) });
    expect(party.children).toHaveLength(0);
    show({ party: partyIn(3) });
    expect(names(party)).toEqual(['The Few']);
    expect(party.children[0].x).toBe(300);
    show({ party: partyIn(3), sites: [travelSite({ hex: 3 })] });
    expect(party.children[0].x).not.toBe(300);
    expect(names(party)).toEqual([]); // the site's name stands there
  });

  it('shows the party’s picture, and lets go of it for another', async () => {
    const { board, show, party } = setup();
    const release = vi.spyOn(board.textures, 'release');
    show({ party: partyIn(3) }, 'few.png');
    await Promise.resolve();
    await Promise.resolve();
    expect(party.children[0].children.some((c) => c instanceof Sprite)).toBe(true);
    show({ party: partyIn(3) }, null);
    expect(release).toHaveBeenCalledExactlyOnceWith('few.png');
  });

  it('keeps the names readable when the whole map is in view', () => {
    const { board, layer, show, sites } = setup();
    show({ sites: [travelSite()] });
    const name = sites.children[0].children.find((c) => c instanceof BitmapText)!;
    const scaleAt = (scale: number) => {
      vi.spyOn(board.view, 'scale', 'get').mockReturnValue(scale);
      layer.zoomed();
      return name.scale.x * 3; // it is written three times its size
    };
    expect(scaleAt(1)).toBeCloseTo(1);
    expect(14 * 0.5 * scaleAt(0.5)).toBeCloseTo(11);
    expect(scaleAt(0.05)).toBeCloseTo(3);
  });

  it('draws nothing on another map', () => {
    const { layer, show, sites, party } = setup();
    show({ party: partyIn(3), sites: [travelSite()] });
    layer.sync({ travel: null, partyImageUrl: null }, null);
    expect(layer.layer.visible).toBe(false);
    expect([...sites.children, ...party.children]).toHaveLength(0);
  });
});

describe('drawWay', () => {
  it('dots the way from hex to hex, a second one beside the first', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 65, y: 0 },
    ];
    const first = new Graphics();
    drawWay(first, points, '#ffffff', 1);
    const second = new Graphics();
    drawWay(second, points, '#ff0000', 1, 1);
    expect(first.bounds.maxX).toBeGreaterThan(65);
    expect(first.bounds.minX).toBeGreaterThan(5); // none on the party itself
    expect(second.bounds.minY - first.bounds.minY).toBeCloseTo(7);
  });

  it('draws nothing of a way of one hex', () => {
    const g = new Graphics();
    drawWay(g, [{ x: 0, y: 0 }], '#ffffff', 1);
    expect(g.context.instructions).toEqual([]);
  });
});
