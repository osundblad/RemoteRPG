import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { HitRollChoice } from '../../../core/hit-roll-choice';
import { HitLocationTable, HpLook } from '../../../core/models';
import { Icon } from '../../../ui/icon';
import { SegmentedControl, SegmentOption } from '../../../ui/segmented-control';
import { HP_LIST_STYLES } from './sheet-styles';
import { valueOf } from '../../../ui/dom-events';

/** Changed current HP is saved once it has not been changed for this long. */
export const HP_SAVE_DELAY_MS = 10_000;

/**
 * About how wide a character of a hit roll's name is in the switch between the rolls, and what a segment and the
 * switch take besides, in pixels: enough to tell whether the switch fits the sheet's width.
 */
const ROLL_NAME_CHAR_PX = 7.5;
const ROLL_SEGMENT_PX = 18;
const ROLL_SWITCH_PX = 8;

/** A line of hit points: Total HP ({@code locationId} null) or a hit location, with its armor points (null: none). */
export interface HpRow {
  key: string;
  name: string;
  locationId: string | null;
  current: number;
  max: number;
  ap: number | null;
  apTitle: string;
  /**
   * The rolls of each of the table's hit rolls that hit the location, e.g. "1-3" ("" where a roll never hits it); none
   * for Total HP.
   */
  rolls: string[];
  /** The rolls of every hit roll by name, e.g. "Melee 1-3, Ranged 1-2", when the table has several; else "". */
  rollsTitle: string;
  /** Changed here and not saved yet. */
  unsaved: boolean;
}

/**
 * The sheet's current hit points: Total HP and the hit locations, with their armor points. Unless read only the
 * current HP can be typed in and everything healed at once; changes not saved yet are marked. A table rolled for in
 * several ways (melee, ranged, ...) has them to pick from above the first location, as in the hit point figure and
 * shared with it, when the sheet is wide enough; otherwise the rolls of the first show, and those of every roll on
 * hover.
 */
