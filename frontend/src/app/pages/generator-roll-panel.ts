import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AddedToMap, addedText, AddToMap } from '../board/add-to-map';
import { BoardStore } from '../core/board.store';
import {
  attributeLines,
  displayTableName,
  downloadBlob,
  GeneratorFormSummary,
  GeneratorRollResult,
  GeneratorTableSummary,
  isFormName,
  madeKind,
  MAX_ROLLS,
  splitList,
  variablesHint,
  variablesNote,
} from '../core/generator';
import { errorText } from '../core/api-error';
import { GeneratorApiService } from '../core/generator-api.service';
import { objectFromYaml } from '../core/object-yaml';
import { PendingNewOnMap } from '../core/pending-new-on-map';
import { readString, write } from '../core/storage';
import { tableVariables } from '../core/table-variables';
import { checkedOf, valueOf } from '../ui/dom-events';
import { SECTION_HEADING_STYLES } from './page-styles';

/** Keeps in this browser whether table results show as JSON. */
const AS_JSON_KEY = 'rrpg.tableResultsAsJson';

function loadAsJson(): boolean {
  return readString(AS_JSON_KEY) === 'true';
}

/**
 * Rolling on a random table project's tables and forms, beside its editor: what to roll, how many times and (for a
 * table) with which parameters and variables; then a table's results as text or as the JSON the server sends, or a
 * form's filled-in texts, each to copy or download. Texts that make PCs, NPCs or objects can all be added to the map
 * shown on the board, and a single one opened there in the form for a new one. It rolls what is saved.
 */
@Component({
  selector: 'app-generator-roll-panel',
  template: `
    <h2>Roll</h2>
    <form (submit)="roll($event)">
      <label class="field">
        Table or form
        <select
          aria-label="Table to roll"
          [value]="rollTable()"
          (change)="rollTable.set(valueOf($event))"
        >
          @if (forms().length > 0) {
            <optgroup label="Tables">
              @for (t of tables(); track t.name) {
                <option [value]="t.name" [selected]="t.name === rollTable()">
                  {{ shown(t.name) }}
                </option>
              }
            </optgroup>
            <optgroup label="Forms">
              @for (f of forms(); track f.name) {
                <option [value]="f.name" [selected]="f.name === rollTable()">
                  {{ f.name }}
                </option>
              }
            </optgroup>
          } @else {
            @for (t of tables(); track t.name) {
              <option [value]="t.name" [selected]="t.name === rollTable()">
                {{ shown(t.name) }}
              </option>
            }
          }
        </select>
      </label>
      <label class="field">
        Times
        <input
          type="number"
          min="1"
          [max]="maxRolls"
          aria-label="Times"
          [value]="times()"
          (input)="setTimes($event)"
        />
      </label>
      @if (!rollingForm()) {
        <label class="field">
          Parameters
          <input
            type="text"
            aria-label="Parameters"
            placeholder="race:elf, weapon"
            [value]="parameters()"
            (input)="parameters.set(valueOf($event))"
          />
        </label>
        <label class="field">
          Variables
          <input
            #variablesBox
            type="text"
            aria-label="Variables"
            [attr.aria-describedby]="variablesNote() ? 'roll-variables-note' : null"
            [placeholder]="variablesHint()"
            [value]="variables()"
            (input)="variables.set(valueOf($event))"
          />
        </label>
        @if (variablesNote(); as note) {
          <p class="hint variables-note" id="roll-variables-note">{{ note }}</p>
        }
      }
      <button type="submit" [disabled]="!rollTable() || rolling()">
        {{ rolling() ? 'Rolling...' : 'Roll' }}
      </button>
      @if (dirty()) {
        <p class="hint">Rolls what is saved: save to roll your changes.</p>
      }
    </form>
    @if (rollError(); as message) {
      <pre class="problem" role="alert">{{ message }}</pre>
    }
    @if (results(); as r) {
      <div class="results-head">
        <span>{{ r.length }} {{ r.length === 1 ? 'result' : 'results' }}</span>
        <label class="field check json-toggle" title="Show the results as the server sends them">
          <input type="checkbox" [checked]="asJson()" (change)="setAsJson($event)" />
          JSON
        </label>
        <button type="button" class="small" (click)="copyResults()">
          {{ copied() ? 'Copied' : 'Copy' }}
        </button>
      </div>
      @if (asJson()) {
        <pre class="results" aria-label="Results">{{ resultsJson() }}</pre>
      } @else {
        <ol class="form-results table-results" aria-label="Results">
          @for (result of r; track $index) {
            <li>
              <div>{{ result.result || '(the row has no text)' }}</div>
              @for (line of attributesOf(result); track $index) {
                <div class="hint">{{ line }}</div>
              }
            </li>
          }
        </ol>
      }
    }
    @if (formResults(); as r) {
      <div class="results-head">
        <span>{{ r.texts.length }} {{ r.texts.length === 1 ? 'result' : 'results' }}</span>
        @if (made().length; as count) {
          <div class="map-actions">
            @if (count === 1) {
              <button
                type="button"
                class="small"
                title="Open the board with this in the form for a new PC, NPC or object"
                (click)="newOnMap()"
              >
                New on Map...
              </button>
            }
            <button
              type="button"
              class="small"
              [disabled]="!map()"
              [title]="addTitle()"
              (click)="addAllToMap()"
            >
              Add to Map
            </button>
          </div>
        }
      </div>
      @if (added(); as a) {
        @if (store.lastError(); as message) {
          <p class="problem" role="alert">{{ message }}</p>
        } @else {
          <p class="hint" role="status">{{ addedText(a) }}</p>
        }
        @for (p of a.problems; track p.index) {
          <p [class]="p.added ? 'hint' : 'problem'" [attr.role]="p.added ? null : 'alert'">
            {{ problemText(p) }}
          </p>
        }
      }
      <ol class="form-results" aria-label="Results">
        @for (text of r.texts; track $index) {
          <li>
            <div class="form-result-actions">
              <button type="button" class="small" (click)="copyText(text, $index)">
                {{ copiedIndex() === $index ? 'Copied' : 'Copy' }}
              </button>
              <button
                type="button"
                class="small"
                title="Download this result as a file"
                (click)="downloadResult(r.form, text, $index)"
              >
                Download
              </button>
            </div>
            <pre class="results">{{ text }}</pre>
          </li>
        }
      </ol>
    }
  `,
  styles: [
    SECTION_HEADING_STYLES,
    `
      :host {
        display: block;
      }
      .check {
        display: inline-flex;
        align-items: center;
        gap: var(--space-xs);
      }
      .problem {
        margin: 0.6rem 0 0;
        white-space: pre-wrap;
        font-family: inherit;
      }
      form {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm);
      }
      .variables-note {
        margin: 0;
      }
      .map-actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--space-xs);
      }
      /* Not the heading's muted color, which looks disabled. */
      .map-actions button:not(:disabled) {
        color: var(--text);
      }
      .results-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin: var(--space-lg) 0 0.4rem;
        color: var(--muted);
        font-size: var(--text-sm);
      }
      .table-results li,
      pre.results {
        margin: 0;
        padding: var(--space-md);
        background: var(--inset);
        border-radius: var(--radius);
        font-size: var(--text-sm);
        white-space: pre-wrap;
        word-break: break-word;
      }
      ol.form-results {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-md);
      }
      .form-result-actions {
        display: flex;
        gap: var(--space-xs);
        justify-content: flex-end;
        margin-bottom: 0.3rem;
      }
    `,
  ],
})
export class GeneratorRollPanel {
  private readonly router = inject(Router);
  private readonly api = inject(GeneratorApiService);
  private readonly pendingNew = inject(PendingNewOnMap);
  private readonly adder = inject(AddToMap);
  protected readonly store = inject(BoardStore);

