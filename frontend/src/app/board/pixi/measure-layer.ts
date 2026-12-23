import { Container, Graphics, Point } from 'pixi.js';
import type { Diagonals, GridShape, SquareScale } from '../../core/models';
import {
  BoardPoint,
  distanceLabel,
  lengthText,
  measureSquares,
  pathSquares,
  squaresText,
} from '../distances';
import { riseText } from '../elevation';
import { parseColor } from '../color';
import { RenderScheduler } from '../render-scheduler';
import type { MeasureLine } from './board-api';
import { GRID_SIZE, tokenRadius } from './board-context';
import { eyeOf, Plate, PlatePart } from './plate';
import { Viewport } from './viewport';
import { dashedLine } from './wall-shapes';

/** How long a measure stays once let go of, unless taken away sooner (by its measurer's next press, say). */
export const ENDED_MEASURE_MS = 10_000;
/** How long another's measure under way stays without a word from them: they left, or their connection did. */
export const LIVE_MEASURE_MS = 2_000;
/** The key of the viewer's own measure; the others' are their participant ids. */
export const MY_MEASURE = 'mine';

const CASING = 0x111111;
/** How far (screen pixels) the plate lies beyond the end of its line. */
const PLATE_GAP = 14;
const MOVE_COLOR = 0xffffff;
/** The cross where a wall stops a dragged token. */
const STOP_COLOR = 0xef4444;
/** Half the width of that cross, in screen pixels. */
const STOP_MARK = 6;
/** How wide the dot at a waypoint of a token's drag is, in screen pixels. */
const WAYPOINT_DOT = 3.5;

/** A measure on a map, as it is shown: whose it is, where it goes, and whether it ended and is shown to everybody. */
export interface MeasureShown {
  mapId: string;
  line: MeasureLine;
  ended: boolean;
  /** Whether everybody sees it: a player's always, a game master's once shown. */
  shown: boolean;
  /** The measurer's color, as #rrggbb. */
  color: string;
  /** The measurer's name, on the plate of another's measure; empty on the viewer's own. */
  name: string;
}

/**
 * A token being dragged: where the drag started, the waypoints it goes by, where the token is now, and where it would
 * land.
 */
export interface TokenMoveLine {
  from: BoardPoint;
  /** The spots the drag goes by on its way, in order (missing: none). */
  via?: readonly BoardPoint[];
  /**
   * Which of {@link via} (by index) are bends of a way round walls, drawn as a plain bend in the line: no dot, and the
   * leg's length goes on to the next spot the user set (missing: none).
   */
  bends?: readonly number[];
  at: BoardPoint;
  lands: BoardPoint;
  /** The token's size in squares across (missing: 1): one of more than a square shows its outline where it started. */
  size?: number;
  /** Only the line is drawn, without where it started and how far it went. */
  lineOnly?: boolean;
  /** The line is dashed: the way goes through a wall, so nothing is explored along it. */
  dashed?: boolean;
}

/** What drawing the measures takes from the board at the time it is drawn. */
export interface MeasureContext {
  square: SquareScale;
  diagonals: Diagonals;
  /** Whether the map's grid is squares or hexes: measures count hexes on hexes. */
  shape: GridShape;
  /** Whether the viewer's own measures are a game master's, shown to the players only when asked. */
  private: boolean;
  /** The tokens being dragged, by the viewer or by others as the viewer sees them. */
  moves: readonly TokenMoveLine[];
  /** The viewer's drag stopped by a wall; missing or null while none is. */
  blocked?: BlockedDrag | null;
}

/** A token the viewer drags stopped by a wall: where it stops, where the wall is, and where the pointer has it. */
export interface BlockedDrag {
  stop: BoardPoint;
  wall: BoardPoint;
  pointer: BoardPoint;
  /** The token's size in squares across, for its radius. */
  size: number;
  /** The viewer gets it through by holding Shift. */
  passWithShift?: boolean;
}

interface MeasureView extends MeasureShown {
  graphics: Graphics;
  plate: Plate;
  removal: ReturnType<typeof setTimeout> | null;
}

