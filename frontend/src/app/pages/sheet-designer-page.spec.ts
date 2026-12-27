import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { CharacterSheet, SheetLayout, SheetLayoutNode } from '../core/models';
import { column, part, placedParts, row } from '../core/sheet-layout';
import { SheetDesignerPage } from './sheet-designer-page';
import { DESIGNER_LAYOUT_KEY } from './sheet-designer/designer-layout';
import { NoticeService } from '../ui/notices';

/** What was told in notices, kind and words. */
function told(): string[] {
  return TestBed.inject(NoticeService)
    .notices()
    .map((n) => `${n.kind}: ${n.text}`);
}

describe('SheetDesignerPage', () => {
  let saveSheetLayouts: ReturnType<typeof vi.fn>;
  let ensureSheets: ReturnType<typeof vi.fn>;
  let otherSheetLayouts: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.removeItem(DESIGNER_LAYOUT_KEY);
    saveSheetLayouts = vi.fn(async () => undefined);
    ensureSheets = vi.fn(async () => undefined);
    otherSheetLayouts = vi.fn(async () => []);
  });

  const orcSheet: CharacterSheet = {
    characterId: 'c1',
    tokenIds: ['t1'],
    stats: [{ statId: 's1', value: 17 }],
    skills: [],
    total: null,
    locations: [],
  };

  async function create(sheetLayout: SheetLayout | null = null) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ...provideBoardStore({
          board: signal({
            sessionName: 'Sasserine',
            stats: [
              { id: 's1', name: 'Strength', abbreviation: 'STR' },
              { id: 's2', name: 'Power', abbreviation: 'POW' },
            ],
            skills: [
              { id: 'g', name: 'Combat', group: true },
              { id: 'k', name: 'Sword', group: false },
            ],
            hitPoints: {
              enabled: true,
              totalHpUsed: true,
              hitLocationsUsed: false,
              locationsReduceTotal: false,
              tables: [],
            },
            derivedValues: [{ name: 'Move', section: 'none', formula: '8' }],
            fields: [{ key: 'ras', label: 'Ras' }],
            gear: [],
            maps: [
              {
                tokens: [
                  { id: 't1', label: 'Orc', type: 'NPC', characterId: 'c1' },
                  { id: 't2', label: 'Alva', type: 'PC', characterId: 'c2' },
                ],
              },
            ],
            sheetLayout,
          }),
          sheets: signal([orcSheet, { ...orcSheet, characterId: 'c2', tokenIds: ['t2'] }]),
          ensureSheets,
          saveSheetLayouts,
          otherSheetLayouts,
        }),
      ],
    });
    const fixture = TestBed.createComponent(SheetDesignerPage);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    await settle();
    const page = fixture.componentInstance as unknown as {
      draft: () => SheetLayout;
      hasUnsavedChanges(): boolean;
    };
    const canvas = root.querySelector<HTMLElement>('.canvas')!;
    const node = (id: string) => canvas.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;
    /** A button by its words, or an icon's by its accessible name. */
    const button = (label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
      )!;
    /** An item of the Import / Export menu, by its words, opening the menu first as a click does. */
    const menuItem = async (label: string) => {
      root.querySelector<HTMLButtonElement>('app-menu .menu-trigger')!.click();
      await settle();
      return [...root.querySelectorAll<HTMLButtonElement>('app-menu [role=menuitem]')].find(
        (b) => b.textContent?.trim() === label,
      )!;
    };
    /** What the bar at the top of the properties says is chosen. */
    const chosen = () => root.querySelector('app-selection-bar .name')?.textContent?.trim();
    const paletteItem = (label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('app-designer-palette button.item')].find((b) =>
        b.textContent?.replace('✓', '').trim().startsWith(label),
      )!;
    const press = async (key: string, more: KeyboardEventInit = {}) => {
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...more }));
      await settle();
    };
    const ids = () => page.draft().children.map((n: SheetLayoutNode) => n.id);
    return {
      fixture,
      root,
      settle,
      page,
      canvas,
      node,
      button,
      menuItem,
      chosen,
      paletteItem,
      press,
      ids,
    };
  }

  it('keeps the tab row for what is seen, and the actions on both layouts in the page header', async () => {
    const { root, settle } = await create();
    const tabRow = root.querySelector('.tab-row')!;
    // The tabs and the shown tab's layout as a whole beside them, then what is seen (the character the layouts are
    // drawn with, Preview).
    expect([...tabRow.children].map((c) => c.tagName.toLowerCase() + ' ' + c.className)).toEqual([
      'app-tabs ',
      'div tab-layout',
      'div view',
    ]);
    expect(tabRow.querySelector('.tab-layout')?.textContent?.trim()).toBe('Default layout');
    expect(
      [...tabRow.querySelectorAll('.view button')].map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Preview']);
    // The tab list holds its tabs only, and names the part it switches.
    const list = tabRow.querySelector('[role=tablist]')!;
    expect(list.getAttribute('aria-label')).toBe('Which layout');
    expect([...list.children].map((c) => c.getAttribute('role'))).toEqual(['tab', 'tab']);
    const panel = root.querySelector('[role=tabpanel]')!;
    expect(panel.getAttribute('aria-labelledby')).toBe(list.children[0].id);
    // The main bar, for both layouts: Undo and Redo as icons, what is seldom needed in a menu, Revert and Save.
    const bar = root.querySelector('app-page-header app-save-bar.main-bar')!;
    expect(
      [...bar.querySelectorAll(':scope > .edit button')].map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Undo', 'Redo']);
    expect([...bar.querySelectorAll(':scope > button')].map((b) => b.textContent?.trim())).toEqual([
      'Revert',
      'Save',
    ]);
    const menu = bar.querySelector<HTMLElement>('app-menu [role=menu]')!;
    expect(menu.hidden).toBe(true);
    bar.querySelector<HTMLButtonElement>('app-menu .menu-trigger')!.click();
    await settle();
    expect(menu.hidden).toBe(false);
    expect(
      [...menu.querySelectorAll('[role=group]')].map((g) => g.getAttribute('aria-label')),
    ).toEqual(['Start from a template']);
    const items = [...menu.querySelectorAll('[role=menuitem]')].map((b) => b.textContent?.trim());
    expect(items.slice(-2)).toEqual(['Download layout', 'Upload layout']);
    expect(items).toContain('Compact panel: stats, hit points and weapons');
    // Nothing chosen: nothing to group, copy or delete, so no bar for it.
    expect(root.querySelector('app-selection-bar')).toBeNull();
  });

  it("draws the real sheet of a sample character in the campaign's layout, at the sheet window's width", async () => {
    const { root, node } = await create();

    expect(root.querySelector('app-character-sheet-panel legend')?.textContent).toContain(
      'Sample character',
    );
    expect(node('stats').querySelector('.stats .abbreviation')?.textContent?.trim()).toBe('STR');
    expect(root.querySelector<HTMLElement>('.sheet')!.style.width).toBe('960px');
    // Each tab draws its layout as wide as where it is used: no buttons for the width.
    expect(root.querySelector('[aria-label="Width"]')).toBeNull();
    // the sheet, and its eight sections, Attributes first
    expect(root.querySelectorAll('app-designer-outline [role=treeitem]')).toHaveLength(9);
    expect(ensureSheets).toHaveBeenCalledWith(['t1', 't2']);
  });

  it("draws the full sheet as a wider or narrower window by dragging its edge, the panel at the panel's width", async () => {
    const { root, settle } = await create();
    const sheet = () => root.querySelector<HTMLElement>('.sheet')!;
    const edge = () => root.querySelector<HTMLElement>('.window-edge');
    const pointer = (type: string, clientX: number) =>
      edge()!.dispatchEvent(new MouseEvent(type, { clientX, button: 0, bubbles: true }));
    const key = async (key: string, shiftKey = false) => {
      edge()!.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true }));
      await settle();
    };

    expect(edge()!.getAttribute('aria-valuenow')).toBe('960');
    // The sheet is centered and grows on both sides: 100 pixels to the right is 200 wider.
    pointer('pointerdown', 500);
    pointer('pointermove', 600);
    pointer('pointerup', 600);
    await settle();
    expect(sheet().style.width).toBe('1160px');
    expect(root.querySelector('.window-width')?.textContent?.trim()).toBe('1160 px');
    // No wider than the work area has room for (no narrower than a window gets).
    pointer('pointerdown', 0);
    pointer('pointermove', 5000);
    pointer('pointermove', -5000);
    pointer('pointerup', -5000);
    await settle();
    expect(sheet().style.width).toBe('280px');
    // A move without a press changes nothing.
    pointer('pointermove', 900);
    await settle();
    expect(sheet().style.width).toBe('280px');

    edge()!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    expect(sheet().style.width).toBe('960px');
    await key('ArrowLeft');
    expect(sheet().style.width).toBe('940px');
    await key('ArrowRight', true);
    expect(sheet().style.width).toBe('1040px');
    await key('Home');
    expect(sheet().style.width).toBe('960px');

    [...root.querySelectorAll<HTMLButtonElement>('[role=tab]')]
      .find((t) => t.textContent?.trim() === 'Panel')!
      .click();
    await settle();
    expect(sheet().style.width).toBe('320px');
    expect(edge()).toBeNull();
  });

  it('chooses a component by a click, shows its attributes, and changes them', async () => {
    const { node, root, settle, button, page, chosen } = await create();
    node('stats').click();
    await settle();
    expect(chosen()).toBe('Stats');
    expect(node('stats').classList).toContain('selected');

    const columns = [...root.querySelectorAll('app-designer-inspector label')]
      .find((l) => l.textContent?.trim().startsWith('Columns'))!
      .querySelector('select')!;
    columns.value = '2';
    columns.dispatchEvent(new Event('change'));
    await settle();

    expect(node('stats').style.getPropertyValue('--block-columns')).toBe(
      'repeat(2, minmax(0, 1fr))',
    );
    expect(page.hasUnsavedChanges()).toBe(true);
    button('Save').click();
    await settle();
    expect(saveSheetLayouts.mock.calls[0][0].layout.children[2]).toMatchObject({
      part: 'stats',
      columns: 2,
    });
    expect(saveSheetLayouts.mock.calls[0][0].panelLayout).toBeNull();
  });

  it('offers no wrapping point for a component in a row that does not wrap', async () => {
    const { node, root, settle } = await create(
      column(
        [
          row([part('stats', { id: 'st' }), part('hp', { id: 'hp' })], { id: 'r', wrap: false }),
          row([part('skills', { id: 'sk' }), part('weapons', { id: 'we' })], { id: 'r2' }),
        ],
        { id: 'sheet' },
      ),
    );
    const wrapsBelow = () =>
      [...root.querySelectorAll('app-designer-inspector label')]
        .find((l) => l.textContent?.trim().startsWith('Wraps below'))!
        .querySelector('input')!;

    node('st').click();
    await settle();
    expect(wrapsBelow().disabled).toBe(true);
    node('sk').click();
    await settle();
    expect(wrapsBelow().disabled).toBe(false);
  });

  it('gives an attribute and a derived value a display name and alignment, shown on the sheet and saved', async () => {
    const { root, node, settle, page, button, chosen } = await create({
      id: 'sheet',
      kind: 'box',
      orientation: 'column',
      children: [
        { id: 'race', kind: 'part', part: 'field:ras' },
        { id: 'move', kind: 'part', part: 'value:move' },
      ],
    });
    const look = (id: string) => [
      node(id).querySelector('dt')?.textContent,
      [...(node(id).querySelector('dl')?.classList ?? [])].sort().join(' '),
    ];
    expect(look('race')).toEqual(['Ras', 'align-right single values']);
    expect(look('move')).toEqual(['Move', 'align-right single values']);

    const set = async (label: string, value: string) => {
      const input = [...root.querySelectorAll('app-designer-inspector label')]
        .find((l) => l.textContent?.trim().startsWith(label))!
        .querySelector<HTMLInputElement>('input, select')!;
      const placeholder = input.placeholder;
      input.value = value;
      input.dispatchEvent(new Event('change'));
      await settle();
      return placeholder;
    };
    node('race').click();
    await settle();
    expect(await set('Display name', 'Race')).toBe('Ras');
    root
      .querySelector<HTMLInputElement>(
        'app-designer-inspector [role=radiogroup][aria-label=Value] input[aria-label=Left]',
      )!
      .dispatchEvent(new Event('change'));
    await settle();
    expect(look('race')).toEqual(['Race', 'align-left single values']);
    expect(chosen()).toBe('Race [ras]');

    node('move').click();
    await settle();
    expect(await set('Display name', 'Speed')).toBe('move');
    expect(look('move')).toEqual(['Speed', 'align-right single values']);

    button('Save').click();
    await settle();
    expect(page.draft().children.slice(0, 2)).toEqual([
      { id: 'race', kind: 'part', part: 'field:ras', label: 'Race', valueAlign: 'left' },
      { id: 'move', kind: 'part', part: 'value:move', label: 'Speed' },
    ]);
    expect(saveSheetLayouts).toHaveBeenCalledOnce();
  });

  it('adds a component from the palette after the chosen one, or at the end of the sheet', async () => {
    const { node, settle, paletteItem, page, ids } = await create();
    paletteItem('Heading').click();
    await settle();
    expect(page.draft().children.at(-1)).toMatchObject({ kind: 'text', text: 'Heading' });

    node('stats').click();
    await settle();
    paletteItem('Divider').click();
    await settle();
    expect(page.draft().children[3]).toMatchObject({ kind: 'divider' });
    expect(ids()[2]).toBe('stats');
    // A part placed is dimmed in the palette; a click on it chooses it on the sheet.
    paletteItem('Combat').click();
    await settle();
    expect(paletteItem('Combat').classList).toContain('placed');
  });

  it('drops a component dragged from the palette or the sheet beside the one under the pointer', async () => {
    const { node, settle, paletteItem, page, canvas } = await create();
    const over = async (id: string, x: number, y: number) => {
      node(id).getBoundingClientRect = () => new DOMRect(0, 0, 100, 50);
      node(id).dispatchEvent(new MouseEvent('dragover', { bubbles: true, clientX: x, clientY: y }));
      await settle();
      node(id).dispatchEvent(new MouseEvent('drop', { bubbles: true, clientX: x, clientY: y }));
      await settle();
    };

    paletteItem('STR').dispatchEvent(new Event('dragstart', { bubbles: true }));
    node('weapons').getBoundingClientRect = () => new DOMRect(0, 0, 100, 50);
    node('weapons').dispatchEvent(
      new MouseEvent('dragover', { bubbles: true, clientX: 98, clientY: 25 }),
    );
    await settle();
    expect(node('weapons').dataset['drop']).toBe('right');
    await over('weapons', 98, 25);
    const row = page.draft().children.at(-1) as SheetLayout;
    expect(row).toMatchObject({ kind: 'box', orientation: 'row' });
    expect(placedParts(row)).toEqual(['weapons', 'stat:STR']);

    // A component of the sheet dragged onto another's top.
    node('gear').dispatchEvent(new Event('dragstart', { bubbles: true }));
    await over('description', 50, 2);
    expect(page.draft().children[1].id).toBe('gear');
    expect(canvas.querySelector('[data-drop]')).toBeNull();
  });

  it('groups, ungroups, duplicates and deletes with the keys, undoes and redoes; a section deleted goes to the end', async () => {
    const { node, settle, press, ids, page } = await create();
    node('stats').click();
    node('skills').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    await settle();

    await press('g', { ctrlKey: true });
    const box = page.draft().children[2] as SheetLayout;
    expect(box.kind).toBe('box');
    expect(box.children.map((n) => n.id)).toEqual(['stats', 'skills']);

    await press('G', { ctrlKey: true, shiftKey: true });
    expect(ids()).toEqual([
      'fields',
      'description',
      'stats',
      'skills',
      'hp',
      'resources',
      'gear',
      'weapons',
    ]);

    await press('z', { ctrlKey: true });
    expect(page.draft().children[2].kind).toBe('box');
    await press('z', { ctrlKey: true, shiftKey: true });
    expect(ids()).toEqual([
      'fields',
      'description',
      'stats',
      'skills',
      'hp',
      'resources',
      'gear',
      'weapons',
    ]);

    node('description').click();
    await settle();
    await press('Delete');
    expect(ids()).toEqual([
      'fields',
      'stats',
      'skills',
      'hp',
      'resources',
      'gear',
      'weapons',
      'description',
    ]);

    node('hp').click();
    await settle();
    await press('ArrowUp', { altKey: true });
    expect(ids()).toEqual([
      'fields',
      'stats',
      'hp',
      'skills',
      'resources',
      'gear',
      'weapons',
      'description',
    ]);

    await press('Escape');
    expect(node('hp').classList).not.toContain('selected');
  });

  it('offers the actions on what is chosen at the top of the properties, only while something is', async () => {
    const { node, root, settle, page, chosen, ids } = await create();
    const action = (label: string) =>
      root.querySelector<HTMLButtonElement>(`app-selection-bar button[aria-label="${label}"]`)!;
    node('stats').click();
    await settle();
    expect(chosen()).toBe('Stats');
    expect(root.querySelector('app-selection-bar app-icon')).not.toBeNull();
    expect(action('Ungroup').disabled).toBe(true);
    expect(action('Duplicate').disabled).toBe(true);
    expect(action('Duplicate').title).toContain('a part of the sheet is placed once');

    node('skills').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    await settle();
    expect(chosen()).toBe('2 components');
    action('Group in box').click();
    await settle();
    const box = page.draft().children[2] as SheetLayout;
    expect(box.children.map((n) => n.id)).toEqual(['stats', 'skills']);
    expect(chosen()).toBe('Column Box');
    action('Ungroup').click();
    await settle();
    expect(ids()).toEqual([
      'fields',
      'description',
      'stats',
      'skills',
      'hp',
      'resources',
      'gear',
      'weapons',
    ]);

    node('description').click();
    await settle();
    action('Delete').click();
    await settle();
    expect(ids().at(-1)).toBe('description');
    expect(root.querySelector('app-selection-bar')).toBeNull();
  });

  describe('copy and paste', () => {
    it('copies a text with Ctrl+C and pastes a copy of its own after the chosen component with Ctrl+V', async () => {
      const { node, settle, press, page, paletteItem, ids } = await create();
      paletteItem('Heading').click();
      await settle();
      const heading = ids().at(-1)!;
      await press('c', { ctrlKey: true });
      node('stats').click();
      await settle();
      await press('v', { metaKey: true });

      const pasted = ids()[3];
      expect(ids().slice(2, 4)).toEqual(['stats', pasted]);
      expect(pasted).not.toBe(heading);
      expect(page.draft().children[3]).toMatchObject({ kind: 'text', text: 'Heading' });
      // The copy is chosen, so a second paste goes after it.
      await press('v', { ctrlKey: true });
      expect(ids()[4]).not.toBe(pasted);
      expect(page.draft().children[4]).toMatchObject({ kind: 'text', text: 'Heading' });
    });

    it('cuts with Ctrl+X, and pastes it back; Undo takes each back', async () => {
      const { node, settle, press, ids } = await create();
      node('weapons').click();
      await settle();
      await press('x', { ctrlKey: true });
      // A section taken off goes back to the end of the full sheet, as with Delete.
      expect(ids()).toEqual([
        'fields',
        'description',
        'stats',
        'skills',
        'hp',
        'resources',
        'gear',
        'weapons',
      ]);
      node('description').click();
      await settle();
      await press('v', { ctrlKey: true });
      // A part is placed once: the paste moves it.
      expect(ids().filter((id) => id !== 'weapons')).toEqual([
        'fields',
        'description',
        expect.any(String),
        'stats',
        'skills',
        'hp',
        'resources',
        'gear',
      ]);
      await press('z', { ctrlKey: true });
      expect(ids()).toEqual([
        'fields',
        'description',
        'stats',
        'skills',
        'hp',
        'resources',
        'gear',
        'weapons',
      ]);
    });

    it('moves the parts of a pasted box into the copy, as a part is placed once, and says so', async () => {
      const { node, root, settle, press, page } = await create();
      node('stats').click();
      node('skills').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
      await settle();
      await press('g', { ctrlKey: true });
      const box = page.draft().children[2].id;
      await press('c', { ctrlKey: true });
      await press('v', { ctrlKey: true });

      const [original, copy] = page.draft().children.slice(2, 4) as SheetLayout[];
      expect(original.id).toBe(box);
      expect(original.children).toEqual([]);
      expect(placedParts(copy)).toEqual(['stats', 'skills']);
      expect(root.querySelector('[role=status]')?.textContent).toContain(
        'moved into the copy, as a part of the sheet is placed once: Stats, Skills',
      );
    });

    it('leaves Ctrl+C to the browser while text is marked, and pastes nothing before a copy', async () => {
      const { node, settle, press, ids } = await create();
      node('hp').click();
      await settle();
      await press('v', { ctrlKey: true });
      expect(ids()).toEqual([
        'fields',
        'description',
        'stats',
        'skills',
        'hp',
        'resources',
        'gear',
        'weapons',
      ]);

      const marked = vi
        .spyOn(window, 'getSelection')
        .mockReturnValue({ isCollapsed: false, toString: () => 'Hit points' } as Selection);
      await press('c', { ctrlKey: true });
      marked.mockRestore();
      await press('v', { ctrlKey: true });
      expect(ids()).toHaveLength(8);
    });
  });

  it('previews the sheet as play shows it, changing nothing until it ends', async () => {
    const { node, root, settle, press, button, paletteItem, ids, page } = await create();
    paletteItem('Row box').click();
    await settle();
    const box = ids().at(-1)!;
    node('stats').click();
    await settle();
    expect(root.querySelector('.frame')).not.toBeNull();

    const preview = button('Preview');
    preview.click();
    await settle();
    expect(preview.getAttribute('aria-pressed')).toBe('true');
    // As a sheet in play draws it: the empty box left out, nothing marked as chosen, no frame or handles.
    expect(root.querySelector(`[data-node-id="${box}"]`)).toBeNull();
    expect(root.querySelector('.canvas [data-node-id].selected')).toBeNull();
    expect(root.querySelector('.frame')).toBeNull();
    expect(root.querySelector('app-selection-bar')).toBeNull();
    expect(root.querySelector<HTMLElement>('aside.left')!.inert).toBe(true);
    expect(root.querySelector<HTMLElement>('aside.right')!.inert).toBe(true);
    expect(button('Default layout').disabled).toBe(true);
    // The keys change nothing, but Undo still takes back what was done.
    await press('Delete');
    await press('v', { ctrlKey: true });
    expect(ids().at(-1)).toBe(box);
    await press('z', { ctrlKey: true });
    expect(ids()).not.toContain(box);

    preview.click();
    await settle();
    expect(preview.getAttribute('aria-pressed')).toBe('false');
    expect(root.querySelector<HTMLElement>('aside.left')!.inert).toBe(false);
    expect(node('stats').classList).toContain('selected');
    expect(page.draft().children).toHaveLength(8);
  });

  it('measures the frame again when the work area changes width, as the sheet centered in it moves', async () => {
    let resized: (() => void) | null = null;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        readonly observe = vi.fn();
        readonly disconnect = vi.fn();
      },
    );
    try {
      const { node, settle, page, canvas } = await create();
      node('stats').click();
      await settle();
      const gestures = (page as unknown as { gestures: { measure: () => unknown } }).gestures;
      const measure = vi.spyOn(gestures, 'measure');
      Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 700 });
      resized!();
      await settle();
      expect(measure).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('folds the components and the outline each with a click on its heading', async () => {
    const { root, node, settle, press, ids } = await create();
    const pane = (heading: string) =>
      [...root.querySelectorAll<HTMLElement>('app-designer-pane')].find(
        (p) => p.querySelector('h2')?.textContent === heading,
      )!;
    pane('Components').querySelector<HTMLElement>('h2')!.click();
    await settle();
    expect(pane('Components').querySelector<HTMLElement>('.body')!.hidden).toBe(true);
    expect(pane('Outline').querySelector<HTMLElement>('.body')!.hidden).toBe(false);
    // The button that hides the side is on the same line but does not fold.
    expect(
      pane('Components').querySelector('[aria-label="Hide the components and the outline"]'),
    ).not.toBeNull();

    pane('Outline').querySelector<HTMLElement>('h2')!.click();
    await settle();
    expect(pane('Outline').querySelector<HTMLElement>('.body')!.hidden).toBe(true);
    // The outline folded, a component still moves with the keys.
    const before = ids().indexOf('hp');
    node('hp').click();
    await settle();
    await press('ArrowUp', { altKey: true });
    expect(ids().indexOf('hp')).toBe(before - 1);
  });

  it('puts the sidebars away for more room, and brings them back, remembered in this browser', async () => {
    const first = await create();
    first.button('Hide the components and the outline').click();
    first.button('Hide the properties').click();
    await first.settle();
    expect(first.root.querySelector('app-designer-palette')).toBeNull();
    expect(first.root.querySelector('app-designer-inspector')).toBeNull();
    expect(first.root.querySelectorAll('app-panel-resizer')).toHaveLength(0);
    // The outline is gone, so moving with the keys has nothing to focus there.
    first.node('hp').click();
    await first.settle();
    await first.press('ArrowUp', { altKey: true });
    expect(first.ids().indexOf('hp')).toBe(3);
    first.fixture.destroy();

    TestBed.resetTestingModule();
    const again = await create();
    expect(again.root.querySelector('app-designer-palette')).toBeNull();
    again.button('Show the components and the outline').click();
    again.button('Show the properties').click();
    await again.settle();
    expect(again.root.querySelector('app-designer-palette')).not.toBeNull();
    expect(again.root.querySelector('app-designer-inspector')).not.toBeNull();
    expect(again.root.querySelectorAll('app-panel-resizer')).toHaveLength(2);
    expect(
      again.root.querySelector<HTMLElement>('.designer')!.style.getPropertyValue('--left-width'),
    ).toBe('240px');
  });

  it('copies a text with Ctrl+D but not a part of the sheet', async () => {
    const { node, settle, press, page, paletteItem } = await create();
    paletteItem('Note').click();
    await settle();
    await press('d', { ctrlKey: true });
    expect(
      page
        .draft()
        .children.slice(-2)
        .map((n) => n.kind),
    ).toEqual(['text', 'text']);

    node('stats').click();
    await settle();
    const before = page.draft();
    await press('d', { ctrlKey: true });
    expect(page.draft()).toBe(before);
  });

  it('resizes the chosen component with its handles, undone in one step, and back with a double-click', async () => {
    const { node, settle, root, page, press } = await create();
    node('weapons').click();
    await settle();
    const handle = root.querySelector<HTMLElement>('.frame .handle.right')!;
    expect(root.querySelector('.frame-name')?.textContent).toBe('Weapons');

    handle.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, pointerId: 1 }),
    );
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 120, pointerId: 1 }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 254, pointerId: 1 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 254, pointerId: 1 }));
    await settle();
    expect(page.draft().children.at(-1)).toMatchObject({ width: { mode: 'fixed', value: 250 } });

    await press('z', { ctrlKey: true });
    expect(page.draft().children.at(-1)).not.toHaveProperty('width');

    root
      .querySelector<HTMLElement>('.frame .handle.bottom')!
      .dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, clientY: 0, pointerId: 2 }),
      );
    document.dispatchEvent(new PointerEvent('pointermove', { clientY: 5, pointerId: 2 }));
    document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2 }));
    await settle();
    expect(page.draft().children.at(-1)).toMatchObject({ height: { mode: 'fixed', value: 20 } });
    root
      .querySelector<HTMLElement>('.frame .handle.bottom')!
      .dispatchEvent(new MouseEvent('dblclick'));
    await settle();
    expect(page.draft().children.at(-1)).not.toHaveProperty('height');
  });

  /** Presses a handle of the chosen component, moves the pointer to {@code to} (none: not at all) and lets go. */
  function dragHandle(
    root: HTMLElement,
    side: 'right' | 'bottom',
    to: number | null,
    pointerId: number,
  ) {
    const axis = side === 'right' ? 'clientX' : 'clientY';
    root
      .querySelector<HTMLElement>(`.frame .handle.${side}`)!
      .dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, [axis]: 0, pointerId }),
      );
    if (to !== null) {
      document.dispatchEvent(new PointerEvent('pointermove', { [axis]: to, pointerId }));
    }
    document.dispatchEvent(new PointerEvent('pointerup', { [axis]: to ?? 0, pointerId }));
  }

  it('adds no step to undo for a press on a handle that resizes nothing', async () => {
    const { node, settle, root, page, press, button } = await create();
    node('weapons').click();
    await settle();
    dragHandle(root, 'right', 254, 1);
    await settle();
    expect(page.draft().children.at(-1)).toMatchObject({ width: { mode: 'fixed', value: 250 } });

    dragHandle(root, 'right', null, 2);
    dragHandle(root, 'bottom', null, 3);
    await settle();
    await press('z', { ctrlKey: true });
    // The one Ctrl+Z undoes the resize, the presses having added nothing to undo
    expect(page.draft().children.at(-1)).not.toHaveProperty('width');
    expect(button('Undo').disabled).toBe(true);
  });

  it('stops listening to the pointer when the page goes in the middle of a resize', async () => {
    const { node, settle, root, page, fixture } = await create();
    node('weapons').click();
    await settle();
    root
      .querySelector<HTMLElement>('.frame .handle.right')!
      .dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, pointerId: 1 }),
      );
    const before = page.draft();

    fixture.destroy();
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 254, pointerId: 1 }));

    expect(page.draft()).toBe(before);
  });

  it('shows the layout with a PC/NPC of the campaign, and goes back to the default layout, saved as none', async () => {
    const stored: SheetLayout = {
      id: 'sheet',
      kind: 'box',
      orientation: 'column',
      children: [{ id: 'w', kind: 'part', part: 'weapons' }],
    };
    const { root, settle, button, page } = await create(stored);
    const show = root.querySelector<HTMLSelectElement>('.tab-row .view select')!;
    // The sample is the one shown, selected in the list too (not a blank select).
    expect(show.selectedOptions[0]?.textContent?.trim()).toBe('A sample character');
    // Named for what it is, apart from the edit buttons: the character the layout is drawn with.
    const label = show.closest('label')!;
    expect(label.textContent).toContain('Preview with');
    expect(label.closest('.view')).not.toBeNull();
    expect(label.title).toContain('it changes nothing');
    // The PCs and NPCs with sheets, by name.
    expect([...show.querySelectorAll('option')].map((o) => o.textContent?.trim())).toEqual([
      'A sample character',
      'Alva',
      'Orc',
    ]);
    show.value = 't1';
    show.dispatchEvent(new Event('change'));
    await settle();
    expect(root.querySelector('app-character-sheet-panel legend')?.textContent).toContain('Orc');

    button('Default layout').click();
    await settle();
    expect(page.draft().children[1].id).toBe('description');
    button('Save').click();
    await settle();
    expect(saveSheetLayouts).toHaveBeenCalledWith({ layout: null, panelLayout: null });

    button('Revert').click();
    await settle();
    expect(page.draft().children[0].id).toBe('w');
    expect(page.hasUnsavedChanges()).toBe(false);
  });

  it('moves the parts a preset shows into it, and copies the layout of another campaign of the GM', async () => {
    otherSheetLayouts.mockResolvedValue([
      {
        sessionId: 'other',
        name: 'Tomb',
        panelLayout: null,
        layout: {
          id: 'x',
          kind: 'box',
          orientation: 'column',
          children: [
            {
              id: 'xr',
              kind: 'box',
              orientation: 'row',
              children: [
                { id: 'xw', kind: 'part', part: 'weapons' },
                { id: 'xl', kind: 'part', part: 'skills:Lore' },
                { id: 'xs', kind: 'part', part: 'stat:STR' },
              ],
            },
          ],
        },
      },
    ]);
    const { root, settle, paletteItem, page, button, menuItem } = await create();
    paletteItem('Stats beside weapons').click();
    await settle();
    const preset = page.draft().children.at(-1) as SheetLayout;
    expect(placedParts(preset)).toEqual(['stats', 'weapons']);
    expect(placedParts(page.draft()).filter((p) => p === 'stats')).toHaveLength(1);

    expect(
      [...root.querySelectorAll('app-menu [role=group]')].map((g) => g.getAttribute('aria-label')),
    ).toEqual(['Start from a template', 'Copy the layouts of']);
    (await menuItem('Tomb')).click();
    await settle();
    expect(root.querySelector<HTMLElement>('app-menu [role=menu]')!.hidden).toBe(true);

    expect(placedParts(page.draft()).slice(0, 2)).toEqual(['weapons', 'stat:STR']);
    expect(root.querySelector('[role=status]')?.textContent).toContain(
      'Took the layouts of Tomb. Left out, as this campaign does not have them: Lore.',
    );
    button('Undo').click();
    await settle();
    expect(placedParts(page.draft()).at(-2)).toBe('stats');
  });

  it('moves a component dragged in the outline', async () => {
    const { root, settle, ids } = await create();
    const rowOf = (id: string) =>
      root.querySelector<HTMLElement>(`app-designer-outline [data-outline-id="${id}"]`)!;
    rowOf('weapons').getBoundingClientRect = () => new DOMRect(0, 0, 100, 30);
    rowOf('description').getBoundingClientRect = () => new DOMRect(0, 0, 100, 30);
    rowOf('weapons').dispatchEvent(new Event('dragstart', { bubbles: true }));
    rowOf('description').dispatchEvent(new MouseEvent('dragover', { bubbles: true, clientY: 2 }));
    rowOf('description').dispatchEvent(new MouseEvent('drop', { bubbles: true, clientY: 2 }));
    await settle();

    expect(ids()).toEqual([
      'fields',
      'weapons',
      'description',
      'stats',
      'skills',
      'hp',
      'resources',
      'gear',
    ]);
  });

  describe('two layouts', () => {
    const tab = (root: HTMLElement, label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('[role=tab]')].find(
        (t) => t.textContent?.replace('(not saved)', '').trim() === label,
      )!;

    it('keeps a panel following the full sheet when a handle is only pressed, and a resize is one step back to following', async () => {
      const { root, settle, page, node, press, button } = await create();
      const drafts = page as unknown as { panel: { draft: () => SheetLayout | null } };
      tab(root, 'Panel').click();
      await settle();
      node('weapons').click();
      await settle();

      dragHandle(root, 'right', null, 1);
      await settle();
      expect(drafts.panel.draft()).toBeNull();
      expect(page.hasUnsavedChanges()).toBe(false);
      expect(button('Undo').disabled).toBe(true);

      dragHandle(root, 'right', 254, 2);
      await settle();
      expect(drafts.panel.draft()!.children.at(-1)).toMatchObject({
        width: { mode: 'fixed', value: 250 },
      });
      await press('z', { ctrlKey: true });
      expect(drafts.panel.draft()).toBeNull();
      expect(button('Undo').disabled).toBe(true);
    });

    it('designs the panel on a tab of its own, following the full sheet until it is changed', async () => {
      const { root, settle, page, node, press, button } = await create();
      tab(root, 'Panel').click();
      await settle();
      expect(root.textContent).toContain("The panel shows the full sheet's layout");
      expect(root.querySelector<HTMLElement>('.sheet')!.style.width).toBe('320px');
      expect(button('Follow the full sheet').disabled).toBe(true);

      node('gear').click();
      await settle();
      await press('Delete');
      // The panel has a layout of its own now, without Gear, which the full sheet keeps.
      const pageDrafts = page as unknown as {
        full: { draft: () => SheetLayout };
        panel: { draft: () => SheetLayout | null };
      };
      expect(placedParts(pageDrafts.panel.draft()!)).not.toContain('gear');
      expect(placedParts(pageDrafts.full.draft())).toContain('gear');
      expect(root.querySelector('.more')?.textContent).toContain('Gear/Effects: in the full sheet');

      button('Save').click();
      await settle();
      const saved = saveSheetLayouts.mock.calls[0][0];
      expect(saved.layout).toBeNull();
      expect(placedParts(saved.panelLayout)).toEqual([
        'fields',
        'description',
        'stats',
        'skills',
        'hp',
        'resources',
        'weapons',
      ]);

      button('Follow the full sheet').click();
      await settle();
      expect(pageDrafts.panel.draft()).toBeNull();
      await press('z', { ctrlKey: true });
      expect(pageDrafts.panel.draft()).not.toBeNull();

      tab(root, 'Full sheet').click();
      await settle();
      expect(root.querySelector<HTMLElement>('.sheet')!.style.width).toBe('960px');
      expect(button('Default layout')).toBeTruthy();
    });

    it('starts both layouts from a template, one step that Undo takes back in both', async () => {
      const { root, settle, page, button, menuItem } = await create();
      const drafts = page as unknown as {
        full: { draft: () => SheetLayout };
        panel: { draft: () => SheetLayout | null };
      };
      const before = structuredClone(drafts.full.draft());
      (await menuItem('Drakar & Demoner')).click();
      await settle();

      expect(drafts.full.draft().children[0]).toMatchObject({ kind: 'box', orientation: 'row' });
      expect(drafts.panel.draft()).not.toBeNull();
      // This campaign has neither the skill groups of Drakar & Demoner nor its stat abbreviations' damage bonus.
      expect(root.querySelector('[role=status]')?.textContent).toContain(
        'Took the template Drakar & Demoner. Left out',
      );
      expect(root.querySelector('[role=status]')?.textContent).toContain('Uppfattning');

      // One step in both tabs: Undo in the Panel tab takes back the full sheet's too, and Redo makes both again.
      tab(root, 'Panel').click();
      await settle();
      button('Undo').click();
      await settle();
      expect(drafts.panel.draft()).toBeNull();
      expect(drafts.full.draft()).toEqual(before);
      expect(page.hasUnsavedChanges()).toBe(false);
      expect(root.querySelector('[role=status]')?.textContent ?? '').not.toContain('Took');
      button('Redo').click();
      await settle();
      expect(drafts.panel.draft()).not.toBeNull();
      expect(drafts.full.draft().children[0]).toMatchObject({ kind: 'box', orientation: 'row' });

      (await menuItem('Compact panel: stats, hit points and weapons')).click();
      await settle();
      expect(placedParts(drafts.panel.draft()!)).toEqual(['stats', 'hp', 'weapons']);
    });

    it('reverts both layouts as one step that Undo takes back, marking each tab with changes not saved', async () => {
      const { root, settle, page, node, press, button } = await create();
      const drafts = page as unknown as {
        full: { draft: () => SheetLayout };
        panel: { draft: () => SheetLayout | null };
      };
      const saved = structuredClone(drafts.full.draft());
      const last = () => placedParts(drafts.full.draft()).at(-1);
      const said = () =>
        [...root.querySelectorAll('[role=status]')].map((e) => e.textContent).join(' ');
      // Save and Revert are the page's, below both tabs, not in the one shown.
      expect(root.querySelector('[role=tabpanel] app-save-bar')).toBeNull();
      expect(root.querySelector('app-page-header app-save-bar')).not.toBeNull();
      expect(root.querySelector('[role=tab] .changed')).toBeNull();

      // Attributes taken off the full sheet go to its end.
      node('fields').click();
      await settle();
      await press('Delete');
      expect(last()).toBe('fields');
      expect(tab(root, 'Full sheet').querySelector('.changed')).not.toBeNull();
      expect(tab(root, 'Panel').querySelector('.changed')).toBeNull();
      tab(root, 'Panel').click();
      await settle();
      node('gear').click();
      await settle();
      await press('Delete');
      expect(tab(root, 'Panel').querySelector('.changed')).not.toBeNull();

      button('Revert').click();
      await settle();
      expect(drafts.full.draft()).toEqual(saved);
      expect(drafts.panel.draft()).toBeNull();
      expect(page.hasUnsavedChanges()).toBe(false);
      expect(root.querySelector('[role=tab] .changed')).toBeNull();
      expect(said()).toContain('Both layouts went back to what is saved; Undo takes that back.');

      // Undo on the Panel tab takes the Revert back in both tabs.
      await press('z', { ctrlKey: true });
      expect(placedParts(drafts.panel.draft()!)).not.toContain('gear');
      expect(last()).toBe('fields');
      expect(page.hasUnsavedChanges()).toBe(true);
      expect(said()).not.toContain('went back');

      await press('z', { ctrlKey: true, shiftKey: true });
      expect(drafts.panel.draft()).toBeNull();
      expect(drafts.full.draft()).toEqual(saved);

      // Steps of the panel's own are taken back in the panel only.
      await press('z', { ctrlKey: true });
      await press('z', { ctrlKey: true });
      expect(drafts.panel.draft()).toBeNull();
      expect(last()).toBe('fields');
    });

    it('downloads both layouts as a file, and takes them from a layout or rules file', async () => {
      const { root, settle, page, button } = await create();
      const drafts = page as unknown as {
        full: { draft: () => SheetLayout };
        panel: { draft: () => SheetLayout | null };
      };
      const written: string[] = [];
      const createObjectURL = vi.fn((blob: Blob) => {
        void blob.text().then((t) => written.push(t));
        return 'blob:x';
      });
      Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

      const upload = async (text: string, name = 'layout.yaml') => {
        const input = root.querySelector<HTMLInputElement>(
          'app-page-header app-menu input[type=file]',
        )!;
        Object.defineProperty(input, 'files', {
          configurable: true,
          value: [new File([text], name)],
        });
        input.dispatchEvent(new Event('change'));
        await settle();
      };
      await upload(
        'stats:\n  STR: Strength\nsheet panel layout:\n  - stats\n  - weapons\n',
        'rules.yaml',
      );
      expect(placedParts(drafts.panel.draft()!)).toEqual(['stats', 'weapons']);
      expect(drafts.full.draft().children[1].id).toBe('description'); // the file has no full layout

      // A long name is cut in what is told of the file.
      const options = Array.from({ length: 1500 }, (_, i) => `x${i}: 1`).join(', ');
      await upload(`sheet layout:\n  - ? '${' '.repeat(900)}stats'\n    : {${options}}\n  - hp\n`);
      const took = root.querySelector('[role=status]')!.textContent!;
      expect(took).toContain('Left out');
      expect(took.length).toBeLessThan(1000);

      await upload('sheet layout:\n  - row: [weapons, stats]\n  - portrait\n');
      expect(placedParts(drafts.full.draft()).slice(0, 2)).toEqual(['weapons', 'stats']);
      expect(root.querySelector('[role=status]')?.textContent).toContain('sheet layout portrait');

      // Why a file is refused is told in a notice, apart from Save, and differs by why.
      await upload('stats:\n  STR: Strength\n');
      expect(told().at(-1)).toBe('error: layout.yaml has no sheet layout.');
      expect(root.querySelector('app-save-bar')?.textContent).not.toContain('layout.yaml');
      await upload(': not yaml: [', 'notes.txt');
      expect(told().at(-1)).toBe(
        'error: notes.txt is not a layout file or game system file (YAML).',
      );
      await upload('version: 99\nsheet layout:\n  - hp\n');
      expect(told().at(-1)).toBe(
        'error: layout.yaml is from a newer version of RemoteRPG than this one.',
      );
      const refusals = told().length;
      await upload('sheet panel layout:\n  - stats\n  - weapons\n');
      expect(told()).toHaveLength(refusals); // taken: nothing more to tell

      button('Download layout').click();
      await settle();
      await new Promise((resolve) => setTimeout(resolve));
      expect(written[0]).toContain('sheet layout:\n  - row:\n      - weapons\n      - stats\n');
      expect(written[0]).toContain('sheet panel layout:\n  - stats\n  - weapons\n');
    });
  });
});
