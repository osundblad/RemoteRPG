import { describe, expect, it } from 'vitest';
import { isTyping, usesArrowKeys } from './typing';

/** An input element of the given type ('' for none). */
function input(type: string): HTMLInputElement {
  const element = document.createElement('input');
  if (type) {
    element.setAttribute('type', type);
  }
  return element;
}

describe('isTyping', () => {
  it.each(['', 'text', 'search', 'email', 'number', 'password', 'tel', 'url', 'date', 'unknown'])(
    'is true in an input of type "%s"',
    (type) => expect(isTyping(input(type))).toBe(true),
  );

  it.each(['checkbox', 'radio', 'range', 'color', 'file', 'button', 'submit', 'reset'])(
    'is false in an input of type "%s", which is not typed in',
    (type) => expect(isTyping(input(type))).toBe(false),
  );

  it('is true in a text area and a select, and false in a button or nowhere', () => {
    expect(isTyping(document.createElement('textarea'))).toBe(true);
    expect(isTyping(document.createElement('select'))).toBe(true);
    expect(isTyping(document.createElement('button'))).toBe(false);
    expect(isTyping(document.createElement('div'))).toBe(false);
    expect(isTyping(null)).toBe(false);
  });

  it('is true in an editable element', () => {
    const element = document.createElement('div');
    // The test DOM does not work out isContentEditable from the attribute.
    Object.defineProperty(element, 'isContentEditable', { value: true });
    expect(isTyping(element)).toBe(true);
  });
});

describe('usesArrowKeys', () => {
  it('is true where the arrows are typed, or move a slider or radio button', () => {
    expect(usesArrowKeys(input('text'))).toBe(true);
    expect(usesArrowKeys(document.createElement('textarea'))).toBe(true);
    expect(usesArrowKeys(input('range'))).toBe(true);
    expect(usesArrowKeys(input('radio'))).toBe(true);
  });

  it('is false on a checkbox, color input, button or nothing', () => {
    expect(usesArrowKeys(input('checkbox'))).toBe(false);
    expect(usesArrowKeys(input('color'))).toBe(false);
    expect(usesArrowKeys(document.createElement('button'))).toBe(false);
    expect(usesArrowKeys(null)).toBe(false);
  });
});
