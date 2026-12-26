import { DestroyRef, inject, Signal, signal } from '@angular/core';

/**
 * Whether the window matches the media query, followed as it changes (a phone turned on its side, a window dragged
 * wider). False where there are no media queries (the tests' page). Called where {@code inject} works, e.g. a
 * component's field.
 */
export function mediaMatches(query: string): Signal<boolean> {
  const media = typeof matchMedia === 'function' ? matchMedia(query) : null;
  const matches = signal(media?.matches ?? false);
  const changed = (event: MediaQueryListEvent) => matches.set(event.matches);
  media?.addEventListener('change', changed);
  inject(DestroyRef).onDestroy(() => media?.removeEventListener('change', changed));
  return matches.asReadonly();
}
