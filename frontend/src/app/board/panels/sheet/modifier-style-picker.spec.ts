import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { StatModifierStyle } from '../../../core/models';
import { ModifierStylePicker } from './modifier-style-picker';

describe('ModifierStylePicker', () => {
  @Component({
    imports: [ModifierStylePicker],
    template: `
      <app-modifier-style-picker class="one" [(value)]="first" />
      <app-modifier-style-picker class="two" label="Changed values" [(value)]="second">
        <span class="tip">?</span>
      </app-modifier-style-picker>
    `,
  })
  class Host {
    readonly first = signal<StatModifierStyle>('CHEVRON');
    readonly second = signal<StatModifierStyle>('DELTA');
  }

  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const radios = (picker: string) => [
      ...root.querySelectorAll<HTMLInputElement>(`.${picker} input[type=radio]`),
    ];
    return { fixture, root, radios };
  }

  it('offers the three ways, each with a sample of 16 lowered to 12 drawn as the sheet draws it', () => {
    const { root, radios } = setup();
    expect(radios('one').map((r) => r.value)).toEqual(['DELTA', 'STRUCK', 'CHEVRON']);
    expect(radios('one').map((r) => r.getAttribute('aria-label'))).toEqual([
      'The changed value, then the change',
      'The value struck through, then the changed one',
      'The value, a chevron down or up, then the changed one',
    ]);
    // The parts of a sample are set apart by the gap between them, not by spaces.
    const samples = [...root.querySelectorAll('.one .sample')].map((s) =>
      s.textContent?.replace(/\s+/g, ''),
    );
    expect(samples).toEqual(['12(-4)', '1612', '16▼12']);
    expect(root.querySelector('.one .sample s')?.textContent).toBe('16');
  });

  it('shows the way chosen and changes it, two pickers being two choices', () => {
    const { fixture, radios } = setup();
    expect(radios('one').find((r) => r.checked)?.value).toBe('CHEVRON');
    expect(radios('two').find((r) => r.checked)?.value).toBe('DELTA');
    expect(radios('one')[0].name).not.toBe(radios('two')[0].name);

    radios('one')[1].dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(fixture.componentInstance.first()).toBe('STRUCK');
    expect(fixture.componentInstance.second()).toBe('DELTA');
  });

  it('is named by its label, with what is put inside after it', () => {
    const { root } = setup();
    expect(root.querySelector('.one legend')?.textContent?.trim()).toBe('Changed values shown as');
    expect(root.querySelector('.two legend')?.textContent?.trim()).toBe('Changed values ?');
  });
});
