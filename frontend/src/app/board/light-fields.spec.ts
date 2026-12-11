import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { colorSwatch, pickColor } from '../../testing/dom-helpers';
import { Light } from '../core/models';
import { LightFields, NEW_LIGHT } from './light-fields';

describe('LightFields', () => {
  function setup(light: Light | null) {
    const fixture = TestBed.createComponent(LightFields);
    fixture.componentRef.setInput('light', light);
    fixture.componentRef.setInput('label', 'Gives light');
    const changes: (Light | null)[] = [];
    fixture.componentInstance.lightChange.subscribe((l) => changes.push(l));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const input = (name: string) => el.querySelector(`input[name=${name}]`) as HTMLInputElement;
    const type = (name: string, value: string) => {
      input(name).value = value;
      input(name).dispatchEvent(new Event('change'));
    };
    return { fixture, el, input, type, changes };
  }
  const torch: Light = { range: 4, color: '#ffcc88', intensity: 0.5, shadows: true, lit: true };

  it('starts as a torch, and asks for no more without light', () => {
    const { el, input, changes } = setup(null);
    expect(el.textContent).toContain('Gives light');
    expect(input('range')).toBeNull();
    input('light').click();
    expect(changes).toEqual([NEW_LIGHT]);
  });

  it("shows how far it reaches in the map's unit beside the squares, nothing more without a unit", () => {
    const { fixture, input } = setup(torch);
    const label = () => input('range').closest('label')!.textContent!.replace(/\s+/g, ' ').trim();
    expect(label()).toBe('Reaches (squares) · 6 m');

    fixture.componentRef.setInput('square', { size: 5, unit: 'ft' });
    fixture.detectChanges();
    expect(label()).toBe('Reaches (squares) · 20 ft');

    fixture.componentRef.setInput('square', { size: 1, unit: '' });
    fixture.detectChanges();
    expect(label()).toBe('Reaches (squares)');
  });

  it('is put away', () => {
    const { input, changes } = setup(torch);
    input('light').click();
    expect(changes).toEqual([null]);
  });

  it('changes one thing at a time', () => {
    const { fixture, el, input, type, changes } = setup(torch);
    type('range', '6.5');
    type('intensity', '80');
    input('lit').click();
    input('shadows').click();
    pickColor(fixture, colorSwatch(el, 'Light color'), '#123456');
    expect(changes).toEqual([
      { ...torch, range: 6.5 },
      { ...torch, intensity: 0.8 },
      { ...torch, lit: false },
      { ...torch, shadows: false },
      { ...torch, color: '#123456' },
    ]);
  });

  it('keeps within the limits, and puts back what is no number', () => {
    const { input, type, changes } = setup(torch);
    type('range', '99');
    type('intensity', '1');
    type('range', '');
    expect(input('range').value).toBe('4');
    expect(changes.map((l) => [l!.range, l!.intensity])).toEqual([
      [30, 0.5],
      [4, 0.1],
    ]);
  });
});
