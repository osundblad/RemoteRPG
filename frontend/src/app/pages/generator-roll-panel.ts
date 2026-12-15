import {
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { downloadText } from '../core/download';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Adding, AddToMap, MadeText } from '../board/add-to-map';
import { MadeOnMap } from '../board/made-on-map';
import {
  attributeLines,
  displayTableName,
  filledFileName,
  isFormName,
  MAX_ROLLS,
} from '../core/generator';
import { splitList } from '../core/generator-text';
import {
  FilledForm,
  GeneratorFormSummary,
  GeneratorRollResult,
  GeneratorTableSummary,
} from '../core/generator-models';
import { errorText } from '../core/api-error';
import { GeneratorApiService } from '../core/generator-api.service';
import { readString, write } from '../core/storage';
import { checkedOf, valueOf } from '../ui/dom-events';
import { TableVariablesField } from '../ui/table-variables-field';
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
  imports: [MadeOnMap, TableVariablesField],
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
      }
      <app-table-variables
        [projectId]="projectId()"
        [table]="rollingForm() ? null : rollTable()"
        [version]="tables()"
        [always]="true"
      />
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
      @if (filled().length) {
        <app-made-on-map
          [filled]="filled()"
          [texts]="true"
          [tellErrors]="true"
          [add]="addMade"
          (opened)="toBoard()"
        />
      }
      @if (asJson()) {
        <pre class="results" aria-label="Results">{{ resultsJson() }}</pre>
      } @else {
        <ol class="plain-list form-results table-results" aria-label="Results">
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
      </div>
      <app-made-on-map
        [filled]="filled()"
        [tellErrors]="true"
        [add]="addMade"
        (opened)="toBoard()"
      />
      <ol class="plain-list form-results" aria-label="Results">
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
      app-made-on-map {
        margin-bottom: 0.4rem;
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
  private readonly adder = inject(AddToMap);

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
  /** The variables ({@code $name}) the table reads, the same values for every roll. */
  private readonly variables = viewChild.required(TableVariablesField);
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

  constructor() {
    // What went wrong with another table or form is not about the one chosen now
    effect(() => {
      this.rollTable();
      this.rollError.set(null);
    });
  }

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
  /** The forms filled in: the one rolled, or those that the rows of the table rolled had filled in. */
  protected readonly filled = computed<FilledForm[]>(() => {
    const rolled = this.formResults();
    return rolled
      ? rolled.texts.map((text) => ({ form: rolled.form, text }))
      : (this.results() ?? []).flatMap((r) => r.made ?? []);
  });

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
    const count = this.formResults()?.texts.length ?? 1;
    downloadText(filledFileName(form, index, count), text, 'text/plain');
  }

  /**
   * Adds what was made to the map shown on the board, with the hit location tables the NPCs name that the campaign
   * lacks, from its table projects or this one; the page stays.
   */
  protected readonly addMade = (made: readonly MadeText[]): Adding =>
    this.adder.addBringing(made, this.projectId());

  /** To the board, where what was made waits in the form for a new one. */
  protected toBoard(): void {
    void this.router.navigate(['/board']);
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
    this.variables().clearError();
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
              this.variables().text(),
            ),
          ),
        );
        this.formResults.set(null);
      }
    } catch (e) {
      this.results.set(null);
      this.formResults.set(null);
      if (!this.variables().takeError(e, projectId, table)) {
        this.rollError.set(
          errorText(
            e,
            isFormName(table) ? 'Could not roll the form.' : 'Could not roll the table.',
          ),
        );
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
