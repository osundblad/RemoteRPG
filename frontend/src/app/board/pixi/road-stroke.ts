import { HEX_RADIUS, hexAt, hexCenter, hexCorners, HexPoint } from '../../core/hexes';
import type { Point } from '../../core/point';
import { cornerNear, cornerOf, distance, sameCorner, SideAt, sidesAt } from '../../travel/corners';
import { LandGrid, SIDES } from '../../travel/land-grid';
import { isWater } from '../../travel/land-kinds';
import { crossing, insidePieces, nearestOn, Piece } from '../../travel/road-lines';
import { atCorner, hasLine, LandAt, sideNumber, wayIn, wholeSide } from '../../travel/roads';

/** How much nearer the next corner must be before a line being drawn goes on to it, so that a shaky hand adds no spur. */
export const NEARER = 0.2 * HEX_RADIUS;
/** How near the middle of a hex a road goes in to it: little, as a hasty stroke along the sides cuts the corners. */
const INTO_MIDDLE = 0.35 * HEX_RADIUS;
/** How far from the middle it goes out again, to a corner. */
const OUT_OF_MIDDLE = 0.6 * HEX_RADIUS;
/** How near a crossing a road stops there, when it is let go of. */
const AT_CROSSING = 0.3 * HEX_RADIUS;
/** How near the way from a corner to the middle a click draws it. */
const NEAR_WAY_IN = 0.2 * HEX_RADIUS;

/** Some of the roads inside a hex, by their bits. */
export interface InsideRoad {
  readonly hex: number;
  readonly bits: number;
}

/** Where a road being drawn has come to: a corner, the middle of a hex, or (only at first) a crossing. */
type Place =
  | { readonly kind: 'corner'; readonly at: HexPoint }
  | { readonly kind: 'middle'; readonly hex: number; readonly at: HexPoint }
  | {
      readonly kind: 'crossing';
      readonly hex: number;
      readonly next: number;
      readonly at: HexPoint;
    };

/**
 * The bank a road runs on: the hex it lies in, past which corner it came there, and on which hand of its way that is, 1
 * or -1; 0 when it came from the middle, where it has neither.
 */
interface Bank {
  readonly hex: number;
  readonly from: Point;
  readonly hand: number;
}

/** The last piece drawn: what of it was not there before, and what the road came from. */
interface Step extends InsideRoad {
  readonly from: Place;
  readonly to: Place;
  readonly bank: Bank | null;
}

/**
 * A road the GM draws along the sides of the hexes, from corner to corner after the pointer, inside the hexes of the bank
 * it was begun on. It also goes from a corner in to the middle of a hex, and out from there, and it stops where a road
 * through the hexes crosses it, when it is let go of there.
 */
export class RoadStroke {
  private place: Place;
  private bank: Bank | null = null;
  private last: Step | null = null;

  /**
   * @param at the land as it is now, with what the stroke has drawn
   * @param change draws a road, or takes it away
   */
  constructor(
    private readonly grid: LandGrid,
    private readonly at: LandAt,
    private readonly change: (road: InsideRoad, there: boolean) => void,
    private readonly pressed: Point,
  ) {
    const middle = middleNear(grid, at, pressed);
    const crossed = crossingNear(grid, at, pressed);
    if (middle >= 0) {
      this.place = this.middleOf(middle);
    } else if (crossed) {
      this.place = { kind: 'crossing', ...crossed };
    } else {
      this.place = { kind: 'corner', at: cornerNear(grid, pressed) };
    }
  }

  /** Runs the road on to a point, piece by piece, as long as that brings it nearer. */
  to(point: Point): void {
    while (this.step(point)) {
      // the next piece
    }
  }

  /**
   * The road is let go of at a point: by a crossing it stops there, and a click, which has drawn nothing, draws the piece
   * under it.
   */
  end(point: Point): void {
    const stop = this.stopAt(point);
    if (stop) {
      this.change(stop, stop.there);
    } else if (!this.last && this.place.kind !== 'middle') {
      const beside = roadBeside(this.grid, this.at, point);
      if (beside) {
        this.change(beside, true);
      }
    }
  }

