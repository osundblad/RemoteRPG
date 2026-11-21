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
import { ConfirmDialog } from '../board/confirm-dialog';
import { hitLocationTableFromYaml, hitLocationTableToYaml } from '../core/campaign-settings-yaml';
import { freeSpot, inGrid, overlap } from '../core/hit-figure';
import { HitLocation, HitLocationBox, HitLocationTable } from '../core/models';
import { sameJson } from '../core/same-json';
import { downloadText, sheetFileName } from '../core/sheet-yaml';
import { Icon } from '../ui/icon';
import { Modal } from '../ui/modal';
import { moveItem, RowReorder, ReorderHandle, ReorderRow } from '../ui/row-reorder';
import { HitFigureLayout } from './hit-figure-layout';
import { valueOf } from '../ui/dom-events';

/** The server takes at most this many locations, names of at most this many characters, and dice with this many sides. */
export const MAX_HIT_LOCATIONS = 24;
export const MAX_HIT_LOCATION_NAME = 40;
export const MIN_DIE = 2;
export const MAX_DIE = 100;

/** Whole numbers from {@code min} to {@code max}. */
export function inRange(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

/**
 * The rolls of a {@code die} no location covers, as ranges such as "13-15". Only the die's own rolls are looked at, so
 * a range being typed (say "to 999999999") or a die too large to be allowed costs no more than the largest die.
 */
export function uncoveredRolls(locations: readonly HitLocation[], die: number): string[] {
  die = Math.min(die, MAX_DIE);
  const covered = new Set<number>();
  for (const l of locations) {
    for (let roll = Math.max(1, l.rollFrom); roll <= Math.min(die, l.rollTo); roll++) {
      covered.add(roll);
    }
  }
  const ranges: string[] = [];
  let start: number | null = null;
  for (let roll = 1; roll <= die + 1; roll++) {
    const free = roll <= die && !covered.has(roll);
    if (free && start === null) {
      start = roll;
    } else if (!free && start !== null) {
      ranges.push(start === roll - 1 ? `${start}` : `${start}-${roll - 1}`);
      start = null;
    }
  }
  return ranges;
}

/** Why a table cannot be saved, or null; {@code totalHp} tells whether its Total HP box counts. */
export function tableProblem(table: HitLocationTable, totalHp: boolean): string | null {
  if (!inRange(table.die, MIN_DIE, MAX_DIE)) {
    return `The die must have from ${MIN_DIE} to ${MAX_DIE} sides.`;
  }
  const names = new Set<string>();
  for (const l of table.locations) {
    const name = l.name.trim();
    if (!name) {
      return 'Every hit location needs a name.';
    }
    if (names.has(name.toLowerCase())) {
      return `There are two hit locations called ${name}.`;
    }
    names.add(name.toLowerCase());
    if (!inRange(l.rollFrom, 1, table.die) || !inRange(l.rollTo, 1, table.die)) {
      return `The rolls of ${name} must be from 1 to ${table.die}.`;
    }
    if (l.rollFrom > l.rollTo) {
      return `The lowest roll of ${name} is above its highest.`;
    }
  }
  const placed = table.locations.filter((l) => l.box);
  for (const [i, l] of placed.entries()) {
    if (!inGrid(l.box!)) {
      return `The box of ${l.name.trim()} is outside the figure.`;
    }
    const other = placed.slice(i + 1).find((o) => overlap(l.box!, o.box!));
    if (other) {
      return `The boxes of ${l.name.trim()} and ${other.name.trim()} overlap.`;
    }
  }
  const totalBox = totalHp ? table.totalBox : null;
  if (totalBox) {
    if (!inGrid(totalBox)) {
      return 'The box of Total HP is outside the figure.';
    }
    const other = placed.find((o) => overlap(totalBox, o.box!));
    if (other) {
      return `The boxes of Total HP and ${other.name.trim()} overlap.`;
    }
  }
  const rollBox = table.rollBox ?? null;
  if (rollBox) {
    if (!inGrid(rollBox)) {
      return 'The box of the roll button is outside the figure.';
    }
    const other = placed.find((o) => overlap(rollBox, o.box!));
    if (other) {
      return `The boxes of the roll button and ${other.name.trim()} overlap.`;
    }
    if (totalBox && overlap(rollBox, totalBox)) {
      return 'The boxes of Total HP and the roll button overlap.';
    }
  }
  const byRoll = [...table.locations].sort((a, b) => a.rollFrom - b.rollFrom);
  for (let i = 1; i < byRoll.length; i++) {
    if (byRoll[i].rollFrom <= byRoll[i - 1].rollTo) {
      return `${byRoll[i - 1].name.trim()} and ${byRoll[i].name.trim()} share rolls.`;
    }
  }
  return null;
}

/**
 * GM: edits one hit location table in a modal dialog: its name, the die its locations are rolled with, its locations,
 * each hit by a range of its rolls, and the figure they form; or downloads it as a file and fills it from one. Works on
 * a copy; Done hands it back, once it can be saved, and Cancel drops it. Escape drops it too, but asks first once it
 * has been changed.
 */
@Component({
  selector: 'app-hit-location-table-dialog',
  imports: [Modal, ReorderRow, ReorderHandle, Icon, HitFigureLayout, ConfirmDialog],
  template: `
    <app-modal
      [heading]="adding() ? 'Add hit location table' : 'Edit hit location table'"
      width="36rem"
      [closeOnBackdrop]="false"
      (cancelled)="escape()"
    >
      <div class="row head">
        <input
          #tableName
          class="name-col"
          type="text"
          aria-label="Table name"
          placeholder="Name"
          [maxLength]="maxName"
          [value]="draft().name"
          (input)="change({ name: valueOf($event) })"
        />
        <label class="roll-col die">
          D
          <input
            type="number"
            aria-label="Hit location die"
            [min]="minDie"
            [max]="maxDie"
            [value]="draft().die"
            (input)="change({ die: numberOf($event) })"
          />
        </label>
        <span class="remove-space"></span>
      </div>
      <ul class="locations">
        @for (location of draft().locations; track $index; let i = $index) {
          <li
            class="row"
            [appReorderRow]="reorder"
            [reorderIndex]="i"
            [reorderCount]="draft().locations.length"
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
                [max]="draft().die"
                [attr.aria-label]="'Lowest roll of ' + (location.name.trim() || 'the location')"
                [value]="location.rollFrom"
                (input)="update(i, { rollFrom: numberOf($event) })"
              />
              <span aria-hidden="true">-</span>
              <input
                type="number"
                min="1"
                [max]="draft().die"
                [attr.aria-label]="'Highest roll of ' + (location.name.trim() || 'the location')"
                [value]="location.rollTo"
                (input)="update(i, { rollTo: numberOf($event) })"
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
        <button type="button" [disabled]="draft().locations.length >= maxLocations" (click)="add()">
          Add location
        </button>
      </div>
      @if (!problem() && gapHint(); as hint) {
        <p class="hint" role="status">{{ hint }}</p>
      }
      @if (draft().locations.length) {
        <h4 class="figure-title">Figure</h4>
        <p class="hint">
          Place the locations to form a body, and Total HP anywhere beside it. Place Roll too for a
          button that rolls a hit location on the table's die. Ctrl-click (Cmd-click on a Mac) a PC
          or NPC on the map to see it and record damage.
        </p>
        <app-hit-figure-layout
          [locations]="draft().locations"
          [total]="totalHpUsed()"
          [totalBox]="draft().totalBox ?? null"
          [rollBox]="draft().rollBox ?? null"
          (boxesChange)="setBoxes($event)"
          (totalBoxChange)="change({ totalBox: $event })"
          (rollBoxChange)="change({ rollBox: $event })"
        />
      }
      @if (problem(); as text) {
        <p class="problem" role="status">{{ text }}</p>
      }
      @if (fileProblem(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      } @else if (notice(); as text) {
        <p class="hint notice" role="status">{{ text }}</p>
      }
      <div class="buttons">
        <button
          type="button"
          class="small"
          title="Download the table as a file (YAML)"
          (click)="download()"
        >
          <app-icon name="export" [size]="16" /> Download
        </button>
        <button
          type="button"
          class="small"
          title="Fill the table from a table or campaign settings file (YAML), replacing what is in it; Done keeps it"
          (click)="fileInput.click()"
        >
          <app-icon name="import" [size]="16" /> Upload
        </button>
        <input
          #fileInput
          type="file"
          accept=".yaml,.yml,application/yaml,text/yaml"
          hidden
          (change)="upload($event)"
        />
        <span class="spacer"></span>
        <button type="button" (click)="cancelled.emit()">Cancel</button>
        <button type="button" class="primary" [disabled]="!!problem()" (click)="finish()">
          {{ adding() ? 'Add' : 'Done' }}
        </button>
      </div>
    </app-modal>
    <app-confirm-dialog
      [open]="confirmDiscard()"
      heading="Discard changes?"
      [message]="
        'The changes to this table are kept only by ' +
        (adding() ? 'Add' : 'Done') +
        '. Close it without them?'
      "
      confirmLabel="Discard changes"
      (confirmed)="cancelled.emit()"
      (cancelled)="confirmDiscard.set(false)"
    />
  `,
  styles: `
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
      list-style: none;
      margin: 0 0 var(--space-sm);
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    li.empty {
      color: var(--muted);
    }
    .add-location {
      margin-bottom: var(--space-sm);
    }
    .figure-title {
      margin: var(--space-md) 0 var(--space-xs);
    }
    .hint {
      margin: 0 0 var(--space-sm);
    }
    .buttons {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin-top: var(--space-md);
    }
    .small {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .problem,
    .hint.notice {
      margin: var(--space-sm) 0 0;
    }
  `,
})
export class HitLocationTableDialog {
  readonly table = input.required<HitLocationTable>();
  /** Whether the table is new, rather than one already in the list. */
  readonly adding = input(false);
  /** Whether Total HP is used, and so has a box in the figure. */
  readonly totalHpUsed = input(false);
  /** The names of the other tables, which this one may not take. */
  readonly otherNames = input<readonly string[]>([]);

  readonly done = output<HitLocationTable>();
  readonly cancelled = output<void>();

  protected readonly maxLocations = MAX_HIT_LOCATIONS;
  protected readonly maxName = MAX_HIT_LOCATION_NAME;
  protected readonly minDie = MIN_DIE;
  protected readonly maxDie = MAX_DIE;

  protected readonly draft = linkedSignal<HitLocationTable>(() => ({
    ...this.table(),
    locations: this.table().locations.map((l) => ({ ...l })),
  }));

  /** Whether the draft differs from the table the dialog was opened with. */
  protected readonly changed = computed(() => !sameJson(this.draft(), this.table()));
  /** Whether Escape asks before the changed draft is dropped. */
  protected readonly confirmDiscard = signal(false);

  /** What the last upload filled in and left out. */
  protected readonly notice = signal<string | null>(null);
  /** Why the last uploaded file could not be read. */
  protected readonly fileProblem = signal<string | null>(null);

  private readonly tableName = viewChild.required<ElementRef<HTMLInputElement>>('tableName');
  private readonly nameInputs = viewChildren<ElementRef<HTMLInputElement>>('name');

  protected readonly reorder = new RowReorder('application/x-rrpg-hit-location', (from, to) =>
    this.change({ locations: moveItem(this.draft().locations, from, to) }),
  );

  protected readonly problem = computed(() => {
    const table = this.draft();
    const name = table.name.trim();
    if (!name) {
      return 'Every table needs a name.';
    }
    if (this.otherNames().some((n) => n.trim().toLowerCase() === name.toLowerCase())) {
      return `There are two tables called ${name}.`;
    }
    return tableProblem(table, this.totalHpUsed());
  });

  /** Rolls that hit no location of the table: allowed, but worth a word, once there are locations at all. */
  protected readonly gapHint = computed(() => {
    const table = this.draft();
    const gaps = table.locations.length ? uncoveredRolls(table.locations, table.die) : [];
    if (!gaps.length) {
      return null;
    }
    const one = gaps.length === 1 && !gaps[0].includes('-');
    return `${one ? 'Roll' : 'Rolls'} ${gaps.join(', ')} ${one ? 'hits' : 'hit'} no location.`;
  });

  constructor() {
    afterNextRender(() => this.tableName().nativeElement.focus());
  }

  protected change(change: Partial<HitLocationTable>): void {
    this.draft.update((t) => ({ ...t, ...change }));
  }

  protected update(index: number, change: Partial<HitLocation>): void {
    this.change({
      locations: this.draft().locations.map((l, i) => (i === index ? { ...l, ...change } : l)),
    });
  }

  protected remove(index: number): void {
    this.change({ locations: this.draft().locations.filter((_, i) => i !== index) });
  }

  /** A new location takes the first roll no location of the table covers yet. */
  protected add(): void {
    const table = this.draft();
    const free = inRange(table.die, MIN_DIE, MAX_DIE)
      ? uncoveredRolls(table.locations, table.die)[0]
      : undefined;
    const roll = free ? Number(free.split('-')[0]) : 1;
    this.change({
      locations: [
        ...table.locations,
        { id: null, number: null, name: '', rollFrom: roll, rollTo: roll, box: null },
      ],
    });
    setTimeout(() => this.nameInputs().at(-1)?.nativeElement.focus());
  }

  protected setBoxes(boxes: (HitLocationBox | null)[]): void {
    this.change({
      locations: this.draft().locations.map((l, i) => ({ ...l, box: boxes[i] ?? null })),
    });
  }

  protected download(): void {
    const table = this.draft();
    const name = table.name.trim() || 'Hit location table';
    downloadText(
      sheetFileName(name),
      hitLocationTableToYaml({
        ...table,
        name,
        locations: table.locations.map((l) => ({ ...l, name: l.name.trim() })),
        totalBox: this.totalHpUsed() ? table.totalBox : null,
      }),
    );
  }

  /**
   * Fills the table from a file, keeping its id and the ids of its locations of the same numbers (or names, in files
   * from before location numbers), so sheets keep their HP in them. Total HP gets a box when the file has none.
   */
  protected async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    const read = hitLocationTableFromYaml(await file.text(), this.draft().name);
    if (!read.ok) {
      this.fileProblem.set(`Not a hit location table file: ${read.problems.join(' ')}`);
      return;
    }
    this.fileProblem.set(null);
    const before = this.table().locations;
    const locations = read.table.locations.map((l) => ({
      ...l,
      id:
        (l.number === null
          ? before.find((b) => b.name.trim().toLowerCase() === l.name.toLowerCase())
          : before.find((b) => b.number === l.number)
        )?.id ?? null,
    }));
    const totalBox =
      read.table.totalBox ??
      (this.totalHpUsed() ? (freeSpot(2, 2, locations) ?? freeSpot(1, 1, locations)) : null);
    this.draft.set({ ...read.table, id: this.draft().id, locations, totalBox });
    const left = read.ignored.length ? ` Left out: ${read.ignored.join(', ')}.` : '';
    this.notice.set(
      `Filled in from ${file.name}; ${this.adding() ? 'Add' : 'Done'} keeps it.${left}`,
    );
  }

  protected finish(): void {
    if (!this.problem()) {
      this.done.emit(this.draft());
    }
  }

  /**
   * Escape drops the draft as Cancel does, but asks first when it has changes: the key is easily pressed by mistake,
   * say to close a field's suggestions, and the dialog is not closed by a click outside for the same reason.
   */
  protected escape(): void {
    if (this.changed()) {
      this.confirmDiscard.set(true);
    } else {
      this.cancelled.emit();
    }
  }

  protected readonly valueOf = valueOf;

  /** An empty or partly typed field gives NaN, which the checks above refuse. */
  protected numberOf(event: Event): number {
    const value = valueOf(event);
    return value === '' ? NaN : Number(value);
  }
}
