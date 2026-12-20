import { afterRenderEffect, DestroyRef, ElementRef, inject, Signal, signal } from '@angular/core';
import { CoveredSides } from '../../board/board-handouts';
import { NoticeService } from '../../ui/notices';

/** The room between the board's top row (or its top edge) and the first notice, in pixels. */
export const NOTICE_GAP = 12;

/**
 * Puts the notices of what was just done (ui/notices) over the part of the board in sight: between the panels, below
 * the row at the top of the board of what must be dealt with (an error that stays, who joined, whose turn), or below
 * the board's top edge while that is empty; near the top of the window again once the board is left. Called by the
 * board page, in its injection context, with the board's element, the top row's (absent while empty) and what the
 * panels cover.
 */
export function placeNoticesOverBoard(
  board: Signal<ElementRef<HTMLElement> | undefined>,
  topRow: Signal<ElementRef<HTMLElement> | undefined>,
  covered: Signal<CoveredSides>,
): void {
  const notices = inject(NoticeService);
  const place = () => {
    const element = board()?.nativeElement;
    if (!element) {
      return;
    }
    const box = element.getBoundingClientRect();
    const above = topRow()?.nativeElement.getBoundingClientRect().bottom ?? box.top;
    const { left, right } = covered();
    notices.setArea({
      top: Math.round(above + NOTICE_GAP),
      left: Math.round(box.left + left),
      right: Math.round(window.innerWidth - box.right + right),
    });
  };
  // The top row grows and shrinks with what it holds (a second player joining), and the board with the window.
  const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
  afterRenderEffect(() => {
    const element = board()?.nativeElement;
    const row = topRow()?.nativeElement;
    resized?.disconnect();
    [element, row].forEach((e) => e && resized?.observe(e));
    place();
  });
  inject(DestroyRef).onDestroy(() => {
    resized?.disconnect();
    notices.setArea(null);
  });
}

/**
 * Where the getting-started card must start, in pixels from the top of the box it is laid out in, so that the row at
 * the top of the board (a player who joined, whose turn it is ...) does not cover it: just below the row while the
 * two would overlap side by side; null, the card's own place, while the row is empty or beside it.
 */
export function cardTopBelowRow(
  row: DOMRect | null,
  card: DOMRect | null,
  container: DOMRect | null,
): number | null {
  if (!row || !card || !container || row.height === 0) {
    return null;
  }
  const sideBySide = row.left < card.right && row.right > card.left;
  return sideBySide ? Math.round(row.bottom - container.top + NOTICE_GAP) : null;
}

/**
 * Keeps the getting-started card in its corner of the board clear of the row at the top of the board: the top it
 * should take (see {@link cardTopBelowRow}), measured again as the row, the card or the board changes size. A card
 * dragged out of its corner keeps where it was dragged. Called by the board page, in its injection context.
 */
export function keepCardBelowTopRow(
  card: Signal<ElementRef<HTMLElement> | undefined>,
  topRow: Signal<ElementRef<HTMLElement> | undefined>,
): Signal<number | null> {
  const top = signal<number | null>(null);
  const place = () => {
    const host = card()?.nativeElement;
    const row = topRow()?.nativeElement;
    const box = host?.querySelector('.card');
    if (!host || !row || !box || host.classList.contains('moved')) {
      top.set(null);
      return;
    }
    const container = (host.offsetParent ?? host.parentElement)?.getBoundingClientRect() ?? null;
    top.set(cardTopBelowRow(row.getBoundingClientRect(), box.getBoundingClientRect(), container));
  };
  // The row grows and shrinks with what it holds, and the card's host with the board (or the window, once dragged).
  const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
  afterRenderEffect(() => {
    const host = card()?.nativeElement;
    const row = topRow()?.nativeElement;
    resized?.disconnect();
    [host, row].forEach((e) => e && resized?.observe(e));
    place();
  });
  inject(DestroyRef).onDestroy(() => resized?.disconnect());
  return top.asReadonly();
}
