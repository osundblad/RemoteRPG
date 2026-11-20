import {
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog } from '../board/confirm-dialog';
import {
  displayTableName,
  downloadBlob,
  GeneratorForm,
  GeneratorFormSummary,
  GeneratorProject,
  GeneratorRollResult,
  SampleSet,
  attributeLines,
  GeneratorTable,
  GeneratorTableSummary,
  isFormName,
  isSheetForm,
  isTableName,
  MAX_ROLLS,
  parseTableJson,
  RandomTable,
  safeFileName,
  sameTable,
  splitList,
  tableFileText,
  tableJson,
  toFormName,
  toTableName,
  UndecidedFile,
  UploadFileKind,
  withStoredNames,
} from '../core/generator';
import { errorText, GeneratorApiService } from '../core/generator-api.service';
import { PendingSheetImport } from '../core/pending-sheet-import';
import { Icon } from '../ui/icon';
import { moveFocusWithEdit } from '../ui/inline-edit';
import { BACK_TO_BOARD, BackLink, PageHeader } from '../ui/page-header';
import { HasUnsavedChanges, UnsavedDrafts } from '../ui/unsaved-drafts';
import { GeneratorFormEditor } from './generator-form-editor';
import { GeneratorTableEditor } from './generator-table-editor';
import { GeneratorTableRawEditor } from './generator-table-raw-editor';
import { SECTION_HEADING_STYLES } from './page-styles';
import { tabKeyTarget } from './tab-keys';
import { UploadKindDialog } from './upload-kind-dialog';

type TableTab = 'design' | 'raw';

const TABLE_TABS: readonly { id: TableTab; label: string }[] = [
  { id: 'design', label: 'Design' },
  { id: 'raw', label: 'Raw' },
];

/** How long what an upload added or replaced stays shown, fading in and out included. */
const NOTICE_MS = 2500;

/** Keeps in this browser whether table results show as JSON. */
const AS_JSON_KEY = 'rrpg.tableResultsAsJson';

