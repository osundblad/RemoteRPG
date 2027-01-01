import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageInfo, MapObject, UpdateObjectCommand } from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { provideBoardActions, providedBoardActions } from '../../../testing/board-actions';
import { colorSwatch, pickColor } from '../../../testing/dom-helpers';
import { dataTransfer, dragEvent } from '../../../testing/drag-events';
import { LIST_FILTER_FROM } from './entity-row-styles';
import { movedTo, NewObject, ObjectPanel } from './object-panel';
import { DARKNESS_OPACITY } from './object/object-editor';
import { ImageSelector } from '../image-selector';
import { NewObjectForm } from './object/new-object-form';
import { ROTATE_SNAP_DEGREES } from '../pixi/turn-angle';

describe('movedTo', () => {
  const ids = ['a', 'b', 'c', 'd'];

  it('moves an object before or after another one', () => {
    expect(movedTo(ids, 'd', 'b', false)).toEqual(['a', 'd', 'b', 'c']);
    expect(movedTo(ids, 'a', 'c', true)).toEqual(['b', 'c', 'a', 'd']);
    expect(movedTo(ids, 'b', 'a', false)).toEqual(['b', 'a', 'c', 'd']);
    expect(movedTo(ids, 'c', 'd', true)).toEqual(['a', 'b', 'd', 'c']);
  });

  it('leaves the order alone when dropped on itself or on something unknown', () => {
    expect(movedTo(ids, 'b', 'b', true)).toEqual(ids);
    expect(movedTo(ids, 'x', 'b', true)).toEqual(ids);
  });
});

describe('ObjectPanel import', () => {
  beforeEach(() => provideBoardActions());

  it('lets the GM import an objects zip, and links to the object generator', () => {
    const fixture = TestBed.createComponent(ObjectPanel);
    fixture.componentRef.setInput('objects', []);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const imported: File[] = [];
    providedBoardActions().importObjects.mockImplementation(
      async (file) => void imported.push(file),
    );
    const input = el.querySelector('input[name="importFile"]') as HTMLInputElement;
    const file = new File([new Uint8Array([1])], 'Forest.objects.zip', { type: 'application/zip' });

    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));

    expect(imported).toEqual([file]);
    const make = el.querySelector('a[href="#/objects"]');
    expect(make?.textContent).toContain('Make objects');
    // In this tab: going there and back again should not pile up tabs.
    expect(make?.getAttribute('target')).toBeNull();
    expect(
      [...el.querySelectorAll('button')].some((b) =>
        b.textContent?.includes('Import objects (zip)'),
      ),
    ).toBe(true);
  });

  it('offers no import to players', () => {
    const fixture = TestBed.createComponent(ObjectPanel);
    fixture.componentRef.setInput('objects', []);
    fixture.componentRef.setInput('readOnly', true);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('input[name="importFile"]')).toBeNull();
  });
});

