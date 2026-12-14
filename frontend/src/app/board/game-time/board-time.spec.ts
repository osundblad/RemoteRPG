import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DAY, HOUR, MINUTE, NO_TIME, parseClock, timeOf } from '../../core/game-time';
import { GameTime } from '../../core/models';
import { NoticeService } from '../../ui/notices';
import { BoardTime } from './board-time';
import { TimeChanges } from './time-changes';

/** Day 3 at 14:20. */
const AFTERNOON = 2 * DAY + 14 * HOUR + 20 * MINUTE;

const kept = (now: number | null, change: Partial<GameTime> = {}): GameTime => ({
  ...NO_TIME,
  kept: true,
  now,
  ...change,
});

describe('BoardTime', () => {
  afterEach(() => vi.useRealTimers());

  function create(time: GameTime | null, isGm = false) {
    const changes = { by: vi.fn(async () => undefined), to: vi.fn(async () => undefined) };
    TestBed.configureTestingModule({ providers: [{ provide: TimeChanges, useValue: changes }] });
    const fixture = TestBed.createComponent(BoardTime);
    fixture.componentRef.setInput('time', time);
    fixture.componentRef.setInput('isGm', isGm);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const notices = TestBed.inject(NoticeService);
    const timeButton = () => root.querySelector<HTMLButtonElement>('button.time');
    const open = () => {
      timeButton()!.click();
      fixture.detectChanges();
    };
    const item = (text: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].find(
        (b) => b.textContent?.trim() === text,
      )!;
    const menu = () => root.querySelector('[role=menu]');
    return { fixture, root, changes, notices, timeButton, open, item, menu };
  }

  it('shows nothing while the time is not kept, or has no value (a player who may not see it)', () => {
    expect(create(null).root.textContent?.trim()).toBe('');
    TestBed.resetTestingModule();
    expect(create({ ...NO_TIME, now: AFTERNOON }).root.textContent?.trim()).toBe('');
    TestBed.resetTestingModule();
    expect(create(kept(null), true).root.textContent?.trim()).toBe('');
  });

  it('shows a player the day and time, with a sun by day, and no menu', () => {
    const { root, timeButton } = create(kept(AFTERNOON));
    const time = root.querySelector<HTMLElement>('span.time')!;
    expect(time.textContent?.trim()).toBe('Day 3 · 14:20');
    expect(time.title).toBe('In-game time. The GM moves it on.');
    expect(time.getAttribute('aria-label')).toBe('In-game time: Day 3 · 14:20');
    expect(root.querySelector('svg.sun')).not.toBeNull();
    expect(root.querySelector('app-icon[name="moon"]')).toBeNull();
    expect(timeButton()).toBeNull();
  });

  it('shows a moon by night', () => {
    const { root } = create(kept(20 * HOUR));
    expect(root.querySelector('app-icon[name="moon"]')).not.toBeNull();
    expect(root.querySelector('svg.sun')).toBeNull();
  });

  it('gives the GM a button, with a slashed eye while the players do not see the time', () => {
    const { timeButton, fixture } = create(kept(AFTERNOON), true);
    expect(timeButton()!.textContent?.trim()).toBe('Day 3 · 14:20');
    expect(timeButton()!.title).toBe('In-game time: move it on, or set it');
    expect(timeButton()!.querySelector('app-icon[name="eye-off"]')).toBeNull();

    fixture.componentRef.setInput('time', kept(AFTERNOON, { playersSee: false }));
    fixture.detectChanges();
    expect(timeButton()!.querySelector('app-icon[name="eye-off"]')).not.toBeNull();
    expect(timeButton()!.title).toBe(
      'In-game time: move it on, or set it. The players do not see it.',
    );
  });

  it('moves the time on by 10 minutes, an hour or a day, or to the next morning, closing the menu', () => {
    const { open, item, changes, menu, fixture } = create(kept(AFTERNOON), true);
    open();
    expect(menu()).not.toBeNull();
    item('+10 minutes').click();
    fixture.detectChanges();
    expect(changes.by).toHaveBeenLastCalledWith(10 * MINUTE);
    expect(menu()).toBeNull();

    open();
    item('+1 hour').click();
    expect(changes.by).toHaveBeenLastCalledWith(HOUR);
    open();
    item('+1 day').click();
    expect(changes.by).toHaveBeenLastCalledWith(DAY);
    open();
    item('Next morning (06:00)').click();
    expect(changes.to).toHaveBeenCalledWith(3 * DAY + 6 * HOUR);
  });

  it('moves the time by a while typed, and tells when it is no while', () => {
    const { open, root, fixture, changes, notices } = create(kept(AFTERNOON), true);
    open();
    const field = root.querySelector<HTMLInputElement>('input[aria-label="Move the time by"]')!;
    const form = field.closest('form')!;

    field.value = 'soon';
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(changes.by).not.toHaveBeenCalled();
    expect(notices.notices().map((n) => `${n.kind}: ${n.text}`)).toEqual([
      'error: Type how long, as 2h 30m, 45m or 1d; -15m moves the time back.',
    ]);
    expect(root.querySelector('[role=menu]')).not.toBeNull();

    field.value = '2h 30m';
    form.dispatchEvent(new Event('submit'));
    expect(changes.by).toHaveBeenCalledWith(9000);
  });

  it('sets the day and time typed, and tells when they are no day and time', () => {
    const { open, item, root, fixture, changes, notices } = create(kept(AFTERNOON), true);
    open();
    expect(root.querySelector('input.day')).toBeNull();
    item('Set day and time…').click();
    fixture.detectChanges();
    const day = root.querySelector<HTMLInputElement>('input.day')!;
    const clock = root.querySelector<HTMLInputElement>('input.clock')!;
    expect([day.value, clock.value]).toEqual(['3', '14:20']);

    clock.value = '25:00';
    day.closest('form')!.dispatchEvent(new Event('submit'));
    expect(changes.to).not.toHaveBeenCalled();
    expect(notices.notices().map((n) => n.text)).toEqual([
      'Type a day from 1 and a time as 14:20.',
    ]);

    day.value = '5';
    clock.value = '9:05';
    day.closest('form')!.dispatchEvent(new Event('submit'));
    expect(changes.to).toHaveBeenCalledWith(timeOf(5, 9 * 60 + 5));
  });

  it('closes the menu on Escape, with the focus back on its button, and on a click outside', () => {
    vi.useFakeTimers();
    const { open, menu, fixture, timeButton, item } = create(kept(AFTERNOON), true);
    open();
    vi.runAllTimers();
    expect(document.activeElement).toBe(item('+10 minutes'));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(timeButton());

    open();
    document.body.click();
    fixture.detectChanges();
    expect(menu()).toBeNull();
  });

  it('goes round the menu with the arrow keys, but not while typing in a field', () => {
    vi.useFakeTimers();
    const { open, menu, item, root } = create(kept(AFTERNOON), true);
    open();
    vi.runAllTimers();
    menu()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(item('+1 hour'));

    const field = root.querySelector<HTMLInputElement>('input[aria-label="Move the time by"]')!;
    field.focus();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(field);
  });
});

describe('parseClock', () => {
  it('reads a time of day as minutes from midnight', () => {
    expect(['14:20', ' 9:05 ', '00:00', '23.59'].map(parseClock)).toEqual([860, 545, 0, 1439]);
  });

  it('takes nothing that is no time of day', () => {
    expect(['24:00', '12:60', '1420', '', 'noon', '1:5'].map(parseClock)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});
