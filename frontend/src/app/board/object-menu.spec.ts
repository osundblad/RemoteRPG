import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObjectMenu, ObjectMenuChoice, restacked, stackEnds } from './object-menu';

describe('restacked', () => {
  const bottomFirst = ['a', 'b', 'c', 'd'];

  it('brings an object to the top of the list, the others keeping their order', () => {
    expect(restacked(bottomFirst, new Set(['b']), 'front')).toEqual(['b', 'd', 'c', 'a']);
  });

  it('sends an object to the bottom of the list, the others keeping their order', () => {
    expect(restacked(bottomFirst, new Set(['c']), 'back')).toEqual(['d', 'b', 'a', 'c']);
  });

  it('leaves the order alone for an object already there', () => {
    expect(restacked(bottomFirst, new Set(['d']), 'front')).toEqual(['d', 'c', 'b', 'a']);
    expect(restacked(bottomFirst, new Set(['a']), 'back')).toEqual(['d', 'c', 'b', 'a']);
  });

  it('moves several objects together, keeping their own order and that of the others', () => {
    const group = new Set(['a', 'c']);
    expect(restacked(bottomFirst, group, 'front')).toEqual(['c', 'a', 'd', 'b']);
    expect(restacked(bottomFirst, group, 'back')).toEqual(['d', 'b', 'c', 'a']);
  });
});

describe('stackEnds', () => {
  const bottomFirst = ['a', 'b', 'c', 'd'];

  it('tells whether a group is already all on top, or all at the bottom', () => {
    expect(stackEnds(bottomFirst, new Set(['c', 'd']))).toEqual({ atFront: true, atBack: false });
    expect(stackEnds(bottomFirst, new Set(['b', 'a']))).toEqual({ atFront: false, atBack: true });
    expect(stackEnds(bottomFirst, new Set(['b', 'd']))).toEqual({ atFront: false, atBack: false });
    expect(stackEnds(bottomFirst, new Set(['a', 'b', 'c', 'd']))).toEqual({
      atFront: true,
      atBack: true,
    });
  });

  it('counts only the objects still on the map', () => {
    expect(stackEnds(bottomFirst, new Set(['d', 'gone']))).toEqual({
      atFront: true,
      atBack: false,
    });
    expect(stackEnds(bottomFirst, new Set(['gone']))).toEqual({ atFront: false, atBack: false });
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

  it('says how many objects it acts on, when more than one', () => {
    const { fixture, item } = create();
    fixture.componentRef.setInput('count', 3);
    fixture.detectChanges();
    expect(item('Bring 3 to front')).toBeDefined();
    expect(item('Send 3 to back')).toBeDefined();
    expect(item('Duplicate 3')).toBeDefined();
    expect(item('Show 3 to players')).toBeDefined();
    expect(item('Lock 3 in place')).toBeDefined();
    fixture.componentRef.setInput('revealed', true);
    fixture.componentRef.setInput('locked', true);
    fixture.detectChanges();
    expect(item('Hide 3 from players')).toBeDefined();
    expect(item('Unlock 3')).toBeDefined();
  });

  it('shows a hidden object to the players and hides one they see', () => {
    const { fixture, item, chosen, closed } = create();
    expect(item('Hide from players')).toBeUndefined();
    item('Show to players').click();
    fixture.componentRef.setInput('revealed', true);
    fixture.detectChanges();
    expect(item('Show to players')).toBeUndefined();
    item('Hide from players').click();
    expect(chosen).toEqual(['reveal', 'reveal']);
    expect(closed()).toBe(2);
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
    expect([menu.style.left, menu.style.top]).toEqual(['810px', '429px']);
  });

  it('is named after the object', () => {
    const { root } = create();
    expect(root.querySelector('[role=menu]')!.getAttribute('aria-label')).toBe('Table');
  });
});
