import {
  EnvironmentInjector,
  createEnvironmentInjector,
  runInInjectionContext,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SiteNotice } from './models';
import {
  CLOSED_NOTICES_KEY,
  LONGEST_WAIT_MS,
  NOTICES_CHECK_EVERY_MS,
  QUIET_MS,
  SiteNotices,
} from './site-notices';

const restart: SiteNotice = { id: 'r', level: 'WARNING', text: 'Restart at 18:00' };
const trouble: SiteNotice = { id: 't', level: 'CRITICAL', text: 'Signing in is down' };
const news: SiteNotice = { id: 'n', level: 'INFO', text: 'Hex maps' };

describe('SiteNotices', () => {
  /** What the server answers: notices, any other body, or no answer at all. */
  let answer: unknown;
  let asked: [string, RequestInit | undefined][];
  let visible: DocumentVisibilityState;
  const pages: EnvironmentInjector[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    answer = [];
    asked = [];
    visible = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        asked.push([url, init]);
        if (answer instanceof Error) {
          throw answer;
        }
        return answer === 502
          ? new Response('Bad gateway', { status: 502 })
          : new Response(JSON.stringify(answer));
      }),
    );
  });

  afterEach(() => {
    pages.splice(0).forEach((page) => page.destroy());
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const settle = () => vi.advanceTimersByTimeAsync(0);

  /** A page that shows the notices, opened. */
  async function open(): Promise<{ service: SiteNotices; leave: () => void }> {
    const service = TestBed.inject(SiteNotices);
    const page = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    pages.push(page);
    runInInjectionContext(page, () => service.watch());
    await settle();
    return {
      service,
      leave: () => {
        pages.splice(pages.indexOf(page), 1);
        page.destroy();
      },
    };
  }

  it('asks at once, without cookies, and again each minute', async () => {
    answer = [news];
    const { service } = await open();
    expect(service.notices()).toEqual([news]);
    expect(asked).toEqual([['/api/notices', { cache: 'no-store', credentials: 'omit' }]]);

    answer = [restart, news];
    await vi.advanceTimersByTimeAsync(NOTICES_CHECK_EVERY_MS);

    expect(service.notices()).toEqual([restart, news]);
    expect(asked).toHaveLength(2);
  });

  it('does not ask while the tab is out of sight, but as soon as it is back', async () => {
    const { service } = await open();
    visible = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    answer = [restart];
    await vi.advanceTimersByTimeAsync(3 * NOTICES_CHECK_EVERY_MS);
    expect(asked).toHaveLength(1);

    visible = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();

    expect(service.notices()).toEqual([restart]);
  });

  it('stops asking once no page that shows them is open', async () => {
    const home = await open();
    const board = await open();
    home.leave();
    await vi.advanceTimersByTimeAsync(NOTICES_CHECK_EVERY_MS);
    expect(asked).toHaveLength(3);

    board.leave();
    await vi.advanceTimersByTimeAsync(3 * NOTICES_CHECK_EVERY_MS);
    expect(asked).toHaveLength(3);
  });

  it.each([
    ['cannot be reached', new TypeError('Failed to fetch')],
    ['answers with an error page', 502],
    ['answers something else', { message: 'no' }],
    ['answers a level this page does not know', [{ ...news, level: 'PARTY' }]],
  ])('keeps the notices shown while the server %s', async (_, failure) => {
    answer = [restart];
    const { service } = await open();

    answer = failure;
    await vi.advanceTimersByTimeAsync(NOTICES_CHECK_EVERY_MS);

    expect(asked).toHaveLength(2);
    expect(service.notices()).toEqual([restart]);
  });

  describe('a change while the page is in use', () => {
    it('waits until nothing has been pressed for a moment', async () => {
      const { service } = await open();
      answer = [restart];
      await vi.advanceTimersByTimeAsync(NOTICES_CHECK_EVERY_MS - 100);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
      await vi.advanceTimersByTimeAsync(200);
      expect(asked).toHaveLength(2);
      expect(service.notices()).toEqual([]);

      await vi.advanceTimersByTimeAsync(QUIET_MS + 250);
      expect(service.notices()).toEqual([restart]);
    });

    it('waits while a button is held, but not for long', async () => {
      const { service } = await open();
      answer = [restart];
      await vi.advanceTimersByTimeAsync(NOTICES_CHECK_EVERY_MS - 5000);
      document.dispatchEvent(new Event('pointerdown'));
      await vi.advanceTimersByTimeAsync(5000 + LONGEST_WAIT_MS - 500);
      expect(service.notices()).toEqual([]);

      await vi.advanceTimersByTimeAsync(1000);
      expect(service.notices()).toEqual([restart]);
    });

    it('shows a moment after the button is let go', async () => {
      const { service } = await open();
      answer = [restart];
      document.dispatchEvent(new Event('pointerdown'));
      await vi.advanceTimersByTimeAsync(NOTICES_CHECK_EVERY_MS);
      document.dispatchEvent(new Event('pointerup'));
      await vi.advanceTimersByTimeAsync(QUIET_MS - 300);
      expect(service.notices()).toEqual([]);

      await vi.advanceTimersByTimeAsync(600);
      expect(service.notices()).toEqual([restart]);
    });
  });

  describe('on the board', () => {
    it('shows what may stop or disturb a game, not the news', async () => {
      answer = [trouble, restart, news];
      const { service } = await open();

      expect(service.onBoard()).toEqual([trouble, restart]);
    });

    it('leaves out a closed one, in this browser from then on, and still shows it on the home page', async () => {
      answer = [trouble, restart];
      const { service } = await open();
      service.close(restart);
      expect(service.onBoard()).toEqual([trouble]);
      expect(service.notices()).toEqual([trouble, restart]);

      TestBed.resetTestingModule(); // the page loaded again
      expect((await open()).service.onBoard()).toEqual([trouble]);
    });

    it.each([
      ['its text changed', { ...restart, text: 'Restart at 19:00' }, true],
      ['its level was raised', { ...restart, level: 'CRITICAL' as const }, true],
      ['nothing changed', restart, false],
    ])('shows a closed one again when %s: %s', async (_, now, again) => {
      answer = [restart];
      const { service } = await open();
      service.close(restart);

      answer = [now];
      await vi.advanceTimersByTimeAsync(NOTICES_CHECK_EVERY_MS);

      expect(service.onBoard()).toEqual(again ? [now] : []);
    });

    it('keeps one closed whose level was lowered', async () => {
      answer = [trouble];
      const { service } = await open();
      service.close(trouble);

      answer = [{ ...trouble, level: 'WARNING' }];
      await vi.advanceTimersByTimeAsync(NOTICES_CHECK_EVERY_MS);

      expect(service.onBoard()).toEqual([]);
    });

    it('remembers the last twenty closed, and nothing from a storage it cannot read', async () => {
      localStorage.setItem(CLOSED_NOTICES_KEY, '[{"id": 1}]');
      const { service } = await open();
      for (let i = 0; i < 25; i++) {
        service.close({ ...restart, id: `r${i}` });
      }

      const kept = JSON.parse(localStorage.getItem(CLOSED_NOTICES_KEY)!) as SiteNotice[];
      expect(kept.map((n) => n.id)).toEqual(Array.from({ length: 20 }, (_, i) => `r${i + 5}`));
    });
  });
});
