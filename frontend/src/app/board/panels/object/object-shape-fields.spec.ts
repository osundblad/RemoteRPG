import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ObjectShapeFields } from './object-shape-fields';

describe('ObjectShapeFields', () => {
  function setup({ round = false, live = false } = {}) {
    const fixture = TestBed.createComponent(ObjectShapeFields);
    fixture.componentRef.setInput('round', round);
    fixture.componentRef.setInput('width', 2);
    fixture.componentRef.setInput('height', 1);
    fixture.componentRef.setInput('group', 'shape-o1');
    fixture.componentRef.setInput('live', live);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const reported: [string, number | boolean][] = [];
    const fields = fixture.componentInstance;
    fields.roundChange.subscribe((round) => reported.push(['round', round]));
    fields.widthChange.subscribe((size) => reported.push(['width', size]));
    fields.heightChange.subscribe((size) => reported.push(['height', size]));
    const field = (text: string) =>
      [...el.querySelectorAll('label')]
        .find((l) => l.textContent?.trim().startsWith(text))
        ?.querySelector('input') as HTMLInputElement;
    /** Types the text in the field, then leaves it; gives what the field shows then. */
    const type = (input: HTMLInputElement, text: string, leave = true) => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      if (leave) {
        input.dispatchEvent(new Event('change'));
      }
      return input.value;
    };
    return { fixture, el, reported, field, type };
  }

  it('reports a size when its field is left, to two decimals within the sizes allowed', () => {
    const { reported, field, type } = setup();
    type(field('Width'), '1.2', false);
    expect(reported).toEqual([]);

    expect(type(field('Width'), '1.234')).toBe('1.23');
    expect(type(field('Height'), '60')).toBe('50');
    // A cleared field gets the size back, and a size that stays the same is not reported.
    expect(type(field('Width'), '')).toBe('2');
    expect(type(field('Height'), '1')).toBe('1');
    expect(reported).toEqual([
      ['width', 1.23],
      ['height', 50],
    ]);
  });

  it('reports each size as it is typed when live, as it is', () => {
    const { reported, field, type } = setup({ live: true });
    expect(type(field('Width'), '60')).toBe('60');
    type(field('Height'), '0.5', false);
    expect(reported).toEqual([
      ['width', 60],
      ['height', 0.5],
    ]);
  });

  it('reports the shape chosen, and shows a circle with its diameter only', () => {
    const { fixture, el, reported, field } = setup();
    expect(field('Rectangle').checked).toBe(true);
    expect(field('Rectangle').name).toBe('shape-o1');
    field('Circle').click();
    expect(reported).toEqual([['round', true]]);

    fixture.componentRef.setInput('round', true);
    fixture.detectChanges();
    expect([...el.querySelectorAll('.size label')].map((l) => l.textContent?.trim())).toEqual([
      'Diameter (squares)',
    ]);
    expect(field('Diameter').value).toBe('2');
  });
});
