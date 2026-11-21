import { Graphics } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard, renderState, stroke } from '../../../testing/pixi-board';
import { StrokeLayer } from './stroke-layer';

function layer() {
  const made = fakeBoard();
  const preview = new Graphics();
  return { ...made, preview, strokes: new StrokeLayer(made.board, preview) };
}

const line = stroke({ id: 's1', points: [0, 0, 100, 100] });

describe('StrokeLayer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows the drawings of the state, and lets go of the ones that are gone', () => {
    const { strokes } = layer();

    strokes.sync(renderState({ strokes: [line, stroke({ id: 's2', points: [5, 5, 9, 9] })] }));
    expect(strokes.layer.children).toHaveLength(2);
    expect(strokes.erasable('s1')).toBe(true);

    strokes.sync(renderState({ strokes: [line] }));
    expect(strokes.layer.children).toHaveLength(1);
    expect(strokes.erasable('s2')).toBe(false);
  });

  it('draws a line where the pen goes, skipping steps too small to see, and sends it once let go', () => {
    const { strokes, callbacks, preview } = layer();

    strokes.start({ x: 10, y: 10 });
    strokes.extend({ x: 10.5, y: 10.5 }); // closer than 2 screen pixels
    strokes.extend({ x: 20.123, y: 30.456 });
    expect(preview.bounds.width).toBeGreaterThan(0);
    expect(callbacks.addStroke).not.toHaveBeenCalled();
    strokes.finish();

    expect(callbacks.addStroke).toHaveBeenCalledWith([10, 10, 20.12, 30.46]);
    expect(preview.bounds.width).toBe(0);
  });

  it('keeps a finished line on the board until the server sends it back, or for three seconds', () => {
    const { strokes } = layer();

    strokes.line({ x: 0, y: 0 }, { x: 50, y: 50 });
    expect(strokes.layer.children).toHaveLength(1); // the stand-in

    strokes.sync(renderState({ strokes: [line] }));
    expect(strokes.layer.children).toHaveLength(1); // the server's copy only

    strokes.line({ x: 0, y: 0 }, { x: 70, y: 70 });
    expect(strokes.layer.children).toHaveLength(2);
    vi.advanceTimersByTime(3000);
    expect(strokes.layer.children).toHaveLength(1);
  });

  it('sends a very long line in pieces, each going on from where the last ended', () => {
    const { strokes, callbacks } = layer();

    strokes.start({ x: 0, y: 0 });
    for (let i = 1; i <= 2000; i++) {
      strokes.extend({ x: i * 3, y: 0 });
    }
    strokes.finish();

    expect(callbacks.addStroke).toHaveBeenCalledTimes(2);
    const [first, second] = callbacks.addStroke.mock.calls.map((call) => call[0] as number[]);
    expect(first.length / 2).toBe(1800);
    expect(second.slice(0, 2)).toEqual(first.slice(-2));
  });

  it('drops a line given up, sending nothing', () => {
    const { strokes, callbacks, preview } = layer();

    strokes.start({ x: 0, y: 0 });
    strokes.extend({ x: 50, y: 50 });
    strokes.cancel();
    strokes.finish();

    expect(callbacks.addStroke).not.toHaveBeenCalled();
    expect(preview.bounds.width).toBe(0);
  });

  it('hides an erased drawing at once, and shows it again should the server not take it away', () => {
    const { strokes, callbacks } = layer();
    strokes.sync(renderState({ strokes: [line] }));
    const drawn = strokes.layer.children[0];

    strokes.erase('s1');
    expect(callbacks.eraseStroke).toHaveBeenCalledWith('s1');
    expect(drawn.visible).toBe(false);
    expect(strokes.erasable('s1')).toBe(false);

    vi.advanceTimersByTime(2500);
    expect(drawn.visible).toBe(true);
    expect(strokes.erasable('s1')).toBe(true);
  });

  it('drops what is under way when another map is shown', () => {
    const { strokes } = layer();
    strokes.sync(renderState({ strokes: [line] }));
    strokes.line({ x: 0, y: 0 }, { x: 50, y: 50 });
    strokes.erase('s1');

    strokes.reset();

    expect(strokes.layer.children).toHaveLength(1); // the stand-in went
    expect(strokes.erasable('s1')).toBe(true);
  });
});
