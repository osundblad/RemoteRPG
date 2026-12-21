import { describe, expect, it } from 'vitest';
import {
  circleSegments,
  ellipseSegments,
  rectangleSegments,
  cutPolyline,
  distanceToPolyline,
  distanceToSegment,
  initials,
  insideObject,
  mergeSpans,
  objectBounds,
  parseColor,
  nextRotationStep,
  segmentSpan,
  snapObjectCenter,
  snapToHalfSquares,
  snapToSquareCenters,
  stretchUnder,
  turnedAround,
  offsetTo,
  pointSegments,
  turnedPoints,
  tokenDrop,
  tokenSnapOf,
  wallAroundOpenings,
  wallPieceAt,
  wallSpans,
  wallSteps,
} from './geometry';
import { hexAt, hexCenter, nearestHexCorner } from '../core/hexes';

describe('turnedPoints', () => {
  it('turns drawings a quarter clockwise around their middle on the grid, and back exactly', () => {
    const lines = [[0, 0, 140, 0, 140, 70]];
    expect(turnedPoints(lines, 90, 35)).toEqual([[105, -35, 105, 105, 35, 105]]);
    expect(turnedPoints(turnedPoints(lines, 90, 35), -90, 35)).toEqual(lines);
    expect(turnedPoints([], 90, 35)).toEqual([]);
  });

  it('gives a drawing its points as segments, a dot as one of no length', () => {
    expect(pointSegments([0, 0, 10, 0, 10, 10])).toEqual([
      { x1: 0, y1: 0, x2: 10, y2: 0 },
      { x1: 10, y1: 0, x2: 10, y2: 10 },
      { x1: 10, y1: 10, x2: 10, y2: 10 },
    ]);
    expect(pointSegments([5, 5])).toEqual([{ x1: 5, y1: 5, x2: 5, y2: 5 }]);
  });
});

describe('offsetTo', () => {
  it('moves walls so their middle lands at a point, by whole half squares; nothing for no walls', () => {
    const walls = [{ x1: 0, y1: 0, x2: 140, y2: 70 }];
    // The middle (70, 35) to (400, 310): 330 and 275, as whole half squares 315 and 280.
    expect(offsetTo(walls, { x: 400, y: 310 }, 35)).toEqual({ dx: 315, dy: 280 });
    expect(offsetTo(walls, { x: 70, y: 35 }, 35)).toEqual({ dx: 0, dy: 0 });
    expect(offsetTo([], { x: 400, y: 310 }, 35)).toEqual({ dx: 0, dy: 0 });
  });
});

describe('turnedAround', () => {
  const walls = [
    { id: 'a', x1: 0, y1: 0, x2: 140, y2: 0 },
    { id: 'b', x1: 140, y1: 0, x2: 140, y2: 70 },
  ];

  it('turns walls a quarter clockwise around their middle on the half-square grid, keeping them on it', () => {
    // The box is 0..140 by 0..70: its middle (70, 35) is on the grid.
    expect(turnedAround(walls, 90, 35)).toEqual([
      { id: 'a', x1: 105, y1: -35, x2: 105, y2: 105 },
      { id: 'b', x1: 105, y1: 105, x2: 35, y2: 105 },
    ]);
    // Back again, exactly.
    expect(turnedAround(turnedAround(walls, 90, 35), -90, 35)).toEqual(walls);
  });

  it("puts the middle on the grid, so walls on it stay on it when the box's middle is off it", () => {
    // 0..70 by 0..35: the middle (35, 17.5) goes to (35, 35) (or 0), a corner of the grid.
    const turned = turnedAround([{ id: 'a', x1: 0, y1: 0, x2: 70, y2: 35 }], 90, 35);
    for (const v of [turned[0].x1, turned[0].y1, turned[0].x2, turned[0].y2]) {
      expect(v % 35).toBe(0);
    }
  });

  it('turns by any angle, keeping the ends to two decimals; nothing for no walls', () => {
    const [a] = turnedAround([{ id: 'a', x1: 0, y1: 0, x2: 140, y2: 0 }], 15, 35);
    expect(Math.hypot(a.x2 - a.x1, a.y2 - a.y1)).toBeCloseTo(140, 1);
    expect([a.x1, a.y1, a.x2, a.y2].every((v) => Number.isInteger(Math.round(v * 100)))).toBe(true);
    expect(Math.atan2(a.y2 - a.y1, a.x2 - a.x1) * (180 / Math.PI)).toBeCloseTo(15, 1);
    expect(turnedAround([], 90, 35)).toEqual([]);
  });
});

