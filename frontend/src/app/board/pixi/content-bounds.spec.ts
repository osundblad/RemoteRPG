import { describe, expect, it } from 'vitest';
import { Floor, MapObject, Note, Stroke, Token, Wall } from '../../core/models';
import { contentBoundsOf, rotatedHalfExtents } from './content-bounds';

const empty = {
  tokens: [] as Token[],
  notes: [] as Note[],
  objects: [] as MapObject[],
  walls: [] as Wall[],
  strokes: [] as Stroke[],
  floors: [] as Floor[],
};

/** An object of {@code width} by {@code height} squares at (x, y), turned by {@code rotation}. */
function object(x: number, y: number, width: number, height: number, rotation = 0): MapObject {
  return { id: 'o', x, y, width, height, rotation } as MapObject;
}

describe('content bounds', () => {
  it('is null for an empty board', () => {
    expect(contentBoundsOf(empty)).toBeNull();
  });

  it('covers the tokens and notes by their size', () => {
    const bounds = contentBoundsOf({
      ...empty,
      tokens: [{ x: 100, y: 100 } as Token],
      notes: [{ x: 300, y: 200 } as Note],
    });
    expect(bounds).toEqual({ minX: 72, minY: 72, maxX: 315, maxY: 219 });
    expect(contentBoundsOf({ ...empty, tokens: [{ x: 100, y: 100, size: 3 } as Token] })).toEqual({
      minX: 16,
      minY: 16,
      maxX: 184,
      maxY: 184,
    });
  });

  it('covers the walls and every point of the drawings', () => {
    const bounds = contentBoundsOf({
      ...empty,
      walls: [{ x1: 50, y1: 400, x2: -20, y2: 300 } as Wall],
      strokes: [{ points: [10, 10, 500, -40, 30, 30] } as Stroke],
    });
    expect(bounds).toEqual({ minX: -20, minY: -40, maxX: 500, maxY: 400 });
  });

  it("leaves out the map's picture, the background that the board's edge cuts off", () => {
    // Only what is placed on the board counts, whatever the picture is and wherever it lies.
    const placed = { ...empty, tokens: [{ x: 100, y: 100 } as Token] };
    expect(
      contentBoundsOf({
        ...placed,
        imageScale: 2,
        imageOffsetX: -700,
        imageOffsetY: 35,
      } as typeof placed),
    ).toEqual(contentBoundsOf(placed));
  });

  it('covers an object as it is turned', () => {
    expect(rotatedHalfExtents(object(0, 0, 2, 1))).toEqual({ halfWidth: 70, halfHeight: 35 });
    const turned = rotatedHalfExtents(object(0, 0, 2, 1, 90));
    expect(turned.halfWidth).toBeCloseTo(35);
    expect(turned.halfHeight).toBeCloseTo(70);
    const bounds = contentBoundsOf({ ...empty, objects: [object(200, 100, 2, 1, 90)] });
    expect(bounds?.minX).toBeCloseTo(165);
    expect(bounds?.maxY).toBeCloseTo(170);
  });

  it('covers the floors', () => {
    expect(
      contentBoundsOf({ ...empty, floors: [{ points: [10, 20, 80, 20, 45, 300] } as Floor] }),
    ).toEqual({ minX: 10, minY: 20, maxX: 80, maxY: 300 });
  });
});
