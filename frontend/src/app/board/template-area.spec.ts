import { describe, expect, it } from 'vitest';
import type { Diagonals, Token } from '../core/models';
import {
  apexOf,
  areaOutline,
  MAX_TEMPLATE_SQUARES,
  Template,
  TemplateArea,
  templateArea,
  templateOrigin,
  templateSize,
  tokensInside,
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
    it('catches what the ruler says is within its radius: a block, when each diagonal counts 1', () => {
      // Round a grid corner, 2 squares: 4×4 squares, 3 m across in 1.5 m squares as a 3 m radius should be.
      expect(picture(area({ shape: 'CIRCLE' }))).toEqual(['####', '####', '####', '####']);
    });

    it('is an octagon when every other diagonal counts 2, and with true distance', () => {
      const octagon = ['.##.', '####', '####', '.##.'];
      expect(picture(area({ shape: 'CIRCLE' }, ALTERNATE))).toEqual(octagon);
      expect(picture(area({ shape: 'CIRCLE' }, TRUE))).toEqual(octagon);
    });

    it('grows out from the footprint of the PC or NPC it starts from, leaving its squares out', () => {
      // A token of one square in square (10, 10), 1 square round it.
      const one = area({ shape: 'CIRCLE', origin: { ...at(10.5, 10.5), size: 1 }, size: 1 });
      expect(picture(one)).toEqual(['###', '#.#', '###']);
      // A token of 3×3: "within 1 square of the dragon" is the ring round it, 5×5 less its 3×3.
      const dragon = area({ shape: 'CIRCLE', origin: { ...at(11.5, 11.5), size: 3 }, size: 1 });
      expect(picture(dragon)).toEqual(['#####', '#...#', '#...#', '#...#', '#####']);
      expect(dragon.squares).toHaveLength(16);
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

    it('is a quarter circle at 90°: 2, 4 squares across from a corner', () => {
      const cone = area(
        { shape: 'CONE', origin: at(10, 10), toward: at(20, 10), size: 2 },
        { ...EACH, coneDegrees: 90 },
      );
      expect(picture(cone)).toEqual(['.#', '##', '##', '.#']);
    });

    it('reaches as far as the ruler counts, pointing along a diagonal too', () => {
      const cone = area({ shape: 'CONE', origin: at(10, 10), toward: at(20, 20), size: 3 });
      // Each diagonal counting 1, nothing beyond 3 squares in either direction.
      for (const { col, row } of cone.squares) {
        expect(Math.max(col - 9, row - 9)).toBeLessThanOrEqual(3);
      }
      expect(cone.keys.has('12,12')).toBe(true); // straight along it
      // The same either side of the diagonal.
      for (const { col, row } of cone.squares) {
        expect(cone.keys.has(`${row},${col}`)).toBe(true);
      }
    });

    it('starts at the edge of the token it is pressed on, which is not in it', () => {
      const dragon = { ...at(11.5, 11.5), size: 3, tokenId: 'dragon' };
      expect(apexOf(dragon, at(30, 11.5), S)).toEqual(at(13, 11.5));
      expect(apexOf(dragon, at(30, 30), S)).toEqual(at(13, 13));
      const cone = area({ shape: 'CONE', origin: dragon, toward: at(30, 11.5), size: 2 });
      expect(cone.squares.every((s) => s.col >= 13)).toBe(true);
      expect(cone.keys.has('13,11')).toBe(true);
    });

    it('is measured with true distance by its true length', () => {
      const cone = area(
        { shape: 'CONE', origin: at(10, 10.5), toward: at(20, 10.5), size: 4 },
        TRUE,
      );
      expect(Math.max(...cone.squares.map((s) => s.col))).toBe(13);
    });
  });

  describe('a line area', () => {
    it('is a square wide, from the middle of a side', () => {
      expect(
        picture(area({ shape: 'LINE', origin: at(10, 10.5), toward: at(20, 10.5), size: 4 })),
      ).toEqual(['####']);
    });

    it('takes the squares along a diagonal, as long as the ruler counts', () => {
      const line = area({ shape: 'LINE', origin: at(10, 10), toward: at(20, 20), size: 3 });
      expect(picture(line)).toEqual(['#..', '.#.', '..#']);
    });

    it('goes the way it points, and nowhere behind', () => {
      const line = area({ shape: 'LINE', origin: at(10, 10.5), toward: at(0, 10.5), size: 2 });
      expect(line.squares.map((s) => s.col).sort()).toEqual([8, 9]);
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
      templateOrigin('CONE', at(5.5, 5.5), [{ ...at(5.5, 5.5), size: 0.5 }], false, 30, S),
    ).toEqual({
      ...at(5.5, 5.5),
      size: 1,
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

describe('areaOutline', () => {
  it('is the sides of its squares on its edge', () => {
    expect(areaOutline(area({ shape: 'SQUARE', toward: at(20, 20), size: 1 }), S)).toHaveLength(4);
    const block = area({ shape: 'SQUARE', toward: at(20, 20), size: 2 });
    const outline = areaOutline(block, S);
    expect(outline).toHaveLength(8);
    expect(outline).toContainEqual({ x1: 10 * S, y1: 10 * S, x2: 11 * S, y2: 10 * S });
  });
});

describe('tokensInside', () => {
  const token = (id: string, x: number, y: number, size = 1) =>
    ({ id, type: 'NPC', ...at(x, y), size }) as Pick<Token, 'id' | 'type' | 'x' | 'y' | 'size'>;

  it('takes those with any square of their footprint in the area, but the one it starts from', () => {
    const circle = area({ shape: 'CIRCLE', size: 2 }); // columns and rows 8 to 11
    const inside = tokensInside(
      circle,
      [
        token('orc', 9.5, 9.5),
        token('far', 15.5, 15.5),
        // A 3×3 ogre whose corner square (11, 11) is in.
        token('ogre', 12.5, 12.5, 3),
        token('caster', 10.5, 10.5),
      ],
      'caster',
      S,
    );
    expect(inside.map((t) => t.id)).toEqual(['orc', 'ogre']);
  });
});
