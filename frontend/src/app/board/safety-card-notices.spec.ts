import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../core/board.store';
import { SafetyCardService, ShownSafetyCard } from '../core/safety-cards';
import { CARD_TITLE, SafetyCardHost, SafetyCardNotices } from './safety-card-notices';

const card = (id: string, kind: ShownSafetyCard['kind'], got = false): ShownSafetyCard => ({
  id,
  kind,
  got,
  times: 1,
});

function setup(gm: boolean, cards: ShownSafetyCard[], onBoard = false) {
  const safety = {
    cards: signal(cards),
    onBoard: signal(onBoard),
    gotIt: vi.fn(),
    dismiss: vi.fn(),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: SafetyCardService, useValue: safety },
      { provide: BoardStore, useValue: { isGm: signal(gm) } },
    ],
  });
  return safety;
}

describe('SafetyCardNotices', () => {
  function render(withBoardLink = false) {
    const fixture = TestBed.createComponent(SafetyCardNotices);
    fixture.componentRef.setInput('withBoardLink', withBoardLink);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }
  const texts = (root: HTMLElement) =>
    [...root.querySelectorAll('.safety')].map((n) => n.textContent?.replace(/\s+/g, ' ').trim());

  it('tells a GM what is asked and what to do, with Got it, and never who asked', () => {
    const safety = setup(true, [card('c1', 'SKIP'), card('c2', 'PAUSE'), card('c3', 'REWIND')]);
    const { root } = render();
    expect(texts(root)).toEqual([
      "Safety card: skip this. Move past what's happening now. Don't ask who or why. Got it",
      "Safety card: pause. Take a short break. Don't ask who. Got it",
      "Safety card: rewind. Take back what just happened. Don't ask who. Got it",
    ]);
    expect(root.querySelectorAll('[role=alert]')).toHaveLength(3);
    expect(root.querySelector('a')).toBeNull();
    root.querySelector<HTMLButtonElement>('.safety button')!.click();
    expect(safety.gotIt).toHaveBeenCalledWith('c1');
  });

  it("links a GM's card back to the board off it", () => {
    setup(true, [card('c1', 'PAUSE')]);
    const { root } = render(true);
    const link = root.querySelector<HTMLAnchorElement>('a.button')!;
    expect(link.textContent?.trim()).toBe('Board');
    expect(link.getAttribute('href')).toBe('/board');
  });

  it('tells a player what someone asks, to put away, and that the GM got it', () => {
    const safety = setup(false, [card('c1', 'SKIP'), card('c2', 'PAUSE', true)]);
    const { root } = render(true);
    expect(texts(root)).toEqual([
      'Someone asks to skip this. Move on, no questions asked.',
      'The GM got it.',
    ]);
    expect(root.querySelector('a')).toBeNull();
    expect(root.querySelector('.got')?.getAttribute('role')).toBe('status');
    root.querySelector<HTMLButtonElement>('button[aria-label=Close]')!.click();
    expect(safety.dismiss).toHaveBeenCalledWith('c1');
  });

  it('words the other cards for a player', () => {
    setup(false, [card('c1', 'PAUSE'), card('c2', 'REWIND')]);
    const { root } = render();
    expect(texts(root)).toEqual([
      'Someone asks for a short pause.',
      'Someone asks to take back what just happened.',
    ]);
  });

  it('shows a card played again anew, for its pulse to run again', () => {
    const safety = setup(false, [card('c1', 'SKIP')]);
    const { fixture, root } = render();
    const first = root.querySelector('.safety');
    safety.cards.set([{ ...card('c1', 'SKIP'), times: 2 }]);
    fixture.detectChanges();
    expect(root.querySelector('.safety')).not.toBe(first);
  });
});

describe('SafetyCardNotices tab title', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.title = '';
  });

  function shown(gm: boolean, cards: ShownSafetyCard[]) {
    document.title = 'Campaign';
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const safety = setup(gm, cards);
    const fixture = TestBed.createComponent(SafetyCardNotices);
    fixture.detectChanges();
    const show = (tabHidden: boolean) => {
      hidden.mockReturnValue(tabHidden);
      document.dispatchEvent(new Event('visibilitychange'));
      fixture.detectChanges();
    };
    return { fixture, safety, show };
  }

  it("says so in a GM's tab title while a card is open and another tab is shown", () => {
    const { fixture, safety, show } = shown(true, [card('c1', 'SKIP')]);
    expect(document.title).toBe('Campaign');
    show(true);
    expect(document.title).toBe(`${CARD_TITLE} · Campaign`);

    safety.cards.set([]);
    fixture.detectChanges();
    expect(document.title).toBe('Campaign');

    safety.cards.set([card('c2', 'PAUSE')]);
    fixture.detectChanges();
    expect(document.title).toBe(`${CARD_TITLE} · Campaign`);
    show(false);
    expect(document.title).toBe('Campaign');

    show(true);
    fixture.destroy(); // the cards go with the page, and the title is its own again
    expect(document.title).toBe('Campaign');
  });

  it("leaves a player's tab title alone", () => {
    const { show } = shown(false, [card('c1', 'SKIP')]);
    show(true);
    expect(document.title).toBe('Campaign');
  });
});

describe('SafetyCardHost', () => {
  it('shows the cards on the pages but the board, which shows them itself', () => {
    const safety = setup(true, [card('c1', 'SKIP')], true);
    const fixture = TestBed.createComponent(SafetyCardHost);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.safety')).toBeNull();

    safety.onBoard.set(false);
    fixture.detectChanges();
    expect(root.querySelector('.safety')).not.toBeNull();
    expect(root.querySelector('a.button')?.textContent?.trim()).toBe('Board');
  });
});
