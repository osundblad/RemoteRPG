import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NOTICE_ACTION_MS,
  NOTICE_ERROR_MS,
  NOTICE_FADE_MS,
  NOTICE_SHOWN_MS,
} from '../core/notice-time';
import { MAX_NOTICES, NoticeHost, NoticeService } from './notices';

describe('NoticeService', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const service = () => TestBed.inject(NoticeService);
  const texts = () =>
    service()
      .notices()
      .map((n) => n.text);

  it('keeps news 5 s, an error or a warning 8 s and one with a button 10 s, fading in the last second', () => {
    const notices = service();
    notices.success('Deleted 5 pictures.');
    notices.error('Could not upload the map.');
    notices.info('Deleted Orc.', { label: 'Undo', run: () => undefined });

    vi.advanceTimersByTime(NOTICE_SHOWN_MS - NOTICE_FADE_MS);
    expect(notices.notices().find((n) => n.kind === 'success')?.fading).toBe(true);
    vi.advanceTimersByTime(NOTICE_FADE_MS);
    expect(texts()).toEqual(['Could not upload the map.', 'Deleted Orc.']);

    vi.advanceTimersByTime(NOTICE_ERROR_MS - NOTICE_SHOWN_MS);
    expect(texts()).toEqual(['Deleted Orc.']);
    vi.advanceTimersByTime(NOTICE_ACTION_MS - NOTICE_ERROR_MS);
    expect(texts()).toEqual([]);
  });

  it('gives the same notice its full time anew instead of showing it twice', () => {
    const notices = service();
    const first = notices.warning('2 were kept.');
    vi.advanceTimersByTime(NOTICE_ERROR_MS - 100);

    expect(notices.warning('2 were kept.')).toBe(first);
    vi.advanceTimersByTime(NOTICE_ERROR_MS - 100);

    expect(texts()).toEqual(['2 were kept.']);
    expect(notices.notices()[0].fading).toBe(true);
  });

  it('shows at most three, the newest last, pushing out the oldest', () => {
    const notices = service();
    ['One.', 'Two.', 'Three.', 'Four.'].forEach((text) => notices.success(text));

    expect(MAX_NOTICES).toBe(3);
    expect(texts()).toEqual(['Two.', 'Three.', 'Four.']);
  });

  it('lets none go while held, and gives each its full time once released', () => {
    const notices = service();
    notices.success('Merged 1 duplicate picture.');
    vi.advanceTimersByTime(NOTICE_SHOWN_MS - NOTICE_FADE_MS);

    notices.hold();
    expect(notices.notices()[0].fading).toBe(false);
    vi.advanceTimersByTime(NOTICE_SHOWN_MS * 3);
    expect(texts()).toEqual(['Merged 1 duplicate picture.']);

    notices.success('Imported 4 token pictures.'); // a new one waits too
    vi.advanceTimersByTime(NOTICE_SHOWN_MS * 3);
    expect(texts()).toHaveLength(2);

    notices.release();
    vi.advanceTimersByTime(NOTICE_SHOWN_MS - 1);
    expect(texts()).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(texts()).toEqual([]);
  });

  it('holds until every hold is let go, and a spare release changes nothing', () => {
    const notices = service();
    notices.release(); // no hold to let go
    notices.success('Saved.');
    notices.hold();
    notices.hold(); // the pointer on one card, the focus on another
    notices.release();
    vi.advanceTimersByTime(NOTICE_SHOWN_MS * 2);
    expect(texts()).toEqual(['Saved.']);

    notices.release();
    vi.advanceTimersByTime(NOTICE_SHOWN_MS);
    expect(texts()).toEqual([]);
  });

  it("runs a notice's button once, taking the notice away", () => {
    const notices = service();
    const run = vi.fn();
    const id = notices.info('Deleted Orc.', { label: 'Undo', run });

    notices.act(id);
    notices.act(id);

    expect(run).toHaveBeenCalledTimes(1);
    expect(texts()).toEqual([]);
  });

  it('takes one notice away, or all of them, and forgets their time', () => {
    const notices = service();
    const id = notices.error('Could not rename the campaign.');
    notices.success('Saved.');

    notices.dismiss(id);
    expect(texts()).toEqual(['Saved.']);
    notices.clear();
    expect(texts()).toEqual([]);
    vi.advanceTimersByTime(NOTICE_ACTION_MS);
    expect(texts()).toEqual([]);
  });
});

