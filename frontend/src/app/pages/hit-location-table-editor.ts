import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { DEFAULT_ROLL_NAME } from '../core/hit-tables';
import { HitLocation, HitLocationBox, HitLocationTable, HitRoll, RollRange } from '../core/models';
import { MAX_HIT_ROLLS } from '../core/rules-limits';
import { valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { moveItem, ReorderHandle, ReorderRow, RowReorder } from '../ui/row-reorder';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { HitFigureLayout } from './hit-figure-layout';
import {
  hitTableProblem,
  inRange,
  MAX_DIE,
  MAX_HIT_LOCATION_NAME,
  MAX_HIT_LOCATIONS,
  MIN_DIE,
  uncoveredRolls,
} from '../core/hit-table-checks';

/** What the figure's hint says where no campaign is at hand, as in a table project. */
const LIBRARY_FIGURE_HINT =
  'Place the locations to form a body, and Total HP anywhere beside it (a campaign that does not track Total HP ' +
  'leaves it out). Place Roll too for a button that rolls a hit location.';

/**
 * Edits one hit location table: its name, the ways its locations are rolled for (one, on a die, or several, melee,
 * ranged, ..., each named and on a die of its own, picked one at a time), its locations, each hit by a range of each
 * roll (or never by it), and the figure they form. It keeps no draft of its own: it shows {@code table} and hands each
 * change back, for the campaign's table dialog and a table project's page alike. Read-only, it lists the table and
 * shows its figure, for the viewers of a public project.
 */
@Component({
  selector: 'app-hit-location-table-editor',
  imports: [ReorderRow, ReorderHandle, Icon, HitFigureLayout, SegmentedControl],
  template: `
    @if (readOnly()) {
      <table class="read-only">
        <thead>
          <tr>
            <th scope="col" class="number">#</th>
            <th scope="col">{{ current().name }}</th>
            @for (roll of current().rolls; track $index) {
              <th scope="col" class="range">
                @if (current().rolls.length > 1) {
                  {{ roll.name }}
                }
                D{{ roll.die }}
              </th>
            }
          </tr>
        </thead>
        <tbody>
          @for (location of current().locations; track $index) {
            <tr>
              <td class="number">{{ location.number ?? $index + 1 }}</td>
              <td>{{ location.name }}</td>
              @for (roll of current().rolls; track $index; let r = $index) {
                <td class="range">{{ rangeText(location.rolls[r]) }}</td>
              }
            </tr>
          } @empty {
            <tr>
              <td class="empty" [attr.colspan]="2 + current().rolls.length">No hit locations.</td>
            </tr>
          }
        </tbody>
      </table>
      @if (current().locations.length) {
        <h4 class="figure-title">Figure</h4>
        <app-hit-figure-layout
          [locations]="current().locations"
          [total]="totalHpUsed()"
          [totalBox]="current().totalBox ?? null"
          [rollBox]="current().rollBox ?? null"
          [readOnly]="true"
        />
      }
    } @else {
      <div class="row head">
        <input
          #tableName
          class="name-col"
          type="text"
          aria-label="Table name"
          placeholder="Name"
          [maxLength]="maxName"
          [value]="current().name"
          (input)="change({ name: valueOf($event) })"
        />
        @if (current().rolls.length === 1) {
          <label class="roll-col die">
            D
            <input
              type="number"
              aria-label="Hit location die"
              [min]="minDie"
              [max]="maxDie"
              [value]="roll().die"
              (input)="changeRoll({ die: numberOf($event) })"
            />
          </label>
        } @else {
          <span class="roll-col"></span>
        }
        <span class="remove-space"></span>
      </div>
      @if (current().rolls.length > 1) {
        <div class="head hit-rolls">
          <app-segmented-control
            label="Hit rolls"
            [options]="rollOptions()"
            [value]="rollIndex()"
            (picked)="picked.set($event)"
          />
          <div class="row">
            <input
              #rollName
              class="name-col"
              type="text"
              aria-label="Hit roll name"
              placeholder="Roll name"
              [maxLength]="maxName"
              [value]="roll().name"
              (input)="changeRoll({ name: valueOf($event) })"
            />
            <label class="roll-col die">
              D
              <input
                type="number"
                [attr.aria-label]="'Die of ' + (roll().name.trim() || 'the roll')"
                [min]="minDie"
                [max]="maxDie"
                [value]="roll().die"
                (input)="changeRoll({ die: numberOf($event) })"
              />
            </label>
            <button
              type="button"
              class="trash"
              [attr.aria-label]="'Remove the roll ' + (roll().name.trim() || rollIndex() + 1)"
              title="Remove this roll and the rolls of it that hit each location"
              (click)="removeRoll()"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          </div>
        </div>
      }
      <ul class="plain-list locations">
        @for (location of current().locations; track $index; let i = $index) {
          <li
            class="row"
            [appReorderRow]="reorder"
            [reorderIndex]="i"
            [reorderCount]="current().locations.length"
          >
            <app-reorder-handle [label]="'Move ' + (location.name.trim() || 'location')" />
            <input
              #name
              class="name-col"
              type="text"
              aria-label="Hit location name"
              placeholder="Name"
              [maxLength]="maxName"
              [value]="location.name"
              (input)="update(i, { name: valueOf($event) })"
            />
            <span class="roll-col rolls">
              <input
                type="number"
                min="1"
                [max]="roll().die"
                [attr.aria-label]="'Lowest roll of ' + (location.name.trim() || 'the location')"
                [value]="location.rolls[rollIndex()]?.from ?? ''"
                (input)="setRange(i, 'from', numberOf($event))"
              />
              <span aria-hidden="true">-</span>
              <input
                type="number"
                min="1"
                [max]="roll().die"
                [attr.aria-label]="'Highest roll of ' + (location.name.trim() || 'the location')"
                [value]="location.rolls[rollIndex()]?.to ?? ''"
                (input)="setRange(i, 'to', numberOf($event))"
              />
            </span>
            <button
              type="button"
              class="trash"
              [attr.aria-label]="'Remove ' + (location.name.trim() || 'location')"
              title="Remove from the list"
              (click)="remove(i)"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          </li>
        } @empty {
          <li class="empty">No hit locations.</li>
        }
      </ul>
      <div class="add-location">
        <button
          type="button"
          [disabled]="current().locations.length >= maxLocations"
          (click)="add()"
        >
          Add location
        </button>
        <button
          type="button"
          [disabled]="current().rolls.length >= maxRolls"
          title="Add another way to roll for a hit location (ranged, say), with a die and rolls per location of its own"
          (click)="addRoll()"
        >
          Add roll
        </button>
      </div>
      @if (!problem() && gapHint(); as hint) {
        <p class="hint" role="status">{{ hint }}</p>
      }
      @if (current().locations.length) {
        <h4 class="figure-title">Figure</h4>
        <p class="hint">{{ figureHint() || libraryFigureHint }}</p>
        <app-hit-figure-layout
          [locations]="current().locations"
          [total]="totalHpUsed()"
          [totalBox]="current().totalBox ?? null"
          [rollBox]="current().rollBox ?? null"
          (boxesChange)="setBoxes($event)"
          (totalBoxChange)="change({ totalBox: $event })"
          (rollBoxChange)="change({ rollBox: $event })"
        />
      }
      @if (problem(); as text) {
        <p class="problem" role="status">{{ text }}</p>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .head {
      margin-bottom: 0.6rem;
      /* Past the reorder handle of the rows below. */
      padding-left: calc(16px + 2 * var(--space-xs) + 2px + var(--space-sm));
    }
    /* The rolls to pick from, and the name and die of the one picked. */
    .hit-rolls {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .die {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-xs);
      font-weight: 600;
    }
    .die input {
      width: 4rem;
      font-weight: normal;
    }
    .name-col {
      flex: 1;
      min-width: 0;
    }
    .roll-col {
      width: 9rem;
      flex-shrink: 0;
    }
    input[type='number'] {
      padding-inline: var(--space-sm);
    }
    .rolls {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .rolls input {
      width: 4rem;
    }
    /* As wide as the trashcan button of the rows below. */
    .remove-space {
      width: calc(16px + 2 * var(--space-xs) + 2px);
      flex-shrink: 0;
    }
    .locations {
      margin: 0 0 var(--space-sm);
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    li.empty,
    td.empty {
      color: var(--muted);
    }
    .add-location {
      display: flex;
      gap: var(--space-sm);
      margin-bottom: var(--space-sm);
    }
    .figure-title {
      margin: var(--space-md) 0 var(--space-xs);
    }
    .hint {
      margin: 0 0 var(--space-sm);
    }
    .problem {
      margin: var(--space-sm) 0 0;
    }
    .read-only {
      border-collapse: collapse;
    }
    .read-only th,
    .read-only td {
      padding: var(--space-2xs) var(--space-sm);
      text-align: left;
    }
    .read-only .number,
    .read-only .range {
      text-align: right;
      white-space: nowrap;
    }
    .read-only tbody tr {
      border-top: 1px solid var(--border);
    }
  `,
})
export class HitLocationTableEditor {
  readonly table = input.required<HitLocationTable>();
  /** Whether Total HP is used, and so has a box in the figure. */
  readonly totalHpUsed = input(false);
  /** The names of the other tables, which this one may not take. */
  readonly otherNames = input<readonly string[]>([]);
  /** Whether the table is only shown: listed, with its figure. */
  readonly readOnly = input(false);
  /** What the hint above the figure says; by default how to place the boxes, for any campaign. */
  readonly figureHint = input('');
  /** Whether the cursor goes to the table's name once it is shown. */
  readonly focusName = input(false);

  readonly tableChange = output<HitLocationTable>();

  /**
   * The table as last changed here: {@code table} until a change, which is handed back at once while {@code table}
   * follows only once the page has taken it, so changes made one after the other (the figure's Humanoid places the
   * locations, Total HP and the roll button) each build on the one before.
   */
  protected readonly current = linkedSignal(() => this.table());

  protected readonly maxLocations = MAX_HIT_LOCATIONS;
  protected readonly maxRolls = MAX_HIT_ROLLS;
  protected readonly maxName = MAX_HIT_LOCATION_NAME;
  protected readonly minDie = MIN_DIE;
  protected readonly maxDie = MAX_DIE;
  protected readonly libraryFigureHint = LIBRARY_FIGURE_HINT;

  /** The index of the hit roll whose name, die and ranges are edited; the first to begin with. */
  protected readonly picked = signal(0);
  /** {@link picked}, kept within the table's rolls. */
  protected readonly rollIndex = computed(() =>
    Math.min(this.picked(), this.current().rolls.length - 1),
  );
  protected readonly roll = computed(() => this.current().rolls[this.rollIndex()]);
  /** The rolls to pick from, named as typed (or by their place while unnamed). */
  protected readonly rollOptions = computed<SegmentOption<number>[]>(() =>
    this.current().rolls.map((r, i) => {
      const name = r.name.trim() || `Roll ${i + 1}`;
      return {
        value: i,
        label: name,
        text: name,
        title: `The die of ${name} and the rolls of it that hit each location`,
      };
    }),
  );

  private readonly tableName = viewChild<ElementRef<HTMLInputElement>>('tableName');
  private readonly nameInputs = viewChildren<ElementRef<HTMLInputElement>>('name');
  private readonly rollName = viewChild<ElementRef<HTMLInputElement>>('rollName');

  protected readonly reorder = new RowReorder('application/x-rrpg-hit-location', (from, to) =>
    this.change({ locations: moveItem(this.current().locations, from, to) }),
  );

  protected readonly problem = computed(() =>
    hitTableProblem(this.current(), this.otherNames(), this.totalHpUsed()),
  );

  /**
   * Rolls that hit no location of the table: allowed, but worth a word, once there are locations at all; for each of
   * several hit rolls, after its name.
   */
  protected readonly gapHint = computed(() => {
    const table = this.current();
    if (!table.locations.length) {
      return null;
    }
    const hints = table.rolls.flatMap((roll, i) => {
      const gaps = uncoveredRolls(table.locations, i, roll.die);
      if (!gaps.length) {
        return [];
      }
      const one = gaps.length === 1 && !gaps[0].includes('-');
      const hint = `${one ? 'Roll' : 'Rolls'} ${gaps.join(', ')} ${one ? 'hits' : 'hit'} no location.`;
      return [table.rolls.length > 1 ? `${roll.name.trim()}: ${hint}` : hint];
    });
    return hints.length ? hints.join(' ') : null;
  });

  constructor() {
    afterNextRender(() => {
      if (this.focusName()) {
        this.tableName()?.nativeElement.focus();
      }
    });
  }

  /** Picks the first hit roll again, as when the table is filled from a file. */
  pickFirstRoll(): void {
    this.picked.set(0);
  }

  /** A location's range of a roll as a file has it ("7", "7-9"), or a dash when that roll never hits it. */
  protected rangeText(range: RollRange | null | undefined): string {
    if (!range) {
      return '–';
    }
    return range.from === range.to ? `${range.from}` : `${range.from}-${range.to}`;
  }

  protected change(change: Partial<HitLocationTable>): void {
    const table = { ...this.current(), ...change };
    this.current.set(table);
    this.tableChange.emit(table);
  }

  protected update(index: number, change: Partial<HitLocation>): void {
    this.change({
      locations: this.current().locations.map((l, i) => (i === index ? { ...l, ...change } : l)),
    });
  }

  protected remove(index: number): void {
    this.change({ locations: this.current().locations.filter((_, i) => i !== index) });
  }

  protected changeRoll(change: Partial<HitRoll>): void {
    const at = this.rollIndex();
    this.change({
      rolls: this.current().rolls.map((r, i) => (i === at ? { ...r, ...change } : r)),
    });
  }

  /**
   * Sets one end of a location's range of the roll picked; with both ends empty, that roll never hits it. One end
   * empty (NaN) is refused by the checks above.
   */
  protected setRange(index: number, end: keyof RollRange, value: number): void {
    const at = this.rollIndex();
    const location = this.current().locations[index];
    const range = { ...(location.rolls[at] ?? { from: NaN, to: NaN }), [end]: value };
    const none = Number.isNaN(range.from) && Number.isNaN(range.to);
    this.update(index, {
      rolls: location.rolls.map((r, i) => (i === at ? (none ? null : range) : r)),
    });
  }

  /**
   * A new location takes the first roll of each hit roll that no location covers yet; when the picked roll has none
   * left it takes 1 (shown as shared), and another roll without one left never hits it.
   */
  protected add(): void {
    const table = this.current();
    const rolls = table.rolls.map((roll, i) => {
      const free = inRange(roll.die, MIN_DIE, MAX_DIE)
        ? uncoveredRolls(table.locations, i, roll.die)[0]
        : undefined;
      if (!free) {
        return i === this.rollIndex() ? { from: 1, to: 1 } : null;
      }
      const first = Number(free.split('-')[0]);
      return { from: first, to: first };
    });
    this.change({
      locations: [...table.locations, { id: null, number: null, name: '', rolls, box: null }],
    });
    setTimeout(() => this.nameInputs().at(-1)?.nativeElement.focus());
  }

  /**
   * Adds a hit roll, called Ranged (or Roll and its place, when that is taken), on the die of the roll picked and with
   * its ranges, to change from there; picks it and puts the cursor in its name.
   */
  protected addRoll(): void {
    const table = this.current();
    const from = this.rollIndex();
    const taken = (name: string) =>
      table.rolls.some((r) => r.name.trim().toLowerCase() === name.toLowerCase());
    let name = 'Ranged';
    for (let n = table.rolls.length + 1; taken(name); n++) {
      name = `Roll ${n}`;
    }
    this.change({
      rolls: [...table.rolls, { name, die: table.rolls[from].die }],
      locations: table.locations.map((l) => ({ ...l, rolls: [...l.rolls, l.rolls[from] ?? null] })),
    });
    this.picked.set(table.rolls.length);
    setTimeout(() => this.rollName()?.nativeElement.select());
  }

  /**
   * Removes the roll picked, with each location's range of it, and picks the one before it. A lone roll left without
   * a name, which it no longer shows, is called {@link DEFAULT_ROLL_NAME}.
   */
  protected removeRoll(): void {
    const table = this.current();
    const at = this.rollIndex();
    if (table.rolls.length < 2) {
      return;
    }
    const rolls = table.rolls.filter((_, i) => i !== at);
    if (rolls.length === 1 && !rolls[0].name.trim()) {
      rolls[0] = { ...rolls[0], name: DEFAULT_ROLL_NAME };
    }
    this.change({
      rolls,
      locations: table.locations.map((l) => ({ ...l, rolls: l.rolls.filter((_, i) => i !== at) })),
    });
    this.picked.set(Math.max(0, at - 1));
  }

  protected setBoxes(boxes: (HitLocationBox | null)[]): void {
    this.change({
      locations: this.current().locations.map((l, i) => ({ ...l, box: boxes[i] ?? null })),
    });
  }

  protected readonly valueOf = valueOf;

  /** An empty or partly typed field gives NaN, which the checks above refuse. */
  protected numberOf(event: Event): number {
    const value = valueOf(event);
    return value === '' ? NaN : Number(value);
  }
}
