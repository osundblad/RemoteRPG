import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { colorSwatch, pickColor } from '../../testing/dom-helpers';
import { Light } from '../core/models';
import { burnChoice, LightFields, NEW_LIGHT } from './light-fields';

describe('LightFields', () => {
  function setup(light: Light | null, burns = false) {
    const fixture = TestBed.createComponent(LightFields);
    fixture.componentRef.setInput('light', light);
    fixture.componentRef.setInput('label', 'Gives light');
    fixture.componentRef.setInput('burns', burns);
    const changes: (Light | null)[] = [];
    fixture.componentInstance.lightChange.subscribe((l) => changes.push(l));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const input = (name: string) => el.querySelector(`input[name=${name}]`) as HTMLInputElement;
    const type = (name: string, value: string) => {
      input(name).value = value;
      input(name).dispatchEvent(new Event('change'));
    };
    const select = () => el.querySelector<HTMLSelectElement>('select[name=burnsFor]');
    const pick = (value: string) => {
      select()!.value = value;
      select()!.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    return { fixture, el, input, type, changes, select, pick };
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

  it('counts the reach in hexes on a hex map', () => {
    const { fixture, el } = setup(torch);
    expect(el.textContent).toContain('Reaches (squares)');
    fixture.componentRef.setInput('hexes', true);
    fixture.detectChanges();
    expect(el.textContent).toContain('Reaches (hexes)');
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

  describe('how long it burns', () => {
    it("is only asked with burns (the GM's token, while the time is kept)", () => {
      expect(setup(torch).select()).toBeNull();
      TestBed.resetTestingModule();
      const { select } = setup(torch, true);
      expect([...select()!.options].map((o) => [o.value, o.textContent?.trim()])).toEqual([
        ['', 'Forever'],
        ['3600', '1 hour'],
        ['21600', '6 hours'],
        ['other', 'Other…'],
      ]);
      expect(select()!.value).toBe('');
    });

    it('is one of the choices, or for ever', () => {
      const { pick, changes, input } = setup(torch, true);
      pick('3600');
      pick('');
      expect(changes).toEqual([
        { ...torch, burnsFor: 3600 },
        { ...torch, burnsFor: null },
      ]);
      expect(input('burnsForOther')).toBeNull();
    });

    it('is typed after Other…, at least a minute, putting back what is no while', () => {
      const { pick, type, input, changes, fixture } = setup(torch, true);
      pick('other');
      expect(changes).toEqual([]);
      expect(input('burnsForOther').value).toBe('');

      type('burnsForOther', 'abc');
      type('burnsForOther', '30s');
      expect(changes).toEqual([]);
      expect(input('burnsForOther').value).toBe('');

      type('burnsForOther', '90m');
      expect(changes).toEqual([{ ...torch, burnsFor: 5400 }]);

      // the server's echo: a length of its own shows as Other…, with the length written out
      fixture.componentRef.setInput('light', { ...torch, burnsFor: 5400 });
      fixture.detectChanges();
      expect(input('burnsForOther').value).toBe('1 hour 30 minutes');
      type('burnsForOther', 'never');
      expect(input('burnsForOther').value).toBe('1 hour 30 minutes');
    });

    it('shows a length that is no choice as Other…', () => {
      expect(burnChoice({ ...torch, burnsFor: 7200 })).toBe('other');
      expect(burnChoice({ ...torch, burnsFor: 21600 })).toBe('21600');
      expect(burnChoice(torch)).toBe('');
      const { select } = setup({ ...torch, burnsFor: 7200 }, true);
      expect(select()!.value).toBe('other');
    });
  });
});
