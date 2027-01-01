import { HttpErrorResponse } from '@angular/common/http';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withHashLocation } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { BackgroundSettings } from '../backgrounds/background-renderer';
import { BackgroundRendering } from '../backgrounds/background-rendering';
import { BackgroundDesign, designOf, Feature, newFeature } from '../backgrounds/design';
import { BackgroundDesigns, StoredBackgroundDesign } from '../core/background-designs.service';
import { pictureOfMap, PictureUploads } from '../uploads/picture-uploads.service';
import { MapCommands } from '../core/commands/map-commands';
import { MapState } from '../core/models';
import { setTabParticipant } from '../core/tab-login';
import { BackgroundGeneratorPage, DRAFT_KEY } from './background-generator-page';

const S = 70;

/** A map of {@code columns} by {@code rows} squares. */
const mapOf = (
  id: string,
  name: string,
  columns = 30,
  rows = 20,
  mapImageId: string | null = null,
) =>
  ({ id, name, worldWidth: columns * S, worldHeight: rows * S, mapImageId }) as unknown as MapState;

/**
 * The page as a GM, a player or a visitor in no campaign ({@code null}) sees it, opened from a map ({@code mapId}) or
 * on its own; {@code loaded} false while the board loads.
 */
function render(
  role: 'GM' | 'PLAYER' | null,
  mapId?: string,
  loaded = true,
  stored: StoredBackgroundDesign | null = null,
) {
  const maps = signal<MapState[] | null>(
    loaded ? [mapOf('m1', 'Forest', 24, 16), mapOf('m2', 'Cave', 10, 10, 'img-0')] : null,
  );
  const store = {
    me: signal(role && { role, sessionId: 's1' }),
    isGm: signal(role === 'GM'),
    board: computed(() => (maps() ? { maps: maps()! } : null)),
    restore: vi.fn(async () => true),
  };
  const file = new File(['webp'], 'grass-7.webp', { type: 'image/webp' });
  const rendering = {
    region: vi.fn(async () => true),
    generate: vi.fn(async (_settings: BackgroundSettings, onProgress: (done: number) => void) => {
      onProgress(0.5);
      return file;
    }),
  };
  const mapCommands = {
    setMapImage: vi.fn(
      async (
        _file: File,
        _mapId?: string,
        _undoId?: string,
        stillWanted = () => true,
      ): Promise<string | null> => (stillWanted() ? 'img-1' : null),
    ),
  };
  const designs = {
    load: vi.fn(async (_mapId: string) => stored),
    save: vi.fn(
      async (_mapId: string, _design: BackgroundDesign, _imageId: string | null) => undefined,
    ),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([], withHashLocation()),
      ...provideBoardStore(store),
      { provide: BackgroundRendering, useValue: rendering },
      { provide: MapCommands, useValue: mapCommands },
      { provide: BackgroundDesigns, useValue: designs },
    ],
  });
  const fixture = TestBed.createComponent(BackgroundGeneratorPage);
  if (mapId) {
    fixture.componentRef.setInput('map', mapId);
  }
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
  const click = (text: string) => {
    button(text)!.click();
    fixture.detectChanges();
  };
  const control = <T extends HTMLElement>(label: string) =>
    el.querySelector<T>(`[aria-label="${label}"]`)!;
  const change = (label: string, value: string, event = 'change') => {
    const input = control<HTMLInputElement | HTMLSelectElement>(label);
    input.value = value;
    input.dispatchEvent(new Event(event));
    fixture.detectChanges();
  };
  const settings = () => fixture.componentInstance.base();
  const design = () => fixture.componentInstance.design();
  const hint = () =>
    [...el.querySelectorAll('.side .hint')].map((p) => p.textContent?.trim()).join(' | ');
  const problem = () => el.querySelector('[role="alert"]')?.textContent?.trim();
  /** Waits until the page is done generating. */
  const settled = async () => {
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.textContent).not.toContain('Generating...');
    });
  };
  return {
    fixture,
    el,
    store,
    rendering,
    mapCommands,
    designs,
    file,
    maps,
    button,
    click,
    control,
    change,
    settings,
    design,
    hint,
    problem,
    settled,
  };
}

