import { describe, expect, it } from 'vitest';
import { MATERIAL_GROUPS, MATERIALS, materialById, Rgb, rgb, smoothstep } from './materials';

const colorAt = (id: string, x: number, y: number, seed = 5): Rgb => {
  const out: Rgb = [0, 0, 0];
  materialById(id).pixel(x, y, seed, out);
  return out;
};

describe('materials', () => {
  it('have unique ids and each belongs to a group the dialog shows', () => {
    const ids = MATERIALS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    const groups = MATERIAL_GROUPS.map((g) => g.group);
    for (const group of groups) {
      expect(MATERIALS.some((m) => m.group === group)).toBe(true);
    }
    expect(MATERIALS.every((m) => groups.includes(m.group))).toBe(true);
  });

  it.each(MATERIALS.map((m) => m.id))(
    '%s gives the same color for the same point and seed, other colors for another seed, near the color range',
    (id) => {
      const points = Array.from({ length: 200 }, (_, i) => [i * 13.7 - 400, i * 7.3 + 90]);
      const colors = points.map(([x, y]) => colorAt(id, x, y));
      expect(points.map(([x, y]) => colorAt(id, x, y))).toEqual(colors);
      expect(points.map(([x, y]) => colorAt(id, x, y, 6))).not.toEqual(colors);
      // Brightening may push a channel a little past 255; the image bytes clamp it.
      for (const color of colors.flat()) {
        expect(Number.isFinite(color)).toBe(true);
        expect(color).toBeGreaterThanOrEqual(0);
        expect(color).toBeLessThan(320);
      }
    },
  );

  it.each(MATERIALS.filter((m) => m.group === 'ground').map((m) => m.id))(
    '%s has no hard steps across neighbouring pixels on average',
    (id) => {
      let total = 0;
      const n = 300;
      for (let i = 0; i < n; i++) {
        const a = colorAt(id, i * 11, i * 5);
        const b = colorAt(id, i * 11 + 1, i * 5);
        total += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
      }
      expect(total / n).toBeLessThan(60);
    },
  );

  it('falls back to the first material for an unknown id', () => {
    expect(materialById('nonsense')).toBe(MATERIALS[0]);
  });

  it('reads #rrggbb colors and steps smoothly between edges', () => {
    expect(rgb('#ff8000')).toEqual([255, 128, 0]);
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(0, 1, 2)).toBe(1);
  });
});
