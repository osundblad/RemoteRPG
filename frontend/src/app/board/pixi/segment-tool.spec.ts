import { Graphics } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { fakeBoard, press, renderState, stroke } from '../../../testing/pixi-board';
import { FederatedPointerEvent, Point } from 'pixi.js';
import type { Viewer } from './board-context';
import { SegmentTool } from './segment-tool';

/** A click at a point on the board (shown at its natural size), with keys held when asked. */
function click(
  x: number,
  y: number,
  keys: { ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean } = {},
) {
  return {
    ...press(x, y),
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...keys,
    global: new Point(x, y),
  } as unknown as FederatedPointerEvent;
}

function tool(viewer: Partial<Viewer>, state = renderState()) {
  const made = fakeBoard(viewer, state);
  made.board.view.setBoard(0, 0, 1400, 1050);
  made.board.view.applyView(400, 300, 1);
  const preview = new Graphics();
  return { ...made, preview, segments: new SegmentTool(made.board, preview) };
}

describe('SegmentTool', () => {
  it('chains walls click after click, each from the last point, on the half-square grid', () => {
    const { segments } = tool({ tool: 'wall' });
    const commit = vi.fn();

    segments.place(click(2, 3), 35, true, commit);
    expect(segments.chaining).toBe(true);
    segments.place(click(139, 4), 35, true, commit);
    segments.place(click(141, 68), 35, true, commit);

    expect(commit.mock.calls).toEqual([
      [
        { x: 0, y: 0 },
        { x: 140, y: 0 },
      ],
      [
        { x: 140, y: 0 },
        { x: 140, y: 70 },
      ],
    ]);
  });

  it('makes a door of two clicks and then stops, ignoring a click too close to the first', () => {
    const { segments } = tool({ tool: 'door' });
    const commit = vi.fn();

    segments.place(click(0, 0), 35, false, commit);
    segments.place(click(10, 0), 35, false, commit); // too short
    expect(commit).not.toHaveBeenCalled();
    expect(segments.chaining).toBe(true);
    segments.place(click(140, 0), 35, false, commit);

    expect(commit).toHaveBeenCalledWith({ x: 0, y: 0 }, { x: 140, y: 0 });
    expect(segments.chaining).toBe(false);
  });

  it('shows the segment to come from the last point to the pointer, and nothing once the chain is ended', () => {
    const { segments, preview } = tool({ tool: 'wall' });

    segments.place(click(0, 0), 35, true, vi.fn());
    segments.follow(click(280, 0));
    expect(preview.bounds.width).toBeGreaterThanOrEqual(280);

    expect(segments.end()).toBe(true);
    expect(preview.bounds.width).toBe(0);
    expect(segments.end()).toBe(false); // no chain open any more
  });

  it('places a straight line on whole pixels, or on the half-square grid while Alt is held', () => {
    const { segments } = tool({ tool: 'line' });
    const commit = vi.fn();

    segments.place(click(12.5, 17.25), 4, true, commit);
    segments.place(click(52, 17), 4, true, commit);
    segments.end();
    segments.place(click(12, 17, { altKey: true }), 4, true, commit);
    segments.place(click(52, 17, { altKey: true }), 4, true, commit);

    expect(commit.mock.calls).toEqual([
      [
        { x: 13, y: 17 },
        { x: 52, y: 17 },
      ],
      [
        { x: 0, y: 0 },
        { x: 35, y: 0 },
      ],
    ]);
  });

  it('keeps a free line level, upright or at 45 degrees while Shift is held', () => {
    const { segments } = tool({ tool: 'line' });
    const commit = vi.fn();

    segments.place(click(100, 100), 4, true, commit);
    segments.place(click(200, 108, { shiftKey: true }), 4, true, commit);

    expect(commit).toHaveBeenCalledWith({ x: 100, y: 100 }, { x: 200, y: 100 });
  });

  it('with Ctrl, puts the point on the end of a line nearby, ringed beforehand', () => {
    const lines = renderState({ strokes: [stroke({ id: 's1', points: [300, 300, 400, 400] })] });
    const { segments, preview } = tool({ tool: 'line' }, lines);
    const commit = vi.fn();

    segments.hover(click(305, 296, { ctrlKey: true }));
    expect(preview.bounds.width).toBeGreaterThan(0); // the ring on the line's end
    segments.place(click(305, 296, { ctrlKey: true }), 4, true, commit);
    segments.place(click(500, 300), 4, true, commit);

    expect(commit).toHaveBeenCalledWith({ x: 300, y: 300 }, { x: 500, y: 300 });
  });

  it('keeps every point on the board', () => {
    const { segments } = tool({ tool: 'line' });
    const commit = vi.fn();

    segments.place(click(-50, 10), 4, true, commit);
    segments.place(click(2000, 10), 4, true, commit);

    expect(commit).toHaveBeenCalledWith({ x: 0, y: 10 }, { x: 1400, y: 10 });
  });
});
