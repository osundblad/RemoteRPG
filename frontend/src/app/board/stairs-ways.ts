import { hexAt, hexCenter, isHexes } from '../core/hexes';
import type { GridShape, MapObject, StairsGoing, Token } from '../core/models';
import type { Point } from '../core/point';
import { footprintSquares, sizeOf } from '../core/token-size';
import { SQUARE_PX } from './board-growth';
import { insideObject } from './geometry';
import { isOnlyObstacle, seeThrough } from './object-alpha';
import type { Rect } from './rect';

/** The most characters a tag has, as the server allows. */
export const MAX_STAIRS_TAG = 4;

/** The two ways, up first, as they are listed. */
export const STAIRS_WAYS: readonly StairsGoing[] = ['UP', 'DOWN'];

/** The way as a word: "up" or "down". */
export function wayWord(way: StairsGoing): 'up' | 'down' {
  return way === 'UP' ? 'up' : 'down';
}

/** What two tags are compared by: the same whatever their case, and however their accents are written. */
export function stairsKey(tag: string): string {
  return tag.trim().normalize('NFC').toUpperCase();
}

/** The object's tag for the way; undefined when it does not go that way, empty when the viewer is not told it. */
export function tagOf(object: MapObject, way: StairsGoing): string | undefined {
  const known = way === 'UP' ? object.stairs?.up : object.stairs?.down;
  return known ? (known.tag ?? '') : undefined;
}

/**
 * The object's name for the GM, with where it goes unless that is in the name already: "Stairs up A", "Ladder up B and
 * down A". Players get the name alone, as they are not told the tags.
 */
export function stairsName(object: MapObject): string {
  const name = object.name ?? '';
  const ways = STAIRS_WAYS.filter((way) => tagOf(object, way)).map(
    (way) => `${wayWord(way)} ${tagOf(object, way)}`,
  );
  return ways.every((way) => name.includes(way)) ? name : `${name} ${ways.join(' and ')}`;
}

/** Whether the object leads anywhere as stairs, or would with a match. */
export function isStairs(object: MapObject): boolean {
  return STAIRS_WAYS.some((way) => tagOf(object, way) !== undefined);
}

/** The keys of the tags the object has. */
function keysOf(object: MapObject): string[] {
  return STAIRS_WAYS.map((way) => tagOf(object, way))
    .filter((tag) => !!tag)
    .map((tag) => stairsKey(tag!));
}

/** The other object of the map with the tag, whichever way it goes; undefined without one. */
export function withTag(
  objects: readonly MapObject[],
  tag: string,
  except: string,
): MapObject | undefined {
  const key = stairsKey(tag);
  return key ? objects.find((o) => o.id !== except && keysOf(o).includes(key)) : undefined;
}

/** A way that a PC or NPC may take from where it stands. */
export interface WayChoice {
  objectId: string;
  way: StairsGoing;
  /** Whether other stairs on the map have its tag; a player is only told of ways that work. */
  works: boolean;
  /** The tag, for the GM; empty for a player. */
  tag: string;
}

/**
 * The ways the object goes. {@code gm}: the GM's own view, where a way without a match is among them, not working; a
 * player's (and the player view) has the ways of stairs shown to the players that work.
 */
export function waysOf(object: MapObject, objects: readonly MapObject[], gm: boolean): WayChoice[] {
  if (!gm && !object.revealed) {
    return [];
  }
  return STAIRS_WAYS.flatMap((way) => {
    const tag = tagOf(object, way);
    if (tag === undefined) {
      return [];
    }
    const works = !tag || !!withTag(objects, tag, object.id);
    return works || gm ? [{ objectId: object.id, way, works, tag }] : [];
  });
}

/**
 * Whether the token stands on the object, as the server decides it: its center is on it, or it covers the object's (a
 * large one on small stairs has its center on a corner beside them).
 */
export function standsOn(token: Pick<Token, 'x' | 'y' | 'size'>, object: MapObject): boolean {
  const half = (footprintSquares(sizeOf(token)) * SQUARE_PX) / 2;
  return (
    insideObject(object, token.x, token.y, SQUARE_PX) ||
    (Math.abs(token.x - object.x) < half && Math.abs(token.y - object.y) < half)
  );
}

