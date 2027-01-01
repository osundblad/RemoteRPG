import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Note } from '../core/models';
import { NoteWindow } from './note-window';

describe('NoteWindow', () => {
  afterEach(() => vi.restoreAllMocks());

  function setup(note: Partial<Note>) {
    const fixture = TestBed.createComponent(NoteWindow);
    fixture.componentRef.setInput('note', {
      id: 'n1',
      title: '',
      playerText: '',
      gmText: '',
      x: 0,
      y: 0,
      revealed: false,
      ...note,
    });
    fixture.componentRef.setInput('isGm', true);
    fixture.detectChanges();
    let deletes = 0;
    fixture.componentInstance.deleteRequested.subscribe(() => deletes++);
    const el = fixture.nativeElement as HTMLElement;
    const trash = () => el.querySelector('button[aria-label="Delete note"]') as HTMLButtonElement;
    return { fixture, el, trash, deletes: () => deletes };
  }

  it('says plainly who sees each text, and tells the formatting in a tooltip', () => {
    const { el } = setup({});
    const fields = [...el.querySelectorAll('label.field')].filter((f) =>
      f.querySelector('textarea'),
    );
    expect(fields.map((f) => f.querySelector('span')?.textContent?.trim())).toEqual([
      'Shown to players once revealed',
      'Only for you (GM)',
    ]);
    expect(el.textContent).not.toContain('markdown');
    expect(fields[0].querySelector('textarea')?.title).toContain('**bold**');
  });

  it('follows a reveal or hide made elsewhere, so an edit here does not undo it', () => {
    const { fixture, el } = setup({ title: 'Altar' });
    const changes: object[] = [];
    fixture.componentInstance.typed.subscribe((texts) => changes.push(texts));
    const checkbox = el.querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(checkbox.checked).toBe(false);

    fixture.componentRef.setInput('note', {
      id: 'n1',
      title: 'Altar',
      playerText: '',
      gmText: '',
      x: 0,
      y: 0,
      revealed: true,
    });
    fixture.detectChanges();
    expect(checkbox.checked).toBe(true);

    const title = el.querySelector('input[type=text]') as HTMLInputElement;
    title.value = 'Altar of bones';
    title.dispatchEvent(new Event('input'));
    expect(changes).toEqual([{ title: 'Altar of bones' }]);
  });

  it('reveals the note as the window has it, and hides it as it is', () => {
    const { fixture, el } = setup({ title: 'Altar', playerText: 'Dark.', gmText: 'A ghoul.' });
    const changes: object[] = [];
    fixture.componentInstance.changed.subscribe((change) => changes.push(change));
    const text = el.querySelector('textarea')!;
    text.value = 'Dark. Cold.';
    text.dispatchEvent(new Event('input'));
    fixture.componentRef.setInput('held', { playerText: 'Dark. Cold.' });
    fixture.componentRef.setInput('note', {
      ...fixture.componentInstance.note(),
      title: 'Tomb',
      playerText: 'From another GM', // the window still has what was typed
    });
    fixture.detectChanges();
    const revealed = el.querySelector('input[type=checkbox]') as HTMLInputElement;
    revealed.click();
    revealed.click();
    expect(changes).toEqual([
      { revealed: true, title: 'Tomb', playerText: 'Dark. Cold.', gmText: 'A ghoul.' },
      { revealed: false },
    ]);
  });

  it('shows what was not saved, to save once the board is back or to discard', () => {
    const { fixture, el } = setup({ title: 'Altar' });
    const settled: string[] = [];
    fixture.componentInstance.settled.subscribe((what) => settled.push(what));
    const title = () => (el.querySelector('input[type=text]') as HTMLInputElement).value;
    const button = (text: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('app-unsaved-text button')].find(
        (b) => b.textContent.trim() === text,
      )!;
    expect(el.querySelector('app-unsaved-text')).toBeNull();

    fixture.componentRef.setInput('unsaved', { title: 'Tomb' });
    fixture.detectChanges();
    expect(title()).toBe('Tomb'); // what Save saves
    expect(button('Save').disabled).toBe(true);
    const revealed = el.querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(revealed.disabled).toBe(true); // the players would get the text that is saved
    button('Discard').click();

    fixture.componentRef.setInput('maySave', true);
    fixture.detectChanges();
    button('Save').click();
    expect(settled).toEqual(['discard', 'save']);

    const { id, ...note } = fixture.componentInstance.note();
    fixture.componentRef.setInput('note', { ...note, id: `${id}-2` }); // as a window opened again
    fixture.detectChanges();
    expect(title()).toBe('Tomb');
    fixture.componentRef.setInput('unsaved', null);
    fixture.detectChanges();
    expect(title()).toBe('Altar');
    expect(el.querySelector('app-unsaved-text')).toBeNull();
  });

  it('hints at what it is called without a title', () => {
    const title = setup({ title: 'Note' }).el.querySelector<HTMLInputElement>('input[type=text]')!;
    expect([title.value, title.placeholder]).toEqual(['', 'Note']);
  });

  it('puts the cursor in the title when asked to, and only then', async () => {
    const titleOf = (el: HTMLElement) => el.querySelector('input[type=text]');

    const plain = setup({});
    document.body.appendChild(plain.el);
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.activeElement).not.toBe(titleOf(plain.el));
    plain.el.remove();

    const fixture = TestBed.createComponent(NoteWindow);
    fixture.componentRef.setInput('note', {
      id: 'n2',
      title: '',
      playerText: '',
      gmText: '',
      x: 0,
      y: 0,
      revealed: false,
    });
    fixture.componentRef.setInput('isGm', true);
    fixture.componentRef.setInput('focusTitle', true);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.activeElement).toBe(titleOf(el));
    el.remove();
  });

  it('stacks by the z-index it is given and asks to come to the front when pressed anywhere', () => {
    const { fixture, el } = setup({ title: 'Trap' });
    let focused = 0;
    fixture.componentInstance.focused.subscribe(() => focused++);
    fixture.componentRef.setInput('zIndex', 53);
    fixture.detectChanges();
    const window = el.querySelector('.window') as HTMLElement;
    expect(window.style.zIndex).toBe('53');

    el.querySelector('textarea')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(focused).toBe(1);
  });

  it('closes with an X button that says what it does, and shows a long title whole in a tooltip', () => {
    const title = 'The altar in the flooded crypt beneath the old chapel';
    const { fixture, el } = setup({ title });
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    const close = el.querySelector<HTMLButtonElement>('.titlebar button')!;
    expect(close.getAttribute('aria-label')).toBe('Close note');
    expect(close.title).toBe('Close note');
    expect(close.querySelector('app-icon')).not.toBeNull();
    expect(close.textContent?.trim()).toBe('');
    expect(el.querySelector('.titlebar .name')?.getAttribute('title')).toBe(title);

    close.click();
    expect(closed).toBe(1);
  });

  it('deletes a note at once, whatever it says, as tokens and objects are (the page offers Undo)', () => {
    for (const text of [
      { title: '  ' },
      { title: 'Trap' },
      { playerText: 'A lever' },
      { gmText: 'Deadly' },
    ]) {
      const { fixture, el, trash, deletes } = setup(text);
      trash().click();
      fixture.detectChanges();
      expect(deletes()).toBe(1);
      expect(el.querySelector('[role=dialog]')).toBeNull();
    }
  });

  it('tells each text typed on its own, and shows the title typed before it is saved', () => {
    const { fixture, el } = setup({ title: 'Altar' });
    const typed: object[] = [];
    const changed: object[] = [];
    fixture.componentInstance.typed.subscribe((texts) => typed.push(texts));
    fixture.componentInstance.changed.subscribe((edit) => changed.push(edit));
    const fields = [
      el.querySelector<HTMLInputElement>('input[type=text]')!,
      ...el.querySelectorAll('textarea'),
    ];
    ['Tomb', 'Dark', 'A ghoul'].forEach((text, i) => {
      fields[i].value = text;
      fields[i].dispatchEvent(new Event('input'));
    });
    fixture.detectChanges();

    expect(typed).toEqual([{ title: 'Tomb' }, { playerText: 'Dark' }, { gmText: 'A ghoul' }]);
    expect(changed).toEqual([]);
    expect(el.querySelector('app-floating-window')?.textContent).toContain('Tomb');

    el.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    expect(changed).toEqual([
      { revealed: true, title: 'Tomb', playerText: 'Dark', gmText: 'A ghoul' },
    ]);
  });
});
