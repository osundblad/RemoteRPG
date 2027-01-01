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
    ['changed', /the text has changed since/],
  ] as const)('says why it is not saved: %s', (why, text) => {
    expect(show(why).says).toMatch(text);
    expect(show(why).says).toContain('Check who sees it now');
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
    const title = signal('');
    const gmText = signal('');
    TestBed.runInInjectionContext(() => seedTexts(thing, unsaved, { title, gmText }));
    TestBed.tick();
    /** The board has the texts now. */
    const board = (texts: Partial<Thing>) => {
      thing.update((before) => ({ ...before, ...texts }));
      TestBed.tick();
    };
    /** The GM types, and what was typed is saved. */
    const save = (text: string) => {
      gmText.set(text);
      board({ gmText: text });
    };
    return { thing, unsaved, title, gmText, board, save };
  }

  it('follows another GM in a text that was not touched, and not in one that was', () => {
    const { title, gmText, board } = setup();
    gmText.set('AB');
    board({ title: 'Crypt', gmText: 'Theirs' });
    expect([title(), gmText()]).toEqual(['Crypt', 'AB']);
  });

  it('keeps the text typed last as the echoes of those before it come, and then follows again', () => {
    const { gmText, board, save } = setup();
    save('AB');
    save('ABC');
    board({ gmText: 'AB' });
    expect(gmText()).toBe('ABC');
    board({ gmText: 'ABC' });
    board({ gmText: 'Theirs' });
    expect(gmText()).toBe('Theirs');
  });

  it('keeps a text the server refused, also when another GM writes', () => {
    const { gmText, board, save } = setup();
    save('Too long');
    board({ gmText: 'A' });
    board({ gmText: 'Theirs' });
    expect(gmText()).toBe('Too long');
  });

  it('leaves a name as it is typed when the server only tidies it, or names what has none', () => {
    const { title, board } = setup();
    for (const [typed, tidied] of [
      ['The ', 'The'],
      ['', 'Note'],
    ]) {
      title.set(typed);
      board({ title: typed });
      board({ title: tidied });
      expect(title()).toBe(typed);
    }
  });

  it('follows the board in what is saved while another field is not', () => {
    const { unsaved, title, gmText, board } = setup();
    unsaved.set({ gmText: 'Mine' });
    gmText.set('Mine');
    board({ title: 'Crypt', gmText: 'Theirs' });
    expect([title(), gmText()]).toEqual(['Crypt', 'Mine']);
    unsaved.set(null); // discarded
    TestBed.tick();
    expect(gmText()).toBe('Theirs');
    board({ gmText: 'Mine' }); // only late
    expect(gmText()).toBe('Mine');
  });

  it('shows the texts of another thing, with what was not saved of them', () => {
    const { thing, unsaved, title, gmText } = setup();
    unsaved.set({ gmText: 'Mine' });
    thing.set({ id: 'n2', title: 'Inn', gmText: null });
    TestBed.tick();
    expect([title(), gmText()]).toEqual(['Inn', 'Mine']);
  });
});
