import { describe, expect, it } from 'vitest';
import { MATERIAL_GROUPS, MATERIALS, materialById, Rgb, rgb } from './materials';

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
    '%s has no hard steps across neighboring pixels on average',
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

  it('have the cave floors by the other natural grounds, right after rock', () => {
    const ids = MATERIALS.map((m) => m.id);
    const rock = ids.indexOf('rock');
    expect(ids.slice(rock + 1, rock + 3)).toEqual(['cave-floor', 'dark-cave-floor']);
    expect(materialById('cave-floor').group).toBe('ground');
    expect(materialById('dark-cave-floor').group).toBe('ground');
  });

  it('draw the dark cave floor darker, in a neutral gray, rising and falling as the light one does', () => {
    const points = Array.from({ length: 2000 }, (_, i) => [i * 13.7 - 400, i * 7.3 + 90]);
    const light = points.map(([x, y]) => colorAt('cave-floor', x, y));
    const dark = points.map(([x, y]) => colorAt('dark-cave-floor', x, y));
    const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
    const greens = (colors: Rgb[]) => colors.map((c) => c[1]);
    expect(mean(greens(dark))).toBeLessThan(mean(greens(light)) * 0.75);
    for (const [r, g, b] of dark) {
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(6);
    }
    // The same ledges and cracks: where one is light, so is the other.
    const [a, b] = [greens(light), greens(dark)];
    const [ma, mb] = [mean(a), mean(b)];
    const spread = (values: number[], m: number) =>
      Math.sqrt(mean(values.map((v) => (v - m) ** 2)));
    const together = mean(a.map((v, i) => (v - ma) * (b[i] - mb)));
    expect(together / (spread(a, ma) * spread(b, mb))).toBeGreaterThan(0.8);
  });

  it.each(['cave-floor', 'dark-cave-floor'])(
    '%s is drawn in flat colors and ink: most pixels have one of a few colors, a few are much darker',
    (id) => {
      const counts = new Map<string, number>();
      const greens: number[] = [];
      for (let y = 0; y < 700; y += 5) {
        for (let x = 0; x < 700; x += 5) {
          const color = colorAt(id, x, y);
          const key = color.map(Math.round).join();
          counts.set(key, (counts.get(key) ?? 0) + 1);
          greens.push(color[1]);
        }
      }
      // Four levels, each with its worn patches.
      const common = [...counts.values()].sort((a, b) => b - a).slice(0, 8);
      const flat = common.reduce((a, b) => a + b, 0) / greens.length;
      expect(flat).toBeGreaterThan(0.7);
      greens.sort((a, b) => a - b);
      const middle = greens[greens.length >> 1];
      const inked = greens.filter((g) => g < middle * 0.62).length / greens.length;
      expect(inked).toBeGreaterThan(0.002);
      expect(inked).toBeLessThan(0.05);
    },
  );

  it('falls back to the first material for an unknown id', () => {
    expect(materialById('nonsense')).toBe(MATERIALS[0]);
  });

  it('reads #rrggbb colors', () => {
    expect(rgb('#ff8000')).toEqual([255, 128, 0]);
  });
});
