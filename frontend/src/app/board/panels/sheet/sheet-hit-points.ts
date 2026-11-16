import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { Icon } from '../../../ui/icon';
import { HP_LIST_STYLES } from './sheet-styles';

/** A line of hit points: Total HP ({@code locationId} null) or a hit location, with its armor points (null: none). */
export interface HpRow {
  key: string;
  name: string;
  locationId: string | null;
  current: number;
  max: number;
  ap: number | null;
  apTitle: string;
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
    <ul class="hp" aria-label="Hit points">
      @for (row of rows(); track row.key) {
        @if (row.key === firstLocationKey()) {
          <li class="hp-columns">
            <span class="spacer-col">
              @if (!hasTotalRow() && locationRowsHaveAp()) {
                <ng-container *ngTemplateOutlet="healAllButton" />
              }
            </span>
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
        @if (!readOnly()) {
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
        Unsaved: saved 10 s after the last change.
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
      .hp .hurt .name {
        color: #ffb3a7;
      }
      .hp .down .name {
        color: var(--error-strong);
        font-weight: 600;
      }
      .hp .unsaved input {
        outline: 1px dashed var(--accent);
      }
      .hp .ap-gap {
        width: 3rem;
        flex-shrink: 0;
      }
      .hp .ap {
        width: 3rem;
        flex-shrink: 0;
        color: #9ab8ff;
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
      .link {
        padding: 0;
        border: none;
        background: none;
        color: var(--accent);
        text-decoration: underline;
        cursor: pointer;
      }
    `,
  ],
})
export class SheetHitPoints {
  readonly rows = input.required<readonly HpRow[]>();
  readonly readOnly = input(false);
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
  protected readonly hasTotalRow = computed(() => this.rows().some((r) => r.locationId === null));
  /** Whether every row is at its max HP, counting changes not saved yet: nothing to heal. */
  protected readonly allHealed = computed(() => this.rows().every((r) => r.current >= r.max));

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
