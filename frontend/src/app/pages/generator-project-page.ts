import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog } from '../board/confirm-dialog';
import {
  displayTableName,
  downloadBlob,
  GeneratorForm,
  GeneratorFormSummary,
  GeneratorProject,
  SampleSet,
  GeneratorTable,
  GeneratorTableSummary,
  GeneratorUploadResult,
  isFormName,
  isTableName,
  parseTableJson,
  RandomTable,
  safeFileName,
  sameTable,
  tableFileText,
  tableJson,
  toFormName,
  toTableName,
  withStoredNames,
} from '../core/generator';
import { errorText } from '../core/api-error';
import { GeneratorApiService } from '../core/generator-api.service';
import { Icon } from '../ui/icon';
import { HasUnsavedChanges, UnsavedDrafts } from '../ui/unsaved-drafts';
import { GeneratorFormEditor } from './generator-form-editor';
import { GeneratorProjectHeader } from './generator-project-header';
import { GeneratorRollPanel } from './generator-roll-panel';
import { GeneratorTableEditor } from './generator-table-editor';
import { GeneratorTableRawEditor } from './generator-table-raw-editor';
import { GeneratorUpload } from './generator-upload';
import { SECTION_HEADING_STYLES } from './page-styles';
import { tabKeyTarget } from './tab-keys';
import { valueOf } from '../ui/dom-events';

type TableTab = 'design' | 'raw';

const TABLE_TABS: readonly { id: TableTab; label: string }[] = [
  { id: 'design', label: 'Design' },
  { id: 'raw', label: 'Raw' },
];

/** How long what an upload added or replaced stays shown, fading in and out included. */
const NOTICE_MS = 2500;

/**
 * GM: one random table project. Its name and description in the header ({@link GeneratorProjectHeader}); the tables
 * and forms on the left, with the Upload button ({@link GeneratorUpload}); the selected one in the editor (read only
 * in another game master's public project); rolling on the right ({@link GeneratorRollPanel}), a table's results as
 * text or as the JSON the server sends, a form's as the filled-in texts. Leaving the page or closing the tab with
 * unsaved changes to the open table or form, or to the project's name and description, asks first
 * ({@link UnsavedDrafts}, and {@link unsavedChangesGuard} on its route).
 */
@Component({
  selector: 'app-generator-project-page',
  providers: [UnsavedDrafts],
  imports: [
    ConfirmDialog,
    GeneratorFormEditor,
    GeneratorProjectHeader,
    GeneratorRollPanel,
    GeneratorTableEditor,
    GeneratorTableRawEditor,
    GeneratorUpload,
    Icon,
  ],
  host: { '(window:focus)': 'onFocus()' },
  template: `
    <app-generator-project-header [(project)]="project" />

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
            <app-generator-upload
              [projectId]="projectId"
              [afterUpload]="afterUpload"
              [(uploading)]="uploading"
              (notice)="showNotice($event)"
              (problem)="error.set($event)"
            />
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
                  [formNames]="formNames()"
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
        <app-generator-roll-panel
          [projectId]="projectId"
          [tables]="tables()"
          [forms]="forms()"
          [dirty]="dirty()"
          [(rollTable)]="rollTable"
        />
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
  `,
  styles: [
    SECTION_HEADING_STYLES,
    `
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      .empty {
        color: var(--muted);
      }
      .with-icon {
        display: inline-flex;
        align-items: center;
        gap: var(--space-xs);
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
    `,
  ],
})
export class GeneratorProjectPage implements OnInit, HasUnsavedChanges {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(GeneratorApiService);

  protected projectId = '';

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

  protected readonly formNames = computed(() => this.forms().map((f) => f.name));

  /** The table or form to roll. */
  protected readonly rollTable = signal('');

  /**
   * The page's drafts: the open table or form, and the project's name and description while they are edited (which
   * the header tracks itself).
   */
  private readonly drafts = inject(UnsavedDrafts, { self: true });

  constructor() {
    this.drafts.track(this.dirty);
  }

  ngOnInit(): void {
    this.projectId = this.route.snapshot.paramMap.get('projectId') ?? '';
    void this.load();
  }

  hasUnsavedChanges(): boolean {
    return this.drafts.any();
  }

  /** Tables may have been added in another tab meanwhile. */
  protected onFocus(): void {
    void this.refreshWarnings();
  }

  protected readonly valueOf = valueOf;

  /** Table names with spaces for underscores; form names are file names and stay as they are. */
  protected shown(name: string): string {
    return isFormName(name) ? name : displayTableName(name);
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

  /**
   * Saves the open table or form. What is typed while the save is under way stays, and shows as unsaved against what
   * was saved; a save that ends after another table or form was opened (its changes discarded) leaves that one as it
   * is, and only renames what it renamed in the lists.
   */
  protected async save(): Promise<void> {
    if (this.savedForm()) {
      await this.saveForm();
      return;
    }
    const opened = this.saved();
    const draft = this.draft();
    const raw = this.rawText();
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
      if (this.saved() === opened) {
        this.saved.set(saved);
        if (this.draft() === draft && this.rawText() === raw) {
          this.draft.set(saved.table);
          this.syncRaw();
        }
        if (saved.name !== name) {
          this.selected.set(saved.name);
        }
      }
      if (saved.name !== name) {
        if (this.rollTable() === name) {
          this.rollTable.set(saved.name);
        }
        await this.loadTables();
      } else {
        // A new list, so that what is shown of a table's content (the variables it reads) is asked for again
        this.tables.update((tables) =>
          tables.map((t) =>
            t.name === name ? { ...t, updatedAt: saved.updatedAt, problem: null } : t,
          ),
        );
      }
    } catch (e) {
      if (this.saved() === opened) {
        this.saveError.set(errorText(e, 'Could not save the table.'));
      }
    } finally {
      this.saving.set(false);
    }
  }

  private async saveForm(): Promise<void> {
    const form = this.savedForm();
    const content = this.formDraft();
    const nameDraft = this.formNameDraft();
    if (!form || content === null) {
      return;
    }
    const newName = toFormName(nameDraft) || form.name;
    this.saving.set(true);
    this.saveError.set(null);
    try {
      const saved = await firstValueFrom(
        this.api.saveForm(this.projectId, form.name, newName, content),
      );
      if (this.savedForm() === form) {
        if (this.formDraft() === content && this.formNameDraft() === nameDraft) {
          this.showForm(saved, false);
        } else {
          // Typed on meanwhile: what was typed stays, unsaved against what was saved
          this.savedForm.set(saved);
          this.selected.set(saved.name);
        }
      }
      if (saved.name !== form.name) {
        if (this.rollTable() === form.name) {
          this.rollTable.set(saved.name);
        }
        await this.loadTables();
      }
    } catch (e) {
      if (this.savedForm() === form) {
        this.saveError.set(errorText(e, 'Could not save the form.'));
      }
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
  protected showNotice(text: string | null): void {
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

  /**
   * After an upload, before it counts as done: the lists again; the open table or form again when the upload
   * replaced it and it has no unsaved changes, the first one added when none was open, and else its warnings again.
   */
  protected readonly afterUpload = async (result: GeneratorUploadResult): Promise<void> => {
    await this.loadTables();
    const open = this.selected();
    if (open && result.replaced.includes(open) && !this.dirty()) {
      await this.open(open);
    } else if (!open && this.tables().length + this.forms().length > 0) {
      await this.open(result.added[0] ?? (this.tables()[0] ?? this.forms()[0]).name);
    } else {
      await this.refreshWarnings();
    }
  };
}
