import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CanvasMoves, MoveFeature } from './canvas-moves';

describe('CanvasMoves', () => {
  let canvas: HTMLCanvasElement;
  let panel: HTMLDivElement;
  let features: MoveFeature;
  let moves: CanvasMoves;

  const fire = (target: EventTarget, type: string, pointerId = 1) =>
    target.dispatchEvent(new PointerEvent(type, { pointerId, bubbles: true }));

  beforeEach(() => {
    canvas = document.createElement('canvas');
    panel = document.createElement('div');
    document.body.append(canvas, panel);
    features = { move: true };
    moves = new CanvasMoves(canvas, features);
    moves.listen();
  });

  afterEach(() => {
    moves.destroy();
    canvas.remove();
    panel.remove();
  });

  it('follows moves only once the pointer is over the canvas', () => {
    expect(features.move).toBe(false);

    fire(canvas, 'pointerover');
    expect(features.move).toBe(true);
  });

  it('stops following moves over a window lying on the canvas, and again once back on it', () => {
    fire(canvas, 'pointerover');
    fire(canvas, 'pointerout');
    fire(panel, 'pointerover');
    expect(features.move).toBe(false);
    // Moving about the window changes nothing
    fire(panel, 'pointermove');
    expect(features.move).toBe(false);

    fire(canvas, 'pointerover');
    expect(features.move).toBe(true);
  });

  it('keeps following a press begun on the canvas over a window, until it is let go', () => {
    fire(canvas, 'pointerover');
    fire(canvas, 'pointerdown');
    fire(canvas, 'pointerout');
    expect(features.move).toBe(true);

    fire(panel, 'pointerup');
    expect(features.move).toBe(false);
  });

  it('counts each finger pressed on the canvas, and a cancelled press as let go', () => {
    fire(canvas, 'pointerdown', 1);
    fire(canvas, 'pointerdown', 2);
    fire(canvas, 'pointerout', 1);
    fire(panel, 'pointerup', 1);
    expect(features.move).toBe(true);

    fire(panel, 'pointercancel', 2);
    expect(features.move).toBe(false);
  });

  it('is not moved by a press begun on a window', () => {
    fire(panel, 'pointerdown');
    expect(features.move).toBe(false);
    fire(canvas, 'pointerover');
    fire(panel, 'pointerup');
    expect(features.move).toBe(true);
  });

  it('leaves Pixi following every move again once destroyed', () => {
    moves.destroy();
    expect(features.move).toBe(true);

    fire(canvas, 'pointerout');
    expect(features.move).toBe(true);
  });
});
