import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { derivedLabel, NamedValue, SheetValues } from './sheet-values';

function create(values: NamedValue[], more: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(SheetValues);
  fixture.componentRef.setInput('label', 'Derived values: stats');
  fixture.componentRef.setInput('values', values);
  for (const [name, value] of Object.entries(more)) {
    fixture.componentRef.setInput(name, value);
  }
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('SheetValues', () => {
  it('lists the values by name', () => {
    const root = create([
      { name: 'Damage bonus', value: '+1D4' },
      { name: 'Move', value: '8' },
    ]);

    expect(root.querySelector('dl')?.getAttribute('aria-label')).toBe('Derived values: stats');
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

  it('has the values at the right on their own, unless it says otherwise', () => {
    const classes = (more: Record<string, unknown>) =>
      [...create([{ name: 'Move', value: '8' }], more).querySelector('dl')!.classList].sort();

    expect(classes({})).toEqual(['align-right', 'single', 'values']);
    expect(classes({ align: 'left' })).toEqual(['align-left', 'single', 'values']);
    expect(classes({ align: 'below' })).toEqual(['align-below', 'single', 'values']);
    expect(classes({ arrange: 'list' })).toEqual(['align-right', 'list', 'values']);
    expect(classes({ arrange: 'flow', align: 'left' })).toEqual(['align-left', 'flow', 'values']);
  });

  it('shows a dash for a value that could not be worked out, saying why when it is pointed at', () => {
    const root = create([
      { name: 'Move', value: null, error: 'No stat DEX' },
      { name: 'Luck', value: null },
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

  it('is called by the section its derived values are shown in, if any', () => {
    expect(derivedLabel('hp')).toBe('Derived values: hp');
    expect(derivedLabel('none')).toBe('Derived values');
  });

  it('puts each value in a box of its own, its name above it, as the Attributes section can look', () => {
    const root = create(
      [
        { name: 'Race', value: 'Elf' },
        { name: 'Age', value: '120' },
      ],
      { arrange: 'boxes', align: 'below' },
    );

    expect([...root.querySelector('dl')!.classList].sort()).toEqual([
      'align-below',
      'boxes',
      'values',
    ]);
    expect([...root.querySelectorAll('dl div')].map((d) => d.textContent?.trim())).toEqual([
      'RaceElf',
      'Age120',
    ]);
  });
});