describe('ObjectPanel', () => {
  beforeEach(() => provideBoardActions());

  const table: MapObject = {
    id: 'o1',
    name: 'Table',
    description: 'A **heavy** oak table',
    imageId: 'i1',
    x: 100,
    y: 100,
    width: 2,
    height: 1,
    rotation: 0,
    playersCanMove: false,
    locked: false,
    revealed: false,
    blocksVision: false,
    visionLimit: null,
    opacity: 1,
    color: '#808080',
    round: false,
    stackOrder: 1,
    overheadImageId: null,
  };

  function setup(selected: MapObject | null, { editing = true, readOnly = false } = {}) {
    const fixture = TestBed.createComponent(ObjectPanel);
    fixture.componentRef.setInput('objects', selected ? [selected] : []);
    fixture.componentRef.setInput('selected', selected);
    fixture.componentRef.setInput('editingId', editing ? (selected?.id ?? null) : null);
    fixture.componentRef.setInput('readOnly', readOnly);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const labels = () =>
      Array.from(el.querySelectorAll('label')).map((l) => l.textContent?.trim() ?? '');
    const field = (text: string) =>
      Array.from(el.querySelectorAll('label'))
        .find((l) => l.textContent?.trim().startsWith(text))
        ?.querySelector('input') as HTMLInputElement;
    return { fixture, el, labels, field };
  }

  it('has the GM join two places with + Stairs, saying what to click and with which tag', () => {
    const { fixture, el, field } = setup(null);
    const actions = providedBoardActions();
    const button = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === '+ Stairs',
    )!;
    expect(field('Tag')).toBeUndefined();
    button.click();
    expect(actions.takeStairsInHand).toHaveBeenLastCalledWith(true);

    actions.stairsInHand.set({ foot: null });
    fixture.detectChanges();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(el.textContent).toContain('Click the foot of the stairs, then the top. Escape cancels.');
    expect(field('Tag').value).toBe('A');
    field('Tag').value = 'B';
    field('Tag').dispatchEvent(new Event('change'));
    expect(actions.setNextStairsTag).toHaveBeenCalledExactlyOnceWith('B');

    actions.stairsInHand.set({ foot: { objectId: 'o', at: { x: 35, y: 35 } } });
    fixture.detectChanges();
    expect(el.textContent).toContain('Now click the top.');
    button.click();
    expect(actions.takeStairsInHand).toHaveBeenLastCalledWith(false);

    expect(setup(null, { readOnly: true }).el.textContent).not.toContain('+ Stairs');
  });

  it('names stairs in the list with where they go for the GM alone', () => {
    const stairs = { ...table, name: 'Stairs', stairs: { up: { tag: 'A' } } };
    const row = (readOnly: boolean) =>
      setup(stairs, { editing: false, readOnly }).el.querySelector('.pick .name')?.textContent;

    expect(row(false)).toBe('Stairs up A');
    expect(row(true)).toBe('Stairs');
  });

  it('shows the selected object formatted until its edit button is pressed', () => {
    const { fixture, el } = setup(table, { editing: false });
    expect(el.querySelector('fieldset legend')?.textContent?.trim()).toBe('Table');
    // A long name is cut short on one line; the whole of it shows on hover.
    expect(el.querySelector('fieldset legend')?.classList).toContain('ellipsis');
    expect(el.querySelector('fieldset legend')?.getAttribute('title')).toBe(
      'Table: double-click to edit',
    );
    expect(el.querySelector('app-description-view strong')?.textContent).toBe('heavy');
    expect(el.querySelector('fieldset input, fieldset textarea')).toBeNull();
    const requested: MapObject[] = [];
    fixture.componentInstance.editRequested.subscribe((o) => requested.push(o));
    (el.querySelector('button[aria-label="Edit Table"]') as HTMLButtonElement).click();
    expect(requested).toEqual([table]);
  });

  it('opens the editor from the pencil on the card, or a double-click or F2 on its name', () => {
    const { fixture, el } = setup(table, { editing: false });
    const requested: MapObject[] = [];
    fixture.componentInstance.editRequested.subscribe((o) => requested.push(o));
    const legend = el.querySelector('fieldset legend')!;

    el.querySelector<HTMLButtonElement>('fieldset button.corner[aria-label="Edit Table"]')!.click();
    legend.dispatchEvent(new MouseEvent('dblclick'));
    legend.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2' }));

    expect(requested).toEqual([table, table, table]);
  });

  it('offers players no pencil or double-click on the card', () => {
    const { fixture, el } = setup({ ...table, revealed: true }, { readOnly: true, editing: false });
    const requested: MapObject[] = [];
    fixture.componentInstance.editRequested.subscribe((o) => requested.push(o));
    expect(el.querySelector('fieldset button')).toBeNull();
    const legend = el.querySelector('fieldset legend')!;
    expect(legend.getAttribute('title')).toBe('Table');
    legend.dispatchEvent(new MouseEvent('dblclick'));
    expect(requested).toEqual([]);
  });

  it('closes the editor with Escape, saving the field being typed in first', async () => {
    const { fixture, el, field } = setup(table, { editing: false });
    document.body.appendChild(el);
    const changes: UpdateObjectCommand[] = [];
    let done = 0;
    providedBoardActions().updateObject.mockImplementation((c) => changes.push(c));
    fixture.componentInstance.done.subscribe(() => done++);
    fixture.componentRef.setInput('editingId', table.id);
    fixture.detectChanges();
    await fixture.whenStable();
    const name = field('Name');
    // The editor takes the focus on its name when it opens.
    expect(document.activeElement).toBe(name);
    // Leaving a changed field fires its change, as the browser does.
    name.addEventListener('blur', () => name.dispatchEvent(new Event('change')));
    name.value = 'Desk';

    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(changes).toEqual([expect.objectContaining({ objectId: 'o1', name: 'Desk' })]);
    expect(done).toBe(1);
    el.remove();
  });

  it('sets, uploads and removes the picture over the tokens, and keeps it when anything else changes', () => {
    const { fixture, field } = setup({ ...table, overheadImageId: 'roof' });
    const actions = providedBoardActions();
    const changes: UpdateObjectCommand[] = [];
    actions.updateObject.mockImplementation((c) => changes.push(c));
    const overhead = fixture.debugElement
      .queryAll(By.directive(ImageSelector))
      .map((d) => d.componentInstance as ImageSelector)
      .find((s) => s.title() === 'Over the tokens')!;
    expect(overhead.currentImageId()).toBe('roof');
    expect(overhead.clearable()).toBe(true);

    overhead.imageChosen.emit({ id: 'crown' } as ImageInfo);
    overhead.cleared.emit();
    const file = new File(['x'], 'roof.png');
    overhead.fileChosen.emit(file);
    enter(field('Opacity'), '50');

    expect(actions.setObjectImage.mock.calls).toEqual([
      [{ objectId: 'o1', imageId: 'crown', overhead: true }],
      [{ objectId: 'o1', imageId: null, overhead: true }],
    ]);
    expect(changes).toMatchObject([{ overheadImageId: 'roof', imageId: 'i1' }]);
    expect(actions.setObjectPicture).toHaveBeenCalledWith({ objectId: 'o1', file, overhead: true });
  });

  it('makes the selected object darkness, see-through and at first with no vision inside it', () => {
    const { field } = setup(table);
    const changes: UpdateObjectCommand[] = [];
    providedBoardActions().updateObject.mockImplementation((c) => changes.push(c));
    expect(field('Vision inside')).toBeFalsy();

    const darkness = field('Darkness');
    expect(darkness.checked).toBe(false);
    darkness.checked = true;
    darkness.dispatchEvent(new Event('change'));
    expect(changes).toEqual([
      expect.objectContaining({ objectId: 'o1', visionLimit: 0, opacity: DARKNESS_OPACITY }),
    ]);
  });

  it('keeps the opacity of an object already faded when it becomes darkness', () => {
    const { field } = setup({ ...table, opacity: 0.3 });
    const changes: UpdateObjectCommand[] = [];
    providedBoardActions().updateObject.mockImplementation((c) => changes.push(c));
    const darkness = field('Darkness');
    darkness.checked = true;
    darkness.dispatchEvent(new Event('change'));
    expect(changes).toEqual([expect.objectContaining({ visionLimit: 0, opacity: 0.3 })]);
  });

  /** Types the text in the field and leaves it, as the change event does; gives what the field shows then. */
  function enter(field: HTMLInputElement, text: string): string {
    field.value = text;
    field.dispatchEvent(new Event('change'));
    return field.value;
  }

  it('sets the opacity as a whole percentage from 10 to 100, keeping it when the field is cleared', () => {
    const { field } = setup(table);
    const changes: UpdateObjectCommand[] = [];
    providedBoardActions().updateObject.mockImplementation((c) => changes.push(c));
    const opacity = field('Opacity');
    expect(opacity.value).toBe('100');

    expect(enter(opacity, '40')).toBe('40');
    // Outside 10 to 100 the nearest is taken, and shown; 150 is the 100 it is already.
    expect(enter(opacity, '5')).toBe('10');
    expect(enter(opacity, '150')).toBe('100');
    expect(enter(opacity, '39.6')).toBe('40');
    expect(enter(opacity, '')).toBe('100');
    expect(changes.map((c) => [c.objectId, c.opacity])).toEqual([
      ['o1', 0.4],
      ['o1', 0.1],
      ['o1', 0.4],
    ]);
  });

  it('sets how far PCs see inside darkness, and turns darkness off again', () => {
    const { field } = setup({ ...table, visionLimit: 1 });
    const changes: UpdateObjectCommand[] = [];
    providedBoardActions().updateObject.mockImplementation((c) => changes.push(c));
    const limit = field('Vision inside');
    expect(limit.value).toBe('1');

    expect(enter(limit, '2')).toBe('2');
    // Whole squares within the longest vision; 1.4 is the 1 it is already, and a cleared field keeps the limit.
    expect(enter(limit, '1.4')).toBe('1');
    expect(enter(limit, '31')).toBe('30');
    expect(enter(limit, '')).toBe('1');

    const darkness = field('Darkness');
    darkness.checked = false;
    darkness.dispatchEvent(new Event('change'));
    expect(changes.map((c) => c.visionLimit)).toEqual([2, 30, null]);
  });

  it('sets the size in squares to two decimals within the sizes allowed, keeping it when cleared', () => {
    const { field } = setup(table);
    const changes: UpdateObjectCommand[] = [];
    providedBoardActions().updateObject.mockImplementation((c) => changes.push(c));
    const width = field('Width');
    expect(width.value).toBe('2');

    expect(enter(width, '1.234')).toBe('1.23');
    expect(enter(width, '0')).toBe('0.1');
    expect(enter(width, '60')).toBe('50');
    expect(enter(width, '')).toBe('2');
    expect(enter(field('Height'), '3')).toBe('3');
    expect(changes.map((c) => [c.width, c.height])).toEqual([
      [1.23, 1],
      [0.1, 1],
      [50, 1],
      [2, 3],
    ]);
  });

  it('turns the object to any number of degrees, keeping its rotation when the field is cleared', () => {
    const { field } = setup({ ...table, rotation: 45 });
    const rotations: number[] = [];
    providedBoardActions().rotateObjectTo.mockImplementation((_id, rotation) =>
      rotations.push(rotation),
    );
    const rotation = field('Rotation');
    expect(rotation.value).toBe('45');
    // The arrows step by the angle a turn with Alt held snaps to.
    expect(rotation.step).toBe(String(ROTATE_SNAP_DEGREES));

    expect(enter(rotation, '')).toBe('45');
    expect(enter(rotation, '405')).toBe('45');
    expect(enter(rotation, '370.1')).toBe('10.1');
    expect(enter(rotation, '-90')).toBe('270');
    expect(rotations).toEqual([10.1, 270]);
  });

  it('edits the description, and closes the editor with Done on the top of the card', () => {
    const { fixture, el } = setup(table);
    const changes: UpdateObjectCommand[] = [];
    let done = 0;
    providedBoardActions().updateObject.mockImplementation((c) => changes.push(c));
    fixture.componentInstance.done.subscribe(() => done++);
    const description = el.querySelector('textarea') as HTMLTextAreaElement;
    expect(description.value).toBe('A **heavy** oak table');
    description.value = ' Scratched ';
    description.dispatchEvent(new Event('change'));
    expect(changes).toEqual([
      expect.objectContaining({ objectId: 'o1', name: 'Table', description: 'Scratched' }),
    ]);

    const dones = [...el.querySelectorAll('button')].filter(
      (b) => b.textContent?.trim() === 'Done',
    );
    // One Done, on the top of the card where the pencil was.
    expect(dones.length).toBe(1);
    expect(dones[0].classList).toContain('corner');
    dones[0].click();
    expect(done).toBe(1);
  });

  it('keeps edit and delete in the group that shows on a hovered row, and the rest always in view', () => {
    const light = { range: 4, color: '#ffd9a0', intensity: 1, shadows: true, lit: true };
    const { el } = setup({ ...table, light }, { editing: false });
    const inExtra = (label: string) =>
      !!el.querySelector(`[role=listitem] button[aria-label="${label}"]`)!.closest('.extra');
    expect(['Edit Table', 'Delete Table'].map(inExtra)).toEqual([true, true]);
    expect(['Reveal Table', 'Lock Table', 'Put out Table'].map(inExtra)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it.each([false, true])(
    'centers the map on an object double-clicked in the list, with no button for it (player: %s)',
    (readOnly) => {
      const { el } = setup({ ...table, revealed: true }, { editing: false, readOnly });
      const pick = el.querySelector('button[aria-label="Select Table"]') as HTMLButtonElement;
      const { centerObject } = providedBoardActions();

      pick.click();
      expect(centerObject).not.toHaveBeenCalled();
      pick.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

      expect(centerObject).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'o1' }));
      expect(el.querySelector('button[aria-label="Center map on Table"]')).toBeNull();
      // The row tells how, and that the center key does the same.
      expect(pick.title).toBe('Select Table; double-click or press C to center the map on it');
      expect(pick.getAttribute('aria-keyshortcuts')).toBe('C');
    },
  );

  it('gives players only the list and the description of the selected object', () => {
    const { el } = setup({ ...table, revealed: true }, { readOnly: true });
    expect(el.querySelector('[role=listitem] .name')?.textContent).toBe('Table');
    for (const label of ['Edit Table', 'Hide Table', 'Delete Table', 'New object']) {
      expect(el.querySelector(`button[aria-label="${label}"]`)).toBeNull();
    }
    expect(el.querySelector('[data-reorder-handle], [draggable]')).toBeNull();
    expect(el.querySelector('app-description-view strong')?.textContent).toBe('heavy');
    expect(el.querySelector('fieldset input, fieldset textarea')).toBeNull();
  });

  it('shows the description when a row is hovered or focused', () => {
    const { fixture, el } = setup(table, { editing: false });
    const row = el.querySelector('[role=listitem]') as HTMLElement;
    row.dispatchEvent(new FocusEvent('focusin'));
    fixture.detectChanges();
    const tip = el.querySelector('[role=tooltip]');
    expect(tip?.querySelector('strong')?.textContent).toBe('heavy');
    expect(tip?.textContent).not.toContain('Controlled by');
    row.dispatchEvent(new FocusEvent('focusout'));
    fixture.detectChanges();
    expect(el.querySelector('[role=tooltip]')).toBeNull();
  });

  it('shows a round object with a diameter instead of width and height, and reports choosing Circle', () => {
    const { fixture, labels, field } = setup(table);
    expect(labels()).toContain('Width (squares)');
    expect(field('Rectangle').checked).toBe(true);
    expect(field('Circle').checked).toBe(false);
    const changes: UpdateObjectCommand[] = [];
    providedBoardActions().updateObject.mockImplementation((c) => changes.push(c));

    field('Circle').click();
    expect(changes.at(-1)).toMatchObject({ objectId: 'o1', round: true, width: 2 });

    fixture.componentRef.setInput('selected', { ...table, round: true, height: 2 });
    fixture.detectChanges();
    expect(labels()).toContain('Diameter (squares)');
    expect(labels()).not.toContain('Width (squares)');
    expect(labels()).not.toContain('Height (squares)');
    expect(field('Diameter').value).toBe('2');
  });

  it('edits the color of the selected object below its image', () => {
    const { fixture, el } = setup(table);
    const changes: UpdateObjectCommand[] = [];
    providedBoardActions().updateObject.mockImplementation((c) => changes.push(c));
    const color = colorSwatch(el, 'Color');
    expect(color.dataset['color']).toBe('#808080');
    const picker = el.querySelector('app-image-selector')!;
    expect(picker.compareDocumentPosition(color) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    pickColor(fixture, color, '#aa3300');

    expect(changes.at(-1)).toMatchObject({ objectId: 'o1', color: '#aa3300', imageId: 'i1' });
  });

  it('adds an object without an image once it has a name', () => {
    const { fixture, el } = setup(null);
    (el.querySelector('button[aria-label="New object"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    const add = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add to board'),
    ) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    const added: NewObject[] = [];
    providedBoardActions().addObject.mockImplementation(async (o) => void added.push(o));

    const name = el.querySelector('input[aria-label="Name"]') as HTMLInputElement;
    name.value = 'Pillar';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(add.disabled).toBe(false);
    add.click();

    expect(added).toEqual([
      {
        name: 'Pillar',
        width: 1,
        height: 1,
        round: false,
        image: null,
        imageId: null,
        color: '#808080',
      },
    ]);
  });

  it('starts a new object with the first color of the object palette', () => {
    localStorage.clear();
    TestBed.inject(SettingsService).setPaletteColor('object', 0, '#334455');
    const { fixture, el } = setup(null);
    (el.querySelector('button[aria-label="New object"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(colorSwatch(el, 'Color').dataset['color']).toBe('#334455');
    localStorage.clear();
  });

  it('shows a plain swatch for an object without an image and offers to remove an image', () => {
    const { fixture, el } = setup({ ...table, imageId: null });
    expect(el.querySelector('.swatch.plain')).not.toBeNull();
    expect(el.querySelector('button[aria-label="Remove image"]')).toBeNull();

    fixture.componentRef.setInput('selected', table);
    fixture.componentRef.setInput('objects', [table]);
    fixture.detectChanges();
    expect(el.querySelector('button[aria-label="Remove image"]')).not.toBeNull();
  });

  it('adds a round object as wide as it is high', () => {
    const { fixture, el, field } = setup(null);
    (el.querySelector('button[aria-label="New object"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    const added: NewObject[] = [];
    providedBoardActions().addObject.mockImplementation(async (o) => void added.push(o));

    const name = el.querySelector('input[aria-label="Name"]') as HTMLInputElement;
    name.value = 'Well';
    name.dispatchEvent(new Event('input'));
    field('Circle').click();
    fixture.detectChanges();
    const diameter = field('Diameter');
    diameter.value = '1.5';
    diameter.dispatchEvent(new Event('input'));
    const form = fixture.debugElement.query(By.directive(NewObjectForm))
      .componentInstance as NewObjectForm;
    form['chooseImage']({ id: 'i1', name: 'well' } as never);
    fixture.detectChanges();
    (
      Array.from(el.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Add to board'),
      ) as HTMLButtonElement
    ).click();

    expect(added).toEqual([
      {
        name: 'Well',
        width: 1.5,
        height: 1.5,
        round: true,
        image: null,
        imageId: 'i1',
        color: '#808080',
      },
    ]);
  });

  describe('right-click menu', () => {
    const chair: MapObject = { ...table, id: 'o2', name: 'Chair', stackOrder: 2 };
    const rug: MapObject = { ...table, id: 'o3', name: 'Rug', stackOrder: 3 };

    function setupMenu(objects: MapObject[], readOnly = false) {
      const fixture = TestBed.createComponent(ObjectPanel);
      fixture.componentRef.setInput('objects', objects);
      fixture.componentRef.setInput('readOnly', readOnly);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      const actions = providedBoardActions();
      const picked = () => actions.selectObject.mock.calls.map(([id]) => id);
      const ids = (objects: readonly MapObject[]) => objects.map((o) => o.id);
      const restacks = () =>
        actions.restackObjects.mock.calls.map(([os, place]) => [ids(os), place]);
      const duplicated = () => actions.duplicateObjects.mock.calls.map(([os]) => ids(os));
      const reveals = () =>
        actions.revealObjects.mock.calls.map(([os, revealed]) => [ids(os), revealed]);
      const locks = () => actions.lockObjects.mock.calls.map(([os, locked]) => [ids(os), locked]);
      const rightClick = (name: string) => {
        const row = [...el.querySelectorAll<HTMLElement>('.row')].find(
          (r) => r.querySelector('.name')?.textContent === name,
        )!;
        const event = new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 50,
          clientY: 60,
        });
        row.dispatchEvent(event);
        fixture.detectChanges();
        return event;
      };
      const item = (text: string) =>
        [...el.querySelectorAll<HTMLButtonElement>('app-object-menu [role=menuitem]')].find(
          (b) => b.textContent?.trim() === text,
        );
      return {
        fixture,
        el,
        picked,
        restacks,
        duplicated,
        reveals,
        locks,
        rightClick,
        item,
        actions,
      };
    }

    it('selects the object and brings it to the front or sends it to the back', () => {
      const { fixture, picked, restacks, rightClick, item } = setupMenu([table, chair, rug]);
      expect(rightClick('Chair').defaultPrevented).toBe(true);
      expect(picked()).toEqual(['o2']);
      item('Bring to front')!.click();
      fixture.detectChanges();
      expect(item('Bring to front')).toBeUndefined();

      rightClick('Chair');
      item('Send to back')!.click();
      expect(restacks()).toEqual([
        [['o2'], 'front'],
        [['o2'], 'back'],
      ]);
    });

    it('acts on the objects selected with the row right-clicked, and counts them', () => {
      const { fixture, picked, restacks, duplicated, locks, rightClick, item, actions } = setupMenu(
        [table, chair, rug],
      );
      actions.selectedObjectIds.set(new Set(['o3', 'o2']));
      fixture.detectChanges();

      rightClick('Chair');
      expect(picked()).toEqual([]); // the selection stays
      expect(item('Bring 2 to front')!.disabled).toBe(true); // they are on top already
      item('Send 2 to back')!.click();
      rightClick('Chair');
      item('Duplicate 2')!.click();
      rightClick('Chair');
      item('Lock 2 in place')!.click();
      // The list shows the top first.
      expect(restacks()).toEqual([[['o3', 'o2'], 'back']]);
      expect(duplicated()).toEqual([['o3', 'o2']]);
      expect(locks()).toEqual([[['o3', 'o2'], true]]);

      // A row outside the selection is selected alone first.
      rightClick('Table');
      expect(picked()).toEqual(['o1']);
      expect(item('Duplicate')).toBeDefined();
    });

    it('disables the move to where the object already is', () => {
      const { rightClick, item } = setupMenu([table, chair, rug]);
      rightClick('Rug');
      expect(item('Bring to front')!.disabled).toBe(true);
      expect(item('Send to back')!.disabled).toBe(false);
    });

    it('duplicates the object, also when it is the only one', () => {
      const { fixture, rightClick, item, duplicated, restacks } = setupMenu([table]);
      expect(rightClick('Table').defaultPrevented).toBe(true);
      expect(item('Bring to front')!.disabled).toBe(true);
      expect(item('Send to back')!.disabled).toBe(true);
      item('Duplicate')!.click();
      fixture.detectChanges();
      expect(duplicated()).toEqual([['o1']]);
      expect(restacks()).toEqual([]);
      expect(item('Duplicate')).toBeUndefined();
    });

    it('shows a hidden object to the players, and hides one they see, with those selected with it', () => {
      const seen: MapObject = { ...chair, revealed: true };
      const { fixture, rightClick, item, reveals, actions } = setupMenu([table, seen, rug]);
      rightClick('Table');
      item('Show to players')!.click();
      rightClick('Chair');
      item('Hide from players')!.click();
      // Of several, as the one right-clicked is not.
      actions.selectedObjectIds.set(new Set(['o2', 'o3']));
      fixture.detectChanges();
      rightClick('Rug');
      item('Show 2 to players')!.click();
      expect(reveals()).toEqual([
        [['o1'], true],
        [['o2'], false],
        [['o3', 'o2'], true],
      ]);
    });

    it('locks the object in place, and unlocks a locked one', () => {
      const locked: MapObject = { ...chair, locked: true };
      const { rightClick, item, locks } = setupMenu([table, locked]);
      rightClick('Table');
      item('Lock in place')!.click();
      rightClick('Chair');
      item('Unlock')!.click();
      expect(locks()).toEqual([
        [['o1'], true],
        [['o2'], false],
      ]);
    });

    it('is not offered to players', () => {
      const player = setupMenu([table, chair], true);
      expect(player.rightClick('Chair').defaultPrevented).toBe(false);
      expect(player.item('Send to back')).toBeUndefined();
    });
  });

  describe('restacking', () => {
    const chair: MapObject = { ...table, id: 'o2', name: 'Chair', stackOrder: 2 };
    const rug: MapObject = { ...table, id: 'o3', name: 'Rug', stackOrder: 3 };

    function setupStack(objects: MapObject[]) {
      const fixture = TestBed.createComponent(ObjectPanel);
      fixture.componentRef.setInput('objects', objects);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      const orders: string[][] = [];
      providedBoardActions().reorderObjects.mockImplementation((order) => orders.push(order));
      const rows = () => [...el.querySelectorAll<HTMLElement>('.row')];
      // Each row is 20px high from y = 0, as far as the drop is concerned.
      rows().forEach((r) => (r.getBoundingClientRect = () => ({ top: 0, height: 20 }) as DOMRect));
      const grip = (name: string) =>
        el.querySelector<HTMLButtonElement>(`button[aria-label="Move ${name} up or down"]`)!;
      const press = (name: string, key: string, altKey: boolean) =>
        grip(name).dispatchEvent(new KeyboardEvent('keydown', { key, altKey, cancelable: true }));
      const filter = (text: string) => {
        const input = el.querySelector<HTMLInputElement>('input[aria-label="Filter objects"]')!;
        input.value = text;
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };
      return { fixture, el, orders, rows, grip, press, filter };
    }

    it('moves an object up or down the stack with Alt and the arrow keys on its grip', () => {
      // Listed top first: Rug, Chair, Table.
      const { orders, grip, press } = setupStack([table, chair, rug]);
      expect(grip('Table').getAttribute('draggable')).toBe('true');
      press('Table', 'ArrowUp', false);
      press('Table', 'ArrowDown', false);
      expect(orders).toEqual([]);

      press('Table', 'ArrowUp', true);
      press('Rug', 'ArrowDown', true);
      press('Rug', 'ArrowUp', true); // already on top
      press('Table', 'ArrowDown', true); // already at the bottom
      expect(orders).toEqual([
        ['o3', 'o1', 'o2'],
        ['o2', 'o3', 'o1'],
      ]);
    });

    it('restacks an object dragged by its grip above or below another one', () => {
      const { orders, rows, grip } = setupStack([table, chair, rug]);
      const data = dataTransfer();
      grip('Rug').dispatchEvent(dragEvent('dragstart', data, { clientY: 10 }));
      rows()[2].dispatchEvent(dragEvent('drop', data, { clientY: 15 }));
      const again = dataTransfer();
      grip('Table').dispatchEvent(dragEvent('dragstart', again, { clientY: 10 }));
      rows()[0].dispatchEvent(dragEvent('drop', again, { clientY: 5 }));
      expect(orders).toEqual([
        ['o2', 'o1', 'o3'],
        ['o1', 'o3', 'o2'],
      ]);
    });

    it('moves an object past the objects the filter shows, leaving the others where they are', () => {
      const objects = Array.from({ length: 12 }, (_, i) => ({
        ...table,
        id: `o${i + 1}`,
        name: i % 2 ? `Chair ${i + 1}` : `Barrel ${i + 1}`,
        stackOrder: i + 1,
      }));
      const { fixture, orders, filter } = setupStack(objects);
      filter('Chair');
      // Shown top first: Chair 12, Chair 10, Chair 8 and so on; Barrel 9 is filtered out between Chair 10 and 8.
      const grip = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
        'button[aria-label="Move Chair 10 up or down"]',
      )!;
      grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true }));
      expect(orders).toEqual([
        ['o12', 'o11', 'o9', 'o8', 'o10', 'o7', 'o6', 'o5', 'o4', 'o3', 'o2', 'o1'],
      ]);
    });
  });

  describe('filter and selection', () => {
    const many = (count: number): MapObject[] =>
      Array.from({ length: count }, (_, i) => ({
        ...table,
        id: `o${i + 1}`,
        name: i % 2 ? `Chair ${i + 1}` : `Barrel ${i + 1}`,
        revealed: i === 0,
        stackOrder: i + 1,
      }));

    /** The panel inside a stand-in board page that selects what the list picks, as the real one does. */
    function setupList(objects: MapObject[], readOnly = false) {
      const fixture = TestBed.createComponent(ObjectPanel);
      fixture.componentRef.setInput('objects', objects);
      fixture.componentRef.setInput('readOnly', readOnly);
      fixture.componentRef.setInput('editingId', null);
      const actions = providedBoardActions();
      const changes: UpdateObjectCommand[] = [];
      const removed: string[][] = [];
      // The selection is shared with the map; its primary object is the card shown.
      const showPrimary = (id: string | null | undefined) =>
        fixture.componentRef.setInput('selected', objects.find((o) => o.id === id) ?? null);
      actions.selectObject.mockImplementation((id) => {
        actions.selectedObjectIds.set(new Set(id ? [id] : []));
        showPrimary(id);
      });
      actions.toggleObject.mockImplementation((id) => {
        const ids = new Set(actions.selectedObjectIds());
        if (!ids.delete(id)) {
          ids.add(id);
        }
        actions.selectedObjectIds.set(ids);
        showPrimary([...ids].at(-1));
      });
      actions.selectObjects.mockImplementation((ids) => {
        actions.selectedObjectIds.set(new Set(ids));
        showPrimary(ids.at(-1));
      });
      actions.lockObjects.mockImplementation((list, locked) =>
        list
          .filter((o) => o.locked !== locked)
          .forEach((o) => changes.push({ objectId: o.id, locked } as UpdateObjectCommand)),
      );
      actions.revealObjects.mockImplementation((list, revealed) =>
        list
          .filter((o) => o.revealed !== revealed)
          .forEach((o) => changes.push({ objectId: o.id, revealed } as UpdateObjectCommand)),
      );
      actions.updateObject.mockImplementation((c) => changes.push(c));
      actions.removeObjects.mockImplementation((list) => removed.push(list.map((o) => o.id)));
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      const rows = () => [...el.querySelectorAll<HTMLElement>('.row')];
      const names = () => rows().map((r) => r.querySelector('.name')?.textContent);
      const marked = () =>
        rows()
          .filter((r) => r.classList.contains('selected'))
          .map((r) => r.querySelector('.name')?.textContent);
      const click = (name: string, keys: MouseEventInit = {}) => {
        el.querySelector<HTMLButtonElement>(`button[aria-label="Select ${name}"]`)!.dispatchEvent(
          new MouseEvent('click', { bubbles: true, ...keys }),
        );
        fixture.detectChanges();
      };
      const button = (label: string) =>
        el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
      const filter = (text: string) => {
        const input = el.querySelector<HTMLInputElement>('input[aria-label="Filter objects"]')!;
        input.value = text;
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };
      return { fixture, el, changes, removed, names, marked, click, button, filter };
    }

    it('offers a filter by name once there are more than a few objects', () => {
      expect(
        setupList(many(LIST_FILTER_FROM)).el.querySelector('[aria-label="Filter objects"]'),
      ).toBeNull();
      const { names, filter, el } = setupList(many(LIST_FILTER_FROM + 1));
      filter(' chair ');
      expect(names()).toEqual(['Chair 10', 'Chair 8', 'Chair 6', 'Chair 4', 'Chair 2']);
      filter('stool');
      expect(names()).toEqual([]);
      expect(el.textContent).toContain('No object matches.');
    });

    it('adds and takes away one object with Ctrl or Cmd, and a range with Shift', () => {
      const { click, marked } = setupList(many(5));
      click('Barrel 5');
      click('Barrel 3', { shiftKey: true });
      expect(marked()).toEqual(['Barrel 5', 'Chair 4', 'Barrel 3']);
      click('Chair 4', { ctrlKey: true });
      expect(marked()).toEqual(['Barrel 5', 'Barrel 3']);
      click('Barrel 1', { metaKey: true });
      expect(marked()).toEqual(['Barrel 5', 'Barrel 3', 'Barrel 1']);
      click('Chair 2');
      expect(marked()).toEqual(['Chair 2']);
    });

    it('ranges over the rows the filter shows', () => {
      const { click, marked, filter } = setupList(many(LIST_FILTER_FROM + 1));
      filter('barrel');
      click('Barrel 11');
      click('Barrel 7', { shiftKey: true });
      expect(marked()).toEqual(['Barrel 11', 'Barrel 9', 'Barrel 7']);
    });

    it('shows the selection made on the map, which it shares', () => {
      const { fixture, click, marked } = setupList(many(3));
      click('Barrel 3');
      click('Barrel 1', { shiftKey: true });
      providedBoardActions().selectedObjectIds.set(new Set(['o2', 'o3']));
      fixture.componentRef.setInput('selected', many(3)[1]);
      fixture.detectChanges();
      expect(marked()).toEqual(['Barrel 3', 'Chair 2']);
    });

    it('selects with the map: Ctrl adds or takes away one, Shift a range ending at the one clicked', () => {
      const { click } = setupList(many(4));
      const actions = providedBoardActions();
      click('Chair 4');
      click('Chair 2', { shiftKey: true });
      expect(actions.selectObjects).toHaveBeenLastCalledWith(['o4', 'o3', 'o2']);
      click('Barrel 3', { ctrlKey: true });
      expect(actions.toggleObject).toHaveBeenLastCalledWith('o3');
      expect([...actions.selectedObjectIds()]).toEqual(['o4', 'o2']);
    });

    it('reveals, hides and deletes every selected object with one of their buttons', () => {
      const { click, button, changes, removed } = setupList(many(4));
      click('Chair 4');
      click('Chair 2', { shiftKey: true });
      // Chair 2 is hidden: revealing it reveals the others selected, of which only Barrel 3 and Chair 4 are hidden.
      button('Reveal 3 objects')!.click();
      expect(changes.map((c) => [c.objectId, c.revealed])).toEqual([
        ['o4', true],
        ['o3', true],
        ['o2', true],
      ]);
      button('Delete 3 objects')!.click();
      expect(removed).toEqual([['o4', 'o3', 'o2']]);
      // A row outside the selection still acts on its own object.
      button('Delete Barrel 1')!.click();
      expect(removed.at(-1)).toEqual(['o1']);
    });

    it('locks and unlocks every selected object with one of their lock buttons', () => {
      const objects = many(4).map((o) => ({ ...o, locked: o.id === 'o3' }));
      const { click, button, changes } = setupList(objects);
      expect(button('Unlock Barrel 3')!.getAttribute('aria-pressed')).toBe('true');
      expect(button('Lock Chair 4')!.getAttribute('aria-pressed')).toBe('false');
      click('Chair 4');
      click('Chair 2', { shiftKey: true });
      // Chair 4 is not locked: locking it locks the others selected, of which Barrel 3 already is.
      button('Lock 3 objects')!.click();
      expect(changes.map((c) => [c.objectId, c.locked])).toEqual([
        ['o4', true],
        ['o2', true],
      ]);
      // A row outside the selection still acts on its own object.
      button('Lock Barrel 1')!.click();
      expect(changes.at(-1)).toMatchObject({ objectId: 'o1', locked: true });
    });

    it('makes the closed padlock of a locked object stand out from the open, gray ones', () => {
      const objects = many(4).map((o) => ({ ...o, locked: o.id === 'o3' }));
      const { button } = setupList(objects);
      const locked = button('Unlock Barrel 3')!;
      const open = button('Lock Chair 4')!;
      expect(locked.classList.contains('locked')).toBe(true);
      expect(open.classList.contains('locked')).toBe(false);
      expect(locked.querySelector('svg')!.innerHTML).not.toBe(open.querySelector('svg')!.innerHTML);
    });

    it('lights and puts out an object that shines, with the others selected', () => {
      const light = { range: 4, color: '#ffffff', intensity: 1, shadows: true, lit: true };
      const objects = many(3).map((o) => (o.id === 'o2' ? { ...o, light } : o));
      const { button } = setupList(objects);
      const { lightObjects } = providedBoardActions();
      expect(button(`Put out ${objects[0].name}`)).toBeNull();
      const out = button(`Put out ${objects[1].name}`)!;
      expect(out.getAttribute('aria-pressed')).toBe('true');
      out.click();
      expect(lightObjects).toHaveBeenCalledWith([objects[1]], false);
    });

    describe('the selected object', () => {
      afterEach(() => vi.restoreAllMocks());

      /** The list's visible part is the first 100 pixels; the selected row is far below them. */
      function farDown() {
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
          this: HTMLElement,
        ) {
          if (this.classList.contains('list')) {
            return { top: 0, bottom: 100 } as DOMRect;
          }
          return (
            this.getAttribute('aria-current') === 'true'
              ? { top: 300, bottom: 330 }
              : { top: 0, bottom: 30 }
          ) as DOMRect;
        });
      }

      it('is scrolled into view, the one picked last of several, but not again when it only moves', async () => {
        farDown();
        const objects = many(LIST_FILTER_FROM + 2);
        const { fixture, el } = setupList(objects);
        const list = el.querySelector('.list') as HTMLElement;
        providedBoardActions().selectedObjectIds.set(new Set(['o2', 'o9']));
        fixture.componentRef.setInput('selected', objects[8]);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(list.scrollTop).toBe(234);
        expect(el.querySelector('[aria-current="true"] .name')?.textContent).toBe('Barrel 9');

        list.scrollTop = 0;
        fixture.componentRef.setInput('selected', { ...objects[8], x: 500 });
        fixture.detectChanges();
        await fixture.whenStable();
        expect(list.scrollTop).toBe(0);
      });

      it('scrolls nothing when the filter hides it', async () => {
        farDown();
        const objects = many(LIST_FILTER_FROM + 2);
        const { fixture, el, filter } = setupList(objects);
        const list = el.querySelector('.list') as HTMLElement;
        filter('chair');
        fixture.componentRef.setInput('selected', objects[8]); // Barrel 9
        fixture.detectChanges();
        await fixture.whenStable();
        expect(list.scrollTop).toBe(0);
      });
    });

    it('lets players select one object only, with no lock button', () => {
      const { click, marked, button } = setupList(many(3), true);
      click('Barrel 3');
      click('Barrel 1', { shiftKey: true });
      expect(marked()).toEqual(['Barrel 1']);
      expect(button('Lock Barrel 1')).toBeNull();
    });
  });
});