interface MoveView {
  graphics: Graphics;
  plate: Plate;
  /** At each waypoint, how long the leg that ends there is. */
  legs: Plate[];
}

/**
 * The measures shown with the ruler, the viewer's and the others', and how far the tokens being dragged went: lines in
 * the measurer's color with a dark casing, and plates saying how long they are in the game ("35 ft", "7 squares"). They
 * are drawn in screen space over the board, as the pings are, so they keep their size at any zoom; pictures of the
 * board leave them out. A measure let go of stays {@link ENDED_MEASURE_MS}; another's under way goes after
 * {@link LIVE_MEASURE_MS} without a word from them.
 */
export class MeasureLayer {
  readonly layer = new Container();
  private readonly measures = new Map<string, MeasureView>();
  private readonly moves: MoveView[] = [];
  /** A drag stopped by a wall: a dashed line on to the pointer, the wall marked where it meets it. */
  private readonly stopLine = new Graphics();
  /** "Stops here", under a token a wall stops. */
  private readonly stopPlate = new Plate(null, null, false);
  /** The dot where a measure pressed now would start, while the ruler is in hand; drawn under the measures. */
  private readonly aimDot = new Graphics();
  private aim: { at: BoardPoint; color: string; radius: number } | null = null;

  /**
   * @param scheduler draws the board again, for a measure that went
   * @param mapId the map shown, whose measures are drawn
   * @param context how distances count and the tokens dragged, at the time of drawing
   * @param showMine shows the viewer's own measure (a GM's) to the players, when its eye is pressed
   */
  constructor(
    private readonly view: Viewport,
    private readonly scheduler: RenderScheduler,
    private readonly mapId: () => string | null,
    private readonly context: () => MeasureContext | null,
    private readonly showMine: () => void,
  ) {
    // Only the eye takes a press; the rest lets it through to the board.
    this.layer.eventMode = 'passive';
    this.aimDot.eventMode = 'none';
    this.layer.addChild(this.aimDot);
  }

  /** Where the ruler's dot is, on the map shown, or null for none. */
  aimAt(): BoardPoint | null {
    return this.aim?.at ?? null;
  }

  /** Puts the dot where a measure pressed now would start, in the viewer's color, or (null) takes it away. */
  setAim(at: BoardPoint | null, color: string, radius = 0): void {
    const same = at
      ? this.aim?.at.x === at.x &&
        this.aim.at.y === at.y &&
        this.aim.color === color &&
        this.aim.radius === radius
      : this.aim === null;
    if (same) {
      return;
    }
    this.aim = at ? { at: { x: at.x, y: at.y }, color, radius } : null;
    this.scheduler.request();
  }

  /** The measure of this key ({@link MY_MEASURE} or another's participant id), if one is shown. */
  get(key: string): MeasureShown | undefined {
    const view = this.measures.get(key);
    if (!view) {
      return undefined;
    }
    const { mapId, line, ended, shown, color, name } = view;
    return { mapId, line, ended, shown, color, name };
  }

  /**
   * Shows a measure, or moves it on: the viewer's own ({@link MY_MEASURE}), which stays while it is under way, or
   * another's. Each word of it starts its time anew.
   */
  set(key: string, measure: MeasureShown): void {
    let view = this.measures.get(key);
    if (!view) {
      // Drawn only: a press on the line is for the token or board under it.
      const graphics = new Graphics();
      graphics.eventMode = 'none';
      const plate = new Plate(key === MY_MEASURE ? this.showMine : null);
      this.layer.addChild(graphics, plate.container);
      view = { ...measure, graphics, plate, removal: null };
      this.measures.set(key, view);
    } else {
      const { mapId, line, ended, shown, color, name } = measure;
      Object.assign(view, { mapId, line, ended, shown, color, name });
    }
    if (view.removal !== null) {
      clearTimeout(view.removal);
      view.removal = null;
    }
    if (measure.ended || key !== MY_MEASURE) {
      view.removal = setTimeout(
        () => {
          this.remove(key);
          this.scheduler.request();
        },
        measure.ended ? ENDED_MEASURE_MS : LIVE_MEASURE_MS,
      );
    }
    this.scheduler.request();
  }

