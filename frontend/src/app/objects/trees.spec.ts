import { describe, expect, it } from 'vitest';
import { PX_PER_SQUARE } from './object-generator';
import { pathPoints, recordingContext } from '../../testing/recording-context';
import { random } from './noise';
import * as classic from './trees-classic';
import { TREE_SCHEMES, TREES } from './trees';

function draw(type: string, scheme: string, size: number, seed: number, detail?: number) {
  const px = size * PX_PER_SQUARE;
  const { ctx, calls } = recordingContext(px, px);
  TREES.draw(ctx, { ...TREES.defaults, type, scheme, size, ...(detail ? { detail } : {}) }, seed);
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
  it('has two', () => {
    expect(TREES.detailLevels).toBe(2);
  });

  it.each(['leafy', 'pine', 'palm', 'dead', 'bush'])(
    'draws a %s at the first level as the classic trees do',
    (type) => {
      expect(draw(type, 'summer', 3, 5, 1).calls).toEqual(classicCalls(type, 5));
    },
  );

  it.each(['palm', 'dead'])('draws a %s at the second level, the default, differently', (type) => {
    const detailed = draw(type, 'summer', 3, 5, 2).calls;
    expect(draw(type, 'summer', 3, 5).calls).toEqual(detailed);
    expect(detailed).not.toEqual(draw(type, 'summer', 3, 5, 1).calls);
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
  it('is all crown, over the tokens, unless the GM keeps it beneath them', () => {
    expect(TREES.spec(TREES.defaults)).toMatchObject({ image: false, overhead: true });
    expect(TREES.spec({ ...TREES.defaults, overhead: false })).toMatchObject({
      image: true,
      overhead: false,
    });
  });

  it('draws the whole tree over the tokens', () => {
    const px = 3 * PX_PER_SQUARE;
    const over = recordingContext(px, px);
    TREES.drawOverhead!(over.ctx, TREES.defaults, 4);
    expect(over.calls.length).toBeGreaterThan(0);
    expect(over.calls).toEqual(draw('leafy', 'summer', 3, 4).calls);
  });
});
