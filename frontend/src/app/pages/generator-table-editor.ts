import { Component, computed, input, output, signal } from '@angular/core';
import {
  displayTableName,
  extrasOf,
  formatAttributes,
  formatPairs,
  isRangeTable,
  isTableName,
  nextRange,
  parseAttributes,
  parsePairs,
  parseRange,
  RandomTable,
  shareOf,
  splitList,
  storedTableName,
  TableEntry,
  TableType,
  updateEntry,
  weightOf,
  withType,
} from '../core/generator';
import { Icon } from '../ui/icon';
import { moveItem, RowReorder } from '../ui/row-reorder';

/** Text with brackets only around table names, as the server takes it. */
const RESULT = /^[^[\]]*(\[[\p{L}\p{N}_]+\][^[\]]*)*$/u;

/**
 * Edits one random table: its name and type, the parameters and attributes of the table itself, its rows (weight, or
 * range in a range table, result and, behind More, expressions, attributes, parameters,
 * weight mods and limits) and its sub-tables, each edited by a nested editor. Every change is sent up as a new
 * table; {@code null} when a sub-table is removed.
 */
@Component({
  selector: 'app-generator-table-editor',
  imports: [Icon],
  template: `
    <div class="head">
      <label class="name">
        <span>{{ root() ? 'Table' : 'Sub-table' }}</span>
        <input
          type="text"
          maxlength="100"
          [attr.aria-label]="root() ? 'Table name' : 'Sub-table name'"
          [value]="shownName()"
          [readOnly]="readOnly()"
          [class.invalid]="!nameOk()"
          (input)="emit({ name: valueOf($event) })"
        />
      </label>
      @if (!nameOk()) {
        <span class="problem">Letters, digits and spaces only</span>
      }
      <select
        class="type"
        [attr.aria-label]="'Type of ' + shownName()"
        title="Weights: rows come up by their weight. Ranges: the row whose range holds the table's value comes up."
        [disabled]="readOnly()"
        (change)="setType($event)"
      >
        <option value="weight" [selected]="!range()">Weights</option>
        <option value="range" [selected]="range()">Ranges</option>
      </select>
      <button
        type="button"
        class="small more"
        [class.active]="showTableExtras()"
        [attr.aria-expanded]="showTableExtras()"
        [attr.aria-label]="'Parameters and attributes of ' + shownName()"
        title="Parameters set and attributes added whenever this table is rolled"
        (click)="tableExtrasOpen.set(!showTableExtras())"
      >
        Parameters &amp; attributes{{ tableExtras() ? ' (' + tableExtras() + ')' : '' }}
      </button>
      <span class="spacer"></span>
      @if (!root() && !readOnly()) {
        <button
          type="button"
          class="trash"
          [attr.aria-label]="'Remove sub-table ' + shownName()"
          title="Remove this sub-table and its rows"
          (click)="changed.emit(null)"
        >
          <app-icon name="trash" [size]="16" />
        </button>
      }
    </div>

    @if (showTableExtras()) {
      <div class="extras table-extras">
        <label class="extra">
          <span class="label">Set parameters</span>
          <input
            type="text"
            [attr.aria-label]="'Parameters set by ' + table().name"
            placeholder="weapon, race:elf"
            [value]="(table().parameters ?? []).join(', ')"
            [readOnly]="readOnly()"
            (change)="emit({ parameters: splitList(valueOf($event)) })"
          />
          <span class="hint"
            >Comma separated list of parameters that are set whenever the table is rolled, before
            the row is picked.</span
          >
        </label>
        <label class="extra">
          <span class="label">Attributes</span>
          <textarea
            rows="2"
            [attr.aria-label]="'Attributes of ' + table().name"
            placeholder="type: weapon"
            [value]="formatAttributes(table().attributes)"
            [readOnly]="readOnly()"
            (change)="emit({ attributes: parseAttributes(valueOf($event)) })"
          ></textarea>
          <span class="hint">One per line, name: values. Added to every result of the table.</span>
        </label>
      </div>
    }

    @if (range()) {
      <label class="range-value">
        <span class="label">Value</span>
        <input
          type="text"
          [attr.aria-label]="'Value of ' + shownName()"
          placeholder="$value"
          [value]="table().value ?? ''"
          [readOnly]="readOnly()"
          (change)="emit({ value: valueOf($event).trim() || undefined })"
        />
      </label>
      <p class="hint range-hint">
        The row whose range holds the value comes up. The value is an expression read with the
        roll's variables, $value when left empty: set it with Variables value=7 when rolling, or
        $[table value=$STY+$STO] in a form. 5-* is 5 and up, *-0 is 0 and below, * every other
        value.
      </p>
    }
    @if (entries().length > 0) {
      <div class="columns" aria-hidden="true">
        @if (range()) {
          <span class="col-range">Range</span>
        } @else {
          <span class="col-weight">Weight</span>
          <span class="col-share">%</span>
        }
        <span class="col-result"
          >Result
          <span class="hint"
            >[name] rolls a table, $&#123;1&#125; is the first expression</span
          ></span
        >
      </div>
    }
    <ul class="rows">
      @for (entry of entries(); track $index; let i = $index) {
        <li
          #row
          [class.drop-before]="reorder.dropAt()?.index === i && !reorder.dropAt()?.after"
          [class.drop-after]="reorder.dropAt()?.index === i && reorder.dropAt()?.after"
          (dragover)="reorder.over($event, i)"
          (dragleave)="reorder.leave($event)"
          (drop)="reorder.drop($event, i)"
        >
          <div class="line">
            @if (!readOnly()) {
              <button
                type="button"
                class="icon handle"
                draggable="true"
                data-reorder-handle
                [attr.aria-label]="'Move row ' + (i + 1)"
                title="Drag, or Alt+Up/Down, to move"
                (dragstart)="reorder.start($event, i, row)"
                (dragend)="reorder.end()"
                (keydown)="reorder.key($event, i, entries().length)"
              >
                <app-icon name="grip" [size]="16" />
              </button>
            }
            @if (range()) {
              <input
                type="text"
                class="range"
                [attr.aria-label]="'Range of row ' + (i + 1)"
                placeholder="1-4"
                [value]="entry.range ?? ''"
                [readOnly]="readOnly()"
                [class.invalid]="!rangeOk(entry)"
                [title]="rangeOk(entry) ? '' : 'A range such as 1-4, 5-*, *-0 or *'"
                (input)="setEntry(i, { range: valueOf($event) })"
              />
            } @else {
              <input
                type="number"
                class="weight"
                min="0"
                step="1"
                [attr.aria-label]="'Weight of row ' + (i + 1)"
                [class.modded]="!!modsOf(entry)"
                [title]="weightTitle(entry)"
                [attr.aria-description]="weightTitle(entry) || null"
                [value]="weightOf(entry)"
                [readOnly]="readOnly()"
                (input)="setWeight(i, $event)"
              />
              <span
                class="share"
                [title]="
                  modsOf(entry)
                    ? 'Chance before weight mods; parameters set during the roll change it'
                    : 'Chance of this row when the table is rolled'
                "
                >{{ (modsOf(entry) ? '~' : '') + shareText(i) }}</span
              >
            }
            <input
              type="text"
              class="result"
              [attr.aria-label]="'Result of row ' + (i + 1)"
              [placeholder]="placeholderOf(entry)"
              [value]="entry.result ?? ''"
              [readOnly]="readOnly()"
              [class.invalid]="!resultOk(entry)"
              [title]="
                resultOk(entry) ? '' : 'Brackets must hold a table name: letters, digits and _'
              "
              (input)="setEntry(i, { result: valueOf($event) })"
            />
            <button
              type="button"
              class="small more"
              [class.active]="expanded().has(i)"
              [attr.aria-expanded]="expanded().has(i)"
              [attr.aria-label]="'More of row ' + (i + 1)"
              [title]="
                range()
                  ? 'Expressions, attributes, parameters and limits'
                  : 'Expressions, attributes, parameters, weight mods and limits'
              "
              (click)="toggle(i)"
            >
              More{{ extrasOf(entry) ? ' (' + extrasOf(entry) + ')' : '' }}
            </button>
            @if (!readOnly()) {
              <button
                type="button"
                class="trash"
                [attr.aria-label]="'Remove row ' + (i + 1)"
                title="Remove the row"
                (click)="removeEntry(i)"
              >
                <app-icon name="trash" [size]="16" />
              </button>
            }
          </div>
          @if (expanded().has(i)) {
            <div class="extras">
              <div class="extra expressions">
                <span class="label">Expressions</span>
                @for (expression of entry.expressions ?? []; track $index; let e = $index) {
                  <div class="expression">
                    <code>{{ expressionRef(e) }}</code>
                    <input
                      type="text"
                      [attr.aria-label]="'Expression ' + (e + 1) + ' of row ' + (i + 1)"
                      placeholder="d(6)*10"
                      [value]="expression"
                      [readOnly]="readOnly()"
                      (input)="setExpression(i, e, valueOf($event))"
                    />
                    @if (!readOnly()) {
                      <button
                        type="button"
                        class="trash"
                        [attr.aria-label]="'Remove expression ' + (e + 1)"
                        title="Remove the expression"
                        (click)="removeExpression(i, e)"
                      >
                        <app-icon name="trash" [size]="16" />
                      </button>
                    }
                  </div>
                }
                @if (!readOnly()) {
                  <button type="button" class="small" (click)="addExpression(i)">
                    Add expression
                  </button>
                }
                <p class="hint">
                  d(6), d20(), nd(3, 6), floor(), min(), max(), clamp(value, min, max), + - * / and
                  'text'. Each value replaces $&#123;n&#125; in the result and the attributes.
                </p>
              </div>
              <label class="extra">
                <span class="label">Attributes</span>
                <textarea
                  rows="2"
                  [attr.aria-label]="'Attributes of row ' + (i + 1)"
                  placeholder="type: weapon, blade"
                  [value]="formatAttributes(entry.attributes)"
                  [readOnly]="readOnly()"
                  (change)="setEntry(i, { attributes: parseAttributes(valueOf($event)) })"
                ></textarea>
                <span class="hint"
                  >One per line, name: values. Collected along the tables rolled.</span
                >
              </label>
              <label class="extra">
                <span class="label">Set parameters</span>
                <input
                  type="text"
                  [attr.aria-label]="'Parameters set by row ' + (i + 1)"
                  placeholder="race:elf, weapon"
                  [value]="(entry.parameters ?? []).join(', ')"
                  [readOnly]="readOnly()"
                  (change)="setEntry(i, { parameters: splitList(valueOf($event)) })"
                />
                <span class="hint"
                  >Comma separated list of parameters that are set when the row is rolled; they
                  change the weights of later rows.</span
                >
              </label>
              @if (!range()) {
                <label class="extra">
                  <span class="label">Weight mods</span>
                  <textarea
                    rows="2"
                    [attr.aria-label]="'Weight mods of row ' + (i + 1)"
                    placeholder="race:elf: *10"
                    [value]="formatPairs(entry.weightMods)"
                    [readOnly]="readOnly()"
                    (change)="setEntry(i, { weightMods: parsePairs(valueOf($event)) })"
                  ></textarea>
                  <span class="hint">
                    One per line, parameter: =N, *N, *N/M, /N, +N, -N or X (never), while the
                    parameter is set.
                  </span>
                </label>
              }
              <div class="extra limits">
                <label>
                  <span class="label">Limit</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    [attr.aria-label]="'Limit of row ' + (i + 1)"
                    placeholder="None"
                    [value]="entry.limit ?? ''"
                    [readOnly]="readOnly()"
                    (change)="setLimit(i, $event)"
                  />
                </label>
                <label class="shared">
                  <span class="label">Shared limits</span>
                  <textarea
                    rows="2"
                    [attr.aria-label]="'Shared limits of row ' + (i + 1)"
                    placeholder="a: 1"
                    [value]="formatPairs(entry.limits)"
                    [readOnly]="readOnly()"
                    (change)="setLimits(i, valueOf($event))"
                  ></textarea>
                </label>
                <span class="hint">
                  Limit: how often this row may come up in one roll. Shared: one per line, name:
                  count, for all rows with that name; a or t:a in this table, g:a in all tables.
                </span>
              </div>
            </div>
          }
        </li>
      } @empty {
        <li class="empty">No rows. A table without rows rolls nothing.</li>
      }
    </ul>
    @if (!readOnly()) {
      <div class="actions">
        <button type="button" class="small" (click)="addEntry()">Add row</button>
        <button type="button" class="small" (click)="addSubTable()">Add sub-table</button>
      </div>
    }

    @for (sub of subTables(); track $index; let j = $index) {
      <details class="sub" open>
        <summary>{{ displayName(sub.name) || '(no name)' }}</summary>
        <app-generator-table-editor
          [table]="sub"
          [root]="false"
          [readOnly]="readOnly()"
          (changed)="setSubTable(j, $event)"
        />
      </details>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .head {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      margin-bottom: 0.5rem;
    }
    .name {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-weight: 600;
    }
    .name input {
      font-weight: 600;
      min-width: 14rem;
    }
    .spacer {
      flex: 1;
    }
    .problem {
      color: #ff8a8a;
      font-size: 0.8rem;
    }
    input.invalid {
      border-color: #e5534b;
    }
    .columns {
      display: flex;
      gap: 0.5rem;
      color: var(--muted);
      font-size: 0.75rem;
      padding-left: 2rem;
    }
    .col-weight {
      width: 4.5rem;
    }
    .col-share {
      width: 3rem;
      text-align: right;
    }
    .col-range {
      width: 5rem;
    }
    .range-value {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      margin-bottom: 0.3rem;
    }
    .range-value input {
      flex: 1;
      min-width: 0;
      font-family: monospace;
    }
    .range-hint {
      margin-bottom: 0.4rem;
    }
    .col-result .hint {
      margin-left: 0.5rem;
    }
    ul.rows {
      list-style: none;
      margin: 0.25rem 0 0.5rem;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
    }
    li.drop-before {
      box-shadow: 0 -2px 0 var(--accent);
    }
    li.drop-after {
      box-shadow: 0 2px 0 var(--accent);
    }
    .line {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .handle {
      cursor: grab;
      color: var(--muted);
      padding: 0.2rem;
      display: inline-flex;
    }
    input.weight {
      width: 4.5rem;
      padding: 0.3rem 0.4rem;
    }
    input.range {
      width: 5rem;
      padding: 0.3rem 0.4rem;
    }
    input.weight.modded {
      color: var(--accent);
      border-bottom: 1px dashed var(--accent);
    }
    .share {
      width: 3rem;
      text-align: right;
      color: var(--muted);
      font-size: 0.8rem;
      font-variant-numeric: tabular-nums;
    }
    input.result {
      flex: 1;
      min-width: 10rem;
      padding: 0.3rem 0.5rem;
    }
    .more {
      white-space: nowrap;
    }
    .extras {
      margin: 0.4rem 0 0.6rem 2rem;
      padding: 0.6rem;
      border: 1px solid #ffffff18;
      border-radius: 8px;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
      gap: 0.8rem;
    }
    .extras.table-extras {
      margin: 0 0 0.6rem;
    }
    .extra {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
    }
    .label {
      font-size: 0.8rem;
      color: var(--muted);
    }
    .expression {
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }
    .expression input {
      flex: 1;
    }
    .limits label {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
    }
    .limits input {
      width: 6rem;
    }
    textarea {
      font: inherit;
      color: inherit;
      background: #2f323d;
      border: 1px solid #ffffff22;
      border-radius: 8px;
      padding: 0.4rem 0.6rem;
      resize: vertical;
    }
    .hint {
      color: var(--muted);
      font-size: 0.75rem;
      margin: 0;
    }
    li.empty {
      color: var(--muted);
      font-size: 0.9rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 0.75rem;
    }
    details.sub {
      margin: 0.5rem 0 0.75rem 0.5rem;
      padding: 0.5rem 0 0.25rem 0.9rem;
      border-left: 2px solid #ffffff22;
    }
    details.sub > summary {
      cursor: pointer;
      color: var(--muted);
      margin-bottom: 0.4rem;
      user-select: none;
    }
  `,
})
export class GeneratorTableEditor {
  readonly table = input.required<RandomTable>();
  /** The table itself rather than one of its sub-tables. */
  readonly root = input(true);
  readonly readOnly = input(false);
  readonly changed = output<RandomTable | null>();

