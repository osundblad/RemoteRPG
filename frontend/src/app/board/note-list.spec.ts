import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Note } from '../core/models';
import { NoteList } from './note-list';

function note(id: string, title: string, revealed = true): Note {
  return { id, title, playerText: '', gmText: null, x: 0, y: 0, revealed } as Note;
}

const notes = [
  note('n1', 'Room 10'),
  note('n2', 'room 2', false),
  note('n3', ''),
  note('n4', 'Altar'),
];

describe('NoteList', () => {
  function create(isGm: boolean, shown: Note[] = notes) {
    const fixture = TestBed.createComponent(NoteList);
    fixture.componentRef.setInput('notes', shown);
    fixture.componentRef.setInput('isGm', isGm);
    fixture.detectChanges();
    const events: unknown[] = [];
    const list = fixture.componentInstance;
    list.opened.subscribe((id) => events.push(['opened', id]));
    list.revealChange.subscribe((change) => events.push(['reveal', change]));
    list.deleteRequested.subscribe((id) => events.push(['delete', id]));
    const root = fixture.nativeElement as HTMLElement;
    const rows = () => [...root.querySelectorAll('li')];
    const titles = () => rows().map((li) => li.querySelector('.note-title')?.textContent?.trim());
    return { root, rows, titles, events };
  }

  it('lists every note for the GM by title, ignoring case and with numbers by value', () => {
    const { titles, rows } = create(true);

    expect(titles()).toEqual(['Untitled note', 'Altar', 'room 2', 'Room 10']);
    expect(rows()[2].classList).toContain('unpublished');
  });

  it('lists only the published notes for a player, without the GM’s buttons', () => {
    const { titles, root } = create(false);

    expect(titles()).toEqual(['Untitled note', 'Altar', 'Room 10']);
    expect(root.querySelector('button')).toBeNull();
  });

  it('opens a note on a double-click or Enter', () => {
    const { rows, events } = create(false);

    rows()[1].dispatchEvent(new MouseEvent('dblclick'));
    rows()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(events).toEqual([
      ['opened', 'n4'],
      ['opened', 'n1'],
    ]);
  });

  it('lets the GM reveal, hide and delete a note without opening it', () => {
    const { rows, events } = create(true);
    const room2 = rows()[2];
    const reveal = room2.querySelector<HTMLButtonElement>('[aria-label="Reveal room 2"]')!;
    const trash = room2.querySelector<HTMLButtonElement>('[aria-label="Delete room 2"]')!;

    reveal.click();
    reveal.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    rows()[1].querySelector<HTMLButtonElement>('[aria-label="Hide Altar"]')!.click();
    trash.click();
    trash.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(events).toEqual([
      ['reveal', { id: 'n2', revealed: true }],
      ['reveal', { id: 'n4', revealed: false }],
      ['delete', 'n2'],
    ]);
  });

  it('says so when the map has no notes', () => {
    expect(create(true, []).root.textContent).toContain('No notes on this map.');
  });
});
