import { insideObject } from '../board/geometry';
import type { PreviewFrame } from './object-renderer';
import { Point } from './shapes';

/**
 * The sample PC shown with a layered object (a building's roof, a tree's crown over the tokens), dragged over it to try
 * how it looks to the players: under it, the picture over the tokens fading. Where it is, is in squares from the object's middle.
 */

/** How far the sample token reaches from its middle, in squares. */
export const TOKEN_RADIUS = 0.4;
/** How far outside the object it starts. */
const BESIDE = 0.75;
/** How many squares more than the object a preview shows, for the token to stand beside it. */
const ROOM = 3;

/** An object's size, in squares. */
interface Size {
  width: number;
  height: number;
}

/** Where the token stands to begin with: just outside the object, to its right. */
export function tokenStart(spec: Size): Point {
  return { x: spec.width / 2 + BESIDE, y: 0 };
}

/** The token kept whole within what the preview shows. */
export function tokenWithin(token: Point, frame: PreviewFrame): Point {
  const kept = (at: number, start: number, middle: number) =>
    Math.max(
      start - middle + TOKEN_RADIUS,
      Math.min(start - middle + frame.squares - TOKEN_RADIUS, at),
    );
  return { x: kept(token.x, frame.left, frame.x), y: kept(token.y, frame.top, frame.y) };
}

/** What a preview shows of an object and some room round it for the token; the squares' lines from its corner. */
export function frameWithRoom(spec: Size): PreviewFrame {
  const squares = Math.max(spec.width, spec.height) + ROOM;
  const [x, y] = [spec.width / 2, spec.height / 2];
  return { squares, left: x - squares / 2, top: y - squares / 2, x, y };
}

/** Whether the token is over the object, as the board has it: the picture over the tokens is see-through then. */
export function tokenOver(token: Point, spec: Size & { round: boolean }): boolean {
  return insideObject({ ...spec, x: 0, y: 0, rotation: 0 }, token.x, token.y, 1);
}
