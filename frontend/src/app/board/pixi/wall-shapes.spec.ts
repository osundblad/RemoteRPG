import { Graphics, GraphicsPath } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  colorAlpha,
  colorNumber,
  contrastTone,
  dashedLine,
  doorRectangle,
  isUndrawn,
  newWallPieces,
  openingEnds,
  OpeningEnds,
  strokeWallRun,
  wallChains,
  wallColor,
  wallDrawnWidth,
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
    it('is as thick as asked, centered on the segment, and pulled in at both ends', () => {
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

describe('wall colors', () => {
  it('read a color as its number and its opacity, a see-through one too', () => {
    expect(colorNumber('#123456')).toBe(0x123456);
    expect(colorNumber('#12345680')).toBe(0x123456);
    expect(colorAlpha('#123456')).toBe(1);
    expect(colorAlpha('#12345680')).toBeCloseTo(128 / 255);
    expect(colorAlpha('#12345600')).toBe(0);
  });

  it("give a wall its own color and opacity, the old look without one; only a wholly see-through one isn't drawn", () => {
    const wall = (color: string | null) =>
      ({
        id: 'w',
        x1: 0,
        y1: 0,
        x2: 70,
        y2: 0,
        kind: 'WALL',
        doorOpen: false,
        revealed: false,
        color,
      }) as const;
    expect(wallColor(wall('#12345680'), true)).toEqual({ color: 0x123456, alpha: 128 / 255 });
    expect(wallColor(wall(null), false).alpha).toBe(1);
    expect(
      [wall('#00000000'), wall('#00000001'), wall('#000000'), wall(null)].map(isUndrawn),
    ).toEqual([true, false, false, false]);
  });
});

describe('wall ends', () => {
  it('draws butt and square ends with sharp corners, round ones (and walls without ends) with round corners', () => {
    expect(wallStrokeEnds('BUTT')).toEqual({ cap: 'butt', join: 'miter' });
    expect(wallStrokeEnds('SQUARE')).toEqual({ cap: 'square', join: 'miter' });
    expect(wallStrokeEnds('ROUND')).toEqual({ cap: 'round', join: 'round' });
    expect(wallStrokeEnds(undefined)).toEqual({ cap: 'round', join: 'round' });
  });

  it('knows where doors, windows and revealed secret doors end, within 2 pixels; not walls or hidden secret doors', () => {
    const atOpening = openingEnds([
      wall({ id: 'd', x1: 0, y1: 0, x2: 70, y2: 0, kind: 'DOOR' }),
      wall({ id: 'w', x1: 0, y1: 100, x2: 70, y2: 100, kind: 'WINDOW' }),
      wall({ id: 's', x1: 0, y1: 200, x2: 70, y2: 200, kind: 'SECRET_DOOR', revealed: true }),
      wall({ id: 'h', x1: 0, y1: 300, x2: 70, y2: 300, kind: 'SECRET_DOOR' }),
      wall({ id: 'p', x1: 0, y1: 400, x2: 70, y2: 400 }),
    ]);
    // Walls running on into them, from either side, in line.
    expect([
      atOpening(0, 0, -70, 0),
      atOpening(71.5, 0, 140, 0),
      atOpening(70, 100, 140, 100),
      atOpening(0, 200, -70, 200),
    ]).toEqual([true, true, true, true]);
    // Too far from an end, a hidden secret door, a wall, or the middle of a door.
    expect([
      atOpening(73, 0, 140, 0),
      atOpening(0, 300, -70, 300),
      atOpening(0, 400, -70, 400),
      atOpening(35, 0, -70, 0),
    ]).toEqual([false, false, false, false]);
  });

  it('cuts a wall only where it runs on into the opening, not where it meets its end at a corner', () => {
    const atOpening = openingEnds([wall({ id: 'd', x1: 0, y1: 0, x2: 70, y2: 0, kind: 'DOOR' })]);
    // A wall coming down to the door's end, at a right angle: a corner.
    expect(atOpening(70, 0, 70, -140)).toBe(false);
    // Nearly in line (5 degrees off), it still runs on into it; 20 degrees off, it does not.
    const off = (degrees: number) => {
      const a = (degrees * Math.PI) / 180;
      return atOpening(70, 0, 70 + 140 * Math.cos(a), 140 * Math.sin(a));
    };
    expect(off(5)).toBe(true);
    expect(off(20)).toBe(false);
    // A wall of no length goes nowhere.
    expect(atOpening(70, 0, 70, 0)).toBe(false);
  });

  it('cuts walls about to be drawn around the doors, windows and secret doors already there, not other walls', () => {
    const side = { x1: 0, y1: 0, x2: 280, y2: 0 };
    const along = (kind: 'WALL' | 'DOOR' | 'WINDOW' | 'SECRET_DOOR', x: number) =>
      wall({ id: `${kind}${x}`, x1: x, y1: 0, x2: x + 35, y2: 0, kind });
    expect(newWallPieces([side], [along('WALL', 35)])).toEqual([side]);
    expect(
      newWallPieces([side], [along('DOOR', 35), along('WINDOW', 105), along('SECRET_DOOR', 175)]),
    ).toEqual([
      { x1: 0, y1: 0, x2: 35, y2: 0 },
      { x1: 70, y1: 0, x2: 105, y2: 0 },
      { x1: 140, y1: 0, x2: 175, y2: 0 },
      { x1: 210, y1: 0, x2: 280, y2: 0 },
    ]);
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

describe('strokeWallRun', () => {
  /** What a run of walls 10 wide from (0, 0) via (100, 0) to (100, 100) is drawn as, flat where asked. */
  function drawn(cap: 'BUTT' | 'ROUND' | 'SQUARE' | undefined, flatAt: OpeningEnds) {
    const g = new Graphics();
    strokeWallRun(
      g,
      [0, 0, 100, 0, 100, 100],
      { width: 10, color: 0x333333, alpha: 1 },
      cap,
      flatAt,
    );
    return g.context.instructions.map((i) => {
      const data = i.data as { style: { cap?: string; join?: string }; path: GraphicsPath };
      const path = data.path.instructions;
      return {
        action: i.action,
        cap: data.style.cap,
        join: data.style.join,
        points: path
          .filter((p) => p.action === 'moveTo' || p.action === 'lineTo')
          .flatMap((p) => p.data as number[]),
        arcs: path.filter((p) => p.action === 'arc').map((p) => (p.data as number[]).slice(0, 3)),
      };
    });
  }
  const nowhere = () => false;
  /** Flat at the run's last end, (100, 100): a door there. */
  const doorAtEnd = (x: number, y: number) => x === 100 && y === 100;

  it('ends a run as its walls end where no door or window is', () => {
    expect(drawn('ROUND', nowhere)).toEqual([
      expect.objectContaining({
        action: 'stroke',
        cap: 'round',
        join: 'round',
        points: [0, 0, 100, 0, 100, 100],
      }),
    ]);
    expect(drawn('SQUARE', nowhere)).toEqual([
      expect.objectContaining({ action: 'stroke', cap: 'square', join: 'miter' }),
    ]);
    expect(drawn(undefined, nowhere)).toEqual([expect.objectContaining({ cap: 'round' })]);
  });

  it('cuts a run flat where a door or window ends, and draws its other end as its walls end', () => {
    // Square: flat at the door, half the width further at the free end.
    expect(drawn('SQUARE', doorAtEnd)).toEqual([
      expect.objectContaining({
        action: 'stroke',
        cap: 'butt',
        join: 'miter',
        points: [-5, 0, 100, 0, 100, 100],
      }),
    ]);
    // Round: flat along the run, with a half circle beyond the free end only.
    const round = drawn('ROUND', doorAtEnd);
    expect(round[0]).toEqual(
      expect.objectContaining({
        action: 'stroke',
        cap: 'butt',
        join: 'round',
        points: [0, 0, 100, 0, 100, 100],
      }),
    );
    expect(round.slice(1)).toEqual([
      expect.objectContaining({ action: 'fill', arcs: [[0, 0, 5]] }),
    ]);
    // Butt, or a door at both ends: flat, as it is.
    expect(drawn('BUTT', doorAtEnd)).toEqual([expect.objectContaining({ cap: 'butt' })]);
    expect(drawn('ROUND', () => true)).toEqual([
      expect.objectContaining({ action: 'stroke', cap: 'butt', points: [0, 0, 100, 0, 100, 100] }),
    ]);
  });

  it('gives a room all round no ends to cut, whatever is at its corners', () => {
    const g = new Graphics();
    strokeWallRun(
      g,
      [0, 0, 100, 0, 100, 100, 0, 0],
      { width: 10, color: 1, alpha: 1 },
      'ROUND',
      () => true,
    );
    expect(g.context.instructions).toHaveLength(1);
    expect((g.context.instructions[0].data as { style: { cap?: string } }).style.cap).toBe('round');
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

describe('wallDrawnWidth', () => {
  const widths = { medium: 18, thick: 30 };

  it('draws a plain wall, and a hidden secret door, which looks like one, as thick as the wall is', () => {
    expect(wallDrawnWidth(wall({ id: 'w' }), widths, 16)).toBe(5);
    expect(wallDrawnWidth(wall({ id: 'w', thickness: 'MEDIUM' }), widths, 16)).toBe(18);
    expect(
      wallDrawnWidth(wall({ id: 's', kind: 'SECRET_DOOR', thickness: 'THICK' }), widths, 16),
    ).toBe(30);
  });

  it("draws a door, open or not, and a found secret door as thick as the map's doors, a window thinner", () => {
    expect(wallDrawnWidth(wall({ id: 'd', kind: 'DOOR' }), widths, 16)).toBe(16);
    expect(wallDrawnWidth(wall({ id: 'd', kind: 'DOOR', doorOpen: true }), widths, 16)).toBe(16);
    expect(
      wallDrawnWidth(
        wall({ id: 's', kind: 'SECRET_DOOR', revealed: true, thickness: 'THICK' }),
        widths,
        16,
      ),
    ).toBe(16);
    expect(wallDrawnWidth(wall({ id: 'g', kind: 'WINDOW' }), widths, 16)).toBe(8);
  });
});
