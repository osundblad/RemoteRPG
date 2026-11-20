import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alphaOf, ColorPicker, hexToHsv, hsvToHex, normalizeHex, withAlpha } from './color-picker';

@Component({
  imports: [ColorPicker],
  template: `
    <label class="field"
      >Color
      <app-color-picker
        [color]="color()"
        [swatches]="swatches"
        [disabled]="disabled()"
        [alpha]="alpha()"
        (colorInput)="inputs.push($event)"
        (colorChange)="changes.push($event); color.set($event)"
      />
    </label>
    <button type="button" class="outside">Elsewhere</button>
  `,
})
class Host {
  readonly color = signal('#336699');
  readonly disabled = signal(false);
  readonly alpha = signal(false);
  readonly swatches = ['#000000', '#ffffff', '#ff0000', '#00ff0080'];
  readonly inputs: string[] = [];
  readonly changes: string[] = [];
}

describe('ColorPicker', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const trigger = root.querySelector('button.trigger') as HTMLButtonElement;
    const panel = () => root.querySelector('[role=dialog]') as HTMLElement | null;
    const click = (el: Element) => {
      (el as HTMLElement).click();
      fixture.detectChanges();
    };
    const press = (target: EventTarget, key: string, init: KeyboardEventInit = {}) => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
      fixture.detectChanges();
    };
    const hex = () => root.querySelector('input[aria-label="Hex color"]') as HTMLInputElement;
    return { fixture, host: fixture.componentInstance, root, trigger, panel, click, press, hex };
  }

  it('opens from the swatch and closes again with a second click', () => {
    const { trigger, panel, click } = setup();
    expect(trigger.dataset['color']).toBe('#336699');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    click(trigger);
    expect(panel()).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    click(trigger);
    expect(panel()).toBeNull();
  });

  it('opens with one click after Escape closed it', () => {
    const { trigger, panel, click, press, hex } = setup();
    click(trigger);
    press(hex(), 'Escape');
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(trigger);
    click(trigger);
    expect(panel()).not.toBeNull();
  });

  it('closes on Escape without passing it on to the page', () => {
    const { trigger, panel, click, press } = setup();
    let reachedDocument = false;
    const listener = () => (reachedDocument = true);
    document.addEventListener('keydown', listener);
    click(trigger);
    press(trigger, 'Escape');
    document.removeEventListener('keydown', listener);
    expect(panel()).toBeNull();
    expect(reachedDocument).toBe(false);
  });

  it('closes when pressing elsewhere, but not when pressing inside it', () => {
    const { root, trigger, panel, click, fixture } = setup();
    click(trigger);
    panel()!
      .querySelector('.area')!
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(panel()).not.toBeNull();
    root
      .querySelector('.outside')!
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(panel()).toBeNull();
  });

  it('closes on Escape with the focus elsewhere on the page', () => {
    const { trigger, panel, click, press } = setup();
    click(trigger);
    press(document.body, 'Escape');
    expect(panel()).toBeNull();
  });

  it('listens to the document only while open, as a page may have many pickers', () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const listeners = (spy: typeof add, type: string) =>
      spy.mock.calls.filter(([t]) => t === type).map(([, listener]) => listener);
    const { fixture, trigger, click } = setup();
    expect(listeners(add, 'pointerdown')).toEqual([]);
    expect(listeners(add, 'keydown')).toEqual([]);

    click(trigger);
    expect(listeners(add, 'pointerdown')).toHaveLength(1);
    expect(listeners(add, 'keydown')).toHaveLength(1);
    expect(listeners(remove, 'pointerdown')).toEqual([]);

    click(trigger);
    expect(listeners(remove, 'pointerdown')).toEqual(listeners(add, 'pointerdown'));
    expect(listeners(remove, 'keydown')).toEqual(listeners(add, 'keydown'));

    // Open when the page goes away: let go of as well.
    click(trigger);
    fixture.destroy();
    expect(listeners(remove, 'pointerdown')).toEqual(listeners(add, 'pointerdown'));
    expect(listeners(remove, 'keydown')).toEqual(listeners(add, 'keydown'));
  });

  it('stays open when its plain parts are clicked inside the surrounding label', () => {
    const { trigger, panel, click } = setup();
    click(trigger);
    click(panel()!.querySelector('.area')!);
    expect(panel()).not.toBeNull();
  });

  it('picks a swatch with one click and closes', () => {
    const { host, trigger, panel, click } = setup();
    click(trigger);
    const swatches = [...panel()!.querySelectorAll('button.swatch')];
    expect(swatches.map((s) => s.getAttribute('aria-label'))).toEqual([
      'Pick #000000',
      'Pick #ffffff',
      'Pick #ff0000',
      'Pick #00ff0080',
    ]);
    click(swatches[2]);
    expect(host.changes).toEqual(['#ff0000']);
    expect(panel()).toBeNull();
    expect(trigger.dataset['color']).toBe('#ff0000');
  });

  describe('opacity', () => {
    const opacity = (root: HTMLElement) =>
      root.querySelector('input[aria-label="Opacity"]') as HTMLInputElement | null;

    it('is not offered unless asked for, and an alpha byte is then dropped', () => {
      const { host, root, trigger, panel, click, hex, fixture } = setup();
      click(trigger);
      expect(opacity(root)).toBeNull();
      expect(hex().maxLength).toBe(7);
      click(panel()!.querySelectorAll('button.swatch')[3]);
      expect(host.changes).toEqual(['#00ff00']);

      click(trigger);
      hex().value = '#ff000080';
      hex().dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(host.changes).toEqual(['#00ff00', '#ff0000']);
    });

    it('opens on the opacity of the color and reports see-through colors with an alpha byte', () => {
      const { host, root, trigger, click, fixture } = setup();
      host.alpha.set(true);
      host.color.set('#33669980');
      fixture.detectChanges();
      click(trigger);
      const slider = opacity(root)!;
      expect(slider.value).toBe('50');

      slider.value = '25';
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(host.changes).toEqual(['#33669940']);

      // Fully opaque is plain #rrggbb.
      slider.value = '100';
      slider.dispatchEvent(new Event('input'));
      slider.dispatchEvent(new Event('change'));
      expect(host.changes).toEqual(['#33669940', '#336699']);
    });

    it('shows a see-through color split along the diagonal, solid in the top right half', () => {
      const { host, root, trigger, panel, click, fixture } = setup();
      host.color.set('#33669980');
      fixture.detectChanges();
      expect(trigger.style.getPropertyValue('--swatch')).toBe('#33669980');
      expect(trigger.style.getPropertyValue('--swatch-solid')).toBe('#336699');
      click(trigger);
      const swatch = panel()!.querySelectorAll<HTMLElement>('button.swatch')[3];
      expect(swatch.classList).toContain('color-box');
      expect(swatch.style.getPropertyValue('--color')).toBe('#00ff0080');
      expect(swatch.style.getPropertyValue('--color-solid')).toBe('#00ff00');
      const preview = root.querySelector<HTMLElement>('.preview')!;
      expect(preview.style.getPropertyValue('--color-solid')).toBe('#336699');
    });

    it('takes the opacity of a swatch or a typed value', () => {
      const { host, root, trigger, panel, click, hex, fixture } = setup();
      host.alpha.set(true);
      fixture.detectChanges();
      click(trigger);
      expect(hex().maxLength).toBe(9);
      click(panel()!.querySelectorAll('button.swatch')[3]);
      expect(host.changes).toEqual(['#00ff0080']);

      click(trigger);
      hex().value = 'F008';
      hex().dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(host.changes).toEqual(['#00ff0080', '#ff000088']);
      expect(opacity(root)!.value).toBe('53');
    });
  });

  it('offers the draw palette when no swatches are given', () => {
    @Component({
      imports: [ColorPicker],
      template: `<app-color-picker color="#000000" label="Ink" />`,
    })
    class Plain {}
    const fixture = TestBed.createComponent(Plain);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const trigger = root.querySelector('button.trigger') as HTMLButtonElement;
    expect(trigger.getAttribute('aria-label')).toBe('Ink');
    trigger.click();
    fixture.detectChanges();
    expect(root.querySelectorAll('button.swatch')).toHaveLength(5);
    expect(root.querySelector('[role=dialog]')?.getAttribute('aria-label')).toBe('Ink picker');
  });

  it('takes a typed hex value, short or long, with or without #', () => {
    const { host, trigger, panel, click, press, hex, fixture } = setup();
    click(trigger);
    hex().value = 'F80';
    hex().dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(host.changes).toEqual(['#ff8800']);
    expect(hex().value).toBe('#ff8800');
    expect(panel()).not.toBeNull();

    hex().value = '#00ff00';
    press(hex(), 'Enter');
    expect(host.changes).toEqual(['#ff8800', '#00ff00']);
    expect(panel()).toBeNull();
  });

  it('puts the color back when the typed value is not a color', () => {
    const { host, trigger, click, hex, fixture } = setup();
    click(trigger);
    hex().value = 'nope';
    hex().dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(hex().value).toBe('#336699');
    expect(host.changes).toEqual([]);
  });

  it('follows the hue slider while it moves and reports the color once it is let go', () => {
    const { host, trigger, click, fixture, root } = setup();
    click(trigger);
    const hue = root.querySelector('input[aria-label="Hue"]') as HTMLInputElement;
    expect(hue.value).toBe('210');
    for (const value of ['0', '120']) {
      hue.value = value;
      hue.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }
    expect(host.inputs).toEqual(['#993333', '#339933']);
    expect(host.changes).toEqual([]);
    hue.dispatchEvent(new Event('change'));
    expect(host.changes).toEqual(['#339933']);
  });

  it('moves through saturation and brightness with the arrow keys, and keeps the arrows from the page', () => {
    const { host, trigger, click, press, root } = setup();
    click(trigger);
    const area = root.querySelector('.area') as HTMLElement;
    expect(area.getAttribute('aria-valuetext')).toBe('Saturation 67%, brightness 60%');
    let reachedDocument = false;
    const listener = () => (reachedDocument = true);
    document.addEventListener('keydown', listener);
    press(area, 'ArrowUp', { shiftKey: true });
    press(area, 'ArrowLeft');
    document.removeEventListener('keydown', listener);
    expect(reachedDocument).toBe(false);
    expect(area.getAttribute('aria-valuetext')).toBe('Saturation 66%, brightness 70%');
    expect(host.changes).toHaveLength(2);
  });

  it('reports nothing when the color is picked again unchanged', () => {
    const { host, trigger, panel, click } = setup();
    click(trigger);
    click(panel()!.querySelector('button.swatch')!);
    click(trigger);
    click(panel()!.querySelector('button.swatch')!);
    expect(host.changes).toEqual(['#000000']);
  });

  it('closes, and cannot be opened, while disabled', () => {
    const { host, trigger, panel, click, fixture } = setup();
    click(trigger);
    host.disabled.set(true);
    fixture.detectChanges();
    fixture.detectChanges();
    expect(panel()).toBeNull();
    expect(trigger.disabled).toBe(true);
  });
});

