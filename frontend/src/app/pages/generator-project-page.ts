import { Component, computed, HostListener, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, CanDeactivateFn, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog } from '../board/confirm-dialog';
import {
  downloadBlob,
  GeneratorProject,
  GeneratorRollResult,
  GeneratorTable,
  GeneratorTableSummary,
  isTableName,
  MAX_ROLLS,
  RandomTable,
  safeFileName,
  sameTable,
  splitList,
  tableFileText,
  toTableName,
} from '../core/generator';
import { errorText, GeneratorApiService } from '../core/generator-api.service';
import { Icon } from '../ui/icon';
import { GeneratorTableEditor } from './generator-table-editor';

/** How long what an upload added or replaced stays shown, fading in and out included. */
const NOTICE_MS = 2500;

/** Leaving the page with unsaved changes to a table asks first. */
export const unsavedTableGuard: CanDeactivateFn<GeneratorProjectPage> = (page) =>
  !page.hasUnsavedChanges() || confirm('Leave without saving the changes to the table?');

/**
 * GM: one random table project. The tables on the left; the selected one in the editor (read only in another game
 * master's public project); rolling on the right, with the results as the JSON the server sends.
 */
@Component({
  selector: 'app-generator-project-page',
  imports: [ConfirmDialog, GeneratorTableEditor, Icon],
  template: `
    <header>
      @if (project(); as p) {
        @if (editingProject()) {
          <form class="project-form" (submit)="saveProject($event)">
            <input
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
            <button type="submit" [disabled]="!editName().trim()">Save</button>
            <button type="button" (click)="editingProject.set(false)">Cancel</button>
          </form>
        } @else {
          <div class="title">
            <h1>{{ p.name }}</h1>
            <span class="meta">
              @if (p.mine) {
                {{ p.isPublic ? 'Public' : 'Private' }}
              } @else {
                By {{ p.ownerName }}, read only
              }
            </span>
            @if (p.description) {
              <p class="description">{{ p.description }}</p>
            }
          </div>
          @if (p.mine) {
            <button
              type="button"
              class="icon"
              aria-label="Edit project"
              title="Name, description and whether other game masters can use it"
              (click)="editProject()"
            >
              <app-icon name="edit" />
            </button>
          }
        }
      }
      <span class="spacer"></span>
      <button
        type="button"
        class="icon"
        aria-label="Back to board"
        title="Back to board"
        (click)="router.navigate(['/board'])"
      >
        <app-icon name="map" />
      </button>
      <button
        type="button"
        class="icon"
        aria-label="Back to the projects"
        title="Back to the projects"
        (click)="router.navigate(['/generator'])"
      >
        <app-icon name="back" />
      </button>
    </header>

    @if (error(); as message) {
      <p class="error" role="alert">{{ message }}</p>
    }
    @for (n of notices(); track n.id) {
      <p class="notice" role="status" [style.--notice-ms]="noticeMs + 'ms'">{{ n.text }}</p>
    }

    <div class="layout">
      <aside class="tables" aria-label="Tables">
        <h2>Tables</h2>
        <ul>
          @for (t of tables(); track t.name) {
            <li>
              <button
                type="button"
                class="table-button"
                [class.active]="t.name === selected()"
                [attr.aria-current]="t.name === selected() ? 'true' : null"
                (click)="select(t.name)"
              >
                {{ t.name }}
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
          @if (newTable().trim() && newTableName() !== newTable().trim()) {
            <p class="hint">Saved as {{ newTableName() || '...' }}</p>
          }
          <input
            #uploadInput
            type="file"
            class="sr-only"
            accept=".json,.zip,application/json,application/zip"
            multiple
            tabindex="-1"
            aria-hidden="true"
            (change)="uploadFiles($event)"
          />
          <button
            type="button"
            class="small with-icon"
            [disabled]="uploading()"
            title="Add tables from table files (.json, as the magic-item project writes them) or a ZIP of them"
            (click)="uploadInput.click()"
          >
            <app-icon name="import" [size]="14" />
            {{ uploading() ? 'Uploading...' : 'Upload' }}
          </button>
        }
        <button
          type="button"
          class="small with-icon"
          [disabled]="tables().length === 0"
          title="Download every table as table files in a ZIP"
          (click)="downloadAll()"
        >
          <app-icon name="export" [size]="14" />
          Download all
        </button>
      </aside>

      <section class="editor" aria-label="Table">
        @if (draft(); as table) {
          <div class="editor-actions">
            @if (mine()) {
              <button type="button" [disabled]="!dirty() || saving()" (click)="save()">
                {{ saving() ? 'Saving...' : 'Save' }}
              </button>
              <button type="button" [disabled]="!dirty() || saving()" (click)="revert()">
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
              title="Download this table as a table file"
              (click)="downloadTable()"
            >
              <app-icon name="export" [size]="14" />
              Download
            </button>
            @if (mine()) {
              <button
                type="button"
                class="trash"
                [attr.aria-label]="'Delete table ' + selected()"
                title="Delete the table"
                (click)="confirmDeleteTable.set(true)"
              >
                <app-icon name="trash" [size]="16" />
              </button>
            }
          </div>
          @if (saveError(); as message) {
            <pre class="error save-error" role="alert">{{ message }}</pre>
          }
          @if (warnings().length > 0) {
            <ul class="warnings" aria-label="Warnings">
              @for (w of warnings(); track $index) {
                <li>{{ w }}</li>
              }
            </ul>
          }
          <app-generator-table-editor
            [table]="table"
            [readOnly]="!mine()"
            (changed)="draft.set($event ?? table)"
          />
        } @else if (loadingTable()) {
          <p class="empty">Loading table...</p>
        } @else {
          <p class="empty">
            {{
              tables().length === 0
                ? mine()
                  ? 'Add a table, or upload table files.'
                  : 'This project has no tables.'
                : 'Choose a table.'
            }}
          </p>
        }
      </section>

      <aside class="roll" aria-label="Roll">
        <h2>Roll</h2>
        <form (submit)="roll($event)">
          <label class="field">
            Table
            <select
              aria-label="Table to roll"
              [value]="rollTable()"
              (change)="rollTable.set(valueOf($event))"
            >
              @for (t of tables(); track t.name) {
                <option [value]="t.name" [selected]="t.name === rollTable()">{{ t.name }}</option>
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
          <button type="submit" [disabled]="!rollTable() || rolling()">
            {{ rolling() ? 'Rolling...' : 'Roll' }}
          </button>
          @if (dirty()) {
            <p class="hint">Rolls the saved tables: save to roll your changes.</p>
          }
        </form>
        @if (rollError(); as message) {
          <pre class="error" role="alert">{{ message }}</pre>
        }
        @if (results(); as r) {
          <div class="results-head">
            <span>{{ r.length }} {{ r.length === 1 ? 'result' : 'results' }}</span>
            <button type="button" class="small" (click)="copyResults()">
              {{ copied() ? 'Copied' : 'Copy' }}
            </button>
          </div>
          <pre class="results" aria-label="Results">{{ resultsJson() }}</pre>
        }
      </aside>
    </div>

    <app-confirm-dialog
      [open]="pendingSelect() !== null"
      heading="Discard changes?"
      message="The changes to this table are not saved. Open the other table anyway?"
      confirmLabel="Discard changes"
      (confirmed)="discardAndSelect()"
      (cancelled)="pendingSelect.set(null)"
    />
    <app-confirm-dialog
      [open]="confirmDeleteTable()"
      heading="Delete table?"
      [message]="'Table ' + selected() + ' and its sub-tables will be permanently deleted.'"
      confirmLabel="Delete table"
      (confirmed)="deleteTable()"
      (cancelled)="confirmDeleteTable.set(false)"
    />
    <app-confirm-dialog
      [open]="conflicts().length > 0"
      heading="Replace tables?"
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
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
    }
    header {
      display: flex;
      align-items: center;
      gap: 0.8rem;
      padding: 0.6rem 1rem;
      background: var(--panel);
    }
    .title {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0.2rem 0.8rem;
    }
    h1 {
      margin: 0;
      font-size: 1.25rem;
    }
    h2 {
      margin: 0 0 0.6rem;
      font-size: 1rem;
    }
    .meta,
    .description,
    .empty,
    .hint {
      color: var(--muted);
    }
    .meta {
      font-size: 0.85rem;
    }
    .description {
      flex-basis: 100%;
      margin: 0;
      font-size: 0.9rem;
    }
    .spacer {
      flex: 1;
    }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.35rem 0.6rem;
    }
    .with-icon {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
    }
    .project-form {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
      flex: 1;
    }
    .project-form .wide {
      flex: 1;
      min-width: 12rem;
    }
    .check {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
    }
    .error {
      color: #ff8a8a;
      margin: 0.5rem 1rem 0;
      white-space: pre-wrap;
      font-family: inherit;
    }
    .notice {
      position: fixed;
      top: 4rem;
      left: 50%;
      z-index: 50;
      max-width: min(40rem, calc(100vw - 2rem));
      margin: 0;
      padding: 0.5rem 0.8rem;
      border: 1px solid #ffffff33;
      border-radius: 8px;
      background: #1f3a2a;
      box-shadow: 0 10px 30px #000000aa;
      transform: translateX(-50%);
      pointer-events: none;
      animation:
        notice-in 150ms ease-out,
        notice-out 150ms ease-in calc(var(--notice-ms) - 150ms) forwards;
    }
    @keyframes notice-in {
      from {
        opacity: 0;
      }
    }
    @keyframes notice-out {
      to {
        opacity: 0;
      }
    }
    .layout {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 14rem minmax(0, 1fr) 22rem;
      gap: 1rem;
      padding: 1rem;
    }
    .layout > * {
      min-height: 0;
      overflow: auto;
    }
    .tables {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      align-items: stretch;
    }
    .tables ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }
    .table-button {
      width: 100%;
      text-align: left;
      padding: 0.35rem 0.6rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .new-table {
      display: flex;
      gap: 0.3rem;
    }
    .new-table input {
      flex: 1;
      min-width: 0;
      padding: 0.3rem 0.5rem;
    }
    .hint {
      margin: 0;
      font-size: 0.8rem;
    }
    .editor {
      padding: 0.8rem 1rem;
      background: var(--panel);
      border-radius: 10px;
    }
    .editor-actions {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin-bottom: 0.8rem;
    }
    .unsaved {
      color: #e0b050;
      font-size: 0.85rem;
    }
    .save-error {
      margin: 0 0 0.8rem;
    }
    ul.warnings {
      margin: 0 0 0.8rem;
      padding: 0.5rem 0.8rem 0.5rem 1.8rem;
      border-radius: 8px;
      background: #3a331f;
      font-size: 0.85rem;
    }
    .roll form {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }
    .results-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin: 1rem 0 0.4rem;
      color: var(--muted);
      font-size: 0.85rem;
    }
    pre.results {
      margin: 0;
      padding: 0.7rem;
      background: #00000055;
      border-radius: 8px;
      font-size: 0.8rem;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .roll .error {
      margin: 0.6rem 0 0;
    }
  `,
})
export class GeneratorProjectPage implements OnInit {
  protected readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(GeneratorApiService);

