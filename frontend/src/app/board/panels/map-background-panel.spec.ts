import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardGrowth, ImageInfo, MapInfo } from '../../core/models';
import type { BoardBox } from '../rect';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { chooseFile, clearImage, pickColor } from '../../../testing/dom-helpers';
import { Router } from '@angular/router';
import { BackgroundDesigns } from '../../core/background-designs.service';
import { forgetMapFolds, unfoldMapParts } from '../../../testing/map-folds';
import { MapBackgroundPanel } from './map-background-panel';

describe('MapBackgroundPanel', () => {
  /** The picture each map's background design made last: none, unless a test gives one. */
  let designed: Map<string, string>;
  beforeEach(() => {
    unfoldMapParts();
    provideBoardActions();
    designed = new Map();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: BackgroundDesigns,
          useValue: {
            madeFrom: (mapId: string, imageId: string | null) =>
              !!imageId && designed.get(mapId) === imageId,
            load: vi.fn(async () => null),
          },
        },
      ],
    });
  });
  afterEach(forgetMapFolds);

  const map = (worldWidth = 2100, worldHeight = 1400): MapInfo => ({
    id: 'm1',
    name: 'Town',
    mapImageId: null,
    originX: 0,
    originY: 0,
    worldWidth,
    worldHeight,
    showGrid: true,
    gridColor: '#ffffff',
    backgroundColor: '#2b2d36',
    gridOpacity: 0.5,
    imageScale: 1,
    imageOffsetX: 0,
    imageOffsetY: 0,
    fogEnabled: false,
    autoRecalculateFog: false,
    defaultVisionRadius: 6,
    turnsEnabled: false,
    turn: 1,
    statesEnabled: false,
    stateTurnsGmOnly: true,
    sortOrder: 0,
    revealed: true,
  });

  function setup(info: MapInfo, content: BoardBox | null = null) {
    const fixture = TestBed.createComponent(MapBackgroundPanel);
    const actions = providedBoardActions();
    fixture.componentRef.setInput('map', info);
    actions.contentBounds.mockReturnValue(content);
    fixture.detectChanges();
    const emitted: BoardGrowth[] = [];
    actions.growMap.mockImplementation((growth) => emitted.push(growth));
    const el: HTMLElement = fixture.nativeElement;
    const sizeField = (label: string) =>
      el.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
    const buttonNamed = (text: string) =>
      Array.from(el.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(text),
      ) as HTMLButtonElement;
    const button = buttonNamed('Set size');
    const fit = buttonNamed('Fit to content');
    const anchor = (label: string) => {
      (
        el.querySelector(`button[aria-label="Keep ${label} in place"]`) as HTMLButtonElement
      ).click();
      fixture.detectChanges();
    };
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const hint = () =>
      Array.from(el.querySelectorAll('.hint, .problem'))
        .map((h) => h.textContent?.trim())
        .join(' | ');
    const dialog = () => el.querySelector('[role=dialog]');
    const dialogButton = (text: string) =>
      Array.from(dialog()!.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === text,
      ) as HTMLButtonElement;
    /** Fit to content, confirmed in its dialog. */
    const fitAndConfirm = () => {
      fit.click();
      fixture.detectChanges();
      dialogButton('Fit').click();
      fixture.detectChanges();
    };
    return {
      dialog,
      dialogButton,
      fitAndConfirm,
      fixture,
      el,
      emitted,
      width: sizeField('Board width in squares'),
      height: sizeField('Board height in squares'),
      button,
      fit,
      anchor,
      type,
      hint,
    };
  }

  describe('the picture', () => {
    const name = (el: HTMLElement) => el.querySelector('.picture .ellipsis')?.textContent?.trim();

    it('says there is none, that the board shows its color, and that Upload... takes map files too', () => {
      const { el } = setup(map());
      expect(el.querySelector('.picture')?.textContent).toContain('No picture');
      expect(el.querySelector('.picture img')).toBeNull();
      expect(el.querySelector('.picture button.trash')).toBeNull();
      expect(el.textContent).toContain('The board shows its color.');
      expect(el.textContent?.replace(/\s+/g, ' ')).toContain(
        'Upload... takes a DD2VTT or RemoteRPG map too: it becomes a new map, in place of this one while it is empty.',
      );
    });

    describe('a map file chosen with Upload...', () => {
      /** Chooses the file with the Background group's Upload.... */
      function upload(el: HTMLElement, file: File) {
        const input = el.querySelector('.file-row input[type="file"]') as HTMLInputElement;
        Object.defineProperty(input, 'files', { value: [file], configurable: true });
        input.dispatchEvent(new Event('change'));
      }

      it('takes pictures and map files', () => {
        const { el } = setup(map());
        const input = el.querySelector('.file-row input[type="file"]') as HTMLInputElement;
        expect(input.accept).toContain('image/png');
        expect(input.accept).toContain('.dd2vtt');
        expect(input.accept).toContain('.rrpgmap.zip');
        expect(el.querySelector('.file-row label')?.getAttribute('title')).toBe(
          'Upload a picture, or a DD2VTT or RemoteRPG map, from your computer',
        );
      });

      it('imports a RemoteRPG map in place of the shown map, without a dialog', () => {
        const { el, fixture } = setup(map());
        const actions = providedBoardActions();
        const file = new File(['x'], 'Kryptan.rrpgmap.zip', { type: 'application/zip' });
        upload(el, file);
        fixture.detectChanges();

        expect(actions.importMapInPlace).toHaveBeenCalledWith(file);
        expect(actions.uploadMap).not.toHaveBeenCalled();
        expect(document.querySelector('app-vtt-import-dialog')).toBeNull();
      });

      it("asks what to take from a DD2VTT file, saying whether it takes the empty map's place, then imports it", () => {
        for (const blank of [true, false]) {
          TestBed.resetTestingModule();
          provideBoardActions();
          const { el, fixture } = setup(map());
          const actions = providedBoardActions();
          actions.shownMapIsBlank.mockReturnValue(blank);
          const file = new File(['{}'], 'cave.dd2vtt');
          upload(el, file);
          fixture.detectChanges();

          const dialog = el.querySelector('app-vtt-import-dialog') as HTMLElement;
          expect(dialog.textContent).toContain('cave.dd2vtt');
          expect(dialog.textContent).toContain(
            blank ? 'takes the place of this empty one' : 'leaves your existing maps untouched',
          );
          [...dialog.querySelectorAll('button')]
            .find((b) => b.textContent?.trim() === 'Import')!
            .click();
          fixture.detectChanges();

          expect(actions.importVttInPlace).toHaveBeenCalledWith(
            file,
            expect.objectContaining({ obstacles: true, lights: true }),
          );
          expect(actions.uploadMap).not.toHaveBeenCalled();
          expect(el.querySelector('app-vtt-import-dialog')).toBeNull();
        }
      });

      it("still uploads a picture as the map's", () => {
        const { el } = setup(map());
        const actions = providedBoardActions();
        const file = new File(['x'], 'cave.png', { type: 'image/png' });
        upload(el, file);
        expect(actions.uploadMap).toHaveBeenCalledWith(file);
        expect(actions.importMapInPlace).not.toHaveBeenCalled();
      });
    });

    it('shows the picture the map has, small, named once its name is known', async () => {
      const actions = providedBoardActions();
      actions.imageUrl.mockImplementation((id: string, size?: number) => `/img/${id}?${size}`);
      actions.loadBackgrounds.mockResolvedValue([
        {
          id: 'b3',
          name: 'Dungeon',
          folder: '',
          type: 'BACKGROUND',
          contentType: '',
          createdAt: '',
        },
      ]);
      const { fixture, el } = setup({ ...map(), mapImageId: 'b3' });
      expect(el.querySelector('.picture img')?.getAttribute('src')).toBe('/img/b3?128');
      expect(name(el)).toBe('Picture');
      await fixture.whenStable();
      fixture.detectChanges();
      expect(name(el)).toBe('Dungeon');
      expect(el.textContent).not.toContain('No picture');
      expect(el.textContent).not.toContain('Import dd2vtt');
    });

    it('offers Upload..., Library... and Generate... in a row, above the search', () => {
      const { el } = setup(map());
      const row = el.querySelector('.file-row')!;
      expect(row.querySelector('.file-button')?.textContent?.trim()).toBe('Upload...');
      expect([...row.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual([
        'Library...',
        'Generate...',
      ]);
      expect(el.querySelector('input[type=search]')?.getAttribute('placeholder')).toBe(
        'Search this campaign',
      );
    });

    it('says the picture was made with the background generator only while it is the one made there', () => {
      designed.set('m1', 'made');
      const { fixture, el } = setup({ ...map(), mapImageId: 'made' });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      expect(el.querySelector('.picture')?.textContent).toContain(
        'Made with the background generator',
      );

      buttonIn(el.querySelector('.picture')!, 'Edit...').click();
      expect(navigate).toHaveBeenCalledWith(['/backgrounds'], { queryParams: { map: 'm1' } });

      fixture.componentRef.setInput('map', { ...map(), mapImageId: 'uploaded' });
      fixture.detectChanges();
      expect(el.querySelector('.picture')?.textContent).not.toContain('background generator');
    });
  });

  it('shows the file picker as an Upload button with an image icon', () => {
    const { el } = setup(map());
    expect(el.querySelector('.file-button app-icon')).toBeTruthy();
    expect(el.querySelector('.file-button')?.textContent?.trim()).toBe('Upload...');
  });

  it('removes the picture with the trashcan after confirming, only when there is one', () => {
    expect(setup(map()).el.querySelector('button.trash')).toBeNull();

    const { fixture, el } = setup({ ...map(), mapImageId: 'img1' });
    let cleared = 0;
    providedBoardActions().clearBackground.mockImplementation(async () => void cleared++);
    (el.querySelector('button.trash') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('[role=dialog]')?.textContent).toContain('Remove picture?');
    clearImage(fixture);
    expect(cleared).toBe(1);
  });

  it('names an uploaded picture by its file through the resync, until the map changes', () => {
    const { fixture, el } = setup(map());
    const uploaded: string[] = [];
    providedBoardActions().uploadMap.mockImplementation(
      async (file) => void uploaded.push(file.name),
    );
    chooseFile(el, 'cave.png');
    fixture.detectChanges();
    expect(uploaded).toEqual(['cave.png']);

    // The upload makes the board resync: the map briefly drops, then returns as the same map. The name survives.
    fixture.componentRef.setInput('map', null);
    fixture.detectChanges();
    fixture.componentRef.setInput('map', { ...map(), mapImageId: 'uploaded' });
    fixture.detectChanges();
    expect(el.querySelector('.picture .ellipsis')?.textContent?.trim()).toBe('cave');

    // Switching to a different map forgets it.
    fixture.componentRef.setInput('map', { ...map(), id: 'm2', name: 'Cave' });
    fixture.detectChanges();
    expect(el.querySelector('.picture')?.textContent).toContain('No picture');
  });

  describe('Fit to the grid', () => {
    const pictured = (imageScale = 1): MapInfo => ({ ...map(), mapImageId: 'img1', imageScale });
    const fold = (el: HTMLElement) => el.querySelector('details.fit') as HTMLDetailsElement | null;

    it('is folded under a line that says how wide the picture is and its scale', () => {
      providedBoardActions().pictureSize.mockReturnValue({ width: 2800, height: 2000 });
      const { el } = setup(pictured(1.5));
      expect(fold(el)?.open).toBe(false);
      expect(fold(el)?.querySelector('summary')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        'Fit to the grid · 60 squares wide · 150%',
      );
    });

    it('counts hexes across on a hex map, and leaves the width out until the picture has loaded', () => {
      const { fixture, el } = setup(pictured());
      expect(fold(el)?.querySelector('summary')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        'Fit to the grid · 100%',
      );
      providedBoardActions().pictureSize.mockReturnValue({ width: 2800, height: 2000 });
      providedBoardActions().gridShape.set('HEX_FLAT');
      fixture.componentRef.setInput('map', pictured(1.01));
      fixture.detectChanges();
      expect(fold(el)?.querySelector('summary')?.textContent).toContain('hexes across');
    });

    it('is not there until the map has a picture', () => {
      expect(fold(setup(map()).el)).toBeNull();
    });

    it('opens by itself for a picture uploaded, chosen in the search or from the library', () => {
      const { fixture, el } = setup(map());
      chooseFile(el, 'cave.png');
      fixture.componentRef.setInput('map', pictured());
      fixture.detectChanges();
      expect(fold(el)?.open).toBe(true);
      expect(providedBoardActions().uploadMap).toHaveBeenCalledOnce();

      fixture.componentRef.setInput('map', { ...pictured(), id: 'm2' }); // another map: folded again
      fixture.detectChanges();
      expect(fold(el)?.open).toBe(false);
    });

    it('opens while the grid is being lined up, and the GM folds and opens it', () => {
      const { fixture, el } = setup(pictured());
      providedBoardActions().lineUpState.set({ step: 'first' });
      fixture.detectChanges();
      expect(fold(el)?.open).toBe(true);

      providedBoardActions().lineUpState.set(null);
      fold(el)!.open = false;
      fold(el)!.dispatchEvent(new Event('toggle'));
      fixture.detectChanges();
      expect(fold(el)?.open).toBe(false);
    });
  });

  it('has a Board color picker, last in Background, that follows the map and reports the chosen color', () => {
    const { fixture, el } = setup({ ...map(), backgroundColor: '#3a5f0b' });
    const picker = el.querySelector('button[name=backgroundColor]') as HTMLButtonElement;
    const background = el.querySelector('app-sheet-section .section-body')!;
    expect(background.lastElementChild?.textContent?.trim()).toMatch(/^Board color/);
    expect(picker.title).toBe("Shows wherever the picture doesn't cover the board, and around it");
    expect(el.textContent).not.toContain('Background color');
    expect(picker.dataset['color']).toBe('#3a5f0b');
    const emitted: string[] = [];
    providedBoardActions().setBackgroundColor.mockImplementation((c) => emitted.push(c));

    pickColor(fixture, picker, '#000000');
    expect(emitted).toEqual(['#000000']);
  });

  it('shows the board color as a plain swatch, nothing written over it', () => {
    const { el } = setup(map());
    const swatch = el.querySelector('button[name="backgroundColor"]') as HTMLButtonElement;
    expect(swatch.dataset['color']).toBe('#2b2d36');
    expect(swatch.textContent?.trim()).toBe('');
  });

  it('starts open, as a new map needs its picture first, and stays folded once the GM folds it', () => {
    forgetMapFolds();
    const { el } = setup(map());
    const part = el.querySelector('app-sheet-section')!;
    expect(part.getAttribute('role')).toBe('group');
    expect(part.getAttribute('aria-label')).toBe('Background');
    expect(el.querySelector('.picture')).not.toBeNull();

    (part.querySelector('.fold') as HTMLButtonElement).click();
    TestBed.tick();
    expect(el.querySelector('.picture')).toBeNull();
    expect(setup(map()).el.querySelector('.picture')).toBeNull();
  });

  describe('Line up the grid', () => {
    const pictured = (): MapInfo => ({ ...map(), mapImageId: 'img1' });
    const box = (el: HTMLElement) => el.querySelector('[aria-label="Line up the grid"]');
    const button = (el: HTMLElement, text: string) =>
      [...el.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === text,
      ) as HTMLButtonElement;

    it('is offered first in Fit to the grid once the map has a picture', () => {
      expect(button(setup(map()).el, 'Line up the grid...')).toBeUndefined();
      TestBed.resetTestingModule();
      provideBoardActions();
      const { el } = setup(pictured());
      const start = button(el, 'Line up the grid...');
      expect(el.querySelector('.fit-body')?.firstElementChild?.contains(start)).toBe(true);
      expect(start.title).toContain('click the middles of two squares far apart');
      start.click();
      expect(providedBoardActions().startLineUp).toHaveBeenCalledOnce();
    });

    it('says what to click, in hexes on a hex map, with the problem of the last click and Cancel', () => {
      const { fixture, el } = setup(pictured());
      const actions = providedBoardActions();
      actions.gridShape.set('HEX_POINTY');
      actions.lineUpState.set({ step: 'first' });
      fixture.detectChanges();
      expect(box(el)?.textContent).toContain(
        'Click the middle of a hex in the picture, near an edge.',
      );
      expect(button(el, 'Line up the grid...')).toBeUndefined();

      actions.lineUpState.set({
        step: 'second',
        first: { x: 0, y: 0 },
        problem: 'That is the hex clicked first: click one far away.',
      });
      fixture.detectChanges();
      expect(box(el)?.textContent).toContain(
        'Now click the middle of one far away along a straight line of hexes.',
      );
      expect(box(el)?.querySelector('.problem')?.textContent?.trim()).toBe(
        'That is the hex clicked first: click one far away.',
      );
      button(el, 'Cancel').click();
      expect(actions.cancelLineUp).toHaveBeenCalledOnce();
    });

    it('asks how many apart with the guess filled in, and lines up with the number typed', () => {
      const { fixture, el } = setup(pictured());
      const actions = providedBoardActions();
      actions.lineUpState.set({
        step: 'count',
        first: { x: 0, y: 0 },
        second: { x: 700, y: 0 },
        guess: 10,
        problem: null,
      });
      fixture.detectChanges();
      const count = el.querySelector(
        'input[aria-label="How many squares apart"]',
      ) as HTMLInputElement;
      expect(count.value).toBe('10');

      count.value = '12';
      button(el, 'Line up').click();
      expect(actions.finishLineUp).toHaveBeenLastCalledWith(12);
      count.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(actions.finishLineUp).toHaveBeenCalledTimes(2);
    });
  });

  describe('image scale', () => {
    const withPicture = (imageScale = 1): MapInfo => ({
      ...map(),
      mapImageId: 'img1',
      imageScale,
    });
    const slider = (el: HTMLElement) => el.querySelector('#map-image-scale') as HTMLInputElement;
    const reset = (el: HTMLElement) =>
      el.querySelector('button[aria-label="Reset image scale"]') as HTMLButtonElement;
    const summary = (el: HTMLElement) => el.querySelector('details.fit summary')?.textContent;

    it('shows the scale in percent and sends it as a fraction', () => {
      const { fixture, el } = setup(withPicture(1.5));
      expect(slider(el).value).toBe('150');
      expect(slider(el).getAttribute('aria-label')).toBe('Image scale');
      expect(summary(el)).toContain('· 150%');
      const emitted: number[] = [];
      providedBoardActions().setImageScale.mockImplementation((s) => emitted.push(s));

      slider(el).value = '75';
      slider(el).dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(emitted).toEqual([0.75]);
      expect(summary(el)).toContain('· 75%');
    });

    it('goes back to the natural size with Reset', () => {
      const { el } = setup(withPicture(2));
      const emitted: number[] = [];
      providedBoardActions().setImageScale.mockImplementation((s) => emitted.push(s));

      reset(el).click();

      expect(emitted).toEqual([1]);
    });

    it('has icon-only Reset buttons that say what they do on hover', () => {
      const { el } = setup(withPicture(2));
      const resets = [
        reset(el),
        el.querySelector('button[aria-label="Reset image position"]') as HTMLButtonElement,
      ];
      for (const button of resets) {
        expect(button.classList).toContain('icon');
        expect(button.querySelector('app-icon')).toBeTruthy();
        expect(button.title).toMatch(/^Back to /);
      }
    });

    it('is not there until the map has a picture, and Reset has nothing to do at 100%', () => {
      expect(setup(map()).el.querySelector('#map-image-scale')).toBeNull();
      TestBed.resetTestingModule();
      provideBoardActions();
      const { el } = setup(withPicture(1));
      expect(slider(el).disabled).toBe(false);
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

    const exact = (el: HTMLElement) =>
      el.querySelector('input[aria-label="Exact image scale"]') as HTMLInputElement;
    const squares = (el: HTMLElement) =>
      el.querySelector('input[aria-label="Image width in squares"]') as HTMLInputElement;
    it('takes an exact scale in hundredths of a percent', () => {
      const { el, type } = setup(withPicture(1));
      const emitted: number[] = [];
      providedBoardActions().setImageScale.mockImplementation((s) => emitted.push(s));

      type(exact(el), '123.456');

      expect(emitted).toEqual([1.2346]);
      expect(summary(el)).toContain('· 123.46%');
    });

    it('waits while the exact scale is out of range, and shows the scale again on blur', () => {
      const { el, type } = setup(withPicture(1));
      const emitted: number[] = [];
      providedBoardActions().setImageScale.mockImplementation((s) => emitted.push(s));

      exact(el).dispatchEvent(new Event('focus'));
      type(exact(el), '1'); // on the way to 150
      expect(emitted).toEqual([]);
      expect(exact(el).value).toBe('1');

      exact(el).dispatchEvent(new Event('blur'));
      expect(exact(el).value).toBe('100');
    });

    it('shows the picture width in squares at the current scale', () => {
      // The picture has loaded by the time the panel shows.
      providedBoardActions().pictureSize.mockReturnValue({ width: 2800, height: 2000 });
      const { el } = setup(withPicture(1.5));

      expect(squares(el).value).toBe('60'); // 2800 px × 1.5 / 70 px per square
    });

    it('on a hex map counts the picture in hexes across, middle to middle, and scales it to a count typed', () => {
      providedBoardActions().pictureSize.mockReturnValue({ width: 2800, height: 2000 });
      const { fixture, el, type } = setup(withPicture(1.5));
      providedBoardActions().gridShape.set('HEX_FLAT');
      fixture.detectChanges();
      const hexes = el.querySelector(
        'input[aria-label="Image width in hexes"]',
      ) as HTMLInputElement;
      // Flat-top hexes stand a row's height apart across: 4200 px / 60.62 px.
      expect(hexes.value).toBe('69.28');
      expect(hexes.title).toContain('Line up the grid...');
      const emitted: number[] = [];
      providedBoardActions().setImageScale.mockImplementation((s) => emitted.push(s));

      hexes.dispatchEvent(new Event('focus'));
      type(hexes, '40');
      expect(emitted).toEqual([0.866]);
    });

    it('scales the picture to the width typed in squares', () => {
      // The picture has loaded by the time the panel shows.
      providedBoardActions().pictureSize.mockReturnValue({ width: 2800, height: 2000 });
      const { el, type } = setup(withPicture(1));
      const emitted: number[] = [];
      providedBoardActions().setImageScale.mockImplementation((s) => emitted.push(s));

      squares(el).dispatchEvent(new Event('focus'));
      type(squares(el), '32');

      expect(emitted).toEqual([0.8]);
      expect(summary(el)?.replace(/\s+/g, ' ')).toContain('· 32 squares wide · 80%');
      expect(exact(el).value).toBe('80');
      expect(squares(el).value).toBe('32');
    });

    it('explains on blur when the typed squares need a scale outside the range', () => {
      // The picture has loaded by the time the panel shows.
      providedBoardActions().pictureSize.mockReturnValue({ width: 100, height: 100 });
      const { fixture, el, type } = setup(withPicture(1));
      const emitted: number[] = [];
      providedBoardActions().setImageScale.mockImplementation((s) => emitted.push(s));

      squares(el).dispatchEvent(new Event('focus'));
      type(squares(el), '10');
      expect(el.textContent).not.toContain('That needs a scale');

      squares(el).dispatchEvent(new Event('blur'));
      fixture.detectChanges();

      expect(emitted).toEqual([]);
      expect(el.querySelector('.problem')?.textContent).toContain('That needs a scale of 700%');
      expect(squares(el).value).toBe('1.43'); // back to the actual width: 100 px / 70
    });
  });

  describe('Fit the board to the picture', () => {
    const pictured = (
      fields: Partial<MapInfo> = {},
      picture = { width: 700, height: 700 },
    ): MapInfo => {
      providedBoardActions().pictureSize.mockReturnValue(picture);
      return { ...map(700, 700), mapImageId: 'img1', ...fields };
    };
    const status = (el: HTMLElement) =>
      el.querySelector('.board-fit p')?.textContent?.replace(/\s+/g, ' ').trim();
    const fitButton = (el: HTMLElement) =>
      Array.from(el.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Fit the board',
      ) as HTMLButtonElement | undefined;

    it('says the board fits the picture, and has nothing to do then', () => {
      const { el } = setup(pictured());
      expect(status(el)).toBe('The board fits the picture.');
      expect(fitButton(el)?.disabled).toBe(true);
    });

    it('is not there until the picture has loaded', () => {
      const { el } = setup({ ...map(), mapImageId: 'img1' });
      expect(el.querySelector('.board-fit')).toBeNull();
    });

    it('sits right under the scale slider, where the GM changes what it tells', () => {
      const { el } = setup(pictured({ imageScale: 1.5 }));
      const slider = el.querySelector('input[aria-label="Image scale"]');
      expect(slider?.nextElementSibling?.classList).toContain('board-fit');
    });

    it('says where a scaled-up picture is cut off and how large the board becomes, and fits it at once', () => {
      const { fixture, el } = setup(pictured({ imageScale: 1.5 }));
      expect(status(el)).toBe(
        'The picture is cut off on the right and bottom. The board becomes 15 by 15 squares.',
      );

      fitButton(el)!.click();
      fixture.detectChanges();

      expect(providedBoardActions().fitBoardToPicture).toHaveBeenCalledOnce();
      expect(el.querySelector('[role=dialog]')).toBeNull();
    });

    it('counts hexes across and down on a hex map', () => {
      providedBoardActions().gridShape.set('HEX_FLAT');
      const { el } = setup(pictured({ imageScale: 1.5 }));
      expect(status(el)).toContain('The board becomes ');
      expect(status(el)).toMatch(/\d+ hexes across by \d+ down\.$/);
    });

    it('follows the scale as the GM moves the slider', () => {
      const { fixture, el } = setup(pictured());
      const slider = el.querySelector('input[aria-label="Image scale"]') as HTMLInputElement;
      slider.value = '50';
      slider.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(status(el)).toBe(
        'Board color shows past the picture on the right and bottom. The board becomes 5 by 5 squares.',
      );
    });

    it('fits a smaller board at once when nothing is left off it', () => {
      const { fixture, el } = setup(pictured({ imageScale: 0.5 }));
      providedBoardActions().leftOffBoard.mockReturnValue({
        pcs: 0,
        npcs: 0,
        objects: 0,
        walls: 0,
        floors: 0,
        drawings: 0,
        notes: 0,
        explored: false,
      });

      fitButton(el)!.click();
      fixture.detectChanges();

      expect(providedBoardActions().leftOffBoard).toHaveBeenCalledWith({
        left: 0,
        top: 0,
        right: 350,
        bottom: 350,
      });
      expect(providedBoardActions().fitBoardToPicture).toHaveBeenCalledOnce();
    });

    it('asks first when the smaller board leaves things off it, naming them', () => {
      const { fixture, el, dialog, dialogButton } = setup(pictured({ imageScale: 0.5 }));
      providedBoardActions().leftOffBoard.mockReturnValue({
        pcs: 2,
        npcs: 0,
        objects: 0,
        walls: 14,
        floors: 0,
        drawings: 0,
        notes: 0,
        explored: true,
      });

      fitButton(el)!.click();
      fixture.detectChanges();

      expect(dialog()?.textContent).toContain(
        '2 PCs and 14 walls end up off the board; what the PCs explored there is forgotten.',
      );
      expect(providedBoardActions().fitBoardToPicture).not.toHaveBeenCalled();
      dialogButton('Cancel').click();
      fixture.detectChanges();
      expect(dialog()).toBeNull();
      expect(providedBoardActions().fitBoardToPicture).not.toHaveBeenCalled();

      fitButton(el)!.click();
      fixture.detectChanges();
      dialogButton('Fit the board').click();
      fixture.detectChanges();
      expect(providedBoardActions().fitBoardToPicture).toHaveBeenCalledOnce();
    });

    it('says when the picture needs a larger board than there can be, and cannot fit then', () => {
      const { el } = setup(pictured({ imageScale: 4 }, { width: 7000, height: 700 }));
      expect(status(el)).toBe(
        'The picture is cut off on the right and bottom. The picture needs 400 by 40 squares; a board can be at ' +
          'most 200 by 200. Scale it down first.',
      );
      expect(fitButton(el)?.disabled).toBe(true);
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
      el.querySelector('button[aria-label="Reset image position"]') as HTMLButtonElement;
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };

    it('shows the position and sends both coordinates when one changes', () => {
      const { el } = setup(withPicture(35, -20));
      expect(field(el, 'X').value).toBe('35');
      expect(field(el, 'Y').value).toBe('-20');
      const emitted: { x: number; y: number }[] = [];
      providedBoardActions().setImageOffset.mockImplementation((x, y) => emitted.push({ x, y }));

      type(field(el, 'X'), '70');
      type(field(el, 'Y'), '-5');

      expect(emitted).toEqual([
        { x: 70, y: -20 },
        { x: 70, y: -5 },
      ]);
    });

    it('rounds and limits what is typed, and waits while the field is empty', () => {
      const { el } = setup(withPicture());
      const emitted: { x: number; y: number }[] = [];
      providedBoardActions().setImageOffset.mockImplementation((x, y) => emitted.push({ x, y }));

      type(field(el, 'X'), '');
      type(field(el, 'X'), '12.6');
      type(field(el, 'Y'), '99999');

      expect(emitted).toEqual([
        { x: 13, y: 0 },
        { x: 13, y: 20000 },
      ]);
    });

    it('moves the picture back to the corner with Reset', () => {
      const { el } = setup(withPicture(70, 140));
      const emitted: { x: number; y: number }[] = [];
      providedBoardActions().setImageOffset.mockImplementation((x, y) => emitted.push({ x, y }));

      reset(el).click();

      expect(emitted).toEqual([{ x: 0, y: 0 }]);
    });

    it('is not there until the map has a picture', () => {
      const { el } = setup(map());
      expect(el.querySelector('input[aria-label="Image X offset"]')).toBeNull();
      expect(el.querySelector('input[aria-label="Image Y offset"]')).toBeNull();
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

  describe('background search', () => {
    const backgrounds: ImageInfo[] = [
      {
        id: 'b1',
        name: 'Dark Cave',
        folder: '',
        type: 'BACKGROUND',
        contentType: 'image/png',
        createdAt: '',
      },
      {
        id: 'b2',
        name: 'Forest Clearing',
        folder: '',
        type: 'BACKGROUND',
        contentType: 'image/png',
        createdAt: '',
      },
      {
        id: 'b3',
        name: 'Dungeon Entrance',
        folder: '',
        type: 'BACKGROUND',
        contentType: 'image/png',
        createdAt: '',
      },
    ];

    async function searchSetup() {
      const fixture = TestBed.createComponent(MapBackgroundPanel);
      fixture.componentRef.setInput('map', map());
      const actions = providedBoardActions();
      actions.loadBackgrounds.mockResolvedValue(backgrounds);
      actions.imageUrl.mockImplementation((id: string) => `/img/${id}`);
      fixture.detectChanges();
      const chosen: string[] = [];
      actions.chooseBackground.mockImplementation(async (id) => void chosen.push(id));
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

    it('filters the backgrounds by the text typed in their name', async () => {
      const { el, type } = await searchSetup();
      type('cave');
      const items = Array.from(el.querySelectorAll('ul.images li'));
      expect(items.map((li) => li.textContent?.trim())).toEqual(['Dark Cave']);
    });

    it('sends the chosen background image id', async () => {
      const { el, chosen, type } = await searchSetup();
      type('forest');
      (el.querySelector('ul.images button') as HTMLButtonElement).click();
      expect(chosen).toEqual(['b2']);
    });

    it('shows nothing until something is typed', async () => {
      const { el } = await searchSetup();
      expect(el.querySelector('ul.images')).toBeNull();
    });

    it('names the chosen background, and opens Fit to the grid for it', async () => {
      const { fixture, el, type } = await searchSetup();
      type('forest');
      (el.querySelector('ul.images button') as HTMLButtonElement).click();
      fixture.componentRef.setInput('map', { ...map(), mapImageId: 'b2' });
      fixture.detectChanges();
      expect(el.querySelector('.picture .ellipsis')?.textContent?.trim()).toBe('Forest Clearing');
      expect((el.querySelector('details.fit') as HTMLDetailsElement).open).toBe(true);
    });

    it('names a picture put back by an Undo by its own name, not the one chosen last', async () => {
      const { fixture, el, type } = await searchSetup();
      fixture.componentRef.setInput('map', { ...map(), mapImageId: 'b1' });
      type('forest');
      (el.querySelector('ul.images button') as HTMLButtonElement).click();
      fixture.componentRef.setInput('map', { ...map(), mapImageId: 'b2' });
      fixture.detectChanges();

      fixture.componentRef.setInput('map', { ...map(), mapImageId: 'b1' }); // the Undo
      fixture.detectChanges();
      expect(el.querySelector('.picture .ellipsis')?.textContent?.trim()).toBe('Dark Cave');
    });
  });

  describe('generated background', () => {
    it('opens the background generator in this tab, for the map shown', () => {
      const { el } = setup(map(2100, 1400));
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

      buttonIn(el, 'Generate...').click();

      expect(navigate).toHaveBeenCalledWith(['/backgrounds'], { queryParams: { map: 'm1' } });
    });

    it("asks for the map's design, and reads Generate... where it has one too", () => {
      designed.set('m1', 'made');
      const { el } = setup({ ...map(), mapImageId: 'made' });
      expect(TestBed.inject(BackgroundDesigns).load).toHaveBeenCalledWith('m1');
      expect(buttonIn(el.querySelector('.file-row')!, 'Generate...')).toBeDefined();
      expect(buttonIn(el, 'Generate background')).toBeUndefined();
    });
  });
});

function buttonIn(el: HTMLElement, text: string): HTMLButtonElement {
  return Array.from(el.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(text),
  ) as HTMLButtonElement;
}
