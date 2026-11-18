import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { MapObject, UpdateObjectCommand } from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import { colorSwatch, pickColor } from '../../../testing/dom-helpers';
import { DARKNESS_OPACITY, movedTo, NewObject, ObjectPanel } from './object-panel';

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
  it('lets the GM import an objects zip, and links to the object generator', () => {
    const fixture = TestBed.createComponent(ObjectPanel);
    fixture.componentRef.setInput('objects', []);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const imported: File[] = [];
    fixture.componentInstance.imported.subscribe((file) => imported.push(file));
    const input = el.querySelector('input[aria-label="Objects zip file"]') as HTMLInputElement;
    const file = new File([new Uint8Array([1])], 'Forest.objects.zip', { type: 'application/zip' });

    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));

    expect(imported).toEqual([file]);
    expect(el.querySelector('a[href="#/objects"]')?.textContent).toContain('Make objects');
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

    expect(fixture.nativeElement.querySelector('input[aria-label="Objects zip file"]')).toBeNull();
  });
});

describe('ObjectPanel', () => {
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
    revealed: false,
    blocksVision: false,
    visionLimit: null,
    opacity: 1,
    color: '#808080',
    round: false,
    stackOrder: 1,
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

  it('shows the selected object formatted until its edit button is pressed', () => {
    const { fixture, el } = setup(table, { editing: false });
    expect(el.querySelector('fieldset legend')?.textContent?.trim()).toBe('Table');
    expect(el.querySelector('app-description-view strong')?.textContent).toBe('heavy');
    expect(el.querySelector('fieldset input, fieldset textarea')).toBeNull();
    const requested: MapObject[] = [];
    fixture.componentInstance.editRequested.subscribe((o) => requested.push(o));
    (el.querySelector('button[aria-label="Edit Table"]') as HTMLButtonElement).click();
    expect(requested).toEqual([table]);
  });

  it('makes the selected object darkness, see-through and at first with no vision inside it', () => {
    const { fixture, field } = setup(table);
    const changes: UpdateObjectCommand[] = [];
    fixture.componentInstance.changed.subscribe((c) => changes.push(c));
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
    const { fixture, field } = setup({ ...table, opacity: 0.3 });
    const changes: UpdateObjectCommand[] = [];
    fixture.componentInstance.changed.subscribe((c) => changes.push(c));
    const darkness = field('Darkness');
    darkness.checked = true;
    darkness.dispatchEvent(new Event('change'));
    expect(changes).toEqual([expect.objectContaining({ visionLimit: 0, opacity: 0.3 })]);
  });

  it('sets the opacity as a percentage from 10 to 100', () => {
    const { fixture, field } = setup(table);
    const changes: UpdateObjectCommand[] = [];
    fixture.componentInstance.changed.subscribe((c) => changes.push(c));
    const opacity = field('Opacity');
    expect(opacity.value).toBe('100');

    opacity.value = '40';
    opacity.dispatchEvent(new Event('change'));
    for (const invalid of ['5', '150', '']) {
      opacity.value = invalid;
      opacity.dispatchEvent(new Event('change'));
      expect(opacity.value).toBe('100');
    }
    expect(changes).toEqual([expect.objectContaining({ objectId: 'o1', opacity: 0.4 })]);
  });

  it('sets how far PCs see inside darkness, and turns darkness off again', () => {
    const { fixture, field } = setup({ ...table, visionLimit: 1 });
    const changes: UpdateObjectCommand[] = [];
    fixture.componentInstance.changed.subscribe((c) => changes.push(c));
    const limit = field('Vision inside');
    expect(limit.value).toBe('1');

    limit.value = '2';
    limit.dispatchEvent(new Event('change'));
    // Not a whole number of squares within the longest vision: the current limit is put back.
    limit.value = '1.5';
    limit.dispatchEvent(new Event('change'));
    expect(limit.value).toBe('1');
    limit.value = '31';
    limit.dispatchEvent(new Event('change'));

    const darkness = field('Darkness');
    darkness.checked = false;
    darkness.dispatchEvent(new Event('change'));
    expect(changes).toEqual([
      expect.objectContaining({ visionLimit: 2 }),
      expect.objectContaining({ visionLimit: null }),
    ]);
  });

  it('edits the description, and closes the editor with Done', () => {
    const { fixture, el } = setup(table);
    const changes: UpdateObjectCommand[] = [];
    let done = 0;
    fixture.componentInstance.changed.subscribe((c) => changes.push(c));
    fixture.componentInstance.done.subscribe(() => done++);
    const description = el.querySelector('textarea') as HTMLTextAreaElement;
    expect(description.value).toBe('A **heavy** oak table');
    description.value = ' Scratched ';
    description.dispatchEvent(new Event('change'));
    expect(changes).toEqual([
      expect.objectContaining({ objectId: 'o1', name: 'Table', description: 'Scratched' }),
    ]);

    (
      [...el.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Done',
      ) as HTMLButtonElement
    ).click();
    expect(done).toBe(1);
  });

  it('gives players only the list and the description of the selected object', () => {
    const { el } = setup({ ...table, revealed: true }, { readOnly: true });
    expect(el.querySelector('[role=listitem] .name')?.textContent).toBe('Table');
    expect(el.querySelector('button[aria-label="Center map on Table"]')).not.toBeNull();
    for (const label of ['Edit Table', 'Hide Table', 'Delete Table', 'New object']) {
      expect(el.querySelector(`button[aria-label="${label}"]`)).toBeNull();
    }
    expect(el.querySelector('.grip')).toBeNull();
    expect(el.querySelector('[role=listitem]')?.getAttribute('draggable')).toBeNull();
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
    fixture.componentInstance.changed.subscribe((c) => changes.push(c));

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
    const { fixture, el, field } = setup(table);
    const changes: UpdateObjectCommand[] = [];
    fixture.componentInstance.changed.subscribe((c) => changes.push(c));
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
    fixture.componentInstance.added.subscribe((o) => added.push(o));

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
    fixture.componentInstance.added.subscribe((o) => added.push(o));

    const name = el.querySelector('input[aria-label="Name"]') as HTMLInputElement;
    name.value = 'Well';
    name.dispatchEvent(new Event('input'));
    field('Circle').click();
    fixture.detectChanges();
    const diameter = field('Diameter');
    diameter.value = '1.5';
    diameter.dispatchEvent(new Event('input'));
    fixture.componentInstance['chooseImage']({ id: 'i1', name: 'well' } as never);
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
      const picked: (string | null)[] = [];
      const orders: string[][] = [];
      fixture.componentInstance.picked.subscribe((id) => picked.push(id));
      fixture.componentInstance.reordered.subscribe((order) => orders.push(order));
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
      return { fixture, el, picked, orders, rightClick, item };
    }

    it('selects the object and brings it to the front or sends it to the back', () => {
      const { fixture, picked, orders, rightClick, item } = setupMenu([table, chair, rug]);
      expect(rightClick('Chair').defaultPrevented).toBe(true);
      expect(picked).toEqual(['o2']);
      item('Bring to front')!.click();
      fixture.detectChanges();
      expect(item('Bring to front')).toBeUndefined();

      rightClick('Chair');
      item('Send to back')!.click();
      expect(orders).toEqual([
        ['o2', 'o3', 'o1'],
        ['o3', 'o1', 'o2'],
      ]);
    });

    it('disables the move to where the object already is', () => {
      const { rightClick, item } = setupMenu([table, chair, rug]);
      rightClick('Rug');
      expect(item('Bring to front')!.disabled).toBe(true);
      expect(item('Send to back')!.disabled).toBe(false);
    });

    it('is not offered to players, or for a lone object', () => {
      const player = setupMenu([table, chair], true);
      expect(player.rightClick('Chair').defaultPrevented).toBe(false);
      expect(player.item('Send to back')).toBeUndefined();
      const lone = setupMenu([table]);
      expect(lone.rightClick('Table').defaultPrevented).toBe(false);
      expect(lone.item('Send to back')).toBeUndefined();
    });
  });
});