function loadAsJson(): boolean {
  try {
    return localStorage.getItem(AS_JSON_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * GM: one random table project. The tables and forms on the left; the selected one in the editor (read only in
 * another game master's public project); rolling on the right, a table's results as the JSON the server sends, a
 * form's as the filled-in texts. Leaving the page or closing the tab with unsaved changes to the open table or form,
 * or to the project's name and description, asks first ({@link UnsavedDrafts}, and {@link unsavedChangesGuard} on
 * its route).
 */
@Component({
  selector: 'app-generator-project-page',
  providers: [UnsavedDrafts],
  imports: [
    ConfirmDialog,
    UploadKindDialog,
    GeneratorFormEditor,
    GeneratorTableEditor,
    GeneratorTableRawEditor,
    Icon,
    PageHeader,
  ],
  template: `
    <app-page-header
      bar
      [heading]="editingProject() ? '' : (project()?.name ?? '')"
      [subtitle]="editingProject() ? '' : project()?.description"
      [back]="backLinks"
    >
      @if (editingProject()) {
        <form
          pageHeaderTitle
          class="project-form"
          (submit)="saveProject($event)"
          (keydown.escape)="cancelProjectEdit()"
        >
          <input
            #projectNameField
            type="text"
            aria-label="Project name"
            maxlength="100"
            required
            [value]="editName()"
            (input)="editName.set(valueOf($event))"
          />
          <input
            type="text"
            class="wide"
            aria-label="Project description"
            placeholder="Description"
            maxlength="2000"
            [value]="editDescription()"
            (input)="editDescription.set(valueOf($event))"
          />
          <label class="check">
            <input
              type="checkbox"
              [checked]="editPublic()"
              (change)="editPublic.set(checkedOf($event))"
            />
            Public
          </label>
          <button type="submit" [disabled]="savingProject() || !editName().trim()">
            {{ savingProject() ? 'Saving...' : 'Save' }}
          </button>
          <button type="button" (click)="cancelProjectEdit()">Cancel</button>
          @if (projectError(); as message) {
            <span class="problem" role="alert">{{ message }}</span>
          }
        </form>
      }
      @if (projectMeta(); as meta) {
        <span pageHeaderTitle class="meta">{{ meta }}</span>
      }
      @if (mine() && !editingProject()) {
        <button
          #editProjectButton
          pageHeaderTitle
          type="button"
          class="icon"
          aria-label="Edit project"
          title="Name, description and whether other game masters can use it"
          (click)="editProject()"
        >
          <app-icon name="edit" />
        </button>
      }
    </app-page-header>

    @if (error(); as message) {
      <p class="problem" role="alert">{{ message }}</p>
    }
    @for (n of notices(); track n.id) {
      <p class="banner success toast" role="status">{{ n.text }}</p>
    }

    <div class="layout">
      <aside class="tables" aria-label="Tables and forms">
        <div class="file-actions">
          @if (mine()) {
            <input
              #uploadInput
              type="file"
              class="sr-only"
              accept=".json,.json5,.zip,.yaml,.yml,.txt,.md,application/json,application/zip,text/plain"
              multiple
              tabindex="-1"
              aria-hidden="true"
              (change)="uploadFiles($event)"
            />
            <button
              type="button"
              class="small with-icon"
              [disabled]="uploading()"
              title="Add tables from table files (.json or .json5, as the magic-item project writes them), forms (.yaml, .yml, .txt, .md) or a ZIP of them"
              (click)="uploadInput.click()"
            >
              <app-icon name="import" [size]="14" />
              {{ uploading() ? 'Uploading...' : 'Upload' }}
            </button>
          }
          <button
            type="button"
            class="small with-icon"
            [disabled]="tables().length === 0 && forms().length === 0"
            title="Download every table as table files in a ZIP, with the forms in a forms folder"
            (click)="downloadAll()"
          >
            <app-icon name="export" [size]="14" />
            Download all
          </button>
        </div>
        <h2>Tables</h2>
        <ul>
          @for (t of tables(); track t.name) {
            <li>
              <button
                type="button"
                class="table-button ellipsis"
                [title]="shown(t.name)"
                [class.active]="t.name === selected()"
                [attr.aria-current]="t.name === selected() ? 'true' : null"
                (click)="select(t.name)"
              >
                {{ shown(t.name) }}
                @if (t.problem) {
                  <span class="to-fix" [title]="'Needs fixing in the Raw tab: ' + t.problem">
                    <app-icon name="info" [size]="12" />
                    <span class="sr-only">(needs fixing)</span>
                  </span>
                }
              </button>
            </li>
          } @empty {
            <li class="empty">No tables yet.</li>
          }
        </ul>
        @if (mine()) {
          <form class="new-table" (submit)="createTable($event)">
            <input
              type="text"
              aria-label="New table name"
              placeholder="New table"
              maxlength="100"
              [value]="newTable()"
              (input)="newTable.set(valueOf($event))"
            />
            <button type="submit" class="small" [disabled]="!newTableName()">Add</button>
          </form>
          @if (newTable().trim() && shown(newTableName()) !== newTable().trim()) {
            <p class="hint">Saved as {{ shown(newTableName()) || '...' }}</p>
          }
        }

        <h2 class="forms-heading">Forms</h2>
        <ul aria-label="Forms">
          @for (f of forms(); track f.name) {
            <li>
              <button
                type="button"
                class="table-button ellipsis"
                [title]="f.name"
                [class.active]="f.name === selected()"
                [attr.aria-current]="f.name === selected() ? 'true' : null"
                (click)="select(f.name)"
              >
                {{ f.name }}
              </button>
            </li>
          } @empty {
            <li class="empty">No forms yet.</li>
          }
        </ul>
        @if (mine()) {
          <form class="new-table" (submit)="createForm($event)">
            <input
              type="text"
              aria-label="New form name"
              placeholder="New form"
              maxlength="100"
              [value]="newForm()"
              (input)="newForm.set(valueOf($event))"
            />
            <button type="submit" class="small" [disabled]="!newFormName()">Add</button>
          </form>
          @if (newForm().trim() && newFormName() !== newForm().trim()) {
            <p class="hint">Saved as {{ newFormName() || '...' }}</p>
          }
        }
      </aside>

      <section
        class="editor"
        [class.raw]="!!draft() && tableTab() === 'raw'"
        [attr.aria-label]="formOpen() ? 'Form' : 'Table'"
      >
        @if (draft() || formDraft() !== null) {
          @if (draft()) {
            <div class="tabs" role="tablist" aria-label="Table view">
              @for (t of tableTabs; track t.id) {
                <button
                  type="button"
                  role="tab"
                  [id]="'table-tab-' + t.id"
                  [attr.aria-selected]="tableTab() === t.id"
                  aria-controls="table-panel"
                  [tabindex]="tableTab() === t.id ? 0 : -1"
                  [class.active]="tableTab() === t.id"
                  [disabled]="t.id === 'design' && !!rawError()"
                  [title]="t.id === 'design' && rawError() ? 'Fix the JSON first' : ''"
                  (click)="setTableTab(t.id)"
                  (keydown)="onTableTabKey($event)"
                >
                  {{ t.label }}
                </button>
              }
            </div>
          }
          <div class="editor-actions">
            @if (formOpen() && mine()) {
              <input
                type="text"
                class="form-name"
                aria-label="Form name"
                maxlength="100"
                [value]="formNameDraft()"
                (input)="formNameDraft.set(valueOf($event))"
              />
            }
            @if (mine()) {
              <button
                type="button"
                class="small with-icon"
                [disabled]="!dirty() || saving() || !!rawError()"
                [title]="rawError() ? 'Fix the JSON first' : 'Save the changes'"
                (click)="save()"
              >
                <app-icon name="save" [size]="14" />
                {{ saving() ? 'Saving...' : 'Save' }}
              </button>
              <button
                type="button"
                class="small with-icon"
                [disabled]="!dirty() || saving()"
                title="Undo the unsaved changes"
                (click)="revert()"
              >
                <app-icon name="revert" [size]="14" />
                Revert
              </button>
              @if (dirty()) {
                <span class="unsaved">Unsaved changes</span>
              }
            }
            <span class="spacer"></span>
            <button
              type="button"
              class="small with-icon"
              [title]="formOpen() ? 'Download this form' : 'Download this table as a table file'"
              (click)="downloadTable()"
            >
              <app-icon name="export" [size]="14" />
              Download
            </button>
            @if (mine()) {
              <button
                type="button"
                class="trash"
                [attr.aria-label]="
                  (formOpen() ? 'Delete form ' : 'Delete table ') + shownSelected()
                "
                [title]="formOpen() ? 'Delete the form' : 'Delete the table'"
                (click)="confirmDeleteTable.set(true)"
              >
                <app-icon name="trash" [size]="16" />
              </button>
            }
          </div>
          @if (saveError(); as message) {
            <pre class="problem save-error" role="alert">{{ message }}</pre>
          }
          @if (warnings().length > 0) {
            <ul class="warnings banner warning" aria-label="Warnings">
              @for (w of warnings(); track $index) {
                <li>{{ w }}</li>
              }
            </ul>
          }
          @if (draft(); as table) {
            <div
              class="tab-panel"
              role="tabpanel"
              id="table-panel"
              [attr.aria-labelledby]="'table-tab-' + tableTab()"
            >
              @if (tableTab() === 'design') {
                <app-generator-table-editor
                  [table]="table"
                  [readOnly]="!mine()"
                  (changed)="draft.set($event ?? table)"
                />
              } @else {
                <app-generator-table-raw-editor
                  [text]="rawText()"
                  [error]="rawError()"
                  [readOnly]="!mine()"
                  (changed)="editRaw($event)"
                />
              }
            </div>
          } @else {
            <app-generator-form-editor
              [text]="formDraft() ?? ''"
              [readOnly]="!mine()"
              (changed)="formDraft.set($event)"
            />
          }
        } @else if (loadingTable()) {
          <p class="empty">Loading...</p>
        } @else {
          <p class="empty">
            {{
              tables().length === 0 && forms().length === 0
                ? mine()
                  ? 'Add a table or form, or upload files.'
                  : 'This project has no tables.'
                : 'Choose a table or form.'
            }}
          </p>
          @if (mine() && tables().length === 0 && forms().length === 0 && sampleSets().length) {
            <p class="empty">Or start from the sample tables that come with RemoteRPG:</p>
            @for (set of sampleSets(); track set.name) {
              <p class="empty">
                <button type="button" [disabled]="uploading()" (click)="addSamples(set.name)">
                  {{ set.name }}: {{ set.tables }} {{ set.tables === 1 ? 'table' : 'tables' }},
                  {{ set.forms }} {{ set.forms === 1 ? 'form' : 'forms' }}
                </button>
              </p>
            }
          }
        }
      </section>

      <aside class="roll" aria-label="Roll">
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
                type="text"
                aria-label="Variables"
                placeholder="value=31, STO=nd(3,6)"
                [value]="variables()"
                (input)="variables.set(valueOf($event))"
              />
            </label>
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
            <label
              class="field check json-toggle"
              title="Show the results as the server sends them"
            >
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
          </div>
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
                  @if (isSheet(r.form, text)) {
                    <button
                      type="button"
                      class="small"
                      title="Open the board with this sheet in the token form"
                      (click)="addAsToken(r.form, text, $index)"
                    >
                      Add as PC/NPC
                    </button>
                  }
                </div>
                <pre class="results">{{ text }}</pre>
              </li>
            }
          </ol>
        }
      </aside>
    </div>

    <app-confirm-dialog
      [open]="pendingSelect() !== null"
      heading="Discard changes?"
      [message]="
        'The changes to this ' +
        (formOpen() ? 'form' : 'table') +
        ' are not saved. Open the other one anyway?'
      "
      confirmLabel="Discard changes"
      (confirmed)="discardAndSelect()"
      (cancelled)="pendingSelect.set(null)"
    />
    <app-confirm-dialog
      [open]="confirmDeleteTable()"
      [heading]="formOpen() ? 'Delete form?' : 'Delete table?'"
      [message]="
        formOpen()
          ? 'Form ' + selected() + ' will be permanently deleted.'
          : 'Table ' + shownSelected() + ' and its sub-tables will be permanently deleted.'
      "
      [confirmLabel]="formOpen() ? 'Delete form' : 'Delete table'"
      (confirmed)="deleteTable()"
      (cancelled)="confirmDeleteTable.set(false)"
    />
    <app-confirm-dialog
      [open]="conflicts().length > 0"
      [heading]="conflictHeading()"
      [message]="
        'The project already has ' +
        conflicts().join(', ') +
        '. Replace ' +
        (conflicts().length === 1 ? 'it' : 'them') +
        ' with the uploaded ' +
        (conflicts().length === 1 ? 'one' : 'ones') +
        '?'
      "
      confirmLabel="Replace"
      (confirmed)="replaceConflicts()"
      (cancelled)="conflicts.set([])"
    />
    @if (undecided().length > 0) {
      <app-upload-kind-dialog
        [files]="undecided()"
        [skip]="undecidedCanSkip()"
        (chosen)="uploadAs($event)"
        (cancelled)="cancelUndecided()"
      />
    }
  `,
  styles: [
    SECTION_HEADING_STYLES,
    `
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      .meta,
      .empty {
        color: var(--muted);
      }
      .meta {
        font-size: var(--text-sm);
      }
      .with-icon,
      .check {
        display: inline-flex;
        align-items: center;
        gap: var(--space-xs);
      }
      .project-form {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-sm);
        flex: 1;
      }
      .project-form .wide {
        flex: 1;
        min-width: 12rem;
      }
      .project-form .problem {
        flex-basis: 100%;
        margin: 0;
      }
      .problem {
        margin: var(--space-sm) var(--space-lg) 0;
        white-space: pre-wrap;
        font-family: inherit;
      }
      /* What an upload added or replaced, shown for a while over the page. */
      .toast {
        position: fixed;
        top: 4rem;
        left: 50%;
        z-index: var(--z-window);
        max-width: min(40rem, calc(100vw - 2rem));
        border: 1px solid var(--border-strong);
        box-shadow: var(--shadow-dialog);
        transform: translateX(-50%);
        pointer-events: none;
        animation:
          toast-in 150ms ease-out,
          toast-out 150ms ease-in ${NOTICE_MS - 150}ms forwards;
      }
      @keyframes toast-in {
        from {
          opacity: 0;
        }
      }
      @keyframes toast-out {
        to {
          opacity: 0;
        }
      }
      .layout {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: 14rem minmax(0, 1fr) 22rem;
        gap: var(--space-lg);
        padding: var(--space-lg);
      }
      .layout > * {
        min-height: 0;
        overflow: auto;
      }
      .tables {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm);
        align-items: stretch;
      }
      .tables ul {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-xs);
      }
      .to-fix {
        color: var(--error);
      }
      .table-button {
        width: 100%;
        text-align: left;
        padding: var(--space-xs) var(--space-sm);
      }
      .new-table {
        display: flex;
        gap: var(--space-xs);
      }
      .new-table input {
        flex: 1;
        min-width: 0;
        padding: var(--space-xs) var(--space-sm);
      }
      .editor {
        padding: var(--space-md) var(--space-lg);
        background: var(--panel);
        border-radius: var(--radius);
      }
      .editor.raw {
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .editor.raw > * {
        flex-shrink: 0;
      }
      .editor.raw > .tab-panel {
        flex: 1 1 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
      }
      .editor.raw app-generator-table-raw-editor {
        flex: 1;
      }
      .editor-actions {
        display: flex;
        align-items: center;
        gap: var(--space-sm);
      }
      .editor-actions,
      .save-error,
      .tabs,
      ul.warnings {
        margin: 0 0 0.8rem;
      }
      .unsaved {
        color: var(--warning);
        font-size: var(--text-sm);
      }
      ul.warnings {
        padding: var(--space-sm) var(--space-md) var(--space-sm) var(--space-2xl);
      }
      .roll form {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm);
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
      .roll .problem {
        margin: 0.6rem 0 0;
      }
      .forms-heading {
        margin-top: 0.8rem;
      }
      .file-actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-xs);
        margin-bottom: 0.4rem;
      }
      .form-name {
        min-width: 10rem;
        padding: var(--space-xs) var(--space-sm);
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
export class GeneratorProjectPage implements OnInit, HasUnsavedChanges {
  protected readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(GeneratorApiService);
  private readonly pendingSheet = inject(PendingSheetImport);

  protected readonly maxRolls = MAX_ROLLS;
  private projectId = '';

  protected readonly project = signal<GeneratorProject | null>(null);
  protected readonly mine = computed(() => this.project()?.mine ?? false);
  protected readonly tables = signal<GeneratorTableSummary[]>([]);
  protected readonly forms = signal<GeneratorFormSummary[]>([]);
  protected readonly error = signal<string | null>(null);
  /** Each notice gets an id of its own, so a new one is a new element and fades in again. */
  private readonly notice = signal<{ id: number; text: string } | null>(null);
  protected readonly notices = computed(() => {
    const n = this.notice();
    return n ? [n] : [];
  });
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private noticeId = 0;

  /** The open table or form; form names have a dot, table names never. */
  protected readonly selected = signal<string | null>(null);
  /** The open table's name as shown, a form's as it is. */
  protected readonly shownSelected = computed(() => this.shown(this.selected() ?? ''));
  protected readonly saved = signal<GeneratorTable | null>(null);
  protected readonly draft = signal<RandomTable | null>(null);
  protected readonly savedForm = signal<GeneratorForm | null>(null);
  protected readonly formDraft = signal<string | null>(null);
  protected readonly formNameDraft = signal('');
  protected readonly formOpen = computed(() => this.savedForm() !== null);
  protected readonly loadingTable = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  protected readonly warnings = computed(() => {
    const problem = this.saved()?.problem;
    if (problem) {
      return [`Fix this table in the Raw tab before it can be rolled: ${problem}`];
    }
    return this.savedForm()?.warnings ?? this.saved()?.warnings ?? [];
  });
  protected readonly tableTabs = TABLE_TABS;
  protected readonly tableTab = signal<TableTab>('design');
  /** The Raw tab's text; while it is valid, {@code draft} is the table it holds. */
  protected readonly rawText = signal('');
  protected readonly rawError = computed(() => {
    if (this.tableTab() !== 'raw' || !this.draft()) {
      return null;
    }
    const parsed = parseTableJson(this.rawText());
    return 'error' in parsed ? parsed.error : null;
  });
  protected readonly dirty = computed(() => {
    const saved = this.saved();
    const draft = this.draft();
    const form = this.savedForm();
    if (saved && saved.table === null) {
      // A table still to be fixed: changed once its uploaded text is.
      return this.rawText() !== (saved.raw ?? '');
    }
    return (
      !!this.rawError() ||
      (!!saved && !!draft && !!saved.table && !sameTable(saved.table, withStoredNames(draft))) ||
      (!!form &&
        (this.formDraft() !== form.content || toFormName(this.formNameDraft()) !== form.name))
    );
  });
  protected readonly pendingSelect = signal<string | null>(null);
  protected readonly confirmDeleteTable = signal(false);

  protected readonly newTable = signal('');
  protected readonly newTableName = computed(() => toTableName(this.newTable()));
  protected readonly newForm = signal('');
  protected readonly newFormName = computed(() => toFormName(this.newForm()));
  protected readonly uploading = signal(false);
  protected readonly conflicts = signal<string[]>([]);
  protected readonly conflictHeading = computed(() => {
    const forms = this.conflicts().filter(isFormName).length;
    const tables = this.conflicts().length - forms;
    return forms === 0
      ? 'Replace tables?'
      : tables === 0
        ? 'Replace forms?'
        : 'Replace tables and forms?';
  });
  private uploadedFiles: File[] = [];
  /** What the user said the uploaded files that are not clearly tables are, kept for a Replace that follows. */
  private uploadKinds: Record<string, UploadFileKind> = {};
  /** Uploaded .json/.json5 files that may be tables or forms: the user is asked, and nothing is saved meanwhile. */
  protected readonly undecided = signal<UndecidedFile[]>([]);
  private undecidedReplace = false;

  /** Up to the projects, or straight back to the board (with the map icon, to tell the two apart). */
  protected readonly backLinks: readonly BackLink[] = [
    { label: 'Projects', route: '/generator', ariaLabel: 'Back to the projects' },
    { ...BACK_TO_BOARD, icon: 'map' },
  ];
  /** Beside the project's name: whether others can use it, or whose it is. */
  protected readonly projectMeta = computed(() => {
    const p = this.project();
    if (!p || this.editingProject()) {
      return null;
    }
    return p.mine ? (p.isPublic ? 'Public' : 'Private') : `By ${p.ownerName}, read only`;
  });

  private readonly projectEditOpen = signal(false);
  /** Whether the project's name, description and Public are being edited (in the header, until saved or cancelled). */
  readonly editingProject = this.projectEditOpen.asReadonly();
  protected readonly editName = signal('');
  protected readonly editDescription = signal('');
  protected readonly editPublic = signal(false);
  protected readonly savingProject = signal(false);
  /** Why the project could not be changed, shown in its form. */
  protected readonly projectError = signal<string | null>(null);
  private readonly projectNameField = viewChild<ElementRef<HTMLInputElement>>('projectNameField');
  private readonly editProjectButton =
    viewChild<ElementRef<HTMLButtonElement>>('editProjectButton');

  /** The table or form to roll. */
  protected readonly rollTable = signal('');
  protected readonly rollingForm = computed(() => isFormName(this.rollTable()));
  protected readonly times = signal(1);
  protected readonly parameters = signal('');
  /** {@code name=expression, ...}: the variables ({@code $name}) the table reads, the same values for every roll. */
  protected readonly variables = signal('');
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
    const on = (event.target as HTMLInputElement).checked;
    this.asJson.set(on);
    try {
      localStorage.setItem(AS_JSON_KEY, String(on));
    } catch {
      // Remembering the choice is a convenience only.
    }
  }

  protected attributesOf(result: GeneratorRollResult): string[] {
    return attributeLines(result.attributes);
  }
  protected readonly copied = signal(false);
  /** The filled-in texts of a form. */
  protected readonly formResults = signal<{ form: string; texts: string[] } | null>(null);
  protected readonly copiedIndex = signal<number | null>(null);

  /** The page's drafts: the open table or form, and the project's name and description while they are edited. */
  private readonly drafts = inject(UnsavedDrafts, { self: true });
  /** Whether the open project form differs from the project as saved. */
  private readonly projectFormDirty = computed(() => {
    const p = this.project();
    return (
      this.editingProject() &&
      !!p &&
      (this.editName() !== p.name ||
        this.editDescription() !== p.description ||
        this.editPublic() !== p.isPublic)
    );
  });

  constructor() {
    this.drafts.track(this.dirty);
    this.drafts.track(this.projectFormDirty);
    // As every edit in place: the cursor into the name when it opens, back to the edit button when it closes.
    moveFocusWithEdit(
      () => this.editingProject(),
      () => this.projectNameField()?.nativeElement,
      () => this.editProjectButton()?.nativeElement,
    );
  }

  ngOnInit(): void {
    this.projectId = this.route.snapshot.paramMap.get('projectId') ?? '';
    void this.load();
  }

  hasUnsavedChanges(): boolean {
    return this.drafts.any();
  }

  /** Tables may have been added in another tab meanwhile. */
  @HostListener('window:focus')
  protected onFocus(): void {
    void this.refreshWarnings();
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  /** Table names with spaces for underscores; form names are file names and stay as they are. */
  protected shown(name: string): string {
    return isFormName(name) ? name : displayTableName(name);
  }

  protected checkedOf(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected select(name: string): void {
    if (name === this.selected()) {
      return;
    }
    if (this.dirty()) {
      this.pendingSelect.set(name);
      return;
    }
    void this.open(name);
  }

  protected discardAndSelect(): void {
    const name = this.pendingSelect();
    this.pendingSelect.set(null);
    if (name) {
      void this.open(name);
    }
  }

  protected revert(): void {
    const form = this.savedForm();
    if (form) {
      this.formDraft.set(form.content);
      this.formNameDraft.set(form.name);
    } else {
      const saved = this.saved();
      if (saved && saved.table === null) {
        this.openToFix(saved);
      } else {
        this.draft.set(saved?.table ?? null);
        this.syncRaw();
      }
    }
    this.saveError.set(null);
  }

  protected setTableTab(tab: TableTab): void {
    if (tab === this.tableTab() || (tab === 'design' && this.rawError())) {
      return;
    }
    this.tableTab.set(tab);
    this.syncRaw();
  }

  /**
   * Arrow keys, Home and End move between the tabs, as in any tab list; not to Design while the JSON is broken, as
   * clicking it does not either.
   */
  protected onTableTabKey(event: KeyboardEvent): void {
    const next = tabKeyTarget(
      event,
      TABLE_TABS.findIndex((t) => t.id === this.tableTab()),
      TABLE_TABS.length,
    );
    if (next !== null) {
      this.setTableTab(TABLE_TABS[next].id);
    }
  }

  /** The raw text as typed; the draft follows it whenever it holds a table. */
  protected editRaw(text: string): void {
    this.rawText.set(text);
    const parsed = parseTableJson(text);
    if ('table' in parsed) {
      this.draft.set(parsed.table);
    }
  }

  /** The Raw tab's text from the draft, as when it is opened. */
  private syncRaw(): void {
    const draft = this.draft();
    this.rawText.set(draft ? tableJson(draft) : '');
  }

  protected async save(): Promise<void> {
    if (this.savedForm()) {
      await this.saveForm();
      return;
    }
    const draft = this.draft();
    const name = this.selected();
    if (!draft || !name || this.rawError()) {
      return;
    }
    this.saving.set(true);
    this.saveError.set(null);
    try {
      const saved = await firstValueFrom(
        this.api.saveTable(this.projectId, name, withStoredNames(draft)),
      );
      this.saved.set(saved);
      this.draft.set(saved.table);
      this.syncRaw();
      if (saved.name !== name) {
        this.selected.set(saved.name);
        if (this.rollTable() === name) {
          this.rollTable.set(saved.name);
        }
        await this.loadTables();
      }
    } catch (e) {
      this.saveError.set(errorText(e, 'Could not save the table.'));
    } finally {
      this.saving.set(false);
    }
  }

  private async saveForm(): Promise<void> {
    const form = this.savedForm();
    const content = this.formDraft();
    if (!form || content === null) {
      return;
    }
    const newName = toFormName(this.formNameDraft()) || form.name;
    this.saving.set(true);
    this.saveError.set(null);
    try {
      const saved = await firstValueFrom(
        this.api.saveForm(this.projectId, form.name, newName, content),
      );
      this.showForm(saved, false);
      if (saved.name !== form.name) {
        if (this.rollTable() === form.name) {
          this.rollTable.set(saved.name);
        }
        await this.loadTables();
      }
    } catch (e) {
      this.saveError.set(errorText(e, 'Could not save the form.'));
    } finally {
      this.saving.set(false);
    }
  }

  protected async createForm(event: Event): Promise<void> {
    event.preventDefault();
    const name = this.newFormName();
    if (!name) {
      return;
    }
    if (this.dirty()) {
      this.error.set('Save or revert the changes to the open one first.');
      return;
    }
    this.error.set(null);
    try {
      const created = await firstValueFrom(this.api.createForm(this.projectId, name));
      this.newForm.set('');
      await this.loadTables();
      this.showForm(created, true);
    } catch (e) {
      this.error.set(errorText(e, 'Could not add the form.'));
    }
  }

  protected isSheet(form: string, text: string): boolean {
    return isSheetForm(form, text);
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

  /** Opens the board with the filled-in sheet in the token form, as its Import button would. */
  protected addAsToken(form: string, text: string, index: number): void {
    this.pendingSheet.set(
      new File([text], this.resultFileName(form, index), { type: 'text/yaml' }),
    );
    void this.router.navigate(['/board']);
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

  protected async createTable(event: Event): Promise<void> {
    event.preventDefault();
    const name = this.newTableName();
    if (!isTableName(name)) {
      return;
    }
    if (this.dirty()) {
      this.error.set('Save or revert the changes to the open table first.');
      return;
    }
    this.error.set(null);
    try {
      const created = await firstValueFrom(this.api.createTable(this.projectId, name));
      this.newTable.set('');
      await this.loadTables();
      this.show(created);
    } catch (e) {
      this.error.set(errorText(e, 'Could not add the table.'));
    }
  }

  protected async deleteTable(): Promise<void> {
    this.confirmDeleteTable.set(false);
    const name = this.selected();
    if (!name) {
      return;
    }
    const form = this.formOpen();
    this.error.set(null);
    try {
      await firstValueFrom(
        form
          ? this.api.deleteForm(this.projectId, name)
          : this.api.deleteTable(this.projectId, name),
      );
      this.selected.set(null);
      this.clearOpen();
      await this.loadTables();
    } catch (e) {
      this.error.set(
        errorText(e, form ? 'Could not delete the form.' : 'Could not delete the table.'),
      );
    }
  }

  protected async uploadFiles(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length > 0) {
      this.uploadedFiles = files;
      this.uploadKinds = {};
      await this.upload(false);
    }
  }

  /** Uploads the files again, now that the user has said what the undecided ones are. */
  protected async uploadAs(kinds: Record<string, UploadFileKind>): Promise<void> {
    this.undecided.set([]);
    this.uploadKinds = { ...this.uploadKinds, ...kinds };
    await this.upload(this.undecidedReplace);
  }

  /**
   * Whether the dialog's other button skips the undecided files and uploads the rest: when more was uploaded than
   * them (several files, or a ZIP). With a single file it cancels the upload.
   */
  protected readonly undecidedCanSkip = computed(
    () =>
      this.undecided().length > 0 &&
      (this.uploadedFiles.length > 1 ||
        this.uploadedFiles.some((f) => f.name.toLowerCase().endsWith('.zip'))),
  );

  protected async cancelUndecided(): Promise<void> {
    const undecided = this.undecided();
    const skip = this.undecidedCanSkip();
    this.undecided.set([]);
    if (skip) {
      await this.uploadAs(Object.fromEntries(undecided.map((f) => [f.file, 'SKIP' as const])));
    } else {
      this.showNotice('Nothing was uploaded.');
    }
  }

  protected async replaceConflicts(): Promise<void> {
    this.conflicts.set([]);
    await this.upload(true);
  }

  protected async downloadAll(): Promise<void> {
    this.error.set(null);
    try {
      const blob = await firstValueFrom(this.api.download(this.projectId));
      downloadBlob(`${safeFileName(this.project()?.name ?? '', 'tables')}.tables.zip`, blob);
    } catch (e) {
      this.error.set(errorText(e, 'Could not download the tables.'));
    }
  }

  protected downloadTable(): void {
    const form = this.savedForm();
    if (form) {
      downloadBlob(form.name, new Blob([form.content], { type: 'text/plain' }));
      return;
    }
    const saved = this.saved();
    if (saved && saved.table === null) {
      downloadBlob(
        `${safeFileName(saved.name, 'table')}.json5`,
        new Blob([saved.raw ?? ''], { type: 'application/json' }),
      );
      return;
    }
    const table = saved?.table;
    if (table) {
      downloadBlob(
        `${safeFileName(table.name, 'table')}.json`,
        new Blob([tableFileText(table)], { type: 'application/json' }),
      );
    }
  }

  /** Opens the project's name, description and Public for editing, with the cursor in the name. */
  protected editProject(): void {
    const p = this.project();
    if (p) {
      this.editName.set(p.name);
      this.editDescription.set(p.description);
      this.editPublic.set(p.isPublic);
      this.projectError.set(null);
      this.projectEditOpen.set(true);
    }
  }

  /** Cancel or Escape: the project stays as it was, and the focus goes back to its edit button. */
  protected cancelProjectEdit(): void {
    this.projectEditOpen.set(false);
  }

  protected async saveProject(event: Event): Promise<void> {
    event.preventDefault();
    if (this.savingProject() || !this.editName().trim()) {
      return;
    }
    this.savingProject.set(true);
    this.projectError.set(null);
    try {
      this.project.set(
        await firstValueFrom(
          this.api.updateProject(this.projectId, {
            name: this.editName().trim(),
            description: this.editDescription().trim(),
            isPublic: this.editPublic(),
          }),
        ),
      );
      this.projectEditOpen.set(false);
    } catch (e) {
      this.projectError.set(errorText(e, 'Could not change the project.'));
    } finally {
      this.savingProject.set(false);
    }
  }

  protected setTimes(event: Event): void {
    const value = Math.round(Number(this.valueOf(event)));
    this.times.set(Number.isFinite(value) ? Math.min(MAX_ROLLS, Math.max(1, value)) : 1);
  }

  protected async roll(event: Event): Promise<void> {
    event.preventDefault();
    const table = this.rollTable();
    if (!table) {
      return;
    }
    this.rolling.set(true);
    this.rollError.set(null);
    try {
      if (isFormName(table)) {
        const texts = await firstValueFrom(this.api.rollForm(this.projectId, table, this.times()));
        this.results.set(null);
        this.formResults.set({ form: table, texts });
      } else {
        this.results.set(
          await firstValueFrom(
            this.api.roll(
              this.projectId,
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

  private async load(): Promise<void> {
    try {
      this.project.set(await firstValueFrom(this.api.project(this.projectId)));
      await this.loadTables();
      if (this.mine() && this.tables().length === 0 && this.forms().length === 0) {
        // Offered to start from; not having them is no reason the project cannot open.
        this.sampleSets.set(await firstValueFrom(this.api.samples()).catch(() => []));
      }
      const first = this.tables()[0] ?? this.forms()[0];
      if (first) {
        await this.open(first.name);
      }
    } catch (e) {
      this.error.set(errorText(e, 'Could not open the project.'));
    }
  }

  /** The sample tables that come with the app, offered while the project (the user's own) is empty. */
  protected readonly sampleSets = signal<SampleSet[]>([]);

  /** Starts the project from a set of sample tables, as if its files were uploaded, and opens the first. */
  protected async addSamples(name: string): Promise<void> {
    this.uploading.set(true);
    this.error.set(null);
    try {
      const result = await firstValueFrom(this.api.addSamples(this.projectId, name));
      this.showNotice(result.added.length ? `Added ${result.added.join(', ')}.` : null);
      if (result.errors.length || result.toFix.length) {
        this.error.set([...result.errors, ...result.toFix].join('\n'));
      }
      await this.loadTables();
      const first = this.tables()[0] ?? this.forms()[0];
      if (first) {
        await this.open(first.name);
      }
    } catch (e) {
      this.error.set(errorText(e, 'Could not add the sample tables.'));
    } finally {
      this.uploading.set(false);
    }
  }

  /** The table and form lists. */
  private async loadTables(): Promise<void> {
    const [tables, forms] = await Promise.all([
      firstValueFrom(this.api.tables(this.projectId)),
      firstValueFrom(this.api.forms(this.projectId)),
    ]);
    this.tables.set(tables);
    this.forms.set(forms);
    const names = [...tables, ...forms].map((t) => t.name);
    if (!names.includes(this.rollTable())) {
      const selected = this.selected();
      this.rollTable.set(selected && names.includes(selected) ? selected : (names[0] ?? ''));
    }
  }

  private async open(name: string): Promise<void> {
    this.selected.set(name);
    this.loadingTable.set(true);
    this.saveError.set(null);
    this.clearOpen();
    const form = isFormName(name);
    try {
      if (form) {
        const opened = await firstValueFrom(this.api.form(this.projectId, name));
        if (this.selected() === name) {
          this.showForm(opened, true);
        }
      } else {
        const table = await firstValueFrom(this.api.table(this.projectId, name));
        if (this.selected() === name) {
          this.show(table);
        }
      }
    } catch (e) {
      this.error.set(
        errorText(e, `Could not open ${form ? 'form' : 'table'} ${this.shown(name)}.`),
      );
    } finally {
      this.loadingTable.set(false);
    }
  }

  /**
   * Checks the open table's or form's references again, e.g. after the tables it names were uploaded, keeping
   * unsaved edits. The warnings are of what is saved.
   */
  private async refreshWarnings(): Promise<void> {
    const name = this.selected();
    if (!name || !(this.saved() || this.savedForm())) {
      return;
    }
    try {
      if (isFormName(name)) {
        const fresh = await firstValueFrom(this.api.form(this.projectId, name));
        this.savedForm.update((s) =>
          s && s.name === fresh.name && this.selected() === name
            ? { ...s, warnings: fresh.warnings }
            : s,
        );
      } else {
        const fresh = await firstValueFrom(this.api.table(this.projectId, name));
        this.saved.update((s) =>
          s && s.name === fresh.name && this.selected() === name
            ? { ...s, warnings: fresh.warnings }
            : s,
        );
      }
    } catch {
      // The warnings stay as they were; opening it again rechecks them.
    }
  }

  private clearOpen(): void {
    this.saved.set(null);
    this.draft.set(null);
    this.rawText.set('');
    this.savedForm.set(null);
    this.formDraft.set(null);
    this.formNameDraft.set('');
  }

  /** Shows what an upload did for a few seconds; the tables are in the list after that. */
  private showNotice(text: string | null): void {
    clearTimeout(this.noticeTimer);
    this.notice.set(text ? { id: ++this.noticeId, text } : null);
    if (text) {
      this.noticeTimer = setTimeout(() => this.notice.set(null), NOTICE_MS);
    }
  }

  private show(table: GeneratorTable): void {
    this.clearOpen();
    this.selected.set(table.name);
    this.saved.set(table);
    if (table.table === null) {
      this.openToFix(table);
    } else {
      this.draft.set(table.table);
      this.syncRaw();
    }
    this.rollTable.set(table.name);
  }

  /**
   * Opens a table still to be fixed in the Raw tab with its uploaded text. While the text does not hold a table, the
   * editor works on an empty one of that name; the Raw tab's error says what to fix.
   */
  private openToFix(table: GeneratorTable): void {
    this.tableTab.set('raw');
    this.draft.set({ name: table.name, entries: [] });
    this.editRaw(table.raw ?? '');
  }

  /** Opens the form; {@code roll} makes it the one to roll as well. */
  private showForm(form: GeneratorForm, roll: boolean): void {
    this.clearOpen();
    this.selected.set(form.name);
    this.savedForm.set(form);
    this.formDraft.set(form.content);
    this.formNameDraft.set(form.name);
    if (roll) {
      this.rollTable.set(form.name);
    }
  }

  private async upload(replace: boolean): Promise<void> {
    this.uploading.set(true);
    this.error.set(null);
    this.showNotice(null);
    try {
      const result = await firstValueFrom(
        this.api.upload(this.projectId, this.uploadedFiles, replace, this.uploadKinds),
      );
      if (result.undecided.length > 0) {
        this.undecidedReplace = replace;
        this.undecided.set(result.undecided);
        return;
      }
      const parts = [];
      if (result.added.length > 0) {
        parts.push(`Added ${result.added.join(', ')}.`);
      }
      if (result.replaced.length > 0) {
        parts.push(`Replaced ${result.replaced.join(', ')}.`);
      }
      this.showNotice(parts.length > 0 ? parts.join(' ') : null);
      const problems = [];
      if (result.errors.length > 0) {
        problems.push(`Left out:\n${result.errors.join('\n')}`);
      }
      if (result.toFix.length > 0) {
        problems.push(`Added, but to be fixed in the Raw tab:\n${result.toFix.join('\n')}`);
      }
      if (problems.length > 0) {
        this.error.set(problems.join('\n\n'));
      }
      await this.loadTables();
      const open = this.selected();
      if (open && result.replaced.includes(open) && !this.dirty()) {
        await this.open(open);
      } else if (!open && this.tables().length + this.forms().length > 0) {
        await this.open(result.added[0] ?? (this.tables()[0] ?? this.forms()[0]).name);
      } else {
        await this.refreshWarnings();
      }
      this.conflicts.set(result.conflicts);
    } catch (e) {
      this.error.set(errorText(e, 'Could not upload the files.'));
    } finally {
      this.uploading.set(false);
    }
  }
}
