import { describe, expect, it } from 'vitest';
import {
  Hex,
  HEX_RADIUS,
  hexAt,
  hexCentre,
  hexCorners,
  hexesWithin,
  hexFootprint,
} from '../core/hexes';
import type { Diagonals, GridShape, Token } from '../core/models';
import {
  apexOf,
  caughtAtHeights,
  lineOfFireCatch,
  lineOfFireRise,
  lineOfFireTo,
  MAX_LINE_OF_FIRE_SQUARES,
  MAX_TEMPLATE_SQUARES,
  Template,
  TemplateArea,
  templateArea,
  templateOrigin,
  templateShape,
  templateSize,
  tokensInside,
  tokensTouched,
  wallCrossings,
} from './template-area';

const S = 70;
const EACH = { diagonals: 'EACH_COUNTS_ONE' as Diagonals, coneDegrees: 53 };
const ALTERNATE = { diagonals: 'ALTERNATE' as Diagonals, coneDegrees: 53 };
const TRUE = { diagonals: 'TRUE_DISTANCE' as Diagonals, coneDegrees: 53 };

/** A grid corner or a square's side, in squares (5 is the line between columns 4 and 5). */
const at = (x: number, y: number) => ({ x: x * S, y: y * S });

/** The area as rows of # (inside) and . (not), over the box of its squares. */
function picture(area: TemplateArea): string[] {
  const cols = area.squares.map((s) => s.col);
  const rows = area.squares.map((s) => s.row);
  const lines: string[] = [];
  for (let row = Math.min(...rows); row <= Math.max(...rows); row++) {
    let line = '';
    for (let col = Math.min(...cols); col <= Math.max(...cols); col++) {
      line += area.keys.has(`${col},${row}`) ? '#' : '.';
    }
    lines.push(line);
  }
  return lines;
}

function area(template: Partial<Template> & Pick<Template, 'shape'>, rules = EACH): TemplateArea {
  return templateArea({ origin: at(10, 10), toward: at(20, 10), size: 2, ...template }, rules, S);
}

