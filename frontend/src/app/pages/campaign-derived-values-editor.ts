import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  ElementRef,
  inject,
  linkedSignal,
  signal,
  viewChildren,
} from '@angular/core';
import { BoardStore } from '../core/board.store';
import { GeneratorApiService } from '../core/generator-api.service';
import { DERIVED_SECTIONS, DerivedSection, DerivedValue } from '../core/models';
import { Icon } from '../ui/icon';
import { moveItem, RowReorder } from '../ui/row-reorder';
import { MAX_STAT_NAME } from './campaign-stats-editor';

/** The server takes at most this many derived values. */
export const MAX_DERIVED_VALUES = 20;
/** Derived values roll on the tables of at most this many projects; the server's limit. */
export const MAX_TABLES_PROJECTS = 10;

/** A table project to choose under Tables from. */
interface ProjectChoice {
  id: string;
  name: string;
}

const SECTION_LABELS: Record<DerivedSection, string> = {
  stats: 'Stats',
  skills: 'Skills',
  hp: 'Hit points',
  gear: 'Gear',
  weapons: 'Weapons',
};

/**
 * GM: the values every sheet shows worked out from its stats, and the table projects (in order) their formulas may
 * roll on. Edited as a draft and saved for the whole campaign, apart from the stats.
 */
