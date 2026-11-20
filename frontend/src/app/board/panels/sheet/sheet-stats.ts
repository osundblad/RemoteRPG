import { Component, input, output } from '@angular/core';
import { StatModifierStyle } from '../../../core/models';
import { ChangedValue, ModifiedValue } from './modified-value';
import { STATS_GRID_STYLES } from './sheet-styles';

/** A stat as the sheet shows it: {@code temporary} is the value with its temporary modifier, before gear. */
export interface StatRow extends ChangedValue {
  statId: string;
  name: string;
  abbreviation: string;
  modifier: number;
  temporary: number;
  title: string;
}

/**
 * The sheet's stats. Unless read only, - and + by an abbreviation lower or raise the stat temporarily, and clicking a
 * temporarily changed value takes the change away.
 */
@Component({
  selector: 'app-sheet-stats',
  imports: [ModifiedValue],
  template: `
    <dl class="stats" aria-label="Stats">
      @for (row of rows(); track row.abbreviation) {
        <div [title]="row.title" [class.lowered]="row.change < 0" [class.raised]="row.change > 0">
          <dt>
            @if (readOnly()) {
              <span class="abbreviation">{{ row.abbreviation }}</span>
            } @else {
              <button
                type="button"
                class="step"
                [attr.aria-label]="'Lower ' + row.name"
                [title]="'Lower ' + row.name + ' temporarily'"
                [disabled]="row.temporary <= 0"
                (click)="stepped.emit({ statId: row.statId, step: -1 })"
              >
                -</button
              ><span class="abbreviation">{{ row.abbreviation }}</span
              ><button
                type="button"
                class="step"
                [attr.aria-label]="'Raise ' + row.name"
                [title]="'Raise ' + row.name + ' temporarily'"
                [disabled]="row.temporary >= maxValue()"
                (click)="stepped.emit({ statId: row.statId, step: 1 })"
              >
                +
              </button>
            }
          </dt>
          <dd [attr.aria-label]="row.title">
            @if (row.modifier && !readOnly()) {
              <button
                type="button"
                class="modified"
                [title]="row.title + ', click to reset'"
                [appModifiedValue]="row"
                [modifierStyle]="modifierStyle()"
                (click)="modifierReset.emit(row.statId)"
              ></button>
            } @else if (row.change) {
              <span
                class="modified"
                [appModifiedValue]="row"
                [modifierStyle]="modifierStyle()"
              ></span>
            } @else {
              {{ row.value }}
            }
          </dd>
        </div>
      }
    </dl>
  `,
  styles: [
    STATS_GRID_STYLES,
    `
      .stats div {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: var(--space-2xs);
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-sm);
      }
      .stats dt {
        display: flex;
        align-items: center;
        gap: var(--space-xs);
        color: var(--muted);
        font-size: var(--text-xs);
      }
      .step {
        padding: 0 var(--space-xs);
        border: none;
        background: none;
        color: var(--accent-text);
        font-size: var(--text-sm);
        font-weight: 700;
        line-height: 1;
        cursor: pointer;
        opacity: 0;
      }
      .stats div:hover .step:not(:disabled),
      .step:focus-visible {
        opacity: 1;
      }
      @media (hover: none) {
        .step:not(:disabled) {
          opacity: 1;
        }
      }
      .step:disabled {
        cursor: default;
      }
      .stats dd {
        margin: 0;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      button.modified {
        cursor: pointer;
      }
    `,
  ],
})
export class SheetStats {
  readonly rows = input.required<readonly StatRow[]>();
  readonly readOnly = input(false);
  readonly maxValue = input.required<number>();
  readonly modifierStyle = input<StatModifierStyle>('CHEVRON');
  /** - or + was pressed by a stat. */
  readonly stepped = output<{ statId: string; step: number }>();
  /** A temporarily changed value was clicked: take the change away. */
  readonly modifierReset = output<string>();
}
