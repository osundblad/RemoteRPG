import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DetailSlider, detailName } from './detail-slider';

function setup(levels: number, value: number) {
  const fixture = TestBed.createComponent(DetailSlider);
  fixture.componentRef.setInput('levels', levels);
  fixture.componentRef.setInput('value', value);
  fixture.detectChanges();
  const chosen: number[] = [];
  fixture.componentInstance.valueChange.subscribe((v) => chosen.push(v));
  const el: HTMLElement = fixture.nativeElement;
  const input = el.querySelector('input') as HTMLInputElement;
  return { fixture, el, input, chosen };
}

describe('DetailSlider', () => {
  it('names the levels, the simplest first, and numbers those past the names', () => {
    expect([1, 2, 3, 4].map(detailName)).toEqual(['Simple', 'Detailed', 'Lifelike', 'Level 4']);
  });

  it('runs from the simplest at the bottom to the most detailed at the top, showing the chosen one', () => {
    const { el, input } = setup(2, 1);
    expect(input.min).toBe('1');
    expect(input.max).toBe('2');
    expect(input.value).toBe('1');
    expect(input.getAttribute('aria-valuetext')).toBe('Simple');
    const ends = [...el.querySelectorAll('.end')].map((e) => e.textContent?.trim());
    expect(ends).toEqual(['Detailed', 'Simple']);
    // The chosen end is the one picked out; no extra name below.
    expect(el.querySelector('.end.active')?.textContent?.trim()).toBe('Simple');
    expect(el.querySelector('.note')).toBeNull();
  });

  it('names a level between the ends below the slider', () => {
    const { el } = setup(3, 2);
    expect(el.querySelector('.end.active')).toBeNull();
    expect(el.querySelector('.note')?.textContent?.trim()).toBe('Detailed');
  });

  it('reports a level chosen, but not the one already shown', () => {
    const { input, chosen } = setup(3, 2);
    input.value = '3';
    input.dispatchEvent(new Event('input'));
    input.value = '2';
    input.dispatchEvent(new Event('change'));
    expect(chosen).toEqual([3]);
  });

  it('is disabled with one level', () => {
    const { el, input } = setup(1, 1);
    expect(input.disabled).toBe(true);
    expect(el.querySelector('.slider')?.classList).toContain('off');
  });
});
