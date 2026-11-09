import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeFromBackdrop, suppressContextMenu } from './backdrop';

describe('closeFromBackdrop', () => {
  const canvas = document.createElement('canvas');
  const backdrop = document.createElement('div');
  const pressed: PointerEvent[] = [];
  canvas.addEventListener('pointerdown', (e) => pressed.push(e as PointerEvent));
  /** The board is found below only while the backdrop lets the pointer through. */
  document.elementFromPoint = vi.fn(() =>
    backdrop.style.pointerEvents === 'none' ? canvas : backdrop,
  );

  afterEach(() => {
    pressed.length = 0;
  });

  const press = (init: PointerEventInit) => {
    const close = vi.fn();
    backdrop.addEventListener('pointerdown', (e) => closeFromBackdrop(e as PointerEvent, close), {
      once: true,
    });
    backdrop.dispatchEvent(new PointerEvent('pointerdown', { clientX: 5, clientY: 7, ...init }));
    return close;
  };

  it('passes a Ctrl, Cmd or Shift press on to the board, then takes the pointer again', () => {
    for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey']) {
      const close = press({ [modifier]: true });
      expect(close).toHaveBeenCalledOnce();
      expect(backdrop.style.pointerEvents).toBe('');
    }
    expect(pressed.map((e) => [e.clientX, e.clientY])).toEqual([
      [5, 7],
      [5, 7],
      [5, 7],
    ]);
    expect(pressed[0].ctrlKey && pressed[1].metaKey && pressed[2].shiftKey).toBe(true);
  });

  it('only closes on a plain press', () => {
    const close = press({});
    expect(close).toHaveBeenCalledOnce();
    expect(pressed).toEqual([]);
  });
});

describe('suppressContextMenu', () => {
  const menuOn = (target: HTMLElement, init: MouseEventInit = {}) => {
    const event = new MouseEvent('contextmenu', { cancelable: true, bubbles: true, ...init });
    target.addEventListener('contextmenu', (e) => suppressContextMenu(e as MouseEvent), {
      once: true,
    });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('keeps the browser menu off the menus, also on Ctrl+click in a text field', () => {
    expect(menuOn(document.createElement('button'))).toBe(true);
    expect(menuOn(document.createElement('input'), { ctrlKey: true })).toBe(true);
  });

  it('leaves it to a right click in a text field', () => {
    expect(menuOn(document.createElement('input'))).toBe(false);
  });
});
