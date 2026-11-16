import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { colorSwatch, pickColor } from '../../testing/dom-helpers';
import { DEFAULT_PALETTES, SettingsService } from '../core/settings.service';
import { ImageColorSelector } from './image-color-selector';

function setup(inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(ImageColorSelector);
  fixture.componentRef.setInput('imageType', 'OBJECT');
  fixture.componentRef.setInput('color', '#808080');
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('ImageColorSelector', () => {
  it('shows the image picker above the color picker', () => {
    const { el } = setup();
    const picker = el.querySelector('app-image-selector');
    const color = colorSwatch(el, 'Color');
    expect(picker).not.toBeNull();
    expect(color.dataset['color']).toBe('#808080');
    expect(picker!.compareDocumentPosition(color) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('reports the chosen color', () => {
    const { fixture, el } = setup({ colorLabel: 'Background color', colorName: 'backgroundColor' });
    const emitted: string[] = [];
    fixture.componentInstance.colorChange.subscribe((c) => emitted.push(c));
    const color = el.querySelector('button[name=backgroundColor]') as HTMLButtonElement;
    expect(color.closest('label')?.textContent).toContain('Background color');

    pickColor(fixture, color, '#3a5f0b');

    expect(emitted).toEqual(['#3a5f0b']);
  });

  it('offers the palette for its kind of image from the settings', () => {
    localStorage.clear();
    TestBed.inject(SettingsService).setPaletteColor('background', 0, '#123456');
    const swatches = (type: string) => {
      const { fixture, el } = setup({ imageType: type });
      colorSwatch(el, 'Color').click();
      fixture.detectChanges();
      return [...el.querySelectorAll('[role=dialog] button[aria-label^="Pick "]')].map((b) =>
        b.getAttribute('aria-label')!.slice('Pick '.length),
      );
    };
    expect(swatches('BACKGROUND')).toEqual(['#123456', ...DEFAULT_PALETTES.background.slice(1)]);
    expect(swatches('TOKEN')).toEqual([...DEFAULT_PALETTES.token]);
    expect(swatches('OBJECT')).toEqual([...DEFAULT_PALETTES.object]);
    localStorage.clear();
  });

  it('offers opacity for tokens and objects but not for the map background', () => {
    const hasOpacity = (type: string) => {
      const { fixture, el } = setup({ imageType: type });
      colorSwatch(el, 'Color').click();
      fixture.detectChanges();
      return el.querySelector('[role=dialog] input[aria-label="Opacity"]') !== null;
    };
    expect(hasOpacity('TOKEN')).toBe(true);
    expect(hasOpacity('OBJECT')).toBe(true);
    expect(hasOpacity('BACKGROUND')).toBe(false);
  });

  it('can leave out the image picker', () => {
    const { el } = setup({ showImage: false });
    expect(el.querySelector('app-image-selector')).toBeNull();
    expect(colorSwatch(el, 'Color')).not.toBeNull();
  });
});
