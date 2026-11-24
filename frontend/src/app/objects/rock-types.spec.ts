import { describe, expect, it } from 'vitest';
import { makeRock } from './gl-rock/rock-mesh';
import {
  isRockPattern,
  ROCK_PATTERNS,
  ROCK_TYPES,
  rockTypeSettings,
  withRockPattern,
} from './rock-types';
import { lookOf, rockPixels, shapeOf, STONES } from './stones';

const TYPES = Object.keys(ROCK_TYPES);

/** The mean color of a rock of the type, in OKLab (where distances are as they look), times 100. */
function meanColor(type: string): number[] {
  const settings = { ...STONES.defaults, rockType: type, ...rockTypeSettings(type) };
  const pixels = rockPixels(makeRock(shapeOf(settings), 11), lookOf(settings), 80, 11);
  const linear = (v: number) =>
    v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
  const sum = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 255) {
      continue;
    }
    const [r, g, b] = [linear(pixels[i]), linear(pixels[i + 1]), linear(pixels[i + 2])];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459751 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    sum[0] += 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    sum[1] += 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    sum[2] += 0.0259040371 * l - 0.0782717662 * m + 0.808675766 * s;
    count++;
  }
  return sum.map((v) => (v / count) * 100);
}

describe('the rock types', () => {
  it.each(TYPES)('%s has a whole texture, within the bounds of its settings', (type) => {
    const settings = rockTypeSettings(type);
    expect(ROCK_TYPES[type].label).not.toBe('');
    for (const [key, value] of Object.entries(settings)) {
      const field = STONES.fields.find((f) => f.key === key)!;
      expect(field.group).toBe('Texture');
      if (field.type === 'number') {
        expect(value).toBeGreaterThanOrEqual(field.min);
        expect(value).toBeLessThanOrEqual(field.max);
      } else if (field.type === 'color') {
        expect(value).toMatch(/^#[0-9a-f]{6}$/);
      } else {
        expect(isRockPattern(value)).toBe(true);
      }
    }
  });

  it('use every pattern, and have names of their own', () => {
    expect(new Set(TYPES.map((t) => ROCK_TYPES[t].pattern))).toEqual(
      new Set(ROCK_PATTERNS.map((p) => p.value)),
    );
    expect(new Set(TYPES.map((t) => ROCK_TYPES[t].label)).size).toBe(TYPES.length);
  });

  it('look different: those that share a pattern differ clearly in color', () => {
    const means = Object.fromEntries(TYPES.map((t) => [t, meanColor(t)]));
    const alike = TYPES.flatMap((a, i) =>
      TYPES.slice(i + 1)
        .filter((b) => ROCK_TYPES[a].pattern === ROCK_TYPES[b].pattern)
        .map((b) => ({
          pair: `${a} / ${b}`,
          distance: Math.hypot(...means[a].map((v, k) => v - means[b][k])),
        })),
    ).filter(({ distance }) => distance < 7);
    expect(alike).toEqual([]);
  });

  it('are granite when unknown', () => {
    expect(rockTypeSettings('cheese')).toEqual(rockTypeSettings('granite'));
  });
});

describe('stones settings from before there were patterns', () => {
  const old = (type: string) => {
    const { aColor, bColor, cColor, colorStrength, cracksStrength } = rockTypeSettings(type);
    return { rockType: type, aColor, bColor, cColor, colorStrength, cracksStrength, moss: 0.5 };
  };

  it.each(['granite', 'sandstone', 'basalt', 'limestone', 'slate', 'marble'])(
    "get %s's pattern when the texture is its own",
    (type) => {
      expect(withRockPattern(old(type))).toEqual({ ...old(type), ...rockTypeSettings(type) });
    },
  );

  it('stay plain when the texture was changed', () => {
    const changed = { ...old('marble'), bColor: '#123456' };
    expect(withRockPattern(changed)).toEqual({ ...changed, pattern: 'plain', gloss: 0 });
  });

  it('are granite when nothing says otherwise', () => {
    expect(withRockPattern({ count: 3 })).toEqual({ count: 3, ...rockTypeSettings('granite') });
  });

  it('are left alone with a pattern already, or when they are no settings', () => {
    const now = { ...old('marble'), pattern: 'pits' };
    expect(withRockPattern(now)).toBe(now);
    expect(withRockPattern('x')).toBe('x');
    expect(withRockPattern(null)).toBeNull();
  });
});
