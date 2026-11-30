import { describe, expect, it } from 'vitest';
import { PX_PER_SQUARE } from './object-generator';
import { pathPoints, recordingContext } from '../../testing/recording-context';
import { random } from './noise';
import * as classic from './trees-classic';
import { TREE_SCHEMES, TREES } from './trees';
import { autumnPicks, autumnTones, schemeFor } from './tree-schemes';
import { GrownKind, grownTree } from './trees-grown';
import { channels } from './object-generator';

/** The whole tree, drawn beneath the tokens. */
function draw(type: string, scheme: string, size: number, seed: number, detail?: number) {
  const px = size * PX_PER_SQUARE;
  const { ctx, calls } = recordingContext(px, px);
  TREES.draw(
    ctx,
    { ...TREES.defaults, type, scheme, size, overhead: false, ...(detail ? { detail } : {}) },
    seed,
  );
  return { calls, px };
}

/** The calls a classic (first level) tree makes, drawn straight from trees-classic.ts. */
function classicCalls(type: string, seed: number) {
  const px = 3 * PX_PER_SQUARE;
  const { ctx, calls } = recordingContext(px, px);
  const tree = {
    ctx,
    c: px / 2,
    r: px * 0.44,
    scheme: TREE_SCHEMES['summer'],
    seed,
    rand: random(seed),
  };
  switch (type) {
    case 'pine':
      classic.pine(tree);
      break;
    case 'palm':
      classic.palm(tree);
      break;
    case 'dead':
      classic.dead(tree);
      break;
    case 'bush':
      classic.bush(tree, classic.bushClumps(tree.c, tree.r, tree.rand));
      break;
    default:
      classic.leafy(tree);
  }
  return calls;
}

describe('levels of detail', () => {
  it('has three', () => {
    expect(TREES.detailLevels).toBe(3);
  });

  it.each(['leafy', 'pine', 'palm', 'dead', 'bush'])(
    'draws a %s at the first level as the classic trees do',
    (type) => {
      expect(draw(type, 'summer', 3, 5, 1).calls).toEqual(classicCalls(type, 5));
    },
  );

  it.each(['palm', 'dead'])('draws a %s at the second level differently', (type) => {
    const detailed = draw(type, 'summer', 3, 5, 2).calls;
    expect(detailed).not.toEqual(draw(type, 'summer', 3, 5, 1).calls);
  });

  it.each(['leafy', 'pine', 'dead', 'bush'])(
    'grows a %s at the third level, the default (trees-grown.ts)',
    (type) => {
      const grown = draw(type, 'summer', 1, 5, 3).calls;
      expect(draw(type, 'summer', 1, 5).calls).toEqual(grown);
      const { ctx, calls } = recordingContext(PX_PER_SQUARE, PX_PER_SQUARE);
      grownTree(
        {
          ctx,
          c: PX_PER_SQUARE / 2,
          r: PX_PER_SQUARE * 0.44,
          scheme: TREE_SCHEMES['summer'],
          seed: 5,
          rand: random(5),
        },
        type as GrownKind,
      );
      expect(grown).toEqual(calls);
      expect(grown).not.toEqual(draw(type, 'summer', 1, 5, 2).calls);
    },
  );

  it('draws a palm at the third level as at the second', () => {
    expect(draw('palm', 'summer', 3, 5).calls).toEqual(draw('palm', 'summer', 3, 5, 2).calls);
  });
});

describe('palms and dead trees', () => {
  it.each(['palm', 'dead'])(
    'draw a %s within the picture at every size, the same for the same seed',
    (type) => {
      for (const size of [0.5, 3, 12]) {
        for (const scheme of Object.keys(TREE_SCHEMES)) {
          for (const seed of [1, 7, 42]) {
            const { calls, px } = draw(type, scheme, size, seed);
            expect(calls.length).toBeGreaterThan(0);
            const off = pathPoints(calls).filter(
              (p) => p.x < -1 || p.x > px + 1 || p.y < -1 || p.y > px + 1,
            );
            expect(off, `${type} ${scheme} ${size} ${seed}`).toEqual([]);
          }
        }
      }
      expect(draw(type, 'summer', 3, 5).calls).toEqual(draw(type, 'summer', 3, 5).calls);
      expect(draw(type, 'summer', 3, 5).calls).not.toEqual(draw(type, 'summer', 3, 6).calls);
    },
  );

  it('gives a palm many leaflets along each frond, and a dead tree many tapering branches', () => {
    const palm = draw('palm', 'summer', 3, 5).calls;
    // Each leaflet is a closed path of two curves.
    expect(palm.filter((c) => c.name === 'quadraticCurveTo').length).toBeGreaterThan(400);
    const dead = draw('dead', 'summer', 3, 5).calls;
    expect(dead.filter((c) => c.name === 'closePath').length).toBeGreaterThan(60);
  });
});

