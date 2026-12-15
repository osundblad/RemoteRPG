import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { MapInfo, Token } from '../../core/models';
import { MapRulesPanel } from './map-rules-panel';
import { provideBoardActions } from '../../../testing/board-actions';
import { colorSwatch, pickColor } from '../../../testing/dom-helpers';

describe('MapRulesPanel', () => {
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

  it('configures fog per map, after which come light, turns and states', () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(MapRulesPanel);
    fixture.componentRef.setInput('map', map(false));
    fixture.detectChanges();
    const fogEmitted: { fogEnabled: boolean; autoRecalculateFog: boolean }[] = [];
    actions.updateFogSettings.mockImplementation((fogEnabled, autoRecalculateFog) =>
      fogEmitted.push({ fogEnabled, autoRecalculateFog }),
    );

    const root = fixture.nativeElement as HTMLElement;
    const legends = [...root.querySelectorAll('legend')].map((l) => l.textContent?.trim());
    expect(legends).toEqual(['Fog of war', 'Light', 'Turns', 'States']);
    const box = root.querySelector('[aria-label="Fog of war"]') as HTMLInputElement;
    expect(box.closest('label')?.textContent?.trim()).toMatch(/^Enable\b/);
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

  it('turns turn tracking on and off per map, off by default', () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(MapRulesPanel);
    fixture.componentRef.setInput('map', map(false));
    fixture.detectChanges();
    const emitted: boolean[] = [];
    actions.setTurnsEnabled.mockImplementation((e) => emitted.push(e));
    const box = () =>
      (fixture.nativeElement as HTMLElement).querySelector(
        '[aria-label="Track turns"]',
      ) as HTMLInputElement;

    expect(box().checked).toBe(false);
    box().checked = true;
    box().dispatchEvent(new Event('change'));
    expect(emitted).toEqual([true]);

    fixture.componentRef.setInput('map', map(false, false, true));
    fixture.detectChanges();
    expect(box().checked).toBe(true);
  });

  it('turns state tracking on and off per map, off by default', () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(MapRulesPanel);
    fixture.componentRef.setInput('map', map(false));
    fixture.detectChanges();
    const emitted: boolean[] = [];
    actions.setStatesEnabled.mockImplementation((e) => emitted.push(e));
    const box = () =>
      (fixture.nativeElement as HTMLElement).querySelector(
        '[aria-label="Track states"]',
      ) as HTMLInputElement;

    expect(box().checked).toBe(false);
    box().checked = true;
    box().dispatchEvent(new Event('change'));
    expect(emitted).toEqual([true]);

    fixture.componentRef.setInput('map', { ...map(false), statesEnabled: true });
    fixture.detectChanges();
    expect(box().checked).toBe(true);
  });

  it('keeps the turns left on states for the GM by default, once states are tracked', () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(MapRulesPanel);
    fixture.componentRef.setInput('map', map(false));
    fixture.detectChanges();
    const emitted: boolean[] = [];
    actions.setStateTurnsGmOnly.mockImplementation((e) => emitted.push(e));
    const box = () =>
      (fixture.nativeElement as HTMLElement).querySelector(
        '[aria-label="Turns left for the GM only"]',
      ) as HTMLInputElement;

    expect(box().checked).toBe(true);
    expect(box().disabled).toBe(true);
    fixture.componentRef.setInput('map', { ...map(false), statesEnabled: true });
    fixture.detectChanges();
    expect(box().disabled).toBe(false);
    box().checked = false;
    box().dispatchEvent(new Event('change'));
    expect(emitted).toEqual([false]);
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
