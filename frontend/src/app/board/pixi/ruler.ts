import { BoardPoint, placeEnds, RulerEnd, rulerEnd } from '../distances';
import { endLevels, nearestLevels } from '../elevation';
import type { MeasureLine } from './board-api';
import {
  BoardContext,
  DRAG_SEND_INTERVAL_MS,
  GRID_SIZE,
  TOKEN_RADIUS,
  tokenRadius,
} from './board-context';
import { MeasureLayer, MY_MEASURE } from './measure-layer';

/**
 * How often a measure under way is sent again while the pointer holds still, so the others keep it (they let go of one
 * they hear nothing of for LIVE_MEASURE_MS).
 */
export const MEASURE_KEEP_ALIVE_MS = 1_000;

/** The viewer's measure under way: on which map, its ends as picked and as put on their squares, and the timers sending it. */
interface LiveMeasure {
  mapId: string;
  start: RulerEnd;
  /** The end as picked now: a PC/NPC's middle, with its height, or the pointer (the ground). */
  end: RulerEnd;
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
 * The viewer's measuring with the ruler: a drag from a point to another, each end on the middle of a square, a token's
 * that of the square it stands in (anywhere with Alt), shown in the {@link MeasureLayer} and sent to the others as it
 * goes, at most every {@link DRAG_SEND_INTERVAL_MS}. Before a press, a dot shows where a measure would start. Let go
 * of, the measure stays a while; the viewer's next press, Escape or another tool takes it away. A game master's is
 * theirs only until they press its eye.
 */
export class Ruler {
  private live: LiveMeasure | null = null;
  private started = 0;
  /** Where the pointer was last seen with the ruler in hand and no measure under way, for the dot to follow Alt. */
  private aimed: BoardPoint | null = null;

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
    this.stopAim();
    const start = this.pick(point, free);
    const [from, to] = placeEnds(start, start, GRID_SIZE, this.board.viewer.gridShape);
    this.live = {
      mapId,
      start,
      end: start,
      from,
      to,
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
    const end = this.pick(point, free);
    const [from, to] = placeEnds(live.start, end, GRID_SIZE, this.board.viewer.gridShape);
    const sameHeight =
      (end.elevation ?? null) === (live.end.elevation ?? null) && end.size === live.end.size;
    live.end = end;
    if (samePoint(from, live.from) && samePoint(to, live.to) && sameHeight) {
      return;
    }
    live.from = from;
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

  /** Alt pressed or let go of: the end being measured to, or the dot, goes anew without the pointer moving. */
  altChanged(free: boolean): void {
    if (this.live) {
      this.follow(this.live.pointer, free);
    } else if (this.aimed) {
      this.aim(this.aimed, free);
    }
  }

  /**
   * The pointer moved over the board with the ruler in hand and no measure under way: the dot goes where a measure
   * pressed there would start; on a token of more than a square, a ring goes round it, since the measure starts from
   * whichever of its squares is nearest the other end.
   */
  aim(point: BoardPoint, free: boolean): void {
    if (this.live) {
      return;
    }
    this.aimed = point;
    const end = this.pick(point, free);
    const color = this.board.state()?.measureColor ?? '#ffffff';
    if ((end.size ?? 1) > 1) {
      this.layer.setAim(end, color, tokenRadius(end.size));
      return;
    }
    const [at] = placeEnds(end, end, GRID_SIZE, this.board.viewer.gridShape);
    this.layer.setAim(at, color);
  }

  /** The pointer left the board, or another tool is in hand: no dot. */
  stopAim(): void {
    this.aimed = null;
    this.layer.setAim(null, '');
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
    this.stopAim();
  }

  private pick(point: BoardPoint, free: boolean): RulerEnd {
    const tokens = this.board.state()?.tokens ?? [];
    return rulerEnd(point, tokens, free, TOKEN_RADIUS);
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

function samePoint(a: BoardPoint, b: BoardPoint): boolean {
  return a.x === b.x && a.y === b.y;
}

/**
 * The measure as shown and sent: its ends on their squares, and how high each is (the levels nearest each other),
 * left out while both are on the ground.
 */
function lineOf(live: LiveMeasure): MeasureLine {
  const [fromElevation, toElevation] = nearestLevels(endLevels(live.start), endLevels(live.end));
  return {
    fromX: live.from.x,
    fromY: live.from.y,
    toX: live.to.x,
    toY: live.to.y,
    ...(fromElevation || toElevation ? { fromElevation, toElevation } : {}),
  };
}
