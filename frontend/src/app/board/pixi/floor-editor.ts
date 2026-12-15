import { FederatedPointerEvent, Graphics } from 'pixi.js';
import type { Floor } from '../../core/models';
import {
  crossesItself,
  flatOf,
  floorAt,
  isFloor,
  MAX_FLOOR_CORNERS,
  pointsOf,
  tidied,
} from '../floor-geometry';
import { Point2 } from '../pinch';
import { BoardContext, SELECTION_COLOR } from './board-context';
import { FloorLayer } from './floor-layer';
import { gridSnap } from '../grid-snap';
import { placedPoint } from './segment-points';

/** A corner's handle, in screen pixels: the same at any zoom. */
const HANDLE = 12;
/** The smaller handle in the middle of a side, which makes a corner of it. */
const MIDDLE = 8;
/** How near a handle a press is on it, in screen pixels. */
const REACH = 10;
/** How far a press moves before it is a drag, in screen pixels. */
const SLOP = 3;

/** What of the selected floor is dragged: a corner, or all of it. */
type Grip = { kind: 'corner'; index: number } | { kind: 'move' };

interface Drag {
  grip: Grip;
  start: Point2[];
  from: Point2;
  /** Where the press was on the screen; null once it has moved enough to be a drag. */
  press: { x: number; y: number } | null;
  points: Point2[];
}

/**
 * Edits the selected floor: its corners are dragged, the middle of a side makes a new one, and inside it the whole floor
 * is moved. Drawn over the board while the edit tool is in hand.
 */
