import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { StatModifierStyle } from '../../../core/models';
import { ChangedValue, ModifiedValue } from './modified-value';

@Component({
  imports: [ModifiedValue],
  template: `<span [appModifiedValue]="row()" [modifierStyle]="style()"></span>`,
})
class Host {
  readonly row = input.required<ChangedValue>();
  readonly style = input.required<StatModifierStyle>();
}

/** The text of a value of 12 changed to {@code value}, shown in {@code style}. */
function shown(style: StatModifierStyle, value: number): string {
  const fixture = TestBed.createComponent(Host);
  fixture.componentRef.setInput('row', { base: 12, value, change: value - 12 });
  fixture.componentRef.setInput('style', style);
  fixture.detectChanges();
  const host = (fixture.nativeElement as HTMLElement).querySelector('span')!;
  return [...host.children].map((part) => part.textContent!.trim()).join(' ');
}

describe('ModifiedValue', () => {
  it('strikes the value the sheet says', () => {
    expect(shown('STRUCK', 14)).toBe('12 14');
    const fixture = TestBed.createComponent(Host);
    fixture.componentRef.setInput('row', { base: 12, value: 14, change: 2 });
    fixture.componentRef.setInput('style', 'STRUCK');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('s')?.textContent).toBe('12');
  });

  it('points a chevron up or down between the two', () => {
    expect(shown('CHEVRON', 14)).toBe('12 ▲ 14');
    expect(shown('CHEVRON', 9)).toBe('12 ▼ 9');
  });

  it('puts the change in brackets after the value, with its sign', () => {
    expect(shown('DELTA', 14)).toBe('14 (+2)');
    expect(shown('DELTA', 9)).toBe('9 (-3)');
  });
});
