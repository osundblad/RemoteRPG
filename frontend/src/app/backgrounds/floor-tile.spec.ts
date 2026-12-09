import { describe, expect, it } from 'vitest';
import { Pixels } from './background-renderer';
import {
  builtinKey,
  builtinMaterial,
  FLOOR_TEXTURES,
  generateFloorTile,
  renderTile,
  TILE_SQUARES,
} from './floor-tile';
import { materialById, Rgb, TILE } from './materials';

const at = (id: string, x: number, y: number): Rgb => {
  const out: Rgb = [0, 0, 0];
  materialById(id).pixel(x, y, 1, out, TILE);
  return out;
};

const difference = (a: Rgb, b: Rgb) =>
  Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

describe('floor tiles', () => {
  it.each(FLOOR_TEXTURES.map((m) => m.id))('%s comes back after a tile, both ways', (id) => {
    for (let i = 0; i < 400; i++) {
      const x = (i * 137) % TILE;
      const y = (i * 911) % TILE;
      const here = at(id, x, y);
      for (const [tx, ty] of [
        [1, 0],
        [0, 1],
        [-1, -1],
      ]) {
        expect(difference(at(id, x + tx * TILE, y + ty * TILE), here)).toBeLessThan(0.01);
      }
    }
  });

  it.each(FLOOR_TEXTURES.map((m) => m.id))('%s shows no seam where two tiles meet', (id) => {
    /** The average step over the line between column (or row) c - 1 and c. */
    const step = (c: number, down: boolean) => {
      let sum = 0;
      for (let i = 0; i < TILE; i += 2) {
        sum += down
          ? difference(at(id, i, c % TILE), at(id, i, c - 1))
          : difference(at(id, c % TILE, i), at(id, c - 1, i));
      }
      return (2 * sum) / TILE;
    };
    for (const down of [false, true]) {
      // Lines a whole number of rows and bricks apart from the seam, as at them the joints are.
      const inside = [280, 560, 840].map((c) => step(c, down));
      expect(step(TILE, down)).toBeLessThan(Math.max(...inside) * 1.25 + 1);
    }
  });

  it('does not repeat within the tile', () => {
    for (const { id } of FLOOR_TEXTURES) {
      for (const [dx, dy] of [
        [TILE / 2, 0],
        [0, TILE / 2],
        [0, TILE / 4],
      ]) {
        let sum = 0;
        for (let i = 0; i < 300; i++) {
          const x = (i * 137) % TILE;
          const y = (i * 911) % TILE;
          sum += difference(at(id, x, y), at(id, x + dx, y + dy));
        }
        expect(sum / 300, `${id} ${dx} ${dy}`).toBeGreaterThan(2);
      }
    }
  });

  it('are made whole and opaque, named after the material, each pixel the material’s at its place', async () => {
    // The materials' looks are checked above. Here a stand-in colors each pixel by where it is, so that a pixel put in
    // the wrong place shows, and the tile is made quickly: deep water's noise over all its 1.25 million pixels took
    // 7 s on CI with coverage. A plain function rather than a spy, which would keep the arguments of every call.
    const material = materialById('deep-water');
    const red = (x: number) => x % 256;
    const green = (y: number) => y % 256;
    const blue = (x: number, y: number) => (x >> 8) * 16 + (y >> 8);
    let calls = 0;
    const periods = new Set<number | undefined>();
    const seeds = new Set<number>();
    const pixel = material.pixel;
    material.pixel = (x, y, seed, out, period) => {
      calls++;
      out[0] = red(x);
      out[1] = green(y);
      out[2] = blue(x, y);
      seeds.add(seed);
      periods.add(period);
    };
    try {
      let made: Pixels | null = null;
      const progress: number[] = [];
      const file = await generateFloorTile(
        'deep-water',
        (done) => progress.push(done),
        async (pixels) => {
          made = pixels;
          return new Blob(['x'], { type: 'image/webp' });
        },
      );
      expect(file.name).toBe('Deep water.webp');
      expect(made).toMatchObject({ width: TILE, height: TILE });
      expect(progress.at(-1)).toBe(1);
      // Every pixel once, from one seed, repeating after a tile.
      expect(calls).toBe(TILE * TILE);
      expect(seeds.size).toBe(1);
      expect([...periods]).toEqual([TILE]);
      const data = made!.data;
      const wrong: string[] = [];
      for (let y = 0, i = 0; y < TILE; y++) {
        for (let x = 0; x < TILE; x++, i += 4) {
          if (
            data[i] !== red(x) ||
            data[i + 1] !== green(y) ||
            data[i + 2] !== blue(x, y) ||
            data[i + 3] !== 255
          ) {
            wrong.push(`${x},${y}`);
          }
        }
      }
      expect(wrong.slice(0, 5)).toEqual([]);

      // A swatch shows the tile's corner, every step-th pixel of it.
      const corner = new Uint8ClampedArray(8 * 8 * 4);
      renderTile(material, corner, 8, 0, 8, 3);
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const at = (y * 8 + x) * 4;
          const tile = (3 * y * TILE + 3 * x) * 4;
          expect([...corner.subarray(at, at + 4)], `${x},${y}`).toEqual([
            ...data.subarray(tile, tile + 4),
          ]);
        }
      }
    } finally {
      material.pixel = pixel;
    }
  });

  it('are known by material and version', () => {
    expect(builtinKey('planks')).toBe('planks@1');
    expect(builtinMaterial('planks@1')?.label).toBe('Wooden planks');
    expect(builtinMaterial('planks@7')?.id).toBe('planks');
    expect(builtinMaterial('marble@1')).toBeNull();
    expect(FLOOR_TEXTURES.every((m) => builtinKey(m.id).length <= 40)).toBe(true);
    expect(TILE_SQUARES).toBe(16);
  });
});
