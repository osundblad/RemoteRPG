import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { plannedSession, schedule, SCHEDULE_NOW, STOCKHOLM_CLOCK } from '../../testing/schedule';
import { Schedule } from '../core/models';
import { ScheduleApiService } from '../core/schedule-api.service';
import { VIEWER_CLOCK, ViewerClock } from '../core/session-times';
import { NoticeService } from '../ui/notices';
import { namesSentence, SessionSchedule } from './session-schedule';

describe('SessionSchedule', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SCHEDULE_NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function create(
    shown: Schedule,
    api: Record<string, unknown> = {},
    inputs: Record<string, unknown> = {},
    clock: ViewerClock | null = STOCKHOLM_CLOCK,
  ) {
    TestBed.configureTestingModule({
      providers: [
        { provide: ScheduleApiService, useValue: api },
        // null: the browser's own clock.
        ...(clock ? [{ provide: VIEWER_CLOCK, useValue: clock }] : []),
      ],
    });
    const fixture = TestBed.createComponent(SessionSchedule);
    fixture.componentRef.setInput('participantId', 'p1');
    fixture.componentRef.setInput('schedule', shown);
    fixture.componentRef.setInput('campaignName', 'Kryptan');
    fixture.componentRef.setInput('displayName', 'Alice');
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const changed: Schedule[] = [];
    fixture.componentInstance.changed.subscribe((s) => changed.push(s));
    const button = (words: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === words,
      );
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const text = () => root.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    return { fixture, root, changed, button, settle, text };
  }

  it('writes a 24-hour clock, also for a browser whose language writes am and pm', () => {
    const resolved = Intl.DateTimeFormat.prototype.resolvedOptions;
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (
      this: Intl.DateTimeFormat,
    ) {
      return { ...resolved.call(this), hourCycle: 'h12' as const, hour12: true };
    });
    const { root } = create(schedule({ sessions: [plannedSession()] }), {}, {}, null);

    const when = root.querySelector('.when')?.textContent?.trim() ?? '';
    expect(when).toMatch(/^Fri 18 Dec, \d{2}:00\b/);
    expect(when).not.toMatch(/\b(am|pm)\b/i);
  });

  it('writes names as a sentence', () => {
    expect(namesSentence([])).toBe('');
    expect(namesSentence(['Bo'])).toBe('Bo');
    expect(namesSentence(['Bo', 'Cy'])).toBe('Bo and Cy');
    expect(namesSentence(['Bo', 'Cy', 'Di'])).toBe('Bo, Cy and Di');
  });

  describe('the sessions', () => {
    it("shows the next one in the viewer's clock, with the GM's note and who can't make it", () => {
      const { root, text } = create(
        schedule({
          sessions: [plannedSession({ note: 'Chapter 3: the crypt', absent: ['Bo', 'Cy'] })],
        }),
      );

      expect(root.querySelector('.next')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        'Next session: Fri 18 Dec, 19:00',
      );
      expect(text()).toContain('Chapter 3: the crypt');
      expect(text()).toContain("Bo and Cy can't make it.");
    });

    it('marks a moved one, and a cancelled one until its time', () => {
      const { root } = create(
        schedule({
          sessions: [
            plannedSession({ id: 'c', startsAt: '2026-12-16T18:00:00Z', cancelled: true }),
            plannedSession({ movedFrom: '2026-12-17T18:00:00Z' }),
          ],
        }),
      );

      expect(root.querySelector('.cancelled')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        'Cancelled: Wed 16 Dec, 19:00',
      );
      expect(root.querySelector('.moved')?.textContent?.trim()).toBe('· moved from Thu 17 Dec');
    });

    it('says the old time of a session moved within its day', () => {
      const { root } = create(
        schedule({
          sessions: [
            plannedSession({
              startsAt: '2026-12-18T19:00:00Z',
              movedFrom: '2026-12-18T18:00:00Z',
            }),
          ],
        }),
      );

      expect(root.querySelector('.moved')?.textContent?.trim()).toBe('· moved from 19:00');
    });

    it('says when a cancelled one has no new date', () => {
      const { root } = create(schedule({ sessions: [plannedSession({ cancelled: true })] }));

      expect(root.querySelector('.cancelled')?.textContent).toContain('no new date yet');
      expect(root.querySelector('.none')).toBeNull();
    });

    it('lists the ones after the next', () => {
      const { root } = create(
        schedule({
          sessions: [
            plannedSession(),
            plannedSession({ id: 'b', startsAt: '2026-12-25T18:00:00Z' }),
            plannedSession({ id: 'c', startsAt: '2027-01-01T18:00:00Z' }),
          ],
        }),
      );

      expect(root.querySelector('.then')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
        'Then: Fri 25 Dec, 19:00, Fri 1 Jan 2027, 19:00',
      );
    });

    it('says when none is planned, offering the GM to plan one', () => {
      expect(create(schedule({ sessions: [] })).text()).toBe('No session planned yet.');
      TestBed.resetTestingModule();

      const gm = create(schedule({ sessions: [], gm: true }));

      expect(gm.text()).toBe('No session planned. Plan next session');
    });
  });

  describe('a player', () => {
    it("says they can't make it, and can after all, their own name left out of the others", async () => {
      const absent = vi.fn((_: string, __: string, away: boolean) =>
        of(
          schedule({
            sessions: [
              plannedSession({ absentYou: away, absent: away ? ['Alice', 'Bo'] : ['Bo'] }),
            ],
          }),
        ),
      );
      const page = create(schedule(), { absent });

      page.button("Can't make it")!.click();
      await page.settle();

      expect(absent).toHaveBeenCalledWith('p1', 'ps1', true);
      expect(page.changed[0].sessions[0].absentYou).toBe(true);

      page.fixture.componentRef.setInput('schedule', page.changed[0]);
      page.fixture.detectChanges();
      expect(page.text()).toContain("Bo can't make it.");
      expect(page.text()).toContain("You can't make it");
      expect(page.button("Can't make it")).toBeUndefined();

      page.button('I can after all')!.click();
      await page.settle();
      expect(absent).toHaveBeenCalledWith('p1', 'ps1', false);
    });

    it('is told when the GM could not be told', async () => {
      const page = create(schedule(), {
        absent: () => throwError(() => new Error('down')),
      });

      page.button("Can't make it")!.click();
      await page.settle();

      expect(TestBed.inject(NoticeService).notices()[0].text).toBe("Couldn't tell the GM.");
      expect(page.changed).toEqual([]);
    });

    it('cannot plan', () => {
      const page = create(schedule());

      expect(page.button('Change')).toBeUndefined();
      expect(page.button('Plan next session')).toBeUndefined();
    });
  });

  describe('a GM', () => {
    it('changes a session in the plan dialog, and says nothing of making it', async () => {
      const page = create(
        schedule({
          gm: true,
          sessions: [
            plannedSession(),
            plannedSession({ id: 'b', startsAt: '2026-12-25T18:00:00Z' }),
          ],
        }),
      );
      expect(page.button("Can't make it")).toBeUndefined();

      page.button('Change')!.click();
      // the dialog is loaded when it is first opened
      page.fixture.detectChanges();
      await page.settle();
      expect(page.root.querySelector('app-plan-session-dialog h2')?.textContent).toContain(
        'Change the session',
      );
    });

    it('opens the dialog for a later session, and a new one', async () => {
      const page = create(
        schedule({
          gm: true,
          sessions: [
            plannedSession(),
            plannedSession({ id: 'b', startsAt: '2026-12-25T18:00:00Z' }),
          ],
        }),
      );

      page.root.querySelector<HTMLButtonElement>('.then button')!.click();
      page.fixture.detectChanges();
      await page.settle();
      expect(page.root.querySelector('app-plan-session-dialog')).not.toBeNull();

      page.button('Close')!.click();
      page.fixture.detectChanges();
      expect(page.root.querySelector('app-plan-session-dialog')).toBeNull();

      page.root.querySelector<HTMLButtonElement>('.plan-another')!.click();
      page.fixture.detectChanges();
      await page.settle();
      expect(page.root.querySelector('app-plan-session-dialog h2')?.textContent).toContain(
        'Plan the next session',
      );
    });

    it('plans nothing on the board as a player', () => {
      const page = create(schedule({ gm: true }), {}, { canPlan: false });

      expect(page.button('Change')).toBeUndefined();
      expect(page.button("Can't make it")).toBeUndefined();
    });
  });

  describe('the calendar', () => {
    it("offers the viewer's feed, all their games or this one, and the one session", () => {
      const guest = create(schedule());
      const items = () =>
        [...guest.root.querySelectorAll('app-menu .menu-panel button')].map((b) =>
          b.textContent?.trim(),
        );

      expect(guest.root.querySelector('.menu-heading')?.textContent).toBe(
        "This game's sessions, kept up to date",
      );
      expect(items()).toEqual([
        'Add to Google Calendar',
        'Add to Apple Calendar or Outlook',
        'Copy calendar address...',
        'Download just this session (.ics)',
      ]);
      TestBed.resetTestingModule();

      const user = create(schedule({ account: true }));
      expect(user.root.querySelector('.menu-heading')?.textContent).toBe(
        "All your games' sessions, kept up to date",
      );
    });

    it("subscribes Google's calendar in a tab opened at once", async () => {
      const tab = { opener: {} as unknown, location: { href: '' }, close: vi.fn() };
      vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
      const page = create(schedule(), {
        feed: () => of({ path: '/api/calendar.ics?key=k1', kind: 'GAME' }),
      });

      page.button('Add to Google Calendar')!.click();
      await page.settle();

      expect(window.open).toHaveBeenCalledWith('', '_blank');
      expect(tab.opener).toBeNull();
      expect(tab.location.href).toBe(
        'https://calendar.google.com/calendar/r?cid=' +
          encodeURIComponent(`webcal://${location.host}/api/calendar.ics?key=k1`),
      );
    });

    it('closes the tab when the address could not be had', async () => {
      const tab = { opener: null, location: { href: '' }, close: vi.fn() };
      vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
      const page = create(schedule(), { feed: () => throwError(() => new Error('down')) });

      page.button('Add to Google Calendar')!.click();
      await page.settle();

      expect(tab.close).toHaveBeenCalled();
      expect(TestBed.inject(NoticeService).notices()[0].text).toBe(
        "Couldn't get your calendar address.",
      );
    });

    it('opens the calendar address', () => {
      const page = create(schedule(), { feed: () => of({ path: '/api/calendar.ics?key=k1' }) });

      page.button('Copy calendar address...')!.click();
      page.fixture.detectChanges();

      expect(page.root.querySelector('app-calendar-address-dialog')).not.toBeNull();
    });

    it('downloads just the one session, and says when it moved since', () => {
      const clicked = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);
      const page = create(schedule());

      page.button('Download just this session (.ics)')!.click();
      page.fixture.detectChanges();

      expect(clicked).toHaveBeenCalled();
      expect(page.root.querySelector('.stale')).toBeNull();

      page.fixture.componentRef.setInput(
        'schedule',
        schedule({ sessions: [plannedSession({ sequence: 1 })] }),
      );
      page.fixture.detectChanges();
      expect(page.root.querySelector('.stale')?.textContent?.replace(/\s+/g, ' ')).toContain(
        'Moved since you downloaded it',
      );
    });

    it("says it is in the viewer's calendar once one fetched the feed, and when Google's may lag", () => {
      const page = create(
        schedule({
          feed: { kind: 'GAME', googleCheckedAt: '2026-12-13T08:00:00Z', otherCheckedAt: null },
          sessions: [
            plannedSession({
              startsAt: '2026-12-14T18:00:00Z',
              movedFrom: '2026-12-15T18:00:00Z',
              changedAt: '2026-12-13T08:30:00Z',
            }),
          ],
        }),
      );

      const inCalendar = page.button('In your calendar ✓')!;
      expect(inCalendar.title).toBe('Google Calendar last checked today at 09:00');
      expect(page.root.querySelector('app-menu')).toBeNull();
      expect(page.root.querySelector('.lag')?.textContent?.trim()).toBe(
        'Your Google Calendar may still show Tue 15 Dec, 19:00. It last checked at 09:00.',
      );

      inCalendar.click();
      page.fixture.detectChanges();
      expect(page.root.querySelector('app-calendar-address-dialog')).not.toBeNull();
    });

    it("says nothing of a lag Google's calendar caught up with, or far ahead", () => {
      const feed = {
        kind: 'GAME' as const,
        googleCheckedAt: null,
        otherCheckedAt: '2026-12-13T08:00:00Z',
      };
      const page = create(
        schedule({ feed, sessions: [plannedSession({ movedFrom: '2026-12-17T18:00:00Z' })] }),
      );

      expect(page.button('In your calendar ✓')!.title).toBe(
        'Your calendar last checked today at 09:00',
      );
      expect(page.root.querySelector('.lag')).toBeNull();
    });
  });
});
