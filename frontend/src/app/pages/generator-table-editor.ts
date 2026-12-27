import { Component, computed, input, output, signal, inject } from '@angular/core';
import {
  displayTableName,
  extrasOf,
  isRangeTable,
  isTableName,
  nextRange,
  parseRange,
  sharesOf,
  withFallback,
  resultProblem,
  storedTableName,
  updateEntry,
  weightOf,
  withType,
} from '../core/generator';
import {
  formatAttributes,
  formatPairs,
  parseAttributes,
  parsePairs,
  splitList,
} from '../core/generator-text';
import { RandomTable, TableEntry, TableType } from '../core/generator-models';
import { Icon } from '../ui/icon';
import { moveItem, RowReorder, ReorderHandle, ReorderRow } from '../ui/row-reorder';
import { valueOf } from '../ui/dom-events';
import { LimitsService } from '../core/limits';

/** How many of a table's rows are drawn at a time; a d100 table is on one page. */
export const ROWS_A_PAGE = 200;

/**
 * Edits one random table: its name and type, the parameters and attributes of the table itself, its rows (weight, or
 * range in a range table, result and, behind More, expressions, attributes, forms to
 * fill in, parameters, weight mods and limits) and its sub-tables, each edited by a nested editor. Every change is sent up as a new
 * table; {@code null} when a sub-table is removed.
 */
