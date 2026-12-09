import { describe, expect, it } from 'vitest';
import { isFoldClick } from './fold-click';

describe('isFoldClick', () => {
  function head(): {
    line: HTMLElement;
    fold: HTMLElement;
    action: HTMLElement;
    title: HTMLElement;
  } {
    const line = document.createElement('div');
    line.innerHTML =
      '<h2>Stats</h2><button class="fold"><span>v</span></button><button class="action">+</button>';
    return {
      line,
      title: line.querySelector('h2')!,
      fold: line.querySelector('.fold span')!,
      action: line.querySelector('.action')!,
    };
  }

  /** Whether a click on {@code target} folds, as the line's listener sees it. */
  function folds(line: HTMLElement, target: HTMLElement, detail = 1): boolean {
    let result: boolean | null = null;
    line.addEventListener('click', (e) => (result = isFoldClick(e)), { once: true });
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
    return result!;
  }

  it('folds on a click on the line or on its arrow, and from the keyboard', () => {
    const { line, title, fold } = head();
    expect(folds(line, title)).toBe(true);
    expect(folds(line, fold)).toBe(true);
    expect(folds(line, fold, 0)).toBe(true);
  });

  it('leaves a click on another control on the line to that control', () => {
    const { line, action } = head();
    expect(folds(line, action)).toBe(false);
  });

  it('folds once on a double-click', () => {
    const { line, title } = head();
    expect(folds(line, title, 2)).toBe(false);
  });
});
