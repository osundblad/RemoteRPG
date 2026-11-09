import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { freeSpot } from '../core/hit-figure';
import { DEFAULT_TABLE_NAME } from '../core/hit-tables';
import { HitLocationTable, HitPoints } from '../core/models';
import { Icon } from '../ui/icon';
import { moveItem, RowReorder } from '../ui/row-reorder';
import { HitLocationTableDialog, tableProblem } from './hit-location-table-dialog';

/** The server takes at most this many hit location tables. */
export const MAX_HIT_LOCATION_TABLES = 12;

const NO_HIT_POINTS: HitPoints = {
  enabled: false,
  totalHpUsed: true,
  hitLocationsUsed: true,
  tables: [{ id: null, name: DEFAULT_TABLE_NAME, die: 20, locations: [], totalBox: null }],
  locationsReduceTotal: false,
  armorEnabled: false,
};

/** The table in the dialog: a copy of the one at {@code index}, or a new one when the index is null. */
interface Editing {
  index: number | null;
  table: HitLocationTable;
}

/**
 * GM: the campaign's hit point settings. Whether hit points are tracked; whether there is Total HP; and the hit
 * location tables, each with the die its locations are rolled with and its locations, each hit by a range of its
 * rolls (RuneQuest style), edited one at a time in a dialog. A PC or NPC uses one table, the first unless its sheet
 * picks another. Total HP without locations is D&D style. Edited as a draft and saved for the whole campaign.
 */
