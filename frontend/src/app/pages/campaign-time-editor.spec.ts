import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { DAY, HOUR, MINUTE, NO_TIME, timeOf } from '../core/game-time';
import { GameTime, Rest } from '../core/models';
import {
  CampaignTimeEditor,
  savedTime,
  TimeDraft,
  timeDraft,
  timeProblem,
} from './campaign-time-editor';

/** Day 3 at 14:20. */
const AFTERNOON = 2 * DAY + 14 * HOUR + 20 * MINUTE;
const running: GameTime = {
  kept: true,
  now: AFTERNOON,
  playersSee: false,
  roundSeconds: 6,
  turnMinutes: 10,
  restMinutes: { 'Long rest': 480 },
};

describe('timeDraft', () => {
  it('is how the time is kept, without what it is now, starting at Day 1, 08:00', () => {
    expect(timeDraft(running)).toEqual({
      kept: true,
      playersSee: false,
      roundSeconds: 6,
      turnMinutes: 10,
      restMinutes: { 'Long rest': 480 },
      startDay: 1,
      startClock: '08:00',
    });
    expect(timeDraft({ ...NO_TIME, restMinutes: undefined as never }).restMinutes).toEqual({});
  });

  it('copies the rests, so editing the draft leaves the saved time as it is', () => {
    const draft = timeDraft(running);
    draft.restMinutes['Long rest'] = 1;
    expect(running.restMinutes['Long rest']).toBe(480);
  });
});

describe('timeProblem', () => {
  const draft = (change: Partial<TimeDraft>): TimeDraft => ({ ...timeDraft(NO_TIME), ...change });

  it('takes a round of 1 to 600 seconds', () => {
    expect(timeProblem(draft({ roundSeconds: 600 }), false)).toBeNull();
    for (const roundSeconds of [0, 601, 2.5, null]) {
      expect(timeProblem(draft({ roundSeconds }), false)).toBe(
        'A round takes from 1 to 600 seconds.',
      );
    }
  });

  it('takes a turn of 1 to 1440 minutes, or none', () => {
    expect(timeProblem(draft({ turnMinutes: null }), false)).toBeNull();
    expect(timeProblem(draft({ turnMinutes: 1440 }), false)).toBeNull();
    expect(timeProblem(draft({ turnMinutes: 0 }), false)).toBe(
      'A turn takes from 1 to 1440 minutes, or leave it empty.',
    );
  });

  it('takes rests of 1 to 43200 minutes', () => {
    expect(timeProblem(draft({ restMinutes: { Nap: 43_200 } }), false)).toBeNull();
    expect(timeProblem(draft({ restMinutes: { Nap: 0 } }), false)).toBe(
      'Nap takes from 1 to 43200 minutes, or leave it empty.',
    );
  });

  it('checks where the time starts only while it is kept and has not started', () => {
    const late = draft({ kept: true, startClock: '25:00' });
    const problem = 'The time starts on a day from 1, at a time such as 08:00.';
    expect(timeProblem(late, false)).toBe(problem);
    expect(timeProblem(draft({ kept: true, startDay: 0 }), false)).toBe(problem);
    expect(timeProblem(draft({ kept: true, startDay: null }), false)).toBe(problem);
    expect(timeProblem(late, true)).toBeNull();
    expect(timeProblem({ ...late, kept: false }, false)).toBeNull();
    expect(timeProblem(draft({ kept: true, startDay: 4, startClock: '6:30' }), false)).toBeNull();
  });
});

describe('savedTime', () => {
  it('keeps what the time is now', () => {
    expect(savedTime({ ...timeDraft(running), roundSeconds: 12 }, running)).toEqual({
      ...running,
      roundSeconds: 12,
    });
  });

  it('starts the time, the first time it is kept, where the draft says', () => {
    const first = { ...timeDraft(NO_TIME), kept: true };
    expect(savedTime(first, NO_TIME).now).toBe(8 * HOUR);
    expect(savedTime({ ...first, startDay: 4, startClock: '06:30' }, NO_TIME).now).toBe(
      timeOf(4, 6 * 60 + 30),
    );
    expect(savedTime({ ...first, startDay: 200_000 }, NO_TIME).now).toBe(100_000 * DAY - 1);
    expect(savedTime({ ...first, startClock: 'noon' }, NO_TIME).now).toBe(8 * HOUR);
  });

  it('has no time while it is not kept', () => {
    expect(savedTime(timeDraft(NO_TIME), NO_TIME)).toEqual(NO_TIME);
  });

  it('falls back to rounds of 10 seconds for a round left empty', () => {
    expect(savedTime({ ...timeDraft(NO_TIME), roundSeconds: null }, NO_TIME).roundSeconds).toBe(10);
  });
});

