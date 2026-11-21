import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SheetValue } from '../../../core/models';
import { SheetDerivedValues } from './sheet-derived-values';

function create(values: SheetValue[]) {
  const fixture = TestBed.createComponent(SheetDerivedValues);
  fixture.componentRef.setInput('section', 'Stats');
  fixture.componentRef.setInput('values', values);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('SheetDerivedValues', () => {
  it('lists the values of the section by name', () => {
    const root = create([
      { name: 'Damage bonus', section: 'stats', value: '+1D4' },
      { name: 'Move', section: 'stats', value: '8' },
    ]);

    expect(root.querySelector('dl')?.getAttribute('aria-label')).toBe('Derived values: Stats');
    expect(
      [...root.querySelectorAll('dl div')].map((d) => [
        d.querySelector('dt')?.textContent,
        d.querySelector('dd')?.textContent,
      ]),
    ).toEqual([
      ['Damage bonus', '+1D4'],
      ['Move', '8'],
    ]);
  });

  it('shows a dash for a value that could not be worked out, saying why when it is pointed at', () => {
    const root = create([
      { name: 'Move', section: 'stats', value: null, error: 'No stat DEX' },
      { name: 'Luck', section: 'stats', value: null },
    ]);

    const failed = [...root.querySelectorAll('dd.failed')];
    expect(failed.map((d) => [d.textContent, d.getAttribute('title')])).toEqual([
      ['–', 'No stat DEX'],
      ['–', ''],
    ]);
  });

  it('shows nothing without values', () => {
    expect(create([]).querySelector('dl')).toBeNull();
  });
});
