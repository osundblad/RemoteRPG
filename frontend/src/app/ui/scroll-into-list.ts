import { afterRenderEffect, ElementRef, untracked } from '@angular/core';

/** How far from the list's edge a row scrolled into view ends up, in pixels. */
const EDGE = 4;

/**
 * Scrolls {@code list} just far enough to show all of {@code row}, one of its rows: up when the row starts above the
 * list's visible part, down when it ends below it, not at all when it is in view. Only the list scrolls, not the panel
 * or page around it, as {@link Element.scrollIntoView} would.
 */
export function scrollIntoList(row: HTMLElement, list: HTMLElement): void {
  const r = row.getBoundingClientRect();
  const l = list.getBoundingClientRect();
  if (r.top < l.top) {
    list.scrollTop -= l.top - r.top + EDGE;
  } else if (r.bottom > l.bottom) {
    // A row taller than the list shows its top.
    list.scrollTop += Math.min(r.bottom - l.bottom + EDGE, r.top - l.top - EDGE);
  }
}

/**
 * Scrolls each box around {@code row} that scrolls (overflow auto or scroll), innermost first, just far enough to show
 * the row: the list itself, and the panel around it when the list is as tall as its rows. The page itself does not
 * scroll.
 */
export function revealRow(row: HTMLElement): void {
  for (
    let box = row.parentElement;
    box && box !== document.body && box !== document.documentElement;
    box = box.parentElement
  ) {
    const overflow = getComputedStyle(box).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') {
      scrollIntoList(row, box);
    }
  }
}

/**
 * Shows the selected row of a list whenever the selection changes, and when the list first shows with something
 * selected: the row marked {@code aria-current="true"} in the element {@code list} of {@code host}, scrolled into view
 * by {@link revealRow}. A selected thing without a row (in a folded group, or filtered out) scrolls nothing. Call it in
 * a constructor, as it runs after the renders.
 *
 * @param selectedId the selected thing's id, or null when nothing is selected
 * @param host the component's element
 * @param list the selector of the scrolling list in it
 */
export function scrollToSelected(
  selectedId: () => string | null,
  host: ElementRef<HTMLElement>,
  list = '.list',
): void {
  afterRenderEffect(() => {
    if (!selectedId()) {
      return;
    }
    untracked(() => {
      const row = host.nativeElement.querySelector<HTMLElement>(`${list} [aria-current="true"]`);
      if (row) {
        revealRow(row);
      }
    });
  });
}
