import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { attributeLines } from '../../core/generator';
import { FilledForm } from '../../core/generator-models';
import { errorText } from '../../core/api-error';
import { NAME_ORDER } from '../../core/search';
import { GeneratorApiService } from '../../core/generator-api.service';
import { readString, write } from '../../core/storage';
import { BoardActions } from '../../pages/board/board-actions';
import { ClickOnce } from '../../ui/click-once';
import { valueOf } from '../../ui/dom-events';
import { TableVariablesField } from '../../ui/table-variables-field';
import { Adding, MadeText } from '../add-to-map';
import { MadeOnMap } from '../made-on-map';

/** A table or form of one of the GM's projects that can be rolled from the board. */
export interface RollableChoice {
  projectId: string;
  projectName: string;
  kind: 'table' | 'form';
  name: string;
}

/** One roll made here: what was rolled, and its result as text. */
export interface TableRollShown {
  id: number;
  /** The project rolled on, whose hit location tables the NPCs made may bring. */
  projectId: string;
  kind: 'table' | 'form';
  label: string;
  text: string;
  /** The attributes collected along the way, as "name: value, value" lines (tables only). */
  attributes: string[];
  /** The form rolled as it was filled in, or the forms that the table's rows had filled in. */
  filled: readonly FilledForm[];
}

/** Keeps the choice last rolled in this browser, so the next session starts with it. */
const CHOICE_KEY = 'rrpg.tableRollerChoice';
/** How many rolls stay listed, newest first. */
const KEPT = 5;

/** Tables and forms by name, as the browser's language sorts them. */
const byName = (a: { name: string }, b: { name: string }) => NAME_ORDER.compare(a.name, b.name);

/** The key a choice is kept and offered under. */
export function choiceKey(choice: Pick<RollableChoice, 'projectId' | 'kind' | 'name'>): string {
  return `${choice.projectId}/${choice.kind}/${choice.name}`;
}

/**
 * GM: rolls one of their random tables or forms from the board, without leaving the game for the Tables page. Folded
 * at first; opening it loads the projects' tables and forms. A table that reads variables has a field for them.
 * The results are shown here, to the GM only, the newest first. What forms make (the one
 * rolled, or those a table's rows have filled in) can be added to the map shown.
 */
@Component({
  selector: 'app-table-roller',
  imports: [ClickOnce, MadeOnMap, TableVariablesField],
  template: `
    <details (toggle)="onToggle($event)">
      <summary>Random tables</summary>
      @if (loading()) {
        <p class="hint" role="status">Loading the tables...</p>
      } @else if (choices().length === 0 && loaded()) {
        <p class="hint">No tables yet. Make them under <strong>Tables</strong> in the top bar.</p>
      } @else if (choices().length) {
        <div class="row">
          <select aria-label="Table or form to roll" (change)="chosen.set(valueOf($event))">
            @for (group of groups(); track group.projectId) {
              <optgroup [label]="group.projectName">
                @for (c of group.choices; track key(c)) {
                  <option [value]="key(c)" [selected]="key(c) === chosenKey()">
                    {{ c.kind === 'form' ? 'Form: ' + c.name : c.name }}
                  </option>
                }
              </optgroup>
            }
          </select>
          <button type="button" class="small" appClickOnce [disabled]="rolling()" (click)="roll()">
            Roll
          </button>
        </div>
        @if (choice(); as c) {
          <app-table-variables
            class="variables"
            [projectId]="c.projectId"
            [table]="c.kind === 'table' ? c.name : null"
            (entered)="roll()"
          />
        }
      }
      @if (error(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      }
      @if (rolls().length) {
        <ol class="plain-list results" aria-label="Table rolls">
          @for (r of rolls(); track r.id) {
            <li>
              <span class="label">{{ r.label }}</span>
              @if (r.kind === 'form' && r.filled.length) {
                <app-made-on-map class="made" [filled]="r.filled" [add]="addMade(r.projectId)" />
              }
              <span class="text">{{ r.text }}</span>
              @for (line of r.attributes; track $index) {
                <span class="attribute">{{ line }}</span>
              }
              @if (r.kind === 'table' && r.filled.length) {
                <app-made-on-map
                  class="made"
                  [filled]="r.filled"
                  [texts]="true"
                  [add]="addMade(r.projectId)"
                />
              }
            </li>
          }
        </ol>
      }
    </details>
  `,
  styles: `
    details {
      border-top: 1px solid var(--border);
      padding-top: var(--space-xs);
    }
    summary {
      cursor: pointer;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .row {
      display: flex;
      gap: var(--space-xs);
      margin-top: var(--space-xs);
    }
    select {
      flex: 1;
      min-width: 0;
    }
    .variables {
      margin-top: var(--space-xs);
    }
    .hint,
    .problem {
      margin: var(--space-xs) 0 0;
    }
    .results {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      max-height: 12rem;
      overflow-y: auto;
      margin: var(--space-xs) 0 0;
    }
    .results li {
      display: flex;
      flex-direction: column;
      padding: var(--space-xs) var(--space-sm);
      border-radius: var(--radius);
      background: var(--field);
    }
    .made {
      margin: var(--space-xs) 0;
    }
    .label,
    .attribute {
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .text {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
  `,
})
export class TableRoller {
  private readonly api = inject(GeneratorApiService);
  private readonly actions = inject(BoardActions);

