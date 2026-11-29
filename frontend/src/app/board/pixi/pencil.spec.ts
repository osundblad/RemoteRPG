import type { Op } from 'roughjs/bin/core';
import { describe, expect, it } from 'vitest';
import {
  fibreTile,
  firmPressure,
  handPressure,
  LineCap,
  LineEnds,
  handRamp,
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

describe("the paper's fibres, as ink feels them", () => {
  it('soften the tooth: from 0 to 1 still, but changing little from one pixel to the next', () => {
    const fibres = fibreTile();
    const rough = toothTile();
    expect(Math.min(...fibres)).toBe(0);
    expect(Math.max(...fibres)).toBe(1);
    const step = (tile: Float32Array) => {
      let sum = 0;
      for (let k = 1; k < tile.length; k++) {
        sum += Math.abs(tile[k] - tile[k - 1]);
      }
      return sum / tile.length;
    };
    expect(step(fibres)).toBeLessThan(step(rough) / 3);
    expect(fibreTile()).toEqual(fibres);
  });
});

describe('a hand', () => {
  const ramp = handRamp(2);
  const length = 400;

  it('presses lighter where the stroke lands and lifts, firm the rest of the way, a little unevenly by the seed', () => {
    const press = handPressure(42, ramp);
    expect(ramp).toBe(12);
    expect(press(0, length)).toBeLessThan(0.5);
    expect(press(length, length)).toBeLessThan(0.5);
    // Firm from a ramp in, all the way to a ramp from the end, not only in the middle.
    for (const d of [ramp, 50, 200, 350, length - ramp]) {
      expect(press(d, length)).toBeGreaterThan(0.75);
    }
    for (let d = 0; d <= length; d += 5) {
      expect(press(d, length)).toBeGreaterThanOrEqual(0.15);
      expect(press(d, length)).toBeLessThanOrEqual(1);
    }
    expect(handPressure(42, ramp)(100, length)).toBe(press(100, length));
    expect(handPressure(43, ramp)(100, length)).not.toBe(press(100, length));
  });

  it('is slow where it lands and lifts, steady in between', () => {
    const speed = handSpeed(ramp);
    expect(speed(0, length)).toBeCloseTo(0.2);
    expect(speed(length, length)).toBeCloseTo(0.2);
    expect(speed(50, length)).toBeCloseTo(0.7);
    expect(speed(300, length)).toBeCloseTo(0.7);
  });

  it('takes a few widths of the line to settle, at least 4 pixels', () => {
    expect(handRamp(0.5)).toBe(4);
    expect(handRamp(3)).toBe(18);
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

  it('presses a short stroke (a dash) firmly too, settling within a quarter of its length', () => {
    const sheet = new PencilSheet(40, 20);
    // A dash 12 pixels long, 5 wide: with a ramp of 30 it would never be pressed hard.
    sheet.stroke([10, 10, 22, 10], { width: 5, seed: 3 });
    expect(Math.max(...sheet.graphite)).toBeGreaterThan(0.5);
  });

  it('fills the middle of a wide stroke (a thick wall) and stays within its width', () => {
    const sheet = new PencilSheet(200, 60);
    sheet.stroke([10, 30, 190, 30], { width: 40, seed: 2, pressure: () => 1, speed: () => 0 });
    const at = (x: number, y: number) => sheet.graphite[y * 200 + x];
    let middle = 0;
    for (let x = 40; x < 160; x++) {
      middle += at(x, 30);
    }
    expect(middle / 120).toBeGreaterThan(0.5);
    for (let x = 0; x < 200; x++) {
      expect(at(x, 5) + at(x, 54)).toBe(0);
    }
  });

  describe('in pen', () => {
    /** A stroke along y = 15 from x = 20 to x = 180 on a sheet 200 by 30, in pen, and the ink in a column. */
    function inked(stroke: Partial<PencilStroke>) {
      const sheet = new PencilSheet(200, 30, 'pen');
      sheet.stroke([20, 15, 180, 15], { width: 10, seed: 1, ...stroke });
      const at = (x: number, y: number) => sheet.graphite[y * 200 + x];
      /** How many pixels of column x are inked darker than half. */
      const across = (x: number) =>
        Array.from({ length: 30 }, (_, y) => at(x, y)).filter((g) => g > 0.5).length;
      return { sheet, at, across };
    }

    it('inks the paper evenly, its valleys too, nearly black however lightly and quickly it is drawn', () => {
      const { at } = inked({ width: 4, pressure: () => 0.35, speed: () => 1 });
      for (let x = 25; x < 175; x++) {
        expect(at(x, 15)).toBeGreaterThan(0.9);
      }
      // The pencil, as light and quick, leaves the valleys bare and skips.
      const pencil = new PencilSheet(200, 30);
      pencil.stroke([20, 15, 180, 15], { width: 4, seed: 1, pressure: () => 0.35, speed: () => 1 });
      const bare = Array.from({ length: 150 }, (_, k) => pencil.graphite[15 * 200 + 25 + k]).filter(
        (g) => g < 0.5,
      );
      expect(bare.length).toBeGreaterThan(30);
    });

    it('keeps its width however hard it is pressed, its edge crisp', () => {
      const hard = inked({ pressure: () => 1, speed: () => 0 });
      const light = inked({ pressure: () => 0.35, speed: () => 0 });
      expect(hard.across(100)).toBeGreaterThanOrEqual(9);
      expect(hard.across(100)).toBeLessThanOrEqual(11);
      expect(Math.abs(hard.across(100) - light.across(100))).toBeLessThanOrEqual(1);
      // Across the line: ink or bare paper, but for a pixel or two at each edge.
      const between = Array.from({ length: 30 }, (_, y) => hard.at(100, y)).filter(
        (g) => g > 0.05 && g < 0.9,
      );
      expect(between.length).toBeLessThanOrEqual(4);
    });

    it('pools a blob of ink where it lands and lifts, at a round end only', () => {
      const round = inked({ pressure: () => 1, speed: () => 0 });
      expect(round.across(20)).toBeGreaterThanOrEqual(round.across(100) + 2);
      expect(round.across(180)).toBeGreaterThanOrEqual(round.across(100) + 2);
      // A flat end cuts the line as it is.
      const flat = inked({ pressure: () => 1, speed: () => 0, cap: 'butt' });
      expect(flat.across(21)).toBeLessThanOrEqual(flat.across(100));
      // A closed line has no ends to pool at.
      const sheet = new PencilSheet(120, 120, 'pen');
      sheet.stroke([20, 20, 100, 20, 100, 100, 20, 100, 20, 20], {
        width: 10,
        seed: 1,
        pressure: () => 1,
        speed: () => 0,
      });
      const column = (x: number) =>
        Array.from({ length: 120 }, (_, y) => sheet.graphite[y * 120 + x]).filter((g) => g > 0.5)
          .length;
      // Down the left side, the top and bottom walls crossing: as wide where it starts as halfway.
      const row = (y: number) =>
        Array.from({ length: 120 }, (_, x) => sheet.graphite[y * 120 + x]).filter((g) => g > 0.5)
          .length;
      expect(row(25)).toBe(row(60));
      expect(column(60)).toBeGreaterThan(0);
    });

    it('stays where its stroke goes, never more than ink', () => {
      const { sheet, at } = inked({ width: 4, pressure: () => 1, speed: () => 0 });
      for (let y = 0; y < 30; y++) {
        for (let x = 0; x < 200; x++) {
          expect(at(x, y)).toBeLessThanOrEqual(0.96);
          if (Math.abs(y + 0.5 - 15) > 4.5 || x < 14 || x > 186) {
            expect(at(x, y)).toBe(0);
          }
        }
      }
      expect(Math.max(...sheet.graphite)).toBeCloseTo(0.96);
    });
  });

  describe('the ends of a line', () => {
    /** A firm stroke 10 wide from (20, 30) to (80, 30), and how much graphite lies in a box of the sheet. */
    function ended(cap?: LineCap | LineEnds, line = [20, 30, 80, 30]) {
      const sheet = new PencilSheet(120, 60);
      sheet.stroke(line, { width: 10, seed: 4, pressure: () => 1, speed: () => 0, cap });
      const inBox = (x0: number, x1: number, y0: number, y1: number) => {
        let sum = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            sum += sheet.graphite[y * 120 + x];
          }
        }
        return sum;
      };
      return { sheet, inBox };
    }

    it('ends a butt line flat, right at its end', () => {
      const { inBox } = ended('butt');
      expect(inBox(70, 80, 26, 34)).toBeGreaterThan(0);
      expect(inBox(80, 90, 20, 40)).toBe(0);
      expect(inBox(5, 20, 20, 40)).toBe(0);
    });

    it('ends a round line in a half circle as wide as the line', () => {
      const { inBox } = ended('round');
      // Straight on, within half the width; not in the corners past the circle.
      expect(inBox(80, 84, 28, 32)).toBeGreaterThan(0);
      expect(inBox(83, 85, 34, 35)).toBe(0);
      expect(inBox(86, 95, 20, 40)).toBe(0);
      // Round is what a line ends in when nothing is said.
      expect(ended().sheet.graphite).toEqual(ended('round').sheet.graphite);
    });

    it('ends a square line flat, half the width past its end, corners and all', () => {
      const { inBox } = ended('square');
      expect(inBox(83, 85, 34, 35)).toBeGreaterThan(0);
      expect(inBox(86, 95, 20, 40)).toBe(0);
      expect(inBox(5, 14, 20, 40)).toBe(0);
    });

    it('ends each end of a line as its own cap says', () => {
      // Flat at its first end, round at its last.
      const { inBox } = ended(['butt', 'round']);
      expect(inBox(5, 20, 20, 40)).toBe(0);
      expect(inBox(80, 84, 28, 32)).toBeGreaterThan(0);
      // Square at its first end, flat at its last.
      const other = ended(['square', 'butt']);
      expect(other.inBox(15, 20, 28, 32)).toBeGreaterThan(0);
      expect(other.inBox(80, 90, 20, 40)).toBe(0);
      // Both alike, as one cap for both.
      expect(ended(['butt', 'butt']).sheet.graphite).toEqual(ended('butt').sheet.graphite);
    });

    it('gives a closed line no ends to cut: its corner where it starts and ends stays whole', () => {
      const room = [20, 20, 80, 20, 80, 50, 20, 50, 20, 20];
      expect(ended('butt', room).sheet.graphite).toEqual(ended('round', room).sheet.graphite);
    });
  });

  it('presses a firm line hard right to its ends, where a quick one fades', () => {
    const ends = (firm: boolean) => {
      const sheet = new PencilSheet(200, 20);
      const seed = 6;
      sheet.stroke([10, 10, 190, 10], {
        width: 4,
        seed,
        ...(firm ? { pressure: firmPressure(seed), speed: () => 0 } : {}),
      });
      let sum = 0;
      for (let y = 6; y < 14; y++) {
        for (const x of [10, 11, 12, 13, 186, 187, 188, 189]) {
          sum += sheet.graphite[y * 200 + x];
        }
      }
      return sum;
    };
    expect(ends(true)).toBeGreaterThan(ends(false) * 1.5);
    for (let d = 0; d <= 100; d += 10) {
      expect(firmPressure(1)(d, 100)).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('keeps the graphite only inside the polygons it is kept in', () => {
    const { sheet, at } = drawn(firm);
    sheet.keepInside([[0, 0, 100, 0, 100, 20, 0, 20]]);
    for (let y = 0; y < 20; y++) {
      for (let x = 100; x < 200; x++) {
        expect(at(x, y)).toBe(0);
      }
    }
    expect(at(50, 10) + at(50, 9)).toBeGreaterThan(0);
  });

  it('rubs out the graphite inside a polygon, and only there', () => {
    const { sheet, at } = drawn(firm);
    sheet.erase([50, 0, 100, 0, 100, 20, 50, 20]);
    for (let y = 8; y <= 11; y++) {
      for (let x = 50; x < 100; x++) {
        expect(at(x, y)).toBe(0);
      }
      expect(at(45, y) + at(120, y)).toBeGreaterThan(0);
    }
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
