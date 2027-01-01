import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FloatingWindow } from './floating-window';

@Component({
  imports: [FloatingWindow],
  template: `
    <app-floating-window
      [name]="name()"
      [nameTitle]="nameTitle()"
      closeLabel="Close note"
      [label]="label()"
      [startX]="120"
      [startY]="100"
      [zIndex]="53"
      (closed)="closes = closes + 1"
      (nameDoubleClicked)="doubleClicks = doubleClicks + 1"
    >
      <button windowAction type="button" class="options">Options</button>
      <p class="body">The altar</p>
    </app-floating-window>
  `,
})
class Host {
  readonly name = signal('Trap');
  readonly nameTitle = signal<string | undefined>(undefined);
  readonly label = signal<string | undefined>(undefined);
  closes = 0;
  doubleClicks = 0;
}

describe('FloatingWindow', () => {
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

  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const window = el.querySelector<HTMLElement>('app-floating-window')!;
    const position = () => [window.style.left, window.style.top];
    const press = (target: Element, clientX = 150, clientY = 130) =>
      target.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX, clientY }),
      );
    const onPage = (type: string, clientX: number, clientY: number) => {
      document.dispatchEvent(new PointerEvent(type, { clientX, clientY }));
      fixture.detectChanges();
    };
    return { fixture, el, window, position, press, onPage };
  }

  it('is the window itself: placed where it starts, stacked as asked, with its content after the title bar', () => {
    const { el, window, position } = setup();
    expect(window.classList).toContain('window');
    expect(window.classList).toContain('floating');
    expect(position()).toEqual(['120px', '100px']);
    expect(window.style.zIndex).toBe('53');
    expect(window.firstElementChild?.classList).toContain('titlebar');
    expect(el.querySelector('.titlebar + .body')?.textContent).toBe('The altar');
  });

  it('puts its actions in the title bar, between the name and the close button', () => {
    const { fixture, el } = setup();
    const bar = [...el.querySelector('.titlebar')!.children];
    expect(bar.map((e) => e.className.split(' ')[0])).toEqual(['name', 'options', 'icon']);

    const close = el.querySelector<HTMLButtonElement>('button.close')!;
    expect(close.getAttribute('aria-label')).toBe('Close note');
    expect(close.title).toBe('Close note');
    close.click();
    expect(fixture.componentInstance.closes).toBe(1);
  });

  it('shows its name, whole in a tooltip unless given another, and tells of a double-click on it', () => {
    const { fixture, el } = setup();
    const name = el.querySelector<HTMLElement>('.titlebar .name')!;
    expect(name.textContent?.trim()).toBe('Trap');
    expect(name.title).toBe('Trap');

    fixture.componentInstance.nameTitle.set('Trap: double-click to edit');
    fixture.detectChanges();
    expect(name.title).toBe('Trap: double-click to edit');

    name.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(fixture.componentInstance.doubleClicks).toBe(1);
  });

  it('is a dialog to screen readers only when it has a label', () => {
    const { fixture, window } = setup();
    expect(window.getAttribute('role')).toBeNull();

    fixture.componentInstance.label.set('Sheet of Alva');
    fixture.detectChanges();
    expect(window.getAttribute('role')).toBe('dialog');
    expect(window.getAttribute('aria-label')).toBe('Sheet of Alva');
  });

  it('follows a drag of its title bar, listening to pointer moves on the page only while dragged', () => {
    const listeners = pagePointerMoveListeners();
    const { el, position, press, onPage } = setup();
    expect(listeners.size).toBe(0);
    onPage('pointermove', 300, 300);
    expect(position()).toEqual(['120px', '100px']);

    press(el.querySelector('.titlebar')!);
    expect(listeners.size).toBe(1);
    onPage('pointermove', 250, 200);
    expect(position()).toEqual(['220px', '170px']);

    onPage('pointerup', 250, 200);
    expect(listeners.size).toBe(0);
    onPage('pointermove', 400, 400);
    expect(position()).toEqual(['220px', '170px']);
  });

  it('is not dragged by a press on a button in its title bar', () => {
    const listeners = pagePointerMoveListeners();
    const { el, press } = setup();
    press(el.querySelector('.options')!);
    press(el.querySelector('.close app-icon')!);
    expect(listeners.size).toBe(0);
  });

  it('stops listening to the page when closed in the middle of a drag', () => {
    const listeners = pagePointerMoveListeners();
    const { fixture, el, press } = setup();
    press(el.querySelector('.titlebar')!);
    expect(listeners.size).toBe(1);

    fixture.destroy();
    expect(listeners.size).toBe(0);
  });

  it('moves back inside the browser window once the corner it was resized by is let go of', () => {
    const { fixture, window, position, press, onPage } = setup();
    vi.spyOn(globalThis, 'innerWidth', 'get').mockReturnValue(500);
    vi.spyOn(globalThis, 'innerHeight', 'get').mockReturnValue(400);
    press(window);
    vi.spyOn(window, 'getBoundingClientRect').mockReturnValue(new DOMRect(120, 100, 450, 200));
    onPage('pointermove', 570, 300);
    expect(position()).toEqual(['120px', '100px']);
    onPage('pointerup', 570, 300);
    expect(position()).toEqual(['42px', '100px']);

    press(window);
    fixture.destroy();
    expect(() => document.dispatchEvent(new PointerEvent('pointerup'))).not.toThrow();
  });

  it('moves back inside the browser window when that shrinks', () => {
    const { fixture, window, position } = setup();
    vi.spyOn(window, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 200));
    vi.spyOn(globalThis, 'innerWidth', 'get').mockReturnValue(320);
    vi.spyOn(globalThis, 'innerHeight', 'get').mockReturnValue(250);
    globalThis.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    expect(position()).toEqual(['12px', '42px']);
  });
});
