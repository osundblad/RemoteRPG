import { describe, expect, it } from 'vitest';
import type { Wall } from '../core/models';
import type { Point } from '../core/point';
import { wall } from '../../testing/pixi-board';
import {
  finishedLine,
  lengthOf,
  looseEnds,
  MAX_LINE_POINTS,
  wallsOfLine,
  withoutLoops,
} from './freehand-line';

/** Points 5 apart along the corners given. */
function path(...corners: [number, number][]): Point[] {
  return corners.flatMap(([x, y], i) => {
    if (i === 0) {
      return [{ x, y }];
    }
    const [px, py] = corners[i - 1];
    const steps = Math.max(1, Math.round(Math.hypot(x - px, y - py) / 5));
    return Array.from({ length: steps }, (_, k) => ({
      x: px + ((x - px) * (k + 1)) / steps,
      y: py + ((y - py) * (k + 1)) / steps,
    }));
  });
}

/** Points round a circle, from the angle {@code from} to {@code to} in whole turns. */
function arc(cx: number, cy: number, r: number, from: number, to: number, n = 60): Point[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = 2 * Math.PI * (from + ((to - from) * i) / n);
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
}

const box = (line: readonly Point[]) => ({
  left: Math.min(...line.map((p) => p.x)),
  right: Math.max(...line.map((p) => p.x)),
  top: Math.min(...line.map((p) => p.y)),
  bottom: Math.max(...line.map((p) => p.y)),
});
const isClosed = (line: readonly Point[]) =>
  line.length > 3 && line[0].x === line.at(-1)!.x && line[0].y === line.at(-1)!.y;
const finish = (stroke: readonly Point[]) => finishedLine(stroke, null, null, 2.5);

describe('withoutLoops', () => {
  it('takes the o out of _o_, the line running on through the crossing', () => {
    const line = withoutLoops([
      ...path([0, 100], [300, 100]),
      ...arc(300, 50, 50, 0.25, -0.75),
      ...path([300, 100], [600, 103]),
    ]);
    expect(box(line).top).toBeGreaterThan(98);
    expect(line[0]).toEqual({ x: 0, y: 100 });
    expect(line.at(-1)).toEqual({ x: 600, y: 103 });
    expect(isClosed(line)).toBe(false);
  });

  it('takes away several loops, and one within another', () => {
    const line = withoutLoops([
      ...path([0, 0], [200, 0], [200, 100], [100, 100], [100, -50]), // one
      ...path([100, -50], [400, -50], [400, 50], [350, 50], [350, -100], [500, -100]), // another
    ]);
    expect(box(line)).toEqual({ left: 0, right: 500, top: -100, bottom: 0 });
    expect(lengthOf(line)).toBeCloseTo(100 + 50 + 250 + 50 + 150);
  });

  it('keeps a single o, closed where it crosses and without its short ends', () => {
    const line = withoutLoops(path([200, -20], [200, 200], [0, 200], [0, 0], [230, 0]));
    expect(isClosed(line)).toBe(true);
    expect(box(line)).toEqual({ left: 0, right: 200, top: 0, bottom: 200 });
    expect(lengthOf(line)).toBeCloseTo(800);
  });

  it('keeps a ring whole when its ends twist round each other, or it has a small loop of its own', () => {
    const twisted = withoutLoops([
      { x: 0, y: 0 },
      { x: 20, y: 10 },
      { x: 40, y: 0 },
      { x: 300, y: 0 },
      { x: 300, y: 300 },
      { x: -50, y: 300 },
      { x: -50, y: 8 },
      { x: 10, y: 2 },
      { x: 30, y: 8 },
      { x: 50, y: -10 },
    ]);
    expect(isClosed(twisted)).toBe(true);
    expect(box(twisted)).toMatchObject({ left: -50, right: 300, bottom: 300 });

    const curled = withoutLoops([
      ...path([0, 0], [300, 0], [300, 150], [330, 150], [330, 130], [290, 130]),
      ...path([290, 130], [290, 300], [0, 300], [0, 0]),
    ]);
    expect(isClosed(curled)).toBe(true);
    expect(box(curled)).toEqual({ left: 0, right: 300, top: 0, bottom: 300 });
  });

  it('leaves a line that never crosses itself as it is', () => {
    const line = path([0, 0], [100, 0], [100, 100], [10, 100], [10, 10]);
    expect(withoutLoops(line)).toEqual(line);
  });
});

