import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FLOOR_TEXTURES } from '../../backgrounds/floor-tile';
import { provideBoardActions } from '../../../testing/board-actions';
import { floor } from '../../../testing/pixi-board';
import { Floor, ImageInfo } from '../../core/models';
import { BoardFloors, FloorLook, FloorTexture } from '../../pages/board/board-floors';
import { LibraryPicker } from '../../library/library-picker';
import { FloorPanel } from './floor-panel';

const LOOK: FloorLook = {
  tileSquares: 16,
  rotation: 0,
  offsetX: 35,
  offsetY: 0,
  softEdge: 0,
  opacity: 0.5,
};

describe('FloorPanel', () => {
  beforeEach(() => provideBoardActions());

  function setup(list: Floor[] = [], textures: Partial<ImageInfo>[] = []) {
    const selectedId = signal<string | null>(null);
    const floors = {
      textures: signal(textures as ImageInfo[]),
      busy: signal<string | null>(null),
      refusal: signal<string | null>(null),
      topFirst: signal(list),
      selectedId,
      selected: () => list.find((f) => f.id === selectedId()) ?? null,
      look: signal<FloorLook>(LOOK),
      texture: signal<FloorTexture>({ material: 'planks' }),
      refreshTextures: vi.fn(async () => undefined),
      pickOwn: vi.fn(async () => undefined),
      select: vi.fn((id: string) => selectedId.set(id)),
      pick: vi.fn(async () => undefined),
      upload: vi.fn(async () => undefined),
      useLibrary: vi.fn(async () => undefined),
      deleteTexture: vi.fn(async () => undefined),
      setLook: vi.fn(),
      rename: vi.fn(),
      reorder: vi.fn(),
      remove: vi.fn(),
    };
    TestBed.overrideProvider(BoardFloors, { useValue: floors });
    TestBed.configureTestingModule({ providers: [{ provide: BoardFloors, useValue: floors }] });
    const fixture = TestBed.createComponent(FloorPanel);
    const requested: string[] = [];
    fixture.componentInstance.drawRequested.subscribe(() => requested.push('draw'));
    fixture.componentInstance.editRequested.subscribe(() => requested.push('edit'));
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      el.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
    const field = (label: string) =>
      [...el.querySelectorAll<HTMLLabelElement>('.setting')]
        .find((l) => l.textContent?.trim() === label)!
        .querySelector('input')!;
    const type = (label: string, value: string) => {
      field(label).value = value;
      field(label).dispatchEvent(new Event('change'));
    };
    return { fixture, floors, el, button, field, type, requested };
  }

  it('offers the app’s textures and the campaign’s own, and asks for a floor to be drawn with the one picked', () => {
    const { floors, el, button, requested } = setup(
      [],
      [
        { id: 'p', name: 'Wooden planks', builtin: 'planks@1' },
        { id: 'm', name: 'Marble' },
      ],
    );
    expect(floors.refreshTextures).toHaveBeenCalled(); // afresh each time the section is shown
    expect(el.querySelectorAll('.texture').length).toBe(FLOOR_TEXTURES.length + 1);
    expect(button('Wooden planks').getAttribute('aria-pressed')).toBe('true');
    button('Grass').click();
    expect(floors.pick).toHaveBeenLastCalledWith({ material: 'grass' });
    button('Marble').click();
    // The campaign's own is picked once a fresh list says it is still there.
    expect(floors.pickOwn).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'm' }));
    expect(requested).toEqual(['draw', 'draw']);
  });

  describe('deleting a texture of the campaign’s own', () => {
    const press = (type: 'keydown' | 'keyup', key = ' ', target: EventTarget = document) =>
      target.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }));
    const click = (b: HTMLButtonElement, detail = 1) =>
      b.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));

    it('deletes it with a click while the erase key is held, as the GM’s own dice buttons, never one of the app’s', () => {
      const { fixture, floors, el, button } = setup([], [{ id: 'm', name: 'Marble' }]);
      expect(button('Marble').title).toBe('Marble; hold Space and click to delete');

      press('keydown');
      fixture.detectChanges();
      expect(el.querySelector('.textures')?.classList).toContain('removing');
      expect(button('Delete texture Marble').title).toBe('Delete texture Marble');
      click(button('Grass')); // the app's textures are only picked
      expect(floors.pick).toHaveBeenLastCalledWith({ material: 'grass' });
      click(button('Delete texture Marble'));
      expect(floors.deleteTexture).toHaveBeenCalledWith(expect.objectContaining({ id: 'm' }));
      expect(floors.pickOwn).not.toHaveBeenCalled();

      press('keyup');
      fixture.detectChanges();
      click(button('Marble'));
      expect(floors.pickOwn).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'm' }));
      expect(floors.deleteTexture).toHaveBeenCalledTimes(1);
    });

    it('picks rather than deletes when the erase key clicks a focused texture, or is typed in a field', () => {
      const { fixture, floors, el, button } = setup([], [{ id: 'm', name: 'Marble' }]);
      press('keydown');
      fixture.detectChanges();
      click(button('Delete texture Marble'), 0); // Space on a focused button clicks it, with no pointer
      expect(floors.deleteTexture).not.toHaveBeenCalled();
      expect(floors.pickOwn).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'm' }));
      press('keyup');

      press('keydown', ' ', el.querySelector('.setting input')!);
      fixture.detectChanges();
      expect(el.querySelector('.textures')?.classList).not.toContain('removing');
    });
  });

  it('marks a picture of the campaign’s own', () => {
    const { fixture, floors, button } = setup([], [{ id: 'm', name: 'Marble' }]);
    floors.texture.set({ imageId: 'm', name: 'Marble' });
    fixture.detectChanges();
    expect(button('Marble').classList).toContain('active');
    expect(button('Wooden planks').classList).not.toContain('active');
  });

  it('picks a texture for the floor selected without asking for another to be drawn', () => {
    const { fixture, floors, el, button, requested } = setup([floor({ id: 'f1', name: 'Deck' })]);
    expect(el.querySelector('.heading')?.textContent).toBe('Next floor');
    floors.selectedId.set('f1');
    fixture.detectChanges();
    expect(el.querySelector('.heading')?.textContent).toBe('Deck');
    button('Grass').click();
    expect(requested).toEqual([]);
  });

  it('uploads a picture, or takes one from the library', () => {
    const { fixture, floors, el, requested } = setup();
    const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
    const file = new File(['x'], 'tiles.png');
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));
    expect(floors.upload).toHaveBeenCalledWith(file);

    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Library')!.click();
    fixture.detectChanges();
    const picker = fixture.debugElement.query((n) => n.componentInstance instanceof LibraryPicker)
      .componentInstance as LibraryPicker;
    picker.picked.emit({ id: 'l', name: 'Marble' } as never);
    fixture.detectChanges();
    expect(floors.useLibrary).toHaveBeenCalledWith({ id: 'l', name: 'Marble' });
    expect(el.querySelector('app-library-picker')).toBeNull();
    expect(requested).toEqual(['draw', 'draw']);
  });

  it('shows the settings in squares, degrees and percent, and keeps them within their limits', () => {
    const { floors, field, type } = setup();
    expect(
      ['Repeat', 'Turn °', 'Shift →', 'Soft edge', 'Opacity %'].map((f) => field(f).value),
    ).toEqual(['16', '0', '0.5', '0', '50']);
    type('Shift →', '2');
    expect(floors.setLook).toHaveBeenLastCalledWith({ offsetX: 140 });
    type('Opacity %', '80');
    expect(floors.setLook).toHaveBeenLastCalledWith({ opacity: 0.8 });
    type('Turn °', '-90');
    expect(floors.setLook).toHaveBeenLastCalledWith({ rotation: 270 });
    type('Repeat', '1000');
    expect(floors.setLook).toHaveBeenLastCalledWith({ tileSquares: 40 });
    type('Soft edge', '-1');
    expect(floors.setLook).toHaveBeenLastCalledWith({ softEdge: 0 });
    floors.setLook.mockClear();
    type('Repeat', '');
    expect(floors.setLook).not.toHaveBeenCalled();
    expect(field('Repeat').value).toBe('16');
  });

  it('tells what is waited for, and why what was drawn makes no floor', () => {
    const { fixture, floors, el } = setup();
    floors.busy.set('Grass');
    floors.refusal.set('The room is not closed');
    fixture.detectChanges();
    expect(el.querySelector('[role=status]')?.textContent).toContain('Getting Grass');
    expect(el.querySelector('[role=alert]')?.textContent).toBe('The room is not closed');
  });

  describe('the list', () => {
    const list = [floor({ id: 'f2', name: 'Rug' }), floor({ id: 'f1', name: 'Planks' })];

    it('says when there is none', () => {
      expect(setup().el.textContent).toContain('No floors on this map.');
    });

    it('selects a floor for editing, and deletes one', () => {
      const { fixture, floors, el, button, requested } = setup(list);
      button('Select Planks').click();
      fixture.detectChanges();
      expect(floors.select).toHaveBeenCalledWith('f1');
      expect(requested).toEqual(['edit']);
      expect(el.querySelector('li.selected')?.textContent).toContain('Planks');
      button('Delete Rug').click();
      expect(floors.remove).toHaveBeenCalledWith(list[0]);
    });

    it('renames with a double click or F2, not with Escape', () => {
      const { fixture, floors, el, button } = setup(list);
      const rename = () => el.querySelector<HTMLInputElement>('.rename');
      const key = (k: string) => rename()!.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
      button('Select Rug').dispatchEvent(new MouseEvent('dblclick'));
      fixture.detectChanges();
      expect(document.activeElement).toBe(rename());
      rename()!.value = 'Carpet';
      key('Enter');
      fixture.detectChanges();
      expect(floors.rename).toHaveBeenCalledExactlyOnceWith('f2', 'Carpet');
      expect(rename()).toBeNull();

      button('Select Rug').dispatchEvent(new KeyboardEvent('keydown', { key: 'F2' }));
      fixture.detectChanges();
      key('Escape');
      fixture.detectChanges();
      expect(floors.rename).toHaveBeenCalledOnce();
    });

    it('is restacked with Alt and an arrow key on a row’s grip', () => {
      const { floors, button } = setup(list);
      button('Move Rug').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true }),
      );
      expect(floors.reorder).toHaveBeenCalledWith(['f1', 'f2']);
    });
  });
});
