import { Graphics } from 'pixi.js';
import { HEX_RADIUS, hexAt, hexCorners, hexesWithin, hexNeighbors } from '../../core/hexes';
import type { Point } from '../../core/point';
import { alike, Brush, covered, LAYERS, painted, pickedUp } from '../../travel/brush';
import { hexesOf, HexLand } from '../../travel/land';
import { LineKind } from '../../travel/land-grid';
import { UNEXPLORED } from '../../travel/land-kinds';
import type { BoardContext } from './board-context';
import { LandLayer, lineBetween } from './land-layer';

/** How far apart the points of a stroke are looked at, in board pixels: no hex is jumped over by a quick one. */
const STEP = 12;
/** How much nearer the next corner must be before a river being drawn goes on to it, so that a shaky hand adds no spur. */
const NEARER = 0.2 * HEX_RADIUS;
/** How near the side of a hex the pointer must be to draw a river along it, in board pixels. */
const NEAR_SIDE = 0.45 * HEX_RADIUS;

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
  /** The corner a river being drawn has come to: it runs on from there, so that it hangs together. */
  private corner: Point | null = null;
  private pointer: Point | null = null;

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
      this.paint(alike(land.grid, land.at, hex));
      this.end();
      return false;
    }
    this.last = at;
    this.corner = brush.what === 'river' && brush.how === 'brush' ? this.cornerNear(at) : null;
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
      this.riverBeside(this.last, true); // a click, not a drag
    }
    this.stroke = null;
    this.last = null;
    this.corner = null;
    if (stroke?.size && brush && mapId) {
      this.layer.setDraft(stroke);
      this.layer.draftSent();
      this.board.callbacks.paintLand(mapId, hexesOf(stroke, LAYERS[brush.what]));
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
      this.paint(covered(grid, hex, brush.reach));
    } else if (brush.what === 'river') {
      if (brush.how === 'erase') {
        this.riverBeside(to, false);
      } else {
        this.riverTo(to);
      }
    } else if (brush.how === 'erase') {
      this.paintRoadsAway(hex);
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
    const same = (point: Point) => Math.hypot(point.x - corner.x, point.y - corner.y) < 1;
    const around = hexesWithin(hexAt(grid.shape, corner.x, corner.y), 1)
      .filter((hex) => hexCorners(grid.shape, hex).some(same))
      .map((hex) => grid.index(hex))
      .filter((hex) => hex >= 0);
    return around.flatMap((hex, i) =>
      around.slice(i + 1).map((next) => {
        const [a, b] = lineBetween(grid, hex, next, 'river');
        return { hex, next, end: same(a) ? b : a };
      }),
    );
  }

  private paint(hexes: readonly number[]): void {
    hexes.forEach((hex) => this.change(hex, (land) => painted(land, this.brush!)));
  }

  private paintRoadsAway(hex: number): void {
    const grid = this.layer.land!.grid;
    covered(grid, hex, 1)
      .filter((next) => next !== hex)
      .forEach((next) => this.line(hex, next, 'road', false));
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
    if (
      next.terrain !== now.terrain ||
      next.vegetation !== now.vegetation ||
      next.altitude !== now.altitude ||
      next.lines !== now.lines
    ) {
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
    } else {
      const hex = this.hexUnder(pointer);
      const reach = brush.how === 'brush' && brush.what !== 'road' ? brush.reach : 0;
      for (const index of hex < 0 ? [] : covered(grid, hex, reach)) {
        const corners = hexCorners(grid.shape, grid.hex(index));
        g.poly(corners.flatMap(({ x, y }) => [x, y])).stroke(line);
      }
    }
    this.board.requestRender();
  }
}