describe('CampaignTimeEditor', () => {
  let saveTime: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveTime = vi.fn(async (time: GameTime) => time);
  });

  function create(time?: GameTime, rests: Rest[] = []) {
    /** The board's saved settings, which a save in another tab changes. */
    const board = signal({ settings: { time }, rests });
    TestBed.configureTestingModule({ providers: [...provideBoardStore({ board, saveTime })] });
    const fixture = TestBed.createComponent(CampaignTimeEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const check = (label: string) =>
      [...root.querySelectorAll<HTMLLabelElement>('label.check')]
        .find((l) => l.textContent?.trim() === label)
        ?.querySelector('input') ?? null;
    const field = (label: string) =>
      [...root.querySelectorAll<HTMLLabelElement>('label')]
        .find((l) => l.textContent?.trim().startsWith(label))
        ?.querySelector('input') ?? null;
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const click = (input: HTMLInputElement) => {
      input.click();
      fixture.detectChanges();
    };
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
    const problem = () => root.querySelector('app-save-bar .problem')?.textContent?.trim() ?? null;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { board, root, fixture, check, field, type, click, button, problem, settle };
  }

  it('starts with the time not kept, asking nothing more', () => {
    const { check, field, button, root } = create();
    expect(check('Keep in-game time')!.checked).toBe(false);
    expect(check('Players see the time')).toBeNull();
    expect(field('A round takes')).toBeNull();
    expect(root.querySelector('.now')).toBeNull();
    expect(button('Save').disabled).toBe(true);
  });

  it('asks where the time starts when it is first kept, and starts it there', async () => {
    const { check, field, type, click, button, settle } = create();
    click(check('Keep in-game time')!);
    expect(field('Starts on day')!.value).toBe('1');
    expect(field('at')!.value).toBe('08:00');
    expect(check('Players see the time')!.checked).toBe(true);
    expect(field('A round takes')!.value).toBe('10');

    type(field('Starts on day')!, '2');
    type(field('at')!, '18:30');
    button('Save').click();
    await settle();
    expect(saveTime).toHaveBeenCalledWith({
      kept: true,
      now: DAY + 18 * HOUR + 30 * MINUTE,
      playersSee: true,
      roundSeconds: 10,
      turnMinutes: null,
      restMinutes: {},
    });
  });

  it('says why a start that is no day and time cannot be saved', () => {
    const { check, field, type, click, button, problem } = create();
    click(check('Keep in-game time')!);
    type(field('at')!, 'dawn');
    expect(problem()).toBe('The time starts on a day from 1, at a time such as 08:00.');
    expect(button('Save').disabled).toBe(true);
  });

  it('tells what the time is now once it has started, keeping it on a save', async () => {
    const { root, field, check, type, click, button, settle } = create(running);
    expect(root.querySelector('.now')?.textContent?.trim()).toBe('Now: Day 3 · 14:20');
    expect(field('Starts on day')).toBeNull();
    expect(check('Players see the time')!.checked).toBe(false);
    expect(field('A turn outside fights takes')!.value).toBe('10');

    click(check('Players see the time')!);
    type(field('A turn outside fights takes')!, '');
    button('Save').click();
    await settle();
    expect(saveTime).toHaveBeenCalledWith({
      ...running,
      playersSee: true,
      turnMinutes: null,
    });
  });

  it("has a length for each of the campaign's rests, and for those gone that still have one", async () => {
    const short: Rest = { name: 'Short rest', heals: false };
    const long: Rest = { name: 'Long rest', heals: true };
    const { root, field, type, button, settle } = create(
      { ...running, restMinutes: { 'Long rest': 480, Nap: 20 } },
      [short, long],
    );
    const labels = [...root.querySelectorAll('.row label')]
      .map((l) => l.textContent?.trim())
      .filter((t) => !t?.startsWith('A '));
    expect(labels).toEqual([
      'Short rest takes (minutes)',
      'Long rest takes (minutes)',
      'Nap takes (minutes)',
    ]);
    expect(field('Short rest takes')!.value).toBe('');
    expect(field('Nap takes')!.value).toBe('20');

    type(field('Short rest takes')!, '60');
    type(field('Nap takes')!, '');
    button('Save').click();
    await settle();
    expect(saveTime).toHaveBeenCalledWith(
      expect.objectContaining({ restMinutes: { 'Long rest': 480, 'Short rest': 60 } }),
    );
  });

  it("finds a rest's length by its name in any case, and keeps it under the name the campaign writes now", async () => {
    const { field, type, button, settle } = create(
      { ...running, restMinutes: { 'long REST': 480 } },
      [{ name: 'Long rest', heals: true }],
    );
    expect(field('Long rest takes')!.value).toBe('480');

    type(field('Long rest takes')!, '420');
    button('Save').click();
    await settle();
    expect(saveTime).toHaveBeenCalledWith(
      expect.objectContaining({ restMinutes: { 'Long rest': 420 } }),
    );
  });

  it('says rests can take time too while the campaign has none', () => {
    const { root } = create({ ...running, restMinutes: {} });
    expect(root.textContent).toContain(
      'Rests, made in the Resources section, can take some time too.',
    );
  });

  it('says why a length cannot be saved, and puts the draft back on Revert', () => {
    const { field, type, button, problem, fixture } = create(running);
    type(field('A round takes')!, '0');
    expect(problem()).toBe('A round takes from 1 to 600 seconds.');
    expect(button('Save').disabled).toBe(true);

    button('Revert').click();
    fixture.detectChanges();
    expect(field('A round takes')!.value).toBe('6');
    expect(problem()).toBeNull();
  });

  it('starts the draft again from a time saved in another tab', () => {
    const { board, field, type, root } = create(running);
    type(field('A round takes')!, '12');
    board.set({ settings: { time: { ...running, roundSeconds: 30 } }, rests: [] });
    TestBed.tick();
    expect(field('A round takes')!.value).toBe('30');
    expect(root.querySelector('.now')?.textContent?.trim()).toBe('Now: Day 3 · 14:20');
  });

  it('tells why the server refused it', async () => {
    saveTime.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { message: 'Too many rests' } }),
    );
    const { field, type, button, settle, root } = create(running);
    type(field('A round takes')!, '12');
    button('Save').click();
    await settle();
    expect(root.querySelector('app-save-bar .problem')?.textContent?.trim()).toBe('Too many rests');
  });
});
