import { Component, computed, inject, signal } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { formTableName } from '../core/creature-form';
import { CreatureLibrary } from '../core/creature-library';
import { freeSpot } from '../core/hit-figure';
import { DEFAULT_TABLE_NAME, onlyRoll } from '../core/hit-tables';
import {
  addedTables,
  holdersAt,
  replacedTable,
  sameTable,
  withAddedTables,
} from '../core/hit-table-replace';
import { campaignCopy, LibraryBody } from '../core/library-bodies';
import { HitLocationTable, HitPoints } from '../core/models';
import { ConfirmService } from '../ui/confirm';
import { Icon } from '../ui/icon';
import { NoticeService } from '../ui/notices';
import { SaveBar } from '../ui/save-bar';
import { moveItem, RowReorder, ReorderHandle, ReorderRow } from '../ui/row-reorder';
import { CampaignDraft } from './campaign-draft';
import { diceText, locationsText, tableProblem } from '../core/hit-table-checks';
import { HitLocationTableDialog } from './hit-location-table-dialog';
import { HitTableClashDialog, TableClash } from './hit-table-clash-dialog';
import { HitTablesFromProjects } from './hit-tables-from-projects';
import { SaveRun } from '../ui/save-run';
import { checkedOf } from '../ui/dom-events';

/** The server takes at most this many hit location tables. */
export const MAX_HIT_LOCATION_TABLES = 12;

const NO_HIT_POINTS: HitPoints = {
  enabled: false,
  totalHpUsed: true,
  hitLocationsUsed: true,
  tables: [
    {
      id: null,
      name: DEFAULT_TABLE_NAME,
      rolls: onlyRoll(20),
      locations: [],
      totalBox: null,
      rollBox: null,
    },
  ],
  locationsReduceTotal: false,
  armorEnabled: false,
  hitRollsInLog: true,
};

/**
 * The table in the dialog: a copy of {@code original}, the draft's table it was opened for, or a new one when that is
 * null. The table is kept rather than its place, as the draft may start again from the saved settings while the dialog
 * is open (a save in another tab, say), which can move the tables or leave this one out.
 */
interface Editing {
  original: HitLocationTable | null;
  table: HitLocationTable;
}

/**
 * Where {@code original} is in {@code tables}: the same table, or after the draft started again from the saved
 * settings, the one with its id; -1 when it is no longer there (or was never saved, and the draft started again).
 */
function placeOf(tables: readonly HitLocationTable[], original: HitLocationTable): number {
  const same = tables.indexOf(original);
  if (same >= 0) {
    return same;
  }
  return original.id === null ? -1 : tables.findIndex((t) => t.id === original.id);
}

/** A table project's table copied to a campaign that has one of its name, while the GM picks what to do. */
interface Copying extends TableClash {
  body: LibraryBody;
}

/**
 * GM: the campaign's hit point settings. Whether hit points are tracked; whether there is Total HP; and the hit
 * location tables, each with the die its locations are rolled with (or the dice of the ways they are, say melee and
 * ranged) and its locations, each hit by a range of its rolls (RuneQuest style), edited one at a time in a dialog. A PC or NPC uses one table, the first unless its sheet
 * picks another. Total HP without locations is D&D style. Edited as a draft and saved for the whole campaign; a table
 * added meanwhile (brought by a creature, say) joins the draft rather than starting it again. Tables of the linked
 * table projects are copied in, into the draft too.
 */
