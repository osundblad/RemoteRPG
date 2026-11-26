import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { pickColor } from '../../testing/dom-helpers';
import { ColorPalette, paletteSlots, paletteStep, recordRecent, seedRecent } from './color-palette';

const presets = ['#000000', '#ffffff', '#ff0000', '#008000', '#0000ff'];

describe('palette colors', () => {
  it('fills the second row with the recent colors and empty slots', () => {
    expect(paletteSlots(['#000000'], ['#123456'])).toEqual([
      '#000000',
      '#123456',
      null,
      null,
      null,
      null,
    ]);
  });

  it('puts a used color first in lower case, once, keeping five', () => {
    const recent = ['#111111', '#222222', '#333333', '#444444', '#555555'];

    expect(recordRecent(recent, presets, '#333333')).toEqual([
      '#333333',
      '#111111',
      '#222222',
      '#444444',
      '#555555',
    ]);
    expect(recordRecent(recent, presets, '#ABCDEF')).toEqual([
      '#abcdef',
      '#111111',
      '#222222',
      '#333333',
      '#444444',
    ]);
  });

  it('keeps a preset out of the recent row, whatever its case', () => {
    const recent = ['#111111'];
    expect(recordRecent(recent, presets, '#FF0000')).toBe(recent);
  });

  it('seeds a starting color only when it is not among the recent ones yet', () => {
    const recent = ['#111111', '#222222'];
    expect(seedRecent(recent, presets, '#222222')).toBe(recent);
    expect(seedRecent(recent, presets, '#333333')).toEqual(['#333333', '#111111', '#222222']);
  });

  it('steps with the arrow keys through the swatches, skipping empty slots', () => {
    const recent = ['#111111'];

    expect(paletteStep(presets, recent, '#000000', 1, 0)).toBe('#ffffff');
    expect(paletteStep(presets, recent, '#FFFFFF', 0, 1)).toBe('#111111');
    expect(paletteStep(presets, recent, '#0000ff', 0, 1)).toBe('#111111'); // the nearest in the row below
    expect(paletteStep(presets, recent, '#111111', 0, 1)).toBeNull();
    expect(paletteStep(presets, recent, '#abcdef', 1, 0)).toBe('#000000');
  });
});

describe('ColorPalette', () => {
  function create(color: string) {
    const fixture = TestBed.createComponent(ColorPalette);
    fixture.componentRef.setInput('color', color);
    fixture.componentRef.setInput('presetColors', presets);
    fixture.detectChanges();
    const picked: string[] = [];
    fixture.componentInstance.picked.subscribe((c) => picked.push(c));
    const root = fixture.nativeElement as HTMLElement;
    const swatches = () =>
      [...root.querySelectorAll('.palette .swatch')].map((s) => s.getAttribute('title'));
    const recentRow = () =>
      [...root.querySelectorAll('.palette .swatch.recent')].map((s) => ({
        title: s.getAttribute('title'),
        first: s.classList.contains('first-recent'),
      }));
    return { fixture, root, picked, swatches, recentRow };
  }

  it('offers a starting color that is no preset as a recent one at once, with no empty places for the rest', () => {
    const { fixture, root, swatches, recentRow } = create('#123456');

    expect(swatches()).toEqual([...presets, 'Recently used: #123456']);
    expect(recentRow()).toEqual([{ title: 'Recently used: #123456', first: true }]);
    expect(root.querySelector('.swatch.empty')).toBeNull();
    expect(fixture.componentInstance.recent()).toEqual(['#123456']);
  });

  it('shows no recent row while every color used is a preset, and starts one with the first that is not', () => {
    const { fixture, root, recentRow } = create(presets[0]);
    expect(recentRow()).toEqual([]);

    pickColor(fixture, root.querySelector('app-color-picker button.trigger')!, '#abcdef');
    pickColor(fixture, root.querySelector('app-color-picker button.trigger')!, '#fedcba');
    expect(recentRow()).toEqual([
      { title: 'Recently used: #fedcba', first: true },
      { title: 'Recently used: #abcdef', first: false },
    ]);
  });

  it('uses a swatch clicked, marking it as the color in use', () => {
    const { fixture, root, picked } = create('#123456');

    (root.querySelector('[aria-label="Use color #ff0000"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(fixture.componentInstance.color()).toBe('#ff0000');
    expect(picked).toEqual(['#ff0000']);
    expect(root.querySelector('.swatch.active')?.getAttribute('title')).toBe('#ff0000');
    expect(fixture.componentInstance.recent()).toEqual(['#123456']);
  });

  it('remembers a color chosen in the selector among the recent ones', () => {
    const { fixture, root, picked } = create('#000000');

    pickColor(fixture, root.querySelector('app-color-picker button.trigger')!, '#abcdef');

    expect(fixture.componentInstance.color()).toBe('#abcdef');
    expect(picked).toContain('#abcdef');
    expect(fixture.componentInstance.recent()).toEqual(['#abcdef']);
  });
});