  protected readonly entries = computed(() => this.table().entries ?? []);
  protected readonly range = computed(() => isRangeTable(this.table()));
  protected readonly subTables = computed(() => this.table().subTables ?? []);
  /** The name as typed may hold spaces; it is checked as it will be saved. */
  protected readonly nameOk = computed(() => isTableName(storedTableName(this.table().name)));
  protected readonly shownName = computed(() => displayTableName(this.table().name));
  protected readonly displayName = displayTableName;
  /** The rows showing their More section. */
  protected readonly expanded = signal<ReadonlySet<number>>(new Set());
  /** How many parameters and attributes the table itself has. */
  protected readonly tableExtras = computed(
    () =>
      (this.table().parameters?.length ?? 0) + Object.keys(this.table().attributes ?? {}).length,
  );
  /** Opened or closed with its button; until then open when the table has any. */
  protected readonly tableExtrasOpen = signal<boolean | null>(null);
  protected readonly showTableExtras = computed(
    () => this.tableExtrasOpen() ?? this.tableExtras() > 0,
  );

  protected readonly reorder = new RowReorder('application/x-rrpg-table-row', (from, to) => {
    this.expanded.set(new Set());
    this.emit({ entries: moveItem(this.entries(), from, to) });
  });

  protected readonly weightOf = weightOf;
  protected readonly extrasOf = extrasOf;
  protected readonly formatAttributes = formatAttributes;
  protected readonly parseAttributes = parseAttributes;
  protected readonly formatPairs = formatPairs;
  protected readonly parsePairs = parsePairs;
  protected readonly splitList = splitList;

