import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { LockToggle } from './lock-toggle';

function setup(locked: boolean) {
  const fixture = TestBed.createComponent(LockToggle);
  fixture.componentRef.setInput('locked', locked);
  fixture.componentRef.setInput('label', 'Colour');
  fixture.detectChanges();
  const toggled: number[] = [];
  fixture.componentInstance.toggled.subscribe(() => toggled.push(1));
  const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
  return { fixture, button, toggled };
}

describe('LockToggle', () => {
  it('shows an open padlock, not pressed, when the setting is open', () => {
    const { button } = setup(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('Lock Colour');
    expect(button.title).toContain('Click to lock Colour');
    expect(button.classList.contains('locked')).toBe(false);
  });

  it('shows a closed padlock, pressed, when the setting is locked', () => {
    const { button } = setup(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.title).toContain('Colour is locked');
    expect(button.classList.contains('locked')).toBe(true);
  });

  it('reports a press, leaving the state to its owner', () => {
    const { button, toggled, fixture } = setup(false);
    button.click();
    fixture.detectChanges();
    expect(toggled).toHaveLength(1);
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });
});
