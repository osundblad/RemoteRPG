import { Graphics } from 'pixi.js';
import { HEX_RADIUS, hexAt, hexCenter, hexCorners } from '../../core/hexes';
import type { Point } from '../../core/point';
import {
  alike,
  BareLand,
  bareLand,
  Brush,
  erased,
  LAYERS,
  painted,
  pickedUp,
} from '../../travel/brush';
import { cornerNear, distance, sidesAt } from '../../travel/corners';
import { hexesOf, HexLand, sameLand } from '../../travel/land';
import { LineKind, SIDES } from '../../travel/land-grid';
import { isWater, NO_VEGETATION, PLAIN, UNEXPLORED } from '../../travel/land-kinds';
import { insidePieces, nearestOn, Piece } from '../../travel/road-lines';
import { hasLine } from '../../travel/roads';
import type { BoardContext } from './board-context';
import { LandLayer } from './land-layer';
import { ROAD_COLOR } from './land-lines';
import { lineBetween } from '../../travel/line-between';
import {
  InsideRoad,
  linesOf,
  middleNear,
  crossingNear,
  NEARER,
  roadBeside,
  RoadStroke,
  sideNear,
} from './road-stroke';

/** How far apart the points of a stroke are looked at, in board pixels: no hex is jumped over by a quick one. */
const STEP = 12;
/** How near a piece of road the pointer must be to take it away, in board pixels. */
const NEAR_ROAD = 0.5 * HEX_RADIUS;
/** How large the dot is that shows where a road begins or ends, in board pixels. */
const DOT = 6;

/** A piece of road to take away: some inside a hex, or the one through to a neighbor. */
type RoadPiece = (InsideRoad | { readonly hex: number; readonly next: number }) & {
  readonly line: Piece;
};

/**
 * The GM's paintbrush for the land of a travel map: a press paints, a drag goes on, and letting go sends what was
 * painted as one stroke. What it would paint is outlined under the pointer.
 */
export class LandTool {
  /** What the brush would paint, for the layer over the land. */
  readonly outline = new Graphics();
  private brush: Brush | null = null;
  /** What the eraser leaves of the land, worked out as its stroke begins. */
  private bare: BareLand | null = null;
  /** The hexes of the stroke under way, as painted; null while there is none. */
  private stroke: Map<number, HexLand> | null = null;
  /** What the hexes it has changed had before it. */
  private readonly before = new Map<number, HexLand>();
  private last: Point | null = null;
  /** The corner a river has come to: it runs on from there, so that it hangs together. */
  private corner: Point | null = null;
  /** The road being drawn along the sides; null while there is none. */
  private road: RoadStroke | null = null;
  private pointer: Point | null = null;
  constructor(
    private readonly board: BoardContext,
    private readonly layer: LandLayer,
  ) {
    this.outline.eventMode = 'none';
  }

  /** Another brush: a stroke under way with one that painted something else, or otherwise, ends as it is. */
  setBrush(brush: Brush | null): void {
    if (this.stroke && (brush?.what !== this.brush?.what || brush?.how !== this.brush?.how)) {
      this.end();
    }
    this.brush = brush;
    this.draw();
  }