describe('templateArea', () => {
  describe('a circle', () => {
    it('is round when each diagonal counts 1: the squares at least half inside it, not a block', () => {
      // Round a grid corner, 2 squares: the ruler counts the corner squares 2 away, but they are mostly outside.
      expect(picture(area({ shape: 'CIRCLE' }))).toEqual(['.##.', '####', '####', '.##.']);
      // 4 squares: as with true distance, where the ruler's count would make an 8×8 block.
      const circle = area({ shape: 'CIRCLE', size: 4 });
      expect(picture(circle)).toEqual(picture(area({ shape: 'CIRCLE', size: 4 }, TRUE)));
      expect(picture(circle)).toEqual([
        '..####..',
        '.######.',
        '########',
        '########',
        '########',
        '########',
        '.######.',
        '..####..',
      ]);
    });

    it('is an octagon when every other diagonal counts 2, and with true distance', () => {
      const octagon = ['.##.', '####', '####', '.##.'];
      expect(picture(area({ shape: 'CIRCLE' }, ALTERNATE))).toEqual(octagon);
      expect(picture(area({ shape: 'CIRCLE' }, TRUE))).toEqual(octagon);
    });

    it('is round the middle of the PC or NPC it starts from, as far beyond its edge as its size, leaving its squares out', () => {
      // A token of one square in square (10, 10), 1 square round it: 1½ from its middle.
      const one = area({ shape: 'CIRCLE', origin: { ...at(10.5, 10.5), size: 1 }, size: 1 });
      expect(picture(one)).toEqual(['###', '#.#', '###']);
      // A token of 3×3, 1 square round it: 2½ from its middle, which leaves the corners out (less than half inside).
      const dragon = area({ shape: 'CIRCLE', origin: { ...at(11.5, 11.5), size: 3 }, size: 1 });
      expect(picture(dragon)).toEqual(['.###.', '#...#', '#...#', '#...#', '.###.']);
    });

    it('counts from the footprint of the PC or NPC as the ruler does under "alternate"', () => {
      // "Within 1 square of the dragon" is the ring round it, 5×5 less its 3×3: the first diagonal counts 1.
      const dragon = area(
        { shape: 'CIRCLE', origin: { ...at(11.5, 11.5), size: 3 }, size: 1 },
        ALTERNATE,
      );
      expect(picture(dragon)).toEqual(['#####', '#...#', '#...#', '#...#', '#####']);
    });

    it('keeps the token’s squares out with true distance too', () => {
      const one = area({ shape: 'CIRCLE', origin: { ...at(10.5, 10.5), size: 1 }, size: 1 }, TRUE);
      expect(one.keys.has('10,10')).toBe(false);
      expect(one.squares.length).toBeGreaterThan(0);
    });
  });

  describe('a cone', () => {
    it('from the middle of a side is as wide as long (53°): 1, 1, 3, 3 squares across', () => {
      const cone = area({ shape: 'CONE', origin: at(10, 10.5), toward: at(20, 10.5), size: 4 });
      expect(picture(cone)).toEqual(['..##', '####', '..##']);
    });

    it('is a quarter circle at 90°: the squares at least half inside it, from a corner', () => {
      const cone = area(
        { shape: 'CONE', origin: at(10, 10), toward: at(20, 10), size: 4 },
        { ...EACH, coneDegrees: 90 },
      );
      expect(picture(cone)).toEqual(['..#.', '.###', '####', '####', '.###', '..#.']);
    });

    it('reaches as far as the ruler counts when every other diagonal counts 2, along a diagonal too', () => {
      const cone = area(
        { shape: 'CONE', origin: at(10, 10), toward: at(20, 20), size: 3 },
        ALTERNATE,
      );
      expect(cone.keys.has('11,11')).toBe(true); // 1 + 2
      expect(cone.keys.has('12,12')).toBe(false); // 1 + 2 + 1
      // The same either side of the diagonal.
      for (const { col, row } of cone.squares) {
        expect(cone.keys.has(`${row},${col}`)).toBe(true);
      }
    });

    it('reaches as far as it really is when each diagonal counts 1, as its shape is drawn', () => {
      for (const template of [
        { shape: 'CONE' as const, origin: at(10, 10), toward: at(20, 20), size: 5 },
        { shape: 'LINE' as const, origin: at(10, 10), toward: at(20, 20), size: 5 },
      ]) {
        expect(picture(area(template))).toEqual(picture(area(template, TRUE)));
      }
    });

    it('starts on the edge of the token it is pressed on, the way it points, which is not in it', () => {
      const dragon = { ...at(11.5, 11.5), size: 3, tokenId: 'dragon' };
      expect(apexOf(dragon, at(30, 11.5), S)).toEqual(at(13, 11.5));
      const cone = area({ shape: 'CONE', origin: dragon, toward: at(30, 11.5), size: 2 });
      expect(cone.squares.every((s) => s.col >= 13)).toBe(true);
      expect(cone.keys.has('13,11')).toBe(true);
      // Pointing down and right, its point is in the dragon's corner square, which it leaves out.
      const diagonal = area({ shape: 'CONE', origin: dragon, toward: at(30, 30), size: 3 });
      expect(diagonal.keys.has('12,12')).toBe(false);
      expect(diagonal.keys.has('13,13')).toBe(true);
    });

    it('starts half the token across from its middle, exactly the way it points, wherever the token stands', () => {
      // Half a square out from a token of one square, one from one of 2×2: nothing snapped to the squares.
      for (const [origin, out] of [
        [{ ...at(10.5, 10.5), size: 1 }, 0.5],
        [{ ...at(11, 11), size: 2 }, 1],
        [{ ...at(10.3, 10.8), size: 1 }, 0.5],
      ] as const) {
        for (const degrees of [0, 20, 45, 110, -150]) {
          const angle = (degrees * Math.PI) / 180;
          const toward = {
            x: origin.x + Math.cos(angle) * 6 * S,
            y: origin.y + Math.sin(angle) * 6 * S,
          };
          const apex = apexOf(origin, toward, S);
          expect((apex.x - origin.x) / S).toBeCloseTo(Math.cos(angle) * out);
          expect((apex.y - origin.y) / S).toBeCloseTo(Math.sin(angle) * out);
        }
      }
    });

    it('is measured with true distance by its true length', () => {
      const cone = area(
        { shape: 'CONE', origin: at(10, 10.5), toward: at(20, 10.5), size: 4 },
        TRUE,
      );
      expect(Math.max(...cone.squares.map((s) => s.col))).toBe(13);
    });

    it('never misses the square at its point, from the middle of a side at any angle', () => {
      const side = at(10, 10.5); // the middle of the left side of square (10, 10)
      for (const degrees of [-60, -45, -30, -15, 15, 30, 45, 60]) {
        const toward = {
          x: side.x + Math.cos((degrees * Math.PI) / 180) * 5 * S,
          y: side.y + Math.sin((degrees * Math.PI) / 180) * 5 * S,
        };
        for (const rules of [EACH, ALTERNATE, TRUE]) {
          const cone = area({ shape: 'CONE', origin: side, toward, size: 4 }, rules);
          expect(cone.keys.has('10,10'), `${degrees}° ${rules.diagonals}`).toBe(true);
        }
      }
      // Pointing the other way, the square on the other side of it.
      expect(
        area({ shape: 'CONE', origin: side, toward: at(0, 7), size: 4 }).keys.has('9,10'),
      ).toBe(true);
    });

    it('takes both squares at its point when it points along a grid line, as from a 2×2 token', () => {
      const cone = area({ shape: 'CONE', origin: at(10, 10), toward: at(20, 10), size: 4 });
      expect(cone.keys.has('10,9')).toBe(true);
      expect(cone.keys.has('10,10')).toBe(true);
      expect(picture(cone)).toEqual(['...#', '####', '####', '...#']);
      // A 2×2 ogre's side has its middle on a grid corner: its breath starts right beside it.
      const ogre = { ...at(11, 11), size: 2, tokenId: 'ogre' };
      const breath = area({ shape: 'CONE', origin: ogre, toward: at(20, 11), size: 3 });
      expect(breath.keys.has('12,10')).toBe(true);
      expect(breath.keys.has('12,11')).toBe(true);
    });
  });

  describe('a line area', () => {
    it('is a square wide, from the middle of a side', () => {
      expect(
        picture(area({ shape: 'LINE', origin: at(10, 10.5), toward: at(20, 10.5), size: 4 })),
      ).toEqual(['####']);
    });

    it('takes the squares along a diagonal as far as it reaches', () => {
      const line = area({ shape: 'LINE', origin: at(10, 10), toward: at(20, 20), size: 3 });
      expect(picture(line)).toEqual(['#.', '.#']); // a third would end 3.5 squares away
      const longer = area({ shape: 'LINE', origin: at(10, 10), toward: at(20, 20), size: 4 });
      expect(picture(longer)).toEqual(['#..', '.#.', '..#']);
    });

    it('goes the way it points, and nowhere behind', () => {
      const line = area({ shape: 'LINE', origin: at(10, 10.5), toward: at(0, 10.5), size: 2 });
      expect(line.squares.map((s) => s.col).sort()).toEqual([8, 9]);
    });

    it('takes the row it runs along from a side, both halves it covers along a grid line, as long as its size', () => {
      const fromSide = area({ shape: 'LINE', origin: at(10, 10.5), toward: at(20, 10.5), size: 4 });
      expect(picture(fromSide)).toEqual(['####']);
      // From a grid corner it covers half of the row on either side: both are in, as a square half covered is.
      for (const rules of [EACH, ALTERNATE, TRUE]) {
        const fromCorner = area(
          { shape: 'LINE', origin: at(10, 10), toward: at(20, 10), size: 4 },
          rules,
        );
        expect(picture(fromCorner)).toEqual(['####', '####']);
      }
      const down = area({ shape: 'LINE', origin: at(10, 10), toward: at(10, 20), size: 3 });
      expect(picture(down)).toEqual(['##', '##', '##']);
    });

    it('starts at its point at an angle, and leaves no gap along it', () => {
      const side = at(10, 10.5);
      const toward = { x: side.x + Math.cos(-Math.PI / 6) * 5 * S, y: side.y - 0.5 * 5 * S };
      const line = area({ shape: 'LINE', origin: side, toward, size: 5 });
      expect(line.keys.has('10,10')).toBe(true);
      // A square in every column it crosses, as far as it reaches: 5 squares at 30° go 4.3 across.
      const cols = new Set(line.squares.map((s) => s.col));
      expect([...cols].sort((a, b) => a - b)).toEqual([10, 11, 12, 13]);
    });

    it('is as long as it really is with true distance', () => {
      const line = area({ shape: 'LINE', origin: at(10, 10), toward: at(20, 20), size: 3 }, TRUE);
      // Three squares' length along the diagonal reaches into the third square only partly.
      expect(line.squares.length).toBeLessThan(3);
      expect(line.keys.has('10,10')).toBe(true);
    });
  });

  describe('a square', () => {
    it('goes from its corner the way it was dragged', () => {
      expect(picture(area({ shape: 'SQUARE', toward: at(20, 20) }))).toEqual(['##', '##']);
      const back = area({ shape: 'SQUARE', toward: at(0, 0), size: 3 });
      expect(back.squares.every((s) => s.col < 10 && s.row < 10)).toBe(true);
      expect(back.squares).toHaveLength(9);
    });
  });
});

