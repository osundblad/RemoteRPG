import { BoardPoint, rulerPoint } from '../distances';
import type { MeasureLine } from './board-api';
import { BoardContext, DRAG_SEND_INTERVAL_MS, GRID_SIZE, TOKEN_RADIUS } from './board-context';
import { MeasureLayer, MY_MEASURE } from './measure-layer';

/**
 * How often a measure under way is sent again while the pointer holds still, so the others keep it (they let go of one
 * they hear nothing of for LIVE_MEASURE_MS).
 */
export const MEASURE_KEEP_ALIVE_MS = 1_000;

/** The viewer's measure under way: on which map, from where to where, and the timers sending it. */
interface LiveMeasure {
  mapId: string;
  from: BoardPoint;
  to: BoardPoint;
  /** Where the pointer last was on the board, to snap anew when Alt is pressed or let go of. */
  pointer: BoardPoint;
  lastSent: number;
  /** Sends the latest end, when one came too soon after the last send. */
  trailing: ReturnType<typeof setTimeout> | null;
  keepAlive: ReturnType<typeof setInterval> | null;
}

/**
 * The viewer's measuring with the ruler: a drag from a point to another, each end on the middle of a square or of a
 * token in sight (anywhere with Alt), shown in the {@link MeasureLayer} and sent to the others as it goes, at most
 * every {@link DRAG_SEND_INTERVAL_MS}. Let go of, the measure stays a while; the viewer's next press, Escape or another
 * tool takes it away. A game master's is theirs only until they press its eye.
 */
export class Ruler {
  private live: LiveMeasure | null = null;
  private started = 0;

  constructor(
    private readonly board: BoardContext,
    private readonly layer: MeasureLayer,
  ) {}

  /** How many measures the viewer started, so the held ruler key can tell a hold that measured from a tap. */
  starts(): number {
    return this.started;
  }

  /** Whether a measure is under way. */
  measuring(): boolean {
    return this.live !== null;
  }

  /** A press with the ruler: a new measure starts there, in place of the viewer's last one. */
  start(point: BoardPoint, free: boolean): void {
    const mapId = this.board.mapId();
    if (!mapId) {
      return;
    }
    this.stopTimers();
    const mine = this.layer.get(MY_MEASURE);
    if (mine && mine.mapId !== mapId) {
      this.clear(); // one left on another map goes from there first
    }
    const from = this.snap(point, free);
    this.live = {
      mapId,
      from,
      to: from,
      pointer: point,
      lastSent: 0,
      trailing: null,
      keepAlive: setInterval(() => this.send(false), MEASURE_KEEP_ALIVE_MS),
    };
    this.started++;
    this.show(false, false);
    this.send(false);
  }

  /** The pointer moved while measuring: the end follows it, and goes to the others when it is time. */
  follow(point: BoardPoint, free: boolean): void {
    const live = this.live;
    if (!live) {
      return;
    }
    live.pointer = point;
    const to = this.snap(point, free);
    if (to.x === live.to.x && to.y === live.to.y) {
      return;
    }
    live.to = to;
    this.show(false, false);
    const wait = live.lastSent + DRAG_SEND_INTERVAL_MS - performance.now();
    if (wait <= 0) {
      this.send(false);
    } else {
      live.trailing ??= setTimeout(() => {
        live.trailing = null;
        this.send(false);
      }, wait);
    }
  }

  /** Alt pressed or let go of while measuring: the end snaps anew, without the pointer moving. */
  altChanged(free: boolean): void {
    if (this.live) {
      this.follow(this.live.pointer, free);
    }
  }

  /** Let go of: the measure ends where it is, and stays a while for everybody who sees it. */
  end(): void {
    if (!this.live) {
      return;
    }
    this.stopTimers();
    this.send(true);
    this.show(true, false);
    this.live = null;
  }

  /**
   * Takes the viewer's measure away, under way or let go of, also from the others (who saw it). Whether there was
   * one.
   */
  clear(): boolean {
    const mine = this.layer.get(MY_MEASURE);
    this.stopTimers();
    this.live = null;
    if (!mine) {
      return false;
    }
    this.board.callbacks.measure(mine.mapId, null, true, mine.shown);
    this.layer.remove(MY_MEASURE);
    return true;
  }

  /** A press with another tool: the viewer's measure let go of goes. */
  dropEnded(): void {
    if (!this.live && this.layer.get(MY_MEASURE)?.ended) {
      this.clear();
    }
  }

  /** GM: shows the measure they let go of to the players too, for another while. */
  showToPlayers(): void {
    const mine = this.layer.get(MY_MEASURE);
    if (!mine?.ended || mine.shown) {
      return;
    }
    this.board.callbacks.measure(mine.mapId, mine.line, true, true);
    this.layer.set(MY_MEASURE, { ...mine, shown: true });
  }

  /** Forgets the viewer's measure, sending nothing: no map is shown, or the board is gone. */
  forget(): void {
    this.stopTimers();
    this.live = null;
    this.layer.remove(MY_MEASURE);
  }

  private snap(point: BoardPoint, free: boolean): BoardPoint {
    const tokens = this.board.state()?.tokens ?? [];
    return rulerPoint(point, tokens, free, GRID_SIZE, TOKEN_RADIUS);
  }

  /** Shows the viewer's measure as it is now. */
  private show(ended: boolean, shown: boolean): void {
    const live = this.live;
    if (!live) {
      return;
    }
    this.layer.set(MY_MEASURE, {
      mapId: live.mapId,
      line: lineOf(live),
      ended,
      shown: shown || !this.board.state()?.measuresPrivate,
      color: this.board.state()?.measureColor ?? '#ffffff',
      name: '',
    });
  }

  private send(ended: boolean): void {
    const live = this.live;
    if (!live) {
      return;
    }
    live.lastSent = performance.now();
    this.board.callbacks.measure(live.mapId, lineOf(live), ended, false);
  }

  private stopTimers(): void {
    const live = this.live;
    if (!live) {
      return;
    }
    if (live.trailing !== null) {
      clearTimeout(live.trailing);
      live.trailing = null;
    }
    if (live.keepAlive !== null) {
      clearInterval(live.keepAlive);
      live.keepAlive = null;
    }
  }
}

function lineOf(live: LiveMeasure): MeasureLine {
  return { fromX: live.from.x, fromY: live.from.y, toX: live.to.x, toY: live.to.y };
}
