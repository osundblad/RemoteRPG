import { describe, expect, it } from 'vitest';
import type { Floor } from '../core/models';
import {
  boundsOf,
  closedOutline,
  crossesItself,
  flatOf,
  floorAt,
  inPolygon,
  isFloor,
  pointsOf,
  rectangle,
  signedArea,
  textureMatrix,
  tidied,
  withCorner,
} from './floor-geometry';
import type { Point } from '../core/point';

const pts = (...flat: number[]): Point[] => pointsOf(flat);

/** The corners clicked one after the other: the outline left, or the floor it closed to. */
function drawn(...flat: number[]) {
  let corners: Point[] = [];
  for (const p of pts(...flat)) {
    const next = withCorner(corners, p);
    if (next.closed) {
      return { closed: flatOf(next.closed), corners: next.corners };
    }
    corners = next.corners;
  }
  return { closed: null, corners: flatOf(corners) };
}

describe('an outline drawn corner by corner', () => {
  it('stays open until it meets itself, and a click on the last corner again adds nothing', () => {
    expect(drawn(0, 0, 70, 0, 70, 0, 70, 70)).toEqual({
      closed: null,
      corners: [0, 0, 70, 0, 70, 70],
    });
  });

  it('closes on its first corner', () => {
    expect(drawn(0, 0, 70, 0, 70, 70, 0, 70, 0, 0)).toEqual({
      closed: [0, 0, 70, 0, 70, 70, 0, 70],
      corners: [],
    });
    expect(drawn(0, 0, 70, 0, 70, 70, 0.2, -0.1).closed).toHaveLength(6);
  });

  it('closes on an earlier corner, without the lines that led there', () => {
    expect(drawn(-140, -70, 0, 0, 70, 0, 70, 70, 0, 70, 0, 0).closed).toEqual([
      0, 0, 70, 0, 70, 70, 0, 70,
    ]);
    expect(drawn(-300, 0, -140, -70, 0, 0, 70, 0, 70, 70, 0, 0).closed).toEqual([
      0, 0, 70, 0, 70, 70,
    ]);
  });

  it('closes where the new line meets an earlier one, without what stuck out on either side', () => {
    // Down, right, up, and left across the first line.
    expect(drawn(0, 0, 0, 140, 140, 140, 140, 70, -100, 70).closed).toEqual([
      0, 70, 0, 140, 140, 140, 140, 70,
    ]);
    // Ending on the line itself.
    expect(drawn(0, 0, 0, 140, 140, 140, 140, 70, 0, 70).closed).toEqual([
      0, 70, 0, 140, 140, 140, 140, 70,
    ]);
  });

  it('closes at the first line it meets of several', () => {
    const closed = drawn(0, 0, 0, 200, 50, 200, 50, 20, 100, 20, 100, 100, -50, 100).closed;
    // The line at x = 50 is met before the one at x = 0.
    expect(closed).toEqual([50, 100, 50, 20, 100, 20, 100, 100]);
  });

  it('closes where it passes through a corner', () => {
    expect(drawn(-70, 0, 0, 0, 0, 70, 70, 70, -70, -70).closed).toEqual([0, 0, 0, 70, 70, 70]);
  });

  it('does not close back along its last line, or to something with no room in it', () => {
    expect(drawn(0, 0, 70, 0, 20, 0).closed).toBeNull();
    expect(drawn(0, 0, 70, 0, 140, 0, 0, 0).closed).toBeNull();
  });

  it('is closed on request from three corners on, also where the last line meets it before its first corner', () => {
    expect(closedOutline(pts(0, 0, 70, 0))).toBeNull();
    expect(closedOutline(pts(0, 0, 70, 0, 140, 0))).toBeNull();
    expect(closedOutline(pts(0, 0, 70, 0, 70, 70))).toEqual(pts(0, 0, 70, 0, 70, 70));
    // From the last corner back to (0, 0) crosses the line at x = 100.
    const closed = closedOutline(pts(0, 0, 0, 200, 100, 200, 100, 0, 200, 0, 200, 100))!;
    expect(closed).toEqual(pts(100, 50, 100, 0, 200, 0, 200, 100));
    expect(crossesItself(closed)).toBe(false);
  });

  it('never closes to sides that cross', () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let closings = 0;
    for (let run = 0; run < 300; run++) {
      let corners: Point[] = [];
      for (let i = 0; i < 12; i++) {
        const snap = run % 2 ? 35 : 1;
        const p = {
          x: Math.round((random() * 700) / snap) * snap,
          y: Math.round((random() * 700) / snap) * snap,
        };
        const next = withCorner(corners, p);
        if (next.closed) {
          closings++;
          expect(crossesItself(next.closed)).toBe(false);
          expect(isFloor(next.closed)).toBe(true);
        }
        corners = next.corners;
      }
    }
    expect(closings).toBeGreaterThan(200);
  });
});