  /** Takes a measure away. Whether there was one. */
  remove(key: string): boolean {
    const view = this.measures.get(key);
    if (!view) {
      return false;
    }
    if (view.removal !== null) {
      clearTimeout(view.removal);
    }
    view.graphics.destroy();
    view.plate.destroy();
    this.measures.delete(key);
    this.scheduler.request();
    return true;
  }

  /** Takes the others' measures away, keeping the viewer's own: another map is shown. */
  dropOthers(): void {
    [...this.measures.keys()]
      .filter((key) => key !== MY_MEASURE)
      .forEach((key) => this.remove(key));
  }

  /** Takes every measure away: no map is shown, or the board is gone. */
  dropAll(): void {
    [...this.measures.keys()].forEach((key) => this.remove(key));
    this.setAim(null, '');
  }

  /** What of a measure's plate the pointer is on: its eye, the rest of it, or none. */
  plateUnder(target: unknown): PlatePart | null {
    for (const view of this.measures.values()) {
      const part = view.plate.partOf(target);
      if (part) {
        return part;
      }
    }
    return null;
  }

  /** Before each drawing of the board: lays the measures of the map shown, and the tokens' moves, over it. */
  draw(): void {
    const context = this.context();
    const mapId = this.mapId();
    for (const [key, view] of this.measures) {
      const shown = !!context && view.mapId === mapId;
      view.graphics.visible = shown;
      view.plate.container.visible = shown;
      if (shown) {
        this.drawMeasure(key, view, context);
      }
    }
    this.drawMoves(context);
    this.drawStop(context);
    this.drawAim(context);
  }

  /** Stops the timers, as the board is destroyed: they would come back to a board that is gone. */
  destroy(): void {
    for (const view of this.measures.values()) {
      if (view.removal !== null) {
        clearTimeout(view.removal);
      }
    }
  }

  /**
   * A ring with a dark casing, as wide as a line's end dot, where a measure pressed now would start; round the token
   * of more than a square it would start on, whose nearest square to the other end it is measured from.
   */
  private drawAim(context: MeasureContext | null): void {
    const aim = this.aim;
    this.aimDot.visible = !!aim && !!context;
    if (!aim || !context) {
      return;
    }
    const at = this.view.toScreen(new Point(aim.at.x, aim.at.y));
    const color = parseColor(aim.color).color;
    if (aim.radius > 0) {
      const radius = aim.radius * this.view.scale + 4;
      this.aimDot
        .clear()
        .circle(at.x, at.y, radius)
        .stroke({ width: 4, color: CASING, alpha: 0.55 })
        .circle(at.x, at.y, radius)
        .stroke({ width: 2, color });
      return;
    }
    this.aimDot
      .clear()
      .circle(at.x, at.y, 6)
      .fill({ color, alpha: 0.25 })
      .stroke({ width: 4, color: CASING, alpha: 0.55 })
      .circle(at.x, at.y, 6)
      .stroke({ width: 2, color });
  }

