import { describe, expect, it } from 'vitest';
import { Floor, MapObject, Note, Stroke, Token, Wall } from '../../core/models';
import { contentBoundsOf } from './content-bounds';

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
    expect(bounds).toEqual({ left: 72, top: 72, right: 315, bottom: 219 });
    expect(contentBoundsOf({ ...empty, tokens: [{ x: 100, y: 100, size: 3 } as Token] })).toEqual({
      left: 16,
      top: 16,
      right: 184,
      bottom: 184,
    });
  });

  it('covers the walls and every point of the drawings', () => {
    const bounds = contentBoundsOf({
      ...empty,
      walls: [{ x1: 50, y1: 400, x2: -20, y2: 300 } as Wall],
      strokes: [{ points: [10, 10, 500, -40, 30, 30] } as Stroke],
    });
    expect(bounds).toEqual({ left: -20, top: -40, right: 500, bottom: 400 });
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
    const bounds = contentBoundsOf({ ...empty, objects: [object(200, 100, 2, 1, 90)] });
    expect(bounds?.left).toBeCloseTo(165);
    expect(bounds?.bottom).toBeCloseTo(170);
  });

  it('covers the floors', () => {
    expect(
      contentBoundsOf({ ...empty, floors: [{ points: [10, 20, 80, 20, 45, 300] } as Floor] }),
    ).toEqual({ left: 10, top: 20, right: 80, bottom: 300 });
  });
});
