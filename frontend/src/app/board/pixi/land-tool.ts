import { Graphics } from 'pixi.js';
import {
  HEX_RADIUS,
  hexAt,
  hexCenter,
  hexCorners,
  hexesWithin,
  hexNeighbors,
} from '../../core/hexes';
import type { Point } from '../../core/point';
import { alike, Brush, LAYERS, painted, pickedUp } from '../../travel/brush';
import { hexesOf, HexLand, sameLand } from '../../travel/land';
import { LineKind, SIDES } from '../../travel/land-grid';
import { isWater, UNEXPLORED } from '../../travel/land-kinds';
import { nearestOn, Piece, sidePiece } from '../../travel/road-lines';
import { hasLine, hasSideRoad, sideNumber } from '../../travel/roads';
import type { BoardContext } from './board-context';
import { LandLayer, lineBetween, ROAD_COLOR } from './land-layer';

/** How far apart the points of a stroke are looked at, in board pixels: no hex is jumped over by a quick one. */
const STEP = 12;
/** How much nearer the next corner must be before a river being drawn goes on to it, so that a shaky hand adds no spur. */
const NEARER = 0.2 * HEX_RADIUS;
/** How near the side of a hex the pointer must be to draw a river along it, in board pixels. */
const NEAR_SIDE = 0.45 * HEX_RADIUS;

/** How near a piece of road the pointer must be to take it away, in board pixels. */
const NEAR_ROAD = 0.5 * HEX_RADIUS;

/** A piece of road to draw or take away: along a side inside {@code hex}, or through to its neighbor there. */
interface RoadPiece {
  readonly hex: number;
  readonly side: number;
  readonly through: boolean;
  readonly line: Piece;
}

/**
 * The GM's paintbrush for the land of a travel map: a press paints, a drag goes on, and letting go sends what was
 * painted as one stroke. What it would paint is outlined under the pointer.
 */
