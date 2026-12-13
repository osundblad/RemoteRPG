import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { plannedSession, schedule, SCHEDULE_NOW, STOCKHOLM_CLOCK } from '../../testing/schedule';
import { PlannedSession, Schedule, ScheduleChange } from '../core/models';
import { ScheduleApiService } from '../core/schedule-api.service';
import { VIEWER_CLOCK, ViewerClock } from '../core/session-times';
import { NoticeService } from '../ui/notices';
import { PlanSessionDialog } from './plan-session-dialog';

/** What the server answers a change with: the sessions after it, and how posting went. */
function answer(change: Partial<ScheduleChange> = {}): ScheduleChange {
  return { schedule: schedule(), posted: null, why: null, ...change };
}

describe('PlanSessionDialog', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SCHEDULE_NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function create(
    shown: Schedule,
    session: PlannedSession | null = null,
    api: Record<string, unknown> = {},
    clock: ViewerClock = STOCKHOLM_CLOCK,
  ) {
    TestBed.configureTestingModule({
      providers: [
        { provide: ScheduleApiService, useValue: api },
        { provide: VIEWER_CLOCK, useValue: clock },
      ],
    });
    const fixture = TestBed.createComponent(PlanSessionDialog);
    fixture.componentRef.setInput('participantId', 'p1');
    fixture.componentRef.setInput('schedule', shown);
    fixture.componentRef.setInput('session', session);
    fixture.componentRef.setInput('campaignName', 'Kryptan');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const changed: Schedule[] = [];
    let closed = 0;
    fixture.componentInstance.changed.subscribe((s) => changed.push(s));
    fixture.componentInstance.closed.subscribe(() => closed++);
    const field = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[name=${name}]`)!;
    const set = (name: string, value: string, event = 'input') => {
      const element = field<HTMLInputElement>(name);
      element.value = value;
      element.dispatchEvent(new Event(event));
      fixture.detectChanges();
    };
    const button = (words: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === words,
      );
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const text = () => root.textContent?.replace(/\s+/g, ' ') ?? '';
    return { fixture, root, changed, closed: () => closed, field, set, button, settle, text };
  }

  const told = () =>
    TestBed.inject(NoticeService)
      .notices()
      .map((n) => `${n.kind}: ${n.text}${n.action ? ` [${n.action.label}]` : ''}`);

  describe('a new session', () => {
    it('is suggested a week after the last, at its time and length', () => {
      const page = create(
        schedule({
          previousSlots: ['2026-12-11T18:00:00Z'],
          sessions: [plannedSession({ startsAt: '2026-12-11T18:00:00Z', minutes: 240 })],
        }),
      );

      expect(page.root.querySelector('h2')?.textContent).toContain('Plan the next session');
      expect(page.field<HTMLInputElement>('date').value).toBe('2026-12-18');
      expect(page.field<HTMLInputElement>('time').value).toBe('19:00');
      expect(page.field<HTMLSelectElement>('length').value).toBe('240');
      expect(page.text()).toContain('Times in Stockholm time');
      expect(page.root.querySelector('button.cancel-session')).toBeNull();
    });

    it('is planned in the game’s clock, with the note trimmed, and posted in Discord by default', async () => {
      const plan = vi.fn((..._: unknown[]) => of(answer({ posted: true })));
      const page = create(schedule({ discord: 'CONNECTED', gm: true }), null, { plan });
      expect(page.field<HTMLInputElement>('post').checked).toBe(true);
      expect(page.text()).toContain('Post in Discord');

      page.set('date', '2026-12-19');
      page.set('time', '18:30');
      page.set('length', '120', 'change');
      page.set('note', '  Chapter 3 ');
      page.button('Save')!.click();
      await page.settle();

      expect(plan).toHaveBeenCalledWith('p1', {
        startsAt: '2026-12-19T17:30:00.000Z',
        minutes: 120,
        timeZone: 'Europe/Stockholm',
        note: 'Chapter 3',
        post: true,
      });
      expect(page.changed).toHaveLength(1);
      expect(told()).toEqual(['success: Session planned and posted in Discord.']);
    });

    it('can be left out of Discord', async () => {
      const plan = vi.fn((..._: unknown[]) => of(answer()));
      const page = create(schedule({ discord: 'CONNECTED', gm: true }), null, { plan });

      page.field<HTMLInputElement>('post').checked = false;
      page.field<HTMLInputElement>('post').dispatchEvent(new Event('change'));
      page.fixture.detectChanges();
      page.button('Save')!.click();
      await page.settle();

      expect(plan.mock.calls[0][1]).toMatchObject({ post: false });
      expect(told()).toEqual(['success: Session planned.']);
    });

    it('can be copied for a group chat without a Discord channel', async () => {
      const writeText = vi.fn((_: string) => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      const page = create(schedule({ discord: 'NONE', gm: true }), null, {
        plan: () => of(answer()),
      });
      expect(page.root.querySelector('[name=post]')).toBeNull();

      page.button('Save')!.click();
      await page.settle();

      expect(told()).toEqual(['info: Session planned. [Copy for chat]']);
      TestBed.inject(NoticeService).notices()[0].action!.run();
      expect(writeText).toHaveBeenCalledWith(
        'Next session of Kryptan: Fri 25 Dec, 19:00 Stockholm time.',
      );
    });

    it('says when Discord did not take it, the plan saved all the same', async () => {
      const page = create(schedule({ discord: 'CONNECTED', gm: true }), null, {
        plan: () => of(answer({ posted: false, why: 'Discord is down' })),
      });

      page.button('Save')!.click();
      await page.settle();

      expect(told()).toEqual([
        'warning: Session planned, but not posted in Discord: Discord is down',
      ]);
      expect(page.changed).toHaveLength(1);
    });

    it('says why the server refused it, and stays open', async () => {
      const page = create(schedule({ gm: true }), null, {
        plan: () => throwError(() => new Error('down')),
      });

      page.button('Save')!.click();
      await page.settle();

      expect(page.root.querySelector('.problem')?.textContent).toContain(
        "Couldn't save the session.",
      );
      expect(page.changed).toEqual([]);
    });

    it('may not be over already', () => {
      const page = create(schedule({ gm: true }));

      page.set('date', '2026-12-12');

      expect(page.text()).toContain('That time has passed.');
      expect(page.button('Save')!.disabled).toBe(true);
    });

    it('may not be saved without a whole date', () => {
      const page = create(schedule({ gm: true }));

      page.set('date', '');

      expect(page.button('Save')!.disabled).toBe(true);
    });

    it('is planned in another clock when the GM changes it, and tells the GM their own time', () => {
      const plan = vi.fn((..._: unknown[]) => of(answer()));
      const page = create(
        schedule({ gm: true }),
        null,
        { plan },
        {
          zone: 'Europe/London',
          hour12: false,
        },
      );
      expect(page.text()).toContain("That's Fri 25 Dec, 18:00 your time.");

      page.button('Change')!.click();
      page.fixture.detectChanges();
      page.set('zone', 'Europe/London', 'change');

      expect(page.text()).toContain('Times in London time');
      expect(page.text()).not.toContain('your time');
      page.button('Save')!.click();
      expect(plan.mock.calls[0][1]).toMatchObject({
        startsAt: '2026-12-25T19:00:00.000Z',
        timeZone: 'Europe/London',
      });
    });

    it('says when Discord posts stopped', () => {
      const page = create(schedule({ discord: 'STOPPED', gm: true }));

      expect(page.root.querySelector('[name=post]')).toBeNull();
      expect(page.text()).toContain('Discord posts stopped');
    });

    it('closes without saving', () => {
      const page = create(schedule({ gm: true }));

      page.button('Close')!.click();

      expect(page.closed()).toBe(1);
    });
  });

  describe('a planned session', () => {
    const shown = schedule({ discord: 'CONNECTED', gm: true });

    it('is changed from its own time, its note and length posted only when asked', async () => {
      const change = vi.fn((..._: unknown[]) => of(answer()));
      const page = create(shown, plannedSession({ note: 'Old', minutes: 210 }), { change });
      expect(page.root.querySelector('h2')?.textContent).toContain('Change the session');
      expect(page.field<HTMLInputElement>('date').value).toBe('2026-12-18');
      expect(page.field<HTMLSelectElement>('length').value).toBe('210');
      expect(page.text()).toContain('Post the change in Discord');
      expect(page.field<HTMLInputElement>('post').checked).toBe(false);

      page.set('note', 'New');
      page.button('Save')!.click();
      await page.settle();

      expect(change).toHaveBeenCalledWith(
        'p1',
        'ps1',
        expect.objectContaining({ note: 'New', post: false }),
      );
      expect(told()).toEqual(['success: Session changed.']);
    });

    it('is posted when moved', () => {
      const page = create(shown, plannedSession());

      page.set('time', '20:00');

      expect(page.field<HTMLInputElement>('post').checked).toBe(true);
    });

    it('warns that calendars may lag behind a move within a day', () => {
      const page = create(shown, plannedSession({ startsAt: '2026-12-13T18:00:00Z' }));
      expect(page.root.querySelector('.banner.warning')).toBeNull();

      page.set('time', '20:00');

      expect(page.root.querySelector('.banner.warning')?.textContent).toContain(
        "Players' Google calendars can take hours to catch up",
      );
    });

    it('is cancelled after asking, posted in Discord', async () => {
      const cancel = vi.fn((..._: unknown[]) => of(answer({ posted: true })));
      const page = create(shown, plannedSession(), { cancel });

      page.button('Cancel this session...')!.click();
      page.fixture.detectChanges();
      expect(page.text()).toContain('Cancel the session of Fri 18 Dec?');
      page.button('Keep it')!.click();
      page.fixture.detectChanges();
      expect(cancel).not.toHaveBeenCalled();

      page.button('Cancel this session...')!.click();
      page.fixture.detectChanges();
      page.button('Cancel session')!.click();
      await page.settle();

      expect(cancel).toHaveBeenCalledWith('p1', 'ps1', true);
      expect(told()).toEqual(['success: Session cancelled and posted in Discord.']);
      expect(page.changed).toHaveLength(1);
    });

    it('keeps a length that is none of the usual ones', () => {
      const page = create(shown, plannedSession({ minutes: 200 }));

      expect(page.field<HTMLSelectElement>('length').value).toBe('200');
    });
  });
});
