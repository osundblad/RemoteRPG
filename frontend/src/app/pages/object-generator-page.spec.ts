import { TestBed } from '@angular/core/testing';
import { provideRouter, withHashLocation } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fittedFrame, ObjectRenderer } from '../objects/object-renderer';
import { unzip } from '../../testing/zip';
import { pickColor } from '../../testing/dom-helpers';
import { ObjectGeneratorPage, SET_WIDTH } from './object-generator-page';
import { migrated, Saved } from './object-generator-saved';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

function render() {
  const renderer = {
    preview: vi.fn(() => true),
    png: vi.fn(async () => PNG),
    ready: vi.fn(async () => undefined),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([], withHashLocation()),
      { provide: ObjectRenderer, useValue: renderer },
    ],
  });
  const fixture = TestBed.createComponent(ObjectGeneratorPage);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === text,
    ) as HTMLButtonElement;
  const click = (text: string) => {
    button(text).click();
    fixture.detectChanges();
  };
  const control = <T extends HTMLElement>(name: string) =>
    el.querySelector(`[name="${name}"]`) as T | null;
  const change = (name: string, value: string | boolean) => {
    const input = control<HTMLInputElement>(name)!;
    if (typeof value === 'boolean') {
      input.checked = value;
    } else {
      input.value = value;
    }
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };
  const rows = () => [...el.querySelectorAll('.set li')];
  return { fixture, el, renderer, button, click, control, change, rows };
}