describe('color conversion', () => {
  it('reads #rgb, #rgba, #rrggbb and #rrggbbaa in any case, with or without #, dropping a solid alpha byte', () => {
    expect(normalizeHex('#ABC')).toBe('#aabbcc');
    expect(normalizeHex('a1b2c3')).toBe('#a1b2c3');
    expect(normalizeHex(' #FF000080 ')).toBe('#ff000080');
    expect(normalizeHex('#f008')).toBe('#ff000088');
    expect(normalizeHex('#ff0000FF')).toBe('#ff0000');
    expect(normalizeHex('#12345')).toBeNull();
    expect(normalizeHex('red')).toBeNull();
  });

  it('reads and adds the opacity of a color', () => {
    expect(alphaOf('#ff0000')).toBe(1);
    expect(alphaOf('#ff000080')).toBeCloseTo(0.5, 2);
    expect(withAlpha('#ff0000', 1)).toBe('#ff0000');
    expect(withAlpha('#ff0000', 0.25)).toBe('#ff000040');
    expect(withAlpha('#ff0000', 0)).toBe('#ff000000');
  });

  it('converts between hex and hue, saturation and value without losing the color', () => {
    expect(hexToHsv('#ff0000')).toEqual({ h: 0, s: 1, v: 1 });
    expect(hexToHsv('#000000')).toEqual({ h: 0, s: 0, v: 0 });
    expect(hsvToHex({ h: 120, s: 1, v: 1 })).toBe('#00ff00');
    for (const hex of ['#336699', '#c19a49', '#4a4f55', '#ffffff', '#8b8680', '#ff00ff']) {
      expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    }
  });
});