  /** Where the road would end if it were let go of at a point, when that is in the middle of a hex or at a crossing. */
  endAt(point: Point): HexPoint | null {
    return this.stopAt(point)?.at ?? (this.place.kind === 'middle' ? this.place.at : null);
  }

  private step(point: Point): boolean {
    switch (this.place.kind) {
      case 'corner':
        return this.intoMiddle(this.place, point) || this.alongSide(this.place, point);
      case 'middle':
        return this.outOfMiddle(this.place, point);
      case 'crossing':
        return this.fromCrossing(this.place, point);
    }
  }

  private middleOf(hex: number): Place & { kind: 'middle' } {
    return { kind: 'middle', hex, at: hexCenter(this.grid.shape, this.grid.hex(hex)) };
  }

  /** From a corner in to the middle of a hex there, but never to one past a river from the bank the road is on. */
  private intoMiddle(from: Place, point: Point): boolean {
    const hex = middleNear(this.grid, this.at, point);
    const corner = hex < 0 ? -1 : cornerOf(this.grid, hex, from.at);
    if (corner < 0 || (this.bank && this.isPastRiver(this.bank.hex, hex))) {
      return false;
    }
    this.go({ hex, bits: wayIn(corner) }, this.middleOf(hex), { hex, from: from.at, hand: 0 });
    return true;
  }

  /** From the middle to the corner the pointer goes out by, once it is clear which. */
  private outOfMiddle(from: Place & { kind: 'middle' }, point: Point): boolean {
    if (distance(from.at, point) < OUT_OF_MIDDLE) {
      return false;
    }
    const corners = hexCorners(this.grid.shape, this.grid.hex(from.hex));
    const corner = this.clearlyNearest(corners, point);
    if (!corner) {
      return false;
    }
    const to: Place = { kind: 'corner', at: corner };
    const bits = wayIn(cornerOf(this.grid, from.hex, corner));
    this.go({ hex: from.hex, bits }, to, { hex: from.hex, from: from.at, hand: 0 });
    return true;
  }

  /** From a crossing along half of the side, to one of its ends. */
  private fromCrossing(from: Place & { kind: 'crossing' }, point: Point): boolean {
    if (distance(from.at, point) < AT_CROSSING) {
      return false;
    }
    const { hex, next } = from;
    const side = sidesAt(this.grid, cornerNear(this.grid, from.at)).find(
      (one) => [one.hex, one.next].includes(hex) && [one.hex, one.next].includes(next),
    );
    const ends = side ? [cornerNear(this.grid, from.at), side.end] : [];
    const corner = this.clearlyNearest(ends, point);
    if (!corner) {
      return false;
    }
    const other = ends.find((end) => end !== corner)!;
    this.go(
      this.halfAt(hex, next, corner),
      { kind: 'corner', at: corner },
      { hex, from: other, hand: this.handOf(hex, other, corner) },
    );
    return true;
  }

  /** From corner to corner along a side, inside the hex on the road's bank. */
  private alongSide(from: Place, point: Point): boolean {
    const [next] = sidesAt(this.grid, from.at).sort(
      (a, b) => distance(point, a.end) - distance(point, b.end),
    );
    if (!next || distance(point, next.end) > distance(point, from.at) - NEARER) {
      return false;
    }
    const hex = this.bankOf(next, from.at, point);
    const past = hex === next.hex ? next.next : next.hex;
    this.go(
      roadInside(this.grid, this.at, hex, past),
      { kind: 'corner', at: next.end },
      { hex, from: from.at, hand: this.handOf(hex, from.at, next.end) },
    );
    return true;
  }