  protected readonly maxRolls = MAX_ROLLS;
  private projectId = '';

  protected readonly project = signal<GeneratorProject | null>(null);
  protected readonly mine = computed(() => this.project()?.mine ?? false);
  protected readonly tables = signal<GeneratorTableSummary[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly noticeMs = NOTICE_MS;
  /** Each notice gets an id of its own, so a new one is a new element and fades in again. */
  private readonly notice = signal<{ id: number; text: string } | null>(null);
  protected readonly notices = computed(() => {
    const n = this.notice();
    return n ? [n] : [];
  });
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private noticeId = 0;

  protected readonly selected = signal<string | null>(null);
  protected readonly saved = signal<GeneratorTable | null>(null);
  protected readonly draft = signal<RandomTable | null>(null);
  protected readonly loadingTable = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  protected readonly warnings = computed(() => this.saved()?.warnings ?? []);
  protected readonly dirty = computed(() => {
    const saved = this.saved();
    const draft = this.draft();
    return !!saved && !!draft && !sameTable(saved.table, draft);
  });
  protected readonly pendingSelect = signal<string | null>(null);
  protected readonly confirmDeleteTable = signal(false);

  protected readonly newTable = signal('');
  protected readonly newTableName = computed(() => toTableName(this.newTable()));
  protected readonly uploading = signal(false);
  protected readonly conflicts = signal<string[]>([]);
  private uploadedFiles: File[] = [];

  protected readonly editingProject = signal(false);
  protected readonly editName = signal('');
  protected readonly editDescription = signal('');
  protected readonly editPublic = signal(false);

  protected readonly rollTable = signal('');
  protected readonly times = signal(1);
  protected readonly parameters = signal('');
  protected readonly rolling = signal(false);
  protected readonly rollError = signal<string | null>(null);
  protected readonly results = signal<GeneratorRollResult[] | null>(null);
  protected readonly resultsJson = computed(() => JSON.stringify(this.results(), null, 2));
  protected readonly copied = signal(false);

  ngOnInit(): void {
    this.projectId = this.route.snapshot.paramMap.get('projectId') ?? '';
    void this.load();
  }

  hasUnsavedChanges(): boolean {
    return this.dirty();
  }

  @HostListener('window:beforeunload', ['$event'])
  protected beforeUnload(event: BeforeUnloadEvent): void {
    if (this.dirty()) {
      event.preventDefault();
    }
  }

  /** Tables may have been added in another tab meanwhile. */
  @HostListener('window:focus')
  protected onFocus(): void {
    void this.refreshWarnings();
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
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
    this.draft.set(this.saved()?.table ?? null);
    this.saveError.set(null);
  }

  protected async save(): Promise<void> {
    const draft = this.draft();
    const name = this.selected();
    if (!draft || !name) {
      return;
    }
    this.saving.set(true);
    this.saveError.set(null);
    try {
      const saved = await firstValueFrom(this.api.saveTable(this.projectId, name, draft));
      this.saved.set(saved);
      this.draft.set(saved.table);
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
    this.error.set(null);
    try {
      await firstValueFrom(this.api.deleteTable(this.projectId, name));
      this.selected.set(null);
      this.saved.set(null);
      this.draft.set(null);
      await this.loadTables();
    } catch (e) {
      this.error.set(errorText(e, 'Could not delete the table.'));
    }
  }

  protected async uploadFiles(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length > 0) {
      this.uploadedFiles = files;
      await this.upload(false);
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
    const table = this.saved()?.table;
    if (table) {
      downloadBlob(
        `${safeFileName(table.name, 'table')}.json`,
        new Blob([tableFileText(table)], { type: 'application/json' }),
      );
    }
  }

  protected editProject(): void {
    const p = this.project();
    if (p) {
      this.editName.set(p.name);
      this.editDescription.set(p.description);
      this.editPublic.set(p.isPublic);
      this.editingProject.set(true);
    }
  }

  protected async saveProject(event: Event): Promise<void> {
    event.preventDefault();
    this.error.set(null);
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
      this.editingProject.set(false);
    } catch (e) {
      this.error.set(errorText(e, 'Could not change the project.'));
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
      this.results.set(
        await firstValueFrom(
          this.api.roll(this.projectId, table, this.times(), splitList(this.parameters())),
        ),
      );
    } catch (e) {
      this.results.set(null);
      this.rollError.set(errorText(e, 'Could not roll the table.'));
    } finally {
      this.rolling.set(false);
    }
  }

  protected async copyResults(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.resultsJson());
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
      const first = this.tables()[0];
      if (first) {
        await this.open(first.name);
      }
    } catch (e) {
      this.error.set(errorText(e, 'Could not open the project.'));
    }
  }

  private async loadTables(): Promise<void> {
    const tables = await firstValueFrom(this.api.tables(this.projectId));
    this.tables.set(tables);
    if (!tables.some((t) => t.name === this.rollTable())) {
      this.rollTable.set(this.selected() ?? tables[0]?.name ?? '');
    }
  }

  private async open(name: string): Promise<void> {
    this.selected.set(name);
    this.loadingTable.set(true);
    this.saveError.set(null);
    this.draft.set(null);
    try {
      const table = await firstValueFrom(this.api.table(this.projectId, name));
      if (this.selected() === name) {
        this.show(table);
      }
    } catch (e) {
      this.error.set(errorText(e, `Could not open table ${name}.`));
    } finally {
      this.loadingTable.set(false);
    }
  }

  /**
   * Checks the open table's references again, e.g. after the tables it names were uploaded, keeping unsaved edits.
   * The warnings are of the saved table.
   */
  private async refreshWarnings(): Promise<void> {
    const name = this.selected();
    if (!name || !this.saved()) {
      return;
    }
    try {
      const fresh = await firstValueFrom(this.api.table(this.projectId, name));
      this.saved.update((s) =>
        s && s.name === fresh.name && this.selected() === name
          ? { ...s, warnings: fresh.warnings }
          : s,
      );
    } catch {
      // The warnings stay as they were; opening the table again rechecks them.
    }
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
    this.selected.set(table.name);
    this.saved.set(table);
    this.draft.set(table.table);
    this.rollTable.set(table.name);
  }

  private async upload(replace: boolean): Promise<void> {
    this.uploading.set(true);
    this.error.set(null);
    this.showNotice(null);
    try {
      const result = await firstValueFrom(
        this.api.upload(this.projectId, this.uploadedFiles, replace),
      );
      const parts = [];
      if (result.added.length > 0) {
        parts.push(`Added ${result.added.join(', ')}.`);
      }
      if (result.replaced.length > 0) {
        parts.push(`Replaced ${result.replaced.join(', ')}.`);
      }
      this.showNotice(parts.length > 0 ? parts.join(' ') : null);
      if (result.errors.length > 0) {
        this.error.set(`Left out:\n${result.errors.join('\n')}`);
      }
      await this.loadTables();
      const open = this.selected();
      if (open && result.replaced.includes(open) && !this.dirty()) {
        await this.open(open);
      } else if (!open && this.tables().length > 0) {
        await this.open(result.added[0] ?? this.tables()[0].name);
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
