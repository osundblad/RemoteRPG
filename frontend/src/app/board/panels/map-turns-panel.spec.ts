import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MapInfo } from '../../core/models';
import { provideBoardActions } from '../../../testing/board-actions';
import { forgetMapFolds, unfoldMapParts } from '../../../testing/map-folds';
import { MapTurnsPanel } from './map-turns-panel';

describe('MapTurnsPanel', () => {
  beforeEach(unfoldMapParts);
  afterEach(forgetMapFolds);

  const map = (fogEnabled = false, autoRecalculateFog = false, turnsEnabled = false): MapInfo => ({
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

  it('is folded under what the map tracks, as it is set once a map', () => {
    forgetMapFolds();
    provideBoardActions();
    const fixture = TestBed.createComponent(MapTurnsPanel);
    const root = fixture.nativeElement as HTMLElement;
    const line = () =>
      `${root.querySelector('.heading')?.textContent?.trim()} · ${root.querySelector('.summary')?.textContent?.trim()}`;
    fixture.componentRef.setInput('map', map());
    fixture.detectChanges();
    expect(line()).toBe('Turns and states · off');
    expect(root.querySelector('app-sheet-section')?.getAttribute('aria-label')).toBe(
      'Turns and states',
    );
    expect(root.querySelector('[aria-label="Track turns"]')).toBeNull();

    fixture.componentRef.setInput('map', { ...map(false, false, true), turn: 3 });
    fixture.detectChanges();
    expect(line()).toBe('Turns and states · turn 3');
    fixture.componentRef.setInput('map', { ...map(false, false, true), statesEnabled: true });
    fixture.detectChanges();
    expect(line()).toBe('Turns and states · turn 1, states');
    fixture.componentRef.setInput('map', { ...map(), statesEnabled: true });
    fixture.detectChanges();
    expect(line()).toBe('Turns and states · states');
  });

  it('turns turn tracking on and off per map, off by default', () => {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(MapTurnsPanel);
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
    const fixture = TestBed.createComponent(MapTurnsPanel);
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
    const fixture = TestBed.createComponent(MapTurnsPanel);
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
});