  private drawMeasure(key: string, view: MeasureView, context: MeasureContext): void {
    const { line } = view;
    const from = { x: line.fromX, y: line.fromY };
    const to = { x: line.toX, y: line.toY };
    const a = this.view.toScreen(new Point(from.x, from.y));
    const b = this.view.toScreen(new Point(to.x, to.y));
    const color = parseColor(view.color).color;
    view.graphics
      .clear()
      .moveTo(a.x, a.y)
      .lineTo(b.x, b.y)
      .stroke({ width: 7, color: CASING, alpha: 0.55, cap: 'round' })
      .moveTo(a.x, a.y)
      .lineTo(b.x, b.y)
      .stroke({ width: 3, color, cap: 'round' })
      .circle(a.x, a.y, 4.5)
      .fill(color)
      .stroke({ width: 2, color: CASING, alpha: 0.7 })
      .circle(b.x, b.y, 4.5)
      .fill(color)
      .stroke({ width: 2, color: CASING, alpha: 0.7 });
    // The end higher or lower than the start (a bird, a PC on a roof) counts as a third direction.
    const rise = (line.toElevation ?? 0) - (line.fromElevation ?? 0);
    const squares = measureSquares(from, to, context.diagonals, GRID_SIZE, rise, context.shape);
    view.plate.update(distanceLabel(squares, context.square, context.shape), {
      name: view.name,
      eye: eyeOf(key === MY_MEASURE, view, context.private),
      detail: riseText(rise, context.square, context.shape) ?? '',
    });
    // Beyond the end, on the side the line goes, so it covers neither the line nor where it points.
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    const ux = length > 1 ? dx / length : 0;
    const uy = length > 1 ? dy / length : -1;
    view.plate.placeAt(b.x + ux * PLATE_GAP, b.y + uy * PLATE_GAP, 0.5 - ux / 2, 0.5 - uy / 2);
  }

  /**
   * How far each token being dragged went: a dot where it started (the outline of one of more than a square, which
   * has no one square it stood in), a thin line by its waypoints to it, and a plate above it with the whole way's
   * length, the leg under way's under it; at each waypoint a dot and a small plate with the length of the leg that ends
   * there, from the waypoint before (the bends of a way round walls in between have neither).
   */
  private drawMoves(context: MeasureContext | null): void {
    const moves = context?.moves ?? [];
    let used = 0;
    for (const move of moves) {
      const via = move.via ?? [];
      const totals = pathSquares(
        [move.from, ...via, move.lands],
        context!.diagonals,
        GRID_SIZE,
        context!.shape,
        move.size,
      );
      const squares = totals.at(-1) ?? 0;
      if (squares === 0 && via.length === 0) {
        continue; // still in the square it started in: nothing to say
      }
      const view = this.moveView(used++);
      const points = [move.from, ...via, move.at].map((p) =>
        this.view.toScreen(new Point(p.x, p.y)),
      );
      const [a, b] = [points[0], points[points.length - 1]];
      const size = move.size ?? 1;
      const radius = tokenRadius(size) * this.view.scale;
      const way = () => {
        if (move.dashed) {
          points.slice(1).forEach((p, i) => {
            dashedLine(view.graphics, points[i].x, points[i].y, p.x, p.y);
          });
          return view.graphics;
        }
        view.graphics.moveTo(a.x, a.y);
        points.slice(1).forEach((p) => view.graphics.lineTo(p.x, p.y));
        return view.graphics;
      };
      view.graphics.clear();
      way().stroke({ width: 4, color: CASING, alpha: 0.4, cap: 'round', join: 'round' });
      way().stroke({ width: 2, color: MOVE_COLOR, alpha: 0.9, cap: 'round', join: 'round' });
      if (move.lineOnly) {
        view.graphics.visible = true;
        view.plate.container.visible = false;
        view.legs.forEach((plate) => (plate.container.visible = false));
        continue;
      }
      if (size > 1) {
        view.graphics
          .circle(a.x, a.y, radius)
          .stroke({ width: 4, color: CASING, alpha: 0.4 })
          .circle(a.x, a.y, radius)
          .stroke({ width: 2, color: MOVE_COLOR, alpha: 0.9 });
      } else {
        view.graphics
          .circle(a.x, a.y, 4)
          .fill(MOVE_COLOR)
          .stroke({ width: 2, color: CASING, alpha: 0.7 });
      }
      const legText = (leg: number) =>
        lengthText(leg, context!.square) ?? squaresText(leg, context!.shape);
      const bends = new Set(move.bends ?? []);
      let legStart = 0; // the total where the leg under way started
      let plates = 0;
      via.forEach((_, i) => {
        if (bends.has(i)) {
          return;
        }
        const p = points[i + 1];
        view.graphics
          .circle(p.x, p.y, WAYPOINT_DOT)
          .fill(MOVE_COLOR)
          .stroke({ width: 2, color: CASING, alpha: 0.7 });
        const plate = this.legPlate(view, plates++);
        plate.update(
          { length: legText(totals[i] - legStart), squares: null },
          { name: '', eye: 'none' },
        );
        plate.placeAt(p.x, p.y - WAYPOINT_DOT - 4, 0.5, 1);
        plate.container.visible = true;
        legStart = totals[i];
      });
      for (let i = plates; i < view.legs.length; i++) {
        view.legs[i].container.visible = false;
      }
      const leg = squares - legStart;
      view.plate.update(distanceLabel(squares, context!.square, context!.shape), {
        name: '',
        eye: 'none',
        detail: plates ? `${legText(leg)} this leg` : '',
      });
      view.plate.placeAt(b.x, b.y - radius - 6, 0.5, 1);
      view.graphics.visible = true;
      view.plate.container.visible = true;
    }
    for (let i = used; i < this.moves.length; i++) {
      this.moves[i].graphics.visible = false;
      this.moves[i].plate.container.visible = false;
      this.moves[i].legs.forEach((plate) => (plate.container.visible = false));
    }
  }

