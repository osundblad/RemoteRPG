import { BitmapText, Container, Graphics, Sprite } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { fakeBoard } from '../../../testing/pixi-board';
import { travelMap, travelSite, travelParty } from '../../../testing/travel-map';
import { hexAt, hexCenter } from '../../core/hexes';
import type { TravelMap } from '../../core/models';
import { LandGrid } from '../../travel/land-grid';
import { placePoint } from '../../travel/site-places';
import { drawWay, TravelLayer } from './travel-layer';

const grid = new LandGrid('HEX_FLAT', 8, 6);
const center = (hex: number) => hexCenter(grid.shape, grid.hex(hex));

function setup() {
  const { board } = fakeBoard();
  const layer = new TravelLayer(board);
  const show = (fields: Partial<TravelMap>, selectedPartyId: string | null = null) =>
    layer.sync(
      {
        travel: { ...travelMap(), ...fields },
        selectedPartyId,
        tokenImageUrl: (id) => `${id}.png`,
      },
      grid,
    );
  const [sites, party] = layer.layer.children as Container[];
  const names = (of: Container) =>
    of.children.flatMap((c) =>
      c.children.filter((n) => n instanceof BitmapText).map((n) => n.text),
    );
  return { board, layer, show, sites, party, names };
}

const partyIn = (hex: number | null, imageId: string | null = null) => [
  travelParty({ hex, name: 'The Few', imageId }),
];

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
    expect(sites.children.map((s) => s.x)).toEqual([center(2).x, center(4).x]);
    expect(sites.children[1].alpha).toBeLessThan(sites.children[0].alpha);
  });

  it('draws the party once it is somewhere, beside a site in its hex', () => {
    const { show, party, names } = setup();
    show({ parties: partyIn(null) });
    expect(party.children).toHaveLength(0);
    show({ parties: partyIn(3) });
    expect(names(party)).toEqual(['The Few']);
    expect(party.children[0].x).toBe(center(3).x);
    show({ parties: partyIn(3), sites: [travelSite({ hex: 3 })] });
    expect(party.children[0].x).not.toBe(center(3).x);
    expect(names(party)).toEqual([]); // the site's name stands there
  });

  it('draws a site at a corner inside its own hex, its name above it on the upper ones', () => {
    const { show, sites, layer } = setup();
    const upper = [1, 2, 3, 4, 5, 6].find(
      (place) => placePoint(grid.shape, grid.hex(11), place).y < center(11).y - 5,
    )!;
    const lower = [1, 2, 3, 4, 5, 6].find(
      (place) => placePoint(grid.shape, grid.hex(20), place).y > center(20).y + 5,
    )!;
    show({
      sites: [
        travelSite({ hex: 11, place: upper }),
        travelSite({ id: 'low', hex: 20, place: lower }),
      ],
    });
    const nameY = (i: number) => {
      const name = sites.children[i].children.find((c) => c instanceof BitmapText)!;
      return [Math.sign(name.y), name.anchor.y];
    };
    expect(nameY(0)).toEqual([-1, 1]);
    expect(nameY(1)).toEqual([1, 0]);
    const sign = sites.children[0].position;
    expect(grid.index(hexAt(grid.shape, sign.x, sign.y))).toBe(11);
    expect(layer.siteAt(sign)).toBe(11);
    expect(layer.siteAt(center(11))).toBeNull();
  });

  it('puts the party in the middle of a hex whose site is at a corner, without its name over a sign', () => {
    const { show, party, names } = setup();
    const places = [1, 2, 3, 4, 5, 6].map((place) => ({
      place,
      ...placePoint(grid.shape, grid.hex(11), place),
    }));
    const byName = (above: boolean) =>
      places
        .filter(({ y }) => (above ? y < center(11).y - 5 : y > center(11).y + 5))
        .map(({ place }) => place);
    show({ parties: partyIn(11), sites: [travelSite({ hex: 11, place: byName(true)[0] })] });
    expect(party.children[0].x).toBe(center(11).x);
    expect(names(party)).toEqual(['The Few']);
    show({ parties: partyIn(11), sites: [travelSite({ hex: 11, place: byName(false)[0] })] });
    expect(party.children[0].x).toBe(center(11).x);
    expect(names(party)).toEqual([]);
  });

  it('shows the party’s picture, and lets go of it for another', async () => {
    const { board, show, party } = setup();
    const release = vi.spyOn(board.textures, 'release');
    show({ parties: partyIn(3, 'few') });
    await Promise.resolve();
    await Promise.resolve();
    expect(party.children[0].children.some((c) => c instanceof Sprite)).toBe(true);
    show({ parties: partyIn(3) });
    expect(release).toHaveBeenCalledExactlyOnceWith('few.png');
  });

  it('draws several parties beside each other in one hex, the one selected ringed, one hidden fainter', () => {
    const { show, party, names } = setup();
    const scouts = travelParty({ id: 'scouts', name: 'Scouts', hex: 3 });
    const patrol = { ...scouts, id: 'patrol', name: 'Patrol', kind: 'NPC' as const, hidden: true };
    const parties = [...partyIn(3), scouts, { ...patrol, hex: 20 }];
    show({ parties }, 'scouts');
    const [first, second, third] = party.children;
    const unringed = first.children.length;
    expect(first.x).toBeLessThan(center(3).x);
    expect(second.x).toBeGreaterThan(center(3).x);
    expect(first.scale.x).toBeLessThan(1);
    expect(second.children).toHaveLength(unringed + 1); // the ring
    expect([second.alpha, third.alpha < 1]).toEqual([1, true]);
    expect(names(party)).toEqual(['Patrol']); // the others' would lie over each other
    show({ parties }, null);
    expect(party.children[1].children).toHaveLength(unringed);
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
    show({ parties: partyIn(3), sites: [travelSite()] });
    layer.sync({ travel: null, selectedPartyId: null, tokenImageUrl: (id) => id }, null);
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