export class LandTool {
  /** What the brush would paint, for the layer over the land. */
  readonly outline = new Graphics();
  private brush: Brush | null = null;
  /** The hexes of the stroke under way, as painted; null while there is none. */
  private stroke: Map<number, HexLand> | null = null;
  private last: Point | null = null;
  /** Where the stroke began. */
  private pressed: Point | null = null;
  /** The corner a river, or a road along the sides, has come to: it runs on from there, so that it hangs together. */
  private corner: Point | null = null;
  private pointer: Point | null = null;
  /**
   * The bank a road being drawn along the sides runs on: the hex it lies in, past which corner it came there, and on
   * which hand of its way that is, 1 or -1. Before its first piece only where the press was.
   */
  private bank: { readonly hex: number; readonly from: Point; readonly hand: number } | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly layer: LandLayer,
  ) {
    this.outline.eventMode = 'none';
  }

  setBrush(brush: Brush | null): void {
    this.brush = brush;
    this.draw();
  }

  /** Whether the GM has the brush in hand, on a map with a land to paint. */
  active(): boolean {
    const { tool, isGm } = this.board.viewer;
    return tool === 'land' && isGm && !!this.brush && !!this.layer.land;
  }

  /** A press on the board. Whether a stroke began. */
  press(at: Point): boolean {
    const land = this.layer.land;
    const brush = this.brush;
    const hex = this.hexUnder(at);
    if (!this.active() || !land || !brush || hex < 0) {
      return false;
    }
    if (brush.how === 'pick') {
      if (land.at(hex).terrain !== UNEXPLORED) {
        this.board.callbacks.pickUpLand(pickedUp(land.at(hex), brush));
      }
      return false;
    }
    this.stroke = new Map();
    if (brush.how === 'fill') {
      const overPicture = !!this.board.state()?.travel?.picture;
      this.paint(alike(land.grid, land.at, hex, overPicture));
      this.end();
      return false;
    }
    this.last = at;
    this.pressed = at;
    this.corner =
      brush.how === 'brush' && (brush.what === 'river' || this.alongSides())
        ? this.cornerNear(at)
        : null;
    this.bank = null;
    this.dab(at, at);
    this.show();
    return true;
  }

  /** The pointer moves over the board, painting on while a stroke is under way. */
  follow(at: Point): void {
    this.pointer = { x: at.x, y: at.y };
    const from = this.last;
    if (this.stroke && from) {
      const steps = Math.max(1, Math.ceil(Math.hypot(at.x - from.x, at.y - from.y) / STEP));
      let previous = from;
      for (let i = 1; i <= steps; i++) {
        const point = {
          x: from.x + ((at.x - from.x) * i) / steps,
          y: from.y + ((at.y - from.y) * i) / steps,
        };
        this.dab(previous, point);
        previous = point;
      }
      this.last = this.pointer;
      this.show();
    }
    this.draw();
  }

  /** The press is let go of: what was painted is sent. */
  end(): void {
    const { stroke, brush } = this;
    const mapId = this.board.mapId();
    if (this.corner && this.last && !stroke?.size) {
      // a click, not a drag
      if (this.alongSides()) {
        this.drawRoad(this.roadBeside(this.last), true);
      } else {
        this.riverBeside(this.last, true);
      }
    }
    this.stroke = null;
    this.last = null;
    this.corner = null;
    if (stroke?.size && brush && mapId) {
      this.layer.setDraft(stroke);
      this.layer.draftSent();
      // Land painted takes roads along the sides away only under water: else they are not sent, and those another GM
      // draws meanwhile stay
      const drowns = [...stroke.values()].some(({ terrain }) => isWater(terrain));
      const changed = LAYERS[brush.what].filter(
        (layer) => layer !== 'sideRoads' || brush.what !== 'land' || drowns,
      );
      this.board.callbacks.paintLand(mapId, hexesOf(stroke, changed));
    }
    this.board.requestRender();
  }

  /** The stroke under way is dropped, and the land as it was. */
  cancel(): void {
    this.stroke = null;
    this.last = null;
    this.corner = null;
    this.layer.setDraft(new Map());
    this.board.requestRender();
  }

  /** The pointer left the board, or the tool was put away. */
  leave(): void {
    this.pointer = null;
    this.draw();
  }

  /** The number of the hex under a point, or -1 off the map. */
  private hexUnder(at: Point): number {
    const grid = this.layer.land?.grid;
    return grid ? grid.index(hexAt(grid.shape, at.x, at.y)) : -1;
  }

  /** Paints what the brush covers between two points near each other. */
  private dab(from: Point, to: Point): void {
    const { brush } = this;
    const grid = this.layer.land?.grid;
    const hex = this.hexUnder(to);
    if (!brush || !grid || hex < 0) {
      return;
    }
    if (brush.what === 'land' || brush.what === 'height') {
      this.paint(grid.around(hex, brush.reach));
    } else if (brush.what === 'river') {
      if (brush.how === 'erase') {
        this.riverBeside(to, false);
      } else {
        this.riverTo(to);
      }
    } else if (brush.how === 'erase') {
      this.drawRoad(this.roadUnder(to), false);
    } else if (this.alongSides()) {
      this.roadTo(to);
    } else {
      const before = this.hexUnder(from);
      if (before >= 0 && before !== hex) {
        this.line(before, hex, 'road', true);
      }
    }
  }

  /** Runs the river on from the corner it has come to, side by side, as long as that brings it nearer to a point. */
  private riverTo(at: Point): void {
    const away = (point: Point) => Math.hypot(at.x - point.x, at.y - point.y);
    while (this.corner) {
      const from = this.corner;
      const [next] = this.sidesAt(from).sort((a, b) => away(a.end) - away(b.end));
      if (!next || away(next.end) > away(from) - NEARER) {
        return;
      }
      this.line(next.hex, next.next, 'river', true);
      this.corner = next.end;
    }
  }

  /** Whether roads are drawn along the sides of the hexes. */
  private alongSides(): boolean {
    return this.brush?.what === 'road' && this.brush.road === 'sides';
  }

  /**
   * Runs a road on from the corner it has come to, along the sides as a river does, but inside a hex: the one on the
   * bank the stroke was begun on.
   */
  private roadTo(at: Point): void {
    const { shape } = this.layer.land!.grid;
    const away = (point: Point) => Math.hypot(at.x - point.x, at.y - point.y);
    while (this.corner) {
      const from = this.corner;
      const [next] = this.sidesAt(from).sort((a, b) => away(a.end) - away(b.end));
      if (!next || away(next.end) > away(from) - NEARER) {
        return;
      }
      const middleOf = (hex: number) => hexCenter(shape, this.layer.land!.grid.hex(hex));
      const handOf = (hex: number) => {
        const middle = middleOf(hex);
        return Math.sign(
          (next.end.x - from.x) * (middle.y - from.y) - (next.end.y - from.y) * (middle.x - from.x),
        );
      };
      const { bank } = this;
      const sides = [next.hex, next.next];
      let hex: number;
      if (!bank) {
        const pressed = this.pressed ?? at;
        const near = (one: number) =>
          Math.hypot(middleOf(one).x - pressed.x, middleOf(one).y - pressed.y);
        hex = near(sides[0]) <= near(sides[1]) ? sides[0] : sides[1];
      } else if (sides.includes(bank.hex) && same(bank.from, next.end)) {
        hex = bank.hex; // back the way it came
      } else {
        hex = handOf(sides[0]) === bank.hand ? sides[0] : sides[1];
      }
      this.bank = { hex, from, hand: handOf(hex) };
      this.drawRoad(this.roadInside(hex, hex === sides[0] ? sides[1] : sides[0]), true);
      this.corner = next.end;
    }
  }

  /** The piece of road along the side a point is near, inside its hex, or past the side where that is water. */
  private roadBeside(at: Point): RoadPiece | null {
    const side = this.sideNear(at);
    return side && this.roadInside(side.hex, side.next);
  }

  /** A road between two neighbors, inside the first, or inside the other when only that is land; null for two of water. */
  private roadInside(hex: number, next: number): RoadPiece | null {
    const land = this.layer.land!;
    const [ashore, past] = [
      [hex, next],
      [next, hex],
    ].find(([one]) => !isWater(land.at(one).terrain)) ?? [-1, -1];
    if (ashore < 0) {
      return null;
    }
    const side = land.grid.sideTo(ashore, past);
    return { hex: ashore, side, through: false, line: sidePiece(land.grid, ashore, side) };
  }

  /** The piece of road nearest to a point, of either kind; null when none is near. */
  private roadUnder(at: Point): RoadPiece | null {
    const { grid, at: landAt } = this.layer.land!;
    const hex = this.hexUnder(at);
    const pieces = (hex < 0 ? [] : grid.around(hex, 1)).flatMap((one) =>
      Array.from({ length: SIDES }, (_, side): RoadPiece[] => {
        const next = grid.next(one, side);
        return [
          ...(hasSideRoad(landAt(one), side)
            ? [{ hex: one, side, through: false, line: sidePiece(grid, one, side) }]
            : []),
          ...(next >= 0 && hasLine(grid, landAt, one, next, 'road')
            ? [{ hex: one, side, through: true, line: lineBetween(grid, one, next, 'road') }]
            : []),
        ];
      }).flat(),
    );
    const [nearest] = pieces
      .map((piece) => ({ piece, away: nearestOn(piece.line, at).away }))
      .sort((a, b) => a.away - b.away);
    return nearest && nearest.away <= NEAR_ROAD ? nearest.piece : null;
  }

  /** Draws a piece of road, or takes it away. */
  private drawRoad(piece: RoadPiece | null, there: boolean): void {
    if (piece?.through) {
      this.line(piece.hex, this.layer.land!.grid.next(piece.hex, piece.side), 'road', there);
    } else if (piece) {
      const bit = 1 << sideNumber(piece.side);
      this.change(piece.hex, (land) => ({
        ...land,
        sideRoads: there ? land.sideRoads | bit : land.sideRoads & ~bit,
      }));
    }
  }

  /** Draws a river along the side a point is near, or takes it away. */
  private riverBeside(at: Point, there: boolean): void {
    const side = this.sideNear(at);
    if (side) {
      this.line(side.hex, side.next, 'river', there);
    }
  }

  /** The corner of the hexes nearest to a point on the map. */
  private cornerNear(at: Point): Point | null {
    const grid = this.layer.land?.grid;
    if (!grid) {
      return null;
    }
    const away = (point: Point) => Math.hypot(at.x - point.x, at.y - point.y);
    return hexCorners(grid.shape, hexAt(grid.shape, at.x, at.y)).sort(
      (a, b) => away(a) - away(b),
    )[0];
  }

  /** The sides that meet in a corner, each by the two hexes it lies between, with the corner at its other end. */
  private sidesAt(corner: Point): { hex: number; next: number; end: Point }[] {
    const grid = this.layer.land!.grid;
    const around = hexesWithin(hexAt(grid.shape, corner.x, corner.y), 1)
      .filter((hex) => hexCorners(grid.shape, hex).some((point) => same(point, corner)))
      .map((hex) => grid.index(hex))
      .filter((hex) => hex >= 0);
    return around.flatMap((hex, i) =>
      around.slice(i + 1).map((next) => {
        const [a, b] = lineBetween(grid, hex, next, 'river');
        return { hex, next, end: same(a, corner) ? b : a };
      }),
    );
  }

  private paint(hexes: readonly number[]): void {
    hexes.forEach((hex) => this.change(hex, (land) => painted(land, this.brush!)));
  }

  /** Draws a river or road between two neighbors, or takes it away. */
  private line(a: number, b: number, kind: LineKind, there: boolean): void {
    const place = this.layer.land?.grid.between(a, b, kind);
    if (place) {
      this.change(place.index, (land) => ({
        ...land,
        lines: there ? land.lines | place.bit : land.lines & ~place.bit,
      }));
    }
  }

  /** Changes a hex in the stroke, if that makes a difference. */
  private change(hex: number, change: (land: HexLand) => HexLand): void {
    const now = this.stroke?.get(hex) ?? this.layer.land!.at(hex);
    const next = change(now);
    if (!sameLand(next, now)) {
      this.stroke?.set(hex, next);
    }
  }

  private show(): void {
    this.layer.setDraft(new Map(this.stroke));
    this.board.requestRender();
  }

  /** The side of a hex a point is near, by the two hexes that share it; none in the middle of one or at the edge. */
  private sideNear(at: Point): { hex: number; next: number } | null {
    const grid = this.layer.land?.grid;
    const hex = this.hexUnder(at);
    if (!grid || hex < 0) {
      return null;
    }
    let best: { hex: number; next: number } | null = null;
    let nearest = NEAR_SIDE;
    for (const neighbor of hexNeighbors(grid.hex(hex))) {
      const next = grid.index(neighbor);
      if (next < 0) {
        continue;
      }
      const [a, b] = lineBetween(grid, hex, next, 'river');
      const away = Math.hypot(at.x - (a.x + b.x) / 2, at.y - (a.y + b.y) / 2);
      if (away < nearest) {
        nearest = away;
        best = { hex, next };
      }
    }
    return best;
  }

  /** Outlines what a press here would paint. */
  private draw(): void {
    const g = this.outline.clear();
    const { pointer, brush } = this;
    const grid = this.layer.land?.grid;
    if (!pointer || !brush || !grid || !this.active()) {
      this.board.requestRender();
      return;
    }
    const line = { color: 0xffffff, width: 2.5 / this.board.view.scale };
    if (brush.what === 'river') {
      const side = this.sideNear(pointer);
      if (side) {
        const [a, b] = lineBetween(grid, side.hex, side.next, 'river');
        g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke(line);
      }
    } else if (brush.what === 'road' && (brush.how === 'erase' || this.alongSides())) {
      const erase = brush.how === 'erase';
      const piece = erase ? this.roadUnder(pointer) : this.stroke ? null : this.roadBeside(pointer);
      if (piece) {
        const [a, b] = piece.line;
        g.moveTo(a.x, a.y)
          .lineTo(b.x, b.y)
          .stroke(
            erase
              ? { ...line, width: 2 * line.width }
              : { color: ROAD_COLOR, width: 5, alpha: 0.7, cap: 'round' },
          );
      }
    } else {
      const hex = this.hexUnder(pointer);
      const reach = brush.how === 'brush' && brush.what !== 'road' ? brush.reach : 0;
      for (const index of hex < 0 ? [] : grid.around(hex, reach)) {
        const corners = hexCorners(grid.shape, grid.hex(index));
        g.poly(corners.flatMap(({ x, y }) => [x, y])).stroke(line);
      }
    }
    this.board.requestRender();
  }
}

/** Whether two points are the same corner. */
function same(a: Point, b: Point): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) < 1;
}