  /** Whether the GM has the brush in hand, on a map with a land to paint. */
  active(): boolean {
    const { tool, isGm } = this.board.viewer;
    return (
      tool === 'land' && isGm && !!this.brush && this.brush.what !== 'site' && !!this.layer.land
    );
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
    this.before.clear();
    this.bare =
      brush.how === 'erase' && brush.what === 'land'
        ? bareLand(this.board.state()?.travel?.rules?.base, land.grid.size, land.at)
        : null;
    if (brush.how === 'fill') {
      const overPicture = !!this.board.state()?.travel?.picture;
      this.paint(alike(land.grid, land.at, hex, overPicture));
      this.end();
      return false;
    }
    this.last = at;
    this.corner =
      brush.how === 'brush' && brush.what === 'river' ? cornerNear(land.grid, at) : null;
    this.road = this.alongSides()
      ? new RoadStroke(
          land.grid,
          (one) => this.landNow(one),
          (road, there) => this.drawInside(road, there),
          at,
        )
      : null;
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
    if (this.last && this.road) {
      this.road.end(this.last);
    } else if (this.last && this.corner && !stroke?.size) {
      this.riverBeside(this.last, true); // a click, not a drag
    }
    this.stroke = null;
    this.last = null;
    this.corner = null;
    this.road = null;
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
    this.road = null;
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
      this.eraseRoad(this.roadUnder(to));
    } else if (this.road) {
      this.road.to(to);
    } else {
      const before = this.hexUnder(from);
      if (before >= 0 && before !== hex) {
        this.line(before, hex, 'road', true);
      }
    }
  }

  /** Runs the river on from the corner it has come to, side by side, as long as that brings it nearer to a point. */
  private riverTo(at: Point): void {
    while (this.corner) {
      const from = this.corner;
      const [next] = sidesAt(this.layer.land!.grid, from).sort(
        (a, b) => distance(at, a.end) - distance(at, b.end),
      );
      if (!next || distance(at, next.end) > distance(at, from) - NEARER) {
        return;
      }
      this.line(next.hex, next.next, 'river', true);
      this.corner = next.end;
    }
  }

  /** Whether the GM draws roads along the sides of the hexes. */
  private alongSides(): boolean {
    const { brush } = this;
    return brush?.what === 'road' && brush.how === 'brush' && brush.road === 'sides';
  }

  /** The piece of road nearest to a point, of any kind; null when none is near. */
  private roadUnder(at: Point): RoadPiece | null {
    const { grid, at: landAt } = this.layer.land!;
    const hex = this.hexUnder(at);
    const pieces = (hex < 0 ? [] : grid.around(hex, 1)).flatMap((one): RoadPiece[] => [
      ...insidePieces(grid, one, landAt(one).sideRoads).map((piece) => ({ hex: one, ...piece })),
      ...Array.from({ length: SIDES }, (_, side) => grid.next(one, side))
        .filter((next) => next >= 0 && hasLine(grid, landAt, one, next, 'road'))
        .map((next) => ({ hex: one, next, line: lineBetween(grid, one, next, 'road') })),
    ]);
    const [nearest] = pieces
      .map((piece) => ({ piece, away: nearestOn(piece.line, at).away }))
      .sort((a, b) => a.away - b.away);
    return nearest && nearest.away <= NEAR_ROAD ? nearest.piece : null;
  }

  private eraseRoad(piece: RoadPiece | null): void {
    if (piece && 'next' in piece) {
      this.line(piece.hex, piece.next, 'road', false);
    } else if (piece) {
      this.drawInside(piece, false);
    }
  }

  /** Draws roads inside a hex, or takes them away. */
  private drawInside({ hex, bits }: InsideRoad, there: boolean): void {
    this.change(hex, (land) => ({
      ...land,
      sideRoads: there ? land.sideRoads | bits : land.sideRoads & ~bits,
    }));
  }

  /** Draws a river along the side a point is near, or takes it away. */
  private riverBeside(at: Point, there: boolean): void {
    const side = sideNear(this.layer.land!.grid, at);
    if (side) {
      this.line(side.hex, side.next, 'river', there);
    }
  }

  private paint(hexes: readonly number[]): void {
    const brush = this.brush!;
    const bare = this.bare ?? { terrain: PLAIN, vegetation: NO_VEGETATION };
    hexes.forEach((hex) =>
      this.change(hex, (land) =>
        brush.how === 'erase' ? erased(land, brush.what, bare) : painted(land, brush),
      ),
    );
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

  /** Changes a hex in the stroke, if that makes a difference; one changed back is not in it any more. */
  private change(hex: number, change: (land: HexLand) => HexLand): void {
    const now = this.landNow(hex);
    const next = change(now);
    if (sameLand(next, now)) {
      return;
    }
    const before = this.before.get(hex) ?? now;
    this.before.set(hex, before);
    if (sameLand(next, before)) {
      this.stroke?.delete(hex);
    } else {
      this.stroke?.set(hex, next);
    }
  }

  /** What a hex has, with what the stroke under way has painted there. */
  private landNow(hex: number): HexLand {
    return (
      this.stroke?.get(hex) ??
      (this.stroke ? this.before.get(hex) : null) ??
      this.layer.land!.at(hex)
    );
  }

  private show(): void {
    this.layer.setDraft(new Map(this.stroke));
    this.board.requestRender();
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
      const side = sideNear(grid, pointer);
      if (side) {
        const [a, b] = lineBetween(grid, side.hex, side.next, 'river');
        g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke(line);
      }
    } else if (brush.what === 'road' && brush.how === 'erase') {
      const piece = this.roadUnder(pointer);
      if (piece) {
        const [a, b] = piece.line;
        g.moveTo(a.x, a.y).lineTo(b.x, b.y);
        g.stroke({ ...line, width: 2 * line.width });
      }
    } else if (this.alongSides()) {
      this.drawRoadAhead(g, pointer);
    } else {
      const hex = this.hexUnder(pointer);
      const wide = brush.how === 'brush' || brush.how === 'erase';
      const reach = wide && brush.what !== 'road' ? brush.reach : 0;
      for (const index of hex < 0 ? [] : grid.around(hex, reach)) {
        const corners = hexCorners(grid.shape, grid.hex(index));
        g.poly(corners.flatMap(({ x, y }) => [x, y])).stroke(line);
      }
    }
    this.board.requestRender();
  }

  /** Shows the road a click would draw, and a dot where one begins or ends in the middle of a hex or at a crossing. */
  private drawRoadAhead(g: Graphics, pointer: Point): void {
    const { grid } = this.layer.land!;
    const at = (hex: number) => this.landNow(hex);
    let dot: Point | null;
    if (this.road) {
      dot = this.road.endAt(pointer);
    } else {
      const middle = middleNear(grid, at, pointer);
      dot =
        middle >= 0
          ? hexCenter(grid.shape, grid.hex(middle))
          : (crossingNear(grid, at, pointer)?.at ?? null);
      const beside = roadBeside(grid, at, pointer);
      for (const [a, b] of beside ? linesOf(grid, beside) : []) {
        g.moveTo(a.x, a.y).lineTo(b.x, b.y);
        g.stroke({ color: ROAD_COLOR, width: 5, alpha: 0.7, cap: 'round' });
      }
    }
    if (dot) {
      g.circle(dot.x, dot.y, DOT);
      g.fill(ROAD_COLOR).stroke({ color: 0xffffff, width: 2 / this.board.view.scale });
    }
  }
}
