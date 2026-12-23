import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCHEDULE_NOW, STOCKHOLM_CLOCK } from '../../testing/schedule';
import { CalendarFeed } from '../core/models';
import { ScheduleApiService } from '../core/schedule-api.service';
import { VIEWER_CLOCK } from '../core/session-times';
import { CalendarAddressDialog } from './calendar-address-dialog';

function feed(change: Partial<CalendarFeed> = {}): CalendarFeed {
  return {
    path: '/api/calendar.ics?key=k1',
    kind: 'GAME',
    googleCheckedAt: null,
    otherCheckedAt: null,
    ...change,
  };
}

describe('CalendarAddressDialog', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SCHEDULE_NOW);
  });
  afterEach(() => vi.useRealTimers());

  async function create(api: Record<string, unknown>, participantId: string | null = 'p1') {
    TestBed.configureTestingModule({
      providers: [
        { provide: ScheduleApiService, useValue: api },
        { provide: VIEWER_CLOCK, useValue: STOCKHOLM_CLOCK },
      ],
    });
    const fixture = TestBed.createComponent(CalendarAddressDialog);
    fixture.componentRef.setInput('participantId', participantId);
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const root = fixture.nativeElement as HTMLElement;
    const button = (words: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === words,
      );
    const text = () => root.textContent?.replace(/\s+/g, ' ') ?? '';
    return { fixture, root, button, settle, text, closed: () => closed };
  }

  it("shows a guest's address for their game, with the ways to subscribe to it", async () => {
    const page = await create({ feed: () => of(feed()) });

    const address = `${location.origin}/api/calendar.ics?key=k1`;
    expect(page.root.querySelector<HTMLInputElement>('input[name=address]')!.value).toBe(address);
    expect(page.text()).toContain("This campaign's sessions, kept up to date in your calendar.");
    const links = [...page.root.querySelectorAll<HTMLAnchorElement>('.subscribe a')];
    expect(links.map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([
      [
        'Add to Google Calendar',
        'https://calendar.google.com/calendar/r?cid=' +
          encodeURIComponent(address.replace(/^https?:\/\//, 'webcal://')),
      ],
      ['Add to Apple Calendar or Outlook', address.replace(/^https?:\/\//, 'webcal://')],
    ]);
    expect(page.text()).toContain(
      "Personal to you: it shows the campaign's name, times and notes. Don't post it",
    );
    expect(page.root.querySelector('.checked')?.textContent).toBe('No calendar has used it yet.');
  });

  it('says when a calendar last fetched it, Google’s first', async () => {
    const google = await create({
      feed: () =>
        of(
          feed({
            googleCheckedAt: '2026-12-13T08:00:00Z',
            otherCheckedAt: '2026-12-13T08:30:00Z',
          }),
        ),
    });
    expect(google.root.querySelector('.checked')?.textContent).toBe(
      'Google Calendar last checked it today at 09:00.',
    );
    TestBed.resetTestingModule();

    const other = await create({
      feed: () => of(feed({ otherCheckedAt: '2026-12-12T08:30:00Z' })),
    });
    expect(other.root.querySelector('.checked')?.textContent).toBe(
      'A calendar last checked it yesterday at 09:30.',
    );
  });

  it("shows a signed-in user's own address, and makes a new one after asking", async () => {
    const myNewFeed = vi.fn(() => of(feed({ path: '/api/calendar.ics?key=k2', kind: 'ACCOUNT' })));
    const page = await create({ myFeed: () => of(feed({ kind: 'ACCOUNT' })), myNewFeed }, null);
    expect(page.text()).toContain("All your campaigns' sessions");
    expect(page.text()).toContain("it shows your campaigns' names, times and notes");

    page.button('Make a new address...')!.click();
    page.fixture.detectChanges();
    expect(page.text()).toContain('The old address stops at once');
    page.button('Keep this one')!.click();
    page.fixture.detectChanges();
    expect(myNewFeed).not.toHaveBeenCalled();

    page.button('Make a new address...')!.click();
    page.fixture.detectChanges();
    page.button('Make new address')!.click();
    await page.settle();

    expect(myNewFeed).toHaveBeenCalled();
    expect(page.root.querySelector<HTMLInputElement>('input[name=address]')!.value).toContain(
      'key=k2',
    );
    expect(page.button('Make new address')).toBeUndefined();
  });

  it("makes a new address for a game's login", async () => {
    const newFeed = vi.fn((_: string) => of(feed({ path: '/api/calendar.ics?key=k3' })));
    const page = await create({ feed: () => of(feed()), newFeed });

    page.button('Make a new address...')!.click();
    page.fixture.detectChanges();
    page.button('Make new address')!.click();
    await page.settle();

    expect(newFeed).toHaveBeenCalledWith('p1');
  });

  it('says when the address could not be had, and closes', async () => {
    const page = await create({ feed: () => throwError(() => new Error('down')) });

    expect(page.root.querySelector('.problem')?.textContent).toContain(
      "Couldn't get your calendar address.",
    );
    page.button('Close')!.click();
    expect(page.closed()).toBe(1);
  });

  it('selects the address when it is focused, to copy by hand', async () => {
    const page = await create({ feed: () => of(feed()) });
    const field = page.root.querySelector<HTMLInputElement>('input[name=address]')!;
    const select = vi.spyOn(field, 'select');

    field.dispatchEvent(new Event('focus'));

    expect(select).toHaveBeenCalled();
  });
});
