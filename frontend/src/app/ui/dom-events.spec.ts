import { describe, expect, it } from 'vitest';
import { checkedOf, numberOf, valueOf } from './dom-events';

/** The event an element sends, with the element as its target. */
function eventFrom(element: HTMLElement, type = 'input'): Event {
  let sent: Event | null = null;
  element.addEventListener(type, (e) => (sent = e));
  element.dispatchEvent(new Event(type));
  return sent!;
}

describe('dom events', () => {
  it('reads the value of an input, a text area and a select', () => {
    const input = document.createElement('input');
    input.value = 'typed';
    const area = document.createElement('textarea');
    area.value = 'two\nlines';
    const select = document.createElement('select');
    select.innerHTML = '<option value="a">A</option><option value="b">B</option>';
    select.value = 'b';

    expect(valueOf(eventFrom(input))).toBe('typed');
    expect(valueOf(eventFrom(area))).toBe('two\nlines');
    expect(valueOf(eventFrom(select, 'change'))).toBe('b');
  });

  it('reads whether a checkbox is ticked', () => {
    const box = document.createElement('input');
    box.type = 'checkbox';
    expect(checkedOf(eventFrom(box, 'change'))).toBe(false);
    box.checked = true;
    expect(checkedOf(eventFrom(box, 'change'))).toBe(true);
  });

  it('reads the number in a number or range input, NaN when there is none', () => {
    const field = document.createElement('input');
    field.type = 'number';
    field.value = '12.5';
    expect(numberOf(eventFrom(field))).toBe(12.5);
    field.value = '';
    expect(numberOf(eventFrom(field))).toBeNaN();

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.value = '30';
    expect(numberOf(eventFrom(slider))).toBe(30);
  });
});
