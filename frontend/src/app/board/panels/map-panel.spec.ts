import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ImageInfo, MapInfo } from '../../core/models';
import { MapPanel } from './map-panel';

/** The slider inside the label that starts with the given text. */
function rangeOf(el: HTMLElement, label: string): HTMLInputElement {
  const field = Array.from(el.querySelectorAll('label')).find((l) =>
    l.textContent?.trim().startsWith(label),
  );
  return field?.querySelector('input[type=range]') as HTMLInputElement;
}

describe('MapPanel', () => {
  const map = (worldWidth = 2100, worldHeight = 1400): MapInfo => ({
    id: 'm1',
    name: 'Town',
    mapImageId: null,
    worldWidth,
    worldHeight,
    showGrid: true,
    gridColor: '#ffffff',
    gridOpacity: 0.5,
    imageScale: 1,
    imageOffsetX: 0,
    imageOffsetY: 0,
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
    const numbers = Array.from(el.querySelectorAll('input[type=number]')).filter(
      (input) => !input.getAttribute('aria-label')?.includes('offset'),
    ) as HTMLInputElement[];
    const button = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Set board size'),
    ) as HTMLButtonElement;
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, el, emitted, width: numbers[0], height: numbers[1], button, type };
  }

  it('heads the panel with the map name, without a background yet', () => {
    const { el } = setup(map());
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Background of Town');
  });

  it('labels the file picker "Select File"', () => {
    const { el } = setup(map());
    expect(el.querySelector('.file-button')?.textContent?.trim().startsWith('Select File')).toBe(
      true,
    );
  });

  it('keeps an uploaded file name in the heading through the resync, until the map changes', () => {
    const { fixture, el } = setup(map());
    const input = el.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [new File(['x'], 'cave.png', { type: 'image/png' })],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Background of Town: cave.png');

    // The upload makes the board resync: the map briefly drops, then returns as the same map. The name survives.
    fixture.componentRef.setInput('map', null);
    fixture.detectChanges();
    fixture.componentRef.setInput('map', { ...map(), mapImageId: 'uploaded' });
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Background of Town: cave.png');

    // Switching to a different map forgets it.
    fixture.componentRef.setInput('map', { ...map(), id: 'm2', name: 'Cave' });
    fixture.detectChanges();
    expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Background of Cave');
  });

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

  describe('grid opacity', () => {
    const opacity = (el: HTMLElement) => rangeOf(el, 'Grid opacity');

    it('shows the opacity in percent and sends it as a fraction', () => {
      const { fixture, el } = setup({ ...map(), gridOpacity: 0.3 });
      expect(opacity(el).value).toBe('30');
      expect(el.textContent).toContain('Grid opacity: 30%');
      const emitted: number[] = [];
      fixture.componentInstance.gridOpacityChange.subscribe((o) => emitted.push(o));

      opacity(el).value = '80';
      opacity(el).dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(emitted).toEqual([0.8]);
      expect(el.textContent).toContain('Grid opacity: 80%');
    });

    it('cannot go to zero, and is disabled while the grid is hidden', () => {
      const { fixture, el } = setup(map());
      expect(opacity(el).min).toBe('5');
      expect(opacity(el).disabled).toBe(false);
      fixture.componentRef.setInput('map', { ...map(), showGrid: false });
      fixture.detectChanges();
      expect(opacity(el).disabled).toBe(true);
    });

    it('follows the server, except while the slider is held', () => {
      const { fixture, el } = setup(map());
      fixture.componentRef.setInput('map', { ...map(), gridOpacity: 0.9 });
      fixture.detectChanges();
      expect(opacity(el).value).toBe('90');

      opacity(el).dispatchEvent(new Event('pointerdown'));
      fixture.componentRef.setInput('map', { ...map(), gridOpacity: 0.7 });
      fixture.detectChanges();
      expect(opacity(el).value).toBe('90');

      opacity(el).dispatchEvent(new Event('pointerup'));
      fixture.componentRef.setInput('map', { ...map(), gridOpacity: 0.6 });
      fixture.detectChanges();
      expect(opacity(el).value).toBe('60');
    });
  });

  describe('image scale', () => {
    const withPicture = (imageScale = 1): MapInfo => ({
      ...map(),
      mapImageId: 'img1',
      imageScale,
    });
    const slider = (el: HTMLElement) => rangeOf(el, 'Image scale');
    const reset = (el: HTMLElement) =>
      Array.from(el.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Reset image scale'),
      ) as HTMLButtonElement;

    it('shows the scale in percent and sends it as a fraction', () => {
      const { fixture, el } = setup(withPicture(1.5));
      expect(slider(el).value).toBe('150');
      expect(el.textContent).toContain('Image scale: 150%');
      const emitted: number[] = [];
      fixture.componentInstance.imageScaleChange.subscribe((s) => emitted.push(s));

      slider(el).value = '75';
      slider(el).dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(emitted).toEqual([0.75]);
      expect(el.textContent).toContain('Image scale: 75%');
    });

    it('goes back to the natural size with Reset', () => {
      const { fixture, el } = setup(withPicture(2));
      const emitted: number[] = [];
      fixture.componentInstance.imageScaleChange.subscribe((s) => emitted.push(s));

      reset(el).click();

      expect(emitted).toEqual([1]);
    });

    it('is disabled until the map has a picture, and Reset has nothing to do at 100%', () => {
      const { el } = setup(map());
      expect(slider(el).disabled).toBe(true);
      expect(reset(el).disabled).toBe(true);
    });

    it('follows the server, except while the slider is held', () => {
      const { fixture, el } = setup(withPicture(1));
      fixture.componentRef.setInput('map', withPicture(2));
      fixture.detectChanges();
      expect(slider(el).value).toBe('200');

      slider(el).dispatchEvent(new Event('pointerdown'));
      fixture.componentRef.setInput('map', withPicture(1.2)); // an older value coming back from the server
      fixture.detectChanges();
      expect(slider(el).value).toBe('200');

      slider(el).dispatchEvent(new Event('pointerup'));
      fixture.componentRef.setInput('map', withPicture(1.3));
      fixture.detectChanges();
      expect(slider(el).value).toBe('130');
    });
  });

  describe('image position', () => {
    const withPicture = (imageOffsetX = 0, imageOffsetY = 0): MapInfo => ({
      ...map(),
      mapImageId: 'img1',
      imageOffsetX,
      imageOffsetY,
    });
    const field = (el: HTMLElement, axis: 'X' | 'Y') =>
      el.querySelector(`input[aria-label="Image ${axis} offset"]`) as HTMLInputElement;
    const reset = (el: HTMLElement) =>
      Array.from(el.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Reset image position'),
      ) as HTMLButtonElement;
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };

    it('shows the position and sends both coordinates when one changes', () => {
      const { fixture, el } = setup(withPicture(35, -20));
      expect(field(el, 'X').value).toBe('35');
      expect(field(el, 'Y').value).toBe('-20');
      const emitted: { x: number; y: number }[] = [];
      fixture.componentInstance.imageOffsetChange.subscribe((o) => emitted.push(o));

      type(field(el, 'X'), '70');
      type(field(el, 'Y'), '-5');

      expect(emitted).toEqual([
        { x: 70, y: -20 },
        { x: 70, y: -5 },
      ]);
    });

    it('rounds and limits what is typed, and waits while the field is empty', () => {
      const { fixture, el } = setup(withPicture());
      const emitted: { x: number; y: number }[] = [];
      fixture.componentInstance.imageOffsetChange.subscribe((o) => emitted.push(o));

      type(field(el, 'X'), '');
      type(field(el, 'X'), '12.6');
      type(field(el, 'Y'), '99999');

      expect(emitted).toEqual([
        { x: 13, y: 0 },
        { x: 13, y: 20000 },
      ]);
    });

    it('moves the picture back to the corner with Reset', () => {
      const { fixture, el } = setup(withPicture(70, 140));
      const emitted: { x: number; y: number }[] = [];
      fixture.componentInstance.imageOffsetChange.subscribe((o) => emitted.push(o));

      reset(el).click();

      expect(emitted).toEqual([{ x: 0, y: 0 }]);
    });

    it('is disabled until the map has a picture', () => {
      const { el } = setup(map());
      expect(field(el, 'X').disabled).toBe(true);
      expect(field(el, 'Y').disabled).toBe(true);
      expect(reset(el).disabled).toBe(true);
    });

    it('follows the server, except while a field has focus', () => {
      const { fixture, el } = setup(withPicture(0, 0));
      fixture.componentRef.setInput('map', withPicture(100, 50));
      fixture.detectChanges();
      expect(field(el, 'X').value).toBe('100');

      field(el, 'X').dispatchEvent(new Event('focus'));
      fixture.componentRef.setInput('map', withPicture(80, 50)); // an older value coming back
      fixture.detectChanges();
      expect(field(el, 'X').value).toBe('100');

      field(el, 'X').dispatchEvent(new Event('blur'));
      fixture.componentRef.setInput('map', withPicture(90, 50));
      fixture.detectChanges();
      expect(field(el, 'X').value).toBe('90');
    });
  });

  it('takes over a size that arrives from the server', () => {
    const { fixture, width } = setup(map());
    fixture.componentRef.setInput('map', map(2800, 1750));
    fixture.detectChanges();
    expect(width.value).toBe('40');
  });

  describe('background search', () => {
    const backgrounds: ImageInfo[] = [
      { id: 'b1', name: 'Dark Cave', type: 'BACKGROUND', contentType: 'image/png', createdAt: '' },
      { id: 'b2', name: 'Forest Clearing', type: 'BACKGROUND', contentType: 'image/png', createdAt: '' },
      { id: 'b3', name: 'Dungeon Entrance', type: 'BACKGROUND', contentType: 'image/png', createdAt: '' },
    ];

    async function searchSetup() {
      const fixture = TestBed.createComponent(MapPanel);
      fixture.componentRef.setInput('map', map());
      fixture.componentRef.setInput('loadBackgrounds', () => Promise.resolve(backgrounds));
      fixture.componentRef.setInput('imageUrl', (id: string) => `/img/${id}`);
      fixture.detectChanges();
      const chosen: string[] = [];
      fixture.componentInstance.backgroundChosen.subscribe((id) => chosen.push(id));
      const el: HTMLElement = fixture.nativeElement;
      const field = el.querySelector('input[type=search]') as HTMLInputElement;
      field.dispatchEvent(new Event('focus'));
      await fixture.whenStable();
      fixture.detectChanges();
      const type = (value: string) => {
        field.value = value;
        field.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };
      return { fixture, el, chosen, type };
    }

    it('filters the backgrounds by a regular expression on the name', async () => {
      const { el, type } = await searchSetup();
      type('^d');
      const items = Array.from(el.querySelectorAll('ul.backgrounds li'));
      expect(items.map((li) => li.textContent?.trim())).toEqual(['Dark Cave', 'Dungeon Entrance']);
    });

    it('reports an invalid pattern without crashing', async () => {
      const { el, type } = await searchSetup();
      type('(');
      expect(el.querySelector('ul.backgrounds')).toBeNull();
      expect(el.textContent).toContain('Invalid search pattern.');
    });

    it('emits the chosen background image id', async () => {
      const { el, chosen, type } = await searchSetup();
      type('forest');
      (el.querySelector('ul.backgrounds button') as HTMLButtonElement).click();
      expect(chosen).toEqual(['b2']);
    });

    it('shows nothing until something is typed', async () => {
      const { el } = await searchSetup();
      expect(el.querySelector('ul.backgrounds')).toBeNull();
    });

    it('adds the chosen background name to the heading', async () => {
      const { fixture, el, type } = await searchSetup();
      expect(el.querySelector('.hint')?.textContent?.trim()).toBe('Background of Town');
      type('forest');
      (el.querySelector('ul.backgrounds button') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(el.querySelector('.hint')?.textContent?.trim()).toBe(
        'Background of Town: Forest Clearing',
      );
    });

    it('names the current background in the heading once the list is loaded', async () => {
      const fixture = TestBed.createComponent(MapPanel);
      fixture.componentRef.setInput('map', { ...map(), mapImageId: 'b3' });
      fixture.componentRef.setInput('loadBackgrounds', () => Promise.resolve(backgrounds));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('.hint')?.textContent?.trim()).toBe(
        'Background of Town: Dungeon Entrance',
      );
    });
  });
});
