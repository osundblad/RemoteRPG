import { Component, input } from '@angular/core';
import { StatModifierStyle } from '../../../core/models';

/** A value that something changes: what the sheet says ({@code base}), what it is now and how far apart they are. */
export interface ChangedValue {
  base: number;
  value: number;
  change: number;
}

/**
 * A changed stat or skill value the campaign's way: struck, a chevron or the change in brackets. Put on the element
 * that holds it ({@code <span class="modified" [appModifiedValue]="row">}), whose children its parts become.
 */
@Component({
  // eslint-disable-next-line @angular-eslint/component-selector -- it fills the element it is put on (see above)
  selector: '[appModifiedValue]',
  template: `
    @let row = appModifiedValue();
    @switch (modifierStyle()) {
      @case ('STRUCK') {
        <s class="base">{{ row.base }}</s> <strong>{{ row.value }}</strong>
      }
      @case ('CHEVRON') {
        <span class="base">{{ row.base }}</span>
        <span class="mark">{{ row.change < 0 ? '▼' : '▲' }}</span>
        <strong>{{ row.value }}</strong>
      }
      @default {
        <strong>{{ row.value }}</strong>
        <span class="mark">({{ row.change > 0 ? '+' : '' }}{{ row.change }})</span>
      }
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: baseline;
      gap: var(--space-xs);
      padding: 0;
      border: none;
      background: none;
      color: inherit;
      font: inherit;
    }
    .base {
      color: var(--muted);
      font-weight: 400;
    }
    :host-context(.lowered) .mark {
      color: var(--error-strong);
    }
    :host-context(.raised) .mark {
      color: var(--success);
    }
  `,
})
export class ModifiedValue {
  readonly appModifiedValue = input.required<ChangedValue>();
  readonly modifierStyle = input<StatModifierStyle>('CHEVRON');
}
