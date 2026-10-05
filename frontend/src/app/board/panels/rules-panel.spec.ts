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
      doorDepth: 16,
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
        doorDepth: 16,
      },
    ]);
  });

  const map = (fogEnabled: boolean, autoRecalculateFog = false): MapInfo => ({
    id: 'm1',
    name: 'Town',
    mapImageId: null,
    worldWidth: 2100,
    worldHeight: 1400,
    showGrid: true,
    gridColor: '#ffffff',
    gridOpacity: 0.5,
    imageScale: 1,
    imageOffsetX: 0,
    imageOffsetY: 0,
    fogEnabled,
    autoRecalculateFog,
    revealed: true,
  });

  const rules: SessionSettings = {
    playersMoveAnyPc: false,
    playersAddTokens: false,
    playersDraw: false,
    doorDepth: 16,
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

    const box = [...(fixture.nativeElement as HTMLElement).querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Fog of war'))!
      .querySelector('input') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));

    expect(fogEmitted).toEqual([{ fogEnabled: true, autoRecalculateFog: false }]);
    expect(rulesEmitted).toEqual([]);
  });

  it('has a rule for letting players draw', () => {
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', {
      playersMoveAnyPc: false,
      playersAddTokens: false,
      playersDraw: false,
      doorDepth: 16,
    } satisfies SessionSettings);
    fixture.detectChanges();
    const emitted: SessionSettings[] = [];
    fixture.componentInstance.settingsChange.subscribe((s) => emitted.push(s));

    const box = [...(fixture.nativeElement as HTMLElement).querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Players can draw'))!
      .querySelector('input') as HTMLInputElement;
    expect(box.checked).toBe(false);
    box.checked = true;
    box.dispatchEvent(new Event('change'));

    expect(emitted[0].playersDraw).toBe(true);
  });

  it('lets the GM set the door depth, emitting the complete settings', () => {
    const fixture = TestBed.createComponent(RulesPanel);
    fixture.componentRef.setInput('settings', rules);
    fixture.detectChanges();
    const emitted: SessionSettings[] = [];
    fixture.componentInstance.settingsChange.subscribe((s) => emitted.push(s));

    const depth = [...(fixture.nativeElement as HTMLElement).querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Door depth'))!
      .querySelector('input[type=range]') as HTMLInputElement;
    expect(depth.value).toBe('16');
    depth.value = '28';
    depth.dispatchEvent(new Event('input'));

    expect(emitted).toEqual([
      { playersMoveAnyPc: false, playersAddTokens: false, playersDraw: false, doorDepth: 28 },
    ]);
  });
});
