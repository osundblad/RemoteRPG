import { describe, expect, it } from 'vitest';
import { boundaryPixel } from './boundary-look';
import { Rgb, SQUARE } from './materials';

const out: Rgb = [0, 0, 0];
const at = (style: 'fence' | 'stone-wall' | 'hedge', u: number, v: number, hw = 7) =>
  boundaryPixel(style, u, v, hw, u, v, 3, out);

describe('boundaryPixel', () => {
  it('draws a fence as posts a square apart and a rail between them, gaps beside the rail', () => {
    // On a post, and on the rail half way to the next one.
    expect(at('fence', 0, 5)).toBe(1);
    expect(at('fence', SQUARE, -5)).toBe(1);
    expect(at('fence', SQUARE / 2, 0)).toBe(1);
    // Beside the rail between posts: the ground shows.
    expect(at('fence', SQUARE / 2, 5)).toBe(0);
  });

  it('draws a wall and a hedge across their width, with a lumpy edge, and nothing well beyond it', () => {
    // Where each edge lies on average: 0.88 of the half width for a wall, 0.82 for a hedge.
    for (const [style, middle] of [
      ['stone-wall', 17.6],
      ['hedge', 16.4],
    ] as const) {
      expect(at(style, 40, 0, 20)).toBe(1);
      expect(at(style, 40, 30, 20)).toBe(0);
      expect(at(style, 40, -30, 20)).toBe(0);
      // The edge strays: along it, sometimes in, sometimes out.
      const edge = Array.from({ length: 80 }, (_, i) => at(style, i * 9, middle, 20));
      expect(edge.some((c) => c > 0.5)).toBe(true);
      expect(edge.some((c) => c < 0.5)).toBe(true);
    }
  });

  it('gives colors a picture can hold', () => {
    for (const style of ['fence', 'stone-wall', 'hedge'] as const) {
      for (let u = 0; u < 140; u += 7) {
        for (let v = -8; v <= 8; v += 2) {
          if (boundaryPixel(style, u, v, 10, u, v, 9, out) > 0) {
            for (const c of out) {
              expect(c).toBeGreaterThanOrEqual(0);
              expect(c).toBeLessThanOrEqual(255);
            }
          }
        }
      }
    }
  });
});
