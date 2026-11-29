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

  it('paints a drawing that changed anew, keeping its place', () => {
    const { strokes } = layer();
    strokes.sync(renderState({ strokes: [line, stroke({ id: 's2', points: [5, 5, 9, 9] })] }));
    const view = strokes.layer.children[0] as Graphics;
    const before = view.bounds.width;

    strokes.sync(
      renderState({
        strokes: [{ ...line, points: [0, 0, 300, 0] }, stroke({ id: 's2', points: [5, 5, 9, 9] })],
      }),
    );

    expect(strokes.layer.children[0]).toBe(view);
    expect(view.bounds.width).toBeGreaterThan(before);
  });

  it('glows along the drawings selected, a little wider than each is drawn', () => {
    const thick = stroke({ id: 's2', points: [0, 50, 100, 50], width: 10 });
    const state = renderState({ strokes: [line, thick] });
    const made = fakeBoard({}, state);
    const strokes = new StrokeLayer(made.board, new Graphics());
    strokes.sync(state);
    const widths = () =>
      strokes.highlight.context.instructions
        .filter((i) => i.action === 'stroke')
        .map((i) => (i.data as { style: { width: number } }).style.width);
    expect(widths()).toEqual([]);

    strokes.setSelected(['s2', 'gone']);
    expect(strokes.selectedStrokes()).toEqual([thick]);
    expect(widths()).toEqual([10 + 12]);
    strokes.setSelected([]);
    expect(widths()).toEqual([]);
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

  describe('erased in part', () => {
    const across = stroke({ id: 's1', points: [0, 0, 100, 0] });
    const above = stroke({ id: 's2', points: [0, 50, 100, 50] });
    const state = renderState({ strokes: [across, above] });

    function cutLayer() {
      const made = fakeBoard({}, state);
      const strokes = new StrokeLayer(made.board, new Graphics());
      strokes.sync(state);
      const touched = strokes.cut(state.strokes, [50, 0], 8);
      return { ...made, strokes, touched };
    }

    it('shows what is left of a drawing, reaching half its width further than the eraser', () => {
      const { strokes, touched } = cutLayer();

      expect(touched).toBe(true);
      expect(strokes.partsOf(across)).toEqual([
        [0, 0, 40, 0],
        [60, 0, 100, 0],
      ]);
      expect(strokes.partsOf(above)).toEqual([above.points]);
      expect(strokes.cut(state.strokes, [50, 0], 8)).toBe(false); // nothing left there
      // More can be cut of it meanwhile, but it is not there to be erased whole.
      expect(strokes.cuttable('s1')).toBe(true);
      expect(strokes.erasable('s1')).toBe(false);
    });

    it('is whole again should the server not cut it', () => {
      const { strokes } = cutLayer();
      const view = strokes.layer.children[0] as Graphics;
      strokes.cut([across], [0, 0], 8);
      strokes.cut([across], [100, 0], 8);
      expect(view.bounds.width).toBeLessThan(90);
      strokes.awaitCuts();

      vi.advanceTimersByTime(2500);

      expect(strokes.partsOf(across)).toEqual([across.points]);
      expect(view.bounds.width).toBeGreaterThanOrEqual(100);
    });

    it('stays cut while it is being cut further', () => {
      const { strokes } = cutLayer();
      strokes.awaitCuts();
      strokes.cut([across], [0, 0], 8);

      vi.advanceTimersByTime(2500);

      expect(strokes.partsOf(across)[0]).toEqual([10, 0, 40, 0]);
    });

    it('gives its place in the stack to the pieces the server sends', () => {
      const { strokes } = cutLayer();
      const top = strokes.layer.children[1];
      strokes.awaitCuts();

      strokes.sync(
        renderState({
          strokes: [
            stroke({ id: 'p1', points: [0, 0, 40, 0] }),
            stroke({ id: 'p2', points: [60, 0, 100, 0] }),
            above,
          ],
        }),
      );

      expect(strokes.layer.children).toHaveLength(3);
      expect(strokes.layer.children[2]).toBe(top);
      expect(() => vi.advanceTimersByTime(2500)).not.toThrow();
    });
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
