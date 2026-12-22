import type { MapObject } from '../core/models';
import type { Point } from '../core/point';
import { SQUARE_PX } from './board-growth';
import type { ObjectFootprint } from './geometry';
import type { BoardBox, Rect } from './rect';

/**
 * The ground an object takes on the board, as it is turned about its center: the box around it and its outline. Sizes
 * are in squares, {@code square} the size of a square in board pixels.
 */

/** How many sides a round object's disc is taken for, as an outline. */
const DISC_SIDES = 24;

/** The size of a turn's cosine and sine, for the box around what is turned. */
function turnedCosSin(rotation: number): [number, number] {
  const radians = (rotation * Math.PI) / 180;
  return [Math.abs(Math.cos(radians)), Math.abs(Math.sin(radians))];
}

/**
 * Half the width and height of the box along the axes around an object's rectangle as it is turned, in board pixels.
 * A round object is taken as its rectangle too (see {@link objectBounds} for its disc).
 */
export function rotatedHalfExtents(
  object: Pick<ObjectFootprint, 'width' | 'height' | 'rotation'>,
  square: number,
): { halfWidth: number; halfHeight: number } {
  const [cos, sin] = turnedCosSin(object.rotation);
  const w = (object.width * square) / 2;
  const h = (object.height * square) / 2;
  return { halfWidth: w * cos + h * sin, halfHeight: w * sin + h * cos };
}

/**
 * The smallest box along the axes that holds the object, turned as it is, in board pixels: around its rectangle, or
 * around its disc when it is round.
 */
export function objectBounds(object: ObjectFootprint, square: number): BoardBox {
  const radius = (object.width * square) / 2;
  const { halfWidth, halfHeight } = object.round
    ? { halfWidth: radius, halfHeight: radius }
    : rotatedHalfExtents(object, square);
  return {
    left: object.x - halfWidth,
    top: object.y - halfHeight,
    right: object.x + halfWidth,
    bottom: object.y + halfHeight,
  };
}

/**
 * The box an object covers, turned as it is, around its center, in board pixels, for finding free places among
 * objects. A round object is taken as its rectangle.
 */
export function objectRect(o: Pick<MapObject, 'x' | 'y' | 'width' | 'height' | 'rotation'>): Rect {
  const [cos, sin] = turnedCosSin(o.rotation);
  const width = (o.width * cos + o.height * sin) * SQUARE_PX;
  const height = (o.width * sin + o.height * cos) * SQUARE_PX;
  return { x: o.x - width / 2, y: o.y - height / 2, width, height };
}

/**
 * The outline of an object as it is turned, in board pixels: the corners of its rectangle, or for a round object its
 * disc taken as {@link DISC_SIDES} corners, in order round it.
 */
export function objectOutline(object: ObjectFootprint, square: number): Point[] {
  const radians = (object.rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const w = (object.width * square) / 2;
  const h = (object.height * square) / 2;
  const local: Point[] = object.round
    ? Array.from({ length: DISC_SIDES }, (_, i) => {
        const a = (2 * Math.PI * i) / DISC_SIDES;
        return { x: Math.cos(a) * w, y: Math.sin(a) * w };
      })
    : [
        { x: -w, y: -h },
        { x: w, y: -h },
        { x: w, y: h },
        { x: -w, y: h },
      ];
  return local.map((p) => ({
    x: object.x + p.x * cos - p.y * sin,
    y: object.y + p.x * sin + p.y * cos,
  }));
}
