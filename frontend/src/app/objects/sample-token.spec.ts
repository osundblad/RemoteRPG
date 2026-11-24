import { describe, expect, it } from 'vitest';
import { BUILDINGS } from './buildings';
import { frameWithRoom, TOKEN_RADIUS, tokenOver, tokenStart, tokenWithin } from './sample-token';

describe('the sample token', () => {
  const house = { width: 4, height: 3, round: false };

  it('starts beside the object, not over it, whole in a preview with room for it', () => {
    for (const spec of [house, { ...house, width: 3, height: 9 }, { ...house, width: 14 }]) {
      const start = tokenStart(spec);
      const frame = frameWithRoom(spec);
      expect(tokenOver(start, spec)).toBe(false);
      expect(tokenWithin(start, frame)).toEqual(start);
      // The object is in the middle, the squares' lines from its corner.
      expect(frame.left + frame.squares / 2).toBe(frame.x);
      expect([frame.x, frame.y]).toEqual([spec.width / 2, spec.height / 2]);
    }
  });

  it('stays whole within what is shown', () => {
    // Eight squares of a plan, the object's middle three from their left and five from their top.
    const frame = { squares: 8, left: 5, top: 3, x: 8, y: 8 };
    expect(tokenWithin({ x: -50, y: 50 }, frame)).toEqual({
      x: -3 + TOKEN_RADIUS,
      y: 3 - TOKEN_RADIUS,
    });
    expect(tokenWithin({ x: 1, y: -2 }, frame)).toEqual({ x: 1, y: -2 });
  });

  it('is over a house from its padding on', () => {
    const spec = BUILDINGS.spec({ ...BUILDINGS.defaults, view: 'layered', padding: 1 });
    expect(tokenOver({ x: 3, y: 0 }, spec)).toBe(true);
    expect(tokenOver({ x: 3.1, y: 0 }, spec)).toBe(false);
    const bare = BUILDINGS.spec({ ...BUILDINGS.defaults, view: 'layered', padding: 0 });
    expect(tokenOver({ x: 2.5, y: 0 }, bare)).toBe(false);
  });
});
