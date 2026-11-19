import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorText, GeneratorApiService } from '../../core/generator-api.service';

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
  label: string;
  text: string;
  /** The attributes collected along the way, as "name: value, value" lines (tables only). */
  attributes: string[];
}

/** Keeps the choice last rolled in this browser, so the next session starts with it. */
const CHOICE_KEY = 'rrpg.tableRollerChoice';
/** How many rolls stay listed, newest first. */
const KEPT = 5;

/** The key a choice is kept and offered under. */
export function choiceKey(choice: Pick<RollableChoice, 'projectId' | 'kind' | 'name'>): string {
  return `${choice.projectId}/${choice.kind}/${choice.name}`;
}

/** "kind: path, road" lines for the attributes a table roll collected, in name order. */
export function attributeLines(attributes: Record<string, string[]>): string[] {
  return Object.keys(attributes)
    .sort((a, b) => a.localeCompare(b))
    .filter((name) => attributes[name].length > 0)
    .map((name) => `${name}: ${attributes[name].join(', ')}`);
}

/**
 * GM: rolls one of their random tables or forms from the board, without leaving the game for the Tables page. Folded
 * at first; opening it loads the projects' tables and forms. The results are shown here, to the GM only, the newest
 * first.
 */
@Component({
  selector: 'app-table-roller',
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
          <button type="button" class="small" [disabled]="rolling()" (click)="roll()">Roll</button>
        </div>
      }
      @if (error(); as text) {
        <p class="hint error" role="alert">{{ text }}</p>
      }
      @if (rolls().length) {
        <ol class="results" aria-label="Table rolls">
          @for (r of rolls(); track r.id) {
            <li>
              <span class="label">{{ r.label }}</span>
              <span class="text">{{ r.text }}</span>
              @for (line of r.attributes; track $index) {
                <span class="attribute">{{ line }}</span>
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
    .hint {
      margin: var(--space-xs) 0 0;
    }
    .hint.error {
      color: var(--error);
    }
    .results {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      max-height: 12rem;
      overflow-y: auto;
      margin: var(--space-xs) 0 0;
      padding: 0;
      list-style: none;
    }
    .results li {
      display: flex;
      flex-direction: column;
      padding: var(--space-xs) var(--space-sm);
      border-radius: var(--radius);
      background: var(--field);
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
  private nextId = 1;

  protected key(choice: RollableChoice): string {
    return choiceKey(choice);
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLSelectElement).value;
  }

  protected onToggle(event: Event): void {
    if ((event.target as HTMLDetailsElement).open && !this.loaded() && !this.loading()) {
      void this.load();
    }
  }

  /** Lists the tables (those that can be rolled) and forms of the GM's projects. */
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
              .map((t): RollableChoice => ({
                projectId: p.id,
                projectName: p.name,
                kind: 'table',
                name: t.name,
              })),
            ...forms.map((f): RollableChoice => ({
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
    const key = this.chosenKey();
    const choice = this.choices().find((c) => choiceKey(c) === key);
    if (!choice) {
      return;
    }
    saveChoice(key!);
    this.rolling.set(true);
    this.error.set(null);
    try {
      const shown: TableRollShown =
        choice.kind === 'table'
          ? await this.rollTable(choice)
          : {
              id: this.nextId++,
              label: choice.name,
              text:
                (await firstValueFrom(this.api.rollForm(choice.projectId, choice.name, 1)))[0] ??
                '',
              attributes: [],
            };
      this.rolls.update((rolls) => [shown, ...rolls].slice(0, KEPT));
    } catch (e) {
      this.error.set(errorText(e, `Could not roll ${choice.name}.`));
    } finally {
      this.rolling.set(false);
    }
  }

  private async rollTable(choice: RollableChoice): Promise<TableRollShown> {
    const [result] = await firstValueFrom(this.api.roll(choice.projectId, choice.name, 1, []));
    return {
      id: this.nextId++,
      label: choice.name,
      text: result?.result || '(the row has no text)',
      attributes: attributeLines(result?.attributes ?? {}),
    };
  }
}

function loadChoice(): string | null {
  try {
    return localStorage.getItem(CHOICE_KEY);
  } catch {
    return null;
  }
}

function saveChoice(key: string): void {
  try {
    localStorage.setItem(CHOICE_KEY, key);
  } catch {
    // Remembering the choice is a convenience only.
  }
}
