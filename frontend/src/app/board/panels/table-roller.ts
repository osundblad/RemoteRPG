import { Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { attributeLines, madeKind, variablesHint, variablesNote } from '../../core/generator';
import { errorText } from '../../core/api-error';
import { GeneratorApiService } from '../../core/generator-api.service';
import { PendingNewOnMap } from '../../core/pending-new-on-map';
import { readString, write } from '../../core/storage';
import { tableVariables } from '../../core/table-variables';
import { BoardActions } from '../../pages/board/board-actions';
import { valueOf } from '../../ui/dom-events';
import { addedText, addProblemText, MadeText, nameFromForm } from '../add-to-map';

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
  /** The PC, NPC or object the form rolled makes, if it makes one. */
  made: MadeText | null;
  /** What Add to Map or New on Map... said last about it. */
  notes: readonly MadeNote[];
}

/** Something said about what a roll made; a problem is shown as one. */
interface MadeNote {
  text: string;
  problem: boolean;
}

/** Keeps the choice last rolled in this browser, so the next session starts with it. */
const CHOICE_KEY = 'rrpg.tableRollerChoice';
/** How many rolls stay listed, newest first. */
const KEPT = 5;

/** The key a choice is kept and offered under. */
export function choiceKey(choice: Pick<RollableChoice, 'projectId' | 'kind' | 'name'>): string {
  return `${choice.projectId}/${choice.kind}/${choice.name}`;
}

/**
 * GM: rolls one of their random tables or forms from the board, without leaving the game for the Tables page. Folded
 * at first; opening it loads the projects' tables and forms. A table that reads variables has a box for them. The
 * results are shown here, to the GM only, the newest first. A form that makes a PC, NPC or object can be
 * added to the map shown, or opened in the form for a new one.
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
        @if (variablesNote(); as note) {
          <input
            #variablesBox
            type="text"
            class="variables"
            aria-label="Variables"
            aria-describedby="table-roller-variables-note"
            title="The variables the table reads"
            [placeholder]="variablesHint()"
            [value]="variables()"
            (input)="setVariables(valueOf($event))"
            (keydown.enter)="roll()"
          />
          <p class="hint" id="table-roller-variables-note">{{ note }}</p>
        }
      }
      @if (error(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      }
      @if (rolls().length) {
        <ol class="results" aria-label="Table rolls">
          @for (r of rolls(); track r.id) {
            <li>
              <span class="label">{{ r.label }}</span>
              @if (r.made) {
                <div class="made">
                  <button
                    type="button"
                    class="small"
                    title="Open this in the form for a new PC, NPC or object"
                    (click)="newOnMap(r)"
                  >
                    New on Map...
                  </button>
                  <button
                    type="button"
                    class="small"
                    title="Add it to the map shown"
                    (click)="addToMap(r)"
                  >
                    Add to Map
                  </button>
                </div>
                @for (note of r.notes; track $index) {
                  <p
                    [class]="note.problem ? 'problem' : 'hint'"
                    [attr.role]="note.problem ? 'alert' : 'status'"
                  >
                    {{ note.text }}
                  </p>
                }
              }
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
    .variables {
      width: 100%;
      box-sizing: border-box;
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
    .made {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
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
  private readonly pendingNew = inject(PendingNewOnMap);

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
  private readonly choice = computed(() => {
    const key = this.chosenKey();
    return this.choices().find((c) => choiceKey(c) === key) ?? null;
  });
  /** The variables the table chosen reads. */
  private readonly read = tableVariables(() => {
    const choice = this.choice();
    return choice?.kind === 'table' ? { projectId: choice.projectId, table: choice.name } : null;
  });
  protected readonly variablesHint = computed(() => variablesHint(this.read() ?? []));
  /** Which variables a roll needs; empty when the table reads none, and then there is no box for them. */
  protected readonly variablesNote = computed(() => variablesNote(this.read() ?? []));
  /** What was typed as variables, by the key of the table it is for. */
  private readonly typed = signal<Readonly<Record<string, string>>>({});
  protected readonly variables = computed(() => this.typed()[this.chosenKey() ?? ''] ?? '');
  private readonly variablesBox = viewChild<ElementRef<HTMLInputElement>>('variablesBox');
  private nextId = 1;

  protected key(choice: RollableChoice): string {
    return choiceKey(choice);
  }

  protected readonly valueOf = valueOf;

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

  protected setVariables(text: string): void {
    const key = this.chosenKey()!;
    this.typed.update((typed) => ({ ...typed, [key]: text }));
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
    try {
      const shown: TableRollShown =
        choice.kind === 'table' ? await this.rollTable(choice) : await this.rollForm(choice);
      this.rolls.update((rolls) => [shown, ...rolls].slice(0, KEPT));
    } catch (e) {
      this.error.set(errorText(e, `Could not roll ${choice.name}.`));
      if (!this.variables().trim() && this.read()?.some((v) => v.required)) {
        this.variablesBox()?.nativeElement.focus();
      }
    } finally {
      this.rolling.set(false);
    }
  }

  /** Opens what was made in the form for a new PC, NPC or object. */
  protected newOnMap({ id, label, made }: TableRollShown): void {
    const problems = this.pendingNew.setMade(made!.kind, made!.text, label);
    this.note(
      id,
      problems.map((text) => ({ text, problem: true })),
    );
  }

  /** Adds what was made to the map shown. */
  protected addToMap({ id, made }: TableRollShown): void {
    const added = this.actions.addMade([made!]);
    if (!added) {
      return;
    }
    const problems = added.problems.map((p) => ({ text: addProblemText(p), problem: !p.added }));
    this.note(
      id,
      added.names.length ? [{ text: addedText(added), problem: false }, ...problems] : problems,
    );
  }

  private note(id: number, notes: readonly MadeNote[]): void {
    this.rolls.update((rolls) => rolls.map((r) => (r.id === id ? { ...r, notes } : r)));
  }

  private async rollForm({ projectId, name }: RollableChoice): Promise<TableRollShown> {
    const [text = ''] = await firstValueFrom(this.api.rollForm(projectId, name, 1));
    const kind = madeKind(name, text);
    return {
      id: this.nextId++,
      label: name,
      text,
      attributes: [],
      made: kind && { kind, text, fallbackName: nameFromForm(name) },
      notes: [],
    };
  }

  private async rollTable(choice: RollableChoice): Promise<TableRollShown> {
    const [result] = await firstValueFrom(
      this.api.roll(choice.projectId, choice.name, 1, [], this.variables().trim()),
    );
    return {
      id: this.nextId++,
      label: choice.name,
      text: result?.result || '(the row has no text)',
      attributes: attributeLines(result?.attributes ?? {}),
      made: null,
      notes: [],
    };
  }
}

function loadChoice(): string | null {
  return readString(CHOICE_KEY);
}

function saveChoice(key: string): void {
  write(CHOICE_KEY, key);
}
