import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STOCKHOLM_CLOCK } from '../../testing/schedule';
import { BoardStore } from '../core/board.store';
import { PastFight, PastSession, PastSessionLog, Roll } from '../core/models';
import { PastSessionsApiService } from '../core/past-sessions-api.service';
import { VIEWER_CLOCK } from '../core/session-times';
import { NoticeService } from '../ui/notices';
import { PastSessionsDialog, RecapRequest } from './past-sessions-dialog';

const NOW = new Date('2026-12-21T12:00:00Z');

function session(changed: Partial<PastSession> = {}): PastSession {
  return {
    from: '2026-12-20T16:00:00Z',
    to: '2026-12-20T23:00:00Z',
    start: '2026-12-20T18:00:00Z',
    planned: true,
    note: 'The crypt',
    firstAt: '2026-12-20T18:02:00Z',
    lastAt: '2026-12-20T21:40:00Z',
    rolls: 2,
    fights: 1,
    recapId: null,
    playersStart: '2026-12-20T18:00:00Z',
    ...changed,
  };
}

function roll(id: string, at: string, changed: Partial<Roll> = {}): Roll {
  return {
    id,
    participantId: 'p1',
    name: 'Alice',
    notation: '2d6',
    results: [{ parts: [], total: 7 }],
    hidden: false,
    at,
    ...changed,
  };
}

const FIGHT: PastFight = {
  id: 'f1',
  mapName: 'Crypt level 1',
  mapShown: false,
  startedAt: '2026-12-20T19:00:00Z',
  endedAt: '2026-12-20T19:30:00Z',
  lines: [{ at: '2026-12-20T19:00:00Z', round: 1, text: 'Round 1', gmOnly: false }],
};

const LOG: PastSessionLog = {
  rolls: [
    roll('a', '2026-12-20T18:02:00Z'),
    roll('b', '2026-12-20T19:05:00Z', { name: 'GM', hidden: true }),
  ],
  fights: [FIGHT],
};

