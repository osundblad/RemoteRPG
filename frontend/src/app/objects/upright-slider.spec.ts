import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { UprightSlider } from './upright-slider';

function setup(inputs: Record<string, unknown>) {
  const fixture = TestBed.createComponent(UprightSlider);
  for (const [key, value] of Object.entries({ name: 'mess', label: 'Messiness', ...inputs })) {
    fixture.componentRef.setInput(key, value);
  }
  fixture.detectChanges();
  const chosen: number[] = [];
  fixture.componentInstance.valueChange.subscribe((v) => chosen.push(v));
  const el: HTMLElement = fixture.nativeElement;
  const input = el.querySelector('input') as HTMLInputElement;
  const slide = (value: string, kind = 'input') => {
    input.value = value;
    input.dispatchEvent(new Event(kind));
  };
  return { fixture, el, input, chosen, slide };
}

describe('UprightSlider', () => {
  it('slides freely from 0 to 1 by default, named and labelled', () => {
    const { input } = setup({ value: 0.25 });
    expect(input.type).toBe('range');
    expect(input.name).toBe('mess');
    expect(input.getAttribute('aria-label')).toBe('Messiness');
    expect(input.min).toBe('0');
    expect(input.max).toBe('1');
    expect(input.step).toBe('any');
    expect(input.value).toBe('0.25');
  });

  it('names its ends, the top first, and picks out the end it is at', () => {
    const { el, fixture } = setup({ top: 'Messy', bottom: 'Neat', value: 0 });
    const ends = () => [...el.querySelectorAll('.end')].map((e) => e.textContent?.trim());
    const active = () => el.querySelector('.end.active')?.textContent?.trim();
    expect(ends()).toEqual(['Messy', 'Neat']);
    expect(active()).toBe('Neat');
    fixture.componentRef.setInput('value', 0.5);
    fixture.detectChanges();
    expect(active()).toBeUndefined();
    fixture.componentRef.setInput('value', 1);
    fixture.detectChanges();
    expect(active()).toBe('Messy');
  });

  it('reports values slid to, within its ends, but not the one shown', () => {
    const { chosen, slide } = setup({ value: 0.5 });
    slide('0.731');
    slide('0.5', 'change');
    slide('abc');
    expect(chosen).toEqual([0.731]);
  });

  it('shows a note under it, and the value in words to screen readers, only when given', () => {
    const plain = setup({});
    expect(plain.el.querySelector('.note')).toBeNull();
    expect(plain.input.hasAttribute('aria-valuetext')).toBe(false);
    const told = setup({ note: 'Half', valueText: 'Half way' });
    expect(told.el.querySelector('.note')?.textContent?.trim()).toBe('Half');
    expect(told.input.getAttribute('aria-valuetext')).toBe('Half way');
  });

  it('can be disabled, dimmed and without a picked-out end', () => {
    const { el, input } = setup({ disabled: true, top: 'Up', bottom: 'Down', value: 0 });
    expect(input.disabled).toBe(true);
    expect(el.querySelector('.slider')?.classList).toContain('off');
    expect(el.querySelector('.end.active')).toBeNull();
  });
});