  protected readonly choices = signal<readonly RollableChoice[]>([]);
  protected readonly loading = signal(false);
  protected readonly loaded = signal(false);
  protected readonly rolling = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly rolls = signal<readonly TableRollShown[]>([]);
  /** The key of the choice picked, remembered in this browser; the first one when it is gone. */
  protected readonly chosen = signal<string | null>(loadChoice());
  protected readonly chosenKey = computed(() => {
    const keys = this.choices().map((c) => choiceKey(c));
    const chosen = this.chosen();
    return chosen && keys.includes(chosen) ? chosen : (keys[0] ?? null);
  });
  /** The choices by project, in the order the server lists the projects. */
  protected readonly groups = computed(() => {
    const groups: { projectId: string; projectName: string; choices: RollableChoice[] }[] = [];
    for (const choice of this.choices()) {
      let group = groups.find((g) => g.projectId === choice.projectId);
      if (!group) {
        group = { projectId: choice.projectId, projectName: choice.projectName, choices: [] };
        groups.push(group);
      }
      group.choices.push(choice);
    }
    return groups;
  });
  protected readonly choice = computed(() => {
    const key = this.chosenKey();
    return this.choices().find((c) => choiceKey(c) === key) ?? null;
  });
  /** The variables to roll the table with; hidden for a form and for tables that read none. */
  private readonly variables = viewChild(TableVariablesField);
  private nextId = 1;

  constructor() {
    // What went wrong with another table or form is not about the one chosen now
    effect(() => {
      this.chosenKey();
      this.error.set(null);
    });
  }

  protected key(choice: RollableChoice): string {
    return choiceKey(choice);
  }

  protected readonly valueOf = valueOf;

  protected onToggle(event: Event): void {
    if ((event.target as HTMLDetailsElement).open && !this.loaded() && !this.loading()) {
      void this.load();
    }
  }

  /** Lists the tables (those that can be rolled) and forms of the GM's projects, each in {@link NAME_ORDER}. */
  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const { projects } = await firstValueFrom(this.api.myProjects());
      const lists = await Promise.all(
        projects.map(async (p) => {
          const [tables, forms] = await Promise.all([
            firstValueFrom(this.api.tables(p.id)),
            firstValueFrom(this.api.forms(p.id)),
          ]);
          return [
            ...tables
              .filter((t) => !t.problem)
              .sort(byName)
              .map((t): RollableChoice => ({
                projectId: p.id,
                projectName: p.name,
                kind: 'table',
                name: t.name,
              })),
            ...[...forms].sort(byName).map((f): RollableChoice => ({
              projectId: p.id,
              projectName: p.name,
              kind: 'form',
              name: f.name,
            })),
          ];
        }),
      );
      this.choices.set(lists.flat());
      this.loaded.set(true);
    } catch (e) {
      this.error.set(errorText(e, 'Could not load the tables.'));
    } finally {
      this.loading.set(false);
    }
  }

  /** Rolls the chosen table or form once and puts the result first. */
  async roll(): Promise<void> {
    const choice = this.choice();
    if (!choice || this.rolling()) {
      return;
    }
    saveChoice(choiceKey(choice));
    this.rolling.set(true);
    this.error.set(null);
    this.variables()?.clearError();
    try {
      const shown: TableRollShown =
        choice.kind === 'table' ? await this.rollTable(choice) : await this.rollForm(choice);
      this.rolls.update((rolls) => [shown, ...rolls].slice(0, KEPT));
    } catch (e) {
      if (!this.variables()?.takeError(e, choice.projectId, choice.name)) {
        this.error.set(errorText(e, `Could not roll ${choice.name}.`));
      }
    } finally {
      this.rolling.set(false);
    }
  }

  /** What adds what a project made to the map shown, one for each project, kept so the results' inputs stay. */
  private readonly adders = new Map<string, (made: readonly MadeText[]) => Adding>();

  /**
   * Adds what was made to the map shown, with the hit location tables its NPCs name that the campaign lacks, from its
   * table projects or the project rolled on.
   */
  protected addMade(projectId: string): (made: readonly MadeText[]) => Adding {
    let add = this.adders.get(projectId);
    if (!add) {
      add = (made) => this.actions.addMade(made, projectId);
      this.adders.set(projectId, add);
    }
    return add;
  }

  private async rollForm({ projectId, name }: RollableChoice): Promise<TableRollShown> {
    const [text = ''] = await firstValueFrom(this.api.rollForm(projectId, name, 1));
    return {
      id: this.nextId++,
      projectId,
      kind: 'form',
      label: name,
      text,
      attributes: [],
      filled: [{ form: name, text }],
    };
  }

  private async rollTable(choice: RollableChoice): Promise<TableRollShown> {
    const [result] = await firstValueFrom(
      this.api.roll(choice.projectId, choice.name, 1, [], this.variables()?.text()),
    );
    return {
      id: this.nextId++,
      projectId: choice.projectId,
      kind: 'table',
      label: choice.name,
      text: result?.result || '(the row has no text)',
      attributes: attributeLines(result?.attributes ?? {}),
      filled: result?.made ?? [],
    };
  }
}

function loadChoice(): string | null {
  return readString(CHOICE_KEY);
}

function saveChoice(key: string): void {
  write(CHOICE_KEY, key);
}
