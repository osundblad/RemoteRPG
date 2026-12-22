import { afterEach, describe, expect, it, vi } from 'vitest';
import { BuildingDesign, emptyDesign, setSquare } from './building-design';
import { ROOFS, WALLS } from './buildings';
import {
  drawDesignedRoof,
  Facet,
  logGapsOf,
  roofFacets,
  roofField,
  RoofField,
  roofHeights,
  roofPicture,
  RoofLook,
  RoofPicture,
  RoofShape,
} from './designed-roof';
import { recordingContext } from '../../testing/recording-context';
import { PX_PER_SQUARE } from './object-generator';

function squares(...list: [number, number][]): BuildingDesign {
  return list.reduce((d, [c, r]) => setSquare(d, c, r, true), emptyDesign());
}

/** Small pictures: 4 pixels a half square, 8 a square. */
const PX = 4;

const look = (extra: Partial<RoofLook> = {}): RoofLook => ({
  walls: WALLS['wood'],
  condition: 'kept',
  seed: 3,
  roof: { color: '#a84a2c', ink: '#4f1f10' },
  roofKind: 'tiles',
  snow: false,
  ...extra,
});

describe('the roof of a designed building', () => {
  it('rises from every outer wall to a ridge along the middle of a rectangle', () => {
    // Three squares across, one down: 24 by 8 pixels.
    const { width, height, heights } = roofHeights(squares([1, 1], [2, 1], [3, 1]), PX);
    expect([width, height]).toEqual([24, 8]);
    const row = (y: number) => [...heights.subarray(y * width, (y + 1) * width)];
    expect(
      row(0)
        .slice(4, 20)
        .every((h) => h === 1),
    ).toBe(true);
    expect(Math.max(...heights)).toBe(4);
    // The ridge runs along rows 3 and 4, short of the ends where the hips come down.
    expect(
      row(3)
        .slice(4, 20)
        .every((h) => h === 4),
    ).toBe(true);
    expect(row(3)[0]).toBe(1);
  });

  it('slopes each way down to the nearest wall, the hips on the diagonals', () => {
    const { width, height, heights } = roofHeights(squares([1, 1], [2, 1]), PX);
    const facets = roofFacets(heights, width, height);
    const at = (x: number, y: number) => facets[y * width + x];
    expect(at(8, 0)).toBe(Facet.North);
    expect(at(8, 7)).toBe(Facet.South);
    expect(at(0, 4)).toBe(Facet.West);
    expect(at(15, 4)).toBe(Facet.East);
    // On either side of the hip from the top left corner.
    expect(at(3, 1)).toBe(Facet.North);
    expect(at(1, 3)).toBe(Facet.West);
  });

  it('has a valley along the diagonal from the inside corner of an L', () => {
    // A wing of two squares across the top, and one more down from its left end.
    const design = squares([1, 1], [2, 1], [1, 2]);
    const { width, height, heights } = roofHeights(design, PX);
    const facets = roofFacets(heights, width, height);
    const at = (x: number, y: number) => facets[y * width + x];
    // The inside corner is at (8, 8): just right of the diagonal up from it the roof slopes down, beyond it left.
    expect(at(10, 6)).toBe(Facet.South);
    expect(at(6, 10)).toBe(Facet.East);
    expect(heights[9 * width + 9]).toBe(0);
  });

  it('slopes down into a courtyard as well as outwards', () => {
    let design = emptyDesign();
    for (let c = 1; c < 4; c++) {
      for (let r = 1; r < 4; r++) {
        design = setSquare(design, c, r, !(c === 2 && r === 2));
      }
    }
    const { width, height, heights } = roofHeights(design, PX);
    const facets = roofFacets(heights, width, height);
    // Right of the courtyard (pixels 8 to 16 across and down), the roof slopes down to the left into it.
    expect(facets[12 * width + 17]).toBe(Facet.West);
    expect(facets[12 * width + 23]).toBe(Facet.East);
  });

  describe('its picture', () => {
    const alpha = (picture: { data: Uint8ClampedArray }) =>
      [...picture.data].filter((_, i) => i % 4 === 3);

    it('covers the footprint exactly, the same for the same seed', () => {
      const design = squares([1, 1], [2, 1], [1, 2]);
      const picture = roofPicture(design, look(), PX);
      expect(roofPicture(design, look(), PX).data).toEqual(picture.data);
      const { heights } = roofHeights(design, PX);
      const shown = alpha(picture);
      expect(shown.every((a, i) => (heights[i] > 0 ? a === 255 : a === 0))).toBe(true);
    });

    it('is lighter on the slopes facing the light, and lighter still under snow', () => {
      const design = squares([1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2]);
      const picture = roofPicture(design, look({ roofKind: 'thatch' }), PX);
      const { width, height, heights } = roofHeights(design, PX);
      const facets = roofFacets(heights, width, height);
      const brightness = (p: { data: Uint8ClampedArray }, facet: Facet) => {
        let sum = 0;
        let count = 0;
        facets.forEach((f, i) => {
          if (f === facet) {
            sum += p.data[i * 4] + p.data[i * 4 + 1] + p.data[i * 4 + 2];
            count++;
          }
        });
        return sum / count;
      };
      expect(brightness(picture, Facet.North)).toBeGreaterThan(brightness(picture, Facet.South));
      const snowy = roofPicture(design, look({ roofKind: 'thatch', snow: true }), PX);
      expect(brightness(snowy, Facet.South)).toBeGreaterThan(brightness(picture, Facet.North));
    });

    it('has holes where a ruined roof has fallen in, within the roof', () => {
      const design = squares(...block(5, 4));
      // At full size, where the holes are made to fit the roof. (Whole otherwise: see the test above.)
      const { data } = roofPicture(design, look({ condition: 'ruined' }));
      let holes = 0;
      for (let i = 3; i < data.length; i += 4) {
        holes += data[i] === 0 ? 1 : 0;
      }
      expect(holes).toBeGreaterThan(0);
      expect(holes).toBeLessThan(data.length / 4 / 2);
    });

    it.each(Object.keys(ROOFS))('is never past the footprint, of %s in any condition', (kind) => {
      const design = squares([1, 1], [2, 1], [3, 1], [1, 2], [2, 2]);
      const { heights } = roofHeights(design, PX);
      for (const condition of ['kept', 'weathered', 'ruined']) {
        for (const snow of [false, true]) {
          const picture = roofPicture(
            design,
            look({ roofKind: kind, roof: ROOFS[kind], condition, snow }),
            PX,
          );
          expect(
            alpha(picture).every((a, i) => heights[i] > 0 || a === 0),
            `${condition}, snow ${snow}`,
          ).toBe(true);
        }
      }
    });
  });
});

