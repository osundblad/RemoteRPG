import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DieFace, DRAWN_DICE } from './die-face';

describe('DieFace', () => {
  function create(sides: number) {
    const fixture = TestBed.createComponent(DieFace);
    fixture.componentRef.setInput('sides', sides);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('draws the usual dice as their shapes, with their number of sides on them', () => {
    const points = new Set<string>();
    for (const sides of DRAWN_DICE) {
      const die = create(sides);
      expect(die.getAttribute('aria-label')).toBe(`D${sides}`);
      expect(die.querySelector('text')?.textContent?.trim()).toBe(`${sides}`);
      points.add(die.querySelector('polygon')!.getAttribute('points')!);
    }
    expect(points.size).toBe(DRAWN_DICE.length); // a shape of its own each
  });

  it('names any other die in a box', () => {
    const die = create(7);
    expect(die.querySelector('svg')).toBeNull();
    expect(die.textContent?.trim()).toBe('D7');
    expect(die.getAttribute('aria-label')).toBe('D7');
  });
});
