import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { CreatureLibrary } from '../core/creature-library';
import { GeneratorApiService } from '../core/generator-api.service';
import { LimitsService, megabytes, megabytesUp } from '../core/limits';
import { CampaignTableProject, Creature, DerivedValue } from '../core/models';
import { valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { moveItem, ReorderHandle, ReorderRow, RowReorder } from '../ui/row-reorder';
import { SaveBar } from '../ui/save-bar';
import { SaveRun } from '../ui/save-run';
import { CampaignDraft } from './campaign-draft';

/** The campaign links at most this many table projects; the server's limit. */
export const MAX_TABLES_PROJECTS = 10;

/** A table project to choose from. */
interface ProjectChoice {
  id: string;
  name: string;
}

/** A table name that two or more of the linked projects have, which a derived value rolls. */
export interface Shadowed {
  table: string;
  /** The projects that have it, highest up first: derived values roll the first one's. */
  projects: string[];
}

/**
 * The tables two or more of the projects have, of those a derived value's formula rolls ({@code $[name ...]}): of
 * tables with the same name, derived values roll the one of the project highest up, so the others are not rolled.
 */
export function shadowedTables(
  projects: readonly CampaignTableProject[],
  derived: readonly DerivedValue[],
): Shadowed[] {
  const owners = new Map<string, string[]>();
  for (const project of projects) {
    for (const table of new Set(project.tables)) {
      owners.set(table, [...(owners.get(table) ?? []), project.name ?? 'a project that is gone']);
    }
  }
  const rolled = (table: string) => derived.some((d) => rollsTable(d.formula, table));
  return [...owners]
    .filter(([table, names]) => names.length > 1 && rolled(table))
    .map(([table, names]) => ({ table, projects: names }));
}

/** Whether a formula or form rolls the table ({@code $[name ...]}, {@code $[name.part]}), not one whose name starts so. */
export function rollsTable(text: string, table: string): boolean {
  const name = table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\$\\[\\s*${name}(?=[\\s\\].])`).test(text);
}

/** A project taken off the list, and the creatures that roll tables of it which no project left has. */
export interface Unrolled {
  project: string;
  creatures: string[];
}

/**
 * The projects linked but not chosen, with the creatures whose forms roll their tables: once they are saved off the
 * list, those creatures can't be rolled (a table that a project still chosen has is rolled from that one).
 */
export function unrolledCreatures(
  linked: readonly CampaignTableProject[],
  chosen: readonly string[],
  creatures: readonly Creature[],
): Unrolled[] {
  const kept = new Set(chosen);
  const keptTables = new Set(linked.filter((p) => kept.has(p.id)).flatMap((p) => p.tables));
  return linked
    .filter((p) => !kept.has(p.id))
    .map((p) => {
      const lost = p.tables.filter((t) => !keptTables.has(t));
      return {
        project: p.name ?? 'a project that is gone',
        creatures: creatures
          .filter((c) => lost.some((t) => rollsTable(c.form, t)))
          .map((c) => c.name),
      };
    })
    .filter((u) => u.creatures.length);
}

/**
 * GM: the random-table projects linked to the campaign, in order. Derived values roll their tables (of tables with
 * the same name, the project highest up counts), and their NPC forms are offered in the creature library and + NPC,
 * rolled each time; linking a project lets every GM of the campaign roll it, whoever owns it. Edited as a draft.
 */
@Component({
  selector: 'app-campaign-table-projects-editor',
  imports: [ReorderRow, ReorderHandle, SaveBar, Icon],
  template: `
    <p class="hint">
      Derived value formulas roll the tables of these projects (<code>$[table ...]</code>), and
      their NPC forms are offered under Creatures and in + NPC on the board, rolled anew for each
      NPC; their hit location tables are offered under Hit points, and NPCs whose forms name one the
      campaign lacks bring it along. Every GM of the campaign can roll them, whoever owns the
      project. Of tables with the same name, derived values roll the one of the project highest up.
    </p>
    <ul class="plain-list tables-list" aria-label="Table projects">
      @for (id of tablesDraft(); track $index; let i = $index) {
        <li
          [appReorderRow]="tablesReorder"
          [reorderIndex]="i"
          [reorderCount]="tablesDraft().length"
        >
          <app-reorder-handle [label]="'Move ' + projectName(id)" />
          <select
            class="name"
            aria-label="Table project"
            title="A table project linked to the campaign"
            (change)="setTables(i, valueOf($event))"
          >
            @if (!id) {
              <option value="" selected>Choose a project...</option>
            }
            @for (group of choicesFor(i); track group.label) {
              <optgroup [label]="group.label">
                @for (project of group.projects; track project.id) {
                  <option [value]="project.id" [selected]="project.id === id">
                    {{ project.name }}
                  </option>
                }
              </optgroup>
            }
          </select>
          <button
            type="button"
            class="trash"
            [attr.aria-label]="'Remove ' + projectName(id)"
            title="Remove from the list"
            (click)="removeTables(i)"
          >
            <app-icon name="trash" [size]="16" />
          </button>
        </li>
      } @empty {
        <li class="empty">None</li>
      }
    </ul>
    @if (tooLarge(); as size) {
      <p class="hint" role="status">
        ⚠ These projects' tables are {{ size.now }} MB together and can be at most
        {{ size.most }} MB: values that roll a table are not worked out, and creatures that roll one
        can't be rolled.
      </p>
    }
    @for (u of unrolled(); track u.project) {
      <p class="hint" role="status">
        ⚠ {{ creaturesText(u.creatures) }} tables of {{ u.project }}, and can't be rolled or added
        from + NPC without it.
      </p>
    }
    @for (s of shadowed(); track s.table) {
      <p class="hint" role="status">
        ⚠ {{ s.projects.join(' and ') }} {{ s.projects.length === 2 ? 'both' : 'all' }} have a table
        named {{ s.table }}: derived values roll {{ s.projects[0] }}'s, the one highest up.
      </p>
    }
    <app-save-bar
      [dirty]="tables.dirty()"
      [run]="saveRun"
      [problem]="problem()"
      (revert)="revert()"
      (save)="save()"
    >
      <button
        type="button"
        [disabled]="tablesDraft().length >= maxTablesProjects"
        (click)="addTables()"
      >
        Add table project
      </button>
    </app-save-bar>
  `,
  styles: `
    .hint {
      margin: 0 0 var(--space-sm);
    }
    .tables-list {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      margin: 0 0 var(--space-md);
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    li.empty {
      color: var(--muted);
    }
    .name {
      flex: 1;
      min-width: 0;
    }
  `,
})
export class CampaignTableProjectsEditor {
  private readonly board = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);
  private readonly generator = inject(GeneratorApiService);
  private readonly library = inject(CreatureLibrary);

  constructor() {
    this.generator.myProjects().subscribe({
      next: (mine) => this.ownProjects.set(mine.projects),
      error: () => this.ownProjects.set([]),
    });
    this.generator.searchPublic('').subscribe({
      next: (found) => this.publicProjects.set(found),
      error: () => this.publicProjects.set([]),
    });
    // The linked projects' tables, read again whenever the campaign links others.
    effect(() => {
      this.board.board()?.tablesProjectIds?.join(',');
      untracked(() => void this.library.loadProjects().catch(() => undefined));
    });
  }

  private readonly limits = inject(LimitsService).limits;
  /** The megabytes of the saved projects' tables, and the most there can be, when they are above it. */
  protected readonly tooLarge = computed(() => {
    const most = this.limits().campaignTableBytes;
    const now = this.library.projects().reduce((sum, p) => sum + (p.tableBytes ?? 0), 0);
    return now > most ? { now: megabytesUp(now), most: megabytes(most) } : null;
  });

  protected readonly maxTablesProjects = MAX_TABLES_PROJECTS;
  /** The table projects as saved and as chosen. */
  protected readonly tables = new CampaignDraft<string[]>(
    () => this.board.board()?.tablesProjectIds ?? [],
    (ids) => [...ids],
  );
  /** The table projects being chosen, in order; starts again from the saved ones whenever they change. */
  protected readonly tablesDraft = this.tables.draft;
  /** The GM's own table projects (none without a sign-in). */
  private readonly ownProjects = signal<readonly ProjectChoice[]>([]);
  /** Other game masters' public table projects. */
  private readonly publicProjects = signal<readonly ProjectChoice[]>([]);

  /** The tables the projects chosen have under the same name, which the derived values roll: in the order chosen. */
  protected readonly shadowed = computed(() => {
    const linked = new Map(this.library.projects().map((p) => [p.id, p]));
    return shadowedTables(
      this.tablesDraft().flatMap((id) => linked.get(id) ?? []),
      this.board.board()?.derivedValues ?? [],
    );
  });

  /** A project's name: one linked by someone else and not public is named as the campaign reads it, if it can. */
  protected projectName(id: string): string {
    if (!id) {
      return 'table project';
    }
    return (
      [...this.ownProjects(), ...this.publicProjects()].find((p) => p.id === id)?.name ??
      this.library.projects().find((p) => p.id === id)?.name ??
      'A linked project (not yours)'
    );
  }

  /**
   * The projects row {@code index} can be set to, by group: the GM's own and public ones not chosen in another row,
   * and the row's own project when it is neither.
   */
  protected choicesFor(index: number): { label: string; projects: readonly ProjectChoice[] }[] {
    const list = this.tablesDraft();
    const current = list[index];
    const elsewhere = new Set(list.filter((_, i) => i !== index));
    const own = this.ownProjects().filter((p) => !elsewhere.has(p.id));
    const ownIds = new Set(this.ownProjects().map((p) => p.id));
    const shared = this.publicProjects().filter((p) => !ownIds.has(p.id) && !elsewhere.has(p.id));
    const groups = [
      { label: 'Your projects', projects: own },
      { label: 'Public projects', projects: shared },
    ];
    if (current && ![...own, ...shared].some((p) => p.id === current)) {
      groups.push({
        label: 'Linked',
        projects: [{ id: current, name: this.projectName(current) }],
      });
    }
    return groups.filter((g) => g.projects.length);
  }

  /** Adds a row to choose a project in. */
  protected addTables(): void {
    this.tablesDraft.update((list) => [...list, '']);
    this.saveRun.error.set(null);
  }

  protected setTables(index: number, id: string): void {
    this.tablesDraft.update((list) => list.map((p, i) => (i === index ? id : p)));
    this.saveRun.error.set(null);
  }

  /** Takes a project off the list; the creatures are read, if they have not been, to say which roll its tables. */
  protected removeTables(index: number): void {
    this.tablesDraft.update((list) => list.filter((_, i) => i !== index));
    this.saveRun.error.set(null);
    if (!this.library.loaded()) {
      void this.library.load().catch(() => undefined);
    }
  }

  /** The linked projects the list drops whose tables creatures roll, and those creatures. */
  protected readonly unrolled = computed(() =>
    unrolledCreatures(this.library.projects(), this.tablesDraft(), this.library.creatures()),
  );

  /** "Orch rolls", "Orch and Bandit roll", "Orch and 2 other creatures roll". */
  protected creaturesText(names: readonly string[]): string {
    if (names.length === 1) {
      return `${names[0]} rolls`;
    }
    return names.length === 2
      ? `${names[0]} and ${names[1]} roll`
      : `${names[0]} and ${names.length - 1} other creatures roll`;
  }

  protected readonly tablesReorder = new RowReorder(
    'application/x-rrpg-tables-project',
    (from, to) => this.tablesDraft.update((list) => moveItem(list, from, to)),
  );
  protected readonly saveRun = new SaveRun();

  /** Why the draft cannot be saved, or null. */
  protected readonly problem = computed(() =>
    this.tablesDraft().includes('') ? 'Choose a project in every row.' : null,
  );

  protected revert(): void {
    this.tables.revert();
    this.saveRun.error.set(null);
  }

  /**
   * Saves the projects. They are saved with the derived values (which must still find their tables), sent as saved:
   * the same list, so a derived value being edited stays as it is.
   */
  protected async save(): Promise<void> {
    const board = this.board.board();
    await this.saveRun.run(
      () =>
        this.campaignCommands.saveCampaignStats(
          [...(board?.stats ?? [])],
          undefined,
          (board?.derivedValues ?? []) as DerivedValue[],
          this.tablesDraft(),
        ),
      'Could not save the table projects.',
    );
  }

  protected readonly valueOf = valueOf;
}
