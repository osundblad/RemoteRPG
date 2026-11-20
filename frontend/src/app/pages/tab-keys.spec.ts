import { describe, expect, it } from 'vitest';
import { nextTab, tabKeyTarget } from './tab-keys';

describe('nextTab', () => {
  it.each([
    ['ArrowRight', 0, 1],
    ['ArrowRight', 2, 0],
    ['ArrowLeft', 1, 0],
    ['ArrowLeft', 0, 2],
    ['Home', 2, 0],
    ['End', 0, 2],
  ])('moves %s from tab %i of three to tab %i', (key, index, expected) => {
    expect(nextTab(key, index, 3)).toBe(expected);
  });

  it.each(['Enter', ' ', 'ArrowDown', 'a'])('leaves %j alone', (key) => {
    expect(nextTab(key, 1, 3)).toBeNull();
  });
});

describe('tabKeyTarget', () => {
  function tabList() {
    const list = document.createElement('div');
    list.setAttribute('role', 'tablist');
    for (const label of ['One', 'Two', 'Three']) {
      const tab = document.createElement('button');
      tab.setAttribute('role', 'tab');
      tab.textContent = label;
      list.append(tab);
    }
    document.body.append(list);
    return [...list.children] as HTMLButtonElement[];
  }

  function press(target: HTMLElement, key: string): { next: number | null; event: KeyboardEvent } {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    let next: number | null = null;
    target.addEventListener('keydown', (e) => (next = tabKeyTarget(e, 0, 3)), { once: true });
    target.dispatchEvent(event);
    return { next, event };
  }

  it('focuses the tab the key goes to and gives its index, taking the key', () => {
    const tabs = tabList();
    const { next, event } = press(tabs[0], 'ArrowLeft');
    expect(next).toBe(2);
    expect(document.activeElement).toBe(tabs[2]);
    expect(event.defaultPrevented).toBe(true);
    tabs[0].parentElement!.remove();
  });

  it('leaves any other key to the browser', () => {
    const tabs = tabList();
    tabs[0].focus();
    const { next, event } = press(tabs[0], 'Enter');
    expect(next).toBeNull();
    expect(document.activeElement).toBe(tabs[0]);
    expect(event.defaultPrevented).toBe(false);
    tabs[0].parentElement!.remove();
  });
});