@Component({
  selector: 'app-campaign-derived-values-editor',
  imports: [Icon],
  template: `
    <p class="hint">
      Shown on every sheet, at the end of a section, worked out from the sheet's stats as they are
      now (with temporary changes and gear): <code>{{ example }}</code
      >. Read stats as <code>$ABBR</code>; <code>cond ? a : b</code> chooses, and
      <code>$[table value=$STY+$STO]</code> rolls a table of the projects below as forms do (a range
      table: a sheet's values roll no dice). Of tables with the same name, the one of the project
      highest up counts.
    </p>
    <div class="tables" role="group" aria-label="Tables from">
      <span>Tables from</span>
      <ul class="tables-list" aria-label="Tables projects">
        @for (id of tablesDraft(); track $index; let i = $index) {
          <li
            #tablesRow
            [class.drop-before]="
              tablesReorder.dropAt()?.index === i && !tablesReorder.dropAt()?.after
            "
            [class.drop-after]="
              tablesReorder.dropAt()?.index === i && tablesReorder.dropAt()?.after
            "
            (dragover)="tablesReorder.over($event, i)"
            (dragleave)="tablesReorder.leave($event)"
            (drop)="tablesReorder.drop($event, i)"
          >
            <button
              type="button"
              class="icon handle"
              draggable="true"
              data-reorder-handle
              [attr.aria-label]="'Move ' + projectName(id)"
              title="Drag, or Alt+Up/Down, to move"
              (dragstart)="tablesReorder.start($event, i, tablesRow)"
              (dragend)="tablesReorder.end()"
              (keydown)="tablesReorder.key($event, i, tablesDraft().length)"
            >
              <app-icon name="grip" [size]="16" />
            </button>
            <select
              class="name"
              aria-label="Tables project"
              title="A table project whose tables the derived values may roll on"
              (change)="setTables(i, valueOf($event))"
            >
              @if (!id) {
                <option value="" selected>Choose a project…</option>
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
              class="icon"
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
      <button
        type="button"
        [disabled]="tablesDraft().length >= maxTablesProjects"
        (click)="addTables()"
      >
        Add tables project
      </button>
    </div>
    <ul class="derived">
      @for (value of derivedDraft(); track $index; let i = $index) {
        <li>
          <input
            #derivedName
            type="text"
            class="name"
            aria-label="Derived value name"
            placeholder="Name"
            [maxLength]="maxName"
            [value]="value.name"
            (input)="updateDerived(i, { name: valueOf($event) })"
          />
          <select
            aria-label="Derived value section"
            title="The sheet section it is shown at the end of"
            (change)="updateDerived(i, { section: sectionOf($event) })"
          >
            @for (section of sections; track section) {
              <option [value]="section" [selected]="section === value.section">
                {{ sectionLabels[section] }}
              </option>
            }
          </select>
          <input
            type="text"
            class="formula"
            aria-label="Derived value formula"
            placeholder="$STR + $SIZ > 25 ? '+1D6' : ''"
            [value]="value.formula"
            (input)="updateDerived(i, { formula: valueOf($event) })"
          />
          <button
            type="button"
            class="icon"
            [attr.aria-label]="'Remove ' + (value.name || 'derived value')"
            title="Remove from the list"
            (click)="removeDerived(i)"
          >
            <app-icon name="trash" [size]="16" />
          </button>
        </li>
      } @empty {
        <li class="empty">No derived values.</li>
      }
    </ul>

    <div class="actions">
      <button type="button" [disabled]="derivedDraft().length >= maxDerived" (click)="addDerived()">
        Add derived value
      </button>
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
  `,
  styles: `
    .tables {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.3rem;
      margin: 0 0 0.75rem;
    }
    .tables-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      align-self: stretch;
    }
    .hint {
      margin: 0 0 0.5rem;
      color: var(--muted);
      font-size: 0.9rem;
    }
    .derived {
      list-style: none;
      margin: 0 0 0.75rem;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    .derived .name {
      flex: 0 1 10rem;
    }
    .formula {
      flex: 2;
      min-width: 0;
      font-family: monospace;
    }
    li {
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }
    li.drop-before {
      box-shadow: 0 -2px 0 var(--accent);
    }
    li.drop-after {
      box-shadow: 0 2px 0 var(--accent);
    }
    .handle {
      cursor: grab;
      color: var(--muted);
    }
    li.empty {
      color: var(--muted);
    }
    .name {
      flex: 1;
      min-width: 0;
    }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.3rem;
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
export class CampaignDerivedValuesEditor {
  private readonly board = inject(BoardStore);
  private readonly generator = inject(GeneratorApiService);

  constructor() {
    this.generator.myProjects().subscribe({
      next: (mine) => this.ownProjects.set(mine.projects),
      error: () => this.ownProjects.set([]),
    });
    this.generator.searchPublic('').subscribe({
      next: (found) => this.publicProjects.set(found),
      error: () => this.publicProjects.set([]),
    });
  }

  protected readonly maxName = MAX_STAT_NAME;
  protected readonly maxDerived = MAX_DERIVED_VALUES;
  protected readonly sections = DERIVED_SECTIONS;
  protected readonly sectionLabels = SECTION_LABELS;
  protected readonly example = "Skadebonus: $STY + $STO > 25 ? '+T6' : ''";

  private readonly storedDerived = computed<readonly DerivedValue[]>(
    () => this.board.board()?.derivedValues ?? [],
  );
  /** The derived values being edited; starts again from the saved ones whenever they change. */
  protected readonly derivedDraft = linkedSignal<DerivedValue[]>(() =>
    this.storedDerived().map((d) => ({ ...d })),
  );
  protected readonly maxTablesProjects = MAX_TABLES_PROJECTS;
  private readonly storedTables = computed<readonly string[]>(
    () => this.board.board()?.tablesProjectIds ?? [],
  );
  /** The tables projects being chosen, in order; starts again from the saved ones whenever they change. */
  protected readonly tablesDraft = linkedSignal<string[]>(() => [...this.storedTables()]);
  /** The GM's own table projects (none without a sign-in). */
  private readonly ownProjects = signal<readonly ProjectChoice[]>([]);
  /** Other game masters' public table projects. */
  private readonly publicProjects = signal<readonly ProjectChoice[]>([]);

  /** A listed project's name; one linked by someone else and not public is not among the choices. */
  protected projectName(id: string): string {
    if (!id) {
      return 'tables project';
    }
    return (
      [...this.ownProjects(), ...this.publicProjects()].find((p) => p.id === id)?.name ??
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
        projects: [{ id: current, name: 'A linked project (not yours)' }],
      });
    }
    return groups.filter((g) => g.projects.length);
  }

  /** Adds a row to choose a project in. */
  protected addTables(): void {
    this.tablesDraft.update((list) => [...list, '']);
    this.error.set(null);
  }

  protected setTables(index: number, id: string): void {
    this.tablesDraft.update((list) => list.map((p, i) => (i === index ? id : p)));
    this.error.set(null);
  }

  protected removeTables(index: number): void {
    this.tablesDraft.update((list) => list.filter((_, i) => i !== index));
  }

  protected readonly tablesReorder = new RowReorder(
    'application/x-rrpg-tables-project',
    (from, to) => this.tablesDraft.update((list) => moveItem(list, from, to)),
  );
  private readonly derivedNameInputs = viewChildren<ElementRef<HTMLInputElement>>('derivedName');
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly dirty = computed(
    () =>
      JSON.stringify(this.tablesDraft()) !== JSON.stringify(this.storedTables()) ||
      JSON.stringify(this.derivedDraft()) !== JSON.stringify(this.storedDerived()),
  );

  /** Why the draft cannot be saved, or null. */
  protected readonly problem = computed(() => {
    const derivedNames = new Set<string>();
    for (const value of this.derivedDraft()) {
      const name = value.name.trim();
      if (!name) {
        return 'Every derived value needs a name.';
      }
      if (derivedNames.has(name.toLowerCase())) {
        return `There are two derived values called ${name}.`;
      }
      if (!value.formula.trim()) {
        return `${name} needs a formula.`;
      }
      derivedNames.add(name.toLowerCase());
    }
    if (this.tablesDraft().includes('')) {
      return 'Choose a project in every row of Tables from.';
    }
    return null;
  });

  protected updateDerived(index: number, change: Partial<DerivedValue>): void {
    this.derivedDraft.update((list) => list.map((d, i) => (i === index ? { ...d, ...change } : d)));
    this.error.set(null);
  }

  protected removeDerived(index: number): void {
    this.derivedDraft.update((list) => list.filter((_, i) => i !== index));
  }

  protected addDerived(): void {
    this.derivedDraft.update((list) => [...list, { name: '', section: 'weapons', formula: '' }]);
    setTimeout(() => this.derivedNameInputs().at(-1)?.nativeElement.focus());
  }

  protected sectionOf(event: Event): DerivedSection {
    return (event.target as HTMLSelectElement).value as DerivedSection;
  }

  protected revert(): void {
    this.derivedDraft.set(this.storedDerived().map((d) => ({ ...d })));
    this.tablesDraft.set([...this.storedTables()]);
    this.error.set(null);
  }

  /** Saves the derived values and their tables projects; the campaign's stats stay as they are saved. */
  protected async save(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.board.saveCampaignStats(
        [...(this.board.board()?.stats ?? [])],
        undefined,
        this.derivedDraft().map((d) => ({
          name: d.name.trim(),
          section: d.section,
          formula: d.formula.trim(),
        })),
        this.tablesDraft(),
      );
      this.saved.set(true);
    } catch (e) {
      this.error.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : 'Could not save the derived values.',
      );
    } finally {
      this.saving.set(false);
    }
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