  protected shareText(index: number): string {
    const share = shareOf(this.entries(), index);
    if (share === null) {
      return '-';
    }
    return share >= 10 || share === 0 ? `${Math.round(share)}%` : `${share.toFixed(1)}%`;
  }

  /** What the result and attributes write for the expression at {@code index}. */
  protected expressionRef(index: number): string {
    return '$' + '{' + (index + 1) + '}';
  }

  /** The row's weight mods, e.g. "vapen +10, omagiskt X"; empty when it has none. */
  protected modsOf(entry: TableEntry): string {
    return Object.entries(entry.weightMods ?? {})
      .map(([parameter, mod]) => `${parameter} ${mod}`)
      .join(', ');
  }

  protected weightTitle(entry: TableEntry): string {
    const mods = this.modsOf(entry);
    return mods ? `Weight ${weightOf(entry)}, changed while set: ${mods}` : '';
  }

  /** Shown while the result is empty: what the row adds instead, its attributes or else its parameters. */
  protected placeholderOf(entry: TableEntry): string {
    const attributes = Object.entries(entry.attributes ?? {});
    if (attributes.length) {
      return attributes.map(([key, values]) => `${key}: ${values.join(', ')}`).join('; ');
    }
    if (entry.parameters?.length) {
      return `parameters: ${entry.parameters.join(', ')}`;
    }
    return 'Result';
  }

