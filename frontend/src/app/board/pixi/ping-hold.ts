import { FederatedPointerEvent, Point } from 'pixi.js';
import type { BoardContext } from './board-context';

/** How long a press must stay put to become a ping, and how far (screen pixels) it may wander meanwhile. */
const PING_HOLD_MS = 500;
export const PING_HOLD_SLOP_PX = 6;

/** Where a held press would ping, and with which modifier. */
export interface HeldPress {
  x: number;
  y: number;
  shift: boolean;
}

/**
 * Pinging with the select tool: Alt+click pings at once, and a left press that stays put long enough becomes a ping.
 * Shift (also pressed during the hold) asks to pull the others' views along.
 */
export class PingHold {
  /** A left press with the select tool that becomes a ping if it stays put long enough. */
  private hold: {
    timer: ReturnType<typeof setTimeout>;
    start: Point;
    x: number;
    y: number;
    shift: boolean;
  } | null = null;

  /**
   * @param held called when a press has stayed put long enough: the board drops whatever the press started and
   *   pings
   */
  constructor(
    private readonly board: BoardContext,
    private readonly held: (press: HeldPress) => void,
  ) {}

  /** Alt+click with the select tool pings right away (Shift+Alt also pulls). Returns whether it did. */
  pingAtOnce(e: FederatedPointerEvent): boolean {
    if (e.button !== 0 || this.board.viewer.tool !== 'select' || !e.altKey) {
      return false;
    }
    const view = this.board.view;
    const p = view.toBoard(e.global);
    this.board.callbacks.ping(
      Math.round(view.clampX(p.x)),
      Math.round(view.clampY(p.y)),
      e.shiftKey,
    );
    return true;
  }

  /** A press that becomes a ping should it stay put. */
  start(e: FederatedPointerEvent): void {
    this.cancel();
    const view = this.board.view;
    const p = view.toBoard(e.global);
    this.hold = {
      timer: setTimeout(() => this.fire(), PING_HOLD_MS),
      start: e.global.clone(),
      x: Math.round(view.clampX(p.x)),
      y: Math.round(view.clampY(p.y)),
      shift: e.shiftKey,
    };
  }

  /**
   * The pointer moved: whether the press may still become a ping, as it has not clearly moved yet (it then neither
   * pans nor drags). One that has moved is no longer a ping.
   */
  stillHeld(e: FederatedPointerEvent): boolean {
    if (!this.hold) {
      return false;
    }
    if (
      Math.hypot(e.global.x - this.hold.start.x, e.global.y - this.hold.start.y) <=
      PING_HOLD_SLOP_PX
    ) {
      this.hold.shift ||= e.shiftKey;
      return true;
    }
    this.cancel();
    return false;
  }

  /** The press is over, or turned into something else: it no longer pings. */
  cancel(): void {
    if (this.hold) {
      clearTimeout(this.hold.timer);
      this.hold = null;
    }
  }

  private fire(): void {
    const hold = this.hold;
    if (!hold) {
      return;
    }
    this.hold = null;
    this.held({ x: hold.x, y: hold.y, shift: hold.shift });
  }
}
