import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardGrowth, ImageInfo, MapInfo } from '../../core/models';
import { DEFAULT_GRID_PALETTE, SettingsService } from '../../core/settings.service';
import { Bounds } from '../board-growth';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { chooseFile, clearImage, pickColor } from '../../../testing/dom-helpers';
import { Router } from '@angular/router';
import { BackgroundDesigns } from '../../core/background-designs.service';
import { MapPanel } from './map-panel';

/** The slider inside the label that starts with the given text. */
function rangeOf(el: HTMLElement, label: string): HTMLInputElement {
  const field = Array.from(el.querySelectorAll('label')).find((l) =>
    l.textContent?.trim().startsWith(label),
  );
  return field?.querySelector('input[type=range]') as HTMLInputElement;
}

describe('MapPanel', () => {
  /** The picture each map's background design made last: none, unless a test gives one. */
  let designed: Map<string, string>;
  beforeEach(() => {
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

  function setup(info: MapInfo, content: Bounds | null = null) {
    const fixture = TestBed.createComponent(MapPanel);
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

  it('puts the picture first, as it is what a new map needs first, then the grid it has, the size, the scale and the hatching', () => {
    const { el } = setup(map());
    expect([...el.querySelectorAll('legend')].map((l) => l.textContent?.trim())).toEqual([
      'Background',
      'Grid',
      'Size',
      'Scale',
      'Dyson hatching',
    ]);
  });

  describe('scale', () => {
    const field = (el: HTMLElement, part: string) =>
      el.querySelector<HTMLInputElement>(`[aria-label="Map square: ${part}"]`)!;
    const back = (el: HTMLElement) =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === "Campaign's",
      );
    const commit = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('change'));
    };

    it("shows the campaign's square until the map has its own, and a way back to it", () => {
      const { fixture, el } = setup(map());
      const actions = providedBoardActions();
      actions.square.set({ size: 5, unit: 'ft' });
      fixture.detectChanges();
      expect([field(el, 'length of a square').value, field(el, 'unit').value]).toEqual(['5', 'ft']);
      expect(el.querySelector('.scale-note')?.textContent).toContain("The campaign's");
      expect(back(el)).toBeUndefined();

      fixture.componentRef.setInput('map', { ...map(), scale: { size: 1, unit: 'km' } });
      fixture.detectChanges();
      expect(el.querySelector('.scale-note')).toBeNull();
      back(el)!.click();
      expect(actions.setScale).toHaveBeenCalledWith(null);
    });

    describe('above and below the ground', () => {
      const limit = (el: HTMLElement, name: string) =>
        el.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;

      it('keeps everybody on the ground until the GM gives the map room, and says so', () => {
        const { fixture, el } = setup(map());
        const actions = providedBoardActions();
        expect([limit(el, 'highestAbove').value, limit(el, 'deepestBelow').value]).toEqual([
          '0',
          '0',
        ]);
        expect(el.querySelector('.ground-note')?.textContent).toContain(
          'Everybody stays on the ground on this map, until you give it room',
        );

        commit(limit(el, 'highestAbove'), '4');
        expect(actions.setElevationLimits).toHaveBeenLastCalledWith({ highestAbove: 4 });
        fixture.componentRef.setInput('map', { ...map(), highestAbove: 4, deepestBelow: 10 });
        fixture.detectChanges();
        expect(el.querySelector('.ground-note')).toBeNull();
        expect(limit(el, 'highestAbove').closest('label')!.textContent).toContain('· 6 m');
        expect(limit(el, 'highestAbove').closest('label')!.title).toContain(
          'where its feet are, so a cave 3 squares high is 2',
        );
        expect(limit(el, 'deepestBelow').closest('label')!.textContent).toContain('· 15 m');
      });

      it('sends each limit alone, so one sent before the other comes back does not undo it', () => {
        const { el } = setup(map());
        const actions = providedBoardActions();

        commit(limit(el, 'highestAbove'), '3');
        commit(limit(el, 'deepestBelow'), '2');

        expect(actions.setElevationLimits.mock.calls).toEqual([
          [{ highestAbove: 3 }],
          [{ deepestBelow: 2 }],
        ]);
      });

      it('takes whole squares up to 999, a minus below as the depth meant, and puts a cleared limit back', () => {
        const { el } = setup({ ...map(), highestAbove: 4 });
        const actions = providedBoardActions();

        commit(limit(el, 'deepestBelow'), '-10');
        expect(actions.setElevationLimits).toHaveBeenLastCalledWith({ deepestBelow: 10 });
        expect(limit(el, 'deepestBelow').value).toBe('10');
        commit(limit(el, 'highestAbove'), '2.6');
        expect(actions.setElevationLimits).toHaveBeenLastCalledWith({ highestAbove: 3 });
        commit(limit(el, 'highestAbove'), '5000');
        expect(actions.setElevationLimits).toHaveBeenLastCalledWith({ highestAbove: 999 });
        commit(limit(el, 'highestAbove'), '');
        expect(limit(el, 'highestAbove').value).toBe('4');
        expect(actions.setElevationLimits).toHaveBeenCalledTimes(3);
      });
    });

    it('gives the map its own square once a field is done with, the unit trimmed', () => {
      const { el } = setup(map());
      const actions = providedBoardActions();

      commit(field(el, 'length of a square'), '10');
      expect(actions.setScale).toHaveBeenLastCalledWith({ size: 10, unit: 'm' });
      commit(field(el, 'unit'), ' mi ');
      expect(actions.setScale).toHaveBeenLastCalledWith({ size: 1.5, unit: 'mi' });
    });

    it('sends no square the server would refuse, and says why until another is sent', () => {
      const { fixture, el } = setup(map());
      const actions = providedBoardActions();

      commit(field(el, 'length of a square'), '0');
      fixture.detectChanges();
      expect(actions.setScale).not.toHaveBeenCalled();
      expect(el.querySelector('fieldset.scale .problem')?.textContent).toContain('longer than 0');

      commit(field(el, 'length of a square'), '2');
      fixture.detectChanges();
      expect(actions.setScale).toHaveBeenCalledWith({ size: 2, unit: 'm' });
      expect(el.querySelector('fieldset.scale .problem')).toBeNull();
    });
  });

  describe('the picture', () => {
    const name = (el: HTMLElement) => el.querySelector('.picture .ellipsis')?.textContent?.trim();

    it('says there is none, that the board shows its color, and where a dd2vtt map is imported', () => {
      const { el } = setup(map());
      expect(el.querySelector('.picture')?.textContent).toContain('No picture');
      expect(el.querySelector('.picture img')).toBeNull();
      expect(el.querySelector('.picture button.trash')).toBeNull();
      expect(el.textContent).toContain('The board shows its color.');
      expect(el.textContent).toContain('Import dd2vtt... is under Export and import.');
      expect(buttonIn(el, 'Import dd2vtt')).toBeUndefined(); // it is there, not here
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

  it('shows each color as a plain swatch, nothing written over it, the board color too', () => {
    const { el } = setup(map());
    const swatch = el.querySelector('button[name="backgroundColor"]') as HTMLButtonElement;
    expect(swatch.dataset['color']).toBe('#2b2d36');
    const swatches = [...el.querySelectorAll('app-color-picker button.trigger')];
    expect(swatches.length).toBeGreaterThan(1);
    expect(swatches.map((s) => s.textContent?.trim())).toEqual(swatches.map(() => ''));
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

  it('shows the size of the map in squares and has nothing to apply yet', () => {
    const { width, height, button } = setup(map());
    expect(width.value).toBe('30');
    expect(height.value).toBe('20');
    expect(button.disabled).toBe(true);
  });

  it('grows on all sides by default, keeping the centre in place', () => {
    const { emitted, width, height, button, type } = setup(map());
    type(width, '40');
    type(height, '25');
    expect(button.disabled).toBe(false);
    button.click();
    expect(emitted).toEqual([{ left: 5, top: 2, right: 5, bottom: 3 }]);
  });

  it('counts the hexes it shows on a hex map, and grows by the squares that show as many as typed', () => {
    const { fixture, el, emitted, button, type } = setup(map());
    providedBoardActions().gridShape.set('HEX_FLAT');
    fixture.detectChanges();
    const width = el.querySelector('input[aria-label="Board width in hexes"]') as HTMLInputElement;
    const height = el.querySelector(
      'input[aria-label="Board height in hexes"]',
    ) as HTMLInputElement;
    // 30 by 20 squares: flat-top hexes stand a row's height apart across, a hex's width down.
    expect([width.value, height.value]).toEqual(['35', '20']);

    type(width, '40');
    type(height, '25');
    button.click();
    // 34 squares show 40 hexes across.
    expect(emitted).toEqual([{ left: 2, top: 2, right: 2, bottom: 3 }]);
  });

  it('captions the grid of squares that picks the part of the board kept in place', () => {
    const { el } = setup(map());
    const box = el.querySelector('.anchor-box')!;
    expect(box.querySelector('.anchor-label')?.textContent?.trim()).toBe('Keep in place');
    expect(box.querySelectorAll('.anchor button.cell')).toHaveLength(9);
  });

  it('shows the square kept in place pressed, with the look of an active button', () => {
    const { el, anchor } = setup(map());
    const pressed = () =>
      [...el.querySelectorAll('.anchor button.active')].map((b) => b.getAttribute('aria-label'));
    expect(pressed()).toEqual(['Keep centre in place']);
    anchor('top left');
    expect(pressed()).toEqual(['Keep top left in place']);
    expect(
      el.querySelector('[aria-label="Keep top left in place"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('grows away from the chosen anchor, splitting whole squares around the centre', () => {
    const { emitted, width, height, button, type, anchor } = setup(map());
    type(width, '33');
    type(height, '24');

    button.click();
    anchor('top left');
    button.click();
    anchor('bottom right');
    button.click();
    anchor('top');
    button.click();

    expect(emitted).toEqual([
      { left: 1, top: 2, right: 2, bottom: 2 },
      { left: 0, top: 0, right: 3, bottom: 4 },
      { left: 3, top: 4, right: 0, bottom: 0 },
      { left: 1, top: 0, right: 2, bottom: 4 },
    ]);
  });

  it('cannot shrink the board, and says so', () => {
    const { el, emitted, width, height, button, type, hint } = setup(map());
    type(width, '29');
    type(height, '25');
    expect(button.disabled).toBe(true);
    expect(hint()).toContain('Set size can only grow the board');
    expect(el.querySelector('.problem')?.textContent).toContain('can only grow the board');
    button.click();
    expect(emitted).toEqual([]);
  });

  it('refuses sizes over the limit and empty values', () => {
    const { emitted, width, button, type } = setup(map());
    for (const bad of ['201', '', '32.5']) {
      type(width, bad);
      expect(button.disabled, bad).toBe(true);
    }
    button.click();
    expect(emitted).toEqual([]);
    type(width, '200');
    expect(button.disabled).toBe(false);
  });

  describe('fit to content', () => {
    it('grows on every side where something sticks out, by whole squares', () => {
      const { emitted, fitAndConfirm } = setup(map(), {
        minX: -100,
        minY: 10,
        maxX: 2101,
        maxY: 1540,
      });
      fitAndConfirm();
      expect(emitted).toEqual([{ left: 2, top: 0, right: 1, bottom: 2 }]);
    });

    it('measures from the corner of a board that has already grown', () => {
      const grown = { ...map(), originX: -140, originY: -70 };
      const { emitted, fitAndConfirm } = setup(grown, {
        minX: -150,
        minY: -70,
        maxX: 1900,
        maxY: 1330,
      });
      fitAndConfirm();
      expect(emitted).toEqual([{ left: 1, top: 0, right: 0, bottom: 0 }]);
    });

    it('removes whole empty rows and columns at the edges', () => {
      // 150 px empty on the left is two whole squares; 69 px on the right is less than one, so it stays.
      const { emitted, fitAndConfirm } = setup(map(), {
        minX: 150,
        minY: 700,
        maxX: 2031,
        maxY: 1050,
      });
      fitAndConfirm();
      expect(emitted).toEqual([{ left: -2, top: -10, right: 0, bottom: -5 }]);
    });

    it('grows on one side while shrinking on another', () => {
      const grown = { ...map(), originX: -140, originY: -70 };
      const { emitted, fitAndConfirm } = setup(grown, {
        minX: -280,
        minY: 0,
        maxX: 1500,
        maxY: 1330,
      });
      fitAndConfirm();
      expect(emitted).toEqual([{ left: 2, top: -1, right: -6, bottom: 0 }]);
    });

    it('always keeps at least one square', () => {
      // A dot right on a square corner would otherwise leave nothing on either side of it.
      const small = { ...map(140, 140) };
      const { emitted, fitAndConfirm } = setup(small, { minX: 70, minY: 70, maxX: 70, maxY: 70 });
      fitAndConfirm();
      expect(emitted).toEqual([{ left: -1, top: -1, right: 0, bottom: 0 }]);
    });

    it('says so when the board already fits the content', () => {
      const { fixture, emitted, fit, hint } = setup(map(), {
        minX: 0,
        minY: 0,
        maxX: 2100,
        maxY: 1400,
      });
      fit.click();
      fixture.detectChanges();
      expect(emitted).toEqual([]);
      expect(hint()).toContain('The board already fits the content.');
    });

    it('does nothing on a board with nothing placed on it, its picture not counting', () => {
      const { fixture, emitted, fit, hint, dialog } = setup(map(), null);
      fit.click();
      fixture.detectChanges();
      expect(emitted).toEqual([]);
      expect(dialog()).toBeNull();
      expect(hint()).toContain(
        'There is nothing on the board to fit it to (its picture does not count).',
      );
    });

    it('asks first, saying the size it gives, that the picture is cut off and what is forgotten', () => {
      const pictured = { ...map(), mapImageId: 'picture', fogEnabled: true };
      const { fixture, emitted, fit, dialog } = setup(pictured, {
        minX: 150,
        minY: 700,
        maxX: 2031,
        maxY: 1050,
      });
      expect(fit.textContent?.trim()).toBe('Fit to content...');
      fit.click();
      fixture.detectChanges();

      expect(emitted).toEqual([]);
      const text = dialog()?.textContent?.replace(/\s+/g, ' ');
      expect(text).toContain('Fit the board to its content?');
      expect(text).toContain('The board becomes 28 by 5 squares (now 30 by 20)');
      expect(text).toContain('PCs/NPCs, objects, walls, floors, drawings and notes');
      expect(text).toContain("The map's picture is cut off at the new edges");
      expect(text).toContain('What the PCs explored on the squares taken away is forgotten.');
    });

    it('says nothing of a picture or of forgetting when there is none and the board only grows', () => {
      // Without fog of war there is nothing explored to forget either; with it, growing forgets nothing.
      const { fixture, fit, dialog } = setup(map(), {
        minX: -100,
        minY: 10,
        maxX: 2101,
        maxY: 1540,
      });
      fit.click();
      fixture.detectChanges();
      const text = dialog()?.textContent;
      expect(text).toContain('The board becomes 33 by 22 squares (now 30 by 20)');
      expect(text).not.toContain('picture');
      expect(text).not.toContain('forgotten');
    });

    it('says nothing of forgetting without fog of war, as nothing was explored', () => {
      const { fixture, fit, dialog } = setup(map(), {
        minX: 150,
        minY: 700,
        maxX: 2031,
        maxY: 1050,
      });
      fit.click();
      fixture.detectChanges();
      expect(dialog()?.textContent).toContain('The board becomes 28 by 5 squares');
      expect(dialog()?.textContent).not.toContain('forgotten');
    });

    it('leaves the board as it is when the GM cancels', () => {
      const { fixture, emitted, fit, dialog, dialogButton } = setup(map(), {
        minX: 150,
        minY: 700,
        maxX: 2031,
        maxY: 1050,
      });
      fit.click();
      fixture.detectChanges();
      dialogButton('Cancel').click();
      fixture.detectChanges();
      expect(emitted).toEqual([]);
      expect(dialog()).toBeNull();
    });
  });

  describe('token placement', () => {
    const choices = (el: HTMLElement) => [
      ...el.querySelectorAll<HTMLInputElement>(
        'fieldset.grid [aria-label="Token placement"] input[type=radio]',
      ),
    ];

    it("comes first in Grid, Free, Half and Grid in a few words with the map's picked, and sends a new pick", () => {
      const { fixture, el } = setup(map());
      const actions = providedBoardActions();
      const placement = el.querySelector('fieldset.grid .placement')!;
      const overlay = el.querySelector('fieldset.grid input[type=checkbox]')!;
      expect(
        placement.compareDocumentPosition(overlay) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(placement.textContent).toContain('Token placement');
      expect(placement.textContent).toContain("Where everybody's tokens land when let go");

      const radios = choices(el);
      expect(radios.map((c) => c.getAttribute('aria-label'))).toEqual([
        'Free placement',
        'Half grid',
        'Grid',
      ]);
      expect(radios.map((c) => c.closest('label')?.textContent?.trim())).toEqual([
        'Free',
        'Half',
        'Grid',
      ]);
      expect(radios.map((c) => c.checked)).toEqual([true, false, false]);
      expect(radios[2].closest('label')?.title).toContain('land in the middle of a square');
      expect(radios[2].closest('label')?.title).toContain('move freely while dragged');

      radios[2].click();
      expect(actions.setTokenSnap).toHaveBeenCalledWith('GRID');

      // The map's placement comes back from the server; picking it again sends nothing.
      actions.tokenSnap.set('GRID');
      fixture.detectChanges();
      expect(choices(el).map((c) => c.checked)).toEqual([false, false, true]);
      choices(el)[2].click();
      expect(actions.setTokenSnap).toHaveBeenCalledTimes(1);
    });

    it('stays usable and unfaded while the overlay grid is off, as a picture with its own grid wants snapping', () => {
      const { el } = setup({ ...map(), showGrid: false });
      expect(el.querySelector('fieldset.grid')?.classList).toContain('off');
      const segment = choices(el)[1].closest('label')!;
      const opacity = [...el.querySelectorAll<HTMLElement>('fieldset.grid label')].find((l) =>
        l.textContent?.includes('Grid opacity'),
      )!;

      expect(getComputedStyle(opacity).opacity).toBe('0.45');
      expect(getComputedStyle(segment).opacity).not.toBe('0.45');
      expect(choices(el).some((c) => c.disabled)).toBe(false);
      choices(el)[1].click();
      expect(providedBoardActions().setTokenSnap).toHaveBeenCalledWith('HALF');
    });

    it('is not there without a map', () => {
      const { fixture, el } = setup(map());
      fixture.componentRef.setInput('map', null);
      fixture.detectChanges();
      expect(choices(el)).toEqual([]);
    });

    it('has no Half on hexes, showing a map on Half as Grid, and hints at Grid while tokens land anywhere', () => {
      const { fixture, el } = setup(map());
      const actions = providedBoardActions();
      actions.gridShape.set('HEX_FLAT');
      fixture.detectChanges();
      expect(choices(el).map((c) => c.getAttribute('aria-label'))).toEqual([
        'Free placement',
        'Grid',
      ]);
      expect(choices(el)[1].closest('label')?.title).toContain('land in the middle of a hex');
      expect(el.querySelector('fieldset.grid .placement .hint')?.textContent).toContain(
        'Pick Grid under Token placement to keep them in the hexes.',
      );

      actions.tokenSnap.set('HALF');
      fixture.detectChanges();
      expect(choices(el).map((c) => c.checked)).toEqual([false, true]);
      expect(el.querySelector('fieldset.grid .placement .hint')).toBeNull();
      // Picking Free sends it; Half stays the map's for squares again until then.
      choices(el)[0].click();
      expect(actions.setTokenSnap).toHaveBeenCalledWith('FREE');
    });
  });

  describe('grid shape', () => {
    const radios = (el: HTMLElement, label: string) => [
      ...el.querySelectorAll<HTMLInputElement>(
        `fieldset.grid [aria-label="${label}"] input[type=radio]`,
      ),
    ];

    it('comes first in Grid, squares picked on a map that never had hexes', () => {
      const { el } = setup(map());
      const shape = el.querySelector('fieldset.grid .shape')!;
      const placement = el.querySelector('fieldset.grid .placement')!;
      expect(
        shape.compareDocumentPosition(placement) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(radios(el, 'Grid shape').map((r) => r.closest('label')?.textContent?.trim())).toEqual([
        'Squares',
        'Hexes',
      ]);
      expect(radios(el, 'Grid shape').map((r) => r.checked)).toEqual([true, false]);
      // Which hexes is asked only once there are hexes.
      expect(radios(el, 'Hex orientation')).toEqual([]);
    });

    it('turns to hexes with a flat top, and back to squares', () => {
      const { fixture, el } = setup(map());
      const actions = providedBoardActions();
      radios(el, 'Grid shape')[1].click();
      expect(actions.setGridShape).toHaveBeenLastCalledWith('HEX_FLAT');

      actions.gridShape.set('HEX_POINTY');
      fixture.detectChanges();
      expect(radios(el, 'Grid shape').map((r) => r.checked)).toEqual([false, true]);
      // Hexes again keeps the hexes there are.
      radios(el, 'Grid shape')[1].click();
      expect(actions.setGridShape).toHaveBeenCalledTimes(1);
      radios(el, 'Grid shape')[0].click();
      expect(actions.setGridShape).toHaveBeenLastCalledWith('SQUARES');
    });

    it('on hexes asks which way they lie, flat or pointy top, as the picture has them', () => {
      const { fixture, el } = setup(map());
      const actions = providedBoardActions();
      actions.gridShape.set('HEX_FLAT');
      fixture.detectChanges();
      const which = radios(el, 'Hex orientation');
      expect(which.map((r) => r.closest('label')?.textContent?.trim())).toEqual([
        'Flat top',
        'Pointy top',
      ]);
      expect(which.map((r) => r.closest('label')?.querySelector('app-icon') !== null)).toEqual([
        true,
        true,
      ]);
      expect(which.map((r) => r.checked)).toEqual([true, false]);
      expect(el.querySelector('fieldset.grid .shape-note')?.textContent?.trim()).toBe(
        'Pick the one your picture has.',
      );
      which[1].click();
      expect(actions.setGridShape).toHaveBeenLastCalledWith('HEX_POINTY');
    });
  });

  it('has a Show grid lines checkbox that follows the map and reports changes', () => {
    const { fixture, el } = setup(map());
    const box = el.querySelector('fieldset.grid input[type=checkbox]') as HTMLInputElement;
    expect(box.closest('label')?.textContent?.trim()).toBe('Show grid lines');
    expect(box.closest('label')?.title).toBe(
      'Untick when the picture has its own grid; tokens still snap to it.',
    );
    expect(box.checked).toBe(true);
    const emitted: boolean[] = [];
    providedBoardActions().setGridVisible.mockImplementation((v) => emitted.push(v));

    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(emitted).toEqual([false]);

    fixture.componentRef.setInput('map', { ...map(), showGrid: false });
    fixture.detectChanges();
    expect(box.checked).toBe(false);
  });

  it('has a Dyson hatching checkbox, off until the map has it, that follows the map and reports changes', () => {
    const { fixture, el } = setup(map());
    const box = el.querySelector('input[name=hatching]') as HTMLInputElement;
    expect(box.closest('fieldset')?.querySelector('legend')?.textContent).toBe('Dyson hatching');
    // The label says what the hatching needs, floors and thin walls, in bold.
    const label = box.closest('label')!;
    expect(label.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Hatch outside floored areas enclosed by thin walls',
    );
    expect([...label.querySelectorAll('strong')].map((b) => b.textContent)).toEqual([
      'floored',
      'thin',
    ]);
    expect(box.checked).toBe(false);
    const emitted: boolean[] = [];
    providedBoardActions().setHatching.mockImplementation((v) => emitted.push(v));

    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(emitted).toEqual([true]);

    fixture.componentRef.setInput('map', { ...map(), hatching: true });
    fixture.detectChanges();
    expect(box.checked).toBe(true);
    // Not greyed with the grid: the hatching has nothing to do with it.
    fixture.componentRef.setInput('map', { ...map(), hatching: true, showGrid: false });
    fixture.detectChanges();
    expect(box.disabled).toBe(false);
  });

  it("has a Hatching color picker, the walls' colors until one is picked, and a way back to them", () => {
    const { fixture, el } = setup({ ...map(), hatching: true });
    const swatch = el.querySelector('button[name=hatchingColor]') as HTMLButtonElement;
    const note = () => el.querySelector('.hatching-note')?.textContent?.trim();
    const back = () =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === "Walls' colors",
      );
    // None picked: black to start from, and the note says the walls' colors are used.
    expect(swatch.dataset['color']).toBe('#000000');
    expect(note()).toContain('colors of the walls');
    expect(back()).toBeUndefined();

    const picked: (string | null)[] = [];
    providedBoardActions().setHatchingColor.mockImplementation((c) => picked.push(c));
    pickColor(fixture, swatch, '#3a2f25');
    expect(picked).toEqual(['#3a2f25']);

    fixture.componentRef.setInput('map', { ...map(), hatching: true, hatchingColor: '#3a2f25' });
    fixture.detectChanges();
    expect(swatch.dataset['color']).toBe('#3a2f25');
    expect(note()).toBeUndefined();
    back()!.click();
    expect(picked).toEqual(['#3a2f25', null]);

    // Greyed out while the hatching is off.
    fixture.componentRef.setInput('map', { ...map(), hatching: false, hatchingColor: '#3a2f25' });
    fixture.detectChanges();
    expect(swatch.disabled).toBe(true);
    expect(back()!.disabled).toBe(true);
  });

  it('has a Board color picker, last in Background, that follows the map and reports the chosen color', () => {
    const { fixture, el } = setup({ ...map(), backgroundColor: '#3a5f0b' });
    const picker = el.querySelector('button[name=backgroundColor]') as HTMLButtonElement;
    const background = el.querySelector('fieldset.background')!;
    expect(background.lastElementChild?.textContent?.trim()).toMatch(/^Board color/);
    expect(picker.title).toBe("Shows wherever the picture doesn't cover the board, and around it");
    expect(el.textContent).not.toContain('Background color');
    expect(picker.dataset['color']).toBe('#3a5f0b');
    const emitted: string[] = [];
    providedBoardActions().setBackgroundColor.mockImplementation((c) => emitted.push(c));

    pickColor(fixture, picker, '#000000');
    expect(emitted).toEqual(['#000000']);
  });

  it('has a Grid color picker that follows the map and reports the chosen color', () => {
    const { fixture, el } = setup({ ...map(), gridColor: '#ff8800' });
    const picker = el.querySelector('button[name=gridColor]') as HTMLButtonElement;
    expect(el.textContent).toContain('Grid color');
    expect(picker.dataset['color']).toBe('#ff8800');
    expect(picker.disabled).toBe(false);
    const emitted: string[] = [];
    providedBoardActions().setGridColor.mockImplementation((c) => emitted.push(c));

    pickColor(fixture, picker, '#0000ff');
    expect(emitted).toEqual(['#0000ff']);

    fixture.componentRef.setInput('map', { ...map(), showGrid: false, gridColor: '#00ff00' });
    fixture.detectChanges();
    expect(picker.dataset['color']).toBe('#00ff00');
    expect(picker.disabled).toBe(true); // nothing to color while the grid is hidden
  });

  it('offers the grid palette from the settings in the Grid color picker', () => {
    localStorage.clear();
    TestBed.inject(SettingsService).setPaletteColor('grid', 1, '#123456');
    const { fixture, el } = setup(map());
    (el.querySelector('button[name=gridColor]') as HTMLButtonElement).click();
    fixture.detectChanges();
    const swatches = [...el.querySelectorAll('[role=dialog] button[aria-label^="Pick "]')].map(
      (b) => b.getAttribute('aria-label')!.slice('Pick '.length),
    );
    expect(swatches).toEqual([
      DEFAULT_GRID_PALETTE[0],
      '#123456',
      ...DEFAULT_GRID_PALETTE.slice(2),
    ]);
    localStorage.clear();
  });

  describe('grid opacity', () => {
    const opacity = (el: HTMLElement) => rangeOf(el, 'Grid opacity');

    it('shows the opacity in percent and sends it as a fraction', () => {
      const { fixture, el } = setup({ ...map(), gridOpacity: 0.3 });
      expect(opacity(el).value).toBe('30');
      expect(el.textContent).toContain('Grid opacity: 30%');
      const emitted: number[] = [];
      providedBoardActions().setGridOpacity.mockImplementation((o) => emitted.push(o));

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
      expect(el.querySelector('.fit-body')?.firstElementChild).toBe(start);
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

  it('takes over a size that arrives from the server', () => {
    const { fixture, width } = setup(map());
    fixture.componentRef.setInput('map', map(2800, 1750));
    fixture.detectChanges();
    expect(width.value).toBe('40');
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
      const fixture = TestBed.createComponent(MapPanel);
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
