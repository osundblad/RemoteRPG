import { Directive, input } from '@angular/core';
import { FadingMessage } from '../core/fading-message';

/**
 * Shows a {@link FadingMessage} going by itself on the element that says it: the element fades with it
 * ({@code fading-away}), and keeps the message in full while the pointer is over it.
 *
 * Usage: {@code <p class="problem" role="alert" [appFadingText]="refusal">{{ refusal.text() }}</p>}.
 */
@Directive({
  selector: '[appFadingText]',
  host: {
    '[class.fading-away]': 'message().fading()',
    '(mouseenter)': 'message().hold()',
    '(mouseleave)': 'message().release()',
  },
})
export class FadingText {
  readonly message = input.required<FadingMessage>({ alias: 'appFadingText' });
}
