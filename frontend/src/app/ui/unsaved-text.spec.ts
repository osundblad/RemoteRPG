import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type { UnsavedWhy } from '../core/board.store';
import { seedTexts, UnsavedText } from './unsaved-text';

describe('UnsavedText', () => {
  function show(why: UnsavedWhy, maySave = true) {
    const fixture = TestBed.createComponent(UnsavedText);
    fixture.componentRef.setInput('why', why);
    fixture.componentRef.setInput('maySave', maySave);
    fixture.componentRef.setInput('thing', {
      title: 'Tomb',
      playerText: 'Two bodies.',
      gmText: '',
    });
    fixture.componentRef.setInput('typed', { playerText: 'One body.', gmText: 'Lies' });
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return { fixture, host, says: host.querySelector('[role=status]')!.textContent };
  }

  it.each([
    ['away', /^Not saved\. Check who/],
    ['lost', /^The connection dropped before/],
    ['refused', /^This was not saved, as the server refused/],
    ['changed', /the text has changed since/],
  ] as const)('says why it is not saved: %s', (why, text) => {
    expect(show(why).says).toMatch(text);
    expect(show(why).says).toContain('who sees it now');
    const { host, says } = show(why, false);
    expect(says).toContain('once the board is back');
    expect(host.querySelector('button')!.disabled).toBe(true);
  });

  it('shows the saved texts that saving would replace, only when somebody changed them', () => {
    expect(show('lost').host.querySelector('details')).toBeNull();
    const details = show('changed').host.querySelector('details')!;
    expect([...details.querySelectorAll('div, p')].map((e) => e.textContent)).toEqual([
      'Text for players',
      'Two bodies.',
      'Only for you (GM)',
      '(empty)',
    ]);
  });

  it('has the GM save or discard it', () => {
    const { fixture, host } = show('lost');
    const settled = vi.fn();
    fixture.componentInstance.settled.subscribe(settled);
    host.querySelectorAll('button').forEach((button) => button.click());
    expect(settled.mock.calls).toEqual([['save'], ['discard']]);
  });
});

describe('seedTexts', () => {
  interface Thing {
    id: string;
    title: string;
    gmText: string | null;
  }

  function setup() {
    const thing = signal<Thing>({ id: 'n1', title: 'Tomb', gmText: 'A' });
    const unsaved = signal<Partial<Thing> | null>(null);
    const held = signal<Partial<Thing> | null>(null);
    const title = signal('');
    const gmText = signal('');
    TestBed.runInInjectionContext(() =>
      seedTexts(thing, unsaved, held, { title, gmText }, () => 'Note'),
    );
    TestBed.tick();
    /** The board has the texts now. */
    const board = (texts: Partial<Thing>) => {
      thing.update((before) => ({ ...before, ...texts }));
      TestBed.tick();
    };
    return { thing, unsaved, held, title, gmText, board };
  }

  it('follows another GM in a text that was not touched, and not in one that is held', () => {
    const { held, title, gmText, board } = setup();
    gmText.set('AB');
    held.set({ gmText: 'AB' });
    board({ title: 'Crypt', gmText: 'Theirs' });
    expect([title(), gmText()]).toEqual(['Crypt', 'AB']);
  });

  it('keeps a text typed back to the one that is saved while it is held, as it will be sent', () => {
    const { held, gmText, board } = setup();
    held.set({ gmText: 'A' });
    board({ gmText: 'Theirs' });
    expect(gmText()).toBe('A');
  });

  it('follows another GM who puts back the text of before, once the new one is saved', () => {
    const { held, gmText, board } = setup();
    gmText.set('AB');
    held.set({ gmText: 'AB' });
    board({ gmText: 'AB' });
    held.set(null);
    board({ gmText: 'A' });
    expect(gmText()).toBe('A');
  });

  it.each([
    ['The ', 'The'],
    ['', 'Note'],
  ])('leaves a name as it is typed when the server tidies it or puts one: "%s"', (typed, name) => {
    const { title, board } = setup();
    title.set(typed);
    board({ title: typed });
    board({ title: name });
    expect(title()).toBe(typed);
  });

  it('follows another GM who names what this one left without a name', () => {
    const { title, board } = setup();
    title.set('');
    board({ title: '' });
    board({ title: 'Note' });
    board({ title: 'Theirs' });
    expect(title()).toBe('Theirs');
  });

  it('leaves a name nobody gave out of the field, to be its hint', () => {
    const { thing, title, board } = setup();
    thing.set({ id: 'n2', title: 'Note', gmText: 'Note' });
    TestBed.tick();
    expect(title()).toBe('');
    board({ title: 'Theirs' });
    board({ title: 'Note' });
    expect(title()).toBe('');
  });

  it('shows what is not saved, also when that turns up later, and the board once it is discarded', () => {
    const { unsaved, title, gmText, board } = setup();
    unsaved.set({ gmText: 'Mine' });
    board({ title: 'Crypt', gmText: 'Theirs' });
    expect([title(), gmText()]).toEqual(['Crypt', 'Mine']);
    unsaved.set(null);
    TestBed.tick();
    expect(gmText()).toBe('Theirs');
    board({ gmText: 'Mine' }); // only late
    expect(gmText()).toBe('Mine');
  });

  it('leaves a name alone that is the hint on the way to a longer one, while it is not saved', () => {
    const { unsaved, title } = setup();
    for (const typed of ['N', 'No', 'Not', 'Note', 'Notes', 'Note', '']) {
      title.set(typed);
      unsaved.set({ title: typed });
      TestBed.tick();
      expect(title()).toBe(typed);
    }
  });

  it('shows the texts of another thing', () => {
    const { thing, title, gmText } = setup();
    thing.set({ id: 'n2', title: 'Inn', gmText: null });
    TestBed.tick();
    expect([title(), gmText()]).toEqual(['Inn', '']);
  });
});