describe('walls around openings', () => {
  const wall = { x1: 0, y1: 0, x2: 280, y2: 0 };

  it('finds the stretch of a wall a door lies along, as the server does, and none for a door across it', () => {
    expect(stretchUnder(wall, { x1: 70, y1: 0, x2: 140, y2: 0 })).toEqual([0.25, 0.5]);
    // Backwards, and within 2 pixels of the line.
    expect(stretchUnder(wall, { x1: 140, y1: 1.5, x2: 70, y2: -1.5 })).toEqual([0.25, 0.5]);
    // Off the line, across it, or past its end.
    expect(stretchUnder(wall, { x1: 70, y1: 3, x2: 140, y2: 3 })).toBeNull();
    expect(stretchUnder(wall, { x1: 70, y1: -35, x2: 70, y2: 35 })).toBeNull();
    expect(stretchUnder(wall, { x1: 300, y1: 0, x2: 370, y2: 0 })).toBeNull();
    // Partly past its end: the part along it.
    expect(stretchUnder(wall, { x1: 245, y1: 0, x2: 315, y2: 0 })).toEqual([0.875, 1]);
    expect(
      stretchUnder({ x1: 5, y1: 5, x2: 5, y2: 5 }, { x1: 0, y1: 0, x2: 70, y2: 0 }),
    ).toBeNull();
  });

  it('leaves the doors along a wall open, and the wall whole where none is', () => {
    expect(wallAroundOpenings(wall, [{ x1: 70, y1: 0, x2: 140, y2: 0 }])).toEqual([
      { x1: 0, y1: 0, x2: 70, y2: 0 },
      { x1: 140, y1: 0, x2: 280, y2: 0 },
    ]);
    // Overlapping doors as one gap; one at the end leaves no piece past it.
    expect(
      wallAroundOpenings(wall, [
        { x1: 70, y1: 0, x2: 140, y2: 0 },
        { x1: 105, y1: 0, x2: 175, y2: 0 },
        { x1: 245, y1: 0, x2: 280, y2: 0 },
      ]),
    ).toEqual([
      { x1: 0, y1: 0, x2: 70, y2: 0 },
      { x1: 175, y1: 0, x2: 245, y2: 0 },
    ]);
    // A door all along it: no wall at all; none along it: the very same wall.
    expect(wallAroundOpenings(wall, [{ x1: -10, y1: 0, x2: 290, y2: 0 }])).toEqual([]);
    const across = [{ x1: 70, y1: -35, x2: 70, y2: 35 }];
    expect(wallAroundOpenings(wall, across)[0]).toBe(wall);
  });

  it("keeps the wall's own ends exactly on its pieces, so they still meet the walls they met", () => {
    const odd = { x1: 0.1, y1: 0.7, x2: 0.3, y2: 280.9 };
    const pieces = wallAroundOpenings(odd, [{ x1: 0.2, y1: 100, x2: 0.2, y2: 150 }]);
    expect(pieces).toHaveLength(2);
    expect([pieces[0].x1, pieces[0].y1]).toEqual([0.1, 0.7]);
    expect([pieces[1].x2, pieces[1].y2]).toEqual([0.3, 280.9]);
  });
});

