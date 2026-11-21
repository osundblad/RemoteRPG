import { describe, expect, it } from 'vitest';
import { revealRow, scrollIntoList } from './scroll-into-list';

/** An element whose box on the screen is from {@code top} to {@code bottom}, scrolled to {@code scrollTop}. */
function element(top: number, bottom: number, scrollTop = 0): HTMLElement {
  const e = document.createElement('div');
  e.getBoundingClientRect = () => ({ top, bottom }) as DOMRect;
  e.scrollTop = scrollTop;
  return e;
}

describe('scrollIntoList', () => {
  it('scrolls down just far enough to show a row below the visible part, with a little room', () => {
    const list = element(100, 300, 50);
    scrollIntoList(element(320, 350), list);
    expect(list.scrollTop).toBe(50 + 50 + 4);
  });

  it('scrolls up just far enough to show a row above the visible part', () => {
    const list = element(100, 300, 200);
    scrollIntoList(element(40, 70), list);
    expect(list.scrollTop).toBe(200 - 60 - 4);
  });

  it('leaves a row that is in view, even one touching the edges', () => {
    const list = element(100, 300, 80);
    scrollIntoList(element(100, 130), list);
    scrollIntoList(element(270, 300), list);
    expect(list.scrollTop).toBe(80);
  });

  it('shows the top of a row taller than the list', () => {
    const list = element(100, 200, 0);
    scrollIntoList(element(250, 500), list);
    expect(list.scrollTop).toBe(150 - 4);
  });
});

describe('revealRow', () => {
  it('scrolls every box around the row that scrolls, innermost first, but not a box that does not', () => {
    // A panel (scrolls) holding a wrapper (does not) holding a list (scrolls) holding the row.
    const panel = element(0, 200, 0);
    panel.style.overflowY = 'auto';
    const wrapper = element(0, 100, 0); // hides the row, but does not scroll
    const list = element(0, 1000, 0);
    list.style.overflowY = 'scroll';
    const row = element(500, 530);
    list.append(row);
    wrapper.append(list);
    panel.append(wrapper);
    document.body.append(panel);

    revealRow(row);

    expect(list.scrollTop).toBe(0); // the list is as tall as its rows: the row is in it
    expect(wrapper.scrollTop).toBe(0);
    expect(panel.scrollTop).toBe(330 + 4); // the panel shows it
    panel.remove();
  });
});
