import type { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  colorNumber,
  contrastTone,
  dashedLine,
  doorRectangle,
  openingInsets,
  wallChains,
  wallPath,
  wallStrokeEnds,
  wallWidth,
  windowThickness,
} from './wall-shapes';
import { wall } from '../../../testing/pixi-board';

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

describe('wall ends', () => {
  it('draws butt and square ends with sharp corners, round ones (and walls without ends) with round corners', () => {
    expect(wallStrokeEnds('BUTT')).toEqual({ cap: 'butt', join: 'miter' });
    expect(wallStrokeEnds('SQUARE')).toEqual({ cap: 'square', join: 'miter' });
    expect(wallStrokeEnds('ROUND')).toEqual({ cap: 'round', join: 'round' });
    expect(wallStrokeEnds(undefined)).toEqual({ cap: 'round', join: 'round' });
  });

  it('trims a door short only where no wall with flat ends meets it', () => {
    const door = wall({ id: 'd', x1: 0, y1: 0, x2: 140, y2: 0, kind: 'DOOR' });
    const at = (
      x: number,
      y: number,
      cap: 'BUTT' | 'ROUND' | 'SQUARE',
      kind: 'WALL' | 'DOOR' = 'WALL',
    ) => wall({ id: `${x}`, x1: x, y1: y, x2: x - 70, y2: y, cap, kind });
    expect(openingInsets(door, [])).toEqual([6, 6]);
    // A wall from (280, 0) back to (210, 0) does not reach the door's second end.
    expect(openingInsets(door, [at(0, 0, 'BUTT'), at(280, 0, 'SQUARE')])).toEqual([0, 6]);
    // Its second end (140, 0) met by a wall's second end, within the 2 pixels the server cuts walls to.
    expect(
      openingInsets(door, [wall({ id: 'w', x1: 210, y1: 0, x2: 141.5, y2: 0, cap: 'SQUARE' })]),
    ).toEqual([6, 0]);
    expect(openingInsets(door, [at(0, 0, 'ROUND'), at(0, 0, 'BUTT', 'DOOR')])).toEqual([6, 6]);
    expect(openingInsets(door, [at(0, 0, 'BUTT'), at(0, 3, 'BUTT')])).toEqual([0, 6]);
    expect(openingInsets(door, [at(0, 3, 'BUTT')])).toEqual([6, 6]);
  });

  it('trims each end of a door as much as asked', () => {
    expect(doorRectangle(0, 0, 100, 0, 16, [0, 10])).toEqual([0, 8, 90, 8, 90, -8, 0, -8]);
    expect(doorRectangle(0, 0, 100, 0, 16, 0)).toEqual([0, 8, 100, 8, 100, -8, 0, -8]);
  });
});

describe('wallChains', () => {
  it('joins walls meeting two by two into runs, from end to end, a closed room ending where it starts', () => {
    expect(
      wallChains([
        [0, 0, 70, 0],
        [140, 0, 70, 0],
        [140, 0, 140, 70],
      ]),
    ).toEqual([[0, 0, 70, 0, 140, 0, 140, 70]]);
    expect(
      wallChains([
        [0, 0, 70, 0],
        [70, 0, 70, 70],
        [70, 70, 0, 70],
        [0, 70, 0, 0],
      ]),
    ).toEqual([[0, 0, 70, 0, 70, 70, 0, 70, 0, 0]]);
  });

  it('ends runs where three walls meet, and keeps walls apart that do not meet', () => {
    const runs = wallChains([
      [0, 0, 70, 0],
      [70, 0, 140, 0],
      [70, 0, 70, 70],
      [300, 300, 370, 300],
    ]);
    // Whichever way each run is drawn.
    const either = (run: number[]) => {
      const back = run.flatMap((_, k) => (k % 2 === 0 ? run.slice(-k - 2, run.length - k) : []));
      return [run.join(), back.join()].sort()[0];
    };
    expect(runs.map(either).sort()).toEqual(
      [
        [0, 0, 70, 0],
        [70, 0, 140, 0],
        [70, 0, 70, 70],
        [300, 300, 370, 300],
      ]
        .map(either)
        .sort(),
    );
  });
});

describe('wallPath', () => {
  /** A stand-in for Pixi's Graphics that records the path drawn. */
  function path() {
    const calls: string[] = [];
    const g = {
      moveTo: (x: number, y: number) => (calls.push(`M${x},${y}`), g),
      lineTo: (x: number, y: number) => (calls.push(`L${x},${y}`), g),
      closePath: () => (calls.push('Z'), g),
    };
    return { g: g as unknown as Graphics, calls };
  }

  it('draws a run as one line, closing a room so its first corner is joined like the rest', () => {
    const open = path();
    wallPath(open.g, [0, 0, 70, 0, 70, 70]);
    expect(open.calls).toEqual(['M0,0', 'L70,0', 'L70,70']);

    const room = path();
    wallPath(room.g, [0, 0, 70, 0, 70, 70, 0, 70, 0, 0]);
    expect(room.calls).toEqual(['M0,0', 'L70,0', 'L70,70', 'L0,70', 'Z']);

    // A wall there and back is not a room.
    const back = path();
    wallPath(back.g, [0, 0, 70, 0, 0, 0]);
    expect(back.calls).toEqual(['M0,0', 'L70,0', 'L0,0']);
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
