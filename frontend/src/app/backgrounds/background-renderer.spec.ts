import { describe, expect, it } from 'vitest';
import {
  BackgroundSettings,
  backgroundFileName,
  backgroundSize,
  generateBackground,
  Pixels,
} from './background-renderer';
import { designOf } from './design';
import { patchCover, renderArea } from './design-renderer';
import { materialById, Rgb } from './materials';

const settings = (changes: Partial<BackgroundSettings> = {}): BackgroundSettings => ({
  material: 'grass',
  patch: 'dirt',
  patchAmount: 0.4,
  widthSquares: 2,
  heightSquares: 1,
  seed: 1234,
  ...changes,
});

function render(s: BackgroundSettings, x0: number, y0: number, w: number, h: number) {
  const pixels = new Uint8ClampedArray(w * h * 4);
  renderArea(s, pixels, x0, y0, w, h);
  return pixels;
}

describe('renderArea', () => {
  it('gives the same pixels whether an area is rendered whole, in bands of rows or as separate pieces', () => {
    const s = settings({ material: 'flagstones', patch: 'grass', patchAmount: 0.5 });
    const whole = render(s, 0, 0, 40, 30);

    const banded = new Uint8ClampedArray(40 * 30 * 4);
    for (let row = 0; row < 30; row += 7) {
      renderArea(s, banded, 0, 0, 40, 30, 1, row, Math.min(row + 7, 30));
    }
    expect(banded).toEqual(whole);

    // The right half on its own matches the right half of the whole: no seam where pieces meet.
    const right = render(s, 20, 0, 20, 30);
    for (let y = 0; y < 30; y++) {
      expect(right.subarray(y * 80, y * 80 + 80)).toEqual(
        whole.subarray(y * 160 + 80, y * 160 + 160),
      );
    }
  });

  it('shows only the main material without patches, and only the patch material when they cover everything', () => {
    const main = materialById('grass');
    const patch = materialById('dirt');
    const color: Rgb = [0, 0, 0];
    const at = (pixels: Uint8ClampedArray, i: number) =>
      Array.from(pixels.subarray(i * 4, i * 4 + 3));
    const none = render(settings({ patchAmount: 0 }), 100, 50, 10, 1);
    const all = render(settings({ patchAmount: 1 }), 100, 50, 10, 1);
    for (let i = 0; i < 10; i++) {
      main.pixel(100 + i, 50, 1234, color);
      expect(at(none, i)).toEqual(Array.from(new Uint8ClampedArray(color)));
      patch.pixel(100 + i, 50, (1234 + 0x9e3779b9) >>> 0, color);
      expect(at(all, i)).toEqual(Array.from(new Uint8ClampedArray(color)));
    }
  });

  it('makes every pixel opaque', () => {
    const pixels = render(settings(), 0, 0, 8, 8);
    for (let i = 3; i < pixels.length; i += 4) {
      expect(pixels[i]).toBe(255);
    }
  });
});

describe('patchCover', () => {
  it('covers more of the ground the larger the amount', () => {
    const covered = (amount: number) => {
      let sum = 0;
      for (let i = 0; i < 400; i++) {
        sum += patchCover((i % 20) * 97, Math.floor(i / 20) * 89, amount, 7);
      }
      return sum / 400;
    };
    expect(covered(0)).toBe(0);
    expect(covered(1)).toBe(1);
    expect(covered(0.2)).toBeLessThan(covered(0.5));
    expect(covered(0.5)).toBeLessThan(covered(0.8));
    expect(covered(0.5)).toBeGreaterThan(0.25);
    expect(covered(0.5)).toBeLessThan(0.75);
  });

  it("is as it was at the patches' usual size", () => {
    for (let i = 0; i < 50; i++) {
      expect(patchCover(i * 37, i * 53, 0.4, 7, 1)).toBe(patchCover(i * 37, i * 53, 0.4, 7));
    }
  });

  it('makes smaller patches more, covering about as much of the ground', () => {
    /** How often the ground turns from patch to none or back along a long row, and how much of it they cover. */
    const along = (size: number) => {
      let changes = 0;
      let covered = 0;
      let was = false;
      const count = 4000;
      for (let i = 0; i < count; i++) {
        // With some hysteresis, so the ragged fringe at an edge counts as one edge.
        const cover = patchCover(i * 3, 500, 0.4, 7, size);
        const is: boolean = cover > 0.8 ? true : cover < 0.2 ? false : was;
        changes += i > 0 && is !== was ? 1 : 0;
        covered += is ? 1 : 0;
        was = is;
      }
      return { changes, share: covered / count };
    };
    const small = along(0.25);
    const usual = along(1);
    const large = along(4);
    expect(small.changes).toBeGreaterThan(usual.changes * 2.5);
    expect(usual.changes).toBeGreaterThan(large.changes);
    // Over many small patches the share is near what was asked; the same share asked whatever the size.
    expect(small.share).toBeGreaterThan(0.25);
    expect(small.share).toBeLessThan(0.55);
  });
});

describe('generateBackground', () => {
  it('renders the whole board at 70 pixels per square and names the file after its materials and seed', async () => {
    let encoded: Pixels | null = null;
    const progress: number[] = [];
    const file = await generateBackground(
      designOf(settings()),
      (done) => progress.push(done),
      async (pixels) => {
        encoded = pixels;
        return new Blob(['x'], { type: 'image/webp' });
      },
    );

    expect(encoded).toMatchObject({ width: 140, height: 70 });
    expect(encoded!.data).toEqual(render(settings(), 0, 0, 140, 70));
    expect(progress.at(-1)).toBe(1);
    expect(file.name).toBe('grass-and-dirt-1234.webp');
    expect(file.type).toBe('image/webp');
  });

  it('names a background without patches after its one material, with the extension of the encoded type', () => {
    expect(backgroundFileName(settings({ patch: null }), 'image/jpeg')).toBe('grass-1234.jpg');
    expect(backgroundFileName(settings({ patchAmount: 0 }), 'image/png')).toBe('grass-1234.png');
    expect(backgroundSize(settings({ widthSquares: 3, heightSquares: 5 }))).toEqual({
      width: 210,
      height: 350,
    });
  });
});
