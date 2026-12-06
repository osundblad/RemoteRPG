import { FileButton } from '../ui/file-button';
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
import { downloadText, sheetFileName } from '../core/download';
import { ConfirmDialog } from '../board/confirm-dialog';
import { hitLocationTableFromYaml, hitLocationTableToYaml } from '../core/hit-location-yaml';
import { freeSpot, inGrid, overlap } from '../core/hit-figure';
import { DEFAULT_ROLL_NAME } from '../core/hit-tables';
import { HitLocation, HitLocationBox, HitLocationTable, HitRoll, RollRange } from '../core/models';
import { MAX_HIT_ROLLS } from '../core/rules-limits';
import { sameJson } from '../core/same-json';
import { Icon } from '../ui/icon';
import { Modal, ModalActions } from '../ui/modal';
import { moveItem, RowReorder, ReorderHandle, ReorderRow } from '../ui/row-reorder';
import { HitFigureLayout } from './hit-figure-layout';
import { valueOf } from '../ui/dom-events';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';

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
 * The rolls of the {@code die} of the hit roll at {@code index} that no location covers, as ranges such as "13-15".
 * Only the die's own rolls are looked at, so a range being typed (say "to 999999999") or a die too large to be allowed
 * costs no more than the largest die.
 */
export function uncoveredRolls(
  locations: readonly HitLocation[],
  index: number,
  die: number,
): string[] {
  die = Math.min(die, MAX_DIE);
  const covered = new Set<number>();
  for (const l of locations) {
    const range = l.rolls[index];
    if (!range) {
      continue;
    }
    for (let roll = Math.max(1, range.from); roll <= Math.min(die, range.to); roll++) {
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

/**
 * Why a table cannot be saved, or null; {@code totalHp} tells whether its Total HP box counts. What is about one of
 * several hit rolls starts with the roll's name.
 */
export function tableProblem(table: HitLocationTable, totalHp: boolean): string | null {
  const several = table.rolls.length > 1;
  const of = (index: number) => (several ? `${table.rolls[index].name.trim()}: ` : '');
  const rollNames = new Set<string>();
  for (const [i, roll] of table.rolls.entries()) {
    const name = roll.name.trim();
    if (several && !name) {
      return 'Every hit roll needs a name.';
    }
    if (several && rollNames.has(name.toLowerCase())) {
      return `There are two hit rolls called ${name}.`;
    }
    rollNames.add(name.toLowerCase());
    if (!inRange(roll.die, MIN_DIE, MAX_DIE)) {
      return `${of(i)}The die must have from ${MIN_DIE} to ${MAX_DIE} sides.`;
    }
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
    for (const [i, roll] of table.rolls.entries()) {
      const range = l.rolls[i];
      if (!range) {
        continue;
      }
      if (!inRange(range.from, 1, roll.die) || !inRange(range.to, 1, roll.die)) {
        return `${of(i)}The rolls of ${name} must be from 1 to ${roll.die}.`;
      }
      if (range.from > range.to) {
        return `${of(i)}The lowest roll of ${name} is above its highest.`;
      }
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
  for (const i of table.rolls.keys()) {
    const hit = table.locations
      .map((l) => ({ name: l.name.trim(), range: l.rolls[i] }))
      .filter((l): l is { name: string; range: RollRange } => !!l.range)
      .sort((a, b) => a.range.from - b.range.from);
    for (let k = 1; k < hit.length; k++) {
      if (hit[k].range.from <= hit[k - 1].range.to) {
        return `${of(i)}${hit[k - 1].name} and ${hit[k].name} share rolls.`;
      }
    }
  }
  return null;
}

/**
 * GM: edits one hit location table in a modal dialog: its name, the ways its locations are rolled for (one, on a die,
 * or several, melee, ranged, ..., each named and on a die of its own, picked one at a time), its locations, each hit
 * by a range of each roll (or never by it), and the figure they form; or downloads it as a file and fills it from one.
 * Works on a copy; Done hands it back, once it can be saved, and Cancel drops it. Escape drops it too, but asks first
 * once it has been changed.
 */
@Component({
  selector: 'app-hit-location-table-dialog',
  imports: [
    FileButton,
    Modal,
    ModalActions,
    ReorderRow,
    ReorderHandle,
    Icon,
    HitFigureLayout,
    ConfirmDialog,
    SegmentedControl,
  ],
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
        @if (draft().rolls.length === 1) {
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
      @if (draft().rolls.length > 1) {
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
        <button type="button" [disabled]="draft().locations.length >= maxLocations" (click)="add()">
          Add location
        </button>
        <button
          type="button"
          [disabled]="draft().rolls.length >= maxRolls"
          title="Add another way to roll for a hit location (ranged, say), with a die and rolls per location of its own"
          (click)="addRoll()"
        >
          Add roll
        </button>
      </div>
      @if (!problem() && gapHint(); as hint) {
        <p class="hint" role="status">{{ hint }}</p>
      }
      @if (draft().locations.length) {
        <h4 class="figure-title">Figure</h4>
        <p class="hint">
          Place the locations to form a body, and Total HP anywhere beside it. Place Roll too for a
          button that rolls a hit location. Ctrl-click (Cmd-click on a Mac) a PC or NPC on the map
          to see it and record damage.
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
      <app-modal-actions>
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
          appFileButton
          accept=".yaml,.yml,application/yaml,text/yaml"
          fileInputName="fileInput"
          title="Fill the table from a table or campaign settings file (YAML), replacing what is in it; Done keeps it"
          (picked)="upload($event)"
        >
          <app-icon name="import" [size]="16" /> Upload
        </button>
        <span class="spacer"></span>
        <button type="button" (click)="cancelled.emit()">Cancel</button>
        <button type="button" class="primary" [disabled]="!!problem()" (click)="finish()">
          {{ adding() ? 'Add' : 'Done' }}
        </button>
      </app-modal-actions>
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
  protected readonly maxRolls = MAX_HIT_ROLLS;
  protected readonly maxName = MAX_HIT_LOCATION_NAME;
  protected readonly minDie = MIN_DIE;
  protected readonly maxDie = MAX_DIE;

  protected readonly draft = linkedSignal<HitLocationTable>(() => ({
    ...this.table(),
    locations: this.table().locations.map((l) => ({ ...l })),
  }));

  /** The index of the hit roll whose name, die and ranges are edited; the first when the dialog opens. */
  protected readonly picked = linkedSignal({ source: this.table, computation: () => 0 });
  /** {@link picked}, kept within the draft's rolls. */
  protected readonly rollIndex = computed(() =>
    Math.min(this.picked(), this.draft().rolls.length - 1),
  );
  protected readonly roll = computed(() => this.draft().rolls[this.rollIndex()]);
  /** The rolls to pick from, named as typed (or by their place while unnamed). */
  protected readonly rollOptions = computed<SegmentOption<number>[]>(() =>
    this.draft().rolls.map((r, i) => {
      const name = r.name.trim() || `Roll ${i + 1}`;
      return {
        value: i,
        label: name,
        text: name,
        title: `The die of ${name} and the rolls of it that hit each location`,
      };
    }),
  );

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
  private readonly rollName = viewChild<ElementRef<HTMLInputElement>>('rollName');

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

  /**
   * Rolls that hit no location of the table: allowed, but worth a word, once there are locations at all; for each of
   * several hit rolls, after its name.
   */
  protected readonly gapHint = computed(() => {
    const table = this.draft();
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

  protected changeRoll(change: Partial<HitRoll>): void {
    const at = this.rollIndex();
    this.change({ rolls: this.draft().rolls.map((r, i) => (i === at ? { ...r, ...change } : r)) });
  }

  /**
   * Sets one end of a location's range of the roll picked; with both ends empty, that roll never hits it. One end
   * empty (NaN) is refused by the checks above.
   */
  protected setRange(index: number, end: keyof RollRange, value: number): void {
    const at = this.rollIndex();
    const location = this.draft().locations[index];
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
    const table = this.draft();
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
    const table = this.draft();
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
    const table = this.draft();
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
        rolls: table.rolls.map((r) => ({ ...r, name: r.name.trim() })),
        locations: table.locations.map((l) => ({ ...l, name: l.name.trim() })),
        totalBox: this.totalHpUsed() ? table.totalBox : null,
      }),
    );
  }

  /**
   * Fills the table from a file, keeping its id and the ids of its locations of the same numbers (or names, in files
   * from before location numbers), so sheets keep their HP in them. Total HP gets a box when the file has none.
   */
  protected async upload(files: File[]): Promise<void> {
    const [file] = files;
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
    this.picked.set(0);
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
