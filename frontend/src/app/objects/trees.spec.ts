import { describe, expect, it } from 'vitest';
import { PX_PER_SQUARE } from './object-generator';
import { pathPoints, recordingContext } from './recording-context';
import { TREE_SCHEMES, TREES } from './trees';

function draw(type: string, scheme: string, size: number, seed: number) {
  const px = size * PX_PER_SQUARE;
  const { ctx, calls } = recordingContext(px, px);
  TREES.draw(ctx, { ...TREES.defaults, type, scheme, size }, seed);
  return { calls, px };
}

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
