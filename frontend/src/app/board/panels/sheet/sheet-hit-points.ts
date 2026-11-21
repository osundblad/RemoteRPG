import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { Icon } from '../../../ui/icon';
import { HP_LIST_STYLES } from './sheet-styles';
import { valueOf } from '../../../ui/dom-events';

/** Changed current HP is saved once it has not been changed for this long. */
export const HP_SAVE_DELAY_MS = 10_000;

/** A line of hit points: Total HP ({@code locationId} null) or a hit location, with its armor points (null: none). */
export interface HpRow {
  key: string;
  name: string;
  locationId: string | null;
  current: number;
  max: number;
  ap: number | null;
  apTitle: string;
  /** The rolls of the hit die that hit the location, e.g. "1-3"; empty for Total HP. */
  rolls: string;
  /** Changed here and not saved yet. */
  unsaved: boolean;
}

/**
 * The sheet's current hit points: Total HP and the hit locations, with their armor points. Unless read only the
 * current HP can be typed in and everything healed at once; changes not saved yet are marked.
 */
@Component({
  selector: 'app-sheet-hit-points',
  imports: [Icon, NgTemplateOutlet],
  template: `
    <ul class="hp" aria-label="Hit points" [style.--rolls-chars]="rollsChars()">
      @for (row of rows(); track row.key) {
        @if (row.key === firstLocationKey()) {
          <li class="hp-columns">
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
          <span class="name">{{ row.name }}</span>
          @if (hasRolls()) {
            <span class="rolls" [attr.title]="row.rolls ? 'Hit on ' + row.rolls : null">
              @if (row.rolls) {
                <span class="sr-only">hit on </span>{{ row.rolls }}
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
          @if (row.ap !== null) {
            <span
              class="ap"
              [title]="row.apTitle"
              [attr.aria-label]="row.ap + ' armor points at ' + row.name"
              >{{ row.ap }}</span
            >
          } @else if (row.locationId !== null) {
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
  readonly readOnly = input(false);
  /** Shows Heal; a hit point row placed on its own in a sheet layout leaves it to the Hit points section. */
  readonly canHeal = input(true);
  readonly minHp = input.required<number>();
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
  /** Whether a row has rolls of the hit die, so the rolls column is shown. */
  protected readonly hasRolls = computed(() => this.rows().some((r) => r.rolls !== ''));
  /** The length of the longest rolls, which the rolls column is made wide enough for. */
  protected readonly rollsChars = computed(() =>
    Math.max(0, ...this.rows().map((r) => r.rolls.length)),
  );
  protected readonly hasTotalRow = computed(() => this.rows().some((r) => r.locationId === null));
  /** Whether every row is at its max HP, counting changes not saved yet: nothing to heal. */
  protected readonly allHealed = computed(() => this.rows().every((r) => r.current >= r.max));

  protected readonly valueOf = valueOf;
}