describe('finishedLine', () => {
  it('makes few points of a long shaky line, near all that was drawn', () => {
    const drawn = Array.from({ length: 1000 }, (_, i) => ({
      x: 2 * i,
      y: 200 * Math.sin(i / 100) + (i % 2),
    }));
    const line = finish(drawn);
    expect(line.length).toBeLessThan(40);
    for (const p of drawn) {
      const off = Math.min(
        ...line.slice(1).map((b, i) => {
          const a = line[i];
          const t = Math.min(1, Math.max(0, (p.x - a.x) / (b.x - a.x)));
          return Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y);
        }),
      );
      expect(off).toBeLessThan(5);
    }
  });

  it('never has more points than a wall may have, however much is drawn', () => {
    const jagged = Array.from({ length: 6000 }, (_, i) => ({
      x: i,
      y: (i % 4 < 2 ? 0 : 40) + i / 9,
    }));
    const line = finish(jagged);
    expect(line.length).toBeLessThanOrEqual(MAX_LINE_POINTS);
    expect(line.at(-1)!.x).toBe(5999);
  });

  it('never crosses itself, whatever was scribbled', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 60; round++) {
      const scribble = path(
        ...Array.from({ length: 12 }, (): [number, number] => [random() * 500, random() * 500]),
      );
      const line = finish(scribble);
      const closed = isClosed(line);
      for (let i = 0; i + 1 < line.length; i++) {
        for (let j = i + 2; j + 1 < line.length; j++) {
          if (!(closed && i === 0 && j === line.length - 2)) {
            expect(cross(line[i], line[i + 1], line[j], line[j + 1])).toBe(false);
          }
        }
      }
    }
  });

  it('ends on a wall’s end exactly, without the hook of going past it and back', () => {
    const stroke = path([0, 0], [205, 4], [209, 9], [198, 8]);
    const end = { point: { x: 200, y: 7 }, along: false, reach: 12 };
    const line = finishedLine(stroke, { point: { x: 1, y: 3 }, along: false, reach: 12 }, end, 2.5);
    expect(line[0]).toEqual({ x: 1, y: 3 });
    expect(line.at(-1)).toEqual({ x: 200, y: 7 });
    expect(box(line).right).toBe(200);
  });

  it('goes half a pixel past a wall it ends along, at either end', () => {
    const line = finishedLine(
      path([10, 50], [190, 50]),
      { point: { x: 0, y: 50 }, along: true, reach: 5 },
      { point: { x: 200, y: 50 }, along: true, reach: 5 },
      2.5,
    );
    expect(line).toEqual([
      { x: -0.5, y: 50 },
      { x: 200.5, y: 50 },
    ]);
  });

  it('is a closed ring when it ends on its own start', () => {
    const start = { x: 300, y: 200 };
    const round = arc(200, 200, 100, 0, 0.98);
    const line = finishedLine(round, null, { point: start, along: false, reach: 12 }, 2.5);
    expect(isClosed(line)).toBe(true);
    expect(box(line).left).toBeCloseTo(100, -1);
  });

  it('is nothing when no more than a press was made', () => {
    expect(finish([{ x: 5, y: 5 }])).toEqual([]);
    const at = { point: { x: 5, y: 5 }, along: false, reach: 12 };
    expect(finishedLine([{ x: 5, y: 5 }], at, at, 2.5)).toEqual([]);
  });
});

describe('wallsOfLine', () => {
  const ring = [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 200, y: 200 },
    { x: 0, y: 200 },
    { x: 0, y: 0 },
  ];

  it('is one wall with its points between its ends, or a straight one', () => {
    expect(wallsOfLine(ring, [])).toEqual([
      { x1: 0, y1: 0, x2: 0, y2: 0, bends: [200, 0, 200, 200, 0, 200] },
    ]);
    expect(wallsOfLine(ring.slice(0, 2), [])).toEqual([{ x1: 0, y1: 0, x2: 200, y2: 0 }]);
  });

  it('leaves a door it runs along open, a ring going on over its start', () => {
    const door = wall({ id: 'd', kind: 'DOOR', x1: 200, y1: 70, x2: 200, y2: 140 });
    expect(wallsOfLine(ring, [door])).toEqual([
      { x1: 200, y1: 140, x2: 200, y2: 70, bends: [200, 200, 0, 200, 0, 0, 200, 0] },
    ]);
  });
});

describe('looseEnds', () => {
  const at = (x1: number, y1: number, x2: number, y2: number, over: Partial<Wall> = {}) =>
    wall({ id: `${x1},${y1},${x2},${y2}`, x1, y1, x2, y2, ...over });

  it('is where a wall ends on no other', () => {
    expect(looseEnds([at(0, 0, 100, 0), at(100, 0, 100, 100), at(50, 0.5, 50, 80)])).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 50, y: 80 },
    ]);
  });

  it('has none of a ring, nor an end on another part of its own wall', () => {
    expect(looseEnds([at(0, 0, 0, 0, { bends: [100, 0, 100, 100] })])).toEqual([]);
    expect(looseEnds([at(0, 0, 50, 0, { bends: [100, 0, 100, 100, 50, 100] })])).toEqual([
      { x: 0, y: 0 },
    ]);
  });
});

/** Whether two lines cross other than at their ends. */
function cross(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const apart = (u: number, v: number) => (u > 1 && v < -1) || (u < -1 && v > 1);
  return apart(side(a, b, c), side(a, b, d)) && apart(side(c, d, a), side(c, d, b));
}