  /** The project whose tables and forms are rolled. */
  readonly projectId = input.required<string>();
  /** The project's tables, to choose from. */
  readonly tables = input.required<readonly GeneratorTableSummary[]>();
  /** The project's forms, to choose from. */
  readonly forms = input.required<readonly GeneratorFormSummary[]>();
  /** Whether the open table or form has unsaved changes, which a roll does not use. */
  readonly dirty = input(false);
  /** The table or form to roll; the page makes the one it opens the one to roll. */
  readonly rollTable = model('');

  protected readonly maxRolls = MAX_ROLLS;
  protected readonly rollingForm = computed(() => isFormName(this.rollTable()));
  protected readonly times = signal(1);
  protected readonly parameters = signal('');
  /** {@code name=expression, ...}: the variables ({@code $name}) the table reads, the same values for every roll. */
  protected readonly variables = signal('');
  /** The variables the table to roll reads; asked for again when the tables change. */
  private readonly read = tableVariables(() => {
    this.tables();
    const table = this.rollTable();
    return table && !isFormName(table) ? { projectId: this.projectId(), table } : null;
  });
  /** The variables the table reads, as they are written; an example while they are not known. */
  protected readonly variablesHint = computed(() => {
    const read = this.read();
    return read ? variablesHint(read) || 'none used' : 'value=31, STO=nd(3,6)';
  });
  /** Which variables a roll needs, shown under the box so that it stays while one types. */
  protected readonly variablesNote = computed(() => variablesNote(this.read() ?? []));
  private readonly variablesBox = viewChild<ElementRef<HTMLInputElement>>('variablesBox');
  protected readonly rolling = signal(false);
  protected readonly rollError = signal<string | null>(null);
  protected readonly results = signal<GeneratorRollResult[] | null>(null);
  protected readonly resultsJson = computed(() => JSON.stringify(this.results(), null, 2));
  /** The results as text, a result a paragraph with its attributes under it, as Copy gives them when not as JSON. */
  protected readonly resultsText = computed(() =>
    (this.results() ?? [])
      .map((r) => [r.result, ...attributeLines(r.attributes)].join('\n'))
      .join('\n\n'),
  );
  /** Whether the table results show as the server's JSON (for checking attributes) rather than as text. */
  protected readonly asJson = signal(loadAsJson());

  protected setAsJson(event: Event): void {
    const on = checkedOf(event);
    this.asJson.set(on);
    write(AS_JSON_KEY, String(on));
  }

