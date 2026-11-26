import { Application, Container, Point, PointData } from 'pixi.js';
import { orientationFlipped } from '../orientation';
import { fingers, PinchStart, pinchView, Point2 } from '../pinch';
import {
  centredView,
  Covered,
  fittedView,
  MAX_ZOOM,
  MIN_ZOOM,
  Placement,
  resizeShift,
  ScreenRect,
  UNCOVERED,
  View,
  visibleArea,
  wheelView,
  WorldRect,
} from './view-maths';

const DEFAULT_WORLD: WorldRect = { x: 0, y: 0, width: 2100, height: 1400 };

/**
 * The view of the board: the zoom and position of the world container, which everything on the board is drawn in,
 * and how pans, pinches, the mouse wheel and resizes change them. It also knows the board's extent, to keep points
 * on it, and converts between screen (canvas pixels) and board coordinates. The panels lie over the canvas's sides, so
 * the view is centred and fitted in the part they leave in sight (see {@link setCovered}).
 */
export class Viewport {
  /** The board's top left corner and size, in board pixels. */
  private worldSize: WorldRect = { ...DEFAULT_WORLD };
  /** The fingers on the board, by pointer id, where they are (canvas pixels): two of them pinch to zoom. */
  readonly touches = new Map<number, Point2>();
  /** How the pinch under way began; null while fewer than two fingers are on the board. */
  private pinch: PinchStart | null = null;
  private panStart: { pointer: Point; position: Point } | null = null;
  private resizeObserver: ResizeObserver | null = null;
  /** How far the panels lying over the board reach in from the canvas's sides. */
  private covered: Covered = UNCOVERED;

  /**
   * @param world the container the board is drawn in
   * @param requestRender asks for the board to be drawn on the next frame
   * @param changed called once the zoom or the whole view changed (not on a pan), to redraw what keeps its size on
   *   the screen; it asks for the board to be drawn
   */
  constructor(
    readonly world: Container,
    private readonly app: Application,
    private readonly host: HTMLElement,
    private readonly requestRender: () => void,
    private readonly changed: () => void,
  ) {}

  /** The zoom: screen pixels per board pixel. */
  get scale(): number {
    return this.world.scale.x;
  }

  /** The board's top left corner and size, in board pixels. */
  get board(): WorldRect {
    return this.worldSize;
  }

  /** A screen point (canvas pixels) on the board. */
  toBoard(screen: PointData): Point {
    return this.world.toLocal(screen);
  }

  /** A board point on the screen (canvas pixels). */
  toScreen(board: PointData): Point {
    return this.world.toGlobal(board);
  }

  /** Keeps a board x coordinate on the board. */
  clampX(x: number): number {
    return Math.max(this.worldSize.x, Math.min(this.worldSize.x + this.worldSize.width, x));
  }

  clampY(y: number): number {
    return Math.max(this.worldSize.y, Math.min(this.worldSize.y + this.worldSize.height, y));
  }

