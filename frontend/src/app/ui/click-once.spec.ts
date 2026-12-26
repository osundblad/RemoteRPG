import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ClickOnce } from './click-once';

@Component({
  imports: [ClickOnce],
  template: `
    <form appClickOnce><input /></form>
    <button type="button" appClickOnce>Roll</button>
    <button type="button" class="other">More</button>
  `,
})
class Host {}

describe('ClickOnce', () => {
  /** Whether the browser goes on to click the button or send the form, having told the page of the key. */
  function goesOn(selector: string, key: KeyboardEventInit): boolean {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement)
      .querySelector(selector)!
      .dispatchEvent(new KeyboardEvent('keydown', { ...key, bubbles: true, cancelable: true }));
  }

  it('lets Enter through once, however long it is held, also with Shift', () => {
    for (const selector of ['[appClickOnce]:not(form)', 'input']) {
      for (const shiftKey of [false, true]) {
        expect(goesOn(selector, { key: 'Enter', shiftKey })).toBe(true);
        expect(goesOn(selector, { key: 'Enter', shiftKey, repeat: true })).toBe(false);
      }
    }
  });

  it('leaves other keys held down, and other buttons, alone', () => {
    expect(goesOn('input', { key: '2', repeat: true })).toBe(true);
    expect(goesOn('.other', { key: 'Enter', repeat: true })).toBe(true);
  });
});
