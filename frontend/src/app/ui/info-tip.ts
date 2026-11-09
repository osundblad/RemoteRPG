import { Component, input } from '@angular/core';
import { Icon } from './icon';

/**
 * A small info icon that shows its text as the browser's own tooltip on hover, like the toolbar buttons.
 *
 * Usage: {@code <app-info-tip tipId="door-info" label="About doors" text="How doors work." />}. Point a control's
 * {@code aria-describedby} at {@code tipId} to have the text read out with it.
 */
@Component({
  selector: 'app-info-tip',
  imports: [Icon],
  host: {
    tabindex: '0',
    '[attr.aria-label]': 'label()',
    '[attr.title]': 'text()',
  },
  template: `<app-icon name="info" [size]="14" /><span class="description" [id]="tipId()">{{
      text()
    }}</span>`,
  styles: `
    :host {
      display: inline-flex;
      vertical-align: middle;
      margin-left: 0.2rem;
      color: var(--muted);
      cursor: help;
    }

    :host(:hover),
    :host(:focus-visible) {
      color: inherit;
    }

    .description {
      display: none;
    }
  `,
})
export class InfoTip {
  /** The description's element id, for {@code aria-describedby}. */
  readonly tipId = input.required<string>();
  /** Accessible name of the icon. */
  readonly label = input.required<string>();
  readonly text = input.required<string>();
}
