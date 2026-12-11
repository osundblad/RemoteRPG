import { Circle, Container, FederatedPointerEvent, Graphics, Point, Text } from 'pixi.js';
import type { Diagonals, SquareScale } from '../../core/models';
import {
  BoardPoint,
  DistanceLabel,
  distanceLabel,
  measureSquares,
  movedSquares,
} from '../distances';
import { parseColor } from '../geometry';
import { RenderScheduler } from '../render-scheduler';
import type { MeasureLine } from './board-api';
import { GRID_SIZE, tokenRadius } from './board-context';
import { Viewport } from './viewport';

/** How long a measure stays once let go of, unless taken away sooner (by its measurer's next press, say). */
export const ENDED_MEASURE_MS = 10_000;
/** How long another's measure under way stays without a word from them: they left, or their connection did. */
export const LIVE_MEASURE_MS = 2_000;
/** The key of the viewer's own measure; the others' are their participant ids. */
export const MY_MEASURE = 'mine';

const CASING = 0x111111;
const PLATE_COLOR = 0x111827;
const PLATE_PADDING_X = 7;
const PLATE_PADDING_Y = 4;
const EYE_SIZE = 20;
/** How far (screen pixels) the plate lies beyond the end of its line. */
const PLATE_GAP = 14;
const MOVE_COLOR = 0xffffff;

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

/** A token being dragged: where the drag started, where the token is now, and where it would land. */
export interface TokenMoveLine {
  from: BoardPoint;
  at: BoardPoint;
  lands: BoardPoint;
  /** The token's size in squares across (missing: 1): one of more than a square shows its outline where it started. */
  size?: number;
}

/** What drawing the measures takes from the board at the time it is drawn. */
export interface MeasureContext {
  square: SquareScale;
  diagonals: Diagonals;
  /** Whether the viewer's own measures are a game master's, shown to the players only when asked. */
  private: boolean;
  /** The tokens being dragged, by the viewer or by others as the viewer sees them. */
  moves: readonly TokenMoveLine[];
}

/** What a plate shows on its right: a button to show a GM's measure, a mark that it is the GMs' only, or nothing. */
type EyeLook = 'button' | 'hidden' | 'shown' | 'none';

/**
 * The label beside a measure, or above a token being dragged: the length ("10.5 m") with the squares beside it in
 * smaller letters, another's name under them, and on a GM's own measure the eye that shows it to the players.
 */
class Plate {
  readonly container = new Container();
  private readonly background = new Graphics();
  private readonly length = plateText(15, '700', 0xffffff);
  private readonly squares = plateText(12, '500', 0xcbd5e1);
  private readonly name = plateText(11, '600', 0xffffff);
  /** The eye, to press on the viewer's own measure (a GM's) to show it to the players. */
  readonly eye = new Container();
  private readonly eyeIcon = new Graphics();
  private eyeLook: EyeLook = 'none';

  constructor(showMeasure: (() => void) | null) {
    this.container.eventMode = 'passive';
    this.container.addChild(this.background, this.length, this.squares, this.name, this.eye);
    this.eye.addChild(this.eyeIcon);
    this.eye.visible = false;
    this.eye.eventMode = 'none';
    if (showMeasure) {
      this.eye.hitArea = new Circle(EYE_SIZE / 2, EYE_SIZE / 2, EYE_SIZE / 2 + 2);
      this.eye.cursor = 'pointer';
      // Pressing the eye must not start a measure, a pan or a ping beneath it.
      this.eye.on('pointerdown', (e: FederatedPointerEvent) => e.stopPropagation());
      this.eye.on('pointertap', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        if (this.eyeLook === 'button') {
          showMeasure();
        }
      });
    }
  }

  /** Writes the plate anew (only what changed), and lays it out. */
  update(label: DistanceLabel, name: string, eye: EyeLook): void {
    this.length.text = label.length;
    this.squares.text = label.squares ?? '';
    this.squares.visible = !!label.squares;
    this.name.text = name;
    this.name.visible = !!name;
    if (eye !== this.eyeLook) {
      this.eyeLook = eye;
      drawEye(this.eyeIcon, eye);
      this.eye.visible = eye !== 'none';
      this.eye.eventMode = eye === 'button' ? 'static' : 'none';
    }
    this.layout();
  }

  /** Puts the plate's {@code anchor} (0 to 1 across and down it) at a point on the screen. */
  placeAt(x: number, y: number, anchorX: number, anchorY: number): void {
    const { width, height } = this.size();
    this.container.position.set(Math.round(x - width * anchorX), Math.round(y - height * anchorY));
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }

  private size(): { width: number; height: number } {
    const bounds = this.background.getLocalBounds();
    return { width: bounds.width, height: bounds.height };
  }

  private layout(): void {
    const { length, squares, name, eye } = this;
    let x = PLATE_PADDING_X;
    const rowHeight = Math.max(length.height, eye.visible ? EYE_SIZE : 0);
    length.position.set(x, PLATE_PADDING_Y + (rowHeight - length.height) / 2);
    x += length.width;
    if (squares.visible) {
      x += 6;
      // On the line of the length's letters, which are larger.
      squares.position.set(x, length.y + length.height - squares.height - 1);
      x += squares.width;
    }
    if (eye.visible) {
      x += 6;
      eye.position.set(x, PLATE_PADDING_Y + (rowHeight - EYE_SIZE) / 2);
      x += EYE_SIZE;
    }
    let width = x + PLATE_PADDING_X;
    let height = PLATE_PADDING_Y * 2 + rowHeight;
    if (name.visible) {
      name.position.set(PLATE_PADDING_X, PLATE_PADDING_Y + rowHeight);
      width = Math.max(width, name.width + PLATE_PADDING_X * 2);
      height += name.height;
    }
    this.background
      .clear()
      .roundRect(0, 0, width, height, 6)
      .fill({ color: PLATE_COLOR, alpha: 0.88 })
      .stroke({ width: 1, color: 0xffffff, alpha: 0.18 });
  }
}