/** The squares of a block {@code w} by {@code h} from (x, y). */
function block(w: number, h: number, x = 0, y = 0): [number, number][] {
  return Array.from({ length: w * h }, (_, i) => [x + (i % w), y + Math.floor(i / w)]);
}

describe("the shapes of a designed building's roof", () => {
  const heightAt = (f: RoofField, x: number, y: number) => f.heights[y * f.width + x];
  const facetAt = (f: RoofField, x: number, y: number) => f.facets[y * f.width + x];
  const facetsOf = (f: RoofField) => new Set([...f.facets].filter((v) => v !== Facet.None));
  const N = Facet.North;
  const E = Facet.East;
  const S = Facet.South;
  const W = Facet.West;

  it('is hipped unless another is asked for, as every roof was before there was a choice', () => {
    const design = squares(...block(4, 2));
    const hipped = roofHeights(design, PX);
    const field = roofField(design, PX);
    expect(field.heights).toEqual(hipped.heights);
    expect(field.facets).toEqual(roofFacets(hipped.heights, hipped.width, hipped.height));
    expect([...field.rise]).toEqual([...hipped.heights]);
  });

  describe('gable', () => {
    it('slopes down to the long walls of a rectangle only, its ridge running to its upright ends', () => {
      // 32 pixels by 16.
      const f = roofField(squares(...block(4, 2)), PX, 'gable');
      for (let y = 0; y < f.height; y++) {
        for (let x = 0; x < f.width; x++) {
          expect(heightAt(f, x, y)).toBe(Math.min(y + 1, f.height - y));
        }
      }
      expect(facetsOf(f)).toEqual(new Set([N, S]));
    });

    it('runs its ridge across a square, and down a building taller than it is wide', () => {
      expect(facetsOf(roofField(squares(...block(2, 2)), PX, 'gable'))).toEqual(new Set([N, S]));
      expect(facetsOf(roofField(squares(...block(2, 3)), PX, 'gable'))).toEqual(new Set([W, E]));
    });

    it('ends each arm of an L upright, the outside walls of its corner eaves', () => {
      // An arm five squares along the top and one five down the left, each two wide: 40 pixels by 40.
      const f = roofField(squares(...block(5, 2), ...block(2, 3, 0, 2)), PX, 'gable');
      // The ends of the arms: as high as their ridges.
      expect(heightAt(f, 39, 7)).toBe(8);
      expect(heightAt(f, 7, 39)).toBe(8);
      // The outside walls: eaves, the roof sloping down to them, and a hip between them.
      expect(heightAt(f, 0, 20)).toBe(1);
      expect(heightAt(f, 20, 0)).toBe(1);
      expect(facetAt(f, 2, 5)).toBe(W);
      expect(facetAt(f, 5, 2)).toBe(N);
      // Away from the corner each arm slopes to its sides only.
      expect([facetAt(f, 30, 3), facetAt(f, 30, 12)]).toEqual([N, S]);
      expect([facetAt(f, 3, 30), facetAt(f, 12, 30)]).toEqual([W, E]);
    });

    it('is the hipped roof where no wall is an end, as round a courtyard', () => {
      const ring = setSquare(squares(...block(5, 5)), 2, 2, false);
      expect(roofField(ring, PX, 'gable').heights).toEqual(roofHeights(ring, PX).heights);
    });
  });

  describe('pyramid hip', () => {
    it('slopes down to every wall of a rectangle from one point over its middle', () => {
      const f = roofField(squares(...block(4, 2)), PX, 'pyramid');
      expect(facetsOf(f)).toEqual(new Set([N, E, S, W]));
      const top = Math.max(...f.heights);
      expect([...f.heights].filter((h) => h === top).length).toBeLessThanOrEqual(4);
      // Along the middle it rises all the way from either end: there is no ridge.
      for (let x = 1; x < 16; x++) {
        expect(heightAt(f, x, 8)).toBeGreaterThanOrEqual(heightAt(f, x - 1, 8));
      }
      expect(heightAt(f, 15, 8)).toBeGreaterThan(heightAt(f, 8, 8));
    });

    it('lays its courses as far apart on its gentle slopes as on its steep ones', () => {
      const f = roofField(squares(...block(4, 2)), PX, 'pyramid');
      const riseAt = (x: number, y: number) => f.rise[y * f.width + x];
      // Four pixels in from the left wall (a gentle slope) and from the top wall (a steep one).
      expect(facetAt(f, 4, 8)).toBe(W);
      expect(facetAt(f, 16, 4)).toBe(N);
      expect(Math.abs(riseAt(4, 8) - riseAt(16, 4))).toBeLessThanOrEqual(1);
    });

    it('is the hipped roof on a square', () => {
      const square = squares(...block(3, 3));
      expect(roofField(square, PX, 'pyramid').heights).toEqual(roofHeights(square, PX).heights);
    });
  });

  describe('shed', () => {
    it('is one slope down to the top, or to the left on a building taller than it is wide', () => {
      const wide = roofField(squares(...block(3, 2)), PX, 'shed');
      expect(facetsOf(wide)).toEqual(new Set([N]));
      expect(heightAt(wide, 5, 0)).toBeLessThan(heightAt(wide, 5, 15));
      expect(heightAt(wide, 0, 9)).toBe(heightAt(wide, 23, 9));
      const tall = roofField(squares(...block(2, 3)), PX, 'shed');
      expect(facetsOf(tall)).toEqual(new Set([W]));
      expect(heightAt(tall, 0, 5)).toBeLessThan(heightAt(tall, 15, 5));
    });
  });

  describe('its picture', () => {
    const L = squares(...block(5, 2), ...block(2, 3, 0, 2));
    const brightness = (p: { data: Uint8ClampedArray }, i: number) =>
      p.data[i * 4] + p.data[i * 4 + 1] + p.data[i * 4 + 2];

    it.each(
      (['hipped', 'gable', 'shed', 'pyramid'] as RoofShape[]).flatMap((shape) =>
        ['tiles', 'logs', 'sod'].map((kind) => [shape, kind] as const),
      ),
    )('covers the footprint exactly, %s in %s', (shape, kind) => {
      const picture = roofPicture(L, look({ roofShape: shape, roofKind: kind }), PX);
      const { heights } = roofHeights(L, PX);
      const shown = [...picture.data].filter((_, i) => i % 4 === 3);
      expect(shown.every((a, i) => (heights[i] > 0 ? a === 255 : a === 0))).toBe(true);
    });

    it('lays logs side by side down the slope, each round across', () => {
      const design = squares(...block(4, 2));
      const picture = roofPicture(design, look({ roofShape: 'shed', roofKind: 'logs' }), PX);
      const { width, height } = roofHeights(design, PX);
      let across = 0;
      let down = 0;
      for (let y = 3; y < height - 3; y++) {
        for (let x = 3; x < width - 3; x++) {
          const i = y * width + x;
          across += Math.abs(brightness(picture, i) - brightness(picture, i + 1));
          down += Math.abs(brightness(picture, i) - brightness(picture, i + width));
        }
      }
      expect(across).toBeGreaterThan(down * 2);
    });

    describe('a sod roof', () => {
      const design = squares(...block(6, 4));
      const { width, height } = roofHeights(design, PX);
      const sod = (condition: string) =>
        roofPicture(design, look({ roofKind: 'sod', roof: ROOFS['sod'], condition }), PX);
      const green = (p: RoofPicture, i: number) => p.data[i * 4 + 1] > p.data[i * 4];
      /** How much of the roof within its eaves is grass, and how red it is (dry grass more). */
      const within = (p: RoofPicture) => {
        let grass = 0;
        let red = 0;
        let all = 0;
        for (let y = 6; y < height - 6; y++) {
          for (let x = 6; x < width - 6; x++) {
            const i = y * width + x;
            grass += green(p, i) ? 1 : 0;
            red += p.data[i * 4] / (p.data[i * 4 + 1] || 1);
            all++;
          }
        }
        return { grass: grass / all, red: red / all };
      };

      it('is grass all over when kept, but for the log along each eave holding it', () => {
        const kept = sod('kept');
        // The log along the top eave, three pixels wide here.
        const eave = Array.from({ length: width - 8 }, (_, k) => green(kept, width + 4 + k));
        expect(eave.filter(Boolean).length).toBe(0);
        expect(within(kept).grass).toBe(1);
      });

      it('grows long, drier in places, when weathered, still all over', () => {
        expect(within(sod('weathered')).grass).toBe(1);
        expect(within(sod('weathered')).red).toBeGreaterThan(within(sod('kept')).red);
      });

      it('is thin in patches on a ruin, its logs showing', () => {
        const { grass } = within(sod('ruined'));
        expect(grass).toBeGreaterThan(0.6);
        expect(grass).toBeLessThan(0.98);
      });
    });

    it('has pieces of logs missing from a ruined roof of logs, each a log wide, rather than holes', () => {
      const design = squares(...block(8, 6));
      const ruined = roofPicture(
        design,
        look({ roofKind: 'logs', roofShape: 'gable', condition: 'ruined' }),
        PX,
      );
      const { width, height } = roofHeights(design, PX);
      const log = 3;
      let missing = 0;
      for (let y = 0; y < height; y++) {
        // The gaps run down the slopes, across the rows: none in a row wider than a log.
        let run = 0;
        for (let x = 0; x < width; x++) {
          const gone = ruined.data[(y * width + x) * 4 + 3] === 0;
          run = gone ? run + 1 : 0;
          missing += gone ? 1 : 0;
          expect(run).toBeLessThanOrEqual(log + 1);
        }
      }
      expect(missing).toBeGreaterThan(0);
    });

    it('caps a shed roof along its upper edge', () => {
      const design = squares(...block(4, 2));
      const picture = roofPicture(design, look({ roofShape: 'shed', roofKind: 'slate' }), PX);
      const { width, height } = roofHeights(design, PX);
      const row = (y: number) =>
        Array.from({ length: width - 8 }, (_, k) => brightness(picture, y * width + 4 + k)).reduce(
          (a, b) => a + b,
        );
      expect(row(height - 3)).toBeLessThan(row(height - 8) * 0.85);
    });
  });
});

