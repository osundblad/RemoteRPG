import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MapInfo } from '../../core/models';
import { provideBoardActions } from '../../../testing/board-actions';
import { forgetMapFolds, unfoldMapParts } from '../../../testing/map-folds';
import { PlacementAreasPanel } from './placement-areas-panel';

describe('PlacementAreasPanel', () => {
  beforeEach(unfoldMapParts);
  afterEach(forgetMapFolds);

  const map = (areas: Partial<MapInfo> = {}) =>
    ({
      id: 'm1',
      originX: 0,
      originY: 0,
      worldWidth: 2100,
      worldHeight: 1400,
      ...areas,
    }) as MapInfo;

  function setup(areas: Partial<MapInfo> = {}) {
    const actions = provideBoardActions();
    const fixture = TestBed.createComponent(PlacementAreasPanel);
    fixture.componentRef.setInput('map', map(areas));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
    return { fixture, el, actions, button };
  }

  it('offers to edit the areas, which shows them on the board', () => {
    const { el, actions, button } = setup();
    expect(el.querySelector('app-sheet-section')?.getAttribute('aria-label')).toBe(
      'Placement areas',
    );

    button('Edit placement areas')!.click();

    expect(actions.setEditingAreas).toHaveBeenCalledWith(true);
  });

  it('while editing, lists the areas, resets one the map has moved, and ends with Done', () => {
    const { fixture, el, actions, button } = setup({
      npcArea: { x: 70, y: 70, width: 140, height: 140 },
    });
    actions.editingAreas.set(true);
    fixture.detectChanges();

    const rows = [...el.querySelectorAll('li')].map((li) =>
      [...li.children].map((c) => c.textContent?.trim()).join(' '),
    );
    expect(rows).toEqual(['PCs Default Reset', 'NPCs Moved Reset', 'Objects Default Reset']);
    const reset = (name: string) =>
      el.querySelector<HTMLButtonElement>(`button[aria-label="Reset the ${name} area"]`)!;
    expect(reset('PCs').disabled).toBe(true);
    reset('NPCs').click();
    expect(actions.resetPlacementArea).toHaveBeenCalledWith('npc');

    button('Done')!.click();
    expect(actions.setEditingAreas).toHaveBeenCalledWith(false);
  });

  it('is folded under whether the areas are moved or being edited', () => {
    forgetMapFolds();
    const { fixture, el, actions } = setup();
    const summary = () => el.querySelector('.summary')?.textContent?.trim();
    expect(el.querySelector('.section-body')).toBeNull();
    expect(summary()).toBe('default');
    fixture.componentRef.setInput('map', map({ pcArea: { x: 0, y: 0, width: 70, height: 70 } }));
    fixture.detectChanges();
    expect(summary()).toBe('moved');
    actions.editingAreas.set(true);
    fixture.detectChanges();
    expect(summary()).toBe('editing');
  });

  it('hides the areas when it is folded', () => {
    const { fixture, actions } = setup();
    actions.editingAreas.set(true);
    actions.setEditingAreas.mockImplementation((on) => actions.editingAreas.set(on));
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.fold')!.click();
    fixture.detectChanges();
    expect(actions.setEditingAreas).toHaveBeenCalledWith(false);
    expect(actions.editingAreas()).toBe(false);
  });

  it('hides the areas when the Map section closes', () => {
    const { fixture, actions } = setup();
    fixture.destroy();
    expect(actions.setEditingAreas).toHaveBeenCalledWith(false);
  });
});