  /** Draws a piece, or takes the last one away when the road goes back over one in to the middle, or out from it. */
  private go(road: InsideRoad | null, to: Place, bank: Bank): void {
    const { last } = this;
    const back =
      !!last &&
      sameCorner(last.from.at, to.at) &&
      (last.from.kind === 'middle' || last.to.kind === 'middle');
    if (back) {
      if (last.bits) {
        this.change(last, false);
      }
      this.bank = last.bank;
      this.last = { hex: last.hex, bits: 0, from: to, to, bank: last.bank }; // it has moved, and is no click
    } else {
      const added = road ? road.bits & ~this.at(road.hex).sideRoads : 0;
      if (road && added) {
        this.change({ hex: road.hex, bits: added }, true);
      }
      const hex = road?.hex ?? bank.hex;
      this.last = { hex, bits: added, from: this.place, to, bank: this.bank };
      this.bank = bank;
    }
    this.place = to;
  }

  /**
   * What makes the road end at the crossing a point is by: the half of the side up to it, still to be drawn, or the half
   * past it, to be taken away again; null when it is by none, or that is where the stroke was pressed.
   */
  private stopAt(point: Point): (InsideRoad & { there: boolean; at: HexPoint }) | null {
    const { place, last } = this;
    const crossed = crossingNear(this.grid, this.at, point);
    if (!crossed || place.kind !== 'corner' || distance(point, this.pressed) < NEARER) {
      return null;
    }
    const { hex, next } = crossed;
    const side = sidesAt(this.grid, place.at).find(
      (one) => [one.hex, one.next].includes(hex) && [one.hex, one.next].includes(next),
    );
    if (!side) {
      return null;
    }
    if (last && sameCorner(last.from.at, side.end)) {
      // It has just come along this side: only what it drew past the crossing goes
      const corner = cornerOf(this.grid, last.hex, place.at);
      const bits = last.bits & atCorner(corner);
      return { hex: last.hex, bits, there: false, at: this.crossingIn(last.hex, hex, next) };
    }
    const bank = this.bankOf(side, place.at, point);
    const half = this.halfAt(bank, bank === hex ? next : hex, place.at);
    return half && { ...half, there: true, at: this.crossingIn(half.hex, hex, next) };
  }

  private crossingIn(hex: number, a: number, b: number): HexPoint {
    return crossing(this.grid, hex, this.grid.sideTo(hex, hex === a ? b : a));
  }

  /** The half of the side between two hexes that comes to a corner, on land. */
  private halfAt(hex: number, next: number, corner: Point): InsideRoad | null {
    const whole = roadInside(this.grid, this.at, hex, next);
    return (
      whole && {
        hex: whole.hex,
        bits: whole.bits & atCorner(cornerOf(this.grid, whole.hex, corner)),
      }
    );
  }

  /** The hex a road from a corner along a side runs in: the one on the bank it has kept to until now. */
  private bankOf(side: SideAt, from: Point, point: Point): number {
    const { bank } = this;
    const hexes = [side.hex, side.next];
    if (!bank) {
      return this.nearer(hexes, this.pressed);
    }
    if (hexes.includes(bank.hex) && (!bank.hand || sameCorner(bank.from, side.end))) {
      return bank.hex; // on from the middle of it, or back the way it came
    }
    if (bank.hand) {
      return this.handOf(hexes[0], from, side.end) === bank.hand ? hexes[0] : hexes[1];
    }
    const reached = hexes.filter((hex) => !this.isPastRiver(bank.hex, hex));
    return reached.length === 1 ? reached[0] : this.nearer(hexes, point);
  }

  private isPastRiver(from: number, hex: number): boolean {
    return from !== hex && hasLine(this.grid, this.at, from, hex, 'river');
  }

  /** On which hand of the way from one corner to the next a hex lies: 1 or -1. */
  private handOf(hex: number, from: Point, to: Point): number {
    const middle = this.middleOf(hex).at;
    return Math.sign((to.x - from.x) * (middle.y - from.y) - (to.y - from.y) * (middle.x - from.x));
  }

