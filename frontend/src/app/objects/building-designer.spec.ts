import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import { bounds, BuildingDesign, floorAt, innerWalls, rectangle, rooms } from './building-design';
import { BuildingDesigner } from './building-designer';

/** A house of 4 by 3 squares in the middle of the workspace: half squares 12 to 20 across, 12 to 18 down. */
const house = () => rectangle(4, 3);

/** The designer, its changes fed back to it as the page does. jsdom draws nothing: the canvas has no context. */
function render(design: BuildingDesign = house()) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const fixture = TestBed.createComponent(BuildingDesigner);
  fixture.componentRef.setInput('design', design);
  const changes: BuildingDesign[] = [];
  let dropped = 0;
  fixture.componentInstance.changed.subscribe((d) => {
    changes.push(d);
    fixture.componentRef.setInput('design', d);
  });
  fixture.componentInstance.dropped.subscribe(() => dropped++);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const canvas = el.querySelector('canvas')!;
  /** A pointer event at (x, y) in half squares: jsdom lays nothing out, so a half square is 16 pixels from 0. */
  const pointer = (type: string, x: number, y: number, extra: MouseEventInit = {}) => {
    canvas.dispatchEvent(
      new MouseEvent(type, {
        clientX: x * 16,
        clientY: y * 16,
        button: 0,
        buttons: 1,
        bubbles: true,
        ...extra,
      }),
    );
    fixture.detectChanges();
  };
  const click = (x: number, y: number, extra: MouseEventInit = {}) => {
    pointer('pointerdown', x, y, extra);
    pointer('pointerup', x, y, extra);
  };
  const tool = (label: string) => {
    (el.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement).click();
    fixture.detectChanges();
  };
  const key = (key: string, extra: KeyboardEventInit = {}) => {
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...extra }));
    fixture.detectChanges();
  };
  const last = () => changes.at(-1)!;
  const hint = () => el.querySelector('.hint')?.textContent?.trim();
  return { fixture, el, changes, last, pointer, click, tool, key, hint, dropped: () => dropped };
}

