import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { MapInfo } from '../core/models';
import { MapTabs } from './map-tabs';

const maps: MapInfo[] = [
  {
    id: 'a',
    name: 'Town',
    mapImageId: null,
    originX: 0,
    originY: 0,
    worldWidth: 2100,
    worldHeight: 1400,
    showGrid: true,
    gridColor: '#ffffff',
    gridOpacity: 0.5,
    imageScale: 1,
    imageOffsetX: 0,
    imageOffsetY: 0,
    fogEnabled: false,
    autoRecalculateFog: false,
    revealed: true,
  },
  {
    id: 'b',
    name: 'Dungeon',
    mapImageId: null,
    originX: 0,
    originY: 0,
    worldWidth: 2100,
    worldHeight: 1400,
    showGrid: true,
    gridColor: '#ffffff',
    gridOpacity: 0.5,
    imageScale: 1,
    imageOffsetX: 0,
    imageOffsetY: 0,
    fogEnabled: false,
    autoRecalculateFog: false,
    revealed: false,
  },
];

describe('MapTabs', () => {
  function create(isGm: boolean, list: MapInfo[] = maps) {
    const fixture = TestBed.createComponent(MapTabs);
    fixture.componentRef.setInput('maps', list);
    fixture.componentRef.setInput('activeId', 'a');
    fixture.componentRef.setInput('isGm', isGm);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, root };
  }

  const tabs = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('button.name')];

  it('shows a tab per map and selects the one that is clicked', () => {
    const { fixture, root } = create(false);
    const selected: string[] = [];
    fixture.componentInstance.selected.subscribe((id) => selected.push(id));

    expect(tabs(root).map((t) => t.textContent?.trim())).toEqual(['Town', 'Dungeon']);
    expect(tabs(root)[0].getAttribute('aria-selected')).toBe('true');
    tabs(root)[1].click();

    expect(selected).toEqual(['b']);
  });

  it('gives players nothing to manage', () => {
    const { root } = create(false);
    expect(root.querySelectorAll('input[type=checkbox]')).toHaveLength(0);
    expect(root.querySelector('button.add')).toBeNull();
    expect(root.querySelector('button.close')).toBeNull();
  });

  it('lets the GM show and hide a map with the checkbox on its tab', () => {
    const { fixture, root } = create(true);
    const changes: { id: string; revealed: boolean }[] = [];
    fixture.componentInstance.revealedChange.subscribe((c) => changes.push(c));
    const boxes = [...root.querySelectorAll<HTMLInputElement>('input.reveal')];

    expect(boxes.map((b) => b.checked)).toEqual([true, false]);
    boxes[1].checked = true;
    boxes[1].dispatchEvent(new Event('change'));
    boxes[0].checked = false;
    boxes[0].dispatchEvent(new Event('change'));

    expect(changes).toEqual([
      { id: 'b', revealed: true },
      { id: 'a', revealed: false },
    ]);
  });

  it('lets the GM add, rename and delete maps, but never delete the last one', async () => {
    const { fixture, root } = create(true);
    let added = 0;
    const renamed: { id: string; name: string }[] = [];
    const removed: string[] = [];
    fixture.componentInstance.added.subscribe(() => added++);
    fixture.componentInstance.renamed.subscribe((r) => renamed.push(r));
    fixture.componentInstance.removeRequested.subscribe((m) => removed.push(m.id));

    root.querySelector<HTMLButtonElement>('button.add')!.click();
    expect(added).toBe(1);

    root.querySelectorAll<HTMLButtonElement>('button.close')[1].click();
    expect(removed).toEqual(['b']);

    tabs(root)[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();
    const input = root.querySelector<HTMLInputElement>('input.rename')!;
    input.value = '  Village ';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    expect(renamed).toEqual([{ id: 'a', name: 'Village' }]);
    expect(root.querySelector('input.rename')).toBeNull();

    const single = create(true, [maps[0]]);
    expect(single.root.querySelector('button.close')).toBeNull();
  });
});
