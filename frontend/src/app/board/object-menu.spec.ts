import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObjectMenu, ObjectMenuChoice, restacked } from './object-menu';

describe('restacked', () => {
  const bottomFirst = ['a', 'b', 'c', 'd'];

  it('brings an object to the top of the list, the others keeping their order', () => {
    expect(restacked(bottomFirst, 'b', 'front')).toEqual(['b', 'd', 'c', 'a']);
  });

  it('sends an object to the bottom of the list, the others keeping their order', () => {
    expect(restacked(bottomFirst, 'c', 'back')).toEqual(['d', 'b', 'a', 'c']);
  });

  it('leaves the order alone for an object already there', () => {
    expect(restacked(bottomFirst, 'd', 'front')).toEqual(['d', 'c', 'b', 'a']);
    expect(restacked(bottomFirst, 'a', 'back')).toEqual(['d', 'c', 'b', 'a']);
  });
});

describe('ObjectMenu', () => {
  function create(atFront = false, atBack = false) {
    const fixture = TestBed.createComponent(ObjectMenu);
    fixture.componentRef.setInput('objectLabel', 'Table');
    fixture.componentRef.setInput('atFront', atFront);
    fixture.componentRef.setInput('atBack', atBack);
    fixture.componentRef.setInput('x', 100);
    fixture.componentRef.setInput('y', 80);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const chosen: ObjectMenuChoice[] = [];
    let closed = 0;
    fixture.componentInstance.chosen.subscribe((place) => chosen.push(place));
    fixture.componentInstance.closed.subscribe(() => closed++);
    const item = (text: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].find(
        (b) => b.textContent?.trim() === text,
      )!;
    return { fixture, root, chosen, closed: () => closed, item };
  }

  afterEach(() => vi.restoreAllMocks());

  it('brings the object to the front, sends it to the back or duplicates it, and closes', () => {
    const { item, chosen, closed } = create();
    item('Bring to front').click();
    item('Send to back').click();
    item('Duplicate').click();
    expect(chosen).toEqual(['front', 'back', 'duplicate']);
    expect(closed()).toBe(3);
  });

  it('locks an unlocked object in place and unlocks a locked one', () => {
    const { fixture, item, chosen } = create();
    expect(item('Unlock')).toBeUndefined();
    item('Lock in place').click();
    fixture.componentRef.setInput('locked', true);
    fixture.detectChanges();
    expect(item('Lock in place')).toBeUndefined();
    item('Unlock').click();
    expect(chosen).toEqual(['lock', 'lock']);
  });

  it('offers to duplicate a lone object, which has no front or back to go to', () => {
    const { item } = create(true, true);
    expect(item('Bring to front').disabled).toBe(true);
    expect(item('Send to back').disabled).toBe(true);
    expect(item('Duplicate').disabled).toBe(false);
  });

  it('disables the move to where the object already is', () => {
    const top = create(true, false);
    expect(top.item('Bring to front').disabled).toBe(true);
    expect(top.item('Send to back').disabled).toBe(false);
    const bottom = create(false, true);
    expect(bottom.item('Bring to front').disabled).toBe(false);
    expect(bottom.item('Send to back').disabled).toBe(true);
  });

  it('closes on Escape and on a press beside it', () => {
    const { root, closed } = create();
    root
      .querySelector('.menu')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    root.querySelector('.menu-backdrop')!.dispatchEvent(new PointerEvent('pointerdown'));
    expect(closed()).toBe(2);
  });

  it('opens down and right of the pointer, moved back into the window near its edges', () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600);
    const { fixture, root } = create();
    const menu = root.querySelector('.menu') as HTMLElement;
    expect([menu.style.left, menu.style.top]).toEqual(['100px', '80px']);
    fixture.componentRef.setInput('x', 990);
    fixture.componentRef.setInput('y', 590);
    fixture.detectChanges();
    expect([menu.style.left, menu.style.top]).toEqual(['832px', '456px']);
  });

  it('is named after the object', () => {
    const { root } = create();
    expect(root.querySelector('[role=menu]')!.getAttribute('aria-label')).toBe('Table');
  });
});
