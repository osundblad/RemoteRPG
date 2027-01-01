import { HEX_WIDTH, hexCenter, hexCorners, HexPoint } from '../core/hexes';
import type { TravelSite } from '../core/models';
import type { Point } from '../core/point';
import { LandGrid, SIDES } from './land-grid';
import {
  cornerPast,
  firstHalf,
  hasLine,
  LandAt,
  secondHalf,
  sideRoadsMeet,
  wayIn,
  wholeSide,
} from './roads';
import { placePoint } from './site-places';

/** A straight piece of a road, by its ends. */
export type Piece = readonly [HexPoint, HexPoint];

/** Where a road goes over a river: the middle of the bridge, and the way the road runs there, of length 1. */
export interface Bridge {
  readonly at: HexPoint;
  readonly along: HexPoint;
}

/** How far inside its hex a road along a side runs, in board pixels: beside a river there, not on it. */
const INSET = 8;
/** A site this near a road, in board pixels, stands on it. */
const ON_ROAD = 3;

/** The road along a side of a hex: those of sides next to each other hang together. */
export function sidePiece(grid: LandGrid, hex: number, side: number): Piece {
  return [innerCorner(grid, hex, side + 1), innerCorner(grid, hex, side + 2)];
}

/** Where a road through the hexes crosses the one along a side of a hex. */
export function crossing(grid: LandGrid, hex: number, side: number): HexPoint {
  const [from, to] = sidePiece(grid, hex, side);
  return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
}

/** The roads inside a hex, each with its bits (see roads.ts): along a side all of it, or half when only that is there. */
export function insidePieces(
  grid: LandGrid,
  hex: number,
  sideRoads: number,
): { bits: number; line: Piece }[] {
  const pieces: { bits: number; line: Piece }[] = [];
  for (let i = 0; sideRoads && i < SIDES; i++) {
    const along = sideRoads & wholeSide(i);
    if (along) {
      const [from, to] = sidePiece(grid, hex, i);
      const middle = crossing(grid, hex, i);
      pieces.push({
        bits: along,
        line: [along & firstHalf(i) ? from : middle, along & secondHalf(i) ? to : middle],
      });
    }
    if (sideRoads & wayIn(i)) {
      const middle = hexCenter(grid.shape, grid.hex(hex));
      pieces.push({ bits: wayIn(i), line: [innerCorner(grid, hex, i), middle] });
    }
  }
  return pieces;
}

/** Where the roads that come to a corner of the hex meet, inside it. */
function innerCorner(grid: LandGrid, hex: number, corner: number): HexPoint {
  const middle = hexCenter(grid.shape, grid.hex(hex));
  const { x, y } = hexCorners(grid.shape, grid.hex(hex))[corner % SIDES];
  const inward = 1 - INSET / (HEX_WIDTH / 2);
  return { x: middle.x + (x - middle.x) * inward, y: middle.y + (y - middle.y) * inward };
}

/**
 * The roads of the {@code hexes} of a land, and the bridges where they go over a river. What lies between two hexes is
 * one's alone, so that the roads of all parts of a land are all of its roads, each once.
 */
export function roadLines(
  grid: LandGrid,
  at: LandAt,
  hexes: Iterable<number>,
): { pieces: Piece[]; bridges: Bridge[] } {
  const pieces: Piece[] = [];
  const bridges: Bridge[] = [];
  const add = (piece: Piece, overRiver: boolean) => {
    pieces.push(piece);
    if (overRiver) {
      bridges.push(bridgeOn(piece));
    }
  };
  for (const hex of hexes) {
    const land = at(hex);
    insidePieces(grid, hex, land.sideRoads).forEach(({ line }) => add(line, false));
    // What lies between two hexes belongs to the first three sides of one of them.
    for (let side = 0; (land.sideRoads || land.lines) && side < SIDES / 2; side++) {
      const next = grid.next(hex, side);
      if (next < 0) {
        continue;
      }
      const river = hasLine(grid, at, hex, next, 'river');
      if (hasLine(grid, at, hex, next, 'road')) {
        add([hexCenter(grid.shape, grid.hex(hex)), hexCenter(grid.shape, grid.hex(next))], river);
      }
      for (const corner of sideRoadsMeet(grid, at, hex, next, side)) {
        const there = innerCorner(grid, next, cornerPast(side, corner));
        add([innerCorner(grid, hex, corner), there], river);
      }
    }
  }
  return { pieces, bridges };
}

function bridgeOn([from, to]: Piece): Bridge {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return {
    at: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
    along: { x: (to.x - from.x) / length, y: (to.y - from.y) / length },
  };
}

/** The short piece of road from a site's sign to the nearest road in its hex; null for none, or when it stands on one. */
export function siteRoad(
  grid: LandGrid,
  at: LandAt,
  site: Pick<TravelSite, 'hex' | 'place'>,
): Piece | null {
  const { hex } = site;
  const middle = hexCenter(grid.shape, grid.hex(hex));
  const inside: Piece[] = insidePieces(grid, hex, at(hex).sideRoads).map(({ line }) => line);
  for (let side = 0; side < SIDES; side++) {
    const next = grid.next(hex, side);
    if (next >= 0 && hasLine(grid, at, hex, next, 'road')) {
      const there = hexCenter(grid.shape, grid.hex(next));
      inside.push([middle, { x: (middle.x + there.x) / 2, y: (middle.y + there.y) / 2 }]);
    }
  }
  const sign = placePoint(grid.shape, grid.hex(hex), site.place);
  const [nearest] = inside.map((piece) => nearestOn(piece, sign)).sort((a, b) => a.away - b.away);
  return nearest && nearest.away > ON_ROAD ? [sign, nearest.at] : null;
}

/** The point of a piece nearest to another point, and how far from it that is. */
export function nearestOn([from, to]: Piece, point: Point): { at: HexPoint; away: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const along = ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy);
  const kept = Math.max(0, Math.min(1, along));
  const at = { x: from.x + dx * kept, y: from.y + dy * kept };
  return { at, away: Math.hypot(point.x - at.x, point.y - at.y) };
}
