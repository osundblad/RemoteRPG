import { describe, expect, it } from 'vitest';
import { MATERIAL_GROUPS, MATERIALS, materialById, Rgb, rgb, smoothstep } from './materials';

const colourAt = (id: string, x: number, y: number, seed = 5): Rgb => {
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
    '%s gives the same colour for the same point and seed, other colours for another seed, near the colour range',
    (id) => {
      const points = Array.from({ length: 200 }, (_, i) => [i * 13.7 - 400, i * 7.3 + 90]);
      const colours = points.map(([x, y]) => colourAt(id, x, y));
      expect(points.map(([x, y]) => colourAt(id, x, y))).toEqual(colours);
      expect(points.map(([x, y]) => colourAt(id, x, y, 6))).not.toEqual(colours);
      // Brightening may push a channel a little past 255; the image bytes clamp it.
      for (const colour of colours.flat()) {
        expect(Number.isFinite(colour)).toBe(true);
        expect(colour).toBeGreaterThanOrEqual(0);
        expect(colour).toBeLessThan(320);
      }
    },
  );

  it.each(MATERIALS.filter((m) => m.group === 'ground').map((m) => m.id))(
    '%s has no hard steps across neighbouring pixels on average',
    (id) => {
      let total = 0;
      const n = 300;
      for (let i = 0; i < n; i++) {
        const a = colourAt(id, i * 11, i * 5);
        const b = colourAt(id, i * 11 + 1, i * 5);
        total += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
      }
      expect(total / n).toBeLessThan(60);
    },
  );

  it('falls back to the first material for an unknown id', () => {
    expect(materialById('nonsense')).toBe(MATERIALS[0]);
  });

  it('reads #rrggbb colours and steps smoothly between edges', () => {
    expect(rgb('#ff8000')).toEqual([255, 128, 0]);
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(0, 1, 2)).toBe(1);
  });
});
