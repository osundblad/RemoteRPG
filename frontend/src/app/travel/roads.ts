import type { HexLand } from './land';
import { LandGrid, LineKind, SIDES } from './land-grid';

/** What is in a hex, by its number. */
export type LandAt = (index: number) => HexLand;

/** Whether there is a river along the side between two neighbors, or a road from the middle of one to the other's. */
export function hasLine(grid: LandGrid, at: LandAt, a: number, b: number, kind: LineKind): boolean {
  const place = grid.between(a, b, kind);
  return !!place && (at(place.index).lines & place.bit) !== 0;
}

/** A side or corner of a hex by its number, when counted on or back round it. */
export function sideNumber(side: number): number {
  return ((side % SIDES) + SIDES) % SIDES;
}

/**
 * The roads inside a hex, as bits of its {@code sideRoads}: half of a side, from its first corner to where a road through
 * the hexes crosses it, the half from there to its second corner, and the way from a corner in to the middle.
 */
export const firstHalf = (side: number): number => 1 << sideNumber(side);
export const secondHalf = (side: number): number => 1 << (8 + sideNumber(side));
export const wayIn = (corner: number): number => 1 << (16 + sideNumber(corner));

/** A road along all of a side: both its halves. */
export const wholeSide = (side: number): number => firstHalf(side) | secondHalf(side);

/** All the roads inside a hex that come to one of its corners: along either side there, and from the middle. */
export const atCorner = (corner: number): number =>
  firstHalf(corner - 1) | secondHalf(corner - 2) | wayIn(corner);

/**
 * The corners of {@code a} (as hexCorners numbers them) where a road inside it goes on inside {@code b}, the hex past
 * {@code side}. Where a river runs between them, a road that crosses it does, over a bridge, but not one that runs along
 * it, which stays on its bank. The server's TravelMap says the same.
 */
export function sideRoadsMeet(
  grid: LandGrid,
  at: LandAt,
  a: number,
  b: number,
  side: number,
): number[] {
  const roadsA = at(a).sideRoads;
  const roadsB = at(b).sideRoads;
  if (!roadsA || !roadsB) {
    return [];
  }
  const river = hasLine(grid, at, a, b, 'river');
  return [side + 2, side + 1]
    .filter((corner) => {
      const hereA = roadsA & atCorner(corner);
      const hereB = roadsB & atCorner(cornerPast(side, corner));
      const along = (hereA & wholeSide(side)) | (hereB & wholeSide(side + 3));
      return !!hereA && !!hereB && !(river && along);
    })
    .map(sideNumber);
}

/** The number the hex past a side gives to a corner the two share. */
export function cornerPast(side: number, corner: number): number {
  return sideNumber(2 * side - corner);
}

/** Whether a road leads from a hex to the one next to it: from middle to middle, or by the roads inside them. */
export function hasRoad(grid: LandGrid, at: LandAt, a: number, b: number): boolean {
  return (
    hasLine(grid, at, a, b, 'road') || sideRoadsMeet(grid, at, a, b, grid.sideTo(a, b)).length > 0
  );
}
