import type { HexLand } from './land';
import { LandGrid, LineKind, SIDES } from './land-grid';

/** What is in a hex, by its number. */
export type LandAt = (index: number) => HexLand;

/** Whether there is a river along the side between two neighbors, or a road from the middle of one to the other's. */
export function hasLine(grid: LandGrid, at: LandAt, a: number, b: number, kind: LineKind): boolean {
  const place = grid.between(a, b, kind);
  return !!place && (at(place.index).lines & place.bit) !== 0;
}

/** Whether a road runs along a side of the hex, counted on round it from any number. */
export function hasSideRoad(land: HexLand, side: number): boolean {
  return ((land.sideRoads >> sideNumber(side)) & 1) === 1;
}

/** A side of a hex by its number, when counted on or back round it. */
export function sideNumber(side: number): number {
  return ((side % SIDES) + SIDES) % SIDES;
}

/**
 * The corners of {@code a} (as hexCorners numbers them) where a road along its sides goes on along those of {@code b},
 * the hex past {@code side}. Where a river runs between them, a road that crosses it does, over a bridge, but not one
 * that runs along it, which stays on its bank. The server's TravelMap says the same.
 */
export function sideRoadsMeet(
  grid: LandGrid,
  at: LandAt,
  a: number,
  b: number,
  side: number,
): number[] {
  const landA = at(a);
  const landB = at(b);
  if (!landA.sideRoads || !landB.sideRoads) {
    return [];
  }
  const river = hasLine(grid, at, a, b, 'river');
  const alongA = hasSideRoad(landA, side);
  const alongB = hasSideRoad(landB, side + 3);
  return [
    { corner: side + 2, otherA: side + 1, otherB: side + 2 },
    { corner: side + 1, otherA: side - 1, otherB: side + 4 },
  ]
    .filter(({ otherA, otherB }) => {
      const onA = hasSideRoad(landA, otherA);
      const onB = hasSideRoad(landB, otherB);
      return river ? !alongA && !alongB && onA && onB : (alongA || onA) && (alongB || onB);
    })
    .map(({ corner }) => corner % SIDES);
}

/** Whether a road leads from a hex to the one next to it: from middle to middle, or along their sides. */
export function hasRoad(grid: LandGrid, at: LandAt, a: number, b: number): boolean {
  return (
    hasLine(grid, at, a, b, 'road') || sideRoadsMeet(grid, at, a, b, grid.sideTo(a, b)).length > 0
  );
}
