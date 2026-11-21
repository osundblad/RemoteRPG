import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Gear } from '../../../core/models';
import { SheetGearList } from './sheet-gear-list';

function gear(id: string, name: string, active: boolean): Gear {
  return { id, name, active, armor: [], stats: [], skills: [] };
}

function create(readOnly: boolean) {
  const fixture = TestBed.createComponent(SheetGearList);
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
});
