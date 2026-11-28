import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  colorNumber,
  contrastTone,
  dashedLine,
  doorRectangle,
  wallWidth,
  windowThickness,
} from './wall-shapes';

/** A stand-in for Pixi's Graphics that records the dashes drawn. */
function recorder() {
  const dashes: number[][] = [];
  let from: number[] = [];
  const g = {
    moveTo(x: number, y: number) {
      from = [x, y];
      return g;
    },
    lineTo(x: number, y: number) {
      dashes.push([...from, x, y]);
      return g;
    },
  };
  return { g: g as unknown as Graphics, dashes };
}

describe('wall shapes', () => {
  describe('doorRectangle', () => {
    it('is as thick as asked, centred on the segment, and pulled in at both ends', () => {
      expect(doorRectangle(0, 0, 100, 0, 16)).toEqual([6, 8, 94, 8, 94, -8, 6, -8]);
    });

    it('is pulled in as much as asked: not at all for a picture, where the walls end as chosen', () => {
      expect(doorRectangle(0, 0, 100, 0, 16, 0)).toEqual([0, 8, 100, 8, 100, -8, 0, -8]);
      expect(doorRectangle(0, 0, 100, 0, 16, 10)).toEqual([10, 8, 90, 8, 90, -8, 10, -8]);
    });

    it('never pulls the ends of a short door past its middle', () => {
      const [ax, , bx] = doorRectangle(0, 0, 8, 0, 10);
      expect(ax).toBe(4);
      expect(bx).toBe(4);
    });

    it('collapses a door of no length to a point', () => {
      expect(doorRectangle(5, 5, 5, 5, 10)).toEqual([5, 5, 5, 5, 5, 5, 5, 5]);
    });
  });

  describe('dashedLine', () => {
    it('draws dashes of 12 with gaps of 9, the last one cut at the end', () => {
      const { g, dashes } = recorder();
      dashedLine(g, 0, 0, 30, 0);
      expect(dashes).toEqual([
        [0, 0, 12, 0],
        [21, 0, 30, 0],
      ]);
    });

    it('draws nothing for a line of no length', () => {
      const { g, dashes } = recorder();
      dashedLine(g, 3, 3, 3, 3);
      expect(dashes).toEqual([]);
    });
  });

  it('draws a window half as thick as a door, but at least 4', () => {
    expect(windowThickness(16)).toBe(8);
    expect(windowThickness(4)).toBe(4);
  });

  it('shades a light color darker and a dark color lighter', () => {
    expect(contrastTone(0xffffff)).toBe(0x737373);
    expect(contrastTone(0x000000)).toBe(0x8c8c8c);
  });

  it('reads a #rrggbb color as a number', () => {
    expect(colorNumber('#5b8db8')).toBe(0x5b8db8);
  });
});

describe('wallWidth', () => {
  it("is 5 for a thin wall (or one without a thickness), and the campaign's widths for medium and thick", () => {
    const widths = { medium: 18, thick: 30 };
    expect(wallWidth('THIN', widths)).toBe(5);
    expect(wallWidth(undefined, widths)).toBe(5);
    expect(wallWidth('MEDIUM', widths)).toBe(18);
    expect(wallWidth('THICK', { medium: 18, thick: 44 })).toBe(44);
  });
});
