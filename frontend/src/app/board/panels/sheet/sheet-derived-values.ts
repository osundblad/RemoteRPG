import { Component, input } from '@angular/core';
import { SheetValue } from '../../../core/models';

/** The campaign's derived values of a section of the sheet; one that could not be worked out shows - and why. */
@Component({
  selector: 'app-sheet-derived-values',
  template: `
    @if (values().length) {
      <dl
        class="derived-values"
        [attr.aria-label]="section() === 'none' ? 'Derived values' : 'Derived values: ' + section()"
      >
        @for (v of values(); track v.name) {
          <div>
            <dt>{{ v.name }}</dt>
            @if (v.value === null) {
              <dd class="failed" [title]="v.error ?? ''">–</dd>
            } @else {
              <dd>{{ v.value }}</dd>
            }
          </div>
        }
      </dl>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .derived-values {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      margin: 0.2rem 0 0;
      font-size: var(--text-sm);
    }
    .derived-values div {
      display: flex;
      justify-content: space-between;
      gap: var(--space-sm);
    }
    dt {
      color: var(--muted);
    }
    dd {
      margin: 0;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    dd.failed {
      color: var(--muted);
      font-weight: 400;
      cursor: help;
    }
  `,
})
export class SheetDerivedValues {
  readonly section = input.required<string>();
  readonly values = input.required<readonly SheetValue[]>();
}
