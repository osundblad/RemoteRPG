import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { HitLocation, HitLocationBox } from '../core/models';
import { HitFigureLayout } from './hit-figure-layout';

const location = (name: string, box: HitLocationBox | null = null): HitLocation => ({
  id: null,
  number: null,
  name,
  rolls: [{ from: 1, to: 1 }],
  box,
});

describe('HitFigureLayout', () => {
  function create(locations: HitLocation[]) {
    const fixture = TestBed.createComponent(HitFigureLayout);
    fixture.componentRef.setInput('locations', locations);
    const emitted: (HitLocationBox | null)[][] = [];
    fixture.componentInstance.boxesChange.subscribe((b) => emitted.push(b));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label')?.startsWith(label),
      ) as HTMLButtonElement | undefined;
    return { fixture, root, button, emitted };
  }

  it('places the locations as a humanoid in list order', () => {
    const names = [
      'Right leg',
      'Left leg',
      'Abdomen',
      'Chest',
      'Right arm',
      'Left arm',
      'Head',
      'Tail',
    ];
    const { button, emitted } = create(names.map((n) => location(n)));
    button('Humanoid')!.click();
    expect(emitted[0][0]).toEqual({ x: 2, y: 6, w: 2, h: 3 });
    expect(emitted[0][6]).toEqual({ x: 3, y: 0, w: 2, h: 2 });
    expect(emitted[0][7]).toBeNull();
  });

  it('places an unplaced location in the first free spot', () => {
    const { button, emitted } = create([
      location('Head', { x: 0, y: 0, w: 2, h: 2 }),
      location('Tail'),
    ]);
    expect(button('Place Tail')).toBeDefined();
    expect(button('Place Head')).toBeUndefined();
    button('Place Tail')!.click();
    expect(emitted[0]).toEqual([
      { x: 0, y: 0, w: 2, h: 2 },
      { x: 2, y: 0, w: 2, h: 2 },
    ]);
  });

  it('moves and resizes a box with the keyboard, but not onto another box or out of the grid', () => {
    const { button, emitted } = create([
      location('Head', { x: 0, y: 0, w: 2, h: 2 }),
      location('Chest', { x: 3, y: 0, w: 2, h: 2 }),
    ]);
    const head = button('Head')!;
    const key = (key: string, shiftKey = false) =>
      head.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true }));
    key('ArrowDown');
    key('ArrowRight', true);
    key('ArrowLeft');
    key('ArrowUp');
    key('Delete');
    expect(emitted).toEqual([
      [
        { x: 0, y: 0.5, w: 2, h: 2 },
        { x: 3, y: 0, w: 2, h: 2 },
      ],
      [
        { x: 0, y: 0, w: 2.5, h: 2 },
        { x: 3, y: 0, w: 2, h: 2 },
      ],
      [null, { x: 3, y: 0, w: 2, h: 2 }],
    ]);
  });

  it('places the roll button only when asked, and keeps it in the other corner of a humanoid', () => {
    const fixture = TestBed.createComponent(HitFigureLayout);
    fixture.componentRef.setInput('locations', [location('Head', { x: 3, y: 0, w: 2, h: 2 })]);
    fixture.componentRef.setInput('total', true);
    fixture.componentRef.setInput('totalBox', { x: 0, y: 0, w: 2, h: 2 });
    const rolls: (HitLocationBox | null)[] = [];
    fixture.componentInstance.rollBoxChange.subscribe((b) => rolls.push(b));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label')?.startsWith(label),
      ) as HTMLButtonElement;

    // Humanoid places no roll button the figure does not have.
    button('Humanoid').click();
    expect(rolls).toEqual([]);
    button('Place Roll').click();
    expect(rolls).toEqual([{ x: 5, y: 0, w: 2, h: 2 }]); // the first free spot, beside the head

    fixture.componentRef.setInput('rollBox', { x: 5, y: 0, w: 2, h: 2 });
    fixture.detectChanges();
    expect(button('Place Roll')).toBeUndefined();
    expect(button('Roll: column 6')).toBeDefined();
    button('Humanoid').click();
    expect(rolls.at(-1)).toEqual({ x: 6, y: 0, w: 2, h: 2 });
    button('Roll: column 6').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }),
    );
    expect(rolls.at(-1)).toBeNull();
  });

  it('gives Total HP a box of its own, placed in the corner beside a humanoid', () => {
    const fixture = TestBed.createComponent(HitFigureLayout);
    fixture.componentRef.setInput('locations', [location('Head', { x: 3, y: 0, w: 2, h: 2 })]);
    fixture.componentRef.setInput('total', true);
    const totals: (HitLocationBox | null)[] = [];
    fixture.componentInstance.totalBoxChange.subscribe((b) => totals.push(b));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label')?.startsWith(label),
      ) as HTMLButtonElement;

    button('Place Total HP').click();
    expect(totals).toEqual([{ x: 0, y: 0, w: 2, h: 2 }]);

    fixture.componentRef.setInput('totalBox', { x: 0, y: 0, w: 2, h: 2 });
    fixture.detectChanges();
    expect(button('Place Total HP')).toBeUndefined();
    const total = button('Total HP: column 1');
    total.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    total.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }),
    );
    expect(totals.slice(1)).toEqual([
      { x: 0.5, y: 0, w: 2, h: 2 },
      { x: 0, y: 0, w: 2.5, h: 2 },
    ]);

    fixture.componentRef.setInput('totalBox', { x: 0.5, y: 0, w: 2.5, h: 2 });
    fixture.detectChanges();
    const moved = button('Total HP: column 1.5');
    moved.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }),
    );
    expect(totals.length).toBe(3);
  });
});