describe('a tree over the tokens', () => {
  const px = 3 * PX_PER_SQUARE;
  /** The pictures beneath the tokens and over them, of a tree over the tokens. */
  const parts = (type: string, detail: number, seed = 4) => {
    const settings = { ...TREES.defaults, type, detail };
    const beneath = recordingContext(px, px);
    TREES.draw(beneath.ctx, settings, seed);
    const over = recordingContext(px, px);
    TREES.drawOverhead!(over.ctx, settings, seed);
    return {
      beneath: beneath.calls,
      over: over.calls,
      whole: draw(type, 'summer', 3, seed, detail).calls,
    };
  };

  it('has its crown over the tokens and its trunk beneath them, unless the GM keeps it all beneath', () => {
    expect(TREES.spec(TREES.defaults)).toMatchObject({ image: true, overhead: true });
    expect(TREES.spec({ ...TREES.defaults, overhead: false })).toMatchObject({
      image: true,
      overhead: false,
    });
    // A bush has no trunk: all of it is over the tokens.
    expect(TREES.spec({ ...TREES.defaults, type: 'bush' })).toMatchObject({
      image: false,
      overhead: true,
    });
  });

  it.each(
    ['leafy', 'pine', 'palm', 'dead'].flatMap((type) =>
      [1, 2, 3].map((detail) => [type, detail] as const),
    ),
  )('draws a %s at level %s with its trunk beneath the tokens, near the middle', (type, detail) => {
    const { beneath, over, whole } = parts(type, detail);
    expect(beneath.length).toBeGreaterThan(0);
    expect(beneath.length).toBeLessThan(over.length);
    expect(beneath).not.toEqual(whole);
    // The trunk stands in the middle, well within the crown.
    const r = px * 0.44;
    for (const p of pathPoints(beneath)) {
      expect(Math.hypot(p.x - px / 2, p.y - px / 2)).toBeLessThan(r * 0.4);
    }
  });

  it('draws the rest over the tokens: all of a crown drawn as a whole, without the trunk of a grown or dead one', () => {
    // A crown drawn as shapes or pixel by pixel hides the trunk: over the tokens it is the whole tree.
    expect(parts('leafy', 1).over).toEqual(parts('leafy', 1).whole);
    expect(parts('pine', 2).over).toEqual(parts('pine', 2).whole);
    // A grown tree, and a dead one, without their trunks.
    for (const [type, detail] of [
      ['leafy', 3],
      ['dead', 1],
      ['dead', 2],
      ['dead', 3],
    ] as const) {
      const { over, whole } = parts(type, detail);
      expect(over.length, `${type} ${detail}`).toBeLessThan(whole.length);
    }
  });

  it('draws a bush all over the tokens', () => {
    const { over, whole } = parts('bush', 2);
    expect(over).toEqual(whole);
  });
});

describe('autumn trees', () => {
  /** The colors of the lit clumps drawn: each clump's fill is a gradient from its light color. */
  const clumpLights = (type: string, seed: number, detail?: number) =>
    draw(type, 'autumn', 3, seed, detail)
      .calls.filter((c) => c.name === 'set fillStyle')
      .map((c) => c.args[0] as { stops?: [number, string][] })
      .flatMap((g) => (g.stops ? [g.stops[0][1]] : []));

  it("color each clump with one of the tree's colors, mixing them on a tree of several", () => {
    const seeds = Array.from({ length: 30 }, (_, i) => i * 7919 + 1);
    for (const type of ['leafy', 'bush']) {
      for (const detail of [1, 2]) {
        for (const seed of seeds) {
          const lights = new Set(autumnTones(seed).map((t) => t.light));
          const drawn = clumpLights(type, seed, detail);
          expect(drawn.length).toBeGreaterThan(0);
          expect(drawn.every((c) => lights.has(c))).toBe(true);
        }
        const several = seeds.find((seed) => autumnPicks(seed).length === 2)!;
        expect(new Set(clumpLights(type, several, detail)).size).toBeGreaterThan(1);
      }
    }
  });

  it('keep a pine green', () => {
    const green = schemeFor(TREE_SCHEMES['autumn'], 'pine');
    expect(TREES.spec({ ...TREES.defaults, type: 'pine', scheme: 'autumn' }).color).toBe(
      green.base,
    );
    const fills = draw('pine', 'autumn', 3, 5, 2)
      .calls.filter((c) => c.name === 'set fillStyle')
      .map((c) => c.args[0] as { stops?: [number, string][] })
      .flatMap((g) => (g.stops ? g.stops.map((s) => s[1]) : []));
    expect(fills.length).toBeGreaterThan(0);
    for (const tone of autumnTones(5)) {
      expect(fills).not.toContain(tone.light);
    }
    // Grown, every tuft of needles is green.
    const needles = draw('pine', 'autumn', 1, 5)
      .calls.filter((c) => c.name === 'set strokeStyle' && String(c.args[0]).startsWith('#'))
      .map((c) => channels(String(c.args[0])));
    expect(needles.length).toBeGreaterThan(100);
    expect(needles.every(([r, g, b]) => g > r && g > b)).toBe(true);
  });
});