describe('BuildingDesigner', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('draws the plan on a canvas of its size, so it shows before the pointer moves over it', () => {
    const drawnAt: [number, number][] = [];
    const { ctx } = recordingContext(512, 512);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      drawnAt.push([this.width, this.height]);
      return ctx as never;
    });
    const fixture = TestBed.createComponent(BuildingDesigner);
    fixture.componentRef.setInput('design', house());
    fixture.detectChanges();
    // Given its size after it was drawn on, a canvas is emptied.
    expect(drawnAt).toEqual([[512, 512]]);

    // And again at each change.
    fixture.componentRef.setInput('design', rectangle(6, 5));
    fixture.detectChanges();
    expect(drawnAt).toHaveLength(2);
  });

  it('adds squares where a drag starts outside the building, and takes them away where it starts inside', () => {
    const { pointer, last, changes, key } = render();
    // From the square right of the house (columns 10 and 11 of row 6), across two squares.
    pointer('pointerdown', 21, 13);
    pointer('pointermove', 23, 13);
    pointer('pointermove', 23.5, 13.5);
    pointer('pointerup', 23, 13);
    expect(bounds(last())).toEqual({ left: 12, top: 12, right: 24, bottom: 18 });
    // The whole drag is passed on once, when it ends.
    expect(changes).toHaveLength(1);

    pointer('pointerdown', 13, 13);
    expect(changes).toHaveLength(1);
    pointer('pointerup', 13, 13);
    expect(floorAt(last(), 12, 12)).toBeNull();
    // One undo takes back the whole drag that took the square away.
    key('z', { ctrlKey: true });
    expect(bounds(last())).toEqual({ left: 12, top: 12, right: 24, bottom: 18 });
  });

  it('draws a chain of inner walls, ended with Escape or the end-line key', () => {
    const { tool, click, key, last } = render();
    tool('Inner wall');
    click(16, 12);
    click(16.2, 15.9); // snapped to the half square, and kept straight down
    click(19.6, 16);
    expect(innerWalls(last())).toEqual([
      { x1: 16, y1: 16, x2: 20, y2: 16 },
      { x1: 16, y1: 12, x2: 16, y2: 16 },
    ]);
    // The corner of walls closes off the top right; the rest reaches round under it.
    expect(rooms(last())).toHaveLength(2);

    key('Escape');
    click(14, 12);
    const count = innerWalls(last()).length;
    // A new first end: nothing is added until the second click.
    expect(innerWalls(last())).toHaveLength(count);
    key(' ');
    click(14, 18);
    expect(innerWalls(last())).toHaveLength(count);
  });

  it('puts doors and windows only along walls, saying so otherwise', () => {
    const { tool, click, last, hint, changes } = render();
    tool('Door');
    click(14, 15);
    click(16, 15);
    expect(changes).toHaveLength(0);
    expect(hint()).toContain('go along a wall');

    tool('Window');
    click(13, 12);
    click(14, 12);
    expect(last().openings).toContainEqual({ x1: 13, y1: 12, x2: 14, y2: 12, kind: 'WINDOW' });
  });

  it('gives a room the floor picked', () => {
    const { tool, click, last, el, fixture } = render();
    tool('Inner wall');
    click(16, 12);
    click(16, 18);
    tool('Floor');
    const floor = el.querySelector('select[name="floor"]') as HTMLSelectElement;
    floor.value = 'd';
    floor.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    click(18, 14);
    expect(floorAt(last(), 19, 17)).toBe('d');
    expect(floorAt(last(), 12, 12)).toBe('a');
  });

  it('erases walls whole, or with Shift the piece between the walls crossing them', () => {
    const { tool, click, key, last } = render();
    tool('Inner wall');
    click(12, 15);
    click(20, 15);
    key('Escape');
    click(16, 12);
    click(16, 18);
    tool('Erase');
    click(13, 15, { shiftKey: true });
    expect(innerWalls(last())).toEqual([
      { x1: 16, y1: 15, x2: 20, y2: 15 },
      { x1: 16, y1: 12, x2: 16, y2: 18 },
    ]);
    click(18, 15);
    expect(innerWalls(last())).toEqual([{ x1: 16, y1: 12, x2: 16, y2: 18 }]);
  });

  it('undoes and redoes, with the keys or the buttons', () => {
    const { tool, click, key, last, el, fixture } = render();
    const undo = el.querySelector('button[aria-label="Undo"]') as HTMLButtonElement;
    const redo = el.querySelector('button[aria-label="Redo"]') as HTMLButtonElement;
    expect(undo.disabled).toBe(true);
    tool('Inner wall');
    click(16, 12);
    click(16, 18);
    expect(innerWalls(last())).toHaveLength(1);

    key('z', { ctrlKey: true });
    expect(innerWalls(last())).toHaveLength(0);
    expect(redo.disabled).toBe(false);
    key('z', { ctrlKey: true, shiftKey: true });
    expect(innerWalls(last())).toHaveLength(1);
    undo.click();
    fixture.detectChanges();
    expect(innerWalls(last())).toHaveLength(0);
    redo.click();
    fixture.detectChanges();
    expect(innerWalls(last())).toHaveLength(1);
  });

  it('drops the design only once that is confirmed', () => {
    const { el, fixture, dropped } = render();
    const back = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Back to a generated house'),
    )!;
    back.click();
    fixture.detectChanges();
    const dialog = el.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('The design is dropped');
    (dialog.querySelector('button.danger, button:last-of-type') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(dropped()).toBe(1);
  });

  it('puts hearths a square across inside the building, and erases them', () => {
    const { tool, click, last, hint, changes } = render();
    tool('Hearth');
    click(0.2, 0.2);
    expect(changes).toHaveLength(0);
    expect(hint()).toContain('A hearth goes inside the building');
    click(16.2, 14.9);
    expect(last().hearths).toEqual([{ x: 15, y: 14 }]);
    tool('Erase');
    click(15.5, 14.5);
    expect(last().hearths).toEqual([]);
  });

  describe('zoomed in', () => {
    /** The mouse wheel turned by {@code deltaY} at (x, y) in half squares of the fitted plan; whether it was taken. */
    const wheel = (
      canvas: HTMLCanvasElement,
      x: number,
      y: number,
      deltaY: number,
      extra: WheelEventInit = {},
    ) => {
      const event = new WheelEvent('wheel', {
        clientX: x * 16,
        clientY: y * 16,
        deltaY,
        bubbles: true,
        cancelable: true,
        ...extra,
      });
      canvas.dispatchEvent(event);
      return event.defaultPrevented;
    };

    it('shows the plan up to six times its size round the pointer, a press going where it shows', () => {
      const { el, tool, click, last } = render();
      const canvas = el.querySelector('canvas')!;
      expect(wheel(canvas, 16, 16, -100_000)).toBe(true);
      // Zoomed in six times round the middle: a press 6 half squares of the canvas from it is 1 of the plan.
      tool('Hearth');
      click(22, 22);
      expect(last().hearths).toEqual([{ x: 16, y: 16 }]);
      // Zoomed in as far as it goes, the wheel scrolls the page on; but a pinch on a trackpad (Ctrl) never does.
      expect(wheel(canvas, 0, 0, -100)).toBe(false);
      expect(wheel(canvas, 0, 0, -100, { ctrlKey: true })).toBe(true);
    });

    it('moves round with a drag of the right button', () => {
      const { el, tool, click, last, pointer } = render();
      wheel(el.querySelector('canvas')!, 16, 16, -100_000);
      pointer('pointerdown', 20, 20, { button: 2, buttons: 2 });
      pointer('pointermove', 14, 14, { buttons: 2 });
      pointer('pointerup', 14, 14, { button: 2 });
      // Moved 6 half squares of the canvas (96 pixels) up and left: 1 half square of the plan.
      tool('Hearth');
      click(16, 16);
      expect(last().hearths).toEqual([{ x: 16, y: 16 }]);
    });

    it('moves round with the left button while Space is held over the plan, and Space then scrolls nothing', () => {
      const { el, tool, click, last, pointer, fixture, changes } = render();
      const canvas = el.querySelector('canvas')!;
      wheel(canvas, 16, 16, -100_000);
      tool('Hearth');
      const space = (type: 'keydown' | 'keyup', target: EventTarget = window) => {
        const event = new KeyboardEvent(type, { key: ' ', bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        fixture.detectChanges();
        return event.defaultPrevented;
      };
      // Away from the plan, Space is the page's.
      expect(space('keydown')).toBe(false);
      space('keyup');
      pointer('pointerenter', 16, 16);
      expect(space('keydown')).toBe(true);
      expect(canvas.style.cursor).toBe('grab');
      pointer('pointerdown', 20, 20, { button: 0, buttons: 1 });
      expect(canvas.style.cursor).toBe('grabbing');
      pointer('pointermove', 14, 14, { buttons: 1 });
      pointer('pointerup', 14, 14, { button: 0 });
      space('keyup');
      // The drag moved the plan: it placed no hearth.
      expect(changes).toEqual([]);
      click(16, 16);
      expect(last().hearths).toEqual([{ x: 16, y: 16 }]);

      // Typed into a field, it is a space.
      const field = document.createElement('input');
      document.body.appendChild(field);
      expect(space('keydown', field)).toBe(false);
      field.remove();
    });

    it('fits the whole plan in view again with Fit, which is off while it is', () => {
      const { el, fixture } = render();
      const fit = el.querySelector<HTMLButtonElement>('button[aria-label="Fit the plan"]')!;
      expect(fit.disabled).toBe(true);
      wheel(el.querySelector('canvas')!, 16, 16, -500);
      fixture.detectChanges();
      expect(fit.disabled).toBe(false);
      fit.click();
      fixture.detectChanges();
      expect(fit.disabled).toBe(true);
      expect(fixture.componentInstance.view()).toEqual({ scale: 1, x: 0, y: 0 });
    });
  });

  it('ends a chain of walls with a right click, which opens no menu', () => {
    const { tool, click, el, changes, fixture } = render();
    tool('Inner wall');
    click(16, 12);
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    el.querySelector('canvas')!.dispatchEvent(menu);
    fixture.detectChanges();
    expect(menu.defaultPrevented).toBe(true);
    click(16, 18);
    expect(changes).toHaveLength(0);
  });

  it('names the rooms of the plan for those who cannot see it', () => {
    const { el } = render();
    expect(el.querySelector('canvas')?.getAttribute('aria-label')).toBe(
      'Plan of the building: 1 room',
    );
  });
});
