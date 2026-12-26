import { Directive } from '@angular/core';

/**
 * Enter held down on a button, or in the field of a form, clicks or sends it once: the browser would do it again at each
 * repeat of the key. For what makes a roll at each click; it may stand on the button or on what is around it. Also with
 * Shift held, which the binding {@code (keydown.enter)} leaves out.
 */
@Directive({
  selector: '[appClickOnce]',
  host: { '(keydown)': 'keyPressed($event)' },
})
export class ClickOnce {
  protected keyPressed(event: KeyboardEvent): void {
    if (event.key === 'Enter' && event.repeat) {
      event.preventDefault();
    }
  }
}
