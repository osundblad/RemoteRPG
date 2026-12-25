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
  behind: null,
  number: 1,
  typed: null,
};

let fixture: ComponentFixture<TokenEditor>;
let canvas: HTMLCanvasElement;
let drawing: RecordingContext;
let moves: Circle[];
let opened: number[];
let done: boolean[];
let picked: string[];
let missed: number;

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
  picked = [];
  missed = 0;
  fixture.componentInstance.circleChange.subscribe((c) => {
    moves.push(c);
    fixture.componentRef.setInput('circle', c);
  });
  fixture.componentInstance.opened.subscribe((id) => opened.push(id));
  fixture.componentInstance.done.subscribe((e) => done.push(e.goOn));
  fixture.componentInstance.picked.subscribe((color) => picked.push(color));
  fixture.componentInstance.missed.subscribe(() => missed++);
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

  describe('a double-click', () => {
    /** A click of a mouse at a time of its own, in milliseconds. */
    const click = (x: number, y: number, when: number, button = 0) => {
      for (const type of ['pointerdown', 'pointerup']) {
        const event = new MouseEvent(type, { clientX: x, clientY: y, button });
        Object.defineProperty(event, 'timeStamp', { value: when });
        canvas.dispatchEvent(Object.assign(event, { pointerId: 1 }));
      }
    };

    it('brings the spot to the middle, where one click does nothing', () => {
      click(350, 250, 1000);
      expect(moves).toEqual([]);
      click(352, 250, 1300);
      expect(moves).toEqual([{ x: 602, y: 550, r: SCALE }]);
      click(352, 250, 1500); // the first of the next two
      expect(moves).toHaveLength(1);
    });

    it('is two clicks soon after each other, at one spot, of the main button, without a drag between', () => {
      click(350, 250, 1000);
      click(350, 250, 1500);
      click(300, 250, 1600);
      click(300, 250, 1700, 2);
      pointer('pointerdown', 300, 250);
      pointer('pointercancel', 300, 250);
      expect(moves).toEqual([]);
      pointer('pointerdown', 300, 250);
      pointer('pointermove', 320, 250);
      pointer('pointerup', 320, 250);
      expect(moves).toHaveLength(1);
      click(300, 250, 1800);
      expect(moves).toHaveLength(1);
    });

    it('whose first click took a color moves nothing', () => {
      (drawing.ctx as unknown as Record<string, unknown>)['getImageData'] = () => ({
        data: new Uint8ClampedArray(36).fill(255),
      });
      press('i');
      click(350, 250, 1000);
      click(350, 250, 1100);
      expect(picked).toEqual(['#ffffff']);
      expect(moves).toEqual([]);
    });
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
    const bare: TokenLook = { ...DEFAULT_LOOK, border: 0 };
    fixture.componentRef.setInput('look', bare);
    fixture.componentRef.setInput('behind', '#123456');
    fixture.componentRef.setInput('source', null);
    fixture.detectChanges();

    expect(drawing.calls.map((c) => c.name)).not.toContain('drawImage');
    expect(drawing.calls).toContainEqual({ name: 'set fillStyle', args: ['#123456'] });
    expect(drawing.calls).toContainEqual({ name: 'arc', args: [250, 200, 144, 0, 2 * Math.PI] });
    press('ArrowLeft');
    expect(moves).toEqual([]);
  });

  describe('taking a color', () => {
    /** The picture's point the color was last read at. */
    const readAt = () => {
      const [, x, y] = drawing.calls
        .filter((c) => c.name === 'drawImage')
        .map((c) => c.args as number[])
        .filter((args) => args[1] <= 1 && args[3] === 1000 && Number.isInteger(args[1]))
        .at(-1)!;
      return { x: 1 - x, y: 1 - y };
    };
    const picking = () => fixture.componentInstance.picking();
    let pixel: number[];

    beforeEach(() => {
      pixel = [0x12, 0x34, 0x56, 255];
      (drawing.ctx as unknown as Record<string, unknown>)['getImageData'] = () => ({
        data: new Uint8ClampedArray(Array.from({ length: 9 }, () => pixel).flat()),
      });
      canvas.focus();
      press('i');
      drawing.calls.length = 0;
      fixture.detectChanges();
    });

    it('starts at the middle, nothing dimmed, without the other tokens, and with the color there behind the picture', () => {
      expect(picking()).toBe(true);
      expect(canvas.classList).toContain('picking');
      expect(canvas.getAttribute('aria-label')).toContain('Taking a color');
      expect(drawing.calls.map((c) => c.name)).not.toContain('fillText');
      expect(drawing.calls.map((c) => c.name)).not.toContain('rect');
      expect(drawing.calls).toContainEqual({ name: 'set fillStyle', args: ['#123456'] });
      expect(drawing.calls).toContainEqual({ name: 'moveTo', args: [238, 200] }); // the crosshair
    });

    it('takes the color clicked, and is done; the token stays where it is', () => {
      pointer('pointerdown', 350, 250);
      pointer('pointerup', 350, 250);
      expect(readAt()).toEqual({ x: 600, y: 550 });
      expect(picked).toEqual(['#123456']);
      expect(picking()).toBe(false);
      expect(moves).toEqual([]);
    });

    it('shows the color under the pointer, and none once it has left', () => {
      pixel = [0xaa, 0xbb, 0xcc, 255];
      pointer('pointermove', 300, 200);
      drawing.calls.length = 0;
      fixture.detectChanges();
      expect(drawing.calls).toContainEqual({ name: 'set fillStyle', args: ['#aabbcc'] });
      expect(drawing.calls.map((c) => c.name)).not.toContain('moveTo');

      canvas.dispatchEvent(new Event('pointerleave'));
      drawing.calls.length = 0;
      fixture.detectChanges();
      expect(drawing.calls).not.toContainEqual({ name: 'set fillStyle', args: ['#aabbcc'] });
      expect(picked).toEqual([]);
    });

    it('goes on where there is no color', () => {
      pixel = [0, 0, 0, 0];
      pointer('pointerdown', 350, 250);
      pointer('pointerup', 350, 250);
      expect(missed).toBe(1);
      expect(picked).toEqual([]);
      expect(picking()).toBe(true);
    });

    it('moves and zooms the picture only to look: the token stays as placed', () => {
      pointer('pointerdown', 250, 200);
      pointer('pointermove', 300, 200);
      pointer('pointerup', 300, 200);
      expect(picked).toEqual([]); // a drag takes nothing
      pointer('pointerdown', 250, 200);
      pointer('pointerup', 250, 200);
      expect(readAt()).toEqual({ x: 450, y: 500 });
      expect(moves).toEqual([]);

      drawing.calls.length = 0;
      fixture.detectChanges();
      expect(drawing.calls.find((c) => c.name === 'drawImage')!.args.slice(1)).toEqual([
        -250, -300, 1000, 1000,
      ]);
      press('i');
      press('+');
      expect(moves).toEqual([]);
    });

    it('is steered with the arrow keys and taken with Enter, which is not Done', () => {
      press('ArrowRight', { shiftKey: true });
      press('ArrowDown');
      press('ArrowUp', { shiftKey: true });
      press('ArrowLeft');
      press('Enter', { repeat: true });
      expect(picked).toEqual([]);
      expect(press('Enter').defaultPrevented).toBe(true);
      expect(readAt()).toEqual({ x: 509, y: 491 });
      expect(picked).toEqual(['#123456']);
      press('i');
      press(' ');
      expect(picked).toHaveLength(2);
      expect(done).toEqual([]);
      expect(moves).toEqual([]);
    });

    it('is given up with Escape, wherever the keyboard is, or I again', () => {
      canvas.blur();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(picking()).toBe(false);
      press('I');
      expect(picking()).toBe(true);
      press('I');
      expect(picking()).toBe(false);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(picked).toEqual([]);
    });
  });
});
