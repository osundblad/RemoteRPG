import { FederatedPointerEvent } from 'pixi.js';
import type { BoardContext } from './board-context';

/**
 * How long a press must stay put to become a ping (an Alt press pings only when let go sooner, as a click), and how far
 * (screen pixels) it may wander meanwhile.
 */
const PING_HOLD_MS = 500;
export const PING_HOLD_SLOP_PX = 6;

/**
 * What a drag needs to know of the press that started it. Kept apart from Pixi's event, which is used again for later
 * ones, so a press can be acted on after it.
 */
export type Press = Pick<FederatedPointerEvent, 'global' | 'shiftKey' | 'ctrlKey' | 'metaKey'>;

/** Where a held press would ping, and with which modifier. */
export interface HeldPress {
  x: number;
  y: number;
  shift: boolean;
}

/** A press that may become a ping, until it moves or is let go. */
interface Waiting extends HeldPress {
  press: Press;
}

/**
 * Pinging with the select tool: an Alt press pings when soon released without having moved (one that moves is a drag,
 * which Alt snaps; one held longer and let go was a drag thought better of, and does nothing), and a left press that
 * stays put long enough becomes a ping, unless the user turned that off. Shift (also pressed during the hold) asks to
 * pull the others' views along.
 */
export class PingHold {
  /** A left press with the select tool; becomes a ping if it stays put long enough (its timer, when that is on). */
  private hold: (Waiting & { timer: ReturnType<typeof setTimeout> | undefined }) | null = null;
  /** An Alt press that has not clearly moved yet, when it was made, and what it starts should it move. */
  private alt: (Waiting & { at: number; begin: (press: Press) => void }) | null = null;

  /**
   * @param held called when a press has stayed put long enough: the board drops whatever the press started and
   *   pings
   */
  constructor(
    private readonly board: BoardContext,
    private readonly held: (press: HeldPress) => void,
  ) {}

  /**
   * An Alt press with the select tool waits: soon released where it is, it pings ({@link released}); once it has
   * clearly moved, however long after, {@code begin} starts what the press would have started at once without Alt.
   * Returns whether it was such a press.
   */
  altPress(e: FederatedPointerEvent, begin: (press: Press) => void): boolean {
    if (e.button !== 0 || this.board.viewer.tool !== 'select' || !e.altKey) {
      return false;
    }
    this.cancel();
    this.alt = { ...this.waiting(e), at: performance.now(), begin };
    return true;
  }

  /**
   * A press that becomes a ping should it stay put. With that turned off it never does, but still has to clearly move
   * to be a pan or drag.
   */
  start(e: FederatedPointerEvent): void {
    this.cancel();
    const timer = this.board.viewer.pingOnHold
      ? setTimeout(() => this.fire(), PING_HOLD_MS)
      : undefined;
    this.hold = { ...this.waiting(e), timer };
  }

  /**
   * The pointer moved: whether the press may still become a ping, as it has not clearly moved yet (it then neither
   * pans nor drags). One that has moved is no longer a ping; an Alt press starts its drag.
   */
  stillHeld(e: FederatedPointerEvent): boolean {
    const held = this.alt ?? this.hold;
    if (!held) {
      return false;
    }
    const { x, y } = held.press.global;
    if (Math.hypot(e.global.x - x, e.global.y - y) <= PING_HOLD_SLOP_PX) {
      held.shift ||= e.shiftKey;
      return true;
    }
    const alt = this.alt;
    this.cancel();
    alt?.begin(alt.press);
    return false;
  }

  /**
   * The press was let go: an Alt press that has not moved pings if it was a short one; others no longer do. Returns
   * whether it was an Alt press that had not moved, which does nothing else.
   */
  released(): boolean {
    const alt = this.alt;
    this.cancel();
    if (!alt) {
      return false;
    }
    if (performance.now() - alt.at < PING_HOLD_MS) {
      this.board.callbacks.ping(alt.x, alt.y, alt.shift || this.board.viewer.shiftHeld);
    }
    return true;
  }

  /** The press is over, or turned into something else: it no longer pings. */
  cancel(): void {
    this.alt = null;
    if (this.hold) {
      clearTimeout(this.hold.timer);
      this.hold = null;
    }
  }

  /** The press, copied from its event, and where on the board it would ping. */
  private waiting(e: FederatedPointerEvent): Waiting {
    const view = this.board.view;
    const p = view.toBoard(e.global);
    const { shiftKey, ctrlKey, metaKey } = e;
    return {
      press: { global: e.global.clone(), shiftKey, ctrlKey, metaKey },
      x: Math.round(view.clampX(p.x)),
      y: Math.round(view.clampY(p.y)),
      shift: e.shiftKey,
    };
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
