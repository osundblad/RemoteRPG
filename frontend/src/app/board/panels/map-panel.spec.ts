import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { MapInfo } from '../../core/models';
import { MapPanel } from './map-panel';

describe('MapPanel', () => {
  const map = (worldWidth = 2100, worldHeight = 1400): MapInfo => ({
    id: 'm1',
    name: 'Town',
    mapImageId: null,
    worldWidth,
    worldHeight,
    showGrid: true,
    gridColor: '#ffffff',
    fogEnabled: false,
    autoRecalculateFog: false,
    revealed: true,
  });

  function setup(info: MapInfo) {
    const fixture = TestBed.createComponent(MapPanel);
    fixture.componentRef.setInput('map', info);
    fixture.detectChanges();
    const emitted: { width: number; height: number }[] = [];
    fixture.componentInstance.resize.subscribe((size) => emitted.push(size));
    const el: HTMLElement = fixture.nativeElement;
    const numbers = el.querySelectorAll('input[type=number]') as NodeListOf<HTMLInputElement>;
    const button = el.querySelector('button') as HTMLButtonElement;
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, el, emitted, width: numbers[0], height: numbers[1], button, type };
  }

  it('shows the size of the map in squares and has nothing to apply yet', () => {
    const { width, height, button } = setup(map());
    expect(width.value).toBe('30');
    expect(height.value).toBe('20');
    expect(button.disabled).toBe(true);
  });

  it('emits the new size in pixels', () => {
    const { emitted, width, height, button, type } = setup(map());
    type(width, '40');
    type(height, '25');
    expect(button.disabled).toBe(false);
    button.click();
    expect(emitted).toEqual([{ width: 2800, height: 1750 }]);
  });

  it('refuses sizes outside the limits and empty values', () => {
    const { emitted, width, button, type } = setup(map());
    for (const bad of ['4', '201', '', '12.5']) {
      type(width, bad);
      expect(button.disabled, bad).toBe(true);
    }
    button.click();
    expect(emitted).toEqual([]);
    type(width, '200');
    expect(button.disabled).toBe(false);
  });

  it('has an Overlay grid checkbox that follows the map and reports changes', () => {
    const { fixture, el } = setup(map());
    const box = el.querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(el.textContent).toContain('Overlay grid');
    expect(box.checked).toBe(true);
    const emitted: boolean[] = [];
    fixture.componentInstance.gridChange.subscribe((v) => emitted.push(v));

    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(emitted).toEqual([false]);

    fixture.componentRef.setInput('map', { ...map(), showGrid: false });
    fixture.detectChanges();
    expect(box.checked).toBe(false);
  });

  it('has a Grid color picker that follows the map and reports the chosen color', () => {
    const { fixture, el } = setup({ ...map(), gridColor: '#ff8800' });
    const picker = el.querySelector('input[type=color]') as HTMLInputElement;
    expect(el.textContent).toContain('Grid color');
    expect(picker.value).toBe('#ff8800');
    expect(picker.disabled).toBe(false);
    const emitted: string[] = [];
    fixture.componentInstance.gridColorChange.subscribe((c) => emitted.push(c));

    picker.value = '#0000ff';
    picker.dispatchEvent(new Event('change'));
    expect(emitted).toEqual(['#0000ff']);

    fixture.componentRef.setInput('map', { ...map(), showGrid: false, gridColor: '#00ff00' });
    fixture.detectChanges();
    expect(picker.value).toBe('#00ff00');
    expect(picker.disabled).toBe(true); // nothing to color while the grid is hidden
  });

  it('takes over a size that arrives from the server', () => {
    const { fixture, width } = setup(map());
    fixture.componentRef.setInput('map', map(2800, 1750));
    fixture.detectChanges();
    expect(width.value).toBe('40');
  });
});