describe('BackgroundGeneratorPage', () => {
  beforeEach(() => {
    localStorage.clear();
    // jsdom has no canvas: the editor then renders nothing, without jsdom's warning.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setTabParticipant(null);
    localStorage.clear();
  });

  it('takes the settings from its controls, the size capped at 80 squares a side', () => {
    const { change, settings, control } = render(null);
    expect(control<HTMLInputElement>('Patch amount').disabled).toBe(true);
    change('Material', 'flagstones');
    change('Patch material', 'grass');
    change('Patch amount', '60', 'input');
    change('Background width in squares', '200');
    change('Background height in squares', '0');
    expect(settings()).toMatchObject({
      material: 'flagstones',
      patch: 'grass',
      patchAmount: 0.6,
      widthSquares: 80,
      heightSquares: 1,
    });
    change('Patch material', '');
    expect(settings().patch).toBeNull();
  });

  it('makes the patches smaller or larger, halving or doubling in even steps', () => {
    const { el, change, settings, control } = render(null);
    const label = () =>
      [...el.querySelectorAll('label')].find((l) => l.textContent?.includes('Patch size'))!;
    expect(control<HTMLInputElement>('Patch size').disabled).toBe(true);
    expect(label().textContent).toContain('Patch size: 100%');
    change('Patch material', 'dirt');
    change('Patch size', '-1', 'input');
    expect(settings().patchSize).toBe(0.5);
    expect(label().textContent).toContain('Patch size: 50%');
    change('Patch size', '2', 'input');
    expect(settings().patchSize).toBe(4);
    change('Patch size', '0', 'input');
    expect(settings().patchSize).toBeUndefined();
  });

  it('turns the shadows of fences, walls and hedges off, and on again', () => {
    const { el, fixture, settings } = render(null);
    const shadows = el.querySelector<HTMLInputElement>('input[aria-label="Shadows"]')!;
    expect(shadows.checked).toBe(true);
    shadows.checked = false;
    shadows.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(settings().shadows).toBe(false);
    shadows.checked = true;
    shadows.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(settings().shadows).toBeUndefined();
  });

  it('changes only the seed with New design, never to the same one', () => {
    const { click, settings } = render(null);
    const before = settings();
    click('New design');
    expect(settings().seed).not.toBe(before.seed);
    expect({ ...settings(), seed: 0 }).toEqual({ ...before, seed: 0 });
  });

  it('keeps what was made in this browser, and starts at the size of the map it was opened from', async () => {
    const first = render(null);
    first.change('Material', 'snow');
    first.change('Background width in squares', '12');
    const seed = first.settings().seed;
    TestBed.resetTestingModule();

    const again = render(null);
    expect(again.settings()).toMatchObject({ material: 'snow', widthSquares: 12, seed });
    TestBed.resetTestingModule();

    // Opened from a map without a design: its board's size, the rest as kept.
    const fromMap = render('GM', 'm1');
    await vi.waitFor(() =>
      expect(fromMap.settings()).toMatchObject({
        material: 'snow',
        widthSquares: 24,
        heightSquares: 16,
      }),
    );
  });

  it('starts as usual where what was kept is not usable', () => {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ material: 'cheese', patch: 7, patchAmount: 'all', widthSquares: -3 }),
    );
    const { settings } = render(null);
    expect(settings()).toMatchObject({
      material: 'grass',
      patch: null,
      patchAmount: 0.3,
      widthSquares: 1,
      heightSquares: 20,
    });
  });

  it("makes the picture the map's background for the GM, who opened it from the map", async () => {
    const { click, settled, rendering, mapCommands, designs, file, el, hint, settings, design } =
      render('GM', 'm1');
    expect(hint()).toContain('It becomes the picture of Forest, and the board takes its size.');
    // Opened from the map: the board's size, once the page has asked for the map's design.
    await vi.waitFor(() => expect(settings().widthSquares).toBe(24));

    click("Use as the map's background");
    expect(el.textContent).toContain('Generating... 50%');
    expect(button(el, 'Download')!.disabled).toBe(true);
    await settled();

    expect(rendering.generate).toHaveBeenCalledWith(design(), expect.any(Function));
    expect(mapCommands.setMapImage).toHaveBeenCalledWith(
      file,
      'm1',
      undefined,
      expect.any(Function),
    );
    expect(el.querySelector('.note')?.textContent?.trim()).toBe('Now the background of Forest.');
    expect(designs.save).toHaveBeenCalledWith('m1', designOf(settings()), 'img-1');
  });

  it('leaves the map alone when another picture was chosen for it, or the campaign left, meanwhile', async () => {
    const { click, settled, rendering, mapCommands, designs, file, el, store } = render('GM', 'm1');
    const pictures = TestBed.inject(PictureUploads);
    const upload = pictures.choose(pictureOfMap('m1'));
    rendering.generate.mockImplementationOnce(async () => {
      expect(upload()).toBe(false); // one still being uploaded gives way to this
      pictures.choose(pictureOfMap('m1'));
      return file;
    });
    click("Use as the map's background");
    await settled();
    await vi.waitFor(() =>
      expect(el.querySelector('.note')?.textContent).toContain('Another picture was chosen'),
    );
    expect(designs.save).not.toHaveBeenCalled();

    mapCommands.setMapImage.mockClear();
    rendering.generate.mockImplementationOnce(async () => {
      store.me.set({ role: 'GM', sessionId: 's2' });
      return file;
    });
    click("Use as the map's background");
    await settled();
    expect(mapCommands.setMapImage).not.toHaveBeenCalled();
  });

  it("goes on from the map's design, and offers to match the board where its size differs", async () => {
    const base = {
      material: 'cobblestones',
      patch: 'moss' as string | null,
      patchAmount: 0.45,
      widthSquares: 12,
      heightSquares: 9,
      seed: 4242,
    };
    base.patch = 'grass';
    const { fixture, settings, designs, button, hint } = render('GM', 'm1', true, {
      imageId: 'img-old',
      design: designOf(base),
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(settings()).toEqual(base);
    });
    expect(designs.load).toHaveBeenCalledWith('m1');
    // The map's picture is another one than the design made (the map has none now).
    expect(hint()).toContain("The map's picture now was not made from this design.");

    button('Match the board (24 × 16)')!.click();
    fixture.detectChanges();
    expect(settings()).toMatchObject({ widthSquares: 24, heightSquares: 16 });
    expect(button('Match the board (24 × 16)')).toBeUndefined();
  });

  it("does not ask for a design for a player, or for a map's that is not in the campaign", () => {
    expect(render('PLAYER', 'm1').designs.load).not.toHaveBeenCalled();
    TestBed.resetTestingModule();
    expect(render('GM', 'elsewhere').designs.load).not.toHaveBeenCalled();
  });

  it('keeps the picture as the background when its design could not be kept, and says so', async () => {
    const { click, settled, designs, problem, el } = render('GM', 'm1');
    designs.save.mockRejectedValueOnce(new Error('offline'));
    click("Use as the map's background");
    await settled();
    await vi.waitFor(() => expect(problem()).toContain('its design could not be kept'));
    expect(el.querySelector('.note')?.textContent?.trim()).toBe('Now the background of Forest.');
  });

  it("says that it replaces the map's picture, where the map has one", () => {
    const { hint } = render('GM', 'm2');
    expect(hint()).toContain('It replaces the picture of Cave');
  });

  it.each([
    ['a player', 'PLAYER' as const, 'm1', 'Only the game master can make it'],
    ['a map of another campaign', 'GM' as const, 'elsewhere', 'That map is not in this campaign'],
    [
      'no map',
      'GM' as const,
      undefined,
      'opened from the Map panel, it goes straight onto the map',
    ],
    ['no campaign', null, undefined, 'Download it'],
  ])('offers only to download the picture for %s', (_, role, mapId, said) => {
    const { button, hint } = render(role, mapId);
    expect(button("Use as the map's background")).toBeUndefined();
    expect(button('Download')!.classList).toContain('primary');
    expect(hint()).toContain(said);
  });

  it('says the board is still loading, in a campaign whose board has not come yet', () => {
    setTabParticipant('p1');
    const { hint, button, store } = render('GM', 'm1', false);
    expect(store.restore).toHaveBeenCalled();
    expect(hint()).toContain('The board is still loading.');
    expect(button("Use as the map's background")).toBeUndefined();
  });

  it('downloads the picture, named after its materials and seed', async () => {
    const { click, settled, file, el } = render(null);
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

    click('Download');
    await settled();

    expect(saved).toBe(file);
    expect(fileName).toBe('grass-7.webp');
    expect(el.querySelector('.note')?.textContent?.trim()).toBe('Downloaded grass-7.webp.');
  });

  it('says when the picture could not be made, or not sent to the server', async () => {
    const { click, settled, rendering, mapCommands, problem } = render('GM', 'm1');
    rendering.generate.mockRejectedValueOnce(new Error('too big'));
    click("Use as the map's background");
    await settled();
    expect(problem()).toBe('Could not generate the background; try a smaller size.');
    expect(mapCommands.setMapImage).not.toHaveBeenCalled();

    mapCommands.setMapImage.mockRejectedValueOnce(
      new HttpErrorResponse({ status: 413, error: { message: 'Too large' } }),
    );
    click("Use as the map's background");
    await settled();
    expect(problem()).toContain('Could not upload the background');
  });

  it('shows the background in the editor, zoomed and moved there', () => {
    const { el, settings } = render(null);
    const editor = el.querySelector('app-background-designer canvas')!;
    expect(editor.getAttribute('aria-label')).toBe(
      `The background, ${settings().widthSquares} by ${settings().heightSquares} squares, with 0 features`,
    );
  });

  describe('features', () => {
    const lake = newFeature(
      'lake',
      [
        { x: 2, y: 2 },
        { x: 6, y: 2 },
        { x: 4, y: 5 },
      ],
      'lake',
      1,
    )!;
    const road = newFeature(
      'road',
      [
        { x: 0, y: 8 },
        { x: 9, y: 7 },
      ],
      'road',
      2,
    )!;
    /** The page with a lake and a road made before, kept in this browser. */
    const withFeatures = (...features: Feature[]) => {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          ...designOf({
            material: 'grass',
            patch: null,
            patchAmount: 0.3,
            widthSquares: 20,
            heightSquares: 12,
            seed: 4,
          }),
          features,
        }),
      );
      const page = render(null);
      const names = () =>
        [...page.el.querySelectorAll('.features .name')].map((b) => b.textContent!.trim());
      const pick = (label: string) => {
        page.el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
        page.fixture.detectChanges();
      };
      return { ...page, names, pick };
    };

    it('lists them topmost first, by name or kind, and shows the fields of the one chosen', () => {
      const { names, el, fixture, design } = withFeatures(lake, road, { ...road, id: 'r2' });
      expect(names()).toEqual(['Road 2', 'Road 1', 'Lake']);
      // None chosen yet: no feature's fields.
      expect(el.textContent).not.toContain('Shallows');

      [...el.querySelectorAll<HTMLButtonElement>('.features .name')][2].click();
      fixture.detectChanges();
      expect(el.textContent).toContain('Shallows');
      expect(el.querySelector('[aria-label="Bank"]')).not.toBeNull();
      expect(design().features).toHaveLength(3);
    });

    it('hides, raises, lowers and deletes them, each a step to undo', () => {
      const { names, pick, design, fixture } = withFeatures(lake, road);
      pick('Hide Road');
      expect(design().features[1].hidden).toBe(true);
      pick('Show Road');
      expect(design().features[1].hidden).toBeUndefined();
      pick('Lower Road');
      expect(names()).toEqual(['Lake', 'Road']);
      pick('Raise Road');
      expect(names()).toEqual(['Road', 'Lake']);
      pick('Delete Lake');
      expect(names()).toEqual(['Road']);
      fixture.componentInstance.history.undo();
      fixture.detectChanges();
      expect(names()).toEqual(['Road', 'Lake']);
    });

    it('sets the width at the marked point, and makes it the same all along again', () => {
      const { el, fixture, design } = withFeatures(road);
      [...el.querySelectorAll<HTMLButtonElement>('.features .name')][0].click();
      fixture.detectChanges();
      expect(el.querySelector('[aria-label="Width at the marked point in squares"]')).toBeNull();
      // A point marked in the editor (as clicking it there does).
      (fixture.componentInstance as unknown as { marked: { set(i: number): void } }).marked.set(1);
      fixture.detectChanges();
      const here = el.querySelector<HTMLInputElement>(
        '[aria-label="Width at the marked point in squares"]',
      )!;
      expect(here.value).toBe('2');
      here.value = '5';
      here.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(design().features[0].curve.points[1].width).toBe(5);

      const same = [...el.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Same width all along',
      )!;
      same.click();
      fixture.detectChanges();
      expect(design().features[0].curve.points.every((p) => p.width === undefined)).toBe(true);
    });

    it("changes the chosen one's settings, each within its limits, and its curve", () => {
      const { el, fixture, design, pick } = withFeatures({
        ...road,
        curve: { ...road.curve, points: [...road.curve.points, { x: 9, y: 2 }] },
      });
      [...el.querySelectorAll<HTMLButtonElement>('.features .name')][0].click();
      fixture.detectChanges();
      const field = (label: string, value: string) => {
        const input = el.querySelector<HTMLInputElement | HTMLSelectElement>(
          `[aria-label="${label}"]`,
        )!;
        input.value = value;
        input.dispatchEvent(new Event('change'));
        fixture.detectChanges();
      };
      field('Width in squares', '50');
      field('Road surface', 'cobblestones');
      field('Feature name', 'King’s road');
      const [changed] = design().features;
      expect(changed).toMatchObject({ width: 20, material: 'cobblestones', name: 'King’s road' });

      const round = el.querySelector<HTMLInputElement>('input[aria-label="Round"]')!;
      round.checked = true;
      round.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(design().features[0].curve.closed).toBe(true);

      const marked = () =>
        [...el.querySelectorAll('.modes button.active')].map((b) => b.getAttribute('aria-label'));
      expect(marked()).toEqual(['Smooth through its points']);
      pick('Bézier handles');
      expect(marked()).toEqual(['Bézier handles']);
      expect(design().features[0].curve.mode).toBe('bezier');
      expect(design().features[0].curve.points[0].out).toBeDefined();
      pick('Smooth through its points');
      expect(design().features[0].curve.points[0].out).toBeUndefined();
    });
  });
});

function button(el: HTMLElement, text: string): HTMLButtonElement | undefined {
  return [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
}

describe('BackgroundGeneratorPage feedback', () => {
  it('has the link to the feedback page in a new tab, so what is being made stays', () => {
    const { el } = render(null);
    const link = el.querySelector<HTMLAnchorElement>('app-page-header app-feedback-link a')!;
    expect([link.getAttribute('href'), link.target]).toEqual(['#/feedback', '_blank']);
  });
});
