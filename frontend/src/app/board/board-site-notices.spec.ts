import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardSocketService, ConnectionState } from '../core/board-socket.service';
import { SiteNotice } from '../core/models';
import { SiteNotices } from '../core/site-notices';
import { BoardSiteNoticeAnnouncer, BoardSiteNotices } from './board-site-notices';

const trouble: SiteNotice = { id: 't', level: 'CRITICAL', text: 'Signing in is **down**' };
const restart: SiteNotice = {
  id: 'r',
  level: 'WARNING',
  text: 'Restart at 18:00, [more](https://example.com/more)',
};
const news: SiteNotice = { id: 'n', level: 'INFO', text: 'Hex maps' };

describe('the notices of the admins on the board', () => {
  let answer: SiteNotice[];
  const state = signal<ConnectionState>('connected');

  beforeEach(() => {
    answer = [trouble, restart, news];
    state.set('connected');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(answer))),
    );
    TestBed.configureTestingModule({
      providers: [{ provide: BoardSocketService, useValue: { state } }],
    });
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function render() {
    const announcer = TestBed.createComponent(BoardSiteNoticeAnnouncer);
    const row = TestBed.createComponent(BoardSiteNotices);
    document.body.append(row.nativeElement as HTMLElement);
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
      announcer.detectChanges();
      row.detectChanges();
      TestBed.tick();
      row.detectChanges();
    };
    announcer.detectChanges();
    await settle();
    const el = row.nativeElement as HTMLElement;
    const closers = () => [...el.querySelectorAll<HTMLButtonElement>('.close')];
    return { el, said: announcer.nativeElement as HTMLElement, settle, closers };
  }

  it('shows those that matter to a game, not the news, and reads them out politely', async () => {
    const { el, said } = await render();

    const cards = [...el.querySelectorAll('.site-notice')];
    expect(cards.map((n) => n.classList.contains('critical'))).toEqual([true, false]);
    expect(cards.map((n) => n.classList.contains('warning'))).toEqual([false, true]);
    expect(el.querySelector('.critical strong')?.textContent).toBe('down');
    expect(said.getAttribute('role')).toBe('status');
    expect([...said.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      'Critical: Signing in is down',
      'Warning: Restart at 18:00, more',
    ]);
    expect(el.contains(document.activeElement)).toBe(false);
  });

  it('closes one for good; closed by the keyboard, the focus goes to the next', async () => {
    const { el, settle, closers } = await render();
    closers()[0].focus();

    closers()[0].dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
    await settle();
    expect(el.querySelectorAll('.site-notice')).toHaveLength(1);
    expect(document.activeElement).toBe(closers()[0]);

    closers()[0].dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
    await settle();
    expect(el.querySelectorAll('.site-notice')).toHaveLength(0);
  });

  it('cuts a long one to two lines, with More, and leaves the links not seen out of the Tab order', async () => {
    answer = [restart];
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(120);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.tagName === 'A' ? new DOMRect(0, 80, 50, 20) : new DOMRect(0, 0, 300, 40);
    });
    const { el, settle } = await render();
    const more = el.querySelector<HTMLButtonElement>('.more')!;
    const link = el.querySelector('a')!;
    expect(more.textContent?.trim()).toBe('More');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(link.tabIndex).toBe(-1);

    more.click();
    await settle();
    expect(el.querySelector('.md.short')).toBeNull();
    expect(link.tabIndex).toBe(0);
    expect(more.textContent?.trim()).toBe('Less');

    more.click();
    await settle();
    expect(el.querySelector('.md.short')).not.toBeNull();
    expect(link.tabIndex).toBe(-1);
  });

  it('offers no More for a short one', async () => {
    const { el } = await render();
    expect(el.querySelector('.more')).toBeNull();
  });

  it('asks again as soon as the connection is back, so a restart that is over is not told of', async () => {
    const { settle } = await render();
    const service = TestBed.inject(SiteNotices);
    const asked = vi.mocked(fetch).mock.calls.length;
    state.set('connecting');
    await settle();
    expect(vi.mocked(fetch).mock.calls).toHaveLength(asked);

    answer = [];
    state.set('connected');
    await settle();
    await vi.waitFor(() => expect(service.notices()).toEqual([]));
  });
});
