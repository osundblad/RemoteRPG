import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { CharacterSheet, SheetLayout, SheetLayoutNode } from '../core/models';
import { column, part, placedParts, row } from '../core/sheet-layout';
import { SheetDesignerPage } from './sheet-designer-page';

describe('SheetDesignerPage', () => {
  let saveSheetLayouts: ReturnType<typeof vi.fn>;
  let ensureSheets: ReturnType<typeof vi.fn>;
  let otherSheetLayouts: ReturnType<typeof vi.fn>;

  beforeEach(() => {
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
    const button = (label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === label,
      )!;
    const paletteItem = (label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('app-designer-palette button.item')].find((b) =>
        b.textContent?.replace('✓', '').trim().startsWith(label),
      )!;
    const press = async (key: string, more: KeyboardEventInit = {}) => {
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...more }));
      await settle();
    };
    const ids = () => page.draft().children.map((n: SheetLayoutNode) => n.id);
    return { fixture, root, settle, page, canvas, node, button, paletteItem, press, ids };
  }

  it('keeps the tab row for what is seen, and the actions on both layouts in the page header', async () => {
    const { root } = await create();
    const tabRow = root.querySelector('.tab-row')!;
    // The tabs, then the character the layouts are drawn with: no layout actions among them.
    expect([...tabRow.children].map((c) => c.tagName.toLowerCase() + ' ' + c.className)).toEqual([
      'app-tabs ',
      'label group preview',
    ]);
    // The tab list holds its tabs only, and names the part it switches.
    const list = tabRow.querySelector('[role=tablist]')!;
    expect(list.getAttribute('aria-label')).toBe('Which layout');
    expect([...list.children].map((c) => c.getAttribute('role'))).toEqual(['tab', 'tab']);
    const panel = root.querySelector('[role=tabpanel]')!;
    expect(panel.getAttribute('aria-labelledby')).toBe(list.children[0].id);
    expect(panel.querySelector('[role=toolbar]')).not.toBeNull();
    const actions = root.querySelector('app-page-header .layout-actions')!;
    expect(actions.textContent).toContain('Start from');
    expect([...actions.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual([
      'Download layout',
      'Upload layout',
    ]);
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
    // the sheet, and its seven sections, Attributes first
    expect(root.querySelectorAll('app-designer-outline [role=treeitem]')).toHaveLength(8);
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
    // The sheet is centred and grows on both sides: 100 pixels to the right is 200 wider.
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
    const { node, root, settle, button, page } = await create();
    node('stats').click();
    await settle();
    expect(root.querySelector('.chosen')?.textContent).toBe('Stats');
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
    const { root, node, settle, page, button } = await create({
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
    await set('Value', 'left');
    expect(look('race')).toEqual(['Race', 'align-left single values']);
    expect(root.querySelector('.chosen')?.textContent).toBe('Race [ras]');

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
    expect(ids()).toEqual(['fields', 'description', 'stats', 'skills', 'hp', 'gear', 'weapons']);

    await press('z', { ctrlKey: true });
    expect(page.draft().children[2].kind).toBe('box');
    await press('z', { ctrlKey: true, shiftKey: true });
    expect(ids()).toEqual(['fields', 'description', 'stats', 'skills', 'hp', 'gear', 'weapons']);

    node('description').click();
    await settle();
    await press('Delete');
    expect(ids()).toEqual(['fields', 'stats', 'skills', 'hp', 'gear', 'weapons', 'description']);

    node('hp').click();
    await settle();
    await press('ArrowUp', { altKey: true });
    expect(ids()).toEqual(['fields', 'stats', 'hp', 'skills', 'gear', 'weapons', 'description']);

    await press('Escape');
    expect(node('hp').classList).not.toContain('selected');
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
    const show = root.querySelector<HTMLSelectElement>('.tab-row .preview select')!;
    // The sample is the one shown, selected in the list too (not a blank select).
    expect(show.selectedOptions[0]?.textContent?.trim()).toBe('A sample character');
    // Named for what it is, apart from the edit buttons: the character the layout is drawn with.
    const label = show.closest('label')!;
    expect(label.textContent).toContain('Preview with');
    expect(label.classList).toContain('preview');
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
    const { root, settle, paletteItem, page, button } = await create();
    paletteItem('Stats beside weapons').click();
    await settle();
    const preset = page.draft().children.at(-1) as SheetLayout;
    expect(placedParts(preset)).toEqual(['stats', 'weapons']);
    expect(placedParts(page.draft()).filter((p) => p === 'stats')).toHaveLength(1);

    const copy = [
      ...root.querySelectorAll<HTMLSelectElement>('app-page-header .layout-actions select'),
    ].find((s) => s.textContent?.includes('the layouts of'))!;
    copy.value = 'other';
    copy.dispatchEvent(new Event('change'));
    await settle();

    expect(placedParts(page.draft()).slice(0, 2)).toEqual(['weapons', 'stat:STR']);
    expect(root.querySelector('[role=status]')?.textContent).toContain(
      'Took the layouts of Tomb. Left out, as this campaign does not have them: Lore.',
    );
    expect(copy.value).toBe('');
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

    expect(ids()).toEqual(['fields', 'weapons', 'description', 'stats', 'skills', 'hp', 'gear']);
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
      const { root, settle, page, button } = await create();
      const drafts = page as unknown as {
        full: { draft: () => SheetLayout };
        panel: { draft: () => SheetLayout | null };
      };
      const before = structuredClone(drafts.full.draft());
      const select = [
        ...root.querySelectorAll<HTMLSelectElement>('app-page-header .layout-actions select'),
      ].find((s) => s.textContent?.includes('a template'))!;
      select.value = 'system:Drakar & Demoner';
      select.dispatchEvent(new Event('change'));
      await settle();

      expect(drafts.full.draft().children[0]).toMatchObject({ kind: 'box', orientation: 'row' });
      expect(drafts.panel.draft()).not.toBeNull();
      // This campaign has neither the skill groups of Drakar & Demoner nor its stat abbreviations' damage bonus.
      expect(root.querySelector('[role=status]')?.textContent).toContain(
        'Took the template Drakar & Demoner. Left out',
      );
      expect(root.querySelector('[role=status]')?.textContent).toContain('Uppfattning');
      expect(select.value).toBe('');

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

      select.value = 'compact-panel';
      select.dispatchEvent(new Event('change'));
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
      expect(root.querySelector('.work > app-save-bar')).not.toBeNull();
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
          'app-page-header .layout-actions input[type=file]',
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

      await upload('sheet layout:\n  - row: [weapons, stats]\n  - portrait\n');
      expect(placedParts(drafts.full.draft()).slice(0, 2)).toEqual(['weapons', 'stats']);
      expect(root.querySelector('[role=status]')?.textContent).toContain('sheet layout portrait');

      // Why a file is refused is said above the work area, apart from Save, and differs by why.
      const refusal = () =>
        root.querySelector('.tab-content > p.problem[role=alert]')?.textContent?.trim();
      await upload('stats:\n  STR: Strength\n');
      expect(refusal()).toBe('layout.yaml has no sheet layout.');
      expect(root.querySelector('app-save-bar')?.textContent).not.toContain('layout.yaml');
      await upload(': not yaml: [', 'notes.txt');
      expect(refusal()).toBe('notes.txt is not a layout file or game system file (YAML).');
      await upload('version: 99\nsheet layout:\n  - hp\n');
      expect(refusal()).toBe('layout.yaml is from a newer version of RemoteRPG than this one.');
      await upload('sheet panel layout:\n  - stats\n  - weapons\n');
      expect(refusal()).toBeUndefined();

      button('Download layout').click();
      await settle();
      await new Promise((resolve) => setTimeout(resolve));
      expect(written[0]).toContain('sheet layout:\n  - row:\n      - weapons\n      - stats\n');
      expect(written[0]).toContain('sheet panel layout:\n  - stats\n  - weapons\n');
    });
  });
});