describe('templateOrigin', () => {
  const tokens = [{ id: 'pip', ...at(5.5, 5.5), size: 1 }];

  it('puts a circle or a square on the nearest grid corner', () => {
    expect(templateOrigin('CIRCLE', at(3.3, 3.8), [], false, 30, S)).toEqual(at(3, 4));
    expect(templateOrigin('SQUARE', at(5.4, 5.4), tokens, false, 30, S)).toEqual(at(5, 5));
  });

  it('puts a cone or line on the nearest corner or middle of a side, never a square’s middle', () => {
    expect(templateOrigin('CONE', at(3.1, 3.1), [], false, 30, S)).toEqual(at(3, 3));
    expect(templateOrigin('CONE', at(3.05, 3.45), [], false, 30, S)).toEqual(at(3, 3.5));
    // On a square's middle: to the side the pointer leans toward.
    expect(templateOrigin('LINE', at(3.6, 3.52), [], false, 30, S)).toEqual(at(4, 3.5));
    expect(templateOrigin('LINE', at(3.48, 3.6), [], false, 30, S)).toEqual(at(3.5, 4));
  });

  it('starts from the footprint of a PC or NPC pressed on, but a square', () => {
    expect(templateOrigin('CIRCLE', at(5.6, 5.4), tokens, false, 30, S)).toEqual({
      ...at(5.5, 5.5),
      size: 1,
      tokenId: 'pip',
    });
    expect(
      templateOrigin(
        'CONE',
        at(5.5, 5.5),
        [{ ...at(5.5, 5.5), size: 0.5, elevation: 3 }],
        false,
        30,
        S,
      ),
    ).toEqual({
      ...at(5.5, 5.5),
      size: 1,
      elevation: 3,
    });
  });

  it('stays where the pointer is with Alt', () => {
    expect(templateOrigin('CIRCLE', at(5.6, 5.4), tokens, true, 30, S)).toEqual(at(5.6, 5.4));
  });
});

describe('templateSize', () => {
  it('counts whole squares to the square under the pointer, as the ruler would', () => {
    expect(templateSize('CIRCLE', at(10, 10), at(12.5, 11.5), EACH, S, false)).toBe(3);
    expect(templateSize('CIRCLE', at(10, 10), at(12.5, 12.5), ALTERNATE, S, false)).toBe(4);
    expect(templateSize('CONE', at(10, 10.5), at(13.5, 10.5), EACH, S, false)).toBe(4);
    expect(templateSize('SQUARE', at(10, 10), at(12.9, 11.2), EACH, S, false)).toBe(3);
  });

  it('counts from the edge of the footprint it starts from', () => {
    const dragon = { ...at(11.5, 11.5), size: 3 };
    expect(templateSize('CIRCLE', dragon, at(14.5, 11.5), EACH, S, false)).toBe(2);
    expect(templateSize('CONE', dragon, at(14.5, 11.5), EACH, S, false)).toBe(2);
    // Down and right, 4 squares from the dragon's middle each way: 5.66 away, 4.16 beyond its edge; the cone's point
    // is 1.5 out on the diagonal.
    expect(templateSize('CIRCLE', dragon, at(15.5, 15.5), EACH, S, false)).toBe(4);
    expect(templateSize('CONE', dragon, at(15.5, 15.5), EACH, S, false)).toBe(4);
    expect(templateSize('CIRCLE', dragon, at(15.5, 15.5), EACH, S, true)).toBeCloseTo(
      4 * Math.SQRT2 - 1.5,
    );
  });

  it('is as far as the pointer really is when each diagonal counts 1, so the shape drawn reaches it', () => {
    // Five and a half squares along a diagonal: the ruler counts 6, but it is 7.8 away.
    for (const shape of ['CIRCLE', 'CONE', 'LINE'] as const) {
      expect(templateSize(shape, at(10, 10), at(15.5, 15.5), EACH, S, false)).toBe(8);
    }
    expect(templateSize('CONE', at(10, 10), at(15.5, 15.5), ALTERNATE, S, false)).toBe(9); // 6 + 3
  });

  it('rounds true distance to whole squares, and takes it as it is with Alt', () => {
    expect(templateSize('CIRCLE', at(10, 10), at(12, 12), TRUE, S, false)).toBe(3);
    expect(templateSize('CIRCLE', at(10, 10), at(12, 10), EACH, S, true)).toBeCloseTo(2);
    expect(
      templateSize('CIRCLE', { ...at(10.5, 10.5), size: 1 }, at(13, 10.5), TRUE, S, false),
    ).toBe(2);
  });

  it('is at least a square and at most the largest the server takes', () => {
    expect(templateSize('CIRCLE', at(10, 10), at(10, 10), EACH, S, false)).toBe(1);
    expect(templateSize('LINE', at(0, 0), at(500, 0), EACH, S, false)).toBe(MAX_TEMPLATE_SQUARES);
  });
});