@Component({
  selector: 'app-sheet-hit-points',
  imports: [Icon, NgTemplateOutlet, SegmentedControl],
  template: `
    <ul
      #list
      class="plain-list hp"
      aria-label="Hit points"
      [class.bars]="look() === 'bars'"
      [class.compact]="look() === 'compact'"
      [class.boxes]="look() === 'boxes'"
      [style.--rolls-chars]="rollsChars()"
    >
      @for (row of rows(); track row.key) {
        @if (row.key === firstLocationKey() && !sideBySide()) {
          @if (switchFits()) {
            <li class="hp-rolls">
              <app-segmented-control
                label="Hit roll"
                [options]="rollOptions()"
                [value]="shownRoll()"
                (picked)="pickRoll($event)"
              />
            </li>
          }
          <li class="caps-label hp-columns">
            <span class="spacer-col">
              @if (!hasTotalRow() && locationRowsHaveAp()) {
                <ng-container *ngTemplateOutlet="healAllButton" />
              }
            </span>
            @if (hasRolls()) {
              <span class="rolls-col" aria-hidden="true"></span>
            }
            <span class="hp-col current" aria-hidden="true">HP</span>
            @if (locationRowsHaveAp()) {
              <span class="ap-col" aria-hidden="true">AP</span>
            } @else if (!hasTotalRow()) {
              <ng-container *ngTemplateOutlet="healAllButton" />
            } @else {
              <span class="ap-col" aria-hidden="true"></span>
            }
          </li>
        }
        <li
          [class.hurt]="row.current < row.max"
          [class.down]="row.current <= 0"
          [class.unsaved]="row.unsaved"
        >
          <span
            class="name"
            [attr.title]="row.rollsTitle ? row.name + ': hit on ' + row.rollsTitle : null"
            >{{ row.name }}</span
          >
          @if (look() === 'bars') {
            <span class="bar" aria-hidden="true"
              ><span class="fill" [style.width.%]="filledOf(row)"></span
            ></span>
          }
          @if (hasRolls() && !sideBySide()) {
            <span class="rolls" [attr.title]="rollsTitleOf(row)">
              @if (rollsOf(row); as rolls) {
                <span class="sr-only">hit on </span>{{ rolls }}
              }
            </span>
          }
          @if (readOnly()) {
            <span class="current-hp" [attr.aria-label]="'Current HP of ' + row.name">{{
              row.current
            }}</span>
          } @else {
            <input
              type="number"
              [min]="minHp()"
              [max]="row.max"
              [attr.aria-label]="'Current HP of ' + row.name"
              [value]="row.current"
              (input)="edited.emit({ row, text: valueOf($event) })"
            />
          }
          <span class="max">/ {{ row.max }}</span>
          @if (row.ap !== null && look() !== 'compact') {
            <span
              class="ap"
              [title]="row.apTitle"
              [attr.aria-label]="row.ap + ' armor points at ' + row.name"
              >{{ row.ap }}</span
            >
          } @else if (row.locationId !== null && !sideBySide()) {
            <span class="ap-gap" aria-hidden="true"></span>
          }
          @if (row.locationId === null) {
            <ng-container *ngTemplateOutlet="healAllButton" />
          }
        </li>
      }
    </ul>
    <ng-template #healAllButton>
      <span class="heal-col">
        @if (!readOnly() && canHeal()) {
          <button
            type="button"
            class="heal"
            aria-label="Heal"
            title="Heal: Total HP and every hit location back to max"
            [disabled]="allHealed()"
            (click)="healAll.emit()"
          >
            <app-icon name="heal" [size]="16" />
          </button>
        }
      </span>
    </ng-template>
    @if (unsaved()) {
      <p class="unsaved-note" role="status">
        Unsaved: saved {{ saveDelaySeconds }} s after the last change.
        <button type="button" class="link" (click)="saveNow.emit()">Save now</button>
      </p>
    }
  `,
  styles: [
    HP_LIST_STYLES,
    `
      :host {
        display: contents;
      }
      .hp .current-hp {
        text-align: right;
      }
      .hp .max {
        width: 2.6rem;
        flex-shrink: 0;
        color: var(--muted);
      }
      /* A pale red, lighter than the strong red of a row that is down (as for wounds in the token list). */
      .hp .hurt .name {
        color: var(--hurt);
      }
      .hp .down .name {
        color: var(--error-strong);
        font-weight: 600;
      }
      .hp .unsaved input {
        outline: 1px dashed var(--accent);
      }
      /* Wide enough for the longest rolls, e.g. "51-100" of a d100 table; the header cell is in the rows' font size
         so that its ch is the same. */
      .hp .rolls,
      .hp-columns .rolls-col {
        width: max(2.6rem, calc(var(--rolls-chars) * 1ch + 0.4rem));
        flex-shrink: 0;
        font-size: var(--text-sm);
        text-align: center;
      }
      .hp .rolls {
        color: var(--muted);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .hp .ap-gap {
        width: 3rem;
        flex-shrink: 0;
      }
      .hp-rolls app-segmented-control {
        flex: 1;
        min-width: 0;
      }
      .hp .ap {
        width: 3rem;
        flex-shrink: 0;
        color: var(--accent-text);
        font-size: var(--text-sm);
        text-align: center;
        white-space: nowrap;
      }
      .hp-columns .hp-col.current {
        width: calc(3.6rem + 0.3rem + 2.6rem);
      }
      .heal-col {
        display: inline-flex;
        justify-content: center;
        width: 3rem;
        flex-shrink: 0;
      }
      .heal {
        display: inline-flex;
        padding: var(--space-2xs);
        border: none;
        background: none;
        color: var(--success);
        cursor: pointer;
      }
      .heal:disabled {
        color: var(--muted);
        opacity: 0.5;
        cursor: default;
      }
      /* Bars: a bar between the name and the HP, as full as the current HP is of the max. */
      .bars .name {
        flex: 0 1 6rem;
      }
      .bar {
        flex: 1;
        min-width: 2rem;
        height: 0.45rem;
        overflow: hidden;
        border-radius: 999px;
        background: var(--panel-sunken);
      }
      .fill {
        display: block;
        height: 100%;
        background: var(--success);
      }
      .hurt .fill {
        background: var(--hurt);
      }
      /* Compact and boxes: side by side, without the columns' headings and the rolls. */
      .hp.compact,
      .hp.boxes {
        flex-direction: row;
        flex-wrap: wrap;
        gap: var(--space-2xs) var(--space-md);
      }
      .compact .name {
        flex: none;
      }
      /* As wide as the HP, the max, the AP and Heal take: the name's whole line would make it as wide as all of them. */
      .boxes li {
        width: 10.5rem;
        flex-wrap: wrap;
        justify-content: center;
        padding: var(--space-2xs) var(--space-xs);
        border: 1px solid var(--border);
        border-radius: var(--radius);
      }
      .boxes .name {
        flex: 0 0 100%;
        color: var(--muted);
        font-size: var(--text-xs);
        text-align: center;
      }
      /* Compact and boxes: the HP as wide as it is; Heal only takes room when it is there. */
      .compact .current-hp,
      .compact .max,
      .boxes .current-hp,
      .boxes .max {
        width: auto;
      }
      .boxes .heal-col:empty {
        display: none;
      }
      .boxes .ap::before {
        content: 'AP ';
      }
      .unsaved-note {
        margin: 0;
        color: var(--muted);
        font-size: var(--text-sm);
      }
    `,
  ],
})
export class SheetHitPoints {
  protected readonly saveDelaySeconds = HP_SAVE_DELAY_MS / 1000;
  readonly rows = input.required<readonly HpRow[]>();
  /** How the rows look; null for a table, with the AP and hit roll columns. */
  readonly look = input<HpLook | null>(null);
  readonly readOnly = input(false);
  /** Shows Heal; a hit point row placed on its own in a sheet layout leaves it to the Hit points section. */
  readonly canHeal = input(true);
  readonly minHp = input.required<number>();
  /** The hit location table of the rows, whose hit rolls may be picked from; null without hit locations. */
  readonly table = input<Pick<HitLocationTable, 'id' | 'rolls'> | null>(null);
  /** Whether there are changes not saved yet. */
  readonly unsaved = input(false);
  /** A current HP was typed in (maybe not a whole number yet). */
  readonly edited = output<{ row: HpRow; text: string }>();
  readonly healAll = output<void>();
  readonly saveNow = output<void>();

