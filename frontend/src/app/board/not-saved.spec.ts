import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Saving } from '../core/models';
import { VIEWER_CLOCK } from '../core/session-times';
import { NotSaved } from './not-saved';

const SAVED: Saving = { unsavedSince: null, savedAgainAt: null };
const UNSAVED: Saving = { unsavedSince: '2026-12-25T17:42:10Z', savedAgainAt: null };
const SAVED_AGAIN: Saving = { unsavedSince: null, savedAgainAt: '2026-12-25T18:05:00Z' };

function setup(start: Saving) {
  TestBed.configureTestingModule({
    providers: [{ provide: VIEWER_CLOCK, useValue: { zone: 'Europe/Stockholm' } }],
  });
  const fixture = TestBed.createComponent(NotSaved);
  const root = fixture.nativeElement as HTMLElement;
  document.body.append(root);
  const show = (saving: Saving, connected = true) => {
    fixture.componentRef.setInput('saving', saving);
    fixture.componentRef.setInput('connected', connected);
    fixture.detectChanges();
  };
  show(start);
  const marker = () => root.querySelector<HTMLButtonElement>('button.marker');
  const box = () => root.querySelector<HTMLElement>('[role=dialog]');
  const said = () => root.querySelector('[role=status]')!.textContent!.trim();
  const press = () => {
    marker()!.click();
    fixture.detectChanges();
  };
  const words = () => box()!.textContent!.replace(/\s+/g, ' ').trim();
  return { fixture, root, show, marker, box, said, press, words };
}

describe('NotSaved', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-25T18:00:00Z'), toFake: ['Date'] }));
  afterEach(() => {
    vi.useRealTimers();
    document.querySelectorAll('body > div').forEach((e) => e.remove());
  });

  it('shows nothing while the game is saved, but keeps the place a screen reader listens to', () => {
    const { marker, said } = setup(SAVED);
    expect(marker()).toBeNull();
    expect(said()).toBe('');
  });

  it('tells since when the game is not saved, on a 24-hour clock, and says it once', () => {
    const { marker, said, box } = setup(UNSAVED);
    expect(marker()!.textContent!.trim()).toBe('Not saved since 18:42');
    expect(marker()!.getAttribute('aria-label')).toBe('Not saved since 18:42. What this means');
    expect(marker()!.title).toContain('You can keep playing');
    expect(said()).toBe('The game is not saved since 18:42. You can keep playing.');
    expect(box()).toBeNull();
  });

  it('names the day once it is another', () => {
    vi.setSystemTime(new Date('2026-12-26T08:00:00Z'));
    expect(setup(UNSAVED).marker()!.textContent!.trim()).toBe('Not saved since Fri 25 Dec, 18:42');
  });

  it('says what it means when pressed, and closes with Escape, the marker or a press elsewhere', () => {
    const { fixture, marker, box, press, words } = setup(UNSAVED);
    press();
    expect(marker()!.getAttribute('aria-expanded')).toBe('true');
    expect(words()).toContain('You can keep playing');
    expect(words()).toContain('what has happened since 18:42 may be lost');
    expect(words()).toContain('nobody new can join');
    expect(words()).toContain('Showing or hiding a map and pausing the players still work');
    expect(words()).toContain('Stay in the campaign');

    box()!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(box()).not.toBeNull();
    box()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(box()).toBeNull();
    expect(document.activeElement).toBe(marker());

    press();
    press();
    expect(box()).toBeNull();

    press();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(box()).toBeNull();
  });

  it('goes when the game is saved again', () => {
    const { show, marker, said } = setup(UNSAVED);
    show(SAVED_AGAIN);
    expect(marker()).toBeNull();
    expect(said()).toBe('');
  });

  it('keeps open words until they are closed, telling that the game is saved again', () => {
    const { show, marker, press, words } = setup(UNSAVED);
    press();
    show(SAVED_AGAIN);
    expect(words()).toBe('Saved again at 19:05.');
    press();
    expect(marker()).toBeNull();
  });

  it('shows nothing while the connection is lost, and says nothing again when it is back', () => {
    const { show, marker, box, said, press } = setup(UNSAVED);
    press();
    const before = said();
    show(UNSAVED, false);
    expect(marker()).toBeNull();
    expect(said()).toBe(before);
    show(UNSAVED);
    expect(marker()).not.toBeNull();
    expect(box()).toBeNull();
  });
});
