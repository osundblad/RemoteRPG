import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordingContext, RecordingContext } from '../../testing/recording-context';
import { KeptToken } from './token-batch';
import { TokenEditor } from './token-editor';
import { Circle } from './token-frame';
import { DEFAULT_LOOK, TokenLook } from './token-rendering';

// The canvas is 500 by 400 at the page's corner: the circle's middle is at 250, 200 and its radius 144 (0.36 × 400).
const SCALE = 144;
const circle: Circle = { x: 500, y: 500, r: SCALE }; // a picture pixel to the canvas pixel
const other: KeptToken = {
  id: 7,
  pictureId: 1,
  circle: { x: 300, y: 500, r: SCALE },
  number: 1,
  typed: null,
};

let fixture: ComponentFixture<TokenEditor>;
let canvas: HTMLCanvasElement;
let drawing: RecordingContext;
let moves: Circle[];
let opened: number[];
let done: boolean[];

beforeEach(() => {
  drawing = recordingContext(500, 400);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(drawing.ctx as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get').mockReturnValue(500);
  vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
  fixture = TestBed.createComponent(TokenEditor);
  const image = document.createElement('img');
  fixture.componentRef.setInput('source', { image, width: 1000, height: 1000 });
  fixture.componentRef.setInput('circle', circle);
  fixture.componentRef.setInput('others', [other]);
  fixture.componentRef.setInput('look', DEFAULT_LOOK);
  fixture.componentRef.setInput('name', 'orc 2');
  moves = [];
  opened = [];
  done = [];
  fixture.componentInstance.circleChange.subscribe((c) => {
    moves.push(c);
    fixture.componentRef.setInput('circle', c);
  });
  fixture.componentInstance.opened.subscribe((id) => opened.push(id));
  fixture.componentInstance.done.subscribe((e) => done.push(e.goOn));
  fixture.detectChanges();
  canvas = (fixture.nativeElement as HTMLElement).querySelector('canvas')!;
});
afterEach(() => vi.restoreAllMocks());

function pointer(type: string, x: number, y: number, pointerId = 1, button = 0) {
  canvas.dispatchEvent(
    Object.assign(new MouseEvent(type, { clientX: x, clientY: y, button, bubbles: true }), {
      pointerId,
    }),
  );
}
function press(key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, cancelable: true, ...options });
  canvas.dispatchEvent(event);
  return event;
}

describe('TokenEditor', () => {
  it('moves the picture with the pointer: the circle goes the other way on it', () => {
    pointer('pointerdown', 250, 200);
    pointer('pointermove', 252, 201); // may still be a click
    expect(moves).toEqual([]);
    pointer('pointermove', 280, 190);
    fixture.detectChanges();
    expect(canvas.classList).toContain('dragging');
    pointer('pointerup', 280, 190);
    fixture.detectChanges();

    expect(moves).toEqual([{ x: 470, y: 510, r: SCALE }]);
    expect(canvas.classList).not.toContain('dragging');
    pointer('pointermove', 300, 300);
    expect(moves).toHaveLength(1);
  });

  it('brings a clicked spot to the middle, with the main button only', () => {
    pointer('pointerdown', 350, 250, 1, 2);
    pointer('pointerup', 350, 250, 1, 2);
    expect(moves).toEqual([]);
    pointer('pointerdown', 350, 250);
    pointer('pointerup', 350, 250);
    expect(moves).toEqual([{ x: 600, y: 550, r: SCALE }]);
    pointer('pointerdown', 350, 250);
    pointer('pointercancel', 350, 250);
    expect(moves).toHaveLength(1);
  });

  it('opens a kept token by its badge, at the top right of its ring', () => {
    const at = { x: 250 - 200 + 144 * Math.SQRT1_2, y: 200 - 144 * Math.SQRT1_2 };
    pointer('pointerdown', at.x + 5, at.y);
    pointer('pointerup', at.x + 5, at.y);
    expect(opened).toEqual([7]);
    expect(moves).toEqual([]);
  });

  it('zooms with the wheel round the pointer, never scrolling the page', () => {
    const wheel = new WheelEvent('wheel', {
      deltaY: -300,
      clientX: 350,
      clientY: 200,
      cancelable: true,
    });
    canvas.dispatchEvent(wheel);

    expect(wheel.defaultPrevented).toBe(true);
    const [next] = moves;
    expect(next.r).toBeLessThan(SCALE);
    expect(next.y).toBeCloseTo(500);
    expect(next.x + 100 * (next.r / SCALE)).toBeCloseTo(600); // what was under the pointer still is
  });

  it('pinches with two fingers, keeping what is between them there', () => {
    pointer('pointerdown', 200, 200, 1);
    pointer('pointerdown', 300, 200, 2);
    pointer('pointermove', 350, 200, 2);
    pointer('pointermove', 150, 200, 1);

    const last = moves.at(-1)!;
    expect(last.r).toBeCloseTo(SCALE / 2); // twice as far apart
    expect(last.x).toBeCloseTo(500);
    pointer('pointerup', 350, 200, 2);
    pointer('pointerup', 150, 200, 1);
    expect(opened).toEqual([]);
  });

  it('moves and zooms from the keyboard, a pixel or with Shift ten', () => {
    expect(press('ArrowRight').defaultPrevented).toBe(true);
    press('ArrowDown', { shiftKey: true });
    press('ArrowLeft');
    press('ArrowUp', { shiftKey: true });
    press('+');
    press('-');

    expect(moves[0]).toEqual({ x: 499, y: 500, r: SCALE });
    expect(moves[1]).toEqual({ x: 499, y: 490, r: SCALE });
    expect(moves[3]).toEqual(circle);
    expect(moves[4].r).toBeCloseTo(SCALE / 1.1);
    expect(moves[5].r).toBeCloseTo(SCALE);
    expect(press('a').defaultPrevented).toBe(false);
    press('ArrowLeft', { metaKey: true });
    expect(moves).toHaveLength(6);
  });

  it('is done with Enter, and not again while it is held', () => {
    press('Enter');
    press('Enter', { repeat: true });
    press('Enter', { shiftKey: true });
    expect(done).toEqual([true, false]);
  });

  it('draws the picture, the rings and numbers of the kept tokens and the border', () => {
    const texts = drawing.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0]);
    expect(texts).toEqual(['1']);
    expect(drawing.calls.find((c) => c.name === 'drawImage')!.args.slice(1)).toEqual([
      -250, -300, 1000, 1000,
    ]);
    const border = (7 / 256) * 2 * SCALE;
    expect(drawing.calls).toContainEqual({ name: 'set lineWidth', args: [border] });
    expect(canvas.getAttribute('aria-label')).toContain('Placing orc 2');
  });

  it('draws the circle without a border too, and the color behind; nothing moves while there is no picture', () => {
    drawing.calls.length = 0;
    const bare: TokenLook = { ...DEFAULT_LOOK, border: 0, behind: '#123456' };
    fixture.componentRef.setInput('look', bare);
    fixture.componentRef.setInput('source', null);
    fixture.detectChanges();

    expect(drawing.calls.map((c) => c.name)).not.toContain('drawImage');
    expect(drawing.calls).toContainEqual({ name: 'set fillStyle', args: ['#123456'] });
    expect(drawing.calls).toContainEqual({ name: 'arc', args: [250, 200, 144, 0, 2 * Math.PI] });
    press('ArrowLeft');
    expect(moves).toEqual([]);
  });
});