  protected attributesOf(result: GeneratorRollResult): string[] {
    return attributeLines(result.attributes);
  }
  protected readonly copied = signal(false);
  /** The filled-in texts of a form. */
  protected readonly formResults = signal<{ form: string; texts: string[] } | null>(null);
  protected readonly copiedIndex = signal<number | null>(null);
  /** The filled-in texts that make a PC, NPC or object, and which result each is. */
  protected readonly made = computed(() => {
    const results = this.formResults();
    return (results?.texts ?? []).flatMap((text, index) => {
      const kind = madeKind(results!.form, text);
      return kind ? [{ kind, text, index }] : [];
    });
  });
  /** The map shown on the board, which Add to Map adds to; null while the board is loading. */
  protected readonly map = this.store.activeMap;
  protected readonly addTitle = computed(() => {
    const map = this.map();
    if (!map) {
      return 'The board is still loading';
    }
    const count = this.made().length;
    return `Add ${count === 1 ? 'it' : `all ${count}`} to ${map.name}, the map shown on the board`;
  });
  /** What the last Add to Map added. */
  protected readonly added = signal<AddedToMap | null>(null);
  protected readonly addedText = addedText;

  protected readonly valueOf = valueOf;

  /** Table names with spaces for underscores; form names are file names and stay as they are. */
  protected shown(name: string): string {
    return isFormName(name) ? name : displayTableName(name);
  }

  protected async copyText(text: string, index: number): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copiedIndex.set(index);
      setTimeout(() => this.copiedIndex.update((i) => (i === index ? null : i)), 2000);
    } catch {
      // The text stays selectable in the page.
    }
  }

  protected downloadResult(form: string, text: string, index: number): void {
    downloadBlob(this.resultFileName(form, index), new Blob([text], { type: 'text/plain' }));
  }

  /** Opens the board with what was made in the form for a new PC, NPC or object. */
  protected newOnMap(): void {
    const form = this.formResults()!.form;
    const { kind, text, index } = this.made()[0];
    if (kind !== 'OBJECT') {
      this.pendingNew.setSheet(
        new File([text], this.resultFileName(form, index), { type: 'text/yaml' }),
      );
    } else {
      const read = objectFromYaml(text);
      if (!read.ok) {
        this.rollError.set(read.problems.join('\n'));
        return;
      }
      this.pendingNew.setObject(read.object);
    }
    void this.router.navigate(['/board']);
  }

  /** Adds everything made to the map shown on the board, and stays here. */
  protected addAllToMap(): void {
    const form = this.formResults()!.form;
    const fallbackName = displayTableName(form.slice(0, form.lastIndexOf('.')));
    this.store.dismissError(); // what comes now is about this
    this.added.set(this.adder.add(this.made().map((m) => ({ ...m, fallbackName }))));
  }

  /** Why a result was not added, or what of it was left out; with several results, which one. */
  protected problemText(problem: AddedToMap['problems'][number]): string {
    const which = this.made()[problem.index];
    const prefix = (this.formResults()?.texts.length ?? 0) > 1 ? `Result ${which.index + 1}: ` : '';
    return problem.added
      ? `${prefix}left out ${problem.details.join(', ')}.`
      : `${prefix}not added. ${problem.details.join(' ')}`;
  }

  /** orc.yaml's third result is orc-3.yaml; with one result it keeps the form's name. */
  private resultFileName(form: string, index: number): string {
    const count = this.formResults()?.texts.length ?? 1;
    if (count <= 1) {
      return form;
    }
    const dot = form.lastIndexOf('.');
    return `${form.slice(0, dot)}-${index + 1}${form.slice(dot)}`;
  }

  protected setTimes(event: Event): void {
    const value = Math.round(Number(valueOf(event)));
    this.times.set(Number.isFinite(value) ? Math.min(MAX_ROLLS, Math.max(1, value)) : 1);
  }

  protected async roll(event: Event): Promise<void> {
    event.preventDefault();
    const table = this.rollTable();
    if (!table) {
      return;
    }
    const projectId = this.projectId();
    this.rolling.set(true);
    this.rollError.set(null);
    this.added.set(null);
    try {
      if (isFormName(table)) {
        const texts = await firstValueFrom(this.api.rollForm(projectId, table, this.times()));
        this.results.set(null);
        this.formResults.set({ form: table, texts });
      } else {
        this.results.set(
          await firstValueFrom(
            this.api.roll(
              projectId,
              table,
              this.times(),
              splitList(this.parameters()),
              this.variables().trim(),
            ),
          ),
        );
        this.formResults.set(null);
      }
    } catch (e) {
      this.results.set(null);
      this.formResults.set(null);
      this.rollError.set(
        errorText(e, isFormName(table) ? 'Could not roll the form.' : 'Could not roll the table.'),
      );
      if (!this.variables().trim() && this.read()?.some((v) => v.required)) {
        this.variablesBox()?.nativeElement.focus();
      }
    } finally {
      this.rolling.set(false);
    }
  }

  protected async copyResults(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.asJson() ? this.resultsJson() : this.resultsText());
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      // The results stay selectable in the page.
    }
  }
}