describe('geometry', () => {
  describe('wallSpans', () => {
    const wall = { x1: 0, y1: 0, x2: 100, y2: 0 };
    const spans = (path: number[], reach = 10, of = wall) =>
      wallSpans(of, path, reach).map((span) => span.map((t) => +t.toFixed(6)));

    it('are what the eraser reached of the wall', () => {
      expect(spans([50, 0])).toEqual([[0.4, 0.6]]);
      expect(spans([50, -40, 50, 40])).toEqual([[0.4, 0.6]]);
      expect(spans([20, 5, 60, 5])).toEqual([[0.113397, 0.686603]]);
      expect(spans([-20, 0, 120, 0])).toEqual([[0, 1]]);
    });

    it('are apart where the eraser left the wall between, and one where it passed twice', () => {
      expect(spans([20, -40, 20, 40, 80, 40, 80, -40])).toEqual([
        [0.1, 0.3],
        [0.7, 0.9],
      ]);
      expect(spans([20, -40, 20, 40, 30, 40, 30, -40])).toEqual([[0.1, 0.4]]);
    });

    it('are none where it only passed by, or just touched it', () => {
      expect(spans([0, 30, 100, 30])).toEqual([]);
      expect(spans([50, 10])).toEqual([]);
    });

    it('follow a slanting wall, and take a wall shorter than the eraser whole', () => {
      const slanting = { x1: 0, y1: 0, x2: 60, y2: 80 };
      expect(spans([30, 40], 10, slanting)).toEqual([[0.4, 0.6]]);
      expect(spans([2, 0], 10, { x1: 0, y1: 0, x2: 4, y2: 0 })).toEqual([[0, 1]]);
    });
  });

  describe('wallSteps', () => {
    const wall = { x1: 0, y1: 0, x2: 280, y2: 0 };
    /** Where the steps passed begin and end, in board pixels along the axis the wall runs along. */
    const steps = (path: number[], of = wall) => {
      const span = wallSteps(of, path, 8, 35);
      const s = span && segmentSpan(of, span);
      return s && [s.x1, s.y1, s.x2, s.y2].map((v) => +v.toFixed(6));
    };

    it('are the half squares the pointer passed', () => {
      expect(steps([40, 0, 100, 0])).toEqual([35, 0, 105, 0]);
      expect(steps([50, -20, 50, 20])).toEqual([35, 0, 70, 0]);
      expect(steps([100, 0, 40, 0])).toEqual([35, 0, 105, 0]);
    });

    it('do not take in the next half square for the width of the eraser', () => {
      expect(steps([40, 0, 69, 0])).toEqual([35, 0, 70, 0]);
      expect(steps([35, 0, 70, 0])).toEqual([35, 0, 70, 0]);
    });

    it('begin where the pointer came within reach, and are none beyond it', () => {
      expect(steps([50, 8, 120, 218])).toEqual([35, 0, 70, 0]);
      expect(steps([0, 9, 280, 9])).toBeNull();
    });

    it('are one right at an end of the wall', () => {
      expect(steps([0, 0, 0, 0])).toEqual([0, 0, 35, 0]);
      expect(steps([280, 0, 280, 0])).toEqual([245, 0, 280, 0]);
      expect(steps([284, -5, 284, 5])).toEqual([245, 0, 280, 0]);
      expect(steps([280, 0, 280, 0], { x1: 280, y1: 0, x2: 0, y2: 0 })).toEqual([280, 0, 245, 0]);
    });

    it('end where a wall off the grid ends', () => {
      const off = { x1: 10, y1: 0, x2: 100, y2: 0 };
      expect(steps([20, 0, 25, 0], off)).toEqual([10, 0, 35, 0]);
      expect(steps([90, 0, 95, 0], off)).toEqual([70, 0, 100, 0]);
      expect(steps([20, 0, 20, 0], { x1: 15, y1: 0, x2: 25, y2: 0 })).toEqual([15, 0, 25, 0]);
    });

    it('go by the longer axis of the wall', () => {
      expect(steps([0, 50, 0, 60], { x1: 0, y1: 0, x2: 0, y2: 280 })).toEqual([0, 35, 0, 70]);
      expect(steps([50, 50, 60, 60], { x1: 0, y1: 0, x2: 140, y2: 140 })).toEqual([35, 35, 70, 70]);
    });

    it('take a wall without a length whole', () => {
      expect(wallSteps({ x1: 5, y1: 5, x2: 5, y2: 5 }, [0, 0, 10, 10], 8, 35)).toEqual([0, 1]);
    });
  });

  it('makes one span of those that overlap or meet', () => {
    expect(
      mergeSpans([
        [0.5, 0.6],
        [0.1, 0.2],
        [0.2, 0.3],
        [0.15, 0.18],
      ]),
    ).toEqual([
      [0.1, 0.3],
      [0.5, 0.6],
    ]);
    expect(mergeSpans([])).toEqual([]);
  });

  // The cases are those of the server's StrokePieces, which this mirrors.
  describe('cutPolyline', () => {
    const line = [0, 0, 100, 0];

    function expectKept(points: number[], path: number[], reach: number, ...kept: number[][]) {
      const cut = cutPolyline(points, path, reach);
      expect(cut?.kept.map((piece) => piece.map((v) => +v.toFixed(6)))).toEqual(kept);
    }

    it('leaves both sides of a click in the middle, and tells what goes', () => {
      expectKept(line, [50, 0], 10, [0, 0, 40, 0], [60, 0, 100, 0]);
      expectKept(line, [50, 6], 10, [0, 0, 42, 0], [58, 0, 100, 0]);
      expect(cutPolyline(line, [50, 0], 10)?.removed).toEqual([[40, 0, 60, 0]]);
    });

    it('shortens a line clicked at an end', () => {
      expectKept(line, [0, 0], 10, [10, 0, 100, 0]);
      expectKept(line, [100, 0], 10, [0, 0, 90, 0]);
    });

    it('takes what is within reach whole', () => {
      expectKept(line, [50, 0], 60);
      expectKept(line, [0, 0, 100, 0], 5);
    });

    it('leaves alone what it does not touch', () => {
      expect(cutPolyline(line, [50, 11], 10)).toBeNull();
      expect(cutPolyline(line, [50, 10], 10)).toBeNull(); // only grazed
      expect(cutPolyline(line, [115, 0], 10)).toBeNull();
      // Within the box around the path, but not near the path
      expect(cutPolyline([90, 0, 100, 10], [0, 0, 100, 100], 5)).toBeNull();
      expect(cutPolyline([], [0, 0], 10)).toBeNull();
    });

    it('takes a dot whole', () => {
      expect(cutPolyline([50, 50], [57, 50], 10)).toEqual({ kept: [], removed: [[50, 50]] });
      expectKept([50, 50], [0, 45, 100, 45], 10);
      expect(cutPolyline([50, 50], [61, 50], 10)).toBeNull();
      expectKept([50, 50, 50, 50], [57, 50], 10);
    });

    it('cuts between the points of a fast sweep', () => {
      expectKept(line, [50, -200, 50, 200], 10, [0, 0, 40, 0], [60, 0, 100, 0]);
      const half = +(10 * Math.SQRT2).toFixed(6);
      expectKept(line, [-50, -100, 150, 100], 10, [0, 0, 50 - half, 0], [50 + half, 0, 100, 0]);
    });

    it('cuts one segment in several places', () => {
      expectKept(
        line,
        [20, -50, 20, 50, 80, 50, 80, -50],
        5,
        [0, 0, 15, 0],
        [25, 0, 75, 0],
        [85, 0, 100, 0],
      );
    });

    it('keeps the corners outside the cut', () => {
      const bent = [0, 0, 100, 0, 100, 100];
      expectKept(bent, [50, 0], 10, [0, 0, 40, 0], [60, 0, 100, 0, 100, 100]);
      expectKept(bent, [100, 0], 10, [0, 0, 90, 0], [100, 10, 100, 100]);
    });

    it('does not break a line at points drawn twice', () => {
      expectKept(
        [0, 0, 20, 0, 20, 0, 100, 0],
        [60, 0],
        10,
        [0, 0, 20, 0, 20, 0, 50, 0],
        [70, 0, 100, 0],
      );
    });

    it('takes crumbs too', () => {
      expectKept(line, [10.5, 0], 10, [20.5, 0, 100, 0]);
      expectKept(line, [11, 0], 10, [0, 0, 1, 0], [21, 0, 100, 0]);
    });
  });

  describe('ellipseSegments', () => {
    it('is a closed ring of segments on the ellipse, as many as for its perimeter', () => {
      const ring = ellipseSegments(100, 200, 280, 70, 35);
      expect(ring.length % 4).toBe(0);
      expect(ring.length).toBeGreaterThan(16);
      ring.forEach((s, i) => {
        expect(((s.x1 - 100) / 280) ** 2 + ((s.y1 - 200) / 70) ** 2).toBeCloseTo(1);
        const next = ring[(i + 1) % ring.length];
        expect([s.x2, s.y2]).toEqual([next.x1, next.y1]);
      });
      expect(ring[0].x1).toBeCloseTo(380);
    });

    it('is none when flat', () => {
      expect(ellipseSegments(0, 0, 100, 0.5, 35)).toEqual([]);
      expect(ellipseSegments(0, 0, 0, 100, 35)).toEqual([]);
    });
  });

  describe('rectangleSegments', () => {
    it('is the four sides, clockwise from the top left, whichever corners are given', () => {
      expect(rectangleSegments({ x: 140, y: 70 }, { x: 0, y: 0 }, 10)).toEqual([
        { x1: 0, y1: 0, x2: 140, y2: 0 },
        { x1: 140, y1: 0, x2: 140, y2: 70 },
        { x1: 140, y1: 70, x2: 0, y2: 70 },
        { x1: 0, y1: 70, x2: 0, y2: 0 },
      ]);
    });

    it('is none when narrower than the least side', () => {
      expect(rectangleSegments({ x: 0, y: 0 }, { x: 140, y: 9 }, 10)).toEqual([]);
    });
  });

  describe('circleSegments', () => {
    it('is a closed ring of segments on the circle', () => {
      const ring = circleSegments(100, 200, 140, 35);
      expect(ring.length % 4).toBe(0);
      ring.forEach((s, i) => {
        expect(Math.hypot(s.x1 - 100, s.y1 - 200)).toBeCloseTo(140);
        expect(Math.hypot(s.x2 - 100, s.y2 - 200)).toBeCloseTo(140);
        const next = ring[(i + 1) % ring.length];
        expect([next.x1, next.y1]).toEqual([s.x2, s.y2]);
      });
      expect([ring[0].x1, ring[0].y1]).toEqual([240, 200]);
    });

    it('scales the number of segments with the size, within limits', () => {
      expect(circleSegments(0, 0, 10, 35)).toHaveLength(16);
      expect(circleSegments(0, 0, 210, 35)).toHaveLength(36);
      expect(circleSegments(0, 0, 5000, 35)).toHaveLength(64);
    });
  });

  describe('wallPieceAt', () => {
    const wall = { x1: 0, y1: 0, x2: 400, y2: 0 };
    const vertical = (x: number, y1 = -50, y2 = 50) => ({ x1: x, y1, x2: x, y2 });

    it('is the whole wall when nothing crosses it', () => {
      expect(wallPieceAt(wall, [], 120, 3)).toEqual(wall);
      expect(wallPieceAt(wall, [{ x1: 0, y1: 50, x2: 400, y2: 50 }], 120, 0)).toEqual(wall);
      expect(wallPieceAt(wall, [vertical(100, 10, 80)], 120, 0)).toEqual(wall);
    });

    it('is the stretch between the crossings around the point', () => {
      const crossings = [vertical(100), vertical(300)];
      expect(wallPieceAt(wall, crossings, 50, 0)).toEqual({ x1: 0, y1: 0, x2: 100, y2: 0 });
      expect(wallPieceAt(wall, crossings, 200, 5)).toEqual({ x1: 100, y1: 0, x2: 300, y2: 0 });
      expect(wallPieceAt(wall, crossings, 500, 0)).toEqual({ x1: 300, y1: 0, x2: 400, y2: 0 });
    });

    it('is cut by a wall ending on it and by a door lying on it, but not at its own corner', () => {
      expect(wallPieceAt(wall, [vertical(200, 0, 90)], 150, 0)).toEqual({
        x1: 0,
        y1: 0,
        x2: 200,
        y2: 0,
      });
      expect(wallPieceAt(wall, [vertical(400, 0, 90)], 150, 0)).toEqual(wall);
      const door = { x1: 180, y1: 0, x2: 220, y2: 0 };
      const underDoor = wallPieceAt(wall, [door], 200, 0);
      expect(underDoor.x1).toBeCloseTo(180);
      expect(underDoor.x2).toBeCloseTo(220);
    });
  });

  it('snaps to the nearest half square, also left of and above the origin', () => {
    expect(snapToHalfSquares(50, 20, 70)).toEqual({ x: 35, y: 35 });
    expect(snapToHalfSquares(60, 110, 70)).toEqual({ x: 70, y: 105 });
    expect(snapToHalfSquares(-20, -60, 70)).toEqual({ x: -35, y: -70 });
  });

  it('snaps to the middle of the square a point lies in, also left of and above the origin', () => {
    expect(snapToSquareCenters(0, 69.9, 70)).toEqual({ x: 35, y: 35 });
    expect(snapToSquareCenters(70, 139, 70)).toEqual({ x: 105, y: 105 });
    expect(snapToSquareCenters(-1, -71, 70)).toEqual({ x: -35, y: -105 });
  });

  it('drops a token where the token snap lets it, Alt snapping to half squares only when tokens go anywhere', () => {
    expect(tokenDrop(50, 20, 'FREE', false, 70)).toEqual({ x: 50, y: 20 });
    expect(tokenDrop(50, 20, 'FREE', true, 70)).toEqual({ x: 35, y: 35 });
    expect(tokenDrop(50, 20, 'HALF', false, 70)).toEqual({ x: 35, y: 35 });
    expect(tokenDrop(50, 20, 'GRID', false, 70)).toEqual({ x: 35, y: 35 });
    expect(tokenDrop(80, 100, 'HALF', true, 70)).toEqual({ x: 70, y: 105 });
    expect(tokenDrop(80, 100, 'GRID', true, 70)).toEqual({ x: 105, y: 105 });
  });

  it('drops a token on hexes in the middle of a hex or where three meet, Half and Alt as Grid', () => {
    const middle = hexCenter('HEX_FLAT', hexAt('HEX_FLAT', 150, 160));
    const corner = nearestHexCorner('HEX_FLAT', 150, 160);
    expect(tokenDrop(150, 160, 'FREE', false, 70, 1, 'HEX_FLAT')).toEqual({ x: 150, y: 160 });
    expect(tokenDrop(150, 160, 'FREE', true, 70, 1, 'HEX_FLAT')).toEqual(middle);
    expect(tokenDrop(150, 160, 'HALF', false, 70, 1, 'HEX_FLAT')).toEqual(middle);
    expect(tokenDrop(150, 160, 'GRID', false, 70, 3, 'HEX_FLAT')).toEqual(middle);
    expect(tokenDrop(150, 160, 'GRID', false, 70, 2, 'HEX_FLAT')).toEqual(corner);
  });

  it('drops a token an even number of squares across on the nearest grid corner, so it covers whole squares', () => {
    expect(tokenDrop(100, 30, 'GRID', false, 70, 2)).toEqual({ x: 70, y: 0 });
    expect(tokenDrop(110, 120, 'GRID', false, 70, 4)).toEqual({ x: 140, y: 140 });
    expect(tokenDrop(100, 30, 'GRID', false, 70, 3)).toEqual({ x: 105, y: 35 });
    expect(tokenDrop(100, 30, 'GRID', false, 70, 0.5)).toEqual({ x: 105, y: 35 });
    // Half grid and anywhere are the same whatever the size.
    expect(tokenDrop(50, 20, 'HALF', false, 70, 2)).toEqual({ x: 35, y: 35 });
    expect(tokenDrop(50, 20, 'FREE', false, 70, 4)).toEqual({ x: 50, y: 20 });
  });

  it("puts tokens down by the map's own placement, else by the campaign's from before, else anywhere", () => {
    expect(tokenSnapOf({ tokenSnap: 'HALF' }, { tokenSnap: 'GRID' })).toBe('HALF');
    expect(tokenSnapOf({ tokenSnap: 'FREE' }, { tokenSnap: 'GRID' })).toBe('FREE');
    expect(tokenSnapOf({ tokenSnap: null }, { tokenSnap: 'GRID' })).toBe('GRID');
    expect(tokenSnapOf({}, { tokenSnap: 'GRID' })).toBe('GRID');
    expect(tokenSnapOf(null, undefined)).toBe('FREE');
  });

  it('turns to the next whole step, from an odd angle or from a step', () => {
    expect(nextRotationStep(12, 1, 15)).toBe(15);
    expect(nextRotationStep(15, 1, 15)).toBe(30);
    expect(nextRotationStep(12, -1, 15)).toBe(0);
    expect(nextRotationStep(15, -1, 15)).toBe(0);
    expect(nextRotationStep(0, -1, 15)).toBe(-15);
    expect(nextRotationStep(359.5, 1, 15)).toBe(360);
    expect(nextRotationStep(29.999999, 1, 15)).toBe(45);
  });

  it('snaps the edges of an upright or quarter-turned object to grid lines or halfway between them', () => {
    // 2 by 1: the edges go on the nearest half-square lines, here a grid line on the left and the middle of a row
    // at the top.
    expect(snapObjectCenter(130, 120, 2, 1, 0, 70)).toEqual({ x: 140, y: 105 });
    expect(snapObjectCenter(160, 140, 2, 1, 0, 70)).toEqual({ x: 175, y: 140 });
    // Turned a quarter, it is 1 wide and 2 high.
    expect(snapObjectCenter(160, 140, 2, 1, 90, 70)).toEqual({ x: 175, y: 140 });
    expect(snapObjectCenter(160, 140, 2, 1, 270, 70)).toEqual({ x: 175, y: 140 });
    expect(snapObjectCenter(160, 140, 2, 1, 180, 70)).toEqual({ x: 175, y: 140 });
    // Half a square wide: its left edge goes on a half-square line.
    expect(snapObjectCenter(80, 80, 0.5, 0.5, 0, 70)).toEqual({ x: 87.5, y: 87.5 });
  });

  it('snaps the center of an object turned at an angle to half squares', () => {
    expect(snapObjectCenter(50, 20, 2, 1, 45, 70)).toEqual({ x: 35, y: 35 });
  });

  it('measures the distance to a segment, including past its ends', () => {
    expect(distanceToSegment(5, 3, 0, 0, 10, 0)).toBe(3);
    expect(distanceToSegment(13, 4, 0, 0, 10, 0)).toBe(5);
  });

  it('measures the distance to a polyline and to a single dot', () => {
    expect(distanceToPolyline(5, 5, [0, 0, 10, 0, 10, 10])).toBe(5);
    expect(distanceToPolyline(3, 4, [0, 0])).toBe(5);
    expect(distanceToPolyline(0, 0, [])).toBe(Infinity);
  });

  it('parses colors with and without alpha', () => {
    expect(parseColor('#ff0000')).toEqual({ color: 0xff0000, alpha: 1 });
    expect(parseColor('#00ff0080').alpha).toBeCloseTo(0.5, 1);
    expect(parseColor('nonsense')).toEqual({ color: 0xffffff, alpha: 1 });
  });

  it('builds initials', () => {
    expect(initials('Goblin')).toBe('GO');
    expect(initials('Sir Lancelot')).toBe('SL');
    expect(initials('  ')).toBe('?');
  });

  describe('insideObject', () => {
    const square = 70;
    // A 4 by 2 squares house centered on (700, 350): 280 by 140 pixels.
    const house = { x: 700, y: 350, width: 4, height: 2, rotation: 0, round: false };

    it('is the rectangle, edges included, when not turned', () => {
      expect(insideObject(house, 700, 350, square)).toBe(true);
      expect(insideObject(house, 700 + 140, 350 + 70, square)).toBe(true);
      expect(insideObject(house, 700 + 141, 350, square)).toBe(false);
      expect(insideObject(house, 700, 350 + 71, square)).toBe(false);
    });

    it('turns with the object', () => {
      const turned = { ...house, rotation: 90 };
      expect(insideObject(turned, 700, 350 + 130, square)).toBe(true);
      expect(insideObject(turned, 700 + 130, 350, square)).toBe(false);
      expect(insideObject({ ...house, rotation: 270 }, 700, 350 - 130, square)).toBe(true);
    });

    it('turns by any angle', () => {
      const turned = { ...house, rotation: 45 };
      // 100 pixels along the long side, turned 45 degrees clockwise (y grows downwards).
      const along = 100 / Math.SQRT2;
      expect(insideObject(turned, 700 + along, 350 + along, square)).toBe(true);
      expect(insideObject(turned, 700 + along, 350 - along, square)).toBe(false);
      // A corner of the unturned house is outside the turned one.
      expect(insideObject(turned, 700 + 135, 350 + 65, square)).toBe(false);
    });

    it('is the disc of a round object, whatever its height and rotation', () => {
      const tree = { x: 0, y: 0, width: 3, height: 1, rotation: 30, round: true };
      expect(insideObject(tree, 105, 0, square)).toBe(true);
      expect(insideObject(tree, 0, -105, square)).toBe(true);
      expect(insideObject(tree, 75, 75, square)).toBe(false);
      expect(insideObject(tree, 106, 0, square)).toBe(false);
    });
  });

  describe('objectBounds', () => {
    const square = 70;
    const house = { x: 700, y: 350, width: 4, height: 2, rotation: 0, round: false };

    it('is the rectangle when not turned, and swaps its sides at a quarter turn', () => {
      expect(objectBounds(house, square)).toEqual({ left: 560, top: 280, right: 840, bottom: 420 });
      const sideways = objectBounds({ ...house, rotation: 90 }, square);
      expect(sideways.left).toBeCloseTo(630);
      expect(sideways.top).toBeCloseTo(210);
      expect(sideways.right).toBeCloseTo(770);
      expect(sideways.bottom).toBeCloseTo(490);
    });

    it('holds every corner of a house turned any way', () => {
      const turned = { ...house, rotation: 30 };
      const bounds = objectBounds(turned, square);
      const half = Math.hypot(140, 70);
      expect(bounds.right - 700).toBeLessThanOrEqual(half);
      expect(bounds.right - 700).toBeCloseTo(
        140 * Math.cos(Math.PI / 6) + 70 * Math.sin(Math.PI / 6),
      );
      expect(bounds.bottom - 350).toBeCloseTo(
        140 * Math.sin(Math.PI / 6) + 70 * Math.cos(Math.PI / 6),
      );
    });

    it('is the square around the disc of a round object', () => {
      expect(
        objectBounds({ x: 0, y: 0, width: 3, height: 1, rotation: 45, round: true }, square),
      ).toEqual({
        left: -105,
        top: -105,
        right: 105,
        bottom: 105,
      });
    });
  });
});