export class FloorEditor {
  readonly layer = new Graphics();
  private selectedId: string | null = null;
  /** The corner that Delete takes away. */
  private marked: number | null = null;
  private drag: Drag | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly floors: FloorLayer,
  ) {
    this.layer.eventMode = 'none';
  }

  setSelected(id: string | null): void {
    if (id !== this.selectedId) {
      this.cancel();
      this.selectedId = id;
      this.marked = null;
    }
    this.draw();
  }

  /** The floor edited, as the state has it; null when none is, or it is gone. */
  private get floor(): Floor | null {
    return this.board.state()?.floors.find((f) => f.id === this.selectedId) ?? null;
  }

  private get editing(): boolean {
    return this.board.viewer.tool === 'floor-edit' && this.board.viewer.isGm;
  }

  /** The state changed, the tool, or the zoom: the handles are drawn anew. */
  draw(): void {
    const g = this.layer.clear();
    const floor = this.editing ? this.floor : null;
    if (!floor) {
      return;
    }
    const unit = 1 / this.board.view.scale;
    const points = this.drag?.points ?? pointsOf(floor.points);
    if (this.marked !== null && this.marked >= points.length) {
      this.marked = null;
    }
    g.poly(flatOf(points)).stroke({ width: 2 * unit, color: SELECTION_COLOR });
    points.forEach((p, i) => {
      const next = points[(i + 1) % points.length];
      if (!this.drag && Math.hypot(next.x - p.x, next.y - p.y) > 3 * HANDLE * unit) {
        g.circle((p.x + next.x) / 2, (p.y + next.y) / 2, (MIDDLE / 2) * unit)
          .fill({ color: 0xffffff, alpha: 0.7 })
          .stroke({ width: unit, color: SELECTION_COLOR });
      }
    });
    const size = HANDLE * unit;
    points.forEach((p, i) => {
      g.rect(p.x - size / 2, p.y - size / 2, size, size)
        .fill({ color: i === this.marked ? SELECTION_COLOR : 0xffffff })
        .stroke({ width: 1.5 * unit, color: 0x202020 });
    });
  }

  /**
   * A press with the edit tool: on a handle of the selected floor, on a floor (which is then selected), or on none. Whether
   * something is now dragged.
   */
  press(e: FederatedPointerEvent): boolean {
    const at = this.board.view.toBoard(e.global);
    const grip = this.gripAt(at);
    if (grip) {
      const { index, points } = grip;
      this.marked = index;
      this.start({ kind: 'corner', index }, points, at, e);
      return true;
    }
    const floor = floorAt(this.board.state()?.floors ?? [], at);
    this.marked = null;
    if (!floor) {
      this.board.callbacks.selectFloor(null);
      return false;
    }
    this.selectedId = floor.id; // at once, for the drag; the page is told, and says so again
    this.board.callbacks.selectFloor(floor.id);
    this.start({ kind: 'move' }, pointsOf(floor.points), at, e);
    return true;
  }

  private start(grip: Grip, points: Point2[], from: Point2, e: FederatedPointerEvent): void {
    this.drag = {
      grip,
      start: points,
      from,
      press: { x: e.global.x, y: e.global.y },
      points,
    };
    this.draw();
    this.board.requestRender();
  }

  /** What to show at the pointer, as a cursor; null over nothing to take hold of. */
  cursorAt(at: Point2): string | null {
    if (this.gripAt(at)) {
      return 'grab';
    }
    return floorAt(this.board.state()?.floors ?? [], at) ? 'move' : null;
  }

  /** The handle at a point: a corner, or the middle of a side, as the corner it would become. */
  private gripAt(at: Point2): { index: number; points: Point2[] } | null {
    const floor = this.floor;
    if (!floor) {
      return null;
    }
    const reach = REACH / this.board.view.scale;
    const points = pointsOf(floor.points);
    const near = (p: Point2) => Math.hypot(p.x - at.x, p.y - at.y);
    const corner = points
      .map((p, index) => ({ index, distance: near(p) }))
      .sort((a, b) => a.distance - b.distance)[0];
    if (corner.distance <= reach) {
      return { index: corner.index, points };
    }
    if (points.length >= MAX_FLOOR_CORNERS) {
      return null;
    }
    const long = (3 * HANDLE) / this.board.view.scale;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (Math.hypot(b.x - a.x, b.y - a.y) > long && near(middle) <= reach) {
        return {
          index: i + 1,
          points: [...points.slice(0, i + 1), middle, ...points.slice(i + 1)],
        };
      }
    }
    return null;
  }

  dragTo(e: FederatedPointerEvent): void {
    const drag = this.drag;
    if (!drag) {
      return;
    }
    if (drag.press && Math.hypot(e.global.x - drag.press.x, e.global.y - drag.press.y) <= SLOP) {
      return;
    }
    drag.press = null;
    if (drag.grip.kind === 'corner') {
      const { index } = drag.grip;
      const before = drag.start[(index + drag.start.length - 1) % drag.start.length];
      const { point } = placedPoint(this.board, e, 'floor', before);
      drag.points = drag.start.map((p, i) => (i === index ? point : p));
    } else {
      const at = this.board.view.toBoard(e.global);
      // By whole half squares (whole hex steps), so that corners on the grid stay on it.
      const { dx, dy } = e.altKey
        ? { dx: Math.round(at.x - drag.from.x), dy: Math.round(at.y - drag.from.y) }
        : gridSnap(this.board.viewer.gridShape).shift(at.x - drag.from.x, at.y - drag.from.y);
      drag.points = drag.start.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    }
    if (this.selectedId) {
      this.floors.preview(this.selectedId, flatOf(drag.points));
    }
    this.draw();
    this.board.requestRender();
  }

  /** The drag is let go: a floor with other corners is reported, unless they make none. */
  endDrag(): void {
    const drag = this.drag;
    const id = this.selectedId;
    this.drag = null;
    if (drag && id) {
      const moved = drag.press === null;
      this.floors.preview(id, null);
      // A corner put on the line between its neighbours is none any more.
      const points = tidied(drag.points);
      if (moved && (!isFloor(points) || crossesItself(points))) {
        this.board.callbacks.floorRefused('The sides of a floor may not cross.');
      } else if (moved) {
        this.board.callbacks.changeFloor(id, flatOf(points));
      }
    }
    this.draw();
    this.board.requestRender();
  }

  /** Takes away the marked corner. Whether there was one to take. */
  deleteCorner(): boolean {
    const floor = this.editing ? this.floor : null;
    if (!floor || this.marked === null || this.drag) {
      return false;
    }
    const points = pointsOf(floor.points).filter((_, i) => i !== this.marked);
    this.marked = null;
    if (!isFloor(points) || crossesItself(points)) {
      this.board.callbacks.floorRefused('Without that corner it would be no floor.');
    } else {
      this.board.callbacks.changeFloor(floor.id, flatOf(points));
    }
    this.draw();
    this.board.requestRender();
    return true;
  }

  cancel(): void {
    if (this.drag && this.selectedId) {
      this.floors.preview(this.selectedId, null);
    }
    this.drag = null;
  }
}
