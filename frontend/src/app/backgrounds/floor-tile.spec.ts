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

  it('are made whole and opaque, named after the material', async () => {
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
    const data = made!.data;
    expect(data[3]).toBe(255);
    expect(data[data.length - 1]).toBe(255);

    // The corner a swatch shows is the tile's.
    const corner = new Uint8ClampedArray(8 * 8 * 4);
    renderTile(materialById('deep-water'), corner, 8, 0, 8);
    expect(corner.subarray(0, 32)).toEqual(data.subarray(0, 32));
    expect(corner.subarray(7 * 32)).toEqual(data.subarray(7 * TILE * 4, 7 * TILE * 4 + 32));
  }, 30_000);

  it('are known by material and version', () => {
    expect(builtinKey('planks')).toBe('planks@1');
    expect(builtinMaterial('planks@1')?.label).toBe('Wooden planks');
    expect(builtinMaterial('planks@7')?.id).toBe('planks');
    expect(builtinMaterial('marble@1')).toBeNull();
    expect(FLOOR_TEXTURES.every((m) => builtinKey(m.id).length <= 40)).toBe(true);
    expect(TILE_SQUARES).toBe(16);
  });
});
