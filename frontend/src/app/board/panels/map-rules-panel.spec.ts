import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MapInfo, Token } from '../../core/models';
import { MapRulesPanel } from './map-rules-panel';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { colorSwatch, pickColor } from '../../../testing/dom-helpers';
import { forgetMapFolds, unfoldMapParts } from '../../../testing/map-folds';

describe('MapRulesPanel', () => {
  beforeEach(unfoldMapParts);
  afterEach(forgetMapFolds);

  const map = (fogEnabled: boolean, autoRecalculateFog = false, turnsEnabled = false): MapInfo => ({
    id: 'm1',
    name: 'Town',
    mapImageId: null,
    originX: 0,
    originY: 0,
    worldWidth: 2100,
    worldHeight: 1400,
    showGrid: true,
    gridColor: '#ffffff',
    backgroundColor: '#2b2d36',
    gridOpacity: 0.5,
    imageScale: 1,
    imageOffsetX: 0,
    imageOffsetY: 0,
    fogEnabled,
    autoRecalculateFog,
    defaultVisionRadius: 6,
    turnsEnabled,
    turn: 1,
    statesEnabled: false,
    stateTurnsGmOnly: true,
    sortOrder: 0,
    revealed: true,
  });

  it('only offers automatic recalculation once fog of war is on, and defaults it to off', () => {
    provideBoardActions();
    const fixture = TestBed.createComponent(MapRulesPanel);
    fixture.componentRef.setInput('map', map(false));
    fixture.detectChanges();
    const auto = () =>
      (fixture.nativeElement as HTMLElement).querySelector(
        '[aria-label="Auto Update FoW"]',
      ) as HTMLInputElement;

    expect(auto().disabled).toBe(true);

    fixture.componentRef.setInput('map', map(true));
    fixture.detectChanges();

    expect(auto().disabled).toBe(false);
    expect(auto().checked).toBe(false);
  });

  it('offers exploring along the way under auto update while that is on, itself on unless turned off', () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(MapRulesPanel);
    const box = (shown: MapInfo) => {
      fixture.componentRef.setInput('map', shown);
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
        '[aria-label="Explore along the way"]',
      );
    };
    expect(box(map(true))).toBeNull();
    expect(box(map(false, true))).toBeNull();
    expect(box({ ...map(true, true), exploreAlongWay: false })!.checked).toBe(false);
    const on = box(map(true, true))!;
    expect(on.checked).toBe(true);

    on.checked = false;
    on.dispatchEvent(new Event('change'));
    expect(actions.setExploreAlongWay).toHaveBeenCalledWith(false);
  });

  it('configures fog per map, after which comes light', () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(MapRulesPanel);
    fixture.componentRef.setInput('map', map(false));
    fixture.detectChanges();
    const fogEmitted: { fogEnabled: boolean; autoRecalculateFog: boolean }[] = [];
    actions.updateFogSettings.mockImplementation((fogEnabled, autoRecalculateFog) =>
      fogEmitted.push({ fogEnabled, autoRecalculateFog }),
    );

    const root = fixture.nativeElement as HTMLElement;
    const parts = [...root.querySelectorAll('app-sheet-section')].map((p) =>
      p.getAttribute('aria-label'),
    );
    expect(parts).toEqual(['Fog of war', 'Light']);
    const box = root.querySelector('input[aria-label="Fog of war"]') as HTMLInputElement;
    // On the heading's line, to switch while folded.
    expect(box.closest('.section-head')).not.toBeNull();
    expect(box.closest('label')?.textContent?.trim()).toMatch(/^On\b/);
    box.checked = true;
    box.dispatchEvent(new Event('change'));

    expect(fogEmitted).toEqual([{ fogEnabled: true, autoRecalculateFog: false }]);
  });

  it("shows how far the default vision reaches in the map's unit", () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(MapRulesPanel);
    fixture.componentRef.setInput('map', map(true));
    fixture.detectChanges();
    const label = () =>
      (fixture.nativeElement as HTMLElement)
        .querySelector('[aria-label="Default vision"]')!
        .closest('label')!
        .querySelector('span')!
        .textContent!.replace(/\s+/g, ' ')
        .trim();
    expect(label()).toMatch(/^Default vision \(squares\) · 9 mThe vision a PC/);

    actions.square.set({ size: 1, unit: '' });
    fixture.detectChanges();
    expect(label()).toMatch(/^Default vision \(squares\) The vision a PC/);

    actions.gridShape.set('HEX_POINTY');
    fixture.detectChanges();
    expect(label()).toMatch(/^Default vision \(hexes\) The vision a PC/);
  });

  it("sets the map's default vision, kept to whole squares from 1 to 30", () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(MapRulesPanel);
    fixture.componentRef.setInput('map', map(true));
    fixture.detectChanges();
    const emitted: number[] = [];
    actions.setDefaultVision.mockImplementation((r) => emitted.push(r));
    const field = (fixture.nativeElement as HTMLElement).querySelector(
      '[aria-label="Default vision"]',
    ) as HTMLInputElement;
    const enter = (value: string) => {
      field.value = value;
      field.dispatchEvent(new Event('change'));
    };

    expect(field.value).toBe('6');
    enter('12');
    enter('99');
    enter('0');
    enter('6');
    enter('');

    expect(emitted).toEqual([12, 30, 1]);
    expect(field.value).toBe('6');
  });

  describe('folded', () => {
    /** Each part's name, how it stands, its box on the heading's line and whether it is open. */
    const lines = (root: HTMLElement) =>
      [...root.querySelectorAll('app-sheet-section')].map((part) => {
        const summary = part.querySelector('.summary')?.textContent?.trim();
        const box = part.querySelector<HTMLInputElement>('.section-head input[type=checkbox]');
        return (
          `${part.querySelector('.heading')?.textContent?.trim()}` +
          (summary ? ` · ${summary}` : '') +
          (box?.checked ? ' [x]' : ' [ ]') +
          (part.querySelector('.section-body') ? ' (open)' : '')
        );
      });
    function setup(info: MapInfo) {
      forgetMapFolds();
      TestBed.resetTestingModule();
      provideBoardActions();
      const fixture = TestBed.createComponent(MapRulesPanel);
      fixture.componentRef.setInput('map', info);
      fixture.detectChanges();
      return { fixture, root: fixture.nativeElement as HTMLElement };
    }

    it('opens fog of war and light while they are on, as a GM changes them during play', () => {
      expect(lines(setup(map(false)).root)).toEqual(['Fog of war [ ]', 'Light [ ]']);
      expect(lines(setup(map(true)).root)).toEqual(['Fog of war [x] (open)', 'Light [ ]']);
      expect(lines(setup({ ...map(true, true), dark: true }).root)).toEqual([
        'Fog of war · auto update [x] (open)',
        'Light [x] (open)',
      ]);
    });

    it('switches fog of war and dark on its heading line, folded or not', () => {
      const { fixture, root } = setup(map(false));
      const actions = providedBoardActions();
      const box = (label: string) =>
        root.querySelector<HTMLInputElement>(`.section-head input[aria-label="${label}"]`)!;
      box('Fog of war').click();
      fixture.detectChanges();
      expect(actions.updateFogSettings).toHaveBeenCalledWith(true, false);
      box('Dark map').click();
      fixture.detectChanges();
      expect(actions.setMapLight).toHaveBeenCalledWith(expect.objectContaining({ dark: true }));
      // A click on a box is not one on the line: neither part folded out.
      expect(lines(root).filter((line) => line.endsWith('(open)'))).toEqual([]);
      expect(root.querySelector('.section-body')).toBeNull();
    });

    it('says everything is lit while the map is not dark', () => {
      const { fixture, root } = setup(map(false));
      root.querySelectorAll<HTMLButtonElement>('app-sheet-section .fold')[1].click();
      fixture.detectChanges();
      expect(root.textContent).toContain('Everything on the map is lit.');
    });

    it('stays open while its box is unticked, and starts as the next map has it', () => {
      const { fixture, root } = setup(map(true));
      fixture.componentRef.setInput('map', map(false));
      fixture.detectChanges();
      expect(lines(root)[0]).toBe('Fog of war [ ] (open)');

      fixture.componentRef.setInput('map', { ...map(false), id: 'm2' });
      fixture.detectChanges();
      expect(lines(root)[0]).toBe('Fog of war [ ]');
      fixture.componentRef.setInput('map', { ...map(true), id: 'm3' });
      fixture.detectChanges();
      expect(lines(root)[0]).toBe('Fog of war [x] (open)');
    });

    it('keeps a part folded or open as the GM left it, whatever the map', () => {
      const { fixture, root } = setup(map(true));
      (root.querySelector('app-sheet-section .fold') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(lines(root)[0]).toBe('Fog of war [x]');
      fixture.componentRef.setInput('map', { ...map(true), id: 'm2' });
      fixture.detectChanges();
      expect(lines(root)[0]).toBe('Fog of war [x]');
    });

    it('says which PCs see nothing while fog of war is folded', () => {
      const { fixture, root } = setup(map(true));
      (root.querySelector('app-sheet-section .fold') as HTMLButtonElement).click();
      fixture.componentRef.setInput('pcsWithoutVision', [
        { id: 'a', label: 'Ada', type: 'PC', visionRadius: 0 } as Token,
      ]);
      fixture.detectChanges();
      expect(root.querySelector('.section-body')).toBeNull();
      expect(root.querySelector('[role=status]')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        'Ada sees nothing: vision is off.',
      );
      expect(root.textContent).toContain('Activate all (6 squares)');
    });
  });

  describe('with fog of war on', () => {
    const pc = (id: string, label: string, visionRadius: number) =>
      ({ id, label, type: 'PC', visionRadius }) as Token;

    it('names the PCs that see nothing, and activates their vision at once', () => {
      const actions = provideBoardActions();
      const fixture = TestBed.createComponent(MapRulesPanel);
      fixture.componentRef.setInput('map', map(true));
      fixture.componentRef.setInput('pcsWithoutVision', [pc('a', 'Ada', 0), pc('b', 'Bo', 0)]);
      fixture.detectChanges();
      const activated: (readonly string[])[] = [];
      actions.activateVision.mockImplementation((ids) => activated.push(ids));
      const root = fixture.nativeElement as HTMLElement;

      expect(root.querySelector('[role=status]')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        'Ada and Bo see nothing: vision is off.',
      );
      const button = [...root.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Activate all'),
      )!;
      expect(button.textContent?.trim()).toBe('Activate all (6 squares)');
      button.click();
      expect(activated).toEqual([['a', 'b']]);
    });

    it('tells to drag the PCs to their start first while nobody sees and all are in the corner', () => {
      const actions = provideBoardActions();
      actions.visionPlace.mockReturnValue('CORNER');
      const fixture = TestBed.createComponent(MapRulesPanel);
      const root = fixture.nativeElement as HTMLElement;
      const hint = () => root.querySelector('[role=status]')?.textContent?.replace(/\s+/g, ' ');
      fixture.componentRef.setInput('map', map(true));
      fixture.componentRef.setInput('pcsWithoutVision', [pc('a', 'Ada', 0), pc('b', 'Bo', 0)]);
      fixture.detectChanges();
      expect(hint()).toContain(
        'Ada and Bo see nothing: vision is off. Drag them to where they start first, or the players explore the corner.',
      );
      expect(root.textContent).toContain('Activate here (6 squares)');

      fixture.componentRef.setInput('pcsWithoutVision', [pc('a', 'Ada', 0)]);
      fixture.detectChanges();
      expect(hint()).toContain('Drag Ada to the start first');
    });

    it('says whom Activate all brings to the party', () => {
      const actions = provideBoardActions();
      actions.visionPlace.mockImplementation((id) => (id === 'b' ? 'PARTY' : null));
      const fixture = TestBed.createComponent(MapRulesPanel);
      fixture.componentRef.setInput('map', map(true));
      fixture.componentRef.setInput('pcsWithoutVision', [pc('a', 'Ada', 0), pc('b', 'Bo', 0)]);
      fixture.detectChanges();
      const button = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(
        (b) => b.textContent?.includes('Activate all'),
      )!;
      expect(button.title).toBe('Brings Bo to the party first');
    });

    it('asks before forgetting what the players explored', () => {
      const actions = provideBoardActions();
      const fixture = TestBed.createComponent(MapRulesPanel);
      fixture.componentRef.setInput('map', map(true));
      fixture.detectChanges();
      let resets = 0;
      actions.resetExploration.mockImplementation(() => resets++);
      const root = fixture.nativeElement as HTMLElement;
      const button = (text: string) =>
        [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

      expect(root.querySelector('[role=status]')).toBeNull(); // every PC sees
      button('Reset explored areas...').click();
      fixture.detectChanges();
      expect(root.querySelector('[role=dialog]')?.textContent).toContain('This cannot be undone.');
      expect(resets).toBe(0);
      button('Reset').click();
      fixture.detectChanges();
      expect(resets).toBe(1);
      expect(root.querySelector('[role=dialog]')).toBeNull();
    });

    it('offers neither without fog', () => {
      provideBoardActions();
      const fixture = TestBed.createComponent(MapRulesPanel);
      fixture.componentRef.setInput('map', map(false));
      fixture.componentRef.setInput('pcsWithoutVision', [pc('a', 'Ada', 0)]);
      fixture.detectChanges();
      const text = (fixture.nativeElement as HTMLElement).textContent;
      expect(text).not.toContain('Activate all');
      expect(text).not.toContain('Reset explored areas');
    });
  });

  it('makes the map dark, and sets how it looks then', () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(MapRulesPanel);
    fixture.componentRef.setInput('map', map(true));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const box = (label: string) => el.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
    expect(box('Picture already lit')).toBeNull();

    box('Dark map').click();
    const light = { dark: true, ambientLight: '#1c1e2c', ambientSight: 25, bakedLighting: false };
    expect(actions.setMapLight).toHaveBeenLastCalledWith(light);

    fixture.componentRef.setInput('map', { ...map(true), dark: true, ambientLight: '#000000' });
    fixture.detectChanges();
    box('Picture already lit').click();
    expect(actions.setMapLight).toHaveBeenLastCalledWith({
      ...light,
      ambientLight: '#000000',
      bakedLighting: true,
    });
    pickColor(fixture, colorSwatch(el, 'Ambient light'), '#141414');
    expect(actions.setMapLight).toHaveBeenLastCalledWith({ ...light, ambientLight: '#141414' });
  });

  it('says what the PCs see by the ambient light, and sets how bright it must be', () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(MapRulesPanel);
    const el = fixture.nativeElement as HTMLElement;
    const show = (ambientLight: string, ambientSight?: number) => {
      fixture.componentRef.setInput('map', {
        ...map(true),
        dark: true,
        ambientLight,
        ambientSight,
      });
      fixture.detectChanges();
      return el.textContent;
    };
    expect(show('#141414')).toContain('is 8%: without lights the PCs see only by dark sight.');
    expect(show('#39456b')).toContain('is 27%: without lights the PCs see half their vision.');
    expect(show('#39456b', 30)).toContain('only by dark sight.');

    const input = el.querySelector('input[name=ambientSight]') as HTMLInputElement;
    expect(input.value).toBe('30');
    input.value = '120';
    input.dispatchEvent(new Event('change'));
    expect(actions.setMapLight).toHaveBeenLastCalledWith(
      expect.objectContaining({ ambientLight: '#39456b', ambientSight: 100 }),
    );
    input.value = '';
    input.dispatchEvent(new Event('change'));
    expect(actions.setMapLight).toHaveBeenCalledTimes(1);
  });
});
