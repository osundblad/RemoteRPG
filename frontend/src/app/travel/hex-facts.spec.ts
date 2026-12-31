import { describe, expect, it } from 'vitest';
import { travelMap, travelSite, travelParty } from '../../testing/travel-map';
import { hexFacts } from './hex-facts';
import { Land } from './land';
import { ARCHIPELAGO, FOREST, HILLS, REEF, SHALLOWS, UNEXPLORED } from './land-kinds';
import { SITE_KINDS, siteName } from './site-kinds';

describe('hexFacts', () => {
  const travel = {
    ...travelMap({
      1: { vegetation: FOREST },
      2: { terrain: HILLS, vegetation: FOREST, altitude: 1500 },
      3: { terrain: UNEXPLORED },
    }),
    sites: [travelSite({ hex: 2 })],
  };

  it('names what is in the water', () => {
    const water = travelMap({
      0: { terrain: SHALLOWS, vegetation: REEF },
      1: { terrain: ARCHIPELAGO, vegetation: FOREST },
    });
    expect(hexFacts(water, 0).land).toBe('Shallow sea, reef');
    expect(hexFacts(water, 1)).toMatchObject({
      land: 'Archipelago, broadleaf forest',
      height: '0 m',
    });
  });

  it.each([
    [0, 'Plain'],
    [1, 'Broadleaf forest'],
    [2, 'Hills, broadleaf forest'],
  ])('says what is in hex %i', (hex, land) => {
    expect(hexFacts(travel, hex).land).toBe(land);
  });

  it('gives the height, the site and whether it is explored', () => {
    expect(hexFacts(travel, 2)).toMatchObject({
      height: '1,500 m',
      explored: false,
      site: { id: 'weis' },
    });
    const after = Land.changed(travel, { explored: [2], parties: [travelParty({ hex: 2 })] });
    expect(hexFacts(after, 2)).toMatchObject({ explored: true, parties: after.parties });
  });

  it('says nothing of a hex the viewer does not know', () => {
    expect(hexFacts(travel, 3)).toMatchObject({ land: null, height: null, site: null });
  });
});

describe('siteName', () => {
  it('is what the site is until it has a name', () => {
    expect(siteName({ name: '  ', type: 'CAVE' })).toBe('Cave');
    expect(siteName({ name: 'Weis', type: 'CAVE' })).toBe('Weis');
    expect(new Set(SITE_KINDS.map((kind) => kind.icon)).size).toBe(SITE_KINDS.length);
  });
});
