import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardGrowth, MapInfo } from '../../core/models';
import { DEFAULT_GRID_PALETTE, SettingsService } from '../../core/settings.service';
import type { BoardBox } from '../rect';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { pickColor } from '../../../testing/dom-helpers';
import { BackgroundDesigns } from '../../core/background-designs.service';
import { forgetMapFolds, unfoldMapParts } from '../../../testing/map-folds';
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

  describe('folded', () => {
    /** Each part's name and how it stands, as its heading's line reads. */
    const lines = (el: HTMLElement) =>
      [...el.querySelectorAll('app-sheet-section')].map((part) =>
        [part.querySelector('.heading'), part.querySelector('.summary')]
          .map((e) => e?.textContent?.trim() ?? '')
          .join(' · '),
      );

    it('has the grid, the size, the scale and the hatching, each folded under how it stands', () => {
      forgetMapFolds();
      const { el } = setup(map());
      expect(lines(el)).toEqual([
        'Grid · Squares · free placement',
        'Size · 30 × 20 squares',
        'Scale · 1.5 m · on the ground',
        'Dyson hatching · off',
      ]);
      expect(el.querySelector('.section-body')).toBeNull();
      expect(
        [...el.querySelectorAll('app-sheet-section')].map((p) => p.getAttribute('role')),
      ).toEqual(['group', 'group', 'group', 'group']);
    });

    it("says how the map's grid, size, scale and hatching stand as they change", () => {
      forgetMapFolds();
      const actions = providedBoardActions();
      actions.gridShape.set('HEX_POINTY');
      actions.tokenSnap.set('GRID');
      actions.square.set({ size: 1.5, unit: 'm' });
      const { el } = setup({
        ...map(),
        showGrid: false,
        hatching: true,
        highestAbove: 4,
        deepestBelow: 10,
      });
      expect(lines(el)).toEqual([
        'Grid · Hexes, pointy top · snap to grid · no lines',
        expect.stringMatching(/^Size · \d+ × \d+ hexes$/),
        'Scale · 1.5 m · up 4, down 10',
        'Dyson hatching · on',
      ]);

      actions.gridShape.set('SQUARES');
      actions.tokenSnap.set('HALF');
      actions.square.set({ size: 5, unit: 'ft' });
      const { el: again } = setup({ ...map(), highestAbove: 3 });
      expect(lines(again).slice(0, 3)).toEqual([
        'Grid · Squares · half squares',
        'Size · 30 × 20 squares',
        'Scale · 5 ft · up 3',
      ]);
    });

    it('opens a part with a click on its line, and keeps it open in this browser', () => {
      forgetMapFolds();
      const { el } = setup(map());
      (el.querySelector('app-sheet-section.grid .fold') as HTMLButtonElement).click();
      TestBed.tick();
      expect(el.querySelector('app-sheet-section.grid input[type=checkbox]')).not.toBeNull();
      const { el: later } = setup(map());
      expect(later.querySelector('app-sheet-section.grid input[type=checkbox]')).not.toBeNull();
      expect(later.querySelector('input[name=hatching]')).toBeNull();
    });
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
      expect(el.querySelector('app-sheet-section.scale .problem')?.textContent).toContain(
        'longer than 0',
      );

      commit(field(el, 'length of a square'), '2');
      fixture.detectChanges();
      expect(actions.setScale).toHaveBeenCalledWith({ size: 2, unit: 'm' });
      expect(el.querySelector('app-sheet-section.scale .problem')).toBeNull();
    });
  });

  it('shows each color as a plain swatch, nothing written over it', () => {
    const { el } = setup(map());
    const swatches = [...el.querySelectorAll('app-color-picker button.trigger')];
    expect(swatches.length).toBeGreaterThan(1);
    expect(swatches.map((s) => s.textContent?.trim())).toEqual(swatches.map(() => ''));
  });

  it('shows the size of the map in squares and has nothing to apply yet', () => {
    const { width, height, button } = setup(map());
    expect(width.value).toBe('30');
    expect(height.value).toBe('20');
    expect(button.disabled).toBe(true);
  });

  it('grows on all sides by default, keeping the center in place', () => {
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
    expect(pressed()).toEqual(['Keep center in place']);
    anchor('top left');
    expect(pressed()).toEqual(['Keep top left in place']);
    expect(
      el.querySelector('[aria-label="Keep top left in place"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('grows away from the chosen anchor, splitting whole squares around the center', () => {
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
        left: -100,
        top: 10,
        right: 2101,
        bottom: 1540,
      });
      fitAndConfirm();
      expect(emitted).toEqual([{ left: 2, top: 0, right: 1, bottom: 2 }]);
    });

    it('measures from the corner of a board that has already grown', () => {
      const grown = { ...map(), originX: -140, originY: -70 };
      const { emitted, fitAndConfirm } = setup(grown, {
        left: -150,
        top: -70,
        right: 1900,
        bottom: 1330,
      });
      fitAndConfirm();
      expect(emitted).toEqual([{ left: 1, top: 0, right: 0, bottom: 0 }]);
    });

    it('removes whole empty rows and columns at the edges', () => {
      // 150 px empty on the left is two whole squares; 69 px on the right is less than one, so it stays.
      const { emitted, fitAndConfirm } = setup(map(), {
        left: 150,
        top: 700,
        right: 2031,
        bottom: 1050,
      });
      fitAndConfirm();
      expect(emitted).toEqual([{ left: -2, top: -10, right: 0, bottom: -5 }]);
    });

    it('grows on one side while shrinking on another', () => {
      const grown = { ...map(), originX: -140, originY: -70 };
      const { emitted, fitAndConfirm } = setup(grown, {
        left: -280,
        top: 0,
        right: 1500,
        bottom: 1330,
      });
      fitAndConfirm();
      expect(emitted).toEqual([{ left: 2, top: -1, right: -6, bottom: 0 }]);
    });

    it('always keeps at least one square', () => {
      // A dot right on a square corner would otherwise leave nothing on either side of it.
      const small = { ...map(140, 140) };
      const { emitted, fitAndConfirm } = setup(small, { left: 70, top: 70, right: 70, bottom: 70 });
      fitAndConfirm();
      expect(emitted).toEqual([{ left: -1, top: -1, right: 0, bottom: 0 }]);
    });

    it('says so when the board already fits the content', () => {
      const { fixture, emitted, fit, hint } = setup(map(), {
        left: 0,
        top: 0,
        right: 2100,
        bottom: 1400,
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
        left: 150,
        top: 700,
        right: 2031,
        bottom: 1050,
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
        left: -100,
        top: 10,
        right: 2101,
        bottom: 1540,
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
        left: 150,
        top: 700,
        right: 2031,
        bottom: 1050,
      });
      fit.click();
      fixture.detectChanges();
      expect(dialog()?.textContent).toContain('The board becomes 28 by 5 squares');
      expect(dialog()?.textContent).not.toContain('forgotten');
    });

    it('leaves the board as it is when the GM cancels', () => {
      const { fixture, emitted, fit, dialog, dialogButton } = setup(map(), {
        left: 150,
        top: 700,
        right: 2031,
        bottom: 1050,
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
        'app-sheet-section.grid [aria-label="Token placement"] input[type=radio]',
      ),
    ];

    it("comes first in Grid, Free, Half and Grid in a few words with the map's picked, and sends a new pick", () => {
      const { fixture, el } = setup(map());
      const actions = providedBoardActions();
      const placement = el.querySelector('app-sheet-section.grid .placement')!;
      const overlay = el.querySelector('app-sheet-section.grid input[type=checkbox]')!;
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
      expect(el.querySelector('app-sheet-section.grid')?.classList).toContain('off');
      const segment = choices(el)[1].closest('label')!;
      const opacity = [...el.querySelectorAll<HTMLElement>('app-sheet-section.grid label')].find(
        (l) => l.textContent?.includes('Grid opacity'),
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
      expect(el.querySelector('app-sheet-section.grid .placement .hint')?.textContent).toContain(
        'Pick Grid under Token placement to keep them in the hexes.',
      );

      actions.tokenSnap.set('HALF');
      fixture.detectChanges();
      expect(choices(el).map((c) => c.checked)).toEqual([false, true]);
      expect(el.querySelector('app-sheet-section.grid .placement .hint')).toBeNull();
      // Picking Free sends it; Half stays the map's for squares again until then.
      choices(el)[0].click();
      expect(actions.setTokenSnap).toHaveBeenCalledWith('FREE');
    });
  });

  describe('grid shape', () => {
    const radios = (el: HTMLElement, label: string) => [
      ...el.querySelectorAll<HTMLInputElement>(
        `app-sheet-section.grid [aria-label="${label}"] input[type=radio]`,
      ),
    ];

    it('comes first in Grid, squares picked on a map that never had hexes', () => {
      const { el } = setup(map());
      const shape = el.querySelector('app-sheet-section.grid .shape')!;
      const placement = el.querySelector('app-sheet-section.grid .placement')!;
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
      expect(el.querySelector('app-sheet-section.grid .shape-note')?.textContent?.trim()).toBe(
        'Pick the one your picture has.',
      );
      which[1].click();
      expect(actions.setGridShape).toHaveBeenLastCalledWith('HEX_POINTY');
    });
  });

  it('has a Show grid lines checkbox that follows the map and reports changes', () => {
    const { fixture, el } = setup(map());
    const box = [
      ...el.querySelectorAll<HTMLInputElement>('app-sheet-section.grid input[type=checkbox]'),
    ].find((b) => b.closest('label')?.textContent?.trim() === 'Show grid lines')!;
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

  it("has a Walls stop players' tokens checkbox under the placement, that follows the map and reports changes", () => {
    const { fixture, el } = setup(map());
    const box = el.querySelector('input[name=walls-stop-tokens]') as HTMLInputElement;
    expect(box.closest('label')?.textContent?.trim()).toBe("Walls stop players' tokens");
    expect(box.closest('label')?.title).toBe(
      "Players' tokens stop at walls, closed doors and windows when dragged across them. Your own drags pass, unless you turn on Walls stop my drags in Play.",
    );
    expect(box.checked).toBe(false); // a map from before the option
    const summary = () => el.querySelector('app-sheet-section.grid .summary')?.textContent?.trim();
    expect(summary()).not.toContain('walls stop players');

    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(providedBoardActions().setWallsStopTokens).toHaveBeenCalledExactlyOnceWith(true);

    fixture.componentRef.setInput('map', { ...map(), wallsStopTokens: true });
    fixture.detectChanges();
    expect(box.checked).toBe(true);
    expect(summary()).toBe('Squares · free placement · walls stop players');
  });

  it("has a Players' tokens go round walls checkbox under it while walls stop them, on unless the map says no", () => {
    const { fixture, el } = setup(map());
    const box = () => el.querySelector('input[name=walls-route-tokens]') as HTMLInputElement | null;
    expect(box()).toBeNull(); // walls let the tokens through: nothing to go round

    fixture.componentRef.setInput('map', { ...map(), wallsStopTokens: true });
    fixture.detectChanges();
    expect(box()!.closest('label')?.textContent?.trim()).toBe("Players' tokens go round walls");
    expect(box()!.closest('label')?.title).toBe(
      'A token dragged past a wall takes the shortest way round the walls the player knows; a closed door still stops it.',
    );
    expect(box()!.checked).toBe(true);

    box()!.checked = false;
    box()!.dispatchEvent(new Event('change'));
    expect(providedBoardActions().setWallsRouteTokens).toHaveBeenCalledExactlyOnceWith(false);
    fixture.componentRef.setInput('map', {
      ...map(),
      wallsStopTokens: true,
      wallsRouteTokens: false,
    });
    fixture.detectChanges();
    expect(box()!.checked).toBe(false);
  });

  it('has a Dyson hatching checkbox, off until the map has it, that follows the map and reports changes', () => {
    const { fixture, el } = setup(map());
    const box = el.querySelector('input[name=hatching]') as HTMLInputElement;
    expect(box.closest('app-sheet-section')?.getAttribute('aria-label')).toBe('Dyson hatching');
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
    // Not grayed with the grid: the hatching has nothing to do with it.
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

    // Grayed out while the hatching is off.
    fixture.componentRef.setInput('map', { ...map(), hatching: false, hatchingColor: '#3a2f25' });
    fixture.detectChanges();
    expect(swatch.disabled).toBe(true);
    expect(back()!.disabled).toBe(true);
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
    unfoldMapParts();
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

  it('takes over a size that arrives from the server', () => {
    const { fixture, width } = setup(map());
    fixture.componentRef.setInput('map', map(2800, 1750));
    fixture.detectChanges();
    expect(width.value).toBe('40');
  });
});