  protected resultOk(entry: TableEntry): boolean {
    return RESULT.test(entry.result ?? '');
  }

  protected rangeOk(entry: TableEntry): boolean {
    return parseRange(entry.range) !== null;
  }

  /** Converts the rows: weights to consecutive ranges, or ranges to weights of their size. */
  protected setType(event: Event): void {
    this.expanded.set(new Set());
    this.changed.emit(
      withType(this.table(), (event.target as HTMLSelectElement).value as TableType),
    );
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  protected emit(changes: Partial<RandomTable>): void {
    const next: RandomTable = { ...this.table(), ...changes };
    if (!next.parameters?.length) {
      delete next.parameters;
    }
    if (!Object.keys(next.attributes ?? {}).length) {
      delete next.attributes;
    }
    this.changed.emit(next);
  }

  protected toggle(index: number): void {
    const next = new Set(this.expanded());
    if (!next.delete(index)) {
      next.add(index);
    }
    this.expanded.set(next);
  }

  protected setEntry(index: number, changes: Partial<TableEntry>): void {
    const entries = this.entries().slice();
    entries[index] = updateEntry(entries[index], changes);
    this.emit({ entries });
  }

  protected setWeight(index: number, event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(value)) {
      this.setEntry(index, { weight: Math.max(0, Math.round(value)) });
    }
  }

