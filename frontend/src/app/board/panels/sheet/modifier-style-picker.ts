import { Component, input, model } from '@angular/core';
import { StatModifierStyle } from '../../../core/models';
import { ChangedValue, ModifiedValue } from './modified-value';

/** The ways a changed value can be shown, with what each does. */
export const MODIFIER_STYLES: readonly { style: StatModifierStyle; title: string }[] = [
  { style: 'DELTA', title: 'The changed value, then the change' },
  { style: 'STRUCK', title: 'The value struck through, then the changed one' },
  { style: 'CHEVRON', title: 'The value, a chevron down or up, then the changed one' },
];

/** Gives each picker's radio buttons a name of their own, so two pickers on a page are two choices. */
let pickers = 0;

/**
 * A choice of how a changed stat or skill value is shown (12 (−4), struck through, or with a chevron), each shown as a
 * sample drawn as the sheet draws it. What is put inside follows the label (an info tip).
 */
@Component({
  selector: 'app-modifier-style-picker',
  imports: [ModifiedValue],
  template: `
    <fieldset>
      <legend>{{ label() }} <ng-content /></legend>
      <span class="options lowered">
        @for (option of options; track option.style) {
          <label [title]="option.title">
            <input
              type="radio"
              [name]="name"
              [value]="option.style"
              [attr.aria-label]="option.title"
              [checked]="value() === option.style"
              (change)="value.set(option.style)"
            />
            <span
              class="sample"
              aria-hidden="true"
              [appModifiedValue]="sample"
              [modifierStyle]="option.style"
            ></span>
          </label>
        }
      </span>
    </fieldset>
  `,
  styles: `
    /* The choices without the box of a fieldset. */
    fieldset {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs) var(--space-md);
      margin: 0;
      padding: 0;
      border: none;
      min-width: 0;
    }
    /* The label on its line, the samples under it. */
    legend {
      float: left;
      width: 100%;
      padding: 0;
      text-align: left;
    }
    .options {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs) var(--space-md);
    }
    label {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .sample {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class ModifierStylePicker {
  /** The way chosen. */
  readonly value = model.required<StatModifierStyle>();
  /** What the choice is called, before the samples. */
  readonly label = input('Changed values shown as');

  protected readonly options = MODIFIER_STYLES;
  protected readonly name = `modifier-style-${++pickers}`;
  /** A stat of 16 lowered to 12, as the samples show it. */
  protected readonly sample: ChangedValue = { base: 16, value: 12, change: -4 };
}