@Component({
  selector: 'app-hit-locations-editor',
  imports: [Icon, HitLocationTableDialog],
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
        <h4 class="tables-title">Hit Location Tables</h4>
        <p class="hint">
          A PC or NPC uses the first table unless its sheet picks another. Sheet and campaign
          settings files name the table.
        </p>
        <ul class="tables">
          @for (t of draft().tables; track $index; let i = $index) {
            <li
              #tableRow
              class="row"
              [class.drop-before]="
                tableReorder.dropAt()?.index === i && !tableReorder.dropAt()?.after
              "
              [class.drop-after]="
                tableReorder.dropAt()?.index === i && tableReorder.dropAt()?.after
              "
              (dragover)="tableReorder.over($event, i)"
              (dragleave)="tableReorder.leave($event)"
              (drop)="tableReorder.drop($event, i)"
            >
              <button
                type="button"
                class="icon handle"
                draggable="true"
                data-reorder-handle
                [attr.aria-label]="'Move table ' + (t.name.trim() || 'without a name')"
                title="Drag, or Alt+Up/Down, to move"
                (dragstart)="tableReorder.start($event, i, tableRow)"
                (dragend)="tableReorder.end()"
                (keydown)="tableReorder.key($event, i, draft().tables.length)"
              >
                <app-icon name="grip" [size]="16" />
              </button>
              <span class="name-col table-name">{{ t.name.trim() || 'Without a name' }}</span>
              <span class="aside">D{{ t.die }}, {{ locationCount(t) }}</span>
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
                class="icon"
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
      }
    }

    <div class="actions">
      <span class="spacer"></span>
      @if (problem(); as text) {
        <span class="problem" role="status">{{ text }}</span>
      } @else if (error(); as text) {
        <span class="problem" role="alert">{{ text }}</span>
      } @else if (saved() && !dirty()) {
        <span class="saved" role="status">Saved</span>
      }
      <button type="button" [disabled]="!dirty() || saving()" (click)="revert()">Revert</button>
      <button
        type="button"
        class="primary"
        [disabled]="!dirty() || !!problem() || saving()"
        (click)="save()"
      >
        {{ saving() ? 'Saving...' : 'Save' }}
      </button>
    </div>

    @if (editing(); as e) {
      <app-hit-location-table-dialog
        [table]="e.table"
        [adding]="e.index === null"
        [totalHpUsed]="draft().totalHpUsed"
        [otherNames]="otherNames()"
        (done)="finishEditing($event)"
        (cancelled)="editing.set(null)"
      />
    }
  `,
  styles: `
    .track {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      margin-bottom: 0.6rem;
    }
    .head,
    .row {
      display: flex;
      align-items: center;
      gap: 0.4rem;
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
    .table-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .handle-space {
      display: inline-flex;
      justify-content: center;
      width: calc(16px + 0.6rem);
      flex-shrink: 0;
    }
    .total {
      margin-bottom: 0.3rem;
      font-weight: 600;
      cursor: pointer;
    }
    .tables-title {
      margin: 0.5rem 0 0.25rem;
    }
    .tables {
      list-style: none;
      margin: 0 0 0.5rem;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    .default {
      width: 4.5rem;
      flex-shrink: 0;
      color: var(--muted);
      font-size: 0.85rem;
    }
    .add-table {
      margin-bottom: 0.75rem;
    }
    li.drop-before {
      box-shadow: 0 -2px 0 var(--accent);
    }
    li.drop-after {
      box-shadow: 0 2px 0 var(--accent);
    }
    .reduce {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      margin: 0 0 0.6rem;
      cursor: pointer;
    }
    li.empty {
      color: var(--muted);
    }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.3rem;
    }
    .handle {
      cursor: grab;
      color: var(--muted);
    }
    .hint {
      margin: 0 0 0.5rem;
      color: var(--muted);
      font-size: 0.85rem;
    }
    .aside {
      color: var(--muted);
      font-size: 0.85rem;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .spacer {
      flex: 1;
    }
    .problem {
      color: #ff8a80;
      font-size: 0.9rem;
    }
    .saved {
      color: #46c46a;
      font-size: 0.9rem;
    }
  `,
})
export class HitLocationsEditor {
  private readonly board = inject(BoardStore);

  protected readonly maxTables = MAX_HIT_LOCATION_TABLES;

  private readonly stored = computed<HitPoints>(
    () => this.board.board()?.hitPoints ?? NO_HIT_POINTS,
  );
  /** The settings being edited; starts again from the saved ones whenever those change. */
  protected readonly draft = linkedSignal<HitPoints>(() => this.copy(this.stored()));
  protected readonly anyLocation = computed(() =>
    this.draft().tables.some((t) => t.locations.length),
  );
  protected readonly editing = signal<Editing | null>(null);
  /** The names of the tables other than the one in the dialog. */
  protected readonly otherNames = computed(() => {
    const index = this.editing()?.index;
    return this.draft()
      .tables.filter((_, i) => i !== index)
      .map((t) => t.name);
  });
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly tableReorder = new RowReorder(
    'application/x-rrpg-hit-location-table',
    (from, to) => this.draft.update((d) => ({ ...d, tables: moveItem(d.tables, from, to) })),
  );

  protected readonly dirty = computed(
    () => JSON.stringify(this.draft()) !== JSON.stringify(this.copy(this.stored())),
  );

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

  protected locationCount(table: HitLocationTable): string {
    const n = table.locations.length;
    return n === 1 ? '1 location' : `${n} locations`;
  }

  protected editTable(index: number): void {
    this.editing.set({ index, table: this.draft().tables[index] });
  }

  /** A new table starts without locations on a D20, with Total HP in the corner when Total HP is used. */
  protected addTable(): void {
    this.editing.set({
      index: null,
      table: {
        id: null,
        name: '',
        die: 20,
        locations: [],
        totalBox: this.draft().totalHpUsed ? freeSpot(2, 2, []) : null,
      },
    });
  }

  protected finishEditing(table: HitLocationTable): void {
    const index = this.editing()?.index ?? null;
    this.draft.update((d) => ({
      ...d,
      tables:
        index === null ? [...d.tables, table] : d.tables.map((t, i) => (i === index ? table : t)),
    }));
    this.editing.set(null);
    this.error.set(null);
  }

  /** A saved table is only deleted once the GM agrees, as PCs and NPCs may use it. */
  protected removeTable(index: number): void {
    const draft = this.draft();
    const table = draft.tables[index];
    if (table.id) {
      const name = this.storedName(table.id) ?? table.name.trim();
      const rest = draft.tables.filter((_, i) => i !== index);
      const first = rest[0]?.name.trim();
      const fallback = first
        ? `PCs and NPCs using it go over to ${first}`
        : 'PCs and NPCs using it have no hit locations';
      if (
        !confirm(
          `Delete the table ${name}? ${fallback} once saved; their HP in it are kept should it come back.`,
        )
      ) {
        return;
      }
    }
    this.draft.update((d) => ({ ...d, tables: d.tables.filter((_, i) => i !== index) }));
    this.error.set(null);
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
    this.draft.set(this.copy(this.stored()));
    this.error.set(null);
  }

  /** Renaming a saved table needs the GM's word: files that name it by its old name use the first table instead. */
  protected async save(): Promise<void> {
    const draft = this.draft();
    const renamed = draft.tables
      .map((t) => ({ from: t.id ? this.storedName(t.id) : null, to: t.name.trim() }))
      .filter((r) => r.from !== null && r.from !== r.to);
    if (
      renamed.length &&
      !confirm(
        `Rename ${renamed.map((r) => `${r.from} to ${r.to}`).join(', ')}? Sheet and campaign ` +
          'settings files with the old name will not find the table.',
      )
    ) {
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.board.saveHitPoints({
        ...draft,
        tables: draft.tables.map((t) => ({
          ...t,
          name: t.name.trim(),
          locations: t.locations.map((l) => ({ ...l, name: l.name.trim() })),
          totalBox: draft.totalHpUsed ? t.totalBox : null,
        })),
      });
      this.saved.set(true);
    } catch (e) {
      this.error.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : 'Could not save the hit points.',
      );
    } finally {
      this.saving.set(false);
    }
  }

  protected checkedOf(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  private storedName(id: string): string | null {
    const table = this.stored().tables.find((t) => t.id === id);
    return table ? table.name.trim() : null;
  }

  private copy(hitPoints: HitPoints): HitPoints {
    return {
      ...hitPoints,
      locationsReduceTotal: hitPoints.locationsReduceTotal ?? false,
      armorEnabled: hitPoints.armorEnabled ?? false,
      tables: hitPoints.tables.map((t) => ({
        ...t,
        totalBox: t.totalBox ?? null,
        locations: t.locations.map((l) => ({ ...l, box: l.box ?? null })),
      })),
    };
  }
}
