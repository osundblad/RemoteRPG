import { FederatedPointerEvent, Point } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Wall, WallSegment } from '../../core/models';
import { fakeBoard, press, renderState, wall } from '../../../testing/pixi-board';
import type { Viewer } from './board-context';
import { FreehandTool } from './freehand-tool';

function at(x: number, y: number, altKey = false): FederatedPointerEvent {
  return {
    ...press(x, y),
    altKey,
    global: new Point(x, y),
  } as unknown as FederatedPointerEvent;
}

describe('FreehandTool', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function tool(walls: Wall[] = [], viewer: Partial<Viewer> = {}) {
    const state = renderState({ walls });
    const made = fakeBoard({ tool: 'freehand-wall', ...viewer }, state);
    made.board.view.setBoard(0, 0, 1400, 1050);
    made.board.view.applyView(400, 300, 1);
    const freehand = new FreehandTool(made.board);
    /** Draws along the points given, in steps of 5, and lets go. */
    const draw = (points: [number, number][], alt = false) => {
      freehand.press(at(...points[0], alt));
      points.slice(1).forEach(([x, y], i) => {
        const [px, py] = points[i];
        const steps = Math.ceil(Math.hypot(x - px, y - py) / 5);
        for (let k = 1; k <= steps; k++) {
          freehand.follow(at(px + ((x - px) * k) / steps, py + ((y - py) * k) / steps, alt));
        }
      });
    };
    const made1 = () => made.callbacks.addWalls.mock.calls.flatMap((c) => c[1]) as WallSegment[];
    return { ...made, state, freehand, draw, walls: made1 };
  }

  const upright = wall({ id: 'u', x1: 203, y1: 0, x2: 203, y2: 300 });

  it('makes one wall of what is drawn, off the grid and with its corners', () => {
    const { freehand, draw, callbacks, walls } = tool();
    draw([
      [13, 17],
      [211, 23],
      [204, 188],
    ]);
    expect(callbacks.addWalls).not.toHaveBeenCalled();
    freehand.finish();

    expect(callbacks.addWalls).toHaveBeenCalledOnce();
    const [made] = walls();
    expect(made).toMatchObject({ x1: 13, y1: 17, x2: 204, y2: 188 });
    expect(made.bends!.length).toBeLessThanOrEqual(8);
    expect(made.bends!.some((v) => Math.abs(v - 211) < 4)).toBe(true);
  });

  it('catches an end along a wall, going a hair past it, and on a wall’s end exactly', () => {
    const { freehand, draw, walls } = tool([upright]);
    draw([
      [20, 100],
      [196, 100],
    ]);
    expect(freehand.layer.bounds.maxX).toBeGreaterThan(208); // the ring
    freehand.finish();
    expect(walls()[0]).toEqual({ x1: 20, y1: 100, x2: 203.5, y2: 100 });

    draw([
      [198, 295],
      [20, 260],
    ]);
    freehand.finish();
    expect(walls()[1]).toMatchObject({ x1: 203, y1: 300 });
  });

  it('closes on its own start, but not before it has left it', () => {
    const { freehand, draw, walls } = tool();
    draw([
      [100, 100],
      [108, 100],
    ]);
    freehand.finish();
    expect(walls()).toEqual([]);

    draw([
      [100, 100],
      [300, 100],
      [300, 300],
      [100, 300],
      [95, 107],
    ]);
    freehand.finish();
    expect(walls()[0]).toMatchObject({ x1: 100, y1: 100, x2: 100, y2: 100 });
  });

  it('closes from 12 pixels of the screen with the map small, where a wall catches from fewer', () => {
    const { freehand, draw, walls, board } = tool([
      wall({ id: 'u', x1: 1203, y1: 0, x2: 1203, y2: 1000 }),
    ]);
    board.view.applyView(800, 600, 0.5); // a pixel of the screen is two of the board
    draw([
      [100, 100],
      [300, 100],
      [300, 300],
      [100, 300],
      [100, 111],
    ]);
    freehand.finish();
    expect(walls()[0]).toMatchObject({ x1: 200, y1: 200, x2: 200, y2: 200 });

    draw([
      [400, 400],
      [591, 400], // 10 pixels of the screen away from the wall
    ]);
    freehand.finish();
    expect(walls()[1]).toMatchObject({ x2: 1182 });
  });

  it('catches nothing with Alt, pressed or let go of without moving too', () => {
    const { freehand, draw, walls } = tool([upright]);
    draw(
      [
        [20, 100],
        [196, 100],
      ],
      true,
    );
    freehand.finish();
    expect(walls()[0]).toMatchObject({ x2: 196 });

    draw([
      [20, 200],
      [196, 200],
    ]);
    freehand.altChanged(true);
    freehand.finish();
    expect(walls()[1]).toMatchObject({ x2: 196 });
  });

  it('makes nothing of a line dropped, nor of a slip of the hand', () => {
    const { freehand, draw, callbacks } = tool();
    draw([
      [20, 100],
      [196, 100],
    ]);
    expect(freehand.cancel()).toBe(true);
    freehand.finish();
    expect(freehand.cancel()).toBe(false);
    draw([
      [20, 100],
      [28, 103],
    ]);
    freehand.finish();
    expect(callbacks.addWalls).not.toHaveBeenCalled();
    expect(freehand.layer.bounds.width).toBe(0);
  });

  it('shows the wall let go of until the board’s walls change, or for three seconds', () => {
    const { freehand, draw, state } = tool();
    const line: [number, number][] = [
      [20, 100],
      [196, 100],
    ];
    draw(line);
    freehand.finish();
    freehand.sync();
    expect(freehand.layer.bounds.width).toBeGreaterThan(170);
    state.walls = [upright];
    freehand.sync();
    expect(freehand.layer.bounds.width).toBeLessThan(20); // the loose ends of the upright one

    state.walls = [];
    draw(line);
    freehand.finish();
    vi.advanceTimersByTime(3000);
    expect(freehand.layer.bounds.width).toBe(0);
  });

  it('marks the loose ends of walls while in the GM’s hand', () => {
    const loose = tool([upright]);
    loose.freehand.draw();
    expect(loose.freehand.layer.bounds.minY).toBeLessThan(0);
    expect(loose.freehand.layer.bounds.maxY).toBeGreaterThan(300);
    for (const viewer of [{ tool: 'wall' }, { isGm: false }] as Partial<Viewer>[]) {
      const other = tool([upright], viewer);
      other.freehand.draw();
      expect(other.freehand.layer.bounds.height).toBe(0);
    }
  });

  it('forgets what was under way on another map', () => {
    const { freehand, draw, callbacks } = tool([upright]);
    draw([
      [20, 100],
      [150, 100],
    ]);
    freehand.reset();
    freehand.finish();
    expect(callbacks.addWalls).not.toHaveBeenCalled();
  });
});
