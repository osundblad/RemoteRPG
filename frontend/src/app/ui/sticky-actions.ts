import { DestroyRef, Directive, ElementRef, afterNextRender, inject, signal } from '@angular/core';

/**
 * A form's buttons (Cancel, Add to board) that stay in sight at the bottom of the panel the form scrolls in, however
 * long the form is. While more of the form lies below them, they are marked {@code stuck}: a shadow over the fields
 * says the form goes on. The look is in styles.css ({@code .sticky-actions}).
 *
 * The buttons stick one pixel past the panel's edge, so that while stuck that pixel is out of sight: they are then cut
 * off at the bottom, which is how the observer tells.
 */
@Directive({
  selector: '[appStickyActions]',
  host: { class: 'sticky-actions', '[class.stuck]': 'stuck()' },
})
export class StickyActions {
  /** Whether the form goes on below the buttons, which stay at the panel's bottom edge. */
  protected readonly stuck = signal(false);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof IntersectionObserver !== 'function') {
        return;
      }
      const observer = new IntersectionObserver(
        ([entry]) => {
          // Cut off at the bottom, not at the top (scrolled past them upwards).
          const cutBelow = entry.intersectionRect.top - entry.boundingClientRect.top < 1;
          this.stuck.set(entry.isIntersecting && entry.intersectionRatio < 1 && cutBelow);
        },
        { threshold: [0, 1] },
      );
      observer.observe(host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
