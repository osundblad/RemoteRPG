import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { SheetLayout } from '../core/models';
import { block, column, row } from '../core/sheet-layout';
import { CampaignSheetLayoutEditor, nearestSide } from './campaign-sheet-layout-editor';

describe('CampaignSheetLayoutEditor', () => {
  let saveSheetLayout: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveSheetLayout = vi.fn(async () => undefined);
  });

  async function create(sheetLayout: SheetLayout | null = null) {
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore({
          board: signal({
            stats: [
              { id: 's1', name: 'Strength', abbreviation: 'STR' },
              { id: 's2', name: 'Power', abbreviation: 'POW' },
            ],
            skills: [
              { id: 'k1', name: 'Dodge', group: false },
              { id: 'k2', name: 'Combat', group: true },
              { id: 'k3', name: 'Sword', group: false },
            ],
            hitPoints: { enabled: true, totalHpUsed: true, hitLocationsUsed: false, tables: [] },
            sheetLayout,
          }),
          saveSheetLayout,
        }),
      ],
    });
    const fixture = TestBed.createComponent(CampaignSheetLayoutEditor);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const boxes = () =>
      [...root.querySelectorAll<HTMLElement>('.box')].map((b) => b.getAttribute('aria-label'));
    const box = (label: string) => root.querySelector<HTMLElement>(`.box[aria-label="${label}"]`)!;
    const button = (label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === label,
      )!;
    /** Drags a part's grip (or a chip) onto the edge of a box. */
    const drag = async (from: HTMLElement, onto: HTMLElement, x: number, y: number) => {
      onto.getBoundingClientRect = () => new DOMRect(0, 0, 100, 50);
      from.dispatchEvent(new Event('dragstart', { bubbles: true }));
      onto.dispatchEvent(new MouseEvent('dragover', { bubbles: true, clientX: x, clientY: y }));
      await settle();
      onto.dispatchEvent(new MouseEvent('drop', { bubbles: true, clientX: x, clientY: y }));
      await settle();
    };
    const grip = (label: string) => box(label).querySelector<HTMLElement>('.grip')!;
    return { fixture, root, settle, boxes, box, button, drag, grip };
  }

  it('draws the sheet as it is laid out, with samples of what goes in each part', async () => {
    const { root, boxes, box, button } = await create();

    expect(boxes()).toEqual([
      'Description',
      'Stats',
      'Skills',
      'Hit points',
      'Gear/Effects',
      'Weapons',
    ]);
    expect(box('Stats').querySelector('.items')?.textContent).toContain('STR');
    // A group not placed on its own is in Skills, offered to be placed.
    expect(box('Skills').textContent).toContain('Sword');
    expect(root.querySelector('.chips')?.textContent).toContain('Combat');
    expect(button('Default layout').disabled).toBe(true);
    expect(button('Save').disabled).toBe(true);
  });

  it('puts a part dragged onto the right edge of another beside it, and shows where it would go', async () => {
    const { root, box, grip, drag, settle } = await create();
    const stats = box('Stats');
    stats.getBoundingClientRect = () => new DOMRect(0, 0, 100, 50);
    grip('Weapons').dispatchEvent(new Event('dragstart', { bubbles: true }));
    stats.dispatchEvent(new MouseEvent('dragover', { bubbles: true, clientX: 95, clientY: 25 }));
    await settle();
    expect(stats.dataset['drop']).toBe('right');

    await drag(grip('Weapons'), box('Stats'), 95, 25);

    const row = root.querySelector('.group.row')!;
    expect([...row.querySelectorAll('.box')].map((b) => b.getAttribute('aria-label'))).toEqual([
      'Stats',
      'Weapons',
    ]);
    expect(root.querySelector('.settings')?.getAttribute('aria-label')).toBe('Settings of Weapons');
  });

  it('places a skill group from its chip, and takes it back into Skills with Delete', async () => {
    const { root, boxes, box, drag, settle } = await create();
    await drag(root.querySelector<HTMLElement>('.chip')!, box('Stats'), 50, 2);
    expect(boxes().slice(0, 3)).toEqual(['Description', 'Combat', 'Stats']);
    expect(box('Combat').textContent).toContain('Sword');
    expect(box('Skills').textContent).not.toContain('Sword');

    box('Combat').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    await settle();
    expect(boxes()).not.toContain('Combat');
    expect(root.querySelector('.chips')?.textContent).toContain('Combat');
  });

  it('moves a part with Alt and the arrow keys; Delete leaves a section on the sheet', async () => {
    const { boxes, box, settle } = await create();
    box('Stats').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }),
    );
    await settle();
    expect(boxes().slice(0, 3)).toEqual(['Description', 'Skills', 'Stats']);

    box('Stats').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    await settle();
    expect(boxes()).toContain('Stats');
  });

  it("sets a chosen part's columns, and its width once it is in a row", async () => {
    const { root, box, settle } = await create(
      column([row([block('stats'), block('hp')]), block('weapons')]),
    );
    const select = (label: string) =>
      [...root.querySelectorAll<HTMLLabelElement>('.settings label')]
        .find((l) => l.textContent?.trim().startsWith(label))
        ?.querySelector('select, input') as HTMLSelectElement | HTMLInputElement | undefined;

    box('Weapons').click();
    await settle();
    expect(select('Width')).toBeUndefined(); // as wide as the sheet
    expect(select('Columns')).toBeUndefined(); // weapons are a table

    box('Stats').click();
    await settle();
    const columns = select('Columns') as HTMLSelectElement;
    columns.value = '2';
    columns.dispatchEvent(new Event('change'));
    await settle();
    expect(box('Stats').parentElement?.style.getPropertyValue('--block-columns')).toBe(
      'repeat(2, minmax(0, 1fr))',
    );

    const width = select('Width') as HTMLSelectElement;
    width.value = 'fixed';
    width.dispatchEvent(new Event('change'));
    await settle();
    const pixels = select('Pixels') as HTMLInputElement;
    expect(pixels.value).toBe('240');
    pixels.value = '5000';
    pixels.dispatchEvent(new Event('change'));
    await settle();
    expect(box('Stats').parentElement?.style.flex).toBe('0 0 1200px');

    // The row around it can be chosen too, for its own width.
    [...root.querySelectorAll<HTMLButtonElement>('.settings button')]
      .find((b) => b.textContent?.trim() === 'Its row')!
      .click();
    await settle();
    expect(root.querySelector('.settings strong')?.textContent).toBe(
      'The row of Stats, Hit points',
    );
  });

  it('reorders the stats in the Stats box by dragging one onto another, and with Alt and the arrows', async () => {
    const { box, settle, button } = await create();
    const stats = () =>
      [...box('Stats').querySelectorAll<HTMLElement>('.stat')].map((s) => s.textContent?.trim());
    const stat = (name: string) =>
      [...box('Stats').querySelectorAll<HTMLElement>('.stat')].find(
        (s) => s.textContent?.trim() === name,
      )!;
    expect(stats()).toEqual(['STR', 'POW']);

    const str = stat('STR');
    str.getBoundingClientRect = () => new DOMRect(0, 0, 40, 20);
    stat('POW').dispatchEvent(new Event('dragstart', { bubbles: true }));
    str.dispatchEvent(new MouseEvent('dragover', { bubbles: true, clientX: 5, clientY: 10 }));
    await settle();
    expect(str.dataset['drop']).toBe('before');
    str.dispatchEvent(new MouseEvent('drop', { bubbles: true, clientX: 5, clientY: 10 }));
    await settle();
    expect(stats()).toEqual(['POW', 'STR']);
    expect(button('Save').disabled).toBe(false);

    stat('POW').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true }),
    );
    await settle();
    expect(stats()).toEqual(['STR', 'POW']);
    // Back in the campaign's order: nothing to save.
    expect(button('Save').disabled).toBe(true);
  });

  it('puts the parts around the chosen one in a row or a column, columns first', async () => {
    const { root, box, settle } = await create(column([row([block('stats'), block('hp')])]));
    const arrange = () =>
      [...root.querySelectorAll<HTMLLabelElement>('.settings label')]
        .find((l) => l.textContent?.includes(' in a'))
        ?.querySelector('select') as HTMLSelectElement;

    box('Stats').click();
    await settle();
    expect(arrange().value).toBe('row');
    arrange().value = 'column';
    arrange().dispatchEvent(new Event('change'));
    await settle();
    expect(root.querySelector('.group .group')?.getAttribute('data-layout')).toBe('column');

    box('Weapons').click();
    await settle();
    expect(root.querySelector('.settings label')?.textContent).toContain("The sheet's parts in a");
    expect(arrange().value).toBe('column');
    arrange().value = 'row';
    arrange().dispatchEvent(new Event('change'));
    await settle();
    expect(
      root.querySelector('.preview > .group > .cell > .group')?.getAttribute('data-layout'),
    ).toBe('row');
  });

  it('fits the preview in the page, no wider than the sheet window', async () => {
    const { root, button, settle } = await create();
    const preview = root.querySelector<HTMLElement>('.preview')!;
    expect(preview.style.maxWidth).toBe('940px');
    button('Panel').click();
    await settle();
    expect(preview.style.maxWidth).toBe('320px');
  });

  it('saves the layout for everybody, and the default one as none', async () => {
    const { box, button, grip, drag } = await create(column([block('weapons')]));
    expect(button('Save').disabled).toBe(true); // what is saved, with the rest below it

    await drag(grip('Hit points'), box('Weapons'), 2, 25);
    button('Save').click();
    await Promise.resolve();
    expect(saveSheetLayout).toHaveBeenCalledWith(
      column([
        row([block('hp'), block('weapons')]),
        block('description'),
        block('stats'),
        block('skills'),
        block('gear'),
      ]),
    );
  });

  it('goes back to the default layout, saved as none, and reverts', async () => {
    const { boxes, button, settle } = await create(column([block('weapons')]));
    button('Default layout').click();
    await settle();
    expect(boxes()[0]).toBe('Description');

    button('Save').click();
    await settle();
    expect(saveSheetLayout).toHaveBeenCalledWith(null);

    button('Revert').click();
    await settle();
    expect(boxes()[0]).toBe('Weapons');
  });

  it('drops on the edge nearest the pointer', () => {
    const rect = new DOMRect(0, 0, 200, 100);
    expect(nearestSide(10, 50, rect)).toBe('left');
    expect(nearestSide(190, 50, rect)).toBe('right');
    expect(nearestSide(100, 5, rect)).toBe('top');
    expect(nearestSide(100, 95, rect)).toBe('bottom');
  });
});
