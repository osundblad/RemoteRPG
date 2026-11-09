import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { MapInfo, SessionSettings } from '../../core/models';
import { RulesPanel } from './rules-panel';

describe('RulesPanel', () => {
  it('emits the complete settings when one option changes', () => {
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', {
      playersMoveAnyPc: true,
      playersAddTokens: false,
      playersDraw: false,
      doorThickness: 16,
    } satisfies SessionSettings);
    fixture.componentRef.setInput('map', map(false));
    fixture.detectChanges();
    const emitted: SessionSettings[] = [];
    fixture.componentInstance.settingsChange.subscribe((s) => emitted.push(s));

    const boxes = fixture.nativeElement.querySelectorAll(
      'input[type=checkbox]',
    ) as NodeListOf<HTMLInputElement>;
    expect(boxes[0].checked).toBe(true);
    expect(boxes[1].checked).toBe(false);

    boxes[1].checked = true;
    boxes[1].dispatchEvent(new Event('change'));

    expect(emitted).toEqual([
      {
        playersMoveAnyPc: true,
        playersAddTokens: true,
        playersDraw: false,
        doorThickness: 16,
      },
    ]);
  });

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

  const rules: SessionSettings = {
    playersMoveAnyPc: false,
    playersAddTokens: false,
    playersDraw: false,
    doorThickness: 16,
  };

  it('only offers automatic recalculation once fog of war is on, and defaults it to off', () => {
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', rules);
    fixture.componentRef.setInput('map', map(false));
    fixture.detectChanges();
    const boxes = () =>
      fixture.nativeElement.querySelectorAll(
        'input[type=checkbox]',
      ) as NodeListOf<HTMLInputElement>;

    expect(boxes()[4].disabled).toBe(true);

    fixture.componentRef.setInput('map', map(true));
    fixture.detectChanges();

    expect(boxes()[4].disabled).toBe(false);
    expect(boxes()[4].checked).toBe(false);
  });

  it('configures fog per map, and leaves the campaign rules alone', () => {
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', rules);
    fixture.componentRef.setInput('map', map(false));
    fixture.detectChanges();
    const rulesEmitted: SessionSettings[] = [];
    const fogEmitted: { fogEnabled: boolean; autoRecalculateFog: boolean }[] = [];
    fixture.componentInstance.settingsChange.subscribe((s) => rulesEmitted.push(s));
    fixture.componentInstance.fogSettingsChange.subscribe((s) => fogEmitted.push(s));

    const root = fixture.nativeElement as HTMLElement;
    const legends = [...root.querySelectorAll('legend')].map((l) => l.textContent?.trim());
    expect(legends).toEqual(['Players', 'Fog of war', 'Turns', 'States']);
    const box = root.querySelector('[aria-label="Fog of war"]') as HTMLInputElement;
    expect(box.closest('label')?.textContent?.trim()).toMatch(/^Enable\b/);
    box.checked = true;
    box.dispatchEvent(new Event('change'));

    expect(fogEmitted).toEqual([{ fogEnabled: true, autoRecalculateFog: false }]);
    expect(rulesEmitted).toEqual([]);
  });

  it("sets the map's default vision, kept to whole squares from 1 to 30", () => {
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', rules);
    fixture.componentRef.setInput('map', map(true));
    fixture.detectChanges();
    const emitted: number[] = [];
    fixture.componentInstance.defaultVisionChange.subscribe((r) => emitted.push(r));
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
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', rules);
    fixture.componentRef.setInput('map', map(false));
    fixture.detectChanges();
    const emitted: boolean[] = [];
    fixture.componentInstance.turnsEnabledChange.subscribe((e) => emitted.push(e));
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
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', rules);
    fixture.componentRef.setInput('map', map(false));
    fixture.detectChanges();
    const emitted: boolean[] = [];
    fixture.componentInstance.statesEnabledChange.subscribe((e) => emitted.push(e));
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
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', rules);
    fixture.componentRef.setInput('map', map(false));
    fixture.detectChanges();
    const emitted: boolean[] = [];
    fixture.componentInstance.stateTurnsGmOnlyChange.subscribe((e) => emitted.push(e));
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

  it('has a rule for letting players draw', () => {
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', {
      playersMoveAnyPc: false,
      playersAddTokens: false,
      playersDraw: false,
      doorThickness: 16,
    } satisfies SessionSettings);
    fixture.detectChanges();
    const emitted: SessionSettings[] = [];
    fixture.componentInstance.settingsChange.subscribe((s) => emitted.push(s));

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('fieldset legend')?.textContent?.trim()).toBe('Players');
    const box = root.querySelector('fieldset [aria-label="Players can draw"]') as HTMLInputElement;
    expect(box.closest('label')?.textContent?.trim()).toBe('Can draw');
    expect(box.checked).toBe(false);
    box.checked = true;
    box.dispatchEvent(new Event('change'));

    expect(emitted[0].playersDraw).toBe(true);
  });
});
