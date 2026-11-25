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
  imageScale: 1,
  imageOffsetX: 0,
  imageOffsetY: 0,
};

/** An object of {@code width} by {@code height} squares at (x, y), turned by {@code rotation}. */
function object(x: number, y: number, width: number, height: number, rotation = 0): MapObject {
  return { id: 'o', x, y, width, height, rotation } as MapObject;
}

describe('content bounds', () => {
  it('is null for an empty board', () => {
    expect(contentBoundsOf(empty, null)).toBeNull();
  });

  it('covers the tokens and notes by their size', () => {
    const bounds = contentBoundsOf(
      {
        ...empty,
        tokens: [{ x: 100, y: 100 } as Token],
        notes: [{ x: 300, y: 200 } as Note],
      },
      null,
    );
    expect(bounds).toEqual({ minX: 72, minY: 72, maxX: 315, maxY: 219 });
  });

  it('covers the walls and every point of the drawings', () => {
    const bounds = contentBoundsOf(
      {
        ...empty,
        walls: [{ x1: 50, y1: 400, x2: -20, y2: 300 } as Wall],
        strokes: [{ points: [10, 10, 500, -40, 30, 30] } as Stroke],
      },
      null,
    );
    expect(bounds).toEqual({ minX: -20, minY: -40, maxX: 500, maxY: 400 });
  });

  it('covers the picture as it is scaled and placed', () => {
    const bounds = contentBoundsOf(
      { ...empty, imageScale: 2, imageOffsetX: -70, imageOffsetY: 35 },
      { width: 100, height: 50 },
    );
    expect(bounds).toEqual({ minX: -70, minY: 35, maxX: 130, maxY: 135 });
  });

  it('covers an object as it is turned', () => {
    expect(rotatedHalfExtents(object(0, 0, 2, 1))).toEqual({ halfWidth: 70, halfHeight: 35 });
    const turned = rotatedHalfExtents(object(0, 0, 2, 1, 90));
    expect(turned.halfWidth).toBeCloseTo(35);
    expect(turned.halfHeight).toBeCloseTo(70);
    const bounds = contentBoundsOf({ ...empty, objects: [object(200, 100, 2, 1, 90)] }, null);
    expect(bounds?.minX).toBeCloseTo(165);
    expect(bounds?.maxY).toBeCloseTo(170);
  });

  it('covers the floors', () => {
    expect(
      contentBoundsOf({ ...empty, floors: [{ points: [10, 20, 80, 20, 45, 300] } as Floor] }, null),
    ).toEqual({ minX: 10, minY: 20, maxX: 80, maxY: 300 });
  });
});
