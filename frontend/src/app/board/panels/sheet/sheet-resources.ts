import { Component, input, output } from '@angular/core';
import { ResourceAmount } from '../../../core/models';
import {
  afterPip,
  amountText,
  highestFor,
  isOverMax,
  showsPips,
  TypedChange,
  typedChange,
} from '../../../core/resource-amounts';
import { Stepper } from '../../../ui/stepper';
import { valueOf } from '../../../ui/dom-events';

/** A change to one of the sheet's resources: to a value, or by an amount. */
export type ResourceChange = { amount: ResourceAmount } & TypedChange;

/**
 * How much of the campaign's resources the sheet has, a line each (or a bar, or inline, as its look says): pips when
 * the maximum is 10 or less, else how much of the maximum, in a field to type a value (7) or a change (-2, +3) in.
 * Unless read only, − and + change it by one and a click on a pip fills up to it (on the last filled, empties it). A
 * player's change stops at the maximum, the GM's at 999; holding more than the maximum is marked. A maximum whose
 * formula failed shows "?" with the problem.
 */
@Component({
  selector: 'app-sheet-resources',
  imports: [Stepper],
  template: `
    <ul
      class="plain-list resources"
      aria-label="Resources"
      [class.bars]="look() === 'bars'"
      [class.compact]="look() === 'compact'"
    >
      @for (amount of rows(); track amount.id) {
        <li [class.over]="isOverMax(amount)">
          <span class="name" [title]="amount.name">{{ amount.name }}</span>
          @if (amount.error) {
            <span class="problem" [title]="amount.error" aria-label="The maximum failed">?</span>
          }
          @if (look() !== 'bars' && showsPips(amount)) {
            <span
              class="pips"
              role="group"
              [attr.aria-label]="amount.name + ': ' + amount.current + ' of ' + amount.max"
            >
              @for (pip of pipsOf(amount); track $index) {
                @if (readOnly()) {
                  <span class="pip" [class.full]="$index < amount.current"></span>
                } @else {
                  <button
                    type="button"
                    class="pip"
                    [class.full]="$index < amount.current"
                    [attr.aria-label]="pipLabel(amount, $index)"
                    [title]="pipLabel(amount, $index)"
                    (click)="emit(amount, { value: afterPip(amount.current, $index) })"
                  ></button>
                }
              }
            </span>
          } @else {
            @if (look() === 'bars' && amount.max) {
              <span class="bar" aria-hidden="true">
                <span class="fill" [style.width.%]="fillOf(amount)"></span>
              </span>
            }
            @if (readOnly()) {
              <span class="amount" [attr.aria-label]="amount.name">{{ amountText(amount) }}</span>
            } @else {
              <app-stepper
                [value]="amount.current"
                [max]="highestFor(amount, isGm())"
                [less]="'Less ' + amount.name"
                [more]="'More ' + amount.name"
                (valueChange)="emit(amount, { add: $event - amount.current })"
              >
                <input
                  type="text"
                  class="typed"
                  inputmode="numeric"
                  [attr.aria-label]="amount.name + ': type 7, -2 or +3'"
                  title="Type how much (7), or a change (-2, +3), then Enter"
                  [value]="amount.current"
                  (keydown.enter)="typed(amount, $event)"
                  (change)="typed(amount, $event)"
                />
                @if (amount.max !== null) {
                  <span class="of">/{{ amount.max }}</span>
                }
              </app-stepper>
            }
          }
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: contents;
    }
    .resources {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      font-size: var(--text-sm);
    }
    /* In a narrow panel the pips or the number go below the name, at the right, when both don't fit on one line. */
    .resources li {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      align-items: center;
      gap: var(--space-2xs) var(--space-xs);
      min-height: 1.5rem;
    }
    /* Wrapped, not cut: names often differ only at the end (Death saves passed, Death saves failed). */
    .name {
      flex: 1 1 auto;
      min-width: 0;
      overflow-wrap: break-word;
    }
    .problem {
      color: var(--warning);
      cursor: help;
    }
    .pips {
      display: inline-flex;
      gap: 3px;
    }
    .pip {
      width: 0.8rem;
      height: 0.8rem;
      padding: 0;
      border: 1.5px solid var(--accent-text);
      border-radius: 50%;
      background: none;
    }
    button.pip {
      cursor: pointer;
    }
    .pip.full {
      background: var(--accent-text);
    }
    .typed {
      width: 2.6rem;
      padding: 0 var(--space-2xs);
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .of,
    .amount {
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .amount {
      color: inherit;
    }
    /* More than the maximum: given by the GM, or a maximum that went down. */
    .over .typed,
    .over .amount {
      color: var(--warning);
    }
    .bar {
      flex: 0 0 4rem;
      height: 0.45rem;
      border-radius: 999px;
      background: var(--surface-2, rgba(127, 127, 127, 0.25));
      overflow: hidden;
    }
    .fill {
      display: block;
      height: 100%;
      background: var(--accent-text);
    }
    .compact.resources {
      flex-direction: row;
      flex-wrap: wrap;
      column-gap: var(--space-md);
    }
    .compact .name {
      flex: none;
    }
  `,
})
export class SheetResources {
  readonly rows = input.required<readonly ResourceAmount[]>();
  /** How they look: a line each (null or rows), a bar each, or inline. */
  readonly look = input<string | null>(null);
  readonly readOnly = input(false);
  /** Whether the viewer is a GM, whose changes may go past the maximum. */
  readonly isGm = input(false);
  /** A change asked for; the owner saves it. */
  readonly changed = output<ResourceChange>();

  protected pipsOf(amount: ResourceAmount): null[] {
    return Array.from({ length: amount.max ?? 0 }, () => null);
  }

  protected pipLabel(amount: ResourceAmount, index: number): string {
    const after = afterPip(amount.current, index);
    return `${amount.name}: ${after} of ${amount.max}`;
  }

  protected fillOf(amount: ResourceAmount): number {
    return amount.max ? Math.min(100, (amount.current / amount.max) * 100) : 0;
  }

  protected typed(amount: ResourceAmount, event: Event): void {
    const field = event.target as HTMLInputElement;
    const change = typedChange(valueOf(event));
    // What was typed goes: the field shows what the sheet has, once the change comes back.
    field.value = String(amount.current);
    if (change && !('value' in change && change.value === amount.current)) {
      this.emit(amount, change);
    }
  }

  protected emit(amount: ResourceAmount, change: TypedChange): void {
    if ('add' in change && change.add === 0) {
      return;
    }
    this.changed.emit({ amount, ...change });
  }

  protected readonly showsPips = showsPips;
  protected readonly amountText = amountText;
  protected readonly isOverMax = isOverMax;
  protected readonly afterPip = afterPip;
  protected readonly highestFor = highestFor;
}
