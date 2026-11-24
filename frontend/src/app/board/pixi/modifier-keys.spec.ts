import { afterEach, beforeEach, describe, expect, it, Mock, vi } from 'vitest';
import type { Viewer } from './board-context';
import { ModifierKeys } from './modifier-keys';

/** Presses or releases a key on the window; returns whether the browser was kept from its default. */
function key(type: 'keydown' | 'keyup', init: KeyboardEventInit): boolean {
  const event = new KeyboardEvent(type, { cancelable: true, ...init });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('ModifierKeys', () => {
  let host: HTMLElement;
  let viewer: Viewer;
  let shiftChanged: Mock<() => void>;
  let altChanged: Mock<(alt: boolean) => boolean>;
  let keys: ModifierKeys;

  beforeEach(() => {
    host = document.createElement('div');
    viewer = { shiftHeld: false } as Viewer;
    shiftChanged = vi.fn();
    altChanged = vi.fn<(alt: boolean) => boolean>(() => false);
    keys = new ModifierKeys(host, viewer, { shiftChanged, altChanged });
    keys.listen();
  });

  afterEach(() => keys.destroy());

  it('keeps track of Shift, telling the board when it changes', () => {
    key('keydown', { key: 'Shift', shiftKey: true });
    expect(viewer.shiftHeld).toBe(true);
    key('keydown', { key: 'a', shiftKey: true });
    expect(shiftChanged).toHaveBeenCalledTimes(1);
    key('keyup', { key: 'Shift', shiftKey: false });
    expect(viewer.shiftHeld).toBe(false);
    expect(shiftChanged).toHaveBeenCalledTimes(2);
  });

  it('tells the board about Alt, and keeps its release from the browser once the board used it', () => {
    altChanged.mockReturnValue(true);
    expect(key('keydown', { key: 'Alt', altKey: true })).toBe(true);
    expect(altChanged).toHaveBeenLastCalledWith(true);
    expect(key('keyup', { key: 'Alt', altKey: false })).toBe(true);
    expect(altChanged).toHaveBeenLastCalledWith(false);
  });

  it('leaves Alt to the browser when the board did not use it', () => {
    expect(key('keydown', { key: 'Alt', altKey: true })).toBe(false);
    expect(key('keyup', { key: 'Alt', altKey: false })).toBe(false);
  });

  it('keeps the release from the browser after Alt was held with the pointer on the board, once', () => {
    host.dispatchEvent(new MouseEvent('pointerdown', { altKey: true }));
    expect(key('keyup', { key: 'Alt', altKey: false })).toBe(true);
    expect(key('keyup', { key: 'Alt', altKey: false })).toBe(false);
  });

  it('forgets Alt when the window loses the focus', () => {
    host.dispatchEvent(new MouseEvent('pointermove', { altKey: true }));
    window.dispatchEvent(new Event('blur'));
    expect(key('keyup', { key: 'Alt', altKey: false })).toBe(false);
  });

  it('lets Shift go when the window loses the focus', () => {
    key('keydown', { key: 'Shift', shiftKey: true });
    window.dispatchEvent(new Event('blur'));
    expect(viewer.shiftHeld).toBe(false);
    expect(shiftChanged).toHaveBeenCalledTimes(2);

    window.dispatchEvent(new Event('blur')); // nothing to let go
    expect(shiftChanged).toHaveBeenCalledTimes(2);
  });

  it('leaves Shift typed in a text field alone, but hears it let go there', () => {
    const field = document.body.appendChild(document.createElement('input'));
    const type = (event: 'keydown' | 'keyup', shiftKey: boolean) =>
      field.dispatchEvent(new KeyboardEvent(event, { key: 'Shift', shiftKey, bubbles: true }));

    type('keydown', true);
    expect(viewer.shiftHeld).toBe(false);

    key('keydown', { key: 'Shift', shiftKey: true });
    type('keydown', true); // the focus moved while it was held
    expect(viewer.shiftHeld).toBe(true);
    type('keyup', false);
    expect(viewer.shiftHeld).toBe(false);
    field.remove();
  });

  it('stops listening once destroyed', () => {
    keys.destroy();
    key('keydown', { key: 'Shift', shiftKey: true });
    expect(viewer.shiftHeld).toBe(false);
    expect(shiftChanged).not.toHaveBeenCalled();
  });
});