describe('templateShape', () => {
  const far = (p: { x: number; y: number }, from: { x: number; y: number }) =>
    Math.hypot(p.x - from.x, p.y - from.y) / S;

  it('is a circle round its centre, as far out as its size', () => {
    const shape = templateShape(
      { shape: 'CIRCLE', origin: at(10, 10), toward: at(10, 10), size: 3 },
      EACH,
      S,
    );
    expect(shape.length).toBeGreaterThan(60);
    for (const p of shape) {
      expect(far(p, at(10, 10))).toBeCloseTo(3);
    }
  });

  it('is a circle round the middle of the PC or NPC it starts from, as far beyond its edge as its size', () => {
    const shape = templateShape(
      { shape: 'CIRCLE', origin: { ...at(11.5, 11.5), size: 3 }, toward: at(0, 0), size: 2 },
      EACH,
      S,
    );
    // 2 squares beyond the edge of a token of 3×3: 3½ from its middle.
    for (const p of shape) {
      expect(far(p, at(11.5, 11.5))).toBeCloseTo(3.5);
    }
  });

  it('has a cone from a PC or NPC start on its edge, the way it points', () => {
    const origin = { ...at(10.5, 10.5), size: 1 };
    const toward = {
      x: origin.x + Math.cos(Math.PI / 6) * 4 * S,
      y: origin.y + Math.sin(Math.PI / 6) * 4 * S,
    };
    const [apex, ...arc] = templateShape({ shape: 'CONE', origin, toward, size: 4 }, EACH, S);
    expect(far(apex, origin)).toBeCloseTo(0.5);
    for (const p of arc) {
      expect(far(p, apex)).toBeCloseTo(4);
    }
  });

  it('is a circle sector for a cone: from its point, at the campaign’s angle', () => {
    for (const [rules, half] of [
      [EACH, Math.atan(0.5)],
      [{ ...EACH, coneDegrees: 15 }, Math.PI / 24],
      [{ ...EACH, coneDegrees: 30 }, Math.PI / 12],
      [{ ...EACH, coneDegrees: 45 }, Math.PI / 8],
      [{ ...EACH, coneDegrees: 60 }, Math.PI / 6],
      [{ ...EACH, coneDegrees: 90 }, Math.PI / 4],
    ] as const) {
      const [apex, ...arc] = templateShape(
        { shape: 'CONE', origin: at(10, 10.5), toward: at(20, 10.5), size: 4 },
        rules,
        S,
      );
      expect(apex).toEqual(at(10, 10.5));
      const angles = arc.map((p) => Math.atan2(p.y - apex.y, p.x - apex.x));
      expect(Math.min(...angles)).toBeCloseTo(-half);
      expect(Math.max(...angles)).toBeCloseTo(half);
      for (const p of arc) {
        expect(far(p, apex)).toBeCloseTo(4);
      }
    }
  });

  it('is a square from corner to corner, and a line area a square wide from its point', () => {
    expect(
      templateShape({ shape: 'SQUARE', origin: at(10, 10), toward: at(0, 0), size: 2 }, EACH, S),
    ).toEqual([at(8, 8), at(10, 8), at(10, 10), at(8, 10)]);
    const line = templateShape(
      { shape: 'LINE', origin: at(10, 10.5), toward: at(10, 20), size: 3 },
      EACH,
      S,
    );
    const rounded = line.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
    expect(rounded).toEqual([at(9.5, 10.5), at(9.5, 13.5), at(10.5, 13.5), at(10.5, 10.5)]);
  });
});

describe('tokensTouched', () => {
  const token = (id: string, x: number, y: number, size = 1) => ({ id, ...at(x, y), size });
  const circle = templateShape(
    { shape: 'CIRCLE', origin: at(10, 10), toward: at(10, 10), size: 2 },
    EACH,
    S,
  );
  /** A token's disc, as on the board: 0.4 of a square across from its middle for a token of one square. */
  const RADIUS = 0.4 * S;

  it('takes those whose disc overlaps the shape, inside it or across its edge, but the one it starts from', () => {
    const touched = tokensTouched(
      circle,
      [
        token('inside', 10.5, 10.5),
        token('across', 12.3, 10), // 2.3 from the middle: its disc reaches 1.9
        token('beside', 12.5, 10), // 2.5: it reaches 2.1, outside
        token('big', 12.7, 10, 2), // a disc twice as wide reaches 1.9
        token('caster', 10, 9.5),
      ],
      'caster',
      RADIUS,
    );
    expect(touched.map((t) => t.id)).toEqual(['inside', 'across', 'big']);
  });
});