describe('PastSessionsDialog', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function create(sessions: PastSession[], isGm = true, api: Record<string, unknown> = {}) {
    const store = { logsChanged: signal(0) };
    const calls = {
      list: vi.fn(() => of(sessions)),
      log: vi.fn(() => of(LOG)),
      delete: vi.fn(() => of({ deletedAt: '2026-12-21T12:00:00Z', rolls: 2, fights: 1 })),
      restore: vi.fn(() => of(undefined)),
      ...api,
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: PastSessionsApiService, useValue: calls },
        { provide: BoardStore, useValue: store },
        { provide: VIEWER_CLOCK, useValue: STOCKHOLM_CLOCK },
      ],
    });
    const fixture = TestBed.createComponent(PastSessionsDialog);
    fixture.componentRef.setInput('sessionId', 's1');
    fixture.componentRef.setInput('campaignName', 'Kryptan');
    fixture.componentRef.setInput('isGm', isGm);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const recaps: RecapRequest[] = [];
    const opened: string[] = [];
    fixture.componentInstance.recapRequested.subscribe((r) => recaps.push(r));
    fixture.componentInstance.recapOpened.subscribe((id) => opened.push(id));
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const button = (words: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.replace(/\s+/g, ' ').trim() === words,
      );
    const text = () => root.textContent?.replace(/\s+/g, ' ') ?? '';
    const entries = () =>
      [...root.querySelectorAll('.entries .entry')].map((e) =>
        [...e.children].map((c) => c.textContent!.trim()).join(' '),
      );
    return { fixture, root, store, calls, recaps, opened, settle, button, text, entries };
  }

  const told = () =>
    TestBed.inject(NoticeService)
      .notices()
      .map((n) => `${n.kind}: ${n.text}${n.action ? ` [${n.action.label}]` : ''}`);

  it('says what it keeps when nothing is kept yet', async () => {
    const page = create([]);
    await page.settle();

    expect(page.text()).toContain(
      'Nothing here yet. Rolls and fights are kept here from now on, for a year.',
    );
    expect(page.text()).toContain('Logs are kept for a year; recaps as long as the campaign.');
  });

  it('lists the sessions with their notes, and opens one to its log, the GM’s with what only they see', async () => {
    const page = create([
      session(),
      session({
        from: '2026-12-13T16:00:00Z',
        to: '2026-12-13T23:00:00Z',
        start: '2026-12-13T18:00:00Z',
        note: null,
        firstAt: null,
        lastAt: null,
        rolls: 0,
        fights: 0,
      }),
    ]);
    await page.settle();

    const rows = [...page.root.querySelectorAll('.row .when')].map((r) => r.textContent?.trim());
    expect(rows).toEqual([
      'Sun 20 Dec, 19:02–22:40 · 2 rolls · 1 fight',
      'Sun 13 Dec, 19:00 · no rolls',
    ]);
    expect(page.text()).toContain('The crypt');

    page.button('Sun 20 Dec, 19:02–22:40 · 2 rolls · 1 fight')!.click();
    await page.settle();

    expect(page.calls.log).toHaveBeenCalledWith('s1', session().from, session().to);
    expect(page.entries()).toEqual([
      '19:02 Alice: 2d6 = 7',
      '20:00 Fight on Crypt level 1 · round 1',
      '20:00 Round 1',
      '20:05 GM: 2d6 = 7 (hidden)',
    ]);
  });

  it('shows a player the fight without the map they cannot see now', async () => {
    const page = create([session()], false, {
      log: vi.fn(() => of({ rolls: [LOG.rolls[0]], fights: [FIGHT] })),
    });
    await page.settle();
    page.button('Sun 20 Dec, 19:02–22:40 · 2 rolls · 1 fight')!.click();
    await page.settle();

    expect(page.entries()).toContain('20:00 Fight · round 1');
    expect(page.button('Write a recap…')).toBeUndefined();
    expect(page.root.querySelector('[aria-label="Delete this session\'s log"]')).toBeNull();
    expect(page.text()).not.toContain('Include hidden rolls');
  });

  it('copies the players’ view of the log, with the hidden rolls only when the GM ticks them', async () => {
    const writeText = vi.fn((_: string) => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const page = create([session()]);
    await page.settle();
    page.button('Sun 20 Dec, 19:02–22:40 · 2 rolls · 1 fight')!.click();
    await page.settle();

    page.button('Copy')!.click();
    await page.settle();
    expect(writeText.mock.calls[0][0]).toBe(
      [
        '## Kryptan · Sun 20 Dec, 19:02–20:00 · The crypt',
        '',
        '- 19:02 Alice: 2d6 = 7',
        '- 20:00 **Fight · round 1**',
        '  - 20:00 Round 1',
        '',
      ].join('\n'),
    );
    expect(told()).toEqual(['success: Copied: 1 roll, 1 fight.']);

    const tick = page.root.querySelector<HTMLInputElement>('label.check input')!;
    tick.checked = true;
    tick.dispatchEvent(new Event('change'));
    page.button('Copy')!.click();
    await page.settle();
    expect(writeText.mock.calls[1][0]).toContain('  - 20:05 GM: 2d6 = 7 (hidden)');
    expect(told().at(-1)).toBe('success: Copied: 2 rolls, 1 fight.');
  });

  it('downloads the log as a Markdown file named after the campaign and the day', async () => {
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return 'blob:1';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    const page = create([session()]);
    await page.settle();
    page.button('Sun 20 Dec, 19:02–22:40 · 2 rolls · 1 fight')!.click();
    await page.settle();

    page.button('Download (.md)')!.click();

    expect(names).toEqual(['Kryptan 2026-12-20.md']);
    expect(blobs[0].type).toBe('text/markdown');
    expect(await blobs[0].text()).toContain('- 19:02 Alice: 2d6 = 7');
  });

  it('lets the GM delete a session’s log at once, with Undo, and loads the list again on a change', async () => {
    const page = create([session()]);
    await page.settle();
    page.button('Sun 20 Dec, 19:02–22:40 · 2 rolls · 1 fight')!.click();
    await page.settle();

    page.root
      .querySelector<HTMLButtonElement>('[aria-label="Delete this session\'s log"]')!
      .click();
    await page.settle();
    expect(page.calls.delete).toHaveBeenCalledWith('s1', session().from, session().to);
    expect(told()).toEqual(['info: Deleted the log of Sun 20 Dec [Undo]']);

    TestBed.inject(NoticeService).notices()[0].action!.run();
    await page.settle();
    expect(page.calls.restore).toHaveBeenCalledWith('s1', '2026-12-21T12:00:00Z');
    expect(page.root.querySelector('.deleted')).toBeNull();

    page.store.logsChanged.set(1);
    await page.settle();
    expect(page.calls.list).toHaveBeenCalledTimes(2);
    expect(page.calls.log).toHaveBeenCalledTimes(2); // the opened session's log, again
  });

  it('offers Undo in the dialog too, as the notice is under its backdrop, and takes the notice away', async () => {
    const page = create([session()]);
    await page.settle();
    page.button('Sun 20 Dec, 19:02–22:40 · 2 rolls · 1 fight')!.click();
    await page.settle();
    page.root
      .querySelector<HTMLButtonElement>('[aria-label="Delete this session\'s log"]')!
      .click();
    await page.settle();
    expect(page.root.querySelector('.deleted')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Deleted the log of Sun 20 Dec. Undo',
    );

    page.button('Undo')!.click();
    await page.settle();

    expect(page.calls.restore).toHaveBeenCalledWith('s1', '2026-12-21T12:00:00Z');
    expect(told()).toEqual([]);
    expect(page.root.querySelector('.deleted')).toBeNull();
  });

  it('tells when a log could not be deleted', async () => {
    const page = create([session()], true, {
      delete: vi.fn(() => throwError(() => new Error('down'))),
    });
    await page.settle();
    page.button('Sun 20 Dec, 19:02–22:40 · 2 rolls · 1 fight')!.click();
    await page.settle();

    page.root
      .querySelector<HTMLButtonElement>('[aria-label="Delete this session\'s log"]')!
      .click();
    await page.settle();

    expect(told()).toEqual(['error: Could not delete the log']);
  });

  it('asks for a recap of a session without one, and opens the recap of one with', async () => {
    const page = create([session(), session({ from: 'x', to: 'y', recapId: 'h7' })]);
    await page.settle();
    const [first, second] = page.root.querySelectorAll<HTMLButtonElement>('.row');

    first.click();
    await page.settle();
    page.button('Write a recap…')!.click();
    expect(page.recaps).toEqual([{ recapOf: session().start, title: 'Recap of Sun 20 Dec' }]);

    second.click();
    await page.settle();
    expect(page.button('Write a recap…')).toBeUndefined();
    page.button('Read the recap')!.click();
    expect(page.opened).toEqual(['h7']);
  });

  it('asks for a recap named by no day of a session the players saw nothing of', async () => {
    const page = create([session({ planned: false, playersStart: null })]);
    await page.settle();
    page.root.querySelector<HTMLButtonElement>('.row')!.click();
    await page.settle();

    page.button('Write a recap…')!.click();

    expect(page.recaps).toEqual([{ recapOf: session().start, title: 'Recap' }]);
  });

  it('says when the sessions or a log could not be loaded', async () => {
    const failing = create([], true, { list: vi.fn(() => throwError(() => new Error('down'))) });
    await failing.settle();
    expect(failing.text()).toContain('The past sessions could not be loaded.');
    TestBed.resetTestingModule();

    const page = create([session()], true, {
      log: vi.fn(() => throwError(() => new Error('down'))),
    });
    await page.settle();
    page.button('Sun 20 Dec, 19:02–22:40 · 2 rolls · 1 fight')!.click();
    await page.settle();
    expect(page.text()).toContain('The log could not be loaded.');

    page.button('Sun 20 Dec, 19:02–22:40 · 2 rolls · 1 fight')!.click();
    await page.settle();
    expect(page.root.querySelector('.opened')).toBeNull();
  });
});
