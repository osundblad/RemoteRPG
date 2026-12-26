import { CHOICE_HINT, RollChoiceAsked } from '../../difficulty-ring';
import { Component, input, output } from '@angular/core';
import { StatModifierStyle, StatsLook } from '../../../core/models';
import { ClickOnce } from '../../../ui/click-once';
import { Stepper } from '../../../ui/stepper';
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
 * The sheet's stats, each in a box, or as its part's {@code look} has them: in {@code rows} (its name and value a line)
 * or {@code compact} (abbreviation and value inline). Unless read only, − and + by an abbreviation lower or raise the stat temporarily (from 0 to the
 * highest value), and clicking a temporarily changed value takes the change away.
 */
@Component({
  selector: 'app-sheet-stats',
  imports: [ClickOnce, ModifiedValue, Stepper],
  template: `
    <dl
      class="stats"
      aria-label="Stats"
      [class.rows]="look() === 'rows'"
      [class.compact]="look() === 'compact'"
    >
      @for (row of rows(); track row.abbreviation) {
        <div [title]="row.title" [class.lowered]="row.change < 0" [class.raised]="row.change > 0">
          <dt>
            @if (readOnly()) {
              <span class="abbreviation">{{
                look() === 'rows' ? row.name : row.abbreviation
              }}</span>
            } @else {
              <app-stepper
                [value]="row.temporary"
                [max]="maxValue()"
                [less]="'Lower ' + row.name + ' temporarily'"
                [more]="'Raise ' + row.name + ' temporarily'"
                (valueChange)="stepped.emit({ statId: row.statId, step: $event - row.temporary })"
              >
                @if (rolls()) {
                  <button
                    type="button"
                    class="roll abbreviation"
                    appClickOnce
                    [title]="'Roll ' + row.name + ' (' + row.value + ')' + (chooses() ? hint : '')"
                    (click)="
                      $event.shiftKey
                        ? chose.emit({ name: row.statId, event: $event })
                        : rolled.emit(row.statId)
                    "
                    (contextmenu)="chose.emit({ name: row.statId, event: $event })"
                  >
                    {{ look() === 'rows' ? row.name : row.abbreviation }}
                  </button>
                } @else {
                  <span class="abbreviation">{{
                    look() === 'rows' ? row.name : row.abbreviation
                  }}</span>
                }
              </app-stepper>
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
      /* The − and + show while the pointer is over the stat (or one has the keyboard focus). */
      .stats div {
        --stepper-buttons-opacity: 0;
      }
      .stats div:hover {
        --stepper-buttons-opacity: 1;
      }
      @media (hover: none) {
        .stats div {
          --stepper-buttons-opacity: 1;
        }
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
      /* Rows: a stat's name and its value a line, as the skills are. */
      .stats.rows {
        grid-template-columns: var(--block-columns, minmax(0, 1fr));
        gap: var(--space-2xs) var(--space-md);
        font-size: var(--text-sm);
      }
      .stats.rows div,
      .stats.compact div {
        flex-direction: row;
        justify-content: space-between;
        padding: 0;
        border: none;
      }
      .stats.rows dt {
        color: inherit;
        font-size: inherit;
      }
      /* Compact: abbreviation and value inline, as many on a line as fit, for a narrow panel. */
      .stats.compact {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2xs) var(--space-md);
      }
      .stats.compact div {
        align-items: baseline;
        gap: var(--space-xs);
      }
    `,
  ],
})
export class SheetStats {
  readonly rows = input.required<readonly StatRow[]>();
  readonly readOnly = input(false);
  readonly maxValue = input.required<number>();
  readonly modifierStyle = input<StatModifierStyle>('CHEVRON');
  /** How the stats look; null: each in a box. */
  readonly look = input<StatsLook | null>(null);
  /** − or + was pressed by a stat: the change to its temporary modifier. */
  readonly stepped = output<{ statId: string; step: number }>();
  /** A temporarily changed value was clicked: take the change away. */
  readonly modifierReset = output<string>();
  /** Whether a click on a stat's name rolls a test of it (not where the sheet is only shown). */
  readonly rolls = input(false);
  /** A stat's name was clicked to roll it: its id. */
  readonly rolled = output<string>();
  /** Whether the campaign offers a choice of how hard to roll, which the tooltips then mention. */
  readonly chooses = input(false);
  /** A stat's name was right-clicked (or Shift+clicked) to choose how hard to roll it: its id. */
  readonly chose = output<RollChoiceAsked>();
  protected readonly hint = CHOICE_HINT;
}
