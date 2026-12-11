import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardBrowserMenu } from './browser-menu';

describe('guardBrowserMenu', () => {
  let unguard: () => void;
  let root: HTMLElement;

  beforeEach(() => {
    root = document.createElement('div');
    root.innerHTML = `
      <p class="plain">Finna <b>Lyssna</b></p>
      <input class="field" />
      <textarea class="area"></textarea>
      <div class="editable" contenteditable="true">notes</div>
      <div class="locked" contenteditable="false">fixed</div>
      <a class="link" href="#/guide">Guides</a>
      <a class="anchor">No link</a>
    `;
    document.body.append(root);
    unguard = guardBrowserMenu(document);
    // Without layout, every selection is taken to lie from (100, 10) to (200, 30).
    Range.prototype.getClientRects = vi.fn(
      () => [new DOMRect(100, 10, 100, 20)] as unknown as DOMRectList,
    );
  });
  afterEach(() => {
    unguard();
    root.remove();
    document.getSelection()?.removeAllRanges();
    delete (Range.prototype as Partial<Range>).getClientRects;
  });
  /** Where the selection lies, and somewhere else. */
  const onSelection = { clientX: 150, clientY: 20 };
  const beside = { clientX: 300, clientY: 20 };

  const at = (selector: string) => root.querySelector(selector)!;
  /** A right-click on the target: the press of the right button, then the menu. Says which were cancelled. */
  const rightClick = (target: Node, init: MouseEventInit = {}) => {
    const press = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 2,
      ...init,
    });
    target.dispatchEvent(press);
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(menu);
    return { press: press.defaultPrevented, menu: menu.defaultPrevented };
  };
  const select = (node: Node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
  };

  it('keeps the menu shut on the app, and the press from selecting a word', () => {
    expect(rightClick(at('.plain'))).toEqual({ press: true, menu: true });
    expect(rightClick(at('.plain b').firstChild!)).toEqual({ press: true, menu: true });
    expect(rightClick(at('.anchor'))).toEqual({ press: true, menu: true });
    expect(rightClick(at('.locked'))).toEqual({ press: true, menu: true });
  });

  it('leaves it to text fields, editable text and links', () => {
    for (const selector of ['.field', '.area', '.editable', '.link']) {
      expect(rightClick(at(selector)), selector).toEqual({ press: false, menu: false });
    }
  });

  it('leaves it to Shift+right-click anywhere', () => {
    expect(rightClick(at('.plain'), { shiftKey: true })).toEqual({ press: false, menu: false });
  });

  it('leaves it to text selected before the press, where the pointer is on it, not to a word the press selects', () => {
    select(at('.plain b'));
    // The target is the element, which holds more than what is selected: the pointer decides.
    expect(rightClick(at('.plain'), onSelection)).toEqual({ press: false, menu: false });
    expect(rightClick(at('.plain'), beside)).toEqual({ press: true, menu: true });

    // A press on text not yet selected: the browser selects the word before the menu opens.
    document.getSelection()!.removeAllRanges();
    const word = at('.plain b');
    word.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2, ...onSelection }),
    );
    select(word);
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, ...onSelection });
    word.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
  });

  it("notes a Ctrl+click's selection (a Mac's right-click) without cancelling the press, which may start a drag", () => {
    select(at('.plain b'));
    const press = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      ctrlKey: true,
      ...onSelection,
    });
    at('.plain').dispatchEvent(press);
    const menu = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      ...onSelection,
    });
    at('.plain').dispatchEvent(menu);

    expect(press.defaultPrevented).toBe(false);
    expect(menu.defaultPrevented).toBe(false);
  });

  it('judges a menu opened from the keyboard by the selection in what has the focus', () => {
    const key = (selector: string) => {
      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      at(selector).dispatchEvent(menu);
      return menu.defaultPrevented;
    };
    expect(key('.plain')).toBe(true);
    select(at('.plain b'));
    expect(key('.plain')).toBe(false);
    expect(key('.anchor')).toBe(true);
  });

  it('lets a left press be, and is taken off again', () => {
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    at('.plain').dispatchEvent(press);
    expect(press.defaultPrevented).toBe(false);

    unguard();
    expect(rightClick(at('.plain'))).toEqual({ press: false, menu: false });
    unguard = () => undefined;
  });
});
