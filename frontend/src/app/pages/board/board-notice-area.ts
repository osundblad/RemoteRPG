import { afterRenderEffect, DestroyRef, ElementRef, inject, Signal } from '@angular/core';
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