  protected setLimit(index: number, event: Event): void {
    const text = (event.target as HTMLInputElement).value.trim();
    const value = Number(text);
    this.setEntry(index, {
      limit: text === '' || !Number.isFinite(value) ? undefined : Math.max(0, Math.round(value)),
    });
  }

  protected setLimits(index: number, text: string): void {
    const limits: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsePairs(text))) {
      const n = Number(value);
      if (value !== '' && Number.isFinite(n)) {
        limits[key] = Math.max(0, Math.round(n));
      }
    }
    this.setEntry(index, { limits });
  }

  protected setExpression(index: number, expression: number, text: string): void {
    const expressions = (this.entries()[index].expressions ?? []).slice();
    expressions[expression] = text;
    this.setEntry(index, { expressions });
  }

  protected addExpression(index: number): void {
    this.setEntry(index, { expressions: [...(this.entries()[index].expressions ?? []), ''] });
  }

  protected removeExpression(index: number, expression: number): void {
    const expressions = (this.entries()[index].expressions ?? []).slice();
    expressions.splice(expression, 1);
    this.setEntry(index, { expressions });
  }

  protected addEntry(): void {
    const entry = this.range()
      ? { range: nextRange(this.entries()), result: '' }
      : { weight: 1, result: '' };
    this.emit({ entries: [...this.entries(), entry] });
  }

  protected removeEntry(index: number): void {
    const entries = this.entries().slice();
    entries.splice(index, 1);
    this.expanded.set(new Set());
    this.emit({ entries });
  }

  protected addSubTable(): void {
    const names = new Set(this.subTables().map((t) => t.name));
    let n = this.subTables().length + 1;
    while (names.has(`sub_${n}`)) {
      n++;
    }
    this.emit({
      subTables: [...this.subTables(), { name: `sub_${n}`, entries: [{ weight: 1, result: '' }] }],
    });
  }

  protected setSubTable(index: number, next: RandomTable | null): void {
    const subTables = this.subTables().slice();
    if (next) {
      subTables[index] = next;
    } else {
      subTables.splice(index, 1);
    }
    this.emit({ subTables });
  }
}
