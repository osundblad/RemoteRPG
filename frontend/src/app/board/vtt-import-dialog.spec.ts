import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { VttImportOptions } from '../core/models';
import { DEFAULT_WALL_PALETTE } from '../core/settings.service';
import { colorSwatch, pickColor } from '../../testing/dom-helpers';
import { VttImportDialog } from './vtt-import-dialog';

describe('VttImportDialog', () => {
  function setup() {
    const fixture = TestBed.createComponent(VttImportDialog);
    fixture.componentRef.setInput('fileName', 'cave.dd2vtt');
    const confirmed: VttImportOptions[] = [];
    let cancelled = 0;
    fixture.componentInstance.confirmed.subscribe((options) => confirmed.push(options));
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const box = (name: string) => el.querySelector(`input[name=${name}]`) as HTMLInputElement;
    const press = (text: string) =>
      Array.from(el.querySelectorAll('button'))
        .find((button) => button.textContent?.trim() === text)!
        .click();
    return { fixture, el, box, press, confirmed, cancelled: () => cancelled };
  }

  it('creates a new map and includes obstacles and lights by default', () => {
    const { el, box, press, confirmed } = setup();
    expect(el.textContent).toContain('cave.dd2vtt');
    expect(el.textContent).toContain('leaves your existing maps untouched');
    expect(box('obstacles').checked).toBe(true);
    expect(box('lights').checked).toBe(true);
    press('Import');
    expect(confirmed).toEqual([
      {
        obstacles: true,
        color: DEFAULT_WALL_PALETTE[0],
        lights: true,
      },
    ]);
  });

  it('lets the GM omit obstacles and lights and choose a wall color', () => {
    const { fixture, el, box, press, confirmed } = setup();
    box('obstacles').click();
    box('lights').click();
    pickColor(fixture, colorSwatch(el, 'Wall color'), '#123456');
    press('Import');
    expect(confirmed[0]).toEqual({ obstacles: false, lights: false, color: '#123456' });
  });

  it('imports nothing when cancelled', () => {
    const { press, confirmed, cancelled } = setup();
    press('Cancel');
    expect(cancelled()).toBe(1);
    expect(confirmed).toEqual([]);
  });

  it('says when the new map takes the place of the empty map shown', () => {
    const fixture = TestBed.createComponent(VttImportDialog);
    fixture.componentRef.setInput('fileName', 'cave.dd2vtt');
    fixture.componentRef.setInput('replacesBlank', true);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('This creates a new map, which takes the place of this empty one');
    expect(text).not.toContain('leaves your existing maps untouched');
  });
});
