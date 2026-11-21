import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { pickColor } from '../../testing/dom-helpers';
import { PaletteEditor } from './palette-editor';

const defaults = ['#000000', '#8b8680', '#c19a49'];

describe('PaletteEditor', () => {
  function create(name: string, colors: string[]) {
    const fixture = TestBed.createComponent(PaletteEditor);
    fixture.componentRef.setInput('name', name);
    fixture.componentRef.setInput('colors', colors);
    fixture.componentRef.setInput('defaults', defaults);
    fixture.detectChanges();
    const changes: { index: number; color: string }[] = [];
    let resets = 0;
    fixture.componentInstance.colorChange.subscribe((c) => changes.push(c));
    fixture.componentInstance.paletteReset.subscribe(() => resets++);
    const root = fixture.nativeElement as HTMLElement;
    const reset = root.querySelector('button.reset') as HTMLButtonElement;
    return { fixture, root, reset, changes, resets: () => resets };
  }

  it('names the palette, each of its colors and the reset button after it', () => {
    const { root, reset } = create('Wall palette', [...defaults]);

    expect(root.querySelector('[role=group]')?.getAttribute('aria-label')).toBe('Wall palette');
    expect(
      [...root.querySelectorAll('app-color-picker button.trigger')].map((b) =>
        b.getAttribute('aria-label'),
      ),
    ).toEqual(['Wall palette color 1', 'Wall palette color 2', 'Wall palette color 3']);
    expect(reset.getAttribute('aria-label')).toBe('Reset wall palette');
  });

  it('keeps the capitals of a name that starts with an acronym', () => {
    expect(create('PC/NPC palette', [...defaults]).reset.getAttribute('aria-label')).toBe(
      'Reset PC/NPC palette',
    );
  });

  it('greys out the reset while the colors are the defaults, whatever their case', () => {
    expect(create('Wall palette', ['#000000', '#8B8680', '#C19A49']).reset.disabled).toBe(true);
    expect(create('Wall palette', ['#000000', '#8b8680']).reset.disabled).toBe(false);
  });

  it('greys out the reset for defaults written in capitals too', () => {
    const { fixture, reset } = create('Wall palette', [...defaults]);
    fixture.componentRef.setInput('defaults', ['#000000', '#8B8680', '#C19A49']);
    fixture.detectChanges();

    expect(reset.disabled).toBe(true);
  });

  it('says which color changed, and when the defaults are asked back', () => {
    const { fixture, root, reset, changes, resets } = create('Wall palette', [
      '#000000',
      '#ffffff',
      '#c19a49',
    ]);

    pickColor(
      fixture,
      root.querySelectorAll<HTMLButtonElement>('app-color-picker button.trigger')[1],
      '#123456',
    );
    reset.click();

    expect(changes).toEqual([{ index: 1, color: '#123456' }]);
    expect(resets()).toBe(1);
  });
});