/** The ways a token may take from where it stands: those of the topmost stairs under it, one that works first. */
export function waysFrom(
  token: Pick<Token, 'x' | 'y' | 'size'>,
  objects: readonly MapObject[],
  gm: boolean,
): WayChoice[] {
  const under = objects
    .filter((o) => isStairs(o) && standsOn(token, o))
    .map((o) => waysOf(o, objects, gm))
    .filter((ways) => ways.length)
    .reverse(); // the map keeps them bottom first
  return under.find((ways) => ways.some((w) => w.works)) ?? under[0] ?? [];
}

/** The first letter no stairs on the map have: A to Z, then AA, AB and on. {@code taken}: tags about to be used. */
export function freeTag(objects: readonly MapObject[], taken: readonly string[] = []): string {
  const used = new Set([...objects.flatMap(keysOf), ...taken.map(stairsKey)]);
  for (let n = 0; ; n++) {
    const last = String.fromCharCode(65 + (n % 26));
    const tag = n < 26 ? last : String.fromCharCode(64 + Math.floor(n / 26)) + last;
    if (!used.has(tag)) {
      return tag;
    }
  }
}

/** The longest side stairs clicked with the + Stairs tool have, in squares: more is a house or a floor around them. */
const LONGEST_STAIRS = 12;
/** And the longest their shorter side is. */
const WIDEST_STAIRS = 6;

/**
 * The object a click with the + Stairs tool takes as stairs: one that is stairs already, or else the topmost under it
 * that could be: not darkness, a crown or roof over the tokens, or something as large as a house.
 */
export function stairsAt(objects: readonly MapObject[], at: Point): MapObject | null {
  const under = objects.filter((o) => insideObject(o, at.x, at.y, SQUARE_PX)).reverse();
  return (
    under.find(isStairs) ??
    under.find(
      (o) =>
        o.visionLimit === null &&
        (o.imageId || !o.overheadImageId) &&
        !isOnlyObstacle(o) &&
        Math.max(o.width, o.height) <= LONGEST_STAIRS &&
        Math.min(o.width, o.height) <= WIDEST_STAIRS,
    ) ??
    null
  );
}

/** The middle of the square or hex clicked, where stairs made on the bare map go. */
export function stairsSpot(shape: GridShape | null | undefined, at: Point): Point {
  if (isHexes(shape)) {
    const { x, y } = hexCenter(shape, hexAt(shape, at.x, at.y));
    return { x, y };
  }
  const middle = (v: number) => (Math.floor(v / SQUARE_PX) + 0.5) * SQUARE_PX;
  return { x: middle(at.x), y: middle(at.y) };
}

/**
 * Whether the object shows nothing of itself: stairs made on the bare map, over some drawn in its picture. The GM gets
 * a mark for them, and the players' list of objects leaves them out.
 */
export function isOnlyStairs(object: MapObject): boolean {
  return (
    isStairs(object) &&
    !object.imageId &&
    !object.overheadImageId &&
    !object.light &&
    seeThrough(object)
  );
}

/** What the tip of stairs says: which ways they go, and how to use them. */
export function stairsTip(ways: readonly WayChoice[], gm: boolean): string {
  const words = ways.map((w) => wayWord(w.way)).join(' and ');
  return `Stairs ${words}. Put ${gm ? 'a PC or NPC' : 'your PC'} here to use them.`;
}

/** The space between a token and the buttons beside it, in screen pixels. */
const GAP = 8;

/**
 * Where the buttons of a token on stairs go, in canvas pixels (their top left corner): to its right, or where they do
 * not fit in the {@code area} in sight to its left, above or below it. Null while the token is out of sight.
 */
export function besideToken(
  center: Point,
  radius: number,
  size: { width: number; height: number },
  area: Rect,
): Point | null {
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  if (center.x < area.x || center.x > right || center.y < area.y || center.y > bottom) {
    return null;
  }
  const keep = (v: number, from: number, to: number) => Math.max(from, Math.min(to, v));
  const y = keep(center.y - size.height / 2, area.y, bottom - size.height);
  if (center.x + radius + GAP + size.width <= right) {
    return { x: center.x + radius + GAP, y };
  }
  if (center.x - radius - GAP - size.width >= area.x) {
    return { x: center.x - radius - GAP - size.width, y };
  }
  const x = keep(center.x - size.width / 2, area.x, right - size.width);
  const above = center.y - radius - GAP - size.height;
  return above >= area.y
    ? { x, y: above }
    : { x, y: Math.min(center.y + radius + GAP, bottom - size.height) };
}