describe('NoticeHost', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function render() {
    const fixture = TestBed.createComponent(NoticeHost);
    const host = fixture.nativeElement as HTMLElement;
    const notices = TestBed.inject(NoticeService);
    const update = () => fixture.detectChanges();
    update();
    /** The cards in the column, top to bottom. */
    const cards = () => [...host.querySelectorAll('.stack app-notice-card')] as HTMLElement[];
    /** What a live region holds for a screen reader to read. */
    const read = (role: 'status' | 'alert') =>
      [...host.querySelectorAll(`[role=${role}] p`)].map((p) => p.textContent?.trim());
    return { host, notices, update, cards, read };
  }

  it('stands the cards in the order they came, newest at the bottom, whatever their kind', () => {
    const { notices, update, cards } = render();
    notices.error('Could not delete the pictures.');
    notices.success('Deleted 5 pictures.');
    notices.warning('1 is now used and was kept.');
    update();

    expect(cards().map((c) => c.querySelector('.text')?.textContent)).toEqual([
      'Could not delete the pictures.',
      'Deleted 5 pictures.',
      '1 is now used and was kept.',
    ]);
    expect(cards().map((c) => c.className)).toEqual(['error', 'success', 'warning']);
  });

  it('reads the news in a status region and what failed in an alert region, both always there', () => {
    const { host, notices, update, read } = render();
    expect(host.querySelector('[role=status]')?.children).toHaveLength(0);
    expect(host.querySelector('[role=alert]')?.children).toHaveLength(0);

    notices.success('Deleted 5 pictures.');
    notices.error('Could not delete the pictures.');
    notices.warning('1 is now used and was kept.');
    update();

    expect(read('status')).toEqual(['Deleted 5 pictures.', '1 is now used and was kept.']);
    expect(read('alert')).toEqual(['Could not delete the pictures.']);
    expect(host.querySelector('.stack')?.getAttribute('role')).toBeNull(); // not read twice
  });

  it('marks each kind with an icon of its own, not by color alone', () => {
    const { notices, update, cards } = render();
    const icon = (card: HTMLElement) => card.querySelector('app-icon svg')?.innerHTML;
    notices.success('a');
    notices.info('b');
    notices.warning('c');
    update();
    const news = cards().map(icon);
    notices.clear();
    notices.error('d');
    update();

    expect(new Set([...news, ...cards().map(icon)]).size).toBe(4);
  });

  it('offers × on errors, warnings and notices with a button, but not on plain news', () => {
    const { notices, update, cards } = render();
    const closable = (card: HTMLElement) => !!card.querySelector('button[aria-label=Dismiss]');
    notices.success('Saved.');
    notices.warning('2 were kept.');
    notices.info('Deleted Orc.', { label: 'Undo', run: () => undefined });
    update();
    expect(cards().map(closable)).toEqual([false, true, true]);

    notices.clear();
    notices.error('Could not save.');
    update();
    expect(cards().map(closable)).toEqual([true]);
  });

  it("runs a notice's button and closes it with ×, and the others get their time again", () => {
    const { notices, update, cards } = render();
    const run = vi.fn();
    notices.info('Deleted Orc.', { label: 'Undo', run });
    notices.error('Could not save.');
    update();
    const [undoCard, errorCard] = cards();

    undoCard.dispatchEvent(new Event('mouseenter'));
    (undoCard.querySelector('button') as HTMLButtonElement).click();
    update();
    expect(run).toHaveBeenCalled();
    expect(cards()).toEqual([errorCard]);

    errorCard.querySelector<HTMLButtonElement>('button[aria-label=Dismiss]')!.click();
    update();
    expect(cards()).toHaveLength(0);

    notices.success('Saved.');
    vi.advanceTimersByTime(NOTICE_SHOWN_MS); // not held by the card that went from under the pointer
    update();
    expect(cards()).toHaveLength(0);
  });

  it('lets the others go on when the card under the pointer is pushed out or dropped', () => {
    const { notices, update, cards } = render();
    notices.success('One.');
    update();
    cards()[0].dispatchEvent(new Event('mouseenter'));
    notices.success('Two.');
    notices.success('Three.');
    notices.success('Four.'); // pushes One out from under the pointer
    update();
    vi.advanceTimersByTime(NOTICE_SHOWN_MS);
    update();
    expect(cards()).toHaveLength(0);

    const dropped = notices.info('Orc deleted', { label: 'Undo', run: () => undefined });
    notices.success('Saved.');
    update();
    cards()[0].dispatchEvent(new Event('focusin'));
    notices.dismiss(dropped); // as the board does when it is left
    update();
    vi.advanceTimersByTime(NOTICE_SHOWN_MS);
    update();
    expect(cards()).toHaveLength(0);
  });

  it('holds while either the pointer or the focus stays on a card', () => {
    const { notices, update, cards } = render();
    notices.success('Saved.');
    update();
    const [card] = cards();
    card.dispatchEvent(new Event('focusin'));
    card.dispatchEvent(new Event('mouseenter'));
    card.dispatchEvent(new Event('mouseleave'));
    vi.advanceTimersByTime(NOTICE_SHOWN_MS * 2);
    update();
    expect(cards()).toHaveLength(1);

    card.dispatchEvent(new Event('focusout'));
    vi.advanceTimersByTime(NOTICE_SHOWN_MS);
    update();
    expect(cards()).toHaveLength(0);
  });

  it('holds every notice while the pointer or the focus is on one, and fades a card in its last second', () => {
    const { notices, update, cards } = render();
    notices.success('Deleted 5 pictures.');
    update();
    const [card] = cards();

    card.dispatchEvent(new Event('focusin'));
    vi.advanceTimersByTime(NOTICE_SHOWN_MS * 2);
    update();
    expect(cards()).toHaveLength(1);

    card.dispatchEvent(new Event('focusout'));
    vi.advanceTimersByTime(NOTICE_SHOWN_MS - NOTICE_FADE_MS);
    update();
    expect(cards()[0].classList).toContain('fading-away');
  });

  it('is centered in the area a page gives, near the top of the window otherwise', () => {
    const { host, notices, update } = render();
    expect(host.style.top).toBe('');

    notices.setArea({ top: 96, left: 320, right: 280 });
    update();
    expect([host.style.top, host.style.left, host.style.right]).toEqual(['96px', '320px', '280px']);

    notices.setArea(null);
    update();
    expect(host.style.top).toBe('');
  });
});
