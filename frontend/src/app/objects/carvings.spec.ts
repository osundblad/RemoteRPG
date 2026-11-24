import { describe, expect, it } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import { Carved, CARVINGS, drawCarving } from './carvings';

const at = (more: Partial<Carved> = {}): Carved => ({
  x: 50,
  y: 40,
  w: 24,
  h: 24,
  angle: 0,
  mirrored: false,
  ...more,
});
const draw = (design: (typeof CARVINGS)[number], place: Carved, color = '#a8743f') => {
  const { ctx, calls } = recordingContext(100, 100);
  drawCarving(ctx, design, place, color);
  return calls;
};

describe('a carving', () => {
  it.each(CARVINGS)('%s: is drawn at its place, turned and mirrored as it lies', (design) => {
    const calls = draw(design, at({ angle: 0.7, mirrored: true }));
    expect(calls.find((c) => c.name === 'translate')?.args).toEqual([50, 40]);
    expect(calls.find((c) => c.name === 'rotate')?.args).toEqual([0.7]);
    expect(calls.find((c) => c.name === 'scale')?.args).toEqual([-1, 1]);
    expect(draw(design, at()).some((c) => c.name === 'scale')).toBe(false);
    expect(calls.filter((c) => c.name === 'save').length).toBe(
      calls.filter((c) => c.name === 'restore').length,
    );
  });

  it.each(CARVINGS)(
    '%s: is in the color of its wood, lighter and darker, and no other',
    (design) => {
      const styles = draw(design, at(), '#808080')
        .filter((c) => c.name === 'set fillStyle' || c.name === 'set strokeStyle')
        .map((c) => String(c.args[0]));
      expect(styles.length).toBeGreaterThan(1);
      for (const style of styles) {
        const [r, g, b] = style.startsWith('#')
          ? [1, 3, 5].map((i) => parseInt(style.slice(i, i + 2), 16))
          : style.match(/\d+/g)!.slice(0, 3).map(Number);
        expect(r).toBe(g);
        expect(g).toBe(b);
      }
    },
  );

  it('is lit from the top left however it is turned: its shadow falls the same way', () => {
    for (const angle of [0, 1, Math.PI / 2, -2]) {
      const calls = draw('sun', at({ angle }));
      const moves = calls.filter((c) => c.name === 'translate').map((c) => c.args as number[]);
      // The first after its place is its shadow's, in the turned canvas: turned back, down to the right.
      const [x, y] = moves[1];
      const down = {
        x: x * Math.cos(angle) - y * Math.sin(angle),
        y: x * Math.sin(angle) + y * Math.cos(angle),
      };
      expect(down.x).toBeGreaterThan(0);
      expect(down.y).toBeGreaterThan(0);
      expect(down.x).toBeCloseTo(down.y, 6);
    }
  });
});
