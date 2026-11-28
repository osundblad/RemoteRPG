import type { Op } from 'roughjs/bin/core';
import { describe, expect, it } from 'vitest';
import {
  handPressure,
  handSpeed,
  PencilSheet,
  PencilStroke,
  polylines,
  TOOTH_TILE,
  toothTile,
} from './pencil';

describe('polylines', () => {
  it('starts a line at each move and follows lines and curves, curves in short steps, to their ends', () => {
    const ops: Op[] = [
      { op: 'move', data: [0, 0] },
      { op: 'lineTo', data: [10, 0] },
      { op: 'bcurveTo', data: [20, 0, 30, 10, 30, 20] },
      { op: 'move', data: [100, 100] },
      { op: 'bcurveTo', data: [100, 110, 100, 120, 100, 130] },
    ];

    const [first, second] = polylines(ops, 4);

    expect(first.slice(0, 4)).toEqual([0, 0, 10, 0]);
    expect(first.slice(-2)).toEqual([30, 20]);
    expect(second.slice(0, 2)).toEqual([100, 100]);
    expect(second.slice(-2)).toEqual([100, 130]);
    for (let k = 2; k < second.length; k += 2) {
      expect(
        Math.hypot(second[k] - second[k - 2], second[k + 1] - second[k - 1]),
      ).toBeLessThanOrEqual(4.0001);
    }
    // A straight curve stays on its line.
    expect(second.filter((_, k) => k % 2 === 0).every((x) => x === 100)).toBe(true);
  });

  it('leaves out a move that is not followed by anything', () => {
    expect(polylines([{ op: 'move', data: [5, 5] }])).toEqual([]);
  });
});

describe("the paper's tooth", () => {
  it('runs from valleys to peaks, unevenly, and is the same every time', () => {
    const tile = toothTile();
    expect(tile).toHaveLength(TOOTH_TILE * TOOTH_TILE);
    expect(Math.min(...tile)).toBe(0);
    expect(Math.max(...tile)).toBe(1);
    const mean = tile.reduce((sum, h) => sum + h, 0) / tile.length;
    expect(mean).toBeGreaterThan(0.3);
    expect(mean).toBeLessThan(0.7);
    expect(toothTile()).toEqual(tile);
  });
});

describe('a hand', () => {
  it('presses lighter where the stroke lands and lifts than in the middle, unevenly by the seed', () => {
    const press = handPressure(42);
    expect(press(0.5)).toBeGreaterThan(press(0) + 0.3);
    expect(press(0.5)).toBeGreaterThan(press(1) + 0.3);
    for (let t = 0; t <= 1; t += 0.05) {
      expect(press(t)).toBeGreaterThanOrEqual(0.15);
      expect(press(t)).toBeLessThanOrEqual(1);
    }
    expect(handPressure(42)(0.3)).toBe(press(0.3));
    expect(handPressure(43)(0.3)).not.toBe(press(0.3));
  });

  it('is slow where it lands and lifts, fastest midway', () => {
    expect(handSpeed(0)).toBe(0);
    expect(handSpeed(0.5)).toBe(1);
    expect(handSpeed(1)).toBeCloseTo(0);
  });
});

describe('PencilSheet', () => {
  /** A sheet of 200 by 20 pixels with a stroke across it along y = 10, and how much graphite it got. */
  function drawn(stroke: Partial<PencilStroke>) {
    const sheet = new PencilSheet(200, 20);
    sheet.stroke([10, 10, 190, 10], { width: 4, seed: 1, ...stroke });
    const at = (x: number, y: number) => sheet.graphite[y * 200 + x];
    const total = sheet.graphite.reduce((sum, g) => sum + g, 0);
    // The columns along the middle of the stroke that got any graphite.
    let marked = 0;
    for (let x = 15; x < 185; x++) {
      marked += at(x, 10) > 0 || at(x, 9) > 0 ? 1 : 0;
    }
    return { sheet, at, total, markedShare: marked / 170 };
  }

  const firm = { pressure: () => 1, speed: () => 0 };

  it('marks the paper along the stroke only, never more than wholly', () => {
    const { sheet, at } = drawn(firm);
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 200; x++) {
        const g = at(x, y);
        expect(g).toBeGreaterThanOrEqual(0);
        expect(g).toBeLessThanOrEqual(1);
        if (Math.abs(y + 0.5 - 10) > 3.5 || x < 6 || x > 194) {
          expect(g).toBe(0);
        }
      }
    }
    expect(Math.max(...sheet.graphite)).toBeGreaterThan(0.5);
  });

  it('fills in the paper under heavy pressure and leaves broken marks, on its peaks only, under light', () => {
    const heavy = drawn(firm);
    const light = drawn({ pressure: () => 0.35, speed: () => 0 });

    expect(heavy.markedShare).toBeGreaterThan(0.95);
    expect(light.markedShare).toBeLessThan(0.8);
    expect(light.markedShare).toBeGreaterThan(0);
    expect(light.total).toBeLessThan(heavy.total / 2);
  });

  it('skips more where the hand is fast than where it is slow and deliberate', () => {
    const slow = drawn({ pressure: () => 0.5, speed: () => 0 });
    const fast = drawn({ pressure: () => 0.5, speed: () => 1 });
    expect(fast.total).toBeLessThan(slow.total * 0.9);
  });

  it('draws the same stroke for the same seed', () => {
    expect(drawn({ seed: 5 }).sheet.graphite).toEqual(drawn({ seed: 5 }).sheet.graphite);
    expect(drawn({ seed: 5 }).sheet.graphite).not.toEqual(drawn({ seed: 6 }).sheet.graphite);
  });

  it('gives the graphite in a color as premultiplied bytes, clear where there is none', () => {
    const sheet = new PencilSheet(2, 1);
    sheet.graphite[1] = 0.5;
    expect([...sheet.pixels(0x204060)]).toEqual([0, 0, 0, 0, 16, 32, 48, 128]);
    const texture = sheet.texture(0x204060);
    expect([texture.width, texture.height]).toEqual([2, 1]);
  });
});
