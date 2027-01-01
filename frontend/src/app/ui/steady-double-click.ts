import { DestroyRef, Directive, ElementRef, inject, output } from '@angular/core';

/**
 * A double-click that belongs to the button it began on: when the first click moves the button away (it selects a row,
 * which closes a form below the list, so the list moves), the second press counts for the button all the same, and not
 * for what came under the pointer instead. Whether a press is the second of a double-click is the browser's own count,
 * by the system's setting. For the rows of lists, where a click selects and a double-click centers the view.
 */
@Directive({
  selector: '[appSteadyDoubleClick]',
  host: { '(click)': 'clicked($event)', '(dblclick)': 'appSteadyDoubleClick.emit()' },
})
export class SteadyDoubleClick {
  /** A double-click on the button, or begun on it. */
  readonly appSteadyDoubleClick = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** Stops listening for the second press, or for the click it ends in. */
  private waiting = new AbortController();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.waiting.abort());
  }

  /** The first click by a pointer waits for the press after it, wherever that lands. A key's click counts 0. */
  protected clicked(event: MouseEvent): void {
    if (event.detail === 1) {
      this.listen({ mousedown: (next) => this.pressed(next) });
    }
  }

  private pressed(event: MouseEvent): void {
    this.waiting.abort();
    const second = event.detail === 2 && event.button === 0 && !event.ctrlKey;
    if (!second || this.host.contains(event.target as Node)) {
      return; // a press of its own (with Ctrl it opens a menu on a Mac), or a double-click the browser gives the button
    }
    swallow(event);
    this.listen({
      // Another press: this one ended without a click, as when it was dragged away.
      mousedown: () => this.waiting.abort(),
      click: (click) => {
        if (click.detail === 0) {
          this.waiting.abort(); // by a key or a script: the press ended without a click
          return;
        }
        swallow(click);
        this.appSteadyDoubleClick.emit();
      },
      dblclick: (double) => {
        swallow(double);
        this.waiting.abort();
      },
    });
  }

  /** Hears the next events of the page before anything in it does, until {@link waiting} is aborted. */
  private listen(heard: Record<string, (event: MouseEvent) => void>): void {
    this.waiting.abort();
    this.waiting = new AbortController();
    for (const [type, hear] of Object.entries(heard)) {
      window.addEventListener(type, (event) => hear(event as MouseEvent), {
        capture: true,
        signal: this.waiting.signal,
      });
    }
  }
}

/** Keeps an event from what it landed on: neither its listeners nor the browser (focus, a link) act on it. */
function swallow(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}
