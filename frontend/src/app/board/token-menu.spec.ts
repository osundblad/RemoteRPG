import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TokenMenu, TokenMenuChoice } from './token-menu';

describe('TokenMenu', () => {
  function create(revealed = false) {
    const fixture = TestBed.createComponent(TokenMenu);
    fixture.componentRef.setInput('tokenLabel', 'Orc');
    fixture.componentRef.setInput('revealed', revealed);
    fixture.componentRef.setInput('x', 100);
    fixture.componentRef.setInput('y', 80);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const chosen: TokenMenuChoice[] = [];
    let closed = 0;
    fixture.componentInstance.chosen.subscribe((choice) => chosen.push(choice));
    fixture.componentInstance.closed.subscribe(() => closed++);
    const item = (text: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].find(
        (b) => b.textContent?.trim() === text,
      );
    return { fixture, root, chosen, closed: () => closed, item };
  }

  afterEach(() => vi.restoreAllMocks());

  it('shows a hidden NPC to the players and hides one they see, closing each time', () => {
    const { fixture, item, chosen, closed } = create();
    expect(item('Hide from players')).toBeUndefined();
    item('Show to players')!.click();
    fixture.componentRef.setInput('revealed', true);
    fixture.detectChanges();
    expect(item('Show to players')).toBeUndefined();
    item('Hide from players')!.click();
    expect(chosen).toEqual(['reveal', 'reveal']);
    expect(closed()).toBe(2);
  });

  it('saves the NPC to the creature library, under its reveal choice', () => {
    const { root, item, chosen, closed } = create();
    expect([...root.querySelectorAll('[role=menuitem]')].map((b) => b.textContent?.trim())).toEqual(
      ['Show to players', 'Save to campaign'],
    );
    expect(item('Save to campaign')!.title).toContain('Campaign › Creatures');
    item('Save to campaign')!.click();
    expect(chosen).toEqual(['library']);
    expect(closed()).toBe(1);
  });

  it('closes on Escape and on a press beside it', () => {
    const { root, closed } = create();
    root
      .querySelector('.menu')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    root
      .querySelector('.menu')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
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
    expect([menu.style.left, menu.style.top]).toEqual(['810px', '516px']);
  });

  it('is named after the NPC, and its item takes the focus', async () => {
    const { fixture, root } = create();
    await fixture.whenStable();
    expect(root.querySelector('[role=menu]')!.getAttribute('aria-label')).toBe('Orc');
    expect(document.activeElement).toBe(root.querySelector('[role=menuitem]'));
  });
});