describe('tokensInside', () => {
  const token = (id: string, x: number, y: number, size = 1) =>
    ({ id, type: 'NPC', ...at(x, y), size }) as Pick<Token, 'id' | 'type' | 'x' | 'y' | 'size'>;

  it('takes those with any square of their footprint in the area, but the one it starts from', () => {
    const circle = area({ shape: 'CIRCLE', size: 2 }); // columns and rows 8 to 11, less the corners
    const inside = tokensInside(
      circle,
      [
        token('orc', 9.5, 9.5),
        token('far', 15.5, 15.5),
        // A 3×3 ogre whose corner square (11, 10) is in.
        token('ogre', 12.5, 11.5, 3),
        token('caster', 10.5, 10.5),
      ],
      'caster',
      S,
    );
    expect(inside.map((t) => t.id)).toEqual(['orc', 'ogre']);
  });
});

describe('a line of fire', () => {
  /** A token's disc, as on the board: 0.4 of a square across from its middle for a token of one square. */
  const RADIUS = 0.4 * S;
  const token = (id: string, x: number, y: number, size = 1) => ({ id, ...at(x, y), size });
  const archer = token('archer', 2.5, 2.5);
  const shooter = { ...at(2.5, 2.5), size: 1, tokenId: 'archer' };
  const goblin = token('goblin', 6.5, 4.5);

  it('starts on the middle of the square pressed, or of the PC or NPC pressed on, or with Alt where it is pressed', () => {
    expect(templateOrigin('LINE_OF_FIRE', at(3.2, 4.9), [archer], false, RADIUS, S)).toEqual(
      at(3.5, 4.5),
    );
    expect(templateOrigin('LINE_OF_FIRE', at(2.7, 2.4), [archer], false, RADIUS, S)).toEqual(
      shooter,
    );
    expect(templateOrigin('LINE_OF_FIRE', at(3.2, 4.9), [archer], true, RADIUS, S)).toEqual(
      at(3.2, 4.9),
    );
  });

  it('ends on the middle of the PC or NPC aimed at, as long as the ruler measures', () => {
    const tokens = [archer, goblin];
    for (const [rules, length] of [
      [EACH, 4],
      [ALTERNATE, 5],
      [TRUE, Math.hypot(4, 2)],
    ] as const) {
      const line = lineOfFireTo(shooter, at(6.6, 4.3), tokens, false, rules.diagonals, RADIUS, S);
      expect(line.toward).toEqual(at(6.5, 4.5));
      expect(line.size).toBeCloseTo(length);
    }
  });

  it('ends on the middle of the square aimed at when no token is there, and on the pointer with Alt', () => {
    const square = lineOfFireTo(
      shooter,
      at(8.3, 2.7),
      [archer],
      false,
      'EACH_COUNTS_ONE',
      RADIUS,
      S,
    );
    expect(square).toEqual({ toward: at(8.5, 2.5), size: 6 });
    const free = lineOfFireTo(shooter, at(8.3, 2.7), [archer], true, 'EACH_COUNTS_ONE', RADIUS, S);
    expect(free.toward).toEqual(at(8.3, 2.7));
    expect(free.size).toBeCloseTo(5.8);
  });

  it('never ends on the token it starts from, and is measured to a big one’s nearest square', () => {
    // The pointer is on the archer's disc and, a little farther from its middle, on its mount's: the mount it is.
    const mount = token('mount', 2.8, 2.5);
    const own = lineOfFireTo(
      shooter,
      at(2.6, 2.6),
      [archer, mount],
      false,
      'EACH_COUNTS_ONE',
      RADIUS,
      S,
    );
    expect(own.toward).toEqual(at(2.8, 2.5));
    // A dragon of 2×2 on columns and rows 9 and 10: its middle on the grid corner between them, 7 squares off.
    const dragon = token('dragon', 10, 10, 2);
    const line = lineOfFireTo(
      { ...at(2.5, 10.5), size: 1, tokenId: 'archer' },
      at(10.3, 10.2),
      [dragon],
      false,
      'EACH_COUNTS_ONE',
      RADIUS,
      S,
    );
    expect(line).toEqual({ toward: at(10, 10), size: 7 });
  });

  it('is at most as long as the largest map holds', () => {
    const line = lineOfFireTo(
      at(0.5, 0.5),
      at(400.5, 0.5),
      [],
      false,
      'EACH_COUNTS_ONE',
      RADIUS,
      S,
    );
    expect(line.size).toBe(MAX_LINE_OF_FIRE_SQUARES);
  });

  it('is its two ends, and covers no squares', () => {
    const template: Template = {
      shape: 'LINE_OF_FIRE',
      origin: shooter,
      toward: at(8.5, 2.5),
      size: 6,
    };
    expect(templateShape(template, EACH, S)).toEqual([at(2.5, 2.5), at(8.5, 2.5)]);
    const covered = templateArea(template, EACH, S);
    expect(covered.squares).toEqual([]);
    expect(covered.apex).toEqual(shooter);
  });

  describe('up and down', () => {
    const harpy = { ...token('harpy', 6.5, 2.5), elevation: 3 };

    it('is as long as the ruler counts to a target higher up, and says how high it is', () => {
      const tokens = [archer, harpy];
      const straight = lineOfFireTo(
        shooter,
        at(6.6, 2.4),
        tokens,
        false,
        'TRUE_DISTANCE',
        RADIUS,
        S,
      );
      expect(straight.size).toBeCloseTo(5);
      expect(straight.towardElevation).toBe(3);
      expect(
        lineOfFireTo(shooter, at(6.6, 2.4), tokens, false, 'EACH_COUNTS_ONE', RADIUS, S).size,
      ).toBe(4);
      // To a bare square, the ground: no height goes with it.
      expect(
        lineOfFireTo(shooter, at(4.5, 4.5), tokens, false, 'EACH_COUNTS_ONE', RADIUS, S),
      ).toEqual({
        toward: at(4.5, 4.5),
        size: 2,
      });
    });

    it('starts half way up the shooter, a ½ one half as tall', () => {
      // At an eagle a square up and 10 squares away, past a bat a square up, nearly half way.
      const template: Template = {
        shape: 'LINE_OF_FIRE',
        origin: { ...at(2.5, 2.5), size: 1, tokenId: 'archer' },
        toward: at(12.5, 2.5),
        size: 10,
        towardElevation: 1,
      };
      const eagle = { ...token('eagle', 12.5, 2.5), elevation: 1 };
      const bat = { ...token('bat', 7.25, 2.5), elevation: 1 };
      // From half a square up the arrow has climbed to the bat's height where it leaves the bat's disc.
      expect(lineOfFireCatch(template, [eagle, bat], RADIUS).inTheWay).toEqual([bat]);
      // From a quarter of a square up (a ½ pixie) it is still under it there.
      const pixie = { ...template, origin: { ...template.origin, size: 0.5 } };
      expect(lineOfFireCatch(pixie, [eagle, bat], RADIUS).inTheWay).toEqual([]);
    });

    it('flies over those below it on the way, and is stopped by those it passes at their height', () => {
      const template: Template = {
        shape: 'LINE_OF_FIRE',
        origin: shooter,
        toward: at(8.5, 2.5),
        size: 6,
        towardElevation: 6,
      };
      const caught = lineOfFireCatch(
        template,
        [
          archer,
          { ...token('eagle', 8.5, 2.5), elevation: 6 },
          token('fighter', 5.5, 2.5), // halfway, the arrow is 3.5 squares up
          { ...token('bat', 5.5, 2.6), elevation: 3 }, // and passes right through it
          { ...token('goblin', 8.5, 2.5) }, // under the eagle: not the target, not in the way
        ],
        RADIUS,
      );
      expect(caught.target?.id).toBe('eagle');
      expect(caught.inTheWay.map((t) => t.id)).toEqual(['bat']);
    });

    it('rises from the shooter to its target, between their levels nearest each other', () => {
      const line: Template = {
        shape: 'LINE_OF_FIRE',
        origin: shooter,
        toward: at(6.5, 2.5),
        size: 5,
      };
      expect(lineOfFireRise({ ...line, towardElevation: 3 }, harpy)).toBe(3);
      expect(lineOfFireRise(line, null)).toBe(0);
      // From a giant 3 squares tall to a bat 2 squares up: from its head, the second square, level.
      const giant: Template = { ...line, origin: { ...at(2.5, 2.5), size: 3, elevation: 0 } };
      expect(lineOfFireRise({ ...giant, towardElevation: 2 }, { size: 1, elevation: 2 })).toBe(0);
      // From a bird 4 squares up down to a bare square.
      expect(lineOfFireRise({ ...line, origin: { ...shooter, elevation: 4 } }, null)).toBe(-4);
    });
  });

  describe('catches', () => {
    const template: Template = {
      shape: 'LINE_OF_FIRE',
      origin: shooter,
      toward: at(8.5, 2.5),
      size: 6,
    };

    it('the PC or NPC it ends on, and those whose discs it touches on the way', () => {
      const caught = lineOfFireCatch(
        template,
        [
          archer,
          token('target', 8.5, 2.5),
          token('friend', 5.5, 2.8), // 0.3 off the line: its disc reaches 0.4
          token('beside', 5.5, 2.95), // 0.45 off: clear of it
          token('big', 5, 3.2, 2), // 0.7 off, but its disc reaches 0.8
          token('behind', 10.5, 2.5), // past the target
        ],
        RADIUS,
      );
      expect(caught.target?.id).toBe('target');
      expect(caught.inTheWay.map((t) => t.id)).toEqual(['friend', 'big']);
    });

    it('none in the way that stand where it starts or ends, and the nearest as the target', () => {
      const caught = lineOfFireCatch(
        template,
        [
          archer,
          token('mount', 2.6, 2.5), // under the archer
          token('swarm', 8.4, 2.6), // round the target
          token('target', 8.5, 2.5),
        ],
        RADIUS,
      );
      expect(caught.target?.id).toBe('target');
      expect(caught.inTheWay).toEqual([]);
    });

    it('no target when it ends on nobody', () => {
      const caught = lineOfFireCatch(
        { ...template, toward: at(8.5, 5.5) },
        [archer, token('friend', 5.5, 4)],
        RADIUS,
      );
      expect(caught.target).toBeNull();
      expect(caught.inTheWay.map((t) => t.id)).toEqual(['friend']);
    });
  });

  it('crosses the walls in its way, in order from its start, a corner two walls share once', () => {
    const wall = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 });
    const crossings = wallCrossings({ x: 0, y: 0 }, { x: 10, y: 0 }, [
      wall(7, -1, 7, 1),
      wall(3, -1, 3, 1),
      wall(5, 0, 5, -2), // two walls meeting on the line
      wall(5, 0, 6, 2),
      wall(12, -1, 12, 1), // beyond its end
      wall(0, 1, 10, 1), // alongside
      wall(4, 1, 4, 0.5), // short of it
    ]);
    expect(crossings).toEqual([
      { x: 3, y: 0 },
      { x: 5, y: 0 },
      { x: 7, y: 0 },
    ]);
  });
});

