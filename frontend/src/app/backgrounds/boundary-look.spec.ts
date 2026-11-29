import { describe, expect, it } from 'vitest';
import { boundaryPixel, shadowCover } from './boundary-look';
import { BoundaryStyle } from './design';
import { Rgb, SQUARE } from './materials';

const out: Rgb = [0, 0, 0];
const at = (style: BoundaryStyle, u: number, v: number, hw = 7) =>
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

  it('draws a palisade as the ends of logs side by side, bark round their end grain', () => {
    // A log at every diameter or so along it: covered at their middles, all along.
    const middles = Array.from({ length: 12 }, (_, k) => at('palisade', k * 19, 0, 10));
    expect(middles.every((c) => c === 1)).toBe(true);
    // Nothing well beyond its half width.
    expect(at('palisade', 40, 13, 10)).toBe(0);
    expect(at('palisade', 40, -13, 10)).toBe(0);
    // The bark at a log's rim darker than its end grain.
    const grain: Rgb = [0, 0, 0];
    const bark: Rgb = [0, 0, 0];
    boundaryPixel('palisade', 0, 0, 10, 0, 0, 3, grain);
    boundaryPixel('palisade', 0, 8, 10, 0, 0, 3, bark);
    expect(bark[0] + bark[1] + bark[2]).toBeLessThan(grain[0] + grain[1] + grain[2]);
  });

  it("casts the shadow of what stands on the ground, or of what is raised: a fence's rail", () => {
    const shadow = (style: BoundaryStyle, u: number, v: number, raised: boolean) =>
      shadowCover(style, u, v, 7, u, v, 3, raised);
    // A fence: its posts stand, its rail is raised.
    expect(shadow('fence', 0, 5, false)).toBe(1);
    expect(shadow('fence', SQUARE / 2, 0, false)).toBe(0);
    expect(shadow('fence', SQUARE / 2, 0, true)).toBe(1);
    expect(shadow('fence', 0, 5, true)).toBe(0);
    // Walls, palisades and hedges stand whole on the ground.
    for (const style of ['stone-wall', 'palisade', 'hedge'] as const) {
      expect(shadow(style, 10, 0, false)).toBe(at(style, 10, 0));
      expect(shadow(style, 10, 0, true)).toBe(0);
    }
  });

  it('gives colors a picture can hold', () => {
    for (const style of ['fence', 'stone-wall', 'palisade', 'hedge'] as const) {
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