describe('ObjectGeneratorPage', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('links to the image library in the app, and back home for a visitor in no campaign', () => {
    const { el } = render();
    const href = (selector: string) => el.querySelector(selector)?.getAttribute('href');
    expect(href('.hint a')).toBe('#/library');
    expect(href('app-page-header a[aria-label="Back to the home page"]')).toBe('#/');
  });

  it('offers the settings of each kind of object, some only where they apply', () => {
    const { el, click, control, change } = render();

    expect(el.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe(
      'Trees',
    );
    expect(control('type')).not.toBeNull();
    expect(control('scheme')).not.toBeNull();

    click('Ponds');
    expect(control('liquid')).not.toBeNull();
    expect(control('plants')).not.toBeNull();
    change('liquid', 'lava');
    expect(control('plants')).toBeNull();
    expect(control('bubbles')).not.toBeNull();

    click('Pools');
    expect(control('fountain')).not.toBeNull();
    expect(control('figure')).toBeNull();
    expect(control('coins')).not.toBeNull();
    change('fountain', 'statue');
    expect(control('figure')).not.toBeNull();
    change('water', 'dry');
    expect(control('coins')).toBeNull();
    change('shape', 'round');
    expect(control('height')).toBeNull();

    click('Buildings');
    expect(control('smoke')).not.toBeNull();
    change('view', 'inside');
    expect(control('smoke')).toBeNull();
    expect(control('snow')).toBeNull();

    click('Effects');
    expect(control('visionLimit')).not.toBeNull();
    expect(el.textContent).toContain('darkness: sees 0 squares in');
    change('effect', 'fog');
    expect(control('visionLimit')).toBeNull();
    expect(control('blocksVision')).not.toBeNull();
  });

  describe('locks and Randomize', () => {
    it('shows what is made above a line, and a lock beside every other setting, sliders too', () => {
      const { el, click } = render();
      expect(el.querySelector('hr.divider')).toBeNull();
      expect(el.querySelector('app-lock-toggle')).toBeNull();
      expect(
        [...el.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Randomize'),
      ).toBe(false);

      click('Furniture');
      const divider = el.querySelector('hr.divider')!;
      expect(divider).not.toBeNull();
      const above = divider.previousElementSibling!;
      expect([...above.querySelectorAll('[name]')].map((c) => c.getAttribute('name'))).toEqual([
        'shape',
        'width',
        'length',
        'lies',
      ]);
      expect(above.querySelector('app-lock-toggle')).toBeNull();
      const locks = [...el.querySelectorAll<HTMLButtonElement>('app-lock-toggle button')];
      const labels = locks.map((b) => b.getAttribute('aria-label'));
      expect(labels).toEqual(
        expect.arrayContaining([
          'Lock Color',
          'Lock Pattern',
          'Lock Fringe',
          'Lock Unevenness',
          'Lock Edges',
          'Lock Grain',
        ]),
      );
      expect(labels).not.toContain('Lock Width (squares)');
    });

    it('has the kind and type of furniture on a line of their own, above its shape and size', () => {
      const { el, click, change } = render();
      click('Furniture');
      const lines = () => {
        const all: (string | null)[][] = [];
        for (
          let line = el.querySelector('hr.divider')!.previousElementSibling;
          line;
          line = line.previousElementSibling
        ) {
          expect(line.className).toBe('settings');
          all.unshift([...line.querySelectorAll('[name]')].map((c) => c.getAttribute('name')));
        }
        return all;
      };
      expect(lines()).toEqual([['kind'], ['shape', 'width', 'length', 'lies']]);
      change('kind', 'chair');
      expect(lines()).toEqual([
        ['kind', 'chairType'],
        ['width', 'length'],
      ]);
      change('chairType', 'stool');
      expect(lines()).toEqual([
        ['kind', 'chairType'],
        ['shape', 'width', 'length'],
      ]);
      change('kind', 'table');
      expect(lines()).toEqual([['kind'], ['shape', 'tableWidth', 'tableDepth']]);
      change('kind', 'bed');
      expect(lines()).toEqual([
        ['kind', 'bedType'],
        ['width', 'length'],
      ]);
      // A label of the types' own, and the type picked before when its kind is picked again.
      expect(el.querySelector('[name="bedType"]')!.closest('label')!.textContent).toContain('Type');
      change('kind', 'chair');
      expect(el.querySelector<HTMLSelectElement>('[name="chairType"]')!.value).toBe('stool');
    });

    it('picks every open setting at random, keeping the locked ones and those above the line', () => {
      const { el, click, change, control, renderer, fixture } = render();
      click('Furniture');
      change('width', '2');
      const lockOf = (label: string) =>
        [...el.querySelectorAll<HTMLButtonElement>('app-lock-toggle button')].find(
          (b) => b.getAttribute('aria-label') === label,
        )!;
      lockOf('Lock Color').click();
      fixture.detectChanges();
      expect(lockOf('Lock Color').getAttribute('aria-pressed')).toBe('true');

      // The last of each choice, the top of each range.
      const random = vi.spyOn(Math, 'random').mockReturnValue(0.999);
      click('Randomize');
      random.mockRestore();
      const settings = (
        renderer.preview.mock.calls.at(-1) as unknown as [
          unknown,
          { settings: Record<string, unknown> },
        ]
      )[1].settings;
      expect(settings).toMatchObject({
        kind: 'carpet',
        shape: 'rectangle',
        width: 2,
        length: 5,
        color: 'red',
        pattern: 'both',
        patternColor: 'black',
        borderWidth: 0.3,
        unevenness: 1,
      });
      expect(control<HTMLSelectElement>('pattern')!.value).toBe('both');
    });

    it('shows furniture among five squares at least, zoomed in with the wheel and whole again with Fit', () => {
      const { fixture, el, click, renderer } = render();
      const frame = () =>
        (renderer.preview.mock.calls.at(-1) as unknown[])[2] as { squares: number };
      const fit = () =>
        el.querySelector<HTMLButtonElement>('button[aria-label="Fit the picture"]')!;
      const picture = () => el.querySelector('.picture canvas')!;
      const wheel = (deltaY: number) => {
        const event = new WheelEvent('wheel', { deltaY, clientX: 0, clientY: 0, cancelable: true });
        picture().dispatchEvent(event);
        fixture.detectChanges();
        return event.defaultPrevented;
      };
      click('Furniture');
      expect(frame().squares).toBeCloseTo(5 / 0.9, 9);
      expect(fit().disabled).toBe(true);
      // Fitted, turned down, it zooms out no further: the page scrolls on.
      expect(wheel(500)).toBe(false);

      expect(wheel(-100_000)).toBe(true);
      expect(frame().squares).toBeCloseTo(5 / 0.9 / 6, 9);
      expect(fit().disabled).toBe(false);
      fit().click();
      fixture.detectChanges();
      expect(frame().squares).toBeCloseTo(5 / 0.9, 9);
      expect(fit().disabled).toBe(true);

      // Another kind of object is shown whole.
      wheel(-500);
      click('Trees');
      expect(fit().disabled).toBe(true);
    });

    it('gives a size in squares to one decimal', () => {
      const { el, click, change } = render();
      click('Furniture');
      // A framed bed grows by its fur's fold-over, a fifteenth of a square on each side: 1.1333… × 2.1333….
      change('kind', 'bed');
      change('fur', true);
      const size = el.querySelector('.preview')?.textContent ?? '';
      expect(size).toMatch(/\d × \d/);
      expect(size).not.toMatch(/\d\.\d\d/);
    });

    it('remembers the locks', () => {
      const first = render();
      first.click('Furniture');
      [...first.el.querySelectorAll<HTMLButtonElement>('app-lock-toggle button')]
        .find((b) => b.getAttribute('aria-label') === 'Lock Pattern')!
        .click();
      TestBed.resetTestingModule();

      const again = render();
      const pattern = [
        ...again.el.querySelectorAll<HTMLButtonElement>('app-lock-toggle button'),
      ].find((b) => b.getAttribute('aria-label') === 'Lock Pattern')!;
      expect(pattern.getAttribute('aria-pressed')).toBe('true');
    });
  });

  it('uses the whole width of the window, with room under the pointer to the library', () => {
    const { el } = render();
    const main = el.querySelector('main')!;
    expect(getComputedStyle(main).getPropertyValue('--page-width').trim()).toBe('100vw');
    const readyMade = el.querySelector('p.ready-made')!;
    expect(readyMade.textContent).toContain('Looking for something ready-made?');
    // The spacing token, as the global styles define it (they are not loaded here).
    main.style.setProperty('--space-xl', '24px');
    expect(getComputedStyle(readyMade).marginBottom).toBe('24px');
  });

  describe('the divider between the generator and the set', () => {
    const KEY = 'rrpg.objectGenerator.setWidth';
    const divider = (el: HTMLElement) => el.querySelector<HTMLElement>('app-panel-resizer')!;
    const widthOf = (el: HTMLElement) =>
      el.querySelector<HTMLElement>('.set')!.style.getPropertyValue('--set-width');

    it('changes the width of the set, within bounds, and remembers it', () => {
      const { el, fixture } = render();
      expect(widthOf(el)).toBe('360px');
      expect(divider(el).getAttribute('aria-label')).toBe('Resize the set');
      expect(divider(el).getAttribute('aria-valuemin')).toBe('300');
      expect(divider(el).getAttribute('aria-valuemax')).toBe('560');
      const press = (key: string) => {
        divider(el).dispatchEvent(new KeyboardEvent('keydown', { key }));
        fixture.detectChanges();
      };
      // The set is on the right: the divider moved left makes it wider.
      press('ArrowLeft');
      expect(widthOf(el)).toBe('376px');
      press('End');
      expect(widthOf(el)).toBe('560px');
      TestBed.resetTestingModule();

      const again = render();
      expect(widthOf(again.el)).toBe('560px');
      divider(again.el).dispatchEvent(new MouseEvent('dblclick'));
      again.fixture.detectChanges();
      expect(widthOf(again.el)).toBe('360px');
      // Kept apart from what is being made.
      expect(localStorage.getItem(KEY)).toBe('360');
      expect(localStorage.getItem('rrpg.objectGenerator') ?? '').not.toContain('idth":360');
    });

    it.each([
      ['5000', SET_WIDTH.max],
      ['10', SET_WIDTH.min],
      ['"wide"', SET_WIDTH.default],
      ['null', SET_WIDTH.default],
      ['{', SET_WIDTH.default],
    ])('starts at a usable width when %s is remembered', (stored, width) => {
      localStorage.setItem(KEY, stored);
      expect(widthOf(render().el)).toBe(`${width}px`);
    });
  });

  it('keeps the settings apart from the object they make, to stand beside each other', () => {
    const { el, click, control } = render();
    const within = (part: string, child: Element | null) => child?.closest(part) !== null;
    expect(within('.controls', control('scheme'))).toBe(true);
    expect(within('.result', control('detail'))).toBe(true);
    expect(within('.result', el.querySelector('.picture app-object-preview'))).toBe(true);
    for (const label of ['New design', 'Add to the set']) {
      const button = [...el.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label,
      )!;
      expect(within('.result', button), label).toBe(true);
    }
    expect(el.querySelector('#object-panel')!.classList).not.toContain('designing');
    // jsdom has no canvas to draw the plan on (and says so on the console when asked for one).
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    click('Buildings');
    click('Design the building');
    expect(within('.controls', el.querySelector('app-building-designer'))).toBe(true);
    // The plan is given more of the room.
    expect(el.querySelector('#object-panel')!.classList).toContain('designing');
  });

  describe('the About dialog', () => {
    it('credits the projects the objects are ported from, with their licenses and repositories', () => {
      const { el, click, fixture } = render();
      expect(el.querySelector('[role=dialog]')).toBeNull();
      click('About');
      const dialog = el.querySelector('[role=dialog]')!;
      expect(dialog.querySelector('h2')?.textContent).toBe('About the object generator');
      const names = [...dialog.querySelectorAll('tbody th a')].map((a) => a.textContent?.trim());
      expect(names).toEqual(['EZ-Tree', 'gl-rock', 'Material Maker']);
      const sources = [...dialog.querySelectorAll<HTMLAnchorElement>('a.source')];
      expect(sources.map((a) => a.textContent?.trim())).toEqual([
        'https://github.com/dgreenheck/ez-tree',
        'https://github.com/Erkaman/gl-rock',
        'https://github.com/RodZill4/material-maker',
      ]);
      expect(sources.every((a) => a.target === '_blank' && a.rel === 'noopener')).toBe(true);
      expect(dialog.textContent).toContain('MIT, © 2024 Daniel Greenheck');
      // A table: each row its name, its use, and its repository over its license.
      const headings = [...dialog.querySelectorAll('thead th')].map((th) => th.textContent?.trim());
      expect(headings).toEqual(['Project', 'Used for', 'Source and license']);
      const cells = [...dialog.querySelector('tbody tr')!.children];
      expect(cells.map((c) => c.tagName)).toEqual(['TH', 'TD', 'TD']);
      expect(cells[1].textContent).toContain('How the trees grow');
      expect([...cells[2].children].map((c) => c.className)).toEqual(['source', 'licence']);
      expect(dialog.textContent).toContain('MIT, Eric Arnebäck');
      expect(dialog.textContent).toContain('© 2013 Inigo Quilez');
      expect(dialog.querySelector('a[href="#/about"]')).not.toBeNull();

      click('Close');
      expect(el.querySelector('[role=dialog]')).toBeNull();
      click('About');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(el.querySelector('[role=dialog]')).toBeNull();
    });
  });

  describe('the EZ-Tree tab', () => {
    it("shows EZ-Tree's settings in groups folded away, those of the levels the tree has", () => {
      const { el, click, control, change } = render();
      click('EZ-Tree');
      const groups = [...el.querySelectorAll<HTMLDetailsElement>('details.group')];
      expect(groups.map((g) => g.querySelector('summary')?.textContent?.trim())).toEqual([
        'Branches',
        'Angle',
        'Children',
        'Gnarliness',
        'Length',
        'Radius',
        'Sections',
        'Start',
        'Taper',
        'Twist',
        'Leaves',
      ]);
      expect(groups.every((g) => !g.open)).toBe(true);
      // The fields of no group come first, outside the groups.
      expect(control('preset')?.closest('details')).toBeNull();
      expect(
        control('length3')?.closest('details')?.querySelector('summary')?.textContent,
      ).toContain('Length');
      // A group stays open while the settings change.
      groups[4].open = true;
      change('levels', '1');
      expect(control('length3')).toBeNull();
      expect(control('length1')).not.toBeNull();
      expect(el.querySelectorAll<HTMLDetailsElement>('details.group')[4].open).toBe(true);
    });

    it("sets all of a preset's values when one is picked, and keeps a value changed after", () => {
      const { click, control, change, renderer } = render();
      click('EZ-Tree');
      change('length0', '30');
      expect(control<HTMLInputElement>('length0')!.value).toBe('30');
      change('preset', 'pineLarge');
      expect(control<HTMLInputElement>('length0')!.value).toBe('65.25');
      expect(control<HTMLSelectElement>('type')!.value).toBe('evergreen');
      expect(control<HTMLSelectElement>('leafType')!.value).toBe('pine');
      expect(control('length2')).toBeNull();
      change('children0', '40');
      expect(control<HTMLInputElement>('children0')!.value).toBe('40');
      expect(control<HTMLSelectElement>('preset')!.value).toBe('pineLarge');
      const previewed = renderer.preview.mock.calls.at(-1) as unknown as [
        unknown,
        { generator: string; settings: Record<string, unknown> },
      ];
      expect(previewed[1].generator).toBe('ezTree');
      expect(previewed[1].settings).toMatchObject({
        preset: 'pineLarge',
        children0: 40,
        length0: 65.25,
      });
    });

    it('picks the colors of the leaves and bark with the color picker when the colors are your own', () => {
      const { fixture, el, click, control, change, renderer } = render();
      click('EZ-Tree');
      expect(control('leafColor')).toBeNull();
      change('scheme', 'custom');
      const leaves = control<HTMLButtonElement>('leafColor')!;
      expect(leaves.matches('app-color-picker button.trigger')).toBe(true);
      expect(leaves.dataset['color']).toBe('#4a7a32');
      pickColor(fixture, leaves, '#aa3322');
      expect(control<HTMLButtonElement>('leafColor')!.dataset['color']).toBe('#aa3322');
      expect(control('barkColor')!.matches('app-color-picker button.trigger')).toBe(true);
      // No color is picked with the browser's own picker.
      expect(el.querySelector('input[type=color]')).toBeNull();
      const previewed = renderer.preview.mock.calls.at(-1) as unknown as [
        unknown,
        { settings: Record<string, unknown> },
      ];
      expect(previewed[1].settings['leafColor']).toBe('#aa3322');
    });
  });

  describe('tabs', () => {
    const tabs = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('[role=tab]')];
    const tab = (el: HTMLElement, label: string) =>
      tabs(el).find((t) => t.textContent?.trim() === label)!;
    const selected = (el: HTMLElement) =>
      el.querySelector('[role=tab][aria-selected=true]')?.textContent?.trim();

    it('are a tab list over the settings of the chosen kind, reached with Tab on that one only', () => {
      const { el } = render();
      expect(el.querySelector('[role=tablist]')?.getAttribute('aria-label')).toBe('Kind of object');
      const panel = el.querySelector('[role=tabpanel]')!;
      expect(panel.getAttribute('aria-labelledby')).toBe(tab(el, 'Trees').id);
      expect(tabs(el).every((t) => t.getAttribute('aria-controls') === panel.id)).toBe(true);
      expect(tabs(el).map((t) => t.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1]);
      expect(panel.querySelector('[name="type"]')).not.toBeNull();
    });

    it('move with the arrow keys, round from the last to the first, and to the ends with Home and End', () => {
      const { fixture, el, control } = render();
      const press = (key: string) => {
        (document.activeElement as HTMLElement).dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
        fixture.detectChanges();
      };
      tab(el, 'Trees').focus();

      press('ArrowRight');
      expect(selected(el)).toBe('EZ-Tree');
      press('ArrowRight');
      expect(selected(el)).toBe('Stones');
      press('ArrowRight');
      expect(selected(el)).toBe('Ponds');
      expect(document.activeElement).toBe(tab(el, 'Ponds'));
      expect(tab(el, 'Ponds').tabIndex).toBe(0);
      expect(tab(el, 'Trees').tabIndex).toBe(-1);
      expect(control('liquid')).not.toBeNull();

      press('End');
      expect(selected(el)).toBe('Misc');
      press('ArrowRight');
      expect(selected(el)).toBe('Trees');
      press('ArrowLeft');
      expect(selected(el)).toBe('Misc');
      press('Home');
      expect(selected(el)).toBe('Trees');
      expect(document.activeElement).toBe(tab(el, 'Trees'));

      press('a');
      expect(selected(el)).toBe('Trees');
    });

    it('remember the kind chosen with the keys', () => {
      const first = render();
      tab(first.el, 'Trees').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
      );
      first.fixture.detectChanges();
      TestBed.resetTestingModule();

      expect(selected(render().el)).toBe('Misc');
    });
  });

  it('collects objects in a set, each a new design, to rename and remove', () => {
    const { el, click, change, rows, fixture } = render();
    change('size', '4.5');
    expect(el.querySelector('.preview')?.textContent).toContain('4.5 squares across');

    click('Add to the set');
    click('Add to the set');

    expect(rows()).toHaveLength(2);
    expect(el.textContent).toContain('The set (2)');
    const items = (
      fixture.componentInstance as unknown as { items: () => { seed: number }[] }
    ).items();
    expect(items[0].seed).not.toBe(items[1].seed);

    const name = rows()[0].querySelector('input') as HTMLInputElement;
    name.value = 'Old oak';
    name.dispatchEvent(new Event('change'));
    (rows()[1].querySelector('button[aria-label^="Remove"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(rows()).toHaveLength(1);
    expect((rows()[0].querySelector('input') as HTMLInputElement).value).toBe('Old oak');
  });

  it('downloads the set as a zip of objects.json and the pictures, named as asked', async () => {
    const { click, change, renderer, fixture } = render();
    let saved: Blob | null = null;
    let fileName = '';
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      saved = blob as Blob;
      return 'blob:x';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      fileName = this.download;
    });
    click('Add to the set');
    click('Effects');
    click('Add to the set');
    change('fileName', 'Dark wood');

    click('Download zip');
    await fixture.whenStable();
    await vi.waitFor(() => expect(saved).not.toBeNull());

    expect(fileName).toBe('Dark wood.objects.zip');
    // The tree's trunk beneath the tokens and its crown over them; the darkness has no picture.
    expect(renderer.png).toHaveBeenCalledTimes(2);
    const files = unzip(new Uint8Array(await saved!.arrayBuffer()));
    expect([...files.keys()]).toEqual([
      'objects.json',
      'images/Tree.png',
      'images/Tree overhead.png',
    ]);
    const json = JSON.parse(new TextDecoder().decode(files.get('objects.json')));
    expect(json.objects.map((o: { name: string }) => o.name)).toEqual(['Tree', 'Darkness']);
  });

  it('remembers the settings and the set in this browser', () => {
    const first = render();
    first.click('Ponds');
    first.change('liquid', 'acid');
    first.click('Add to the set');
    TestBed.resetTestingModule();

    const again = render();

    expect(again.el.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe(
      'Ponds',
    );
    expect(again.control<HTMLSelectElement>('liquid')?.value).toBe('acid');
    expect(again.rows()).toHaveLength(1);
    expect((again.rows()[0].querySelector('input') as HTMLInputElement).value).toBe('Acid pool');
  });

  describe('level of detail', () => {
    const items = (fixture: { componentInstance: unknown }) =>
      (
        fixture.componentInstance as { items: () => { settings: Record<string, unknown> }[] }
      ).items();

    it('offers the levels beside the preview, the most detailed by default, and hides them for one-level generators', () => {
      const { el, control, click } = render();
      const detail = control<HTMLInputElement>('detail')!;
      expect(detail.type).toBe('range');
      expect(detail.closest('.preview')).not.toBeNull();
      expect(detail.max).toBe('3');
      expect(detail.value).toBe('3');
      expect(detail.disabled).toBe(false);
      expect(el.querySelector('app-detail-slider')?.textContent).toContain('Lifelike');

      click('Ponds');
      // Ponds have two levels: the most detailed of them is shown.
      expect(control<HTMLInputElement>('detail')!.disabled).toBe(false);
      expect(control<HTMLInputElement>('detail')!.max).toBe('2');
      expect(control<HTMLInputElement>('detail')!.value).toBe('2');
      click('Pools');
      expect(control<HTMLInputElement>('detail')).toBeNull();
      expect(el.querySelector('app-detail-slider')).toBeNull();
      click('Trees');
      expect(control<HTMLInputElement>('detail')).not.toBeNull();
    });

    it('draws and adds trees at the chosen level, and leaves generators without levels alone', () => {
      const { change, click, renderer, fixture } = render();
      change('detail', '1');
      const previewed = renderer.preview.mock.calls.at(-1) as unknown as [
        unknown,
        { settings: Record<string, unknown> },
      ];
      expect(previewed[1].settings['detail']).toBe(1);
      click('Add to the set');
      click('Ponds');
      click('Add to the set');
      click('Pools');
      click('Add to the set');

      expect(items(fixture)[0].settings['detail']).toBe(1);
      expect(items(fixture)[1].settings['detail']).toBe(1);
      expect(items(fixture)[2].settings['detail']).toBeUndefined();
    });

    it("remembers the level, and takes an opened object's level", () => {
      const first = render();
      first.change('detail', '1');
      first.click('Add to the set');
      TestBed.resetTestingModule();

      const again = render();
      expect(again.control<HTMLInputElement>('detail')!.value).toBe('1');
      again.change('detail', '2');
      (again.rows()[0].querySelector('button[aria-label^="Open"]') as HTMLButtonElement).click();
      again.fixture.detectChanges();
      expect(again.control<HTMLInputElement>('detail')!.value).toBe('1');
    });
  });

  describe('sliders of a generator', () => {
    it("shows the tables' messiness beside the preview, sliding freely from neat to messy", () => {
      const { el, control, click, change } = render();
      expect(control('tableMessiness')).toBeNull();
      click('Furniture');
      expect(control('tableMessiness')).toBeNull();
      change('kind', 'table');
      const mess = control<HTMLInputElement>('tableMessiness')!;
      expect(mess.type).toBe('range');
      expect(mess.closest('.preview')).not.toBeNull();
      expect(mess.closest('.settings')).toBeNull();
      expect(mess.min).toBe('0');
      expect(mess.max).toBe('1');
      expect(mess.step).toBe('any');
      expect(mess.value).toBe('0.5');
      const ends = [...el.querySelectorAll('app-upright-slider .end')].map((e) =>
        e.textContent?.trim(),
      );
      expect(ends).toEqual(['Messy', 'Neat']);
    });

    it('draws and adds tables at the messiness chosen, and remembers it', () => {
      const first = render();
      first.click('Furniture');
      first.change('kind', 'table');
      first.change('tableMessiness', '0.83');
      const previewed = first.renderer.preview.mock.calls.at(-1) as unknown as [
        unknown,
        { settings: Record<string, unknown> },
      ];
      expect(previewed[1].settings['tableMessiness']).toBe(0.83);
      first.click('Add to the set');
      const item = (
        first.fixture.componentInstance as unknown as {
          items: () => { settings: Record<string, unknown> }[];
        }
      ).items()[0];
      expect(item.settings['tableMessiness']).toBe(0.83);
      TestBed.resetTestingModule();

      const again = render();
      again.click('Furniture');
      expect(again.control<HTMLInputElement>('tableMessiness')!.value).toBe('0.83');
    });
  });

  it('opens with what is usable of broken saved data, rather than failing', () => {
    localStorage.setItem(
      'rrpg.objectGenerator',
      JSON.stringify({
        generator: 'nonsense',
        settings: 'not an object',
        items: [
          { id: '1', generator: 'tree', settings: { type: 'pine' }, seed: 3, name: 'Pine' },
          { id: '2', generator: 'tree', seed: 3, name: 'No settings' },
          { id: '3', generator: 'unknown', settings: {}, seed: 3, name: 'Unknown kind' },
          { id: '4', generator: 'tree', settings: {}, seed: 'x', name: 'Bad seed' },
          null,
        ],
      }),
    );

    const { el, rows } = render();

    expect(el.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe(
      'Trees',
    );
    expect(rows()).toHaveLength(1);
    expect((rows()[0].querySelector('input') as HTMLInputElement).value).toBe('Pine');
  });

  it('opens what was saved before pools were renamed ponds as ponds', () => {
    localStorage.setItem(
      'rrpg.objectGenerator',
      JSON.stringify({
        generator: 'pool',
        settings: { pool: { liquid: 'lava' }, tree: { type: 'pine' } },
        items: [
          { id: '1', generator: 'pool', settings: { liquid: 'lava' }, seed: 3, name: 'Lava pool' },
        ],
        fileName: 'Old',
      }),
    );

    const { el, control, rows } = render();

    expect(el.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe(
      'Ponds',
    );
    expect(control<HTMLSelectElement>('liquid')?.value).toBe('lava');
    expect((rows()[0].querySelector('input') as HTMLInputElement).value).toBe('Lava pool');
  });

  describe('what was saved when tables had a tab, and every piece of furniture was a kind', () => {
    const table = { shape: 'round', width: 4, messiness: 0.9, wood: 'pine' };
    const old = (generator: string, settings: unknown) =>
      ({
        generator,
        settings,
        items: [
          { id: '1', generator: 'table', settings: table, seed: 3, name: 'Round table' },
          {
            id: '2',
            generator: 'furniture',
            settings: { kind: 'throne' },
            seed: 3,
            name: 'Throne',
          },
          null,
        ],
      }) as unknown as Partial<Saved>;

    it('opens as furniture, the chosen table as it was', () => {
      localStorage.setItem(
        'rrpg.objectGenerator',
        JSON.stringify(old('table', { table, furniture: { kind: 'bunk', color: 'blue' } })),
      );
      const { el, control, rows, change, fixture } = render();
      const tabs = [...el.querySelectorAll('[role="tab"]')].map((t) => t.textContent?.trim());
      expect(tabs).toContain('Furniture');
      expect(tabs).not.toContain('Tables');
      expect(el.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe(
        'Furniture',
      );
      const value = (name: string) => control<HTMLSelectElement>(name)?.value;
      expect(value('kind')).toBe('table');
      expect(value('shape')).toBe('round');
      expect(value('tableWidth')).toBe('4');
      expect(value('wood')).toBe('pine');
      expect(value('tableMessiness')).toBe('0.9');
      change('kind', 'bed');
      expect(value('bedType')).toBe('bunk');
      expect(value('color')).toBe('blue');

      expect(rows().map((r) => r.querySelector('input')!.value)).toEqual(['Round table', 'Throne']);
      expect(rows()[0].textContent).toContain('4 squares across');
      rows()[1].querySelector<HTMLButtonElement>('.thumb')!.click();
      fixture.detectChanges();
      expect([value('kind'), value('chairType')]).toEqual(['chair', 'throne']);
    });

    it('keeps the piece of furniture that was being made, with the settings of the tables', () => {
      const { settings, generator, items } = migrated(
        old('furniture', { table, furniture: { kind: 'throne', shape: 'rectangle' } }),
      );
      expect(generator).toBe('furniture');
      expect(settings).toEqual({
        furniture: {
          kind: 'chair',
          chairType: 'throne',
          shape: 'rectangle',
          tableWidth: 4,
          tableMessiness: 0.9,
          wood: 'pine',
        },
      });
      expect(items!.slice(0, 2).map((i) => i.settings)).toEqual([
        { kind: 'table', shape: 'round', tableWidth: 4, tableMessiness: 0.9, wood: 'pine' },
        { kind: 'chair', chairType: 'throne' },
      ]);
    });

    it('opens on a table when the Tables tab was chosen with nothing changed on it', () => {
      for (const settings of [undefined, {}, { tree: { type: 'pine' } }, 'not an object']) {
        expect(migrated(old('table', settings)).settings?.furniture).toEqual({ kind: 'table' });
      }
    });

    it('changes only once', () => {
      for (const generator of ['table', 'furniture', 'tree']) {
        const once = migrated(old(generator, { table, furniture: { kind: 'stool' } }));
        expect(migrated(once)).toEqual(once);
      }
    });
  });

  it('picks a stair shape from a menu of pictures, offering up and down only for the spirals', () => {
    const { fixture, el, click, control } = render();
    click('Stairs');
    const trigger = el.querySelector('.icon-select .menu-trigger') as HTMLButtonElement;
    expect(trigger.textContent?.trim()).toBe('Straight');
    const items = () => [...el.querySelectorAll<HTMLButtonElement>('.icon-select [role=menuitem]')];
    expect(items().map((b) => b.textContent?.trim())).toEqual([
      'Straight',
      'Quarter turn',
      'L-turn',
      'Spiral',
    ]);
    // Each with its picture, the one chosen marked.
    expect(items().every((b) => b.querySelector('svg'))).toBe(true);
    expect(items()[0].getAttribute('aria-current')).toBe('true');
    const ways = () =>
      [...(control<HTMLSelectElement>('going')?.options ?? [])].map((o) => o.value);
    expect(ways()).toEqual(['down', 'up']);
    expect(control('hand')).toBeNull();

    items()[3].click();
    fixture.detectChanges();
    expect(trigger.textContent?.trim()).toBe('Spiral');
    expect(items()[3].getAttribute('aria-current')).toBe('true');
    expect(ways()).toEqual(['down', 'up', 'upDown']);
    expect(control('hand')).not.toBeNull();
    expect(control('diameter')).not.toBeNull();
    expect(control('pillar')).not.toBeNull();
    expect(control('openFrom')).not.toBeNull();
    expect(control('openTo')).not.toBeNull();
    expect(control('length')).toBeNull();
  });

  it('keeps each tag of stairs going up and down beside where it is written, on a line of its own', () => {
    const { fixture, el, click, control, change } = render();
    click('Stairs');
    (el.querySelector('.icon-select .menu-trigger') as HTMLButtonElement).click();
    fixture.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('.icon-select [role=menuitem]')]
      .find((b) => b.textContent?.trim() === 'Spiral')!
      .click();
    fixture.detectChanges();
    change('going', 'upDown');
    expect(control('tag')).toBeNull();
    for (const [key, value] of [
      ['upTag', 'A'],
      ['downTag', 'B'],
    ]) {
      const input = control<HTMLInputElement>(key)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    }
    for (const key of ['upTag', 'downTag']) {
      const line = control(key)!.closest('.new-line')!;
      expect(line).not.toBeNull();
      expect(line.nextElementSibling!.contains(control(`${key}At`))).toBe(true);
    }
  });

  it('says a flight of stairs with walls brings them to the map', () => {
    const { click, change, rows } = render();
    click('Stairs');
    change('walls', true);
    click('Add to the set');
    expect(rows()[0].textContent).toContain('with its walls on the map');
    expect(rows()[0].textContent).not.toContain('door');
  });

  it('makes odds and ends on the Misc tab, each kind with its settings', () => {
    const { click, control, change, rows } = render();
    click('Misc');
    expect(control('barrelState')).not.toBeNull();
    expect(control('hoops')).not.toBeNull();

    change('kind', 'chest');
    expect(control('hoops')).toBeNull();
    expect(control('contents')).toBeNull();
    change('chestState', 'open');
    expect(control('contents')).not.toBeNull();

    change('kind', 'firewood');
    expect(control('rows')).not.toBeNull();
    change('form', 'pile');
    expect(control('rows')).toBeNull();
    expect(control('pileSize')).not.toBeNull();

    change('kind', 'sack');
    expect(control('sackColor')).not.toBeNull();
    click('Add to the set');
    expect((rows()[0].querySelector('input') as HTMLInputElement).value).toBe('Sacks');
  });

  it('shows the settings of a rock pattern unless the rock is plain', () => {
    const { click, control, change } = render();
    click('Stones');
    expect(control('patternColor')).not.toBeNull();
    change('pattern', 'plain');
    expect(control('patternColor')).toBeNull();
    expect(control('patternScale')).toBeNull();
    expect(control('patternStrength')).toBeNull();
    expect(control('gloss')).not.toBeNull();
    change('rockType', 'obsidian');
    expect(control<HTMLSelectElement>('pattern')?.value).toBe('facets');
    expect(control('patternColor')).not.toBeNull();
  });

  it.each([
    ['its own', '#bfbab1', 'veins'],
    ['changed', '#123456', 'plain'],
  ])('opens stones saved before there were patterns, the texture %s', (_, aColor, pattern) => {
    const marble = {
      rockType: 'marble',
      aColor,
      bColor: '#dedad2',
      cColor: '#f3f1ec',
      colorStrength: 1,
      cracksStrength: 0.15,
    };
    localStorage.setItem(
      'rrpg.objectGenerator',
      JSON.stringify({
        generator: 'stone',
        settings: { stone: marble },
        items: [{ id: '1', generator: 'stone', settings: marble, seed: 3, name: 'Old' }],
      }),
    );

    const { fixture, control } = render();

    expect(control<HTMLSelectElement>('pattern')?.value).toBe(pattern);
    // What is in the set already is left as it was made.
    const page = fixture.componentInstance as unknown as {
      items: () => { settings: Record<string, unknown> }[];
    };
    expect(page.items()[0].settings).toEqual(marble);
  });

  describe('the building designer', () => {
    const settingsOf = (fixture: { componentInstance: unknown }) =>
      (fixture.componentInstance as { settings: () => Record<string, unknown> }).settings();

    it('starts from the house shown, hides its width and depth, and keeps the design through a reload', () => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
      const first = render();
      first.click('Buildings');
      expect(first.el.querySelector('app-building-designer')).toBeNull();
      expect(first.control('width')).not.toBeNull();

      first.click('Design the building');

      expect(first.el.querySelector('app-building-designer')).not.toBeNull();
      expect(first.control('width')).toBeNull();
      expect(first.control('height')).toBeNull();
      // Seen from inside, where the rooms show.
      expect(first.control<HTMLSelectElement>('view')?.value).toBe('inside');
      expect(first.el.querySelector('.picture .hint')?.textContent).toContain(
        '4 × 3 squares, 1 room',
      );
      const design = settingsOf(first.fixture)['design'];
      expect(typeof design).toBe('string');
      TestBed.resetTestingModule();

      const again = render();
      expect(again.el.querySelector('app-building-designer')).not.toBeNull();
      expect(settingsOf(again.fixture)['design']).toBe(design);
    });

    it('has the view shown above the picture, which follows the plan', () => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
      const { fixture, el, click, control, change, renderer } = render();
      const frame = () => (renderer.preview.mock.calls.at(-1) as unknown[])[2];
      click('Buildings');
      const aboveThePicture = () => {
        const shown = control('view')!.closest('.shown')!;
        expect(shown.parentElement!.classList).toContain('result');
        expect(shown.nextElementSibling!.classList).toContain('preview');
      };
      aboveThePicture();
      // A generated house of 4 by 3 squares, fitted; layered, with room beside it for the sample PC.
      const fitted = fittedFrame({ width: 4, height: 3 }, undefined);
      expect(frame()).toEqual(fitted);
      expect(control('padding')).toBeNull();
      change('view', 'layered');
      expect(control('padding')!.closest('.controls')).not.toBeNull();
      // With its padding of a square, 6 by 5.
      expect(frame()).toEqual({ squares: 9, left: -1.5, top: -2, x: 3, y: 2.5 });

      click('Design the building');
      aboveThePicture();
      expect(frame()).toEqual({ squares: 16, left: 0, top: 0, x: 8, y: 7.5 });
      // Zoomed in round its corner, the plan has the picture zoomed in too.
      const canvas = el.querySelector('app-building-designer canvas')!;
      canvas.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -100_000, clientX: 0, clientY: 0, cancelable: true }),
      );
      fixture.detectChanges();
      // As far as the plan zooms, six times: 16 squares across become 16 / 6.
      expect(frame()).toMatchObject({ x: 8, y: 7.5 });
      expect((frame() as { squares: number }).squares).toBeCloseTo(16 / 6);

      // Back to a generated house, and to a design: the whole plan again.
      click('Back to a generated house');
      (el.querySelector('[role=dialog] button.danger') as HTMLButtonElement).click();
      fixture.detectChanges();
      change('view', 'roof');
      expect(frame()).toEqual(fitted);
      click('Design the building');
      expect(frame()).toMatchObject({ squares: 16 });

      // Zoomed in on the picture, the plan is zoomed in with it; Fit under the picture fits both.
      const planFit = () =>
        el.querySelector<HTMLButtonElement>('app-building-designer [aria-label="Fit the plan"]')!;
      expect(planFit().disabled).toBe(true);
      el.querySelector('.picture canvas')!.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -100_000, clientX: 0, clientY: 0, cancelable: true }),
      );
      fixture.detectChanges();
      expect((frame() as { squares: number }).squares).toBeCloseTo(16 / 6);
      expect(planFit().disabled).toBe(false);
      el.querySelector<HTMLButtonElement>('[aria-label="Fit the picture"]')!.click();
      fixture.detectChanges();
      expect(frame()).toMatchObject({ squares: 16, left: 0, top: 0 });
      expect(planFit().disabled).toBe(true);
    });

    it('says what the view shown is for, and has a sample PC to try a layered object with', () => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
      const { fixture, el, click, change, renderer } = render();
      const about = () => el.querySelector('.about-shown')?.textContent?.trim();
      const token = () => (renderer.preview.mock.calls.at(-1) as unknown[])[3];
      const hinted = () => el.querySelector('.caption')!.textContent!.includes('Drag the PC');
      expect(about()).toBeUndefined();

      click('Buildings');
      expect(about()).toBe('Buildings nobody enters, such as the background of a town.');
      expect(el.querySelector('.about-shown')!.getAttribute('aria-live')).toBe('polite');
      // A roof alone, or the inside alone: nothing over the tokens, so no PC.
      expect(token()).toBeNull();
      expect(hinted()).toBe(false);
      change('view', 'inside');
      expect(about()).toBe('The indoor map itself, or a house whose inside should always show.');
      expect(token()).toBeNull();
      change('view', 'layered');
      expect(about()).toContain('Buildings the PCs can walk into during play.');
      expect(about()).toContain('it fades only over tokens that viewer can see.');
      // Beside the house (with its padding of a square), wherever its side is.
      expect(token()).toEqual({ x: 3.75, y: 0 });
      expect(hinted()).toBe(true);

      // Moved, it stays where it was put, also in a design.
      el.querySelector('.picture canvas')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true }),
      );
      fixture.detectChanges();
      expect(token()).toEqual({ x: 3.5, y: 0 });
      click('Design the building');
      expect(token()).toEqual({ x: 3.5, y: 0 });

      // A tree over the tokens is layered too: the PC starts beside it anew.
      click('Trees');
      expect(token()).toEqual({ x: 1.5 + 0.75, y: 0 });
      expect(hinted()).toBe(true);
      change('overhead', false);
      expect(token()).toBeNull();
      click('Ponds');
      expect(token()).toBeNull();
      expect(hinted()).toBe(false);
    });

    it('keeps the design for a new design and in the set, and drops it on request', () => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
      const { fixture, el, click, rows } = render();
      click('Buildings');
      click('Design the building');
      const design = settingsOf(fixture)['design'];

      click('New design');
      expect(settingsOf(fixture)['design']).toBe(design);
      click('Add to the set');
      expect(rows()).toHaveLength(1);
      const items = (
        fixture.componentInstance as unknown as {
          items: () => { settings: Record<string, unknown> }[];
        }
      ).items();
      expect(items[0].settings['design']).toBe(design);

      click('Back to a generated house');
      const dialog = el.querySelector('[role=dialog]')!;
      (dialog.querySelector('button.danger') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(settingsOf(fixture)['design']).toBe('');
      expect(el.querySelector('app-building-designer')).toBeNull();
    });
  });
});

describe('ObjectGeneratorPage feedback', () => {
  it('has the link to the feedback page in a new tab, so what is being made stays', () => {
    const { el } = render();
    const link = el.querySelector<HTMLAnchorElement>('app-page-header app-feedback-link a')!;
    expect([link.getAttribute('href'), link.target]).toEqual(['#/feedback', '_blank']);
  });
});
