import { describe, expect, it } from 'vitest';
import { menuItemFor } from './menu-keys';

describe('menuItemFor', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id) =>
    Object.assign(document.createElement('button'), { id }),
  );
  const items = [a, b, c];

  it('goes round the items with Down and Up', () => {
    expect(menuItemFor('ArrowDown', items, a)).toBe(b);
    expect(menuItemFor('ArrowDown', items, c)).toBe(a);
    expect(menuItemFor('ArrowUp', items, b)).toBe(a);
    expect(menuItemFor('ArrowUp', items, a)).toBe(c);
  });

  it('goes to the first and the last with Home and End', () => {
    expect(menuItemFor('Home', items, c)).toBe(a);
    expect(menuItemFor('End', items, a)).toBe(c);
  });

  it('starts at the first (Down) or the last (Up) when no item has the focus', () => {
    expect(menuItemFor('ArrowDown', items, null)).toBe(a);
    expect(menuItemFor('ArrowUp', items, document.body)).toBe(c);
  });

  it('has nothing for other keys, or without items', () => {
    expect(menuItemFor('Enter', items, a)).toBeNull();
    expect(menuItemFor('ArrowDown', [], null)).toBeNull();
  });

  it('takes the item in focus on the page by default', () => {
    document.body.append(...items);
    b.focus();
    expect(menuItemFor('ArrowDown', items)).toBe(c);
    items.forEach((item) => item.remove());
  });
});