function plateText(size: number, weight: '500' | '600' | '700', fill: number): Text {
  return new Text({
    text: '',
    style: { fontFamily: 'system-ui, sans-serif', fontSize: size, fontWeight: weight, fill },
  });
}

/** The eye on a plate: crossed out while a GM's measure is theirs only, open once shown, a button to show it. */
function drawEye(icon: Graphics, look: EyeLook): void {
  icon.clear();
  if (look === 'none') {
    return;
  }
  const c = EYE_SIZE / 2;
  if (look === 'button') {
    icon.circle(c, c, c).fill({ color: 0xffffff, alpha: 0.16 });
  }
  const alpha = look === 'button' ? 1 : 0.75;
  icon
    .moveTo(3, c)
    .quadraticCurveTo(c, 3, EYE_SIZE - 3, c)
    .quadraticCurveTo(c, EYE_SIZE - 3, 3, c)
    .stroke({ width: 1.6, color: 0xffffff, alpha })
    .circle(c, c, 2.4)
    .fill({ color: 0xffffff, alpha });
  if (look !== 'shown') {
    icon
      .moveTo(4, EYE_SIZE - 4)
      .lineTo(EYE_SIZE - 4, 4)
      .stroke({ width: 1.6, color: 0xffffff, alpha });
  }
}

interface MeasureView extends MeasureShown {
  graphics: Graphics;
  plate: Plate;
  removal: ReturnType<typeof setTimeout> | null;
}

interface MoveView {
  graphics: Graphics;
  plate: Plate;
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
      const graphics = new Graphics();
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

  /** Whether a press landed on the eye of a plate, which is the eye's to answer. */
  isEye(target: unknown): boolean {
    return [...this.measures.values()].some((view) => view.plate.eye === target);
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
    const squares = measureSquares(from, to, context.diagonals, GRID_SIZE);
    view.plate.update(distanceLabel(squares, context.square), view.name, eyeOf(key, view, context));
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
   * has no one square it stood in), a thin line to it, and a plate above it.
   */
  private drawMoves(context: MeasureContext | null): void {
    const moves = context?.moves ?? [];
    let used = 0;
    for (const move of moves) {
      const squares = movedSquares(move.from, move.lands, context!.diagonals, GRID_SIZE);
      if (squares === 0) {
        continue; // still in the square it started in: nothing to say
      }
      const view = this.moveView(used++);
      const a = this.view.toScreen(new Point(move.from.x, move.from.y));
      const b = this.view.toScreen(new Point(move.at.x, move.at.y));
      const size = move.size ?? 1;
      const radius = tokenRadius(size) * this.view.scale;
      view.graphics
        .clear()
        .moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .stroke({ width: 4, color: CASING, alpha: 0.4, cap: 'round' })
        .moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .stroke({ width: 2, color: MOVE_COLOR, alpha: 0.9, cap: 'round' });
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
      view.plate.update(distanceLabel(squares, context!.square), '', 'none');
      view.plate.placeAt(b.x, b.y - radius - 6, 0.5, 1);
      view.graphics.visible = true;
      view.plate.container.visible = true;
    }
    for (let i = used; i < this.moves.length; i++) {
      this.moves[i].graphics.visible = false;
      this.moves[i].plate.container.visible = false;
    }
  }

  private moveView(index: number): MoveView {
    let view = this.moves[index];
    if (!view) {
      view = { graphics: new Graphics(), plate: new Plate(null) };
      this.layer.addChild(view.graphics, view.plate.container);
      this.moves.push(view);
    }
    return view;
  }
}

/**
 * The eye of a measure's plate: the viewer's own, a GM's, let go of and not shown yet, has the button to show it; a
 * GM's not shown to the players is marked so for the GMs who see it; one shown has the open eye once its GM showed it.
 */
function eyeOf(key: string, view: MeasureShown, context: MeasureContext): EyeLook {
  const mine = key === MY_MEASURE;
  if (mine && !context.private) {
    return 'none'; // a player's: everybody sees it anyway
  }
  if (view.shown) {
    return mine ? 'shown' : 'none';
  }
  return mine && view.ended ? 'button' : 'hidden';
}
