import { describe, expect, it } from 'vitest';
import { fnv1a, hex } from '../../testing/checksum';
import { MATERIALS, Rgb } from './materials';

/** FNV-1a of the bytes of the material's colors in three 40 by 40 pixel areas, two of them with negative positions. */
function hashOf(id: string): string {
  const material = MATERIALS.find((m) => m.id === id)!;
  const out: Rgb = [0, 0, 0];
  const bytes = new Uint8ClampedArray(3);
  let h: number | undefined;
  for (const [x0, y0, seed] of [
    [0, 0, 1],
    [-517, 301, 77],
    [2311, -1204, 123456],
  ]) {
    for (let y = y0; y < y0 + 40; y++) {
      for (let x = x0; x < x0 + 40; x++) {
        material.pixel(x, y, seed, out);
        // As bytes, rounded and clamped as a picture's are.
        bytes.set(out);
        h = fnv1a(bytes, h);
      }
    }
  }
  return hex(h!);
}

/**
 * What the materials look like, pinned: a background generated again with its seed must be the same picture. A change
 * here is a change of every such background; make it on purpose only.
 */
describe('the materials of backgrounds', () => {
  it('look as they always have', () => {
    expect(Object.fromEntries(MATERIALS.map((m) => [m.id, hashOf(m.id)]))).toEqual({
      brick: 'b1eb073f',
      'cave-floor': 'def782d1',
      cobblestones: '770407b0',
      'dark-cave-floor': 'cf8225ee',
      'deep-water': 'f24c678b',
      dirt: '39ba3abe',
      flagstones: '3b244a46',
      'squared-flagstones': 'e7ae2ee8',
      grass: 'a92e9c81',
      gravel: '8d28ec8a',
      ice: '1cd14e9f',
      lava: '0e45b7ba',
      mud: '74108224',
      planks: 'bac1524a',
      rock: '389e8e06',
      sand: 'fa39cc11',
      'shallow-water': '38ab7c33',
      snow: 'c77e1661',
    });
  });
});