describe('a ruined roof of logs on a designed building', () => {
  const design = squares(...block(10, 8));

  it('loses one to three pieces of log, well within its walls, up to two squares long and apart', () => {
    for (let seed = 1; seed < 30; seed++) {
      const gaps = logGapsOf(design, seed);
      expect(logGapsOf(design, seed)).toEqual(gaps);
      expect(gaps.length).toBeGreaterThanOrEqual(1);
      expect(gaps.length).toBeLessThanOrEqual(3);
      for (const gap of gaps) {
        // At least a square in from the outer walls (ten squares by eight here).
        expect(gap.x).toBeGreaterThanOrEqual(PX_PER_SQUARE);
        expect(gap.x).toBeLessThanOrEqual(9 * PX_PER_SQUARE);
        expect(gap.y).toBeGreaterThanOrEqual(PX_PER_SQUARE);
        expect(gap.y).toBeLessThanOrEqual(7 * PX_PER_SQUARE);
        expect(gap.length).toBeGreaterThanOrEqual(PX_PER_SQUARE * 0.7);
        expect(gap.length).toBeLessThanOrEqual(PX_PER_SQUARE * 2);
        for (const other of gaps.filter((g) => g !== gap)) {
          expect(Math.hypot(other.x - gap.x, other.y - gap.y)).toBeGreaterThanOrEqual(
            PX_PER_SQUARE * 1.5,
          );
        }
      }
    }
  });
});

