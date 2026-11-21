import { Circle, Container, Graphics, Point } from 'pixi.js';
import { BoardContext, DRAG_SEND_INTERVAL_MS, SELECTION_COLOR } from './board-context';
import type { ObjectLayer } from './object-layer';
import type { TokenLayer } from './token-layer';
import { angleFrom, turnedAngle } from './turn-angle';

/** Screen pixels from an object's top edge to the centre of its rotate handle, and the handle's radius. */
const ROTATE_HANDLE_DISTANCE_PX = 26;
const ROTATE_HANDLE_RADIUS_PX = 8;

/** A token or object that can be turned: {@code turned} around the centre of {@code container}. */
export interface Turnable {
  kind: 'token' | 'object';
  id: string;
  container: Container;
  turned: Container;
  rotation: number;
  /** From the centre to just above the top edge before turning, in board pixels; where the rotate handle starts. */
  top: number;
  /** Whether the viewer may turn it. */
  movable: boolean;
}

/**
 * Turning tokens and objects: the turn under way, and the rotate handle above the selected one, shown while the turn
 * key is held.
 */
export class Turning {
  /** Turns the selected object; above everything, so it can be grabbed even where tokens or fog cover the object. */
  readonly handle = new Graphics();
  /** {@code grab} is the pointer's angle around the token's or object's centre when the turn started. */
  private turn: {
    id: string;
    start: number;
    grab: number;
    rotation: number;
    lastSent: number;
    /** Angles of it went to the others, who show it so until where it ends is sent. */
    sent: boolean;
  } | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly tokens: TokenLayer,
    private readonly objects: ObjectLayer,
  ) {
    this.handle.visible = false;
    this.handle.eventMode = 'none';
    this.handle.cursor = 'grab';
  }

  /** The id of the token or object being turned; null while none is. */
  get id(): string | null {
    return this.turn?.id ?? null;
  }

  /** The token or object with this id as something to turn, or null when there is none. */
  turnable(id: string | null): Turnable | null {
    return this.tokens.turnable(id) ?? this.objects.turnable(id);
  }

  /** A turn starts with the pointer at {@code screen}. */
  start(target: Turnable, screen: Point): void {
    const { rotation } = target;
    const grab = this.pointerAngle(target.container, screen);
    this.turn = { id: target.id, start: rotation, grab, rotation, lastSent: 0, sent: false };
  }

  /**
   * Turns the token or object by as much as the pointer has gone round its centre since the press, in steps while
   * Alt is held (see {@link turnedAngle}).
   */
  turnTo(screen: Point, snap: boolean): void {
    const rotate = this.turn;
    const target = rotate ? this.turnable(rotate.id) : null;
    if (!rotate || !target) {
      return;
    }
    const angle = turnedAngle(
      rotate.start,
      rotate.grab,
      this.pointerAngle(target.container, screen),
      snap,
    );
    if (angle === rotate.rotation) {
      return;
    }
    rotate.rotation = angle;
    target.turned.angle = angle;
    const token = target.kind === 'token' ? this.tokens.views.get(target.id) : undefined;
    if (token) {
      // Shown all through the turn, so it does not blink when passing straight up.
      token.pointer.visible = true;
    }
    this.updateHandle();
    this.board.requestRender();
    const now = performance.now();
    if (now - rotate.lastSent >= DRAG_SEND_INTERVAL_MS) {
      rotate.lastSent = now;
      rotate.sent = true;
      this.send(target, angle, false);
    }
  }

  /**
   * The turn is let go, or ended by showing another map: where it ended is sent, if it turned or the others were
   * shown angles on the way (they last saw one of those, also when it came back to where it began).
   */
  end(): void {
    if (!this.turn) {
      return;
    }
    const { id, start, rotation, sent } = this.turn;
    const target = this.turnable(id);
    if (target && (rotation !== start || sent)) {
      this.send(target, rotation, true);
    }
    this.turn = null;
    this.updateHandle();
  }

  /** Forgets the turn under way, sending nothing. */
  cancel(): void {
    this.turn = null;
  }

  /**
   * Shows the rotate handle above the selected token's or object's top edge (turned with it) while the turn key is
   * held (or a turn is under way), the viewer may turn it and the move tool is chosen. Its size stays the same on
   * screen at any zoom.
   */
  updateHandle(): void {
    const { viewer, view } = this.board;
    const handle = this.handle;
    const target = this.turnable(viewer.selectedId);
    const turning = !!target && this.turn?.id === target.id;
    const shown =
      !!target && viewer.tool === 'select' && target.movable && (viewer.rotateHeld || turning);
    handle.visible = shown;
    handle.eventMode = shown ? 'static' : 'none';
    this.board.requestRender();
    if (!target || !shown) {
      return;
    }
    const unit = 1 / view.scale;
    const top = target.top;
    const knobY = top - ROTATE_HANDLE_DISTANCE_PX * unit;
    const radius = ROTATE_HANDLE_RADIUS_PX * unit;
    handle.position.copyFrom(target.container.position);
    handle.angle = target.turned.angle;
    handle
      .clear()
      .moveTo(0, top)
      .lineTo(0, knobY + radius)
      .stroke({ width: 2 * unit, color: SELECTION_COLOR })
      .circle(0, knobY, radius)
      .fill({ color: SELECTION_COLOR })
      .stroke({ width: 1.5 * unit, color: 0x000000, alpha: 0.6 });
    handle.hitArea = new Circle(0, knobY, radius + 4 * unit);
  }

  /** Tells the server where the token or object is turned to, keeping it where it is. */
  private send(target: Turnable, rotation: number, done: boolean): void {
    const { x, y } = target.container;
    const mapId = this.board.mapId();
    if (target.kind === 'token') {
      this.board.callbacks.moveToken(target.id, x, y, rotation, done, mapId);
    } else {
      this.board.callbacks.moveObject(target.id, x, y, rotation, done, mapId);
    }
  }

  /** The pointer's direction from the centre of {@code container}, in degrees clockwise from straight up. */
  private pointerAngle(container: Container, screen: Point): number {
    return angleFrom(container, this.board.view.toBoard(screen));
  }
}
