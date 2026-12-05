import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { PinButton } from './pin-button';

function setup(pinned: boolean, place: 'above' | 'below' = 'below') {
  const fixture = TestBed.createComponent(PinButton);
  fixture.componentRef.setInput('section', 'Dice');
  fixture.componentRef.setInput('place', place);
  fixture.componentRef.setInput('pinned', pinned);
  fixture.detectChanges();
  const asked: boolean[] = [];
  fixture.componentInstance.pinnedChange.subscribe((value) => asked.push(value));
  const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
  return { fixture, button, asked };
}

describe('PinButton', () => {
  it('offers to pin the section where it will stay, when it is not pinned', () => {
    const { button } = setup(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('Keep Dice in view');
    expect(button.title).toBe('Pin: keep Dice in view below whichever section is shown');
    expect(button.querySelector('app-icon svg')).not.toBeNull();
    expect(button.textContent?.trim()).toBe('');
  });

  it('offers to unpin it when it is pinned', () => {
    const { button } = setup(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.title).toBe('Unpin: Dice becomes a section like the others again');
  });

  it('leans its pin, outlined, when not pinned, and stands it upright, filled, when pinned', () => {
    const look = (pinned: boolean) => {
      const { button } = setup(pinned);
      return {
        lean: getComputedStyle(button.querySelector('app-icon')!).transform,
        filled:
          getComputedStyle(button.querySelector('path')!).fill.toLowerCase() === 'currentcolor',
      };
    };
    expect(look(false)).toEqual({ lean: 'rotate(45deg)', filled: false });
    expect(look(true)).toEqual({ lean: 'none', filled: true });
  });

  it('says where a section pinned above stays', () => {
    expect(setup(false, 'above').button.title).toBe(
      'Pin: keep Dice in view above whichever section is shown',
    );
  });

  it('asks for the other state, leaving the state to its owner', () => {
    const unpinned = setup(false);
    unpinned.button.click();
    unpinned.fixture.detectChanges();
    expect(unpinned.asked).toEqual([true]);
    expect(unpinned.button.getAttribute('aria-pressed')).toBe('false');

    const pinned = setup(true);
    pinned.button.click();
    expect(pinned.asked).toEqual([false]);
  });
});
