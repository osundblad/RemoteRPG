import { Component, input } from '@angular/core';
import { DerivedSection, ValueAlign } from '../../../core/models';

/** A name and its value on the sheet; null for a value that could not be worked out, with the {@code error}. */
export interface NamedValue {
  name: string;
  value: string | null;
  error?: string | null;
}

/** What a list of derived values is called: theirs, of the section they are shown in. */
export function derivedLabel(section: DerivedSection): string {
  return section === 'none' ? 'Derived values' : `Derived values: ${section}`;
}

/**
 * Names and their values on the sheet, the campaign's attributes and derived values alike: one below the other at the
 * end of a section ({@code list}), side by side as in the Attributes section ({@code flow}), side by side each in a box
 * ({@code boxes}, the Attributes section's look), or one the layout places on its own ({@code single}), whose value is
 * where its {@link align} says. A value that could not be worked out shows - and why.
 */
@Component({
  selector: 'app-sheet-values',
  template: `
    @if (values().length) {
      <dl [class]="'values ' + arrange() + ' align-' + align()" [attr.aria-label]="label()">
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
    .values {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      margin: 0;
      font-size: var(--text-sm);
    }
    .values.list {
      margin-top: 0.2rem;
    }
    .values.flow,
    .values.boxes {
      flex-direction: row;
      flex-wrap: wrap;
      gap: var(--space-2xs) var(--space-md);
    }
    .values.boxes {
      gap: var(--space-xs);
    }
    /* More specific than the min-width of 0 below. */
    .values.boxes div {
      min-width: 4.2rem;
      padding: var(--space-2xs) var(--space-xs);
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    .boxes dt {
      font-size: var(--text-xs);
    }
    .values div {
      display: flex;
      gap: var(--space-xs);
      min-width: 0;
    }
    .align-right div {
      justify-content: space-between;
      gap: var(--space-sm);
    }
    .align-below div {
      flex-direction: column;
      align-items: center;
      gap: 0;
      text-align: center;
    }
    dt {
      color: var(--muted);
    }
    dd {
      margin: 0;
      min-width: 0;
      overflow-wrap: anywhere;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .align-right dd {
      text-align: right;
    }
    dd.failed {
      color: var(--muted);
      font-weight: 400;
      cursor: help;
    }
  `,
})
export class SheetValues {
  /** What the values are, for a screen reader. */
  readonly label = input.required<string>();
  readonly values = input.required<readonly NamedValue[]>();
  readonly arrange = input<'list' | 'flow' | 'boxes' | 'single'>('single');
  /** Where the values are beside their names. */
  readonly align = input<ValueAlign>('right');
}