  private nearer([a, b]: readonly number[], point: Point): number {
    return distance(this.middleOf(a).at, point) <= distance(this.middleOf(b).at, point) ? a : b;
  }

  /** The nearest of some points, or null when another is almost as near. */
  private clearlyNearest(points: readonly HexPoint[], point: Point): HexPoint | null {
    const [first, second] = [...points].sort((a, b) => distance(point, a) - distance(point, b));
    return first && distance(point, second) - distance(point, first) >= NEARER ? first : null;
  }
}

/** A road all along the side between two neighbors, inside the first, or inside the other when only that is land. */
function roadInside(grid: LandGrid, at: LandAt, hex: number, next: number): InsideRoad | null {
  if (!isWater(at(hex).terrain)) {
    return { hex, bits: wholeSide(grid.sideTo(hex, next)) };
  }
  return isWater(at(next).terrain) ? null : { hex: next, bits: wholeSide(grid.sideTo(next, hex)) };
}

/** The hex whose middle a point is by, when a road can go there; else -1. */
export function middleNear(grid: LandGrid, at: LandAt, point: Point): number {
  const hex = grid.index(hexAt(grid.shape, point.x, point.y));
  return hex >= 0 &&
    !isWater(at(hex).terrain) &&
    distance(hexCenter(grid.shape, grid.hex(hex)), point) <= INTO_MIDDLE
    ? hex
    : -1;
}

/** The crossing of a road through the hexes and a side that a point is by: the hex it is in, and the one past the side. */
export function crossingNear(
  grid: LandGrid,
  at: LandAt,
  point: Point,
): { hex: number; next: number; at: HexPoint } | null {
  const hex = grid.index(hexAt(grid.shape, point.x, point.y));
  for (let side = 0; hex >= 0 && side < SIDES; side++) {
    const next = grid.next(hex, side);
    if (next >= 0 && hasLine(grid, at, hex, next, 'road')) {
      const crossed = crossing(grid, hex, side);
      if (distance(crossed, point) <= AT_CROSSING) {
        return { hex, next, at: crossed };
      }
    }
  }
  return null;
}

/** How near the middle of a side a click draws a line along it, in board pixels. */
const NEAR_SIDE = 0.45 * HEX_RADIUS;

/** The side of a hex a point is near, by the two hexes that share it; none in the middle of one or at the map's edge. */
export function sideNear(grid: LandGrid, point: Point): { hex: number; next: number } | null {
  const hex = grid.index(hexAt(grid.shape, point.x, point.y));
  let best: { hex: number; next: number } | null = null;
  let nearest = NEAR_SIDE;
  for (let side = 0; hex >= 0 && side < SIDES; side++) {
    const next = grid.next(hex, side);
    const corners = hexCorners(grid.shape, grid.hex(hex));
    const a = corners[sideNumber(side + 1)];
    const b = corners[sideNumber(side + 2)];
    const away = distance(point, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    if (next >= 0 && away < nearest) {
      nearest = away;
      best = { hex, next };
    }
  }
  return best;
}

/** What a click at a point draws: the road along the side it is near, or else from the middle to the corner it is by. */
export function roadBeside(grid: LandGrid, at: LandAt, point: Point): InsideRoad | null {
  const side = sideNear(grid, point);
  if (side) {
    return roadInside(grid, at, side.hex, side.next);
  }
  const hex = grid.index(hexAt(grid.shape, point.x, point.y));
  if (hex < 0 || isWater(at(hex).terrain) || middleNear(grid, at, point) >= 0) {
    return null;
  }
  const bits = wayIn(cornerOf(grid, hex, cornerNear(grid, point)));
  const [{ line }] = insidePieces(grid, hex, bits);
  return nearestOn(line, point).away <= NEAR_WAY_IN ? { hex, bits } : null;
}

/** The lines of some of the roads inside a hex. */
export function linesOf(grid: LandGrid, { hex, bits }: InsideRoad): Piece[] {
  return insidePieces(grid, hex, bits).map(({ line }) => line);
}