describe('caughtAtHeights', () => {
  /** Whom an area catches on the ground in these specs: those within its size of where it starts. */
  const flat = <T extends { x: number; y: number }>(template: Template, tokens: readonly T[]) =>
    tokens.filter(
      (t) =>
        Math.hypot(t.x - template.origin.x, t.y - template.origin.y) / S <= template.size + 1e-9,
    );
  const at10 = (dx: number, elevation: number, id: string) => ({
    id,
    ...at(10 + dx, 10),
    elevation,
  });

  it('takes a cone, line or square as high as it is long, above and below', () => {
    const cone: Template = { shape: 'CONE', origin: at(10, 10), toward: at(20, 10), size: 3 };
    const tokens = [
      at10(1, 0, 'ground'),
      at10(1, 3, 'high'),
      at10(1, 4, 'higher'),
      at10(1, -3, 'deep'),
    ];
    expect(caughtAtHeights(cone, tokens, 'EACH_COUNTS_ONE', flat).map((t) => t.id)).toEqual([
      'ground',
      'high',
      'deep',
    ]);
  });

  it('takes a circle as a ball, as wide at each height as the ruler allows there', () => {
    const circle: Template = { shape: 'CIRCLE', origin: at(10, 10), toward: at(10, 10), size: 2 };
    const tokens = [
      at10(1.9, 0, 'edge'),
      at10(1.9, 1, 'edge up'),
      at10(1, 1, 'near up'),
      at10(0, 2, 'top'),
    ];
    // Each diagonal counts 1: as wide all the way up.
    expect(caughtAtHeights(circle, tokens, 'EACH_COUNTS_ONE', flat).map((t) => t.id)).toEqual([
      'edge',
      'edge up',
      'near up',
      'top',
    ]);
    // As far as it really is: a square up it is 1.7 across; two up, its radius, it is a point, which catches nobody.
    expect(caughtAtHeights(circle, tokens, 'TRUE_DISTANCE', flat).map((t) => t.id)).toEqual([
      'edge',
      'near up',
    ]);
  });

  it('counts from the levels of the PC or NPC it starts from', () => {
    // From a dragon 5 squares up, 2 tall: a cone 2 long reaches from 3 to 8 squares up.
    const breath: Template = {
      shape: 'CONE',
      origin: { ...at(10, 10), size: 2, tokenId: 'dragon', elevation: 5 },
      toward: at(20, 10),
      size: 2,
    };
    const tokens = [at10(1, 0, 'ground'), at10(1, 3, 'tower'), at10(1, 8, 'bird')];
    expect(caughtAtHeights(breath, tokens, 'EACH_COUNTS_ONE', flat).map((t) => t.id)).toEqual([
      'tower',
      'bird',
    ]);
  });
});

