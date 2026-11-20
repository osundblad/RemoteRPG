import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Note } from '../core/models';
import { NoteWindow } from './note-window';

describe('NoteWindow', () => {
  afterEach(() => vi.restoreAllMocks());

  /** The pointer move listeners on the page, followed from here on. */
  function pagePointerMoveListeners(): Set<unknown> {
    const listeners = new Set<unknown>();
    const add = document.addEventListener.bind(document);
    const remove = document.removeEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
      if (type === 'pointermove') {
        listeners.add(listener);
      }
      add(type, listener, options);
    });
    vi.spyOn(document, 'removeEventListener').mockImplementation((type, listener, options) => {
      if (type === 'pointermove') {
        listeners.delete(listener);
      }
      remove(type, listener, options);
    });
    return listeners;
  }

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
    const dialogButton = (text: string) =>
      [...el.querySelectorAll('[role=dialog] button')].find(
        (b) => b.textContent?.trim() === text,
      ) as HTMLButtonElement | undefined;
    return { fixture, el, trash, dialogButton, deletes: () => deletes };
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
    const changes: { revealed: boolean }[] = [];
    fixture.componentInstance.changed.subscribe((edit) => changes.push(edit));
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
    expect(changes.at(-1)).toMatchObject({ title: 'Altar of bones', revealed: true });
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

  it('follows a drag of its title bar, listening to pointer moves on the page only while dragged', () => {
    const listeners = pagePointerMoveListeners();
    const { fixture, el } = setup({ title: 'Trap' });
    const window = el.querySelector('.window') as HTMLElement;
    const position = () => [window.style.left, window.style.top];
    const onPage = (type: string, clientX: number, clientY: number) => {
      document.dispatchEvent(new PointerEvent(type, { clientX, clientY }));
      fixture.detectChanges();
    };
    expect(position()).toEqual(['120px', '120px']);
    expect(listeners.size).toBe(0);
    onPage('pointermove', 300, 300);
    expect(position()).toEqual(['120px', '120px']);

    el.querySelector('.titlebar')!.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 150, clientY: 130 }),
    );
    expect(listeners.size).toBe(1);
    onPage('pointermove', 250, 200);
    expect(position()).toEqual(['220px', '190px']);

    onPage('pointerup', 250, 200);
    expect(listeners.size).toBe(0);
    onPage('pointermove', 400, 400);
    expect(position()).toEqual(['220px', '190px']);
  });

  it('stops listening to the page when closed in the middle of a drag', () => {
    const listeners = pagePointerMoveListeners();
    const { fixture, el } = setup({ title: 'Trap' });
    el.querySelector('.titlebar')!.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 150, clientY: 130 }),
    );
    expect(listeners.size).toBe(1);

    fixture.destroy();
    expect(listeners.size).toBe(0);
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

  it('asks about deleting outside the window, so the question is not hidden under other note windows', () => {
    const { fixture, el, trash } = setup({ title: 'Trap' });
    trash().click();
    fixture.detectChanges();
    const dialog = el.querySelector('[role=dialog]')!;
    expect(dialog).not.toBeNull();
    expect(el.querySelector('.window')!.contains(dialog)).toBe(false);
  });

  it('deletes an empty note without asking', () => {
    const { el, trash, deletes } = setup({ title: '  ' });
    trash().click();
    expect(deletes()).toBe(1);
    expect(el.querySelector('[role=dialog]')).toBeNull();
  });

  it('asks before deleting a note with any text, and deletes only when confirmed', () => {
    for (const text of [{ title: 'Trap' }, { playerText: 'A lever' }, { gmText: 'Deadly' }]) {
      const { fixture, el, trash, dialogButton, deletes } = setup(text);
      trash().click();
      fixture.detectChanges();
      expect(el.querySelector('[role=dialog] h2')?.textContent?.trim()).toBe('Delete note?');
      expect(deletes()).toBe(0);

      dialogButton('Cancel')!.click();
      fixture.detectChanges();
      expect(el.querySelector('[role=dialog]')).toBeNull();
      expect(deletes()).toBe(0);

      trash().click();
      fixture.detectChanges();
      dialogButton('Delete note')!.click();
      fixture.detectChanges();
      expect(deletes()).toBe(1);
      expect(el.querySelector('[role=dialog]')).toBeNull();
    }
  });
});
