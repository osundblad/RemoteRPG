import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SquareScale } from '../core/models';
import { SquareScaleFields } from './square-scale-fields';

describe('SquareScaleFields', () => {
  function create(scale: SquareScale = { size: 1.5, unit: 'm' }) {
    const fixture = TestBed.createComponent(SquareScaleFields);
    fixture.componentRef.setInput('scale', scale);
    fixture.componentRef.setInput('label', 'Map square');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const edited: SquareScale[] = [];
    const committed: SquareScale[] = [];
    fixture.componentInstance.edited.subscribe((s) => edited.push(s));
    fixture.componentInstance.committed.subscribe((s) => committed.push(s));
    const size = root.querySelector<HTMLInputElement>(
      '[aria-label="Map square: length of a square"]',
    )!;
    const unit = root.querySelector<HTMLInputElement>('[aria-label="Map square: unit"]')!;
    return { fixture, root, size, unit, edited, committed };
  }

  it('reads "1 square =" the length and the unit', () => {
    const { root, size, unit } = create({ size: 5, unit: 'ft' });

    expect(root.textContent).toContain('1 square =');
    expect([size.value, unit.value]).toEqual(['5', 'ft']);
  });

  it('reads "1 hex =" on a hex map, a hex across as long as a square', () => {
    const { fixture, root, unit } = create({ size: 5, unit: '' });
    fixture.componentRef.setInput('hexes', true);
    fixture.detectChanges();

    expect(root.textContent).toContain('1 hex =');
    expect(root.querySelector('[aria-label="Map square: length of a hex"]')).not.toBeNull();
    expect(unit.placeholder).toBe('hexes');
  });

  it('tells of each change as it is typed, and once more when a field is done with', () => {
    const { size, unit, edited, committed } = create();

    size.value = '2';
    size.dispatchEvent(new Event('input'));
    unit.value = 'yd';
    unit.dispatchEvent(new Event('input'));
    expect(edited).toEqual([
      { size: 2, unit: 'm' },
      { size: 1.5, unit: 'yd' },
    ]);
    expect(committed).toEqual([]);

    unit.dispatchEvent(new Event('change'));
    expect(committed).toEqual([{ size: 1.5, unit: 'yd' }]);
  });

  it('gives an emptied length as not a number, for the editor to refuse', () => {
    const { size, edited, committed } = create();

    size.value = '';
    size.dispatchEvent(new Event('input'));
    size.dispatchEvent(new Event('change'));

    expect(edited[0].size).toBeNaN();
    expect(committed[0].size).toBeNaN();
  });

  it('can be switched off', () => {
    const { fixture, size, unit } = create();

    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();

    expect([size.disabled, unit.disabled]).toEqual([true, true]);
  });
});
