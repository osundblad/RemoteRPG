import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Gear, GearLook } from '../../../core/models';
import { SheetGearList } from './sheet-gear-list';

function gear(id: string, name: string, active: boolean): Gear {
  return { id, name, active, armor: [], stats: [], skills: [] };
}

function create(readOnly: boolean, look: GearLook | null = null) {
  const fixture = TestBed.createComponent(SheetGearList);
  fixture.componentRef.setInput('look', look);
  fixture.componentRef.setInput('gear', [
    gear('g1', 'Chain mail of {name}', true),
    gear('g2', 'Ring', false),
  ]);
  fixture.componentRef.setInput('readOnly', readOnly);
  fixture.componentRef.setInput('describe', (g: Gear) => (g.id === 'g1' ? 'AP 6' : 'CHA -4'));
  fixture.componentRef.setInput('shown', (text: string | null | undefined) =>
    (text ?? '').replace('{name}', 'Alva'),
  );
  fixture.detectChanges();
  const changes: { id: string; active: boolean }[] = [];
  fixture.componentInstance.activeChange.subscribe((c) => changes.push(c));
  const root = fixture.nativeElement as HTMLElement;
  return {
    root,
    changes,
    boxes: [...root.querySelectorAll<HTMLInputElement>('input[type=checkbox]')],
  };
}

describe('SheetGearList', () => {
  it('lists each piece as shown, with what it does, the ones off marked', () => {
    const { root, boxes } = create(false);

    const rows = [...root.querySelectorAll('li')];
    expect(rows.map((li) => li.querySelector('label')?.textContent?.trim())).toEqual([
      'Chain mail of Alva',
      'Ring',
    ]);
    expect(rows.map((li) => li.querySelector('.effects')?.textContent)).toEqual(['AP 6', 'CHA -4']);
    expect(rows.map((li) => li.classList.contains('off'))).toEqual([false, true]);
    expect(boxes.map((b) => b.checked)).toEqual([true, false]);
  });

  it('turns a piece on and off with its checkbox', () => {
    const { boxes, changes } = create(false);

    boxes[1].checked = true;
    boxes[1].dispatchEvent(new Event('change'));
    boxes[0].checked = false;
    boxes[0].dispatchEvent(new Event('change'));

    expect(changes).toEqual([
      { id: 'g2', active: true },
      { id: 'g1', active: false },
    ]);
  });

  it('only shows the pieces when read only', () => {
    expect(create(true).boxes.every((b) => b.disabled)).toBe(true);
  });

  it('shows only the names, or chips, with what each does on hover, still turned on and off', () => {
    const names = create(false, 'names');
    const rows = [...names.root.querySelectorAll('li')];
    expect(names.root.querySelector('.effects')).toBeNull();
    expect(rows.map((li) => li.querySelector('label')?.getAttribute('title'))).toEqual([
      'AP 6. On: its changes apply',
      'CHA -4. Off: its changes do not apply',
    ]);
    expect(names.root.querySelector('ul')?.classList.contains('chips')).toBe(false);

    const chips = create(false, 'chips');
    expect(chips.root.querySelector('ul')?.classList.contains('chips')).toBe(true);
    expect(chips.root.querySelector('.effects')).toBeNull();
    // The checkbox is hidden but there, for the keyboard and screen readers.
    expect(chips.boxes.map((b) => b.classList.contains('sr-only'))).toEqual([true, true]);
    chips.boxes[1].checked = true;
    chips.boxes[1].dispatchEvent(new Event('change'));
    expect(chips.changes).toEqual([{ id: 'g2', active: true }]);

    // As a list, with what each does on its line, the title says only whether it is on.
    const list = create(false);
    expect(list.root.querySelector('label')?.getAttribute('title')).toBe('On: its changes apply');
  });
});
