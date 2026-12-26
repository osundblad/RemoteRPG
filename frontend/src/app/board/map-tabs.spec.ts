import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { MapInfo } from '../core/models';
import { dataTransfer, dragEvent } from '../../testing/drag-events';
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
    sortOrder: 1,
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

  it('asks what travel map to make, and marks the tab of one', () => {
    const { fixture, root } = create(true, [maps[0], { ...maps[1], kind: 'TRAVEL' }]);
    root.querySelector<HTMLButtonElement>('app-menu.add-map button')!.click();
    fixture.detectChanges();
    expect(menuItem(root, 'Travel map...')).toBeUndefined(); // while the campaign has not turned them on
    fixture.componentRef.setInput('mayTravel', true);
    fixture.detectChanges();
    expect(root.querySelectorAll('app-icon.travel')).toHaveLength(1);
    const added = vi.fn();
    fixture.componentInstance.travelAdded.subscribe(added);
    menuItem(root, 'Travel map...').click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('app-new-travel-map-dialog button.primary')!.click();
    fixture.detectChanges();
    expect(added).toHaveBeenCalledWith(
      expect.objectContaining({ travel: expect.objectContaining({ columns: 30, rows: 20 }) }),
    );
    expect(root.querySelector('app-new-travel-map-dialog')).toBeNull();
  });

  const tabs = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('button.name')];
  const menuItem = (root: HTMLElement, text: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('app-menu.add-map [role=menuitem]')].find(
      (item) => item.textContent?.trim() === text,
    )!;
  /** Chooses a file with a file item of the + menu, as the browser's file chooser would. */
  const choose = (root: HTMLElement, inputName: string, file: File) => {
    const input = root.querySelector<HTMLInputElement>(`input[name="${inputName}"]`)!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
  };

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
    expect(root.querySelector('button.reveal')).toBeNull();
    expect(root.querySelector('button.add')).toBeNull();
    expect(root.querySelector('button.trash')).toBeNull();
  });

  it('lets the GM show and hide a map with the eye on its tab, crossed out while hidden', () => {
    const { fixture, root } = create(true);
    const changes: { id: string; revealed: boolean }[] = [];
    fixture.componentInstance.revealedChange.subscribe((c) => changes.push(c));
    const eyes = [...root.querySelectorAll<HTMLButtonElement>('button.reveal')];

    expect(eyes.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    expect(eyes.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Show Town to players',
      'Show Dungeon to players',
    ]);
    // The hidden map's eye is the one that stands out, and its tooltip says what a click does.
    expect(eyes.map((b) => b.classList.contains('off'))).toEqual([false, true]);
    expect(eyes[1].title).toBe('Hidden from players: click to show them this map');
    // After the name, not before it where a click switches maps.
    const tab = eyes[0].closest('.tab')!;
    expect([...tab.children].indexOf(eyes[0])).toBeGreaterThan(
      [...tab.children].indexOf(tab.querySelector('.name')!),
    );

    eyes[1].click();
    eyes[0].click();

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

    menuItem(root, 'Blank map').click();
    expect(added).toBe(1);

    root.querySelectorAll<HTMLButtonElement>('button.trash')[1].click();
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
    expect(single.root.querySelector('button.trash')).toBeNull();
  });

  describe('the + after the tabs', () => {
    it("is the app's usual menu, named for those who cannot see the +", () => {
      const { root } = create(true);
      const trigger = root.querySelector<HTMLButtonElement>('app-menu.add-map .menu-trigger')!;
      expect(trigger.getAttribute('aria-label')).toBe('Add map');
      expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
      expect(
        [...root.querySelectorAll('app-menu.add-map [role=menuitem]')].map((i) =>
          i.textContent?.trim(),
        ),
      ).toEqual(['Blank map', 'Import RemoteRPG map...', 'Import DD2VTT map...']);
    });

    it('hands on a RemoteRPG map file to become a new map', () => {
      const { fixture, root } = create(true);
      const files: File[] = [];
      fixture.componentInstance.importMap.subscribe((f) => files.push(f));
      const file = new File(['zip'], 'cave.rrpgmap.zip');
      choose(root, 'mapArchive', file);
      expect(files).toEqual([file]);
    });

    it('asks how to take a Universal VTT file before handing it on, and drops it when canceled', () => {
      const { fixture, root } = create(true);
      const imports: { file: File }[] = [];
      fixture.componentInstance.importVtt.subscribe((i) => imports.push(i));
      const file = new File(['{}'], 'cave.dd2vtt');
      choose(root, 'vttFile', file);
      fixture.detectChanges();
      expect(root.querySelector('app-vtt-import-dialog .file')?.textContent).toBe('cave.dd2vtt');
      expect(imports).toEqual([]);

      const press = (text: string) =>
        [...root.querySelectorAll<HTMLButtonElement>('app-vtt-import-dialog button')]
          .find((b) => b.textContent?.trim() === text)!
          .click();
      press('Import');
      fixture.detectChanges();
      expect(imports.map((i) => i.file)).toEqual([file]);
      expect(root.querySelector('app-vtt-import-dialog')).toBeNull();

      choose(root, 'vttFile', file);
      fixture.detectChanges();
      press('Cancel');
      fixture.detectChanges();
      expect(imports.length).toBe(1);
      expect(root.querySelector('app-vtt-import-dialog')).toBeNull();
    });

    it('takes no other map file while one is being imported', () => {
      const { fixture, root } = create(true);
      fixture.componentRef.setInput('importing', true);
      fixture.detectChanges();
      const imports = ['Import RemoteRPG map...', 'Import DD2VTT map...'].map((t) =>
        menuItem(root, t),
      );
      expect(imports.every((item) => item.disabled)).toBe(true);
      expect(imports[0].title).toContain('being imported');
      expect(menuItem(root, 'Blank map').disabled).toBe(false);

      fixture.componentRef.setInput('importing', false);
      fixture.detectChanges();
      expect(imports.some((item) => item.disabled)).toBe(false);
    });

    it('is not there for players', () => {
      const { root } = create(false);
      expect(root.querySelector('app-menu.add-map')).toBeNull();
    });
  });

  it('names the map in every tab tooltip, and tells the GM how to rename and move it after the name', () => {
    expect(tabs(create(false).root).map((t) => t.title)).toEqual(['Town', 'Dungeon']);
    expect(tabs(create(true).root).map((t) => t.title)).toEqual([
      'Town — double-click or F2 to rename; drag, or Alt+arrow keys, to move',
      'Dungeon — double-click or F2 to rename; drag, or Alt+arrow keys, to move',
    ]);
  });

  it('cuts a long map name short on its tab rather than widening it', () => {
    const long = { ...maps[0], name: 'The flooded crypt beneath the old chapel of Saint Ide' };
    const { root } = create(false, [long, maps[1]]);
    expect(tabs(root)[0].classList).toContain('ellipsis');
    expect(tabs(root)[0].title).toBe(long.name);
  });

  it('deletes a map with a trash can that names the map, never an X that reads as closing the tab', () => {
    const { root } = create(true);
    const trash = [...root.querySelectorAll<HTMLButtonElement>('button.trash')];
    expect(trash.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Delete map Town',
      'Delete map Dungeon',
    ]);
    expect(trash.map((b) => b.title)).toEqual(['Delete map Town', 'Delete map Dungeon']);
    expect(trash[0].querySelector('app-icon')).not.toBeNull();
    expect(trash[0].textContent?.trim()).toBe('');
  });

  it('lets the GM rename a tab from the keyboard with F2, and not a player', () => {
    const gm = create(true);
    tabs(gm.root)[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
    gm.fixture.detectChanges();
    expect(gm.root.querySelector<HTMLInputElement>('input.rename')?.value).toBe(maps[1].name);

    const player = create(false);
    tabs(player.root)[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
    player.fixture.detectChanges();
    expect(player.root.querySelector('input.rename')).toBeNull();
  });

  describe('moving tabs', () => {
    const cave: MapInfo = { ...maps[1], id: 'c', name: 'Cave', sortOrder: 2 };
    const three = [...maps, cave];
    const tabDivs = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.tab')];

    function reorders(isGm: boolean) {
      const created = create(isGm, three);
      const orders: string[][] = [];
      created.fixture.componentInstance.reordered.subscribe((o) => orders.push(o));
      return { ...created, orders };
    }

    it('lets the GM drop a tab before or after another one', () => {
      const { fixture, root, orders } = reorders(true);
      const [town, , caveTab] = tabDivs(root);
      expect(town.getAttribute('draggable')).toBe('true');
      // Each tab is 100px wide from x = 0, as far as the drop is concerned.
      tabDivs(root).forEach(
        (t) => (t.getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect),
      );

      const data = dataTransfer();
      caveTab.dispatchEvent(dragEvent('dragstart', data, { clientX: 50 }));
      town.dispatchEvent(dragEvent('dragover', data, { clientX: 10 }));
      fixture.detectChanges();
      expect(town.classList).toContain('drop-left');
      town.dispatchEvent(dragEvent('dragover', data, { clientX: 90 }));
      fixture.detectChanges();
      expect(town.classList).toContain('drop-right');
      expect(town.classList).not.toContain('drop-left');
      town.dispatchEvent(dragEvent('drop', data, { clientX: 10 }));
      fixture.detectChanges();
      expect(town.classList).not.toContain('drop-left');

      const again = dataTransfer();
      town.dispatchEvent(dragEvent('dragstart', again, { clientX: 50 }));
      caveTab.dispatchEvent(dragEvent('drop', again, { clientX: 90 }));

      expect(orders).toEqual([
        ['c', 'a', 'b'],
        ['b', 'c', 'a'],
      ]);
    });

    it('keeps the drop line while the pointer moves over the parts of a tab', () => {
      const { fixture, root } = reorders(true);
      const [town, dungeon] = tabDivs(root);
      tabDivs(root).forEach(
        (t) => (t.getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect),
      );
      const data = dataTransfer();
      dungeon.dispatchEvent(dragEvent('dragstart', data, { clientX: 50 }));
      town.dispatchEvent(dragEvent('dragover', data, { clientX: 10 }));
      town.dispatchEvent(
        dragEvent('dragleave', data, {
          clientX: 10,
          relatedTarget: town.querySelector('button.name'),
        }),
      );
      fixture.detectChanges();
      expect(town.classList).toContain('drop-left');
      town.dispatchEvent(dragEvent('dragleave', data, { clientX: 10, relatedTarget: root }));
      fixture.detectChanges();
      expect(town.classList).not.toContain('drop-left');
    });

    it('ignores drops that are not map tabs, or that change nothing', () => {
      const { root, orders } = reorders(true);
      const [town, dungeon] = tabDivs(root);
      tabDivs(root).forEach(
        (t) => (t.getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect),
      );

      const other = dataTransfer();
      other.setData('text/plain', 'b');
      town.dispatchEvent(dragEvent('drop', other, { clientX: 90 }));
      const data = dataTransfer();
      dungeon.dispatchEvent(dragEvent('dragstart', data, { clientX: 50 }));
      town.dispatchEvent(dragEvent('drop', data, { clientX: 90 }));

      expect(orders).toEqual([]);
    });

    it('lets the GM move the focused tab with Alt and the arrow keys, keeping its focus', async () => {
      const { fixture, root, orders } = reorders(true);
      const press = (tab: HTMLElement, key: string) =>
        tab.dispatchEvent(
          new KeyboardEvent('keydown', { key, altKey: true, bubbles: true, cancelable: true }),
        );

      press(tabs(root)[1], 'ArrowLeft');
      press(tabs(root)[0], 'ArrowLeft'); // already first
      press(tabs(root)[2], 'ArrowRight'); // already last
      press(tabs(root)[1], 'ArrowDown'); // tabs run left to right
      expect(orders).toEqual([['b', 'a', 'c']]);

      fixture.componentRef.setInput('maps', [three[1], three[0], three[2]]);
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve));
      expect(document.activeElement?.textContent?.trim()).toBe('Dungeon');
    });

    it('gives players fixed tabs', () => {
      const { root, orders } = reorders(false);
      expect(tabDivs(root)[0].hasAttribute('draggable')).toBe(false);
      tabs(root)[1].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true }),
      );
      // Selected text dragged out of a tab is no tab.
      const data = dataTransfer();
      tabDivs(root)[1].dispatchEvent(dragEvent('dragstart', data, { clientX: 50 }));
      tabDivs(root)[0].dispatchEvent(dragEvent('drop', data, { clientX: 10 }));
      expect(orders).toEqual([]);
    });
  });
});