  /** Where a pointer event is on the canvas, in its pixels (as Pixi's screen coordinates). */
  canvasPoint(e: { clientX: number; clientY: number }): Point2 {
    const rect = this.app.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  /**
   * Says how far the panels lie over the canvas from its left and right edges. The map stays where it is on the
   * screen; only what is centred or fitted from now on is, in the part left in sight.
   */
  setCovered(covered: Covered): void {
    this.covered = covered;
  }

  /** The part of the canvas the panels leave in sight, in canvas pixels. */
  visibleArea(): ScreenRect {
    return visibleArea(this.app.screen.width, this.app.screen.height, this.covered);
  }

  /** Centre of the visible area in map coordinates; where newly added tokens appear. */
  viewCenter(): { x: number; y: number } {
    const p = this.world.toLocal(this.visibleCentre());
    return { x: Math.round(this.clampX(p.x)), y: Math.round(this.clampY(p.y)) };
  }

  /** The part of the map in sight between the panels, in map coordinates. */
  viewRect(): { x: number; y: number; width: number; height: number } {
    const area = this.visibleArea();
    const topLeft = this.world.toLocal(new Point(area.x, area.y));
    const bottomRight = this.world.toLocal(new Point(area.x + area.width, area.y + area.height));
    return {
      x: topLeft.x,
      y: topLeft.y,
      width: bottomRight.x - topLeft.x,
      height: bottomRight.y - topLeft.y,
    };
  }

  /**
   * The current view: the map point at the centre of the part in sight and the zoom. Shared with players, who see it
   * centred in theirs, whatever panels they have open.
   */
  getView(): { centerX: number; centerY: number; scale: number } {
    const p = this.world.toLocal(this.visibleCentre());
    return { centerX: p.x, centerY: p.y, scale: this.world.scale.x };
  }

  private visibleCentre(): Point {
    const area = this.visibleArea();
    return new Point(area.x + area.width / 2, area.y + area.height / 2);
  }

  /**
   * Takes the board's extent, as large as the server says, whatever the picture is. Returns whether it changed, so
   * the board can be drawn anew and fitted in the window.
   */
  setBoard(x: number, y: number, width: number, height: number): boolean {
    const board = this.worldSize;
    if (x === board.x && y === board.y && width === board.width && height === board.height) {
      return false;
    }
    this.worldSize = { x, y, width, height };
    return true;
  }

  /** Moves and zooms the view so that {@code (centerX, centerY)} sits at the centre of the part in sight. */
  applyView(centerX: number, centerY: number, scale: number): void {
    const area = this.visibleArea();
    if (area.width === 0 || area.height === 0) {
      return;
    }
    const view = centredView(area.width, area.height, centerX, centerY, scale);
    this.show({ ...view, x: view.x + area.x, y: view.y + area.y });
  }

  /** Fits the whole board in the part in sight. */
  resetView(): void {
    const area = this.visibleArea();
    if (area.width === 0 || area.height === 0) {
      return;
    }
    const view = fittedView(area.width, area.height, this.worldSize);
    this.show({ ...view, x: view.x + area.x, y: view.y + area.y });
  }

  /** Zooms in or out with the mouse wheel, around the pointer. */
  wheel(e: WheelEvent): void {
    const { x, y } = this.canvasPoint(e);
    const view = { scale: this.world.scale.x, x: this.world.x, y: this.world.y };
    this.show(wheelView(view, x, y, e.deltaY));
  }

  /** A pan starts with the pointer at {@code pointer} (screen coordinates). */
  startPan(pointer: Point): void {
    this.panStart = { pointer: pointer.clone(), position: this.world.position.clone() };
  }

  /** Moves the board along with the pointer, since the pan started. */
  panTo(pointer: Point): void {
    if (this.panStart) {
      this.world.position.set(
        this.panStart.position.x + pointer.x - this.panStart.pointer.x,
        this.panStart.position.y + pointer.y - this.panStart.pointer.y,
      );
      this.requestRender();
    }
  }

  endPan(): void {
    this.panStart = null;
  }

  /** Two fingers on the board: where they are now is where the pinch starts from. */
  startPinch(): void {
    const [a, b] = [...this.touches.values()];
    const { distance, middle } = fingers(a, b);
    const local = this.world.toLocal(middle);
    this.pinch = { distance, boardPoint: { x: local.x, y: local.y }, scale: this.world.scale.x };
  }

  /** Zooms and pans with the two fingers, as they moved since the pinch started. */
  followPinch(): void {
    if (!this.pinch || this.touches.size < 2) {
      return;
    }
    const [a, b] = [...this.touches.values()];
    const { distance, middle } = fingers(a, b);
    this.show(pinchView(this.pinch, distance, middle, MIN_ZOOM, MAX_ZOOM));
  }

  endPinch(): void {
    this.pinch = null;
  }

  /**
   * Keeps the map in place on the screen as the canvas changes size (see {@link resizeShift}), and fits the board
   * anew when a tablet or phone is turned.
   */
  followResize(): void {
    const { app, world } = this;
    const placement = (): Placement => {
      const rect = this.host.getBoundingClientRect();
      return {
        left: rect.left,
        top: rect.top,
        width: app.screen.width,
        height: app.screen.height,
        windowWidth: window.innerWidth,
        windowHeight: window.innerHeight,
      };
    };
    let previous = placement();
    // Pixi draws right after a resize too; asking keeps the board drawn should that ever change.
    app.renderer.on('resize', () => {
      this.requestRender();
      const now = placement();
      const { dx, dy } = resizeShift(previous, now);
      world.position.x += dx;
      world.position.y += dy;
      const turned = orientationFlipped(previous, now);
      previous = now;
      if (turned) {
        this.resetView(); // a tablet or phone turned: fit the board to its new shape
      }
    });
    // Pixi's resizeTo only reacts to window resizes; watch the host too, so that showing the tab bar (or any other
    // change of the page around the board) gives the canvas its new size.
    this.resizeObserver = new ResizeObserver(() => app.resize());
    this.resizeObserver.observe(this.host);
  }

  /** Stops watching the host's size, as the board is destroyed. */
  destroy(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  /** Shows the board at this zoom and position, and has what keeps its size on screen redrawn. */
  private show(view: View): void {
    this.world.scale.set(view.scale);
    this.world.position.set(view.x, view.y);
    this.changed();
  }
}