@Component({
  selector: 'app-generator-table-editor',
  imports: [ReorderRow, ReorderHandle, Icon],
  template: `
    <div class="head">
      <label class="name">
        <span>{{ root() ? 'Table' : 'Sub-table' }}</span>
        <input
          type="text"
          [attr.maxlength]="limits().tableNameLength"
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
            [value]="shownText('parameters', (table().parameters ?? []).join(', '))"
            [readOnly]="readOnly()"
            (input)="emit({ parameters: splitList(typed('parameters', $event)) })"
            (blur)="left('parameters')"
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
            [value]="shownText('attributes', formatAttributes(table().attributes))"
            [readOnly]="readOnly()"
            (input)="emit({ attributes: parseAttributes(typed('attributes', $event)) })"
            (blur)="left('attributes')"
          ></textarea>
          <span class="hint"
            >One per line, name: values, separated by commas. A value with a comma of its own goes
            in double quotes: "1d6, fire". Added to every result of the table.</span
          >
        </label>
      </div>
    }

    @if (range()) {
      <label class="range-value">
        <span class="label">Value</span>
        <input
          type="text"
          [attr.aria-label]="'Value of ' + shownName()"
          placeholder="value"
          [value]="shownText('value', table().value ?? '')"
          [readOnly]="readOnly()"
          (input)="emit({ value: typed('value', $event).trim() || undefined })"
          (blur)="left('value')"
        />
      </label>
      <p class="hint range-hint">
        The row whose range holds the variable named here comes up, value when left empty (the rows
        read it as $value, or $STO for STO): set it with Variables value=7 when rolling, or $[table
        value=$STY+$STO] in a form. 5-* is 5 and up, *-0 is 0 and below, * every other value.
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
          >Result <span class="hint">$[name] rolls a table, $1 is the first expression</span></span
        >
      </div>
    }
    <ul class="plain-list rows">
      @for (entry of rowsShown(); track first() + $index) {
        @let i = first() + $index;
        <li [appReorderRow]="reorder" [reorderIndex]="i" [reorderCount]="entries().length">
          <div class="line">
            @if (!readOnly()) {
              <app-reorder-handle [label]="'Move row ' + (i + 1)" />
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
            } @else if (entry.fallback) {
              <span
                class="weight fallback"
                title="The fallback row: it comes up only when the other rows weigh nothing in the roll"
                >else</span
              >
              <span class="share"></span>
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
              [class.invalid]="!!resultProblem(entry.result ?? '')"
              [title]="resultProblem(entry.result ?? '') ?? ''"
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
                  ? 'Expressions, attributes, forms, parameters and limits'
                  : 'Expressions, attributes, forms, parameters, weight mods and limits'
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
                  d(6), d20(), nd(3, 6), floor(), min(), max(), clamp(value, min, max), text(), + -
                  * / and 'text'. Each value replaces $&#123;n&#125; in the result and the
                  attributes.
                </p>
              </div>
              <label class="extra">
                <span class="label">Attributes</span>
                <textarea
                  rows="2"
                  [attr.aria-label]="'Attributes of row ' + (i + 1)"
                  placeholder="type: weapon, blade"
                  [value]="shownText(i + ':attributes', formatAttributes(entry.attributes))"
                  [readOnly]="readOnly()"
                  (input)="
                    setEntry(i, { attributes: parseAttributes(typed(i + ':attributes', $event)) })
                  "
                  (blur)="left(i + ':attributes')"
                ></textarea>
                <span class="hint"
                  >One per line, name: values, separated by commas. A value with a comma of its own
                  goes in double quotes: "1d6, fire". Collected along the tables rolled.</span
                >
              </label>
              <div class="extra expressions">
                <span class="label">Forms to fill in</span>
                @for (form of formsOf(entry); track form.name) {
                  <div class="expression">
                    <span class="form-name" [class.unknown]="!formNames().includes(form.name)">
                      {{ form.name }}
                    </span>
                    <input
                      type="text"
                      class="form-count"
                      [attr.aria-label]="'How many of ' + form.name + ' in row ' + (i + 1)"
                      title="How many: a number or an expression, such as $1 or nd(2, 6)"
                      placeholder="1"
                      [class.invalid]="!form.count.trim()"
                      [value]="form.count"
                      [readOnly]="readOnly()"
                      (input)="setForm(i, form.name, valueOf($event))"
                    />
                    @if (!readOnly()) {
                      <button
                        type="button"
                        class="trash"
                        [attr.aria-label]="'Remove form ' + form.name"
                        title="Remove the form"
                        (click)="removeForm(i, form.name)"
                      >
                        <app-icon name="trash" [size]="16" />
                      </button>
                    }
                  </div>
                }
                @if (!readOnly() && formsToAdd(entry).length) {
                  <select
                    [attr.aria-label]="'Add a form to row ' + (i + 1)"
                    (change)="addForm(i, $event)"
                  >
                    <option value="">Add form...</option>
                    @for (name of formsToAdd(entry); track name) {
                      <option [value]="name">{{ name }}</option>
                    }
                  </select>
                }
                <p class="hint">
                  Filled in when the row is rolled, that many times, each with rolls of its own: the
                  PCs, NPCs and objects they make can be added to the map.
                  @if (!formNames().length) {
                    The project has no forms yet.
                  }
                </p>
              </div>
              <label class="extra">
                <span class="label">Set parameters</span>
                <input
                  type="text"
                  [attr.aria-label]="'Parameters set by row ' + (i + 1)"
                  placeholder="race:elf, weapon"
                  [value]="shownText(i + ':parameters', (entry.parameters ?? []).join(', '))"
                  [readOnly]="readOnly()"
                  (input)="setEntry(i, { parameters: splitList(typed(i + ':parameters', $event)) })"
                  (blur)="left(i + ':parameters')"
                />
                <span class="hint"
                  >Comma separated list of parameters that are set when the row is rolled; they
                  change the weights of later rows.</span
                >
              </label>
              @if (!range()) {
                <label class="extra fallback-toggle">
                  <input
                    type="checkbox"
                    [attr.aria-label]="'Fallback row ' + (i + 1)"
                    [checked]="!!entry.fallback"
                    [disabled]="readOnly()"
                    (change)="setFallback(i, $event)"
                  />
                  <span class="label">Fallback</span>
                  <span class="hint"
                    >Comes up only when the other rows weigh nothing in the roll (their weight mods
                    or limits leave none); never drawn otherwise. One per table.</span
                  >
                </label>
              }
              @if (!range() && !entry.fallback) {
                <label class="extra">
                  <span class="label">Weight mods</span>
                  <textarea
                    rows="2"
                    [attr.aria-label]="'Weight mods of row ' + (i + 1)"
                    placeholder="race:elf: *10"
                    [value]="shownText(i + ':weightMods', formatPairs(entry.weightMods))"
                    [readOnly]="readOnly()"
                    (input)="
                      setEntry(i, { weightMods: parsePairs(typed(i + ':weightMods', $event)) })
                    "
                    (blur)="left(i + ':weightMods')"
                  ></textarea>
                  <span class="hint">
                    One per line, parameter: =N, *N, *N/M, /N, +N, -N or X (never), while the
                    parameter is set.
                  </span>
                </label>
              }
              @if (!entry.fallback) {
                <div class="extra limits">
                  <label>
                    <span class="label">Limit</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      [attr.aria-label]="'Limit of row ' + (i + 1)"
                      placeholder="None"
                      [value]="shownText(i + ':limit', entry.limit?.toString() ?? '')"
                      [readOnly]="readOnly()"
                      (input)="setLimit(i, typed(i + ':limit', $event))"
                      (blur)="left(i + ':limit')"
                    />
                  </label>
                  <label class="shared">
                    <span class="label">Shared limits</span>
                    <textarea
                      rows="2"
                      [attr.aria-label]="'Shared limits of row ' + (i + 1)"
                      placeholder="a: 1"
                      [value]="shownText(i + ':limits', formatPairs(entry.limits))"
                      [readOnly]="readOnly()"
                      (input)="setLimits(i, typed(i + ':limits', $event))"
                      (blur)="left(i + ':limits')"
                    ></textarea>
                  </label>
                  <span class="hint">
                    Limit: how often this row may come up in one roll. Shared: one per line, name:
                    count, for all rows with that name; a or t:a in this table, g:a in all tables.
                  </span>
                </div>
              }
            </div>
          }
        </li>
      } @empty {
        <li class="empty">No rows. A table without rows rolls nothing.</li>
      }
    </ul>
    @if (pages().length > 1) {
      <div class="pages" role="group" [attr.aria-label]="'Rows of ' + shownName()">
        <button
          type="button"
          class="small"
          [disabled]="page() === 0"
          (click)="showPage(page() - 1)"
        >
          Previous
        </button>
        <label>
          Rows
          <select (change)="showPage(+valueOf($event))">
            @for (rows of pages(); track $index) {
              <option [value]="$index" [selected]="$index === page()">{{ rows }}</option>
            }
          </select>
          of {{ entries().length.toLocaleString('en-US') }}
        </label>
        <button
          type="button"
          class="small"
          [disabled]="page() === pages().length - 1"
          (click)="showPage(page() + 1)"
        >
          Next
        </button>
      </div>
    }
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
          [formNames]="formNames()"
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
      gap: var(--space-sm);
      margin-bottom: var(--space-sm);
    }
    .name {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      font-weight: 600;
    }
    .name input {
      font-weight: 600;
      min-width: 14rem;
    }
    .pages {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin-bottom: var(--space-sm);
    }
    input.invalid {
      border-color: var(--error-strong);
    }
    .columns {
      display: flex;
      gap: var(--space-sm);
      color: var(--muted);
      font-size: var(--text-xs);
      padding-left: var(--space-2xl);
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
      gap: var(--space-sm);
      margin-bottom: 0.3rem;
    }
    .range-value input {
      flex: 1;
      min-width: 0;
      font-family: var(--font-mono);
    }
    .range-hint {
      margin-bottom: 0.4rem;
    }
    .col-result .hint {
      margin-left: var(--space-sm);
    }
    ul.rows {
      margin: var(--space-xs) 0 var(--space-sm);
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    .line {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    input.weight {
      width: 4.5rem;
      padding: var(--space-xs) var(--space-sm);
    }
    input.range {
      width: 5rem;
      padding: var(--space-xs) var(--space-sm);
    }
    /* The fallback row's place in the weight column: it is not drawn, so it has no weight. */
    .weight.fallback {
      flex: none;
      width: 4.5rem;
      padding: var(--space-xs) var(--space-sm);
      color: var(--muted);
      font-style: italic;
      text-align: center;
    }
    .extra.fallback-toggle {
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs);
    }
    .fallback-toggle .hint {
      flex-basis: 100%;
    }
    input.weight.modded {
      color: var(--accent-text);
      border-bottom: 1px dashed var(--accent);
    }
    .share {
      width: 3rem;
      text-align: right;
      color: var(--muted);
      font-size: var(--text-sm);
      font-variant-numeric: tabular-nums;
    }
    input.result {
      flex: 1;
      min-width: 10rem;
      padding: var(--space-xs) var(--space-sm);
    }
    .more {
      white-space: nowrap;
    }
    .extras {
      margin: 0.4rem 0 0.6rem var(--space-2xl);
      padding: var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
      gap: var(--space-md);
    }
    .extras.table-extras {
      margin: 0 0 0.6rem;
    }
    .extra {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    .label {
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .expression {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .expression input {
      flex: 1;
    }
    .form-name {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .form-name.unknown {
      color: var(--error);
    }
    .expression input.form-count {
      flex: 0 0 8rem;
    }
    .limits label {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    .limits input {
      width: 6rem;
    }
    textarea {
      padding: var(--space-sm);
    }
    .hint {
      font-size: var(--text-xs);
    }
    li.empty {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .actions {
      display: flex;
      gap: var(--space-sm);
      margin-bottom: var(--space-md);
    }
    details.sub {
      margin: var(--space-sm) 0 var(--space-md) var(--space-sm);
      padding: var(--space-sm) 0 var(--space-xs) var(--space-lg);
      border-left: 2px solid var(--border);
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
  protected readonly limits = inject(LimitsService).limits;
  readonly table = input.required<RandomTable>();
  /** The table itself rather than one of its sub-tables. */
  readonly root = input(true);
  readonly readOnly = input(false);
  /** The names of the project's forms, which rows can have filled in. */
  readonly formNames = input<readonly string[]>([]);
  readonly changed = output<RandomTable | null>();

  protected readonly entries = computed(() => this.table().entries ?? []);
  /** The page of rows asked for; the last one when there are fewer now. */
  private readonly asked = signal(0);
  /** What each page holds: "201-400". */
  protected readonly pages = computed(() => {
    const count = this.entries().length;
    return Array.from(
      { length: Math.ceil(count / ROWS_A_PAGE) },
      (_, page) => `${page * ROWS_A_PAGE + 1}-${Math.min(count, (page + 1) * ROWS_A_PAGE)}`,
    );
  });
  protected readonly page = computed(() =>
    Math.max(0, Math.min(this.asked(), this.pages().length - 1)),
  );
  /** The place in the table of the first row shown. */
  protected readonly first = computed(() => this.page() * ROWS_A_PAGE);
  /** The rows drawn: a page of them, as a table may have thousands. */
  protected readonly rowsShown = computed(() =>
    this.entries().slice(this.first(), this.first() + ROWS_A_PAGE),
  );
  private readonly shares = computed(() => sharesOf(this.entries()));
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

  protected readonly reorder = new RowReorder(
    'application/x-rrpg-table-row',
    (from, to) => {
      this.expanded.set(new Set());
      this.emit({ entries: moveItem(this.entries(), from, to) });
      this.asked.set(Math.floor(to / ROWS_A_PAGE)); // along with a row moved past the page's end
    },
    'vertical',
    () => this.first(),
  );

  protected readonly weightOf = weightOf;
  protected readonly extrasOf = extrasOf;
  protected readonly formatAttributes = formatAttributes;
  protected readonly parseAttributes = parseAttributes;
  protected readonly formatPairs = formatPairs;
  protected readonly parsePairs = parsePairs;
  protected readonly splitList = splitList;
  protected readonly resultProblem = resultProblem;

  protected shareText(index: number): string {
    const share = this.shares()[index] ?? null;
    if (share === null) {
      return '-';
    }
    return share >= 10 || share === 0 ? `${Math.round(share)}%` : `${share.toFixed(1)}%`;
  }

  /** What the result and attributes write for the expression at {@code index}. */
  protected expressionRef(index: number): string {
    return '$' + '{' + (index + 1) + '}';
  }

  /** The row's weight mods, e.g. "weapon +10, nonmagical X"; empty when it has none. */
  protected modsOf(entry: TableEntry): string {
    return Object.entries(entry.weightMods ?? {})
      .map(([parameter, mod]) => `${parameter} ${mod}`)
      .join(', ');
  }

  protected weightTitle(entry: TableEntry): string {
    const mods = this.modsOf(entry);
    return mods ? `Weight ${weightOf(entry)}, changed while set: ${mods}` : '';
  }

  /** Shown while the result is empty: what the row adds instead, its attributes, or else its parameters or forms. */
  protected placeholderOf(entry: TableEntry): string {
    const attributes = Object.entries(entry.attributes ?? {});
    if (attributes.length) {
      return attributes.map(([key, values]) => `${key}: ${values.join(', ')}`).join('; ');
    }
    if (entry.parameters?.length) {
      return `parameters: ${entry.parameters.join(', ')}`;
    }
    const forms = Object.keys(entry.forms ?? {});
    if (forms.length) {
      return `forms: ${forms.join(', ')}`;
    }
    return 'Result';
  }

  protected rangeOk(entry: TableEntry): boolean {
    return parseRange(entry.range) !== null;
  }

  /** Converts the rows: weights to consecutive ranges, or ranges to weights of their size. */
  protected setType(event: Event): void {
    this.expanded.set(new Set());
    this.changed.emit(withType(this.table(), valueOf(event) as TableType));
  }

  protected readonly valueOf = valueOf;

  /**
   * The text being typed into a field the table holds parsed (attributes, parameters, weight mods, limits, the
   * value), by field, while the field has the focus. The table follows the text at every key, so the change counts as
   * unsaved at once; the field shows the text as typed until it is left, as showing the table's parsed form of half a
   * line (e.g. "type:", which holds no attribute yet) would take what was typed away.
   */
  private readonly typing = signal<ReadonlyMap<string, string>>(new Map());

  /** The field's text: as typed while it has the focus, else {@code formatted} from the table. */
  protected shownText(field: string, formatted: string): string {
    return this.typing().get(field) ?? formatted;
  }

  /** Keeps the field's text as typed, and gives it for the table. */
  protected typed(field: string, event: Event): string {
    const text = valueOf(event);
    this.typing.update((typing) => new Map(typing).set(field, text));
    return text;
  }

  /** The field is left: it shows the table's form of what was typed again. */
  protected left(field: string): void {
    if (this.typing().has(field)) {
      this.typing.update((typing) => {
        const next = new Map(typing);
        next.delete(field);
        return next;
      });
    }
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

  /** Makes the row the table's fallback row, or a row drawn like the others again. */
  protected setFallback(index: number, event: Event): void {
    this.emit({
      entries: withFallback(this.entries(), index, (event.target as HTMLInputElement).checked),
    });
  }

  protected setWeight(index: number, event: Event): void {
    const value = Number(valueOf(event));
    if (Number.isFinite(value)) {
      this.setEntry(index, { weight: Math.max(0, Math.round(value)) });
    }
  }

  protected setLimit(index: number, typed: string): void {
    const text = typed.trim();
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

  /** The forms the row has filled in, and how many of each. */
  protected formsOf(entry: TableEntry): { name: string; count: string }[] {
    return Object.entries(entry.forms ?? {}).map(([name, count]) => ({
      name,
      count: String(count ?? ''),
    }));
  }

  /** The project's forms that the row does not have filled in yet. */
  protected formsToAdd(entry: TableEntry): string[] {
    return this.formNames().filter((name) => !(name in (entry.forms ?? {})));
  }

  /** Has the form picked filled in once, and puts the list back to its first line. */
  protected addForm(index: number, event: Event): void {
    const name = valueOf(event);
    (event.target as HTMLSelectElement).value = '';
    if (name) {
      this.setForm(index, name, '1');
    }
  }

  protected setForm(index: number, name: string, count: string): void {
    this.setEntry(index, { forms: { ...this.entries()[index].forms, [name]: count } });
  }

  protected removeForm(index: number, name: string): void {
    const { [name]: _, ...forms } = this.entries()[index].forms ?? {};
    this.setEntry(index, { forms });
  }

  protected showPage(page: number): void {
    this.asked.set(page);
  }

  /** Adds a row at the end, and shows it. */
  protected addEntry(): void {
    const entry = this.range()
      ? { range: nextRange(this.entries()), result: '' }
      : { weight: 1, result: '' };
    this.emit({ entries: [...this.entries(), entry] });
    this.asked.set(Math.floor(this.entries().length / ROWS_A_PAGE));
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