describe('polygons', () => {
  it('are tidied of corners twice, on a straight line, and out and back', () => {
    expect(tidied(pts(0, 0, 0, 0, 35, 0, 70, 0, 70, 70, 0, 70))).toEqual(
      pts(0, 0, 70, 0, 70, 70, 0, 70),
    );
    expect(tidied(pts(0, 0, 70, 0, 200, 0, 70, 0, 70, 70))).toEqual(pts(0, 0, 70, 0, 70, 70));
    expect(tidied(pts(0, 0, 70, 0, 140, 0))).toEqual([]);
  });

  it('are floors with three corners or more and some room in them', () => {
    expect(isFloor(pts(0, 0, 70, 0, 70, 70))).toBe(true);
    expect(isFloor(pts(0, 0, 70, 0))).toBe(false);
    expect(isFloor(pts(0, 0, 5, 0, 5, 5))).toBe(false);
    const round = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        x: Math.cos((i * 2 * Math.PI) / n) * 500,
        y: Math.sin((i * 2 * Math.PI) / n) * 500,
      }));
    expect(isFloor(round(200))).toBe(true);
    expect(isFloor(round(201))).toBe(false);
  });

  it('tell what is inside them by the even-odd rule, as the object outlines and templates do', () => {
    const square = pts(0, 0, 10, 0, 10, 10, 0, 10);
    expect(inPolygon(square, { x: 5, y: 5 })).toBe(true);
    expect(inPolygon(square, { x: 15, y: 5 })).toBe(false);
    expect(inPolygon(square, { x: -1, y: -1 })).toBe(false);
    // A star drawn in one stroke: its middle is crossed twice, so it is outside by the even-odd rule.
    const star = pts(50, 0, 79, 90, 2, 35, 98, 35, 21, 90);
    expect(inPolygon(star, { x: 50, y: 10 })).toBe(true);
    expect(inPolygon(star, { x: 50, y: 50 })).toBe(false);
  });

  it('know their area, box, inside and whether their sides cross', () => {
    const bent = pts(0, 0, 100, 0, 100, 20, 20, 20, 20, 100, 0, 100);
    expect(Math.abs(signedArea(bent))).toBe(100 * 20 + 20 * 80);
    expect(boundsOf(bent)).toEqual({ left: 0, top: 0, width: 100, height: 100 });
    expect(inPolygon(bent, { x: 10, y: 90 })).toBe(true);
    expect(inPolygon(bent, { x: 50, y: 50 })).toBe(false);
    expect(crossesItself(bent)).toBe(false);
    expect(crossesItself(pts(0, 0, 70, 70, 70, 0, 0, 60))).toBe(true);
    // Touching in a corner is not crossing.
    expect(crossesItself(pts(0, 0, 70, 0, 70, 70, 140, 70, 140, 140, 70, 140, 70, 70, 0, 70))).toBe(
      false,
    );
  });

  it('make a rectangle of two corners, whichever way, unless it is too small', () => {
    expect(rectangle({ x: 70, y: 70 }, { x: 0, y: 0 })).toEqual(pts(70, 70, 0, 70, 0, 0, 70, 0));
    expect(rectangle({ x: 0, y: 0 }, { x: 70, y: 0 })).toBeNull();
  });
});

describe('floors', () => {
  const floor = (id: string, points: number[]): Floor => ({
    id,
    name: id,
    points,
    imageId: 'i',
    tileSquares: 2,
    rotation: 0,
    offsetX: 0,
    offsetY: 0,
    softEdge: 0,
    opacity: 1,
    stackOrder: 1,
  });

  it('are found at a point, the uppermost first', () => {
    const under = floor('under', [0, 0, 140, 0, 140, 140, 0, 140]);
    const over = floor('over', [70, 0, 140, 0, 140, 140]);
    expect(floorAt([under, over], { x: 130, y: 30 })?.id).toBe('over');
    expect(floorAt([under, over], { x: 20, y: 100 })?.id).toBe('under');
    expect(floorAt([under, over], { x: 200, y: 0 })).toBeNull();
  });

  /** Where a texture pixel lies on the board, by its matrix. */
  const onBoard = (m: ReturnType<typeof textureMatrix>, x: number, y: number) => ({
    x: m.a * x + m.c * y + m.tx,
    y: m.b * x + m.d * y + m.ty,
  });

  it('have their texture at its own size, whatever theirs', () => {
    for (const points of [
      [0, 0, 70, 0, 70, 70],
      [0, 0, 7000, 0, 7000, 7000],
    ]) {
      // 2 squares (140 pixels) across for a picture 280 wide, and half as high.
      const m = textureMatrix({ ...floor('f', points) }, 280, 140);
      expect(onBoard(m, 280, 140)).toEqual({ x: 140, y: 70 });
    }
  });

  it('have it turned and shifted', () => {
    const m = textureMatrix(
      { ...floor('f', [10, 5, 70, 0, 70, 70]), rotation: 90, offsetX: 10, offsetY: 5 },
      280,
      140,
    );
    const start = onBoard(m, 0, 0);
    expect(start.x).toBeCloseTo(10);
    expect(start.y).toBeCloseTo(5);
    const across = onBoard(m, 280, 0);
    expect(across.x).toBeCloseTo(10);
    expect(across.y).toBeCloseTo(145);
  });

  it('continue each other: a texture starts a whole number of repeats apart on any floor, near it', () => {
    for (const rotation of [0, 37, 90, 200]) {
      const near = textureMatrix({ ...floor('f', [0, 0]), rotation, offsetX: 3 }, 280, 140);
      const far = textureMatrix({ ...floor('f', [5003, -7001]), rotation, offsetX: 3 }, 280, 140);
      // The step from one to the other, along the texture's own axes, in repeats (140 and 70 board pixels).
      const dx = far.tx - near.tx;
      const dy = far.ty - near.ty;
      const r = (rotation * Math.PI) / 180;
      const across = (dx * Math.cos(r) + dy * Math.sin(r)) / 140;
      const down = (dy * Math.cos(r) - dx * Math.sin(r)) / 70;
      expect(across).toBeCloseTo(Math.round(across), 6);
      expect(down).toBeCloseTo(Math.round(down), 6);
      expect(Math.hypot(far.tx - 5003, far.ty + 7001)).toBeLessThan(160);
    }
  });
});