  /** The row the HP and AP column headers go above: the first hit location, below Total HP. */
  protected readonly firstLocationKey = computed(
    () => this.rows().find((r) => r.locationId !== null)?.key ?? null,
  );
  protected readonly locationRowsHaveAp = computed(() =>
    this.rows().some((r) => r.locationId !== null && r.ap !== null),
  );
  /** Whether a row has rolls of a hit roll, so the rolls column is shown. */
  protected readonly hasRolls = computed(() =>
    this.rows().some((r) => r.rolls.some((rolls) => rolls !== '')),
  );
  /** The length of the longest rolls of any hit roll, which the rolls column is made wide enough for. */
  protected readonly rollsChars = computed(() =>
    Math.max(0, ...this.rows().flatMap((r) => r.rolls.map((rolls) => rolls.length))),
  );

  private readonly rollChoice = inject(HitRollChoice);
  private readonly list = viewChild.required<ElementRef<HTMLUListElement>>('list');
  /** The list's width in pixels, as measured; 0 before it is. */
  private readonly width = signal(0);
  /** The table's hit rolls to pick from, when it has several and some location shows its rolls; else none. */
  protected readonly rollOptions = computed<SegmentOption<number>[]>(() => {
    const rolls = this.table()?.rolls ?? [];
    if (rolls.length < 2 || !this.hasRolls()) {
      return [];
    }
    return rolls.map((r, i) => ({
      value: i,
      label: r.name,
      text: r.name,
      title: `Show the rolls of ${r.name}`,
    }));
  });
  /** Whether the switch between the hit rolls fits the list's width: its segments are as wide as the longest name. */
  protected readonly switchFits = computed(() => {
    const rolls = this.table()?.rolls ?? [];
    if (!this.rollOptions().length) {
      return false;
    }
    const longest = Math.max(...rolls.map((r) => r.name.length));
    const needed = rolls.length * (longest * ROLL_NAME_CHAR_PX + ROLL_SEGMENT_PX) + ROLL_SWITCH_PX;
    return this.width() >= needed;
  });
  /** The hit roll whose rolls show: the one picked when the switch shows, else the first. */
  protected readonly shownRoll = computed(() => {
    const table = this.table();
    return table && this.switchFits()
      ? Math.min(this.rollChoice.indexOf(table), table.rolls.length - 1)
      : 0;
  });
  /** Whether the rows go side by side (compact, boxes), without the columns' headings and the rolls. */
  protected readonly sideBySide = computed(
    () => this.look() === 'compact' || this.look() === 'boxes',
  );
  protected readonly hasTotalRow = computed(() => this.rows().some((r) => r.locationId === null));
  /** Whether every row is at its max HP, counting changes not saved yet: nothing to heal. */
  protected readonly allHealed = computed(() => this.rows().every((r) => r.current >= r.max));

  protected readonly valueOf = valueOf;

  constructor() {
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const list = this.list().nativeElement;
      const measure = () => this.width.set(list.clientWidth);
      measure();
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      const observer = new ResizeObserver(measure);
      observer.observe(list);
      destroyed.onDestroy(() => observer.disconnect());
    });
  }

  /** How full the row's bar is, in percent: its current HP of its max. */
  protected filledOf(row: HpRow): number {
    return row.max > 0 ? Math.max(0, Math.min(100, (row.current / row.max) * 100)) : 0;
  }

  /** The rolls of the hit roll shown that hit the row's location; "" for none. */
  protected rollsOf(row: HpRow): string {
    return row.rolls[this.shownRoll()] ?? '';
  }

  /** "Hit on" the rolls of every hit roll, when the table has several, else those shown; null when there are none. */
  protected rollsTitleOf(row: HpRow): string | null {
    const rolls = row.rollsTitle || this.rollsOf(row);
    return rolls ? `Hit on ${rolls}` : null;
  }

  /** Picks another of the table's hit rolls, here and in every figure and sheet of the table. */
  protected pickRoll(index: number): void {
    const table = this.table();
    if (table) {
      this.rollChoice.pick(table, index);
    }
  }
}