describe('on a hex map', () => {
  const POINTY = { ...EACH, shape: 'HEX_POINTY' as const };
  const FLAT = { ...EACH, shape: 'HEX_FLAT' as const };
  const middle = (q: number, r: number, shape: GridShape = 'HEX_POINTY') =>
    hexCentre(shape, { q, r });
  const keysOf = (hexes: readonly Hex[]) => new Set(hexes.map((h) => `${h.q},${h.r}`));
  const hexArea = (template: Partial<Template> & Pick<Template, 'shape'>, rules = POINTY) =>
    templateArea(
      { origin: middle(10, 10), toward: middle(20, 10), size: 2, ...template },
      rules,
      S,
    );

  describe('a circle', () => {
    it('takes the hexes the ruler counts within its size from a hex middle: a hexagon of hexes', () => {
      const area = hexArea({ shape: 'CIRCLE', size: 2 });
      expect(area.keys).toEqual(keysOf(hexesWithin({ q: 10, r: 10 }, 2)));
      expect(area.squares).toHaveLength(19);
      expect(area.apex).toEqual(middle(10, 10));
    });

    it('from where three hexes meet takes those three at size 1', () => {
      const corner = hexCorners('HEX_FLAT', { q: 4, r: 4 })[0];
      const area = templateArea(
        { shape: 'CIRCLE', origin: corner, toward: corner, size: 1 },
        FLAT,
        S,
      );
      expect(area.squares).toHaveLength(3);
      for (const { col, row } of area.squares) {
        expect(hexCorners('HEX_FLAT', { q: col, r: row })).toContainEqual(corner);
      }
    });

    it('from a PC or NPC reaches its size beyond the hexes it stands on, which are not in it', () => {
      const ogre = hexCorners('HEX_POINTY', { q: 10, r: 10 })[1];
      const area = templateArea(
        { shape: 'CIRCLE', origin: { ...ogre, size: 2, tokenId: 'ogre' }, toward: ogre, size: 1 },
        POINTY,
        S,
      );
      const own = hexFootprint('HEX_POINTY', ogre.x, ogre.y, 2);
      expect(own.some((h) => area.keys.has(`${h.q},${h.r}`))).toBe(false);
      // The ring round three hexes: nine.
      expect(area.squares).toHaveLength(9);
    });

    it('is as big as the ruler counts to the hex under the pointer, or with Alt to the pointer', () => {
      const origin = middle(10, 10);
      const pointer = { x: middle(13, 10).x + 10, y: middle(13, 10).y - 5 };
      expect(templateSize('CIRCLE', origin, pointer, POINTY, S, false)).toBe(3);
      const free = templateSize('CIRCLE', origin, pointer, POINTY, S, true);
      expect(free).toBeGreaterThan(3);
      expect(free).toBeLessThan(3.5);
      // From where hexes meet, the hex under the pointer is taken in.
      const corner = hexCorners('HEX_POINTY', { q: 10, r: 10 })[0];
      const size = templateSize('CIRCLE', corner, middle(12, 9), POINTY, S, false);
      const area = templateArea(
        { shape: 'CIRCLE', origin: corner, toward: corner, size },
        POINTY,
        S,
      );
      expect(area.keys.has('12,9')).toBe(true);
    });

    it('is drawn as the hexagon the ruler counts within, its corners the way the neighbours lie', () => {
      const pointy = templateShape(
        { shape: 'CIRCLE', origin: middle(5, 5), toward: middle(5, 5), size: 2 },
        POINTY,
        S,
      );
      expect(pointy).toHaveLength(6);
      expect(pointy[0].x).toBeCloseTo(middle(7, 5).x);
      expect(pointy[0].y).toBeCloseTo(middle(7, 5).y);
      const flatMiddle = middle(5, 5, 'HEX_FLAT');
      const flat = templateShape(
        { shape: 'CIRCLE', origin: flatMiddle, toward: flatMiddle, size: 2 },
        FLAT,
        S,
      );
      const neighbour = middle(7, 5, 'HEX_FLAT');
      expect(flat.some((p) => Math.hypot(p.x - neighbour.x, p.y - neighbour.y) < 1e-6)).toBe(true);
    });
  });

  describe('a cone', () => {
    it('takes the hexes at least half inside it and those its middle line runs through, the same on either side', () => {
      // From a hex's middle, pointing along its row: from that hex's edge, a line the lattice is mirrored across.
      const origin = templateOrigin('CONE', middle(10, 10), [], false, 30, S, 'HEX_POINTY');
      expect(origin).toEqual({ ...middle(10, 10), size: 1 });
      const toward = { x: origin.x + 700, y: origin.y };
      const area = templateArea(
        { shape: 'CONE', origin, toward, size: 4 },
        { ...POINTY, coneDegrees: 60 },
        S,
      );
      expect(area.apex).toEqual({ x: origin.x + S / 2, y: origin.y });
      expect(area.keys.has('10,10')).toBe(false);
      for (let q = 11; q <= 14; q++) {
        expect(area.keys.has(`${q},10`)).toBe(true);
      }
      const mirror = (key: string) => {
        const [q, r] = key.split(',').map(Number);
        const c = hexCentre('HEX_POINTY', { q, r });
        const m = hexAt('HEX_POINTY', c.x, 2 * origin.y - c.y);
        return `${m.q},${m.r}`;
      };
      for (const key of area.keys) {
        expect(area.keys.has(mirror(key))).toBe(true);
      }
      for (const { col, row } of area.squares) {
        const c = hexCentre('HEX_POINTY', { q: col, r: row });
        expect(c.x).toBeGreaterThan(area.apex.x);
        expect(Math.hypot(c.x - area.apex.x, c.y - area.apex.y)).toBeLessThan(4 * S + HEX_RADIUS);
      }
    });

    it('from where hexes meet starts there, taking the hexes it half covers', () => {
      const corner = hexCorners('HEX_POINTY', { q: 10, r: 10 })[2];
      expect(
        templateOrigin('CONE', { x: corner.x + 1, y: corner.y }, [], false, 30, S, 'HEX_POINTY'),
      ).toEqual(corner);
      const area = templateArea(
        { shape: 'CONE', origin: corner, toward: { x: corner.x + 700, y: corner.y }, size: 3 },
        { ...POINTY, coneDegrees: 60 },
        S,
      );
      expect(area.apex).toEqual(corner);
      expect(area.squares.length).toBeGreaterThan(5);
    });

    it('is as long as the pointer is far, in whole hexes across', () => {
      const origin = middle(3, 3);
      expect(
        templateSize('CONE', origin, { x: origin.x + 3.4 * S, y: origin.y }, POINTY, S, false),
      ).toBe(3);
      expect(
        templateSize('LINE', origin, { x: origin.x, y: origin.y + 2.6 * S }, POINTY, S, false),
      ).toBe(3);
    });
  });

  it('takes the hexes at least half inside a line area, a hex wide: from a hex, those of its row beyond it', () => {
    const origin = templateOrigin('LINE', middle(10, 10), [], false, 30, S, 'HEX_POINTY');
    const toward = middle(14, 10);
    const size = templateSize('LINE', origin, toward, POINTY, S, false);
    expect(size).toBe(4);
    const area = hexArea({ shape: 'LINE', origin, toward, size });
    expect(area.keys).toEqual(new Set(['11,10', '12,10', '13,10', '14,10']));
  });

  it('starts a line of fire in the middle of the hex pressed, any other area at the nearer of a middle or corner', () => {
    const c = middle(4, 6);
    expect(
      templateOrigin('LINE_OF_FIRE', { x: c.x + 15, y: c.y + 8 }, [], false, 30, S, 'HEX_POINTY'),
    ).toEqual(c);
    expect(
      templateOrigin('CIRCLE', { x: c.x + 3, y: c.y - 2 }, [], false, 30, S, 'HEX_POINTY'),
    ).toEqual(c);
    const corner = hexCorners('HEX_POINTY', { q: 4, r: 6 })[1];
    expect(
      templateOrigin('CONE', { x: corner.x - 2, y: corner.y + 1 }, [], false, 30, S, 'HEX_POINTY'),
    ).toEqual(corner);
  });

  it('catches the PCs and NPCs with a hex of theirs in it', () => {
    const area = hexArea({ shape: 'CIRCLE', size: 1 });
    const goblin = { id: 'g', x: middle(11, 10).x, y: middle(11, 10).y, size: 1 };
    const far = { id: 'f', x: middle(15, 10).x, y: middle(15, 10).y, size: 1 };
    const ogreAt = hexCorners('HEX_POINTY', { q: 12, r: 10 })[4];
    const ogre = { id: 'o', ...ogreAt, size: 2 };
    expect(
      tokensInside(area, [goblin, far, ogre], undefined, S, 'HEX_POINTY').map((t) => t.id),
    ).toEqual(['g', 'o']);
  });

  it('ends a line of fire on the middle of the hex aimed at, counting hexes', () => {
    const line = lineOfFireTo(
      middle(2, 2),
      { x: middle(6, 2).x + 12, y: middle(6, 2).y - 9 },
      [],
      false,
      'ALTERNATE',
      30,
      S,
      'HEX_POINTY',
    );
    expect(line).toEqual({ toward: middle(6, 2), size: 4 });
  });
});
