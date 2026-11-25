import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { VttImportOptions } from '../core/models';
import { DEFAULT_WALL_PALETTE } from '../core/settings.service';
import { colorSwatch, pickColor } from '../../testing/dom-helpers';
import { VttImportDialog } from './vtt-import-dialog';

describe('VttImportDialog', () => {
  function setup(inputs: { hasPicture?: boolean; hasWalls?: boolean } = {}) {
    const fixture = TestBed.createComponent(VttImportDialog);
    fixture.componentRef.setInput('fileName', 'cave.dd2vtt');
    Object.entries(inputs).forEach(([key, value]) => fixture.componentRef.setInput(key, value));
    const confirmed: VttImportOptions[] = [];
    let cancelled = 0;
    fixture.componentInstance.confirmed.subscribe((options) => confirmed.push(options));
    fixture.componentInstance.cancelled.subscribe(() => cancelled++);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const box = (name: string) => el.querySelector(`input[name=${name}]`) as HTMLInputElement;
    const press = (text: string) =>
      Array.from(el.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === text)!
        .click();
    return { fixture, el, box, press, confirmed, cancelled: () => cancelled };
  }

  it('names the file, and imports it with its obstacles in the first wall color', () => {
    const { el, box, press, confirmed } = setup();
    expect(el.textContent).toContain('cave.dd2vtt');
    expect(box('removeWalls')).toBeNull(); // the map has none

    press('Import');
    expect(confirmed).toEqual([
      { obstacles: true, keepWalls: false, color: DEFAULT_WALL_PALETTE[0] },
    ]);
  });

  it('leaves the obstacles out, keeps the walls on the map and takes another color as asked', () => {
    const { fixture, el, box, press, confirmed } = setup({ hasWalls: true });
    expect(el.textContent).toContain('Remove the walls on the map');

    box('obstacles').click();
    box('removeWalls').click();
    pickColor(fixture, colorSwatch(el, 'Wall color'), '#123456');
    press('Import');

    expect(confirmed).toEqual([{ obstacles: false, keepWalls: true, color: '#123456' }]);
  });

  it('tells that the picture is replaced, when there is one', () => {
    expect(setup().el.textContent).not.toContain('picture is replaced');
    expect(setup({ hasPicture: true }).el.textContent).toContain('picture is replaced');
  });

  it('imports nothing when cancelled', () => {
    const { press, confirmed, cancelled } = setup();
    press('Cancel');
    expect(cancelled()).toBe(1);
    expect(confirmed).toEqual([]);
  });
});