  /** The plate of the leg ending at the waypoint of this index, made the first time one is needed. */
  private legPlate(view: MoveView, index: number): Plate {
    let plate = view.legs[index];
    if (!plate) {
      plate = new Plate(null, null, false);
      this.layer.addChild(plate.container);
      view.legs.push(plate);
    }
    return plate;
  }

  /**
   * The viewer's drag a wall stops, whatever distances they show, as it says where the token lands: a dashed line from
   * the token on to the pointer, a red cross where it meets the wall, and "Stops here" under the token.
   */
  private drawStop(context: MeasureContext | null): void {
    const blocked = context?.blocked;
    this.stopLine.visible = !!blocked;
    this.stopPlate.container.visible = !!blocked;
    if (!blocked) {
      return;
    }
    if (!this.stopLine.parent) {
      // Over the rest, and only once a wall first stops a drag: the measures keep their places among the children.
      this.stopLine.eventMode = 'none';
      this.layer.addChild(this.stopLine, this.stopPlate.container);
    }
    const stop = this.view.toScreen(new Point(blocked.stop.x, blocked.stop.y));
    const wall = this.view.toScreen(new Point(blocked.wall.x, blocked.wall.y));
    const pointer = this.view.toScreen(new Point(blocked.pointer.x, blocked.pointer.y));
    const line = this.stopLine.clear();
    dashedLine(line, stop.x, stop.y, pointer.x, pointer.y);
    line.stroke({ width: 4, color: CASING, alpha: 0.4, cap: 'round' });
    dashedLine(line, stop.x, stop.y, pointer.x, pointer.y);
    line.stroke({ width: 2, color: MOVE_COLOR, alpha: 0.9, cap: 'round' });
    const cross = () =>
      line
        .moveTo(wall.x - STOP_MARK, wall.y - STOP_MARK)
        .lineTo(wall.x + STOP_MARK, wall.y + STOP_MARK)
        .moveTo(wall.x + STOP_MARK, wall.y - STOP_MARK)
        .lineTo(wall.x - STOP_MARK, wall.y + STOP_MARK);
    cross().stroke({ width: 6, color: CASING, alpha: 0.7, cap: 'round' });
    cross().stroke({ width: 3, color: STOP_COLOR, cap: 'round' });
    const text = blocked.passWithShift ? 'Stops here · Shift to go through' : 'Stops here';
    this.stopPlate.update({ length: text, squares: null }, { name: '', eye: 'none' });
    const radius = tokenRadius(blocked.size) * this.view.scale;
    this.stopPlate.placeAt(stop.x, stop.y + radius + 6, 0.5, 0);
  }

  private moveView(index: number): MoveView {
    let view = this.moves[index];
    if (!view) {
      // See-through: it follows a token being dragged, and presses are for the tokens under it.
      view = { graphics: new Graphics(), plate: new Plate(null, null, false), legs: [] };
      view.graphics.eventMode = 'none';
      this.layer.addChild(view.graphics, view.plate.container);
      this.moves.push(view);
    }
    return view;
  }
}