@Component({
  selector: 'app-hit-locations-editor',
  imports: [
    ReorderRow,
    ReorderHandle,
    SaveBar,
    Icon,
    HitLocationTableDialog,
    HitTableClashDialog,
    HitTablesFromProjects,
  ],
  template: `
    <label class="track">
      <input
        type="checkbox"
        [checked]="draft().enabled"
        (change)="draft.update((d) => ({ ...d, enabled: checkedOf($event) }))"
      />
      Track hit points
    </label>

    @if (draft().enabled) {
      <label class="track">
        <input
          type="checkbox"
          [checked]="draft().armorEnabled"
          (change)="draft.update((d) => ({ ...d, armorEnabled: checkedOf($event) }))"
        />
        Armor points
        <span class="aside"
          >({{ draft().hitLocationsUsed ? 'at each hit location' : 'for Total HP' }}, never below
          0)</span
        >
      </label>
      <label class="row total">
        <span class="handle-space">
          <input
            type="checkbox"
            [checked]="draft().totalHpUsed"
            (change)="setTotalHpUsed(checkedOf($event))"
          />
        </span>
        <span class="name-col">Total HP</span>
      </label>
      @if (draft().totalHpUsed && draft().hitLocationsUsed && anyLocation()) {
        <label class="reduce">
          <span class="handle-space"></span>
          <input
            type="checkbox"
            [checked]="draft().locationsReduceTotal"
            (change)="draft.update((d) => ({ ...d, locationsReduceTotal: checkedOf($event) }))"
          />
          Damage to a location also comes off Total HP
        </label>
      }
      <label class="row used head">
        <span class="handle-space">
          <input
            type="checkbox"
            [checked]="draft().hitLocationsUsed"
            (change)="draft.update((d) => ({ ...d, hitLocationsUsed: checkedOf($event) }))"
          />
        </span>
        <span class="name-col">Hit locations</span>
      </label>
      @if (draft().hitLocationsUsed) {
        <label
          class="option"
          title="A hit location rolled with the roll button in a table's figure: in the Dice log for all to see, or only in the figure"
        >
          <span class="handle-space"></span>
          <input
            type="checkbox"
            [checked]="draft().hitRollsInLog"
            (change)="draft.update((d) => ({ ...d, hitRollsInLog: checkedOf($event) }))"
          />
          Roll hit locations in the Dice log
        </label>
        <h4 class="tables-title">Hit Location Tables</h4>
        <p class="hint">
          A PC or NPC uses the first table unless its sheet picks another. Sheet and campaign
          settings files name the table.
        </p>
        <ul class="plain-list tables">
          @for (t of draft().tables; track $index; let i = $index) {
            <li
              class="row"
              [appReorderRow]="tableReorder"
              [reorderIndex]="i"
              [reorderCount]="draft().tables.length"
            >
              <app-reorder-handle [label]="'Move table ' + (t.name.trim() || 'without a name')" />
              <span
                class="name-col table-name ellipsis"
                [title]="t.name.trim() || 'Without a name'"
                >{{ t.name.trim() || 'Without a name' }}</span
              >
              <span class="aside">{{ diceOf(t) }}, {{ locationCount(t) }}</span>
              <span class="default">{{ i === 0 ? '(default)' : '' }}</span>
              <button
                type="button"
                class="icon"
                [attr.aria-label]="'Edit table ' + (t.name.trim() || 'without a name')"
                title="Edit the table"
                (click)="editTable(i)"
              >
                <app-icon name="edit" [size]="16" />
              </button>
              <button
                type="button"
                class="trash"
                [attr.aria-label]="'Delete table ' + (t.name.trim() || 'without a name')"
                title="Delete the table"
                (click)="removeTable(i)"
              >
                <app-icon name="trash" [size]="16" />
              </button>
            </li>
          } @empty {
            <li class="empty">No tables.</li>
          }
        </ul>
        <div class="add-table">
          <button
            type="button"
            [disabled]="draft().tables.length >= maxTables"
            (click)="addTable()"
          >
            Add table
          </button>
        </div>
        <app-hit-tables-from-projects
          [tables]="draft().tables"
          [totalHpUsed]="draft().totalHpUsed"
          (copied)="copyFromProject($event)"
        />
      }
    }

    <app-save-bar
      [dirty]="dirty()"
      [run]="saveRun"
      [problem]="problem()"
      (revert)="revert()"
      (save)="save()"
    ></app-save-bar>

    @if (editing(); as e) {
      <app-hit-location-table-dialog
        [table]="e.table"
        [adding]="e.original === null"
        [totalHpUsed]="draft().totalHpUsed"
        [otherNames]="otherNames()"
        (done)="finishEditing($event)"
        (cancelled)="editing.set(null)"
      />
    }
    @if (copying(); as c) {
      <app-hit-table-clash-dialog
        [clash]="c"
        [takenNames]="tableNames()"
        [room]="draft().tables.length < maxTables"
        (replaced)="replaceFromProject(c)"
        (copied)="copyFromProjectAs(c, $event)"
        (cancelled)="copying.set(null)"
      />
    }
  `,
  styles: `
    .track {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin-bottom: 0.6rem;
    }
    .head,
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .head {
      margin-bottom: 0.3rem;
    }
    .used {
      font-weight: 600;
      cursor: pointer;
    }
    .name-col {
      flex: 1;
      min-width: 0;
    }
    /* As wide as the reorder handle of the rows below. */
    .handle-space {
      display: inline-flex;
      justify-content: center;
      width: calc(16px + 2 * var(--space-xs) + 2px);
      flex-shrink: 0;
    }
    .total {
      margin-bottom: 0.3rem;
      font-weight: 600;
      cursor: pointer;
    }
    .tables-title {
      margin: var(--space-sm) 0 var(--space-xs);
    }
    .tables {
      margin: 0 0 var(--space-sm);
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .default {
      width: 4.5rem;
      flex-shrink: 0;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .add-table {
      margin-bottom: var(--space-md);
    }
    .reduce,
    .option {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin: 0 0 0.6rem;
      cursor: pointer;
    }
    li.empty {
      color: var(--muted);
    }
    .hint {
      margin: 0 0 var(--space-sm);
    }
    .aside {
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
})
export class HitLocationsEditor {
  private readonly board = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);
  private readonly confirm = inject(ConfirmService);
  private readonly library = inject(CreatureLibrary);
  private readonly notices = inject(NoticeService);

  protected readonly maxTables = MAX_HIT_LOCATION_TABLES;

  /**
   * The hit point settings as saved and as edited. Tables added at the end of the saved ones, with nothing else
   * changed, join a draft with changes of its own (each unless it has one of the name), so that a creature bringing
   * its table along loses the GM no edits.
   */
  private readonly hitPoints = new CampaignDraft<HitPoints>(
    () => this.board.board()?.hitPoints ?? NO_HIT_POINTS,
    (stored) => this.copy(stored),
    (draft, before, now) => {
      const added = addedTables(before, now);
      return added && withAddedTables(draft, this.copy({ ...now, tables: added }).tables);
    },
  );
  /**
   * The settings being edited; starts again from the saved ones whenever those change, but for tables added meanwhile.
   */
  protected readonly draft = this.hitPoints.draft;
  protected readonly anyLocation = computed(() =>
    this.draft().tables.some((t) => t.locations.length),
  );
  protected readonly editing = signal<Editing | null>(null);
  /** The names of the tables other than the one in the dialog. */
  protected readonly otherNames = computed(() => {
    const original = this.editing()?.original ?? null;
    const tables = this.draft().tables;
    const index = original ? placeOf(tables, original) : -1;
    return tables.filter((_, i) => i !== index).map((t) => t.name);
  });
  protected readonly saveRun = new SaveRun();
  /** A table project's table being copied over the campaign's of its name, while the GM picks what to do. */
  protected readonly copying = signal<Copying | null>(null);
  protected readonly tableNames = computed(() => this.draft().tables.map((t) => t.name));

  protected readonly tableReorder = new RowReorder(
    'application/x-rrpg-hit-location-table',
    (from, to) => this.draft.update((d) => ({ ...d, tables: moveItem(d.tables, from, to) })),
  );

  protected readonly dirty = this.hitPoints.dirty;

  /** Why the draft cannot be saved, or null; a problem in a table names it when there are several. */
  protected readonly problem = computed(() => {
    const draft = this.draft();
    if (draft.enabled && !draft.totalHpUsed && !draft.hitLocationsUsed) {
      return 'Use Total HP or hit locations.';
    }
    if (draft.enabled && !draft.totalHpUsed && !this.anyLocation()) {
      return 'Use Total HP or add a hit location.';
    }
    const names = new Set<string>();
    for (const table of draft.tables) {
      const name = table.name.trim();
      if (!name) {
        return 'Every table needs a name.';
      }
      if (names.has(name.toLowerCase())) {
        return `There are two tables called ${name}.`;
      }
      names.add(name.toLowerCase());
      const problem = tableProblem(table, draft.totalHpUsed);
      if (problem) {
        return draft.tables.length > 1 ? `${name}: ${problem}` : problem;
      }
    }
    return null;
  });

  protected readonly diceOf = diceText;
  protected readonly locationCount = locationsText;

  /**
   * Copy to campaign of a table project's table, into the draft: after the campaign's tables, or, when it has one of
   * the name, as the GM picks (Replace or Copy as…). A copy is the campaign's own: later changes in Tables leave it.
   */
  protected async copyFromProject(body: LibraryBody): Promise<void> {
    const draft = this.draft();
    const name = body.table.name.trim();
    const existing = draft.tables.find((t) => t.name.trim().toLowerCase() === name.toLowerCase());
    if (!existing) {
      if (draft.tables.length >= MAX_HIT_LOCATION_TABLES) {
        this.notices.warning(
          `The campaign has as many hit location tables as it may (${MAX_HIT_LOCATION_TABLES}): delete one to copy ${name}.`,
        );
        return;
      }
      this.draft.update((d) => ({ ...d, tables: [...d.tables, campaignCopy(body.table, d)] }));
      this.saveRun.error.set(null);
      this.notices.info(
        `Copied ${name} from ${body.project}; Save keeps it. Later changes in Tables don't change this copy.`,
      );
      return;
    }
    if (sameTable(existing, body.table, draft.totalHpUsed)) {
      this.notices.info(`The campaign's ${existing.name.trim()} is the same as ${body.project}'s.`);
      return;
    }
    // The HP PCs and NPCs have at each location Replace would take away.
    await this.board
      .ensureSheets(this.board.board()?.maps.flatMap((m) => m.tokens.map((t) => t.id)) ?? [])
      .catch(() => undefined);
    const sheets = this.board.sheets();
    const { lost } = replacedTable(existing, body.table, draft.totalHpUsed);
    this.copying.set({
      body,
      existing,
      project: body.project,
      lost: lost.map((l) => ({ name: l.name.trim(), holders: l.id ? holdersAt(sheets, l.id) : 0 })),
    });
  }

  /** Replace: the project's table in the place of the campaign's, its matching locations keeping their HP. */
  protected replaceFromProject(copying: Copying): void {
    this.copying.set(null);
    const index = placeOf(this.draft().tables, copying.existing);
    if (index < 0) {
      this.saveRun.error.set(
        `The table ${copying.existing.name.trim()} is no longer in the settings (changed meanwhile, in another tab say), so nothing was replaced.`,
      );
      return;
    }
    this.draft.update((d) => ({
      ...d,
      tables: d.tables.map((t, i) =>
        i === index ? replacedTable(t, copying.body.table, d.totalHpUsed).table : t,
      ),
    }));
    this.saveRun.error.set(null);
    this.notices.info(
      `Replaced ${copying.existing.name.trim()} with ${copying.body.project}'s; Save keeps it, Revert undoes it.`,
    );
  }

  /** Copy as…: the project's table under another name, after the campaign's tables. */
  protected copyFromProjectAs(copying: Copying, name: string): void {
    this.copying.set(null);
    this.draft.update((d) => ({
      ...d,
      tables: [...d.tables, { ...campaignCopy(copying.body.table, d), name }],
    }));
    this.saveRun.error.set(null);
    this.notices.info(
      `Copied ${copying.body.table.name.trim()} from ${copying.body.project} as ${name}; Save keeps it.`,
    );
  }

  protected editTable(index: number): void {
    const original = this.draft().tables[index];
    this.editing.set({ original, table: original });
  }

  /** A new table starts without locations on a D20, with Total HP in the corner when Total HP is used. */
  protected addTable(): void {
    this.editing.set({
      original: null,
      table: {
        id: null,
        name: '',
        rolls: onlyRoll(20),
        locations: [],
        totalBox: this.draft().totalHpUsed ? freeSpot(2, 2, []) : null,
        rollBox: null,
      },
    });
  }

  /**
   * Puts the dialog's table in the draft: in the place of the table it was opened for, wherever that is now, or at the
   * end when it is new. When the table it was opened for is no longer in the draft (deleted in another tab, say), its
   * changes are not kept, and the GM is told so rather than another table being replaced.
   */
  protected finishEditing(table: HitLocationTable): void {
    const original = this.editing()?.original ?? null;
    this.editing.set(null);
    if (original === null) {
      this.draft.update((d) => ({ ...d, tables: [...d.tables, table] }));
      this.saveRun.error.set(null);
      return;
    }
    const index = placeOf(this.draft().tables, original);
    if (index < 0) {
      this.saveRun.error.set(
        `The table ${original.name.trim()} is no longer in the settings (changed meanwhile, in another tab say), ` +
          'so the changes to it were not kept.',
      );
      return;
    }
    this.draft.update((d) => ({
      ...d,
      tables: d.tables.map((t, i) => (i === index ? table : t)),
    }));
    this.saveRun.error.set(null);
  }

  /** A saved table is only deleted once the GM agrees, as PCs and NPCs may use it. */
  protected async removeTable(index: number): Promise<void> {
    const draft = this.draft();
    const table = draft.tables[index];
    if (table.id) {
      const name = this.storedName(table.id) ?? table.name.trim();
      const rest = draft.tables.filter((_, i) => i !== index);
      const first = rest[0]?.name.trim();
      const fallback = first
        ? `PCs and NPCs using it go over to ${first}`
        : 'PCs and NPCs using it have no hit locations';
      const agreed = await this.confirm.ask({
        heading: `Delete the table ${name}?`,
        message: `${fallback} once saved; their HP in it are kept should it come back.`,
        confirmLabel: 'Delete',
      });
      if (!agreed) {
        return;
      }
    }
    // By the table rather than its place: should the draft have started again from a save in another tab while the
    // GM was asked, the table is no longer in it and nothing is deleted.
    this.draft.update((d) => ({ ...d, tables: d.tables.filter((t) => t !== table) }));
    this.saveRun.error.set(null);
  }

  /** Total HP gets a box in the first free spot of each figure when it is turned on, and loses them when turned off. */
  protected setTotalHpUsed(used: boolean): void {
    this.draft.update((d) => ({
      ...d,
      totalHpUsed: used,
      tables: d.tables.map((t) => ({
        ...t,
        totalBox: used
          ? (t.totalBox ?? freeSpot(2, 2, t.locations) ?? freeSpot(1, 1, t.locations))
          : null,
      })),
    }));
  }

  protected revert(): void {
    this.hitPoints.revert();
    this.saveRun.error.set(null);
  }

  /**
   * Renaming a saved table needs the GM's word: files that name it by its old name use the first table instead, and so
   * do the NPCs added from campaign creatures whose forms name it, which the question names.
   */
  protected async save(): Promise<void> {
    const draft = this.draft();
    const renamed = draft.tables
      .map((t) => ({ from: t.id ? this.storedName(t.id) : null, to: t.name.trim() }))
      .filter((r) => r.from !== null && r.from !== r.to);
    if (
      renamed.length &&
      !(await this.confirm.ask({
        heading: `Rename ${renamed.map((r) => `${r.from} to ${r.to}`).join(', ')}?`,
        message:
          'Sheet and campaign settings files with the old name will not find the table.' +
          (await this.creaturesNaming(renamed.map((r) => r.from!))),
        confirmLabel: 'Save and rename',
      }))
    ) {
      return;
    }
    await this.saveRun.run(
      () =>
        this.campaignCommands.saveHitPoints({
          ...draft,
          tables: draft.tables.map((t) => ({
            ...t,
            name: t.name.trim(),
            locations: t.locations.map((l) => ({ ...l, name: l.name.trim() })),
            totalBox: draft.totalHpUsed ? t.totalBox : null,
          })),
        }),
      'Could not save the hit points.',
    );
  }

  protected readonly checkedOf = checkedOf;

  /**
   * " The campaign creatures Kentaur and Serpent name it too: …", for the creatures whose forms name one of the tables;
   * empty when none does (or the creatures cannot be read).
   */
  private async creaturesNaming(names: readonly string[]): Promise<string> {
    const keys = new Set(names.map((n) => n.toLowerCase()));
    const creatures = this.library.loaded()
      ? this.library.creatures()
      : await this.library.load().catch(() => []);
    const using = creatures
      .filter((c) => keys.has(formTableName(c.form).toLowerCase()))
      .map((c) => c.name);
    if (!using.length) {
      return '';
    }
    const list =
      using.length === 1 ? using[0] : `${using.slice(0, -1).join(', ')} and ${using.at(-1)}`;
    const one = using.length === 1;
    return ` The campaign creature${one ? '' : 's'} ${list} name${one ? 's' : ''} it by the old name: change ${one ? 'its form' : 'their forms'} to keep using it.`;
  }

  private storedName(id: string): string | null {
    const table = this.hitPoints.stored().tables.find((t) => t.id === id);
    return table ? table.name.trim() : null;
  }

  private copy(hitPoints: HitPoints): HitPoints {
    return {
      ...hitPoints,
      locationsReduceTotal: hitPoints.locationsReduceTotal ?? false,
      armorEnabled: hitPoints.armorEnabled ?? false,
      hitRollsInLog: hitPoints.hitRollsInLog ?? true,
      tables: hitPoints.tables.map((t) => ({
        ...t,
        totalBox: t.totalBox ?? null,
        rollBox: t.rollBox ?? null,
        locations: t.locations.map((l) => ({ ...l, box: l.box ?? null })),
      })),
    };
  }
}