describe('drawing the roof of a designed building', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('draws its picture, on an offscreen canvas of its size', () => {
    const made: { width: number; height: number; drawn: boolean }[] = [];
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(
          readonly width: number,
          readonly height: number,
        ) {}
        getContext() {
          return {
            canvas: this,
            createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
            putImageData: (image: { data: Uint8ClampedArray }) =>
              made.push({ width: this.width, height: this.height, drawn: image.data[3] === 255 }),
          };
        }
      },
    );
    const { ctx, calls } = recordingContext(PX_PER_SQUARE, PX_PER_SQUARE);
    drawDesignedRoof(ctx, squares([0, 0]), look(), false);
    expect(made).toEqual([{ width: PX_PER_SQUARE, height: PX_PER_SQUARE, drawn: true }]);
    expect(calls.filter((c) => c.name === 'drawImage')).toHaveLength(1);
  });
});

describe("the bushes on a designed building's sod roof", () => {
  const design = squares(...block(6, 5));
  const calls = (roofKind: string, condition: string) => {
    const { ctx, calls } = recordingContext(6 * PX_PER_SQUARE, 5 * PX_PER_SQUARE);
    drawDesignedRoof(ctx, design, look({ roofKind, condition, roof: ROOFS[roofKind] }), false);
    return calls.length;
  };

  it('grow on an old sod roof only', () => {
    expect(calls('sod', 'weathered')).toBeGreaterThan(calls('sod', 'kept'));
    expect(calls('sod', 'ruined')).toBeGreaterThan(calls('sod', 'kept'));
    expect(calls('logs', 'weathered')).toBe(calls('logs', 'kept'));
  });
});
