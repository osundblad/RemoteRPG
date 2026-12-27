import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { TabPanel, Tabs } from '../ui/tabs';
import { NoticeService } from '../ui/notices';
import { downloadBlob, downloadText, safeFileName } from '../core/download';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog } from '../board/confirm-dialog';
import {
  displayTableName,
  isFormName,
  isHitLocationsForm,
  isTableName,
  toFormName,
  toTableName,
  withStoredNames,
} from '../core/generator';
import { parseTableJson, sameTable, tableFileText, tableJson } from '../core/table-json';
import {
  GeneratorForm,
  GeneratorFormSummary,
  GeneratorProject,
  GeneratorSearchTexts,
  GeneratorTable,
  GeneratorTableSummary,
  GeneratorUploadResult,
  RandomTable,
  SampleSet,
} from '../core/generator-models';
import { errorText } from '../core/api-error';
import { formLabel, rolledName } from '../core/creatures';
import { formLabels, withFormLabels } from '../core/form-labels';
import {
  countLabels,
  labelMatches,
  namesLabel,
  parseQuery,
  toggleLabelQuery,
  withTableLabels,
} from '../core/labels';
import { NAME_ORDER, search } from '../core/search';
import { GeneratorApiService } from '../core/generator-api.service';
import { Icon } from '../ui/icon';
import { HasUnsavedChanges, UnsavedDrafts } from '../ui/unsaved-drafts';
import { GeneratorFormEditor } from './generator-form-editor';
import { HitLocationFormEditor } from './hit-location-form-editor';
import { hitLocationFormText, hitLocationTableFromYaml } from '../core/hit-location-yaml';
import { MAX_FORM_TEXT } from '../core/library-bodies';
import { MAX_HIT_LOCATION_NAME } from '../core/hit-table-checks';
import { onlyRoll } from '../core/hit-tables';
import { freeSpot } from '../core/hit-figure';
import { GeneratorProjectHeader } from './generator-project-header';
import { GeneratorRollPanel } from './generator-roll-panel';
import { GeneratorTableEditor } from './generator-table-editor';
import { GeneratorTableRawEditor } from './generator-table-raw-editor';
import { GeneratorUpload } from './generator-upload';
import { ItemLabels } from './item-labels';
import { SearchField } from '../ui/search-field';
import { SECTION_HEADING_STYLES } from './page-styles';
import { valueOf } from '../ui/dom-events';
import { LimitsService } from '../core/limits';

type TableTab = 'design' | 'raw';

const TABLE_TABS: readonly { id: TableTab; label: string }[] = [
  { id: 'design', label: 'Design' },
  { id: 'raw', label: 'Raw' },
];

/** The most labels listed at once; the search finds the others. */
const MOST_LABELS = 500;

/** The name of the hit location table a form's text holds, trimmed; empty when it holds none. */
function tableNameIn(text: string): string {
  const read = hitLocationTableFromYaml(text);
  return read.ok ? read.table.name.trim() : '';
}

/**
 * GM: one random table project. Its name and description in the header ({@link GeneratorProjectHeader}); the tables
 * and forms on the left, with the Upload button ({@link GeneratorUpload}); the selected one in the editor (read only
 * in another game master's public project; on arrival the one `?open=` names, as Edit in Tables links to a creature
 * form, else the first table); rolling on the right ({@link GeneratorRollPanel}), a table's results as
 * text or as the JSON the server sends, a form's as the filled-in texts. Leaving the page or closing the tab with
 * unsaved changes to the open table or form, or to the project's name and description, asks first
 * ({@link UnsavedDrafts}, and {@link unsavedChangesGuard} on its route).
 */
@Component({
  selector: 'app-generator-project-page',
  providers: [UnsavedDrafts],
  imports: [
    TabPanel,
    Tabs,
    ConfirmDialog,
    GeneratorFormEditor,
    HitLocationFormEditor,
    GeneratorProjectHeader,
    GeneratorRollPanel,
    GeneratorTableEditor,
    GeneratorTableRawEditor,
    GeneratorUpload,
    Icon,
    ItemLabels,
    SearchField,
  ],
  host: { '(window:focus)': 'onFocus()' },
  template: `
    <app-generator-project-header [(project)]="project" />

    @if (error(); as message) {
      <p class="problem" role="alert">{{ message }}</p>
    }

    <div class="layout">
      <aside class="tables" aria-label="Tables and forms">
        <div class="find">
          <div class="file-actions">
            @if (mine()) {
              <app-generator-upload
                [projectId]="projectId"
                [afterUpload]="afterUpload"
                [(uploading)]="uploading"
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
          <app-search-field
            label="Search tables and forms"
            placeholder="Search tables and forms..."
            tip="Finds tables and forms by name or label, then by what they hold (a form's text, a table's rows). Enter opens the first found, Escape clears."
            [labels]="projectLabels()"
            [(value)]="query"
            (enter)="openFirstFound($event)"
            (escape)="clearSearch($event)"
          />
          @if (nothingFound()) {
            <p class="empty" role="status">Nothing matches "{{ query().trim() }}".</p>
          }
        </div>
        <div class="lists">
          @if (projectLabels().length) {
            <section class="list" aria-labelledby="labels-heading">
              <div class="list-heading">
                <h2 id="labels-heading">
                  Labels
                  <span class="count">· {{ labelCountText() }}</span>
                </h2>
              </div>
              <ul class="plain-list label-list" aria-label="Labels">
                @for (label of shownLabels().slice(0, mostLabels); track label.key) {
                  @let chosen = namesLabel(parsedQuery(), label.name);
                  <li>
                    <button
                      type="button"
                      class="tag match"
                      [class.chosen]="chosen"
                      [attr.aria-pressed]="chosen"
                      [title]="
                        chosen
                          ? 'Stop showing only what is labeled ' + label.name
                          : 'Show only what is labeled ' + label.name
                      "
                      (click)="toggleLabel(label.name)"
                    >
                      {{ label.name }} <span class="count">{{ label.count }}</span>
                    </button>
                  </li>
                } @empty {
                  <li class="empty">No label matches.</li>
                }
                @if (shownLabels().length > mostLabels) {
                  <li class="empty">The first {{ mostLabels }}. Search to find the others.</li>
                }
              </ul>
            </section>
          }
          <section class="list" aria-labelledby="tables-heading">
            <div class="list-heading">
              <h2 id="tables-heading">
                Tables
                <span class="count">· {{ countText(foundTables().length, tables().length) }}</span>
              </h2>
              @if (mine()) {
                <button
                  type="button"
                  class="small with-icon"
                  title="Add a table"
                  [attr.aria-expanded]="adding() === 'table'"
                  (click)="startAdding('table')"
                >
                  <app-icon name="plus" [size]="14" />
                  New
                </button>
              }
            </div>
            @if (adding() === 'table') {
              <form class="new-table" (submit)="createTable($event)">
                <input
                  #newName
                  type="text"
                  aria-label="New table name"
                  placeholder="Table name"
                  [attr.maxlength]="limits().tableNameLength"
                  [value]="newTable()"
                  (input)="newTable.set(valueOf($event))"
                  (keydown.escape)="stopAdding($event)"
                />
                <button type="submit" class="small" [disabled]="!newTableName()">Add</button>
              </form>
              @if (newTable().trim() && shown(newTableName()) !== newTable().trim()) {
                <p class="hint">Saved as {{ shown(newTableName()) || '...' }}</p>
              }
            }
            <ul class="plain-list" aria-label="Tables">
              @for (found of foundTables(); track found.item.name) {
                @let item = found.item;
                <li>
                  <button
                    type="button"
                    class="table-button ellipsis"
                    [title]="shown(item.name)"
                    [class.active]="item.name === selected()"
                    [attr.aria-current]="item.name === selected() ? 'true' : null"
                    (click)="select(item.name)"
                  >
                    {{ shown(item.name) }}
                    @if (item.problem) {
                      <span class="to-fix" [title]="'Needs fixing in the Raw tab: ' + item.problem">
                        <app-icon name="info" [size]="12" />
                        <span class="sr-only">(needs fixing)</span>
                      </span>
                    }
                    @if (found.line) {
                      <span class="found">{{ found.line }}</span>
                    }
                  </button>
                </li>
              } @empty {
                <li class="empty">
                  @if (!searching()) {
                    No tables yet.
                  } @else if (offerNew() && mine()) {
                    <!-- Hidden while its name field, given what was searched for, is open -->
                    @if (adding() !== 'table') {
                      <button
                        type="button"
                        class="small with-icon"
                        (click)="startAdding('table', query())"
                      >
                        <app-icon name="plus" [size]="14" />
                        New table "{{ query().trim() }}"
                      </button>
                    }
                  } @else {
                    No table matches.
                  }
                </li>
              }
            </ul>
          </section>

          <section class="list" aria-labelledby="forms-heading">
            <div class="list-heading">
              <h2 id="forms-heading">
                Forms
                <span class="count"
                  >· {{ countText(foundPlainForms().length, plainForms().length) }}</span
                >
              </h2>
              @if (mine()) {
                <button
                  type="button"
                  class="small with-icon"
                  title="Add a form"
                  [attr.aria-expanded]="adding() === 'form'"
                  (click)="startAdding('form')"
                >
                  <app-icon name="plus" [size]="14" />
                  New
                </button>
              }
            </div>
            @if (adding() === 'form') {
              <form class="new-table" (submit)="createForm($event)">
                <input
                  #newName
                  type="text"
                  aria-label="New form name"
                  placeholder="Form name"
                  [attr.maxlength]="limits().tableNameLength"
                  [value]="newForm()"
                  (input)="newForm.set(valueOf($event))"
                  (keydown.escape)="stopAdding($event)"
                />
                <button type="submit" class="small" [disabled]="!newFormName()">Add</button>
              </form>
              @if (newForm().trim() && newFormName() !== newForm().trim()) {
                <p class="hint">Saved as {{ newFormName() || '...' }}</p>
              }
            }
            <ul class="plain-list" aria-label="Forms">
              @for (found of foundPlainForms(); track found.item.name) {
                @let item = found.item;
                <li>
                  <button
                    type="button"
                    class="table-button ellipsis"
                    [title]="item.name"
                    [class.active]="item.name === selected()"
                    [attr.aria-current]="item.name === selected() ? 'true' : null"
                    (click)="select(item.name)"
                  >
                    {{ item.name }}
                    @if (found.line) {
                      <span class="found">{{ found.line }}</span>
                    }
                  </button>
                </li>
              } @empty {
                <li class="empty">
                  @if (!searching()) {
                    No forms yet.
                  } @else if (offerNew() && mine()) {
                    <!-- Hidden while its name field, given what was searched for, is open -->
                    @if (adding() !== 'form') {
                      <button
                        type="button"
                        class="small with-icon"
                        (click)="startAdding('form', query())"
                      >
                        <app-icon name="plus" [size]="14" />
                        New form "{{ query().trim() }}"
                      </button>
                    }
                  } @else {
                    No form matches.
                  }
                </li>
              }
            </ul>
          </section>

          @if (mine() || bodies().length) {
            <section class="list" aria-labelledby="bodies-heading">
              <div class="list-heading">
                <h2 id="bodies-heading">
                  Hit location tables
                  <span class="count"
                    >· {{ countText(foundBodies().length, bodies().length) }}</span
                  >
                </h2>
                @if (mine()) {
                  <button
                    type="button"
                    class="small with-icon"
                    title="Add a hit location table, for campaigns to copy to their Hit points"
                    [attr.aria-expanded]="adding() === 'body'"
                    (click)="startAdding('body')"
                  >
                    <app-icon name="plus" [size]="14" />
                    New
                  </button>
                }
              </div>
              @if (adding() === 'body') {
                <form class="new-table" (submit)="createBody($event)">
                  <input
                    #newName
                    type="text"
                    aria-label="New hit location table name"
                    placeholder="Table name"
                    [maxLength]="maxBodyName"
                    [value]="newBody()"
                    (input)="newBody.set(valueOf($event))"
                    (keydown.escape)="stopAdding($event)"
                  />
                  <button type="submit" class="small" [disabled]="!newBody().trim()">Add</button>
                </form>
              }
              <ul class="plain-list" aria-label="Hit location tables">
                @for (found of foundBodies(); track found.item.name) {
                  @let item = found.item;
                  <li>
                    <button
                      type="button"
                      class="table-button ellipsis"
                      [title]="item.name"
                      [class.active]="item.name === selected()"
                      [attr.aria-current]="item.name === selected() ? 'true' : null"
                      (click)="select(item.name)"
                    >
                      {{ bodyName(item.name) }}
                      @if (found.line) {
                        <span class="found">{{ found.line }}</span>
                      }
                    </button>
                  </li>
                } @empty {
                  <li class="empty">
                    {{
                      searching() ? 'No hit location table matches.' : 'No hit location tables yet.'
                    }}
                  </li>
                }
              </ul>
            </section>
          }
        </div>
      </aside>

      <section
        class="editor"
        [class.raw]="!!draft() && tableTab() === 'raw'"
        [attr.aria-label]="bodyOpen() ? 'Hit location table' : formOpen() ? 'Form' : 'Table'"
      >
        @if (draft() || formDraft() !== null) {
          @if (draft()) {
            <app-tabs
              class="table-tabs"
              label="Table view"
              idPrefix="table"
              [tabs]="tableTabs()"
              [selected]="tableTab()"
              (chosen)="setTableTab($event)"
            />
          }
          <div class="editor-actions">
            @if (formOpen() && !bodyOpen() && mine()) {
              <input
                type="text"
                class="form-name"
                aria-label="Form name"
                [attr.maxlength]="limits().tableNameLength"
                [value]="formNameDraft()"
                (input)="formNameDraft.set(valueOf($event))"
              />
            }
            @if (mine()) {
              <button
                type="button"
                class="small with-icon"
                [disabled]="!dirty() || saving() || !!rawError() || !!bodyProblem()"
                [title]="rawError() ? 'Fix the JSON first' : (bodyProblem() ?? 'Save the changes')"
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
              [title]="
                bodyOpen()
                  ? 'Download this hit location table, for a campaign to upload to its Hit points'
                  : formOpen()
                    ? 'Download this form'
                    : 'Download this table as a table file'
              "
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
                  (bodyOpen()
                    ? 'Delete hit location table '
                    : formOpen()
                      ? 'Delete form '
                      : 'Delete table ') + shownSelected()
                "
                [title]="
                  bodyOpen()
                    ? 'Delete the hit location table'
                    : formOpen()
                      ? 'Delete the form'
                      : 'Delete the table'
                "
                (click)="confirmDeleteTable.set(true)"
              >
                <app-icon name="trash" [size]="16" />
              </button>
            }
          </div>
          @if (mine() || openLabels().length) {
            <app-item-labels
              class="item-labels"
              [labels]="openLabels()"
              [known]="projectLabels()"
              [readOnly]="!mine()"
              [disabled]="!!labelsLocked()"
              [disabledTitle]="labelsLocked() ?? ''"
              (changed)="setLabels($event)"
            />
          }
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
            <div class="tab-panel" appTabPanel="table" [tab]="tableTab()">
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
          } @else if (bodyOpen()) {
            <app-hit-location-form-editor
              [text]="formDraft() ?? ''"
              [readOnly]="!mine()"
              (changed)="setBodyText($event)"
            />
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
          [forms]="plainForms()"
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
      (canceled)="pendingSelect.set(null)"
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
      (canceled)="confirmDeleteTable.set(false)"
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
      /* The buttons and the search stay put; the lists below them scroll. */
      .layout > .tables {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm);
        overflow: hidden;
      }
      .find {
        display: flex;
        flex-direction: column;
        gap: var(--space-xs);
      }
      .find .empty {
        margin: 0;
      }
      .lists {
        flex: 1;
        min-height: 0;
        overflow: auto;
        display: flex;
        flex-direction: column;
        gap: 0.8rem;
      }
      .list {
        display: flex;
        flex-direction: column;
        gap: var(--space-xs);
      }
      /* Each heading, with its New button, stays in sight while its own list scrolls under it. */
      .list-heading {
        position: sticky;
        top: 0;
        z-index: 1;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-xs);
        background: var(--bg);
      }
      .list-heading h2 {
        margin: 0;
      }
      /* Kept on one line, so a long heading (Hit location tables) breaks before the dot, not after it. */
      .count {
        color: var(--muted);
        font-weight: normal;
        font-size: var(--text-sm);
        white-space: nowrap;
      }
      .tables ul {
        display: flex;
        flex-direction: column;
        gap: var(--space-xs);
      }
      /* The labels wrap like words, each a tag with how many carry it; the one the search names is filled. */
      .tables ul.label-list {
        flex-direction: row;
        flex-wrap: wrap;
        gap: 0.35rem;
      }
      .label-list .count {
        color: var(--muted);
      }
      .label-list .chosen {
        background: var(--accent-fill);
        border-color: transparent;
        color: #fff;
      }
      .label-list .chosen .count {
        color: inherit;
      }
      .item-labels {
        display: block;
        margin: var(--space-xs) 0;
      }
      .to-fix {
        color: var(--error);
      }
      .table-button {
        width: 100%;
        text-align: left;
        padding: var(--space-xs) var(--space-sm);
        /* Scrolled into view below the sticky heading, not under it. */
        scroll-margin-top: 2.4rem;
      }
      /* The line of its text a table or form was found by, under its name. */
      .found {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        color: var(--muted);
        font-size: var(--text-sm);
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
      .table-tabs,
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
      .file-actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-xs);
        margin-bottom: var(--space-2xs);
      }
      .form-name {
        min-width: 10rem;
        padding: var(--space-xs) var(--space-sm);
      }
    `,
  ],
})
export class GeneratorProjectPage implements OnInit, HasUnsavedChanges {
  private readonly limitsService = inject(LimitsService);
  protected readonly limits = this.limitsService.limits;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(GeneratorApiService);

  protected projectId = '';

  protected readonly project = signal<GeneratorProject | null>(null);
  protected readonly mine = computed(() => this.project()?.mine ?? false);
  protected readonly tables = signal<GeneratorTableSummary[]>([]);
  protected readonly forms = signal<GeneratorFormSummary[]>([]);
  protected readonly error = signal<string | null>(null);
  /** What adding the sample tables added, told for a few seconds at the top of the page. */
  private readonly notices = inject(NoticeService);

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
  /** Whether the open form holds a hit location table, as its draft says (its first line may be typed away). */
  protected readonly bodyOpen = computed(() => {
    const form = this.savedForm();
    return !!form && isHitLocationsForm(form.name, this.formDraft() ?? '');
  });
  /** Why the open hit location table cannot be saved, as its editor finds; null when it can, or is none. */
  protected readonly bodyProblem = computed(() =>
    this.bodyOpen() ? (this.bodyEditor()?.problem() ?? null) : null,
  );
  private readonly bodyEditor = viewChild(HitLocationFormEditor);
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
  /** Design is not to be chosen while the JSON is broken, as there is no table to design. */
  protected readonly tableTabs = computed(() =>
    TABLE_TABS.map((t) =>
      t.id === 'design' && this.rawError()
        ? { ...t, disabled: true, title: 'Fix the JSON first' }
        : t,
    ),
  );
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
  /** The forms that hold a hit location table rather than text to fill in, listed on their own. */
  protected readonly bodies = computed(() => this.forms().filter((f) => this.isBody(f.name)));
  /** The names of the tables those forms hold, by form (each text is read once); none for one very long. */
  private readonly bodyNames = computed(
    () =>
      new Map(
        this.bodies().map((f) => {
          const text = this.formTexts().get(f.name) ?? '';
          return [f.name, text.length > MAX_FORM_TEXT ? '' : tableNameIn(text)];
        }),
      ),
  );
  /** The other forms, which are filled in. */
  protected readonly plainForms = computed(() => this.forms().filter((f) => !this.isBody(f.name)));
  protected readonly newBody = signal('');
  protected readonly maxBodyName = MAX_HIT_LOCATION_NAME;

  /** What the search field holds: the lists show what {@link search} finds for it. */
  protected readonly query = signal('');
  protected readonly searching = computed(() => !!this.query().trim());
  protected readonly parsedQuery = computed(() => parseQuery(this.query()));
  /** The texts the tables and forms are found by after their names, by name; read with the lists. */
  private readonly tableTexts = signal<ReadonlyMap<string, string>>(new Map());
  private readonly formTexts = signal<ReadonlyMap<string, string>>(new Map());
  /** The labels of the tables that have some, by name; read with the texts. */
  private readonly tableLabels = signal<ReadonlyMap<string, readonly string[]>>(new Map());
  /** The labels of the forms, read from their texts (once each, not as the search is typed). */
  private readonly formLabelMap = computed(
    () => new Map([...this.formTexts()].map(([name, text]) => [name, formLabels(name, text)])),
  );
  /** The labels of the project's tables and forms, with how many carry each. */
  protected readonly projectLabels = computed(() =>
    countLabels([...this.tableLabels().values(), ...this.formLabelMap().values()]),
  );
  /** The labels the list shows: those the search's words find, and those it asks for. */
  protected readonly shownLabels = computed(() => {
    const query = this.parsedQuery();
    return this.projectLabels().filter(
      (label) =>
        namesLabel(query, label.name) ||
        query.words.every((word) => labelMatches(label.name, word)),
    );
  });
  /** The tables the search finds, best first: by name or label, else by what they give. */
  protected readonly foundTables = computed(() =>
    search(
      this.tables(),
      this.query(),
      {
        title: (t) => this.shown(t.name),
        names: (t) => [this.shown(t.name)],
        labels: (t) => this.tableLabels().get(t.name) ?? [],
        text: (t) => this.tableTexts().get(t.name),
      },
      { operators: true },
    ),
  );
  /** The forms the search finds, best first: by file name, the name they give or a label, else by their text. */
  protected readonly foundForms = computed(() =>
    search(
      this.forms(),
      this.query(),
      {
        title: (f) => f.name,
        names: (f) => [formLabel(f.name), rolledName(this.formTexts().get(f.name) ?? '')],
        labels: (f) => this.formLabelMap().get(f.name) ?? [],
        text: (f) => this.formTexts().get(f.name),
      },
      { operators: true },
    ),
  );
  protected readonly foundPlainForms = computed(() =>
    this.foundForms().filter((found) => !this.isBody(found.item.name)),
  );
  protected readonly foundBodies = computed(() =>
    this.foundForms().filter((found) => this.isBody(found.item.name)),
  );
  /** Whether the search finds neither a table nor a form. */
  protected readonly nothingFound = computed(
    () => this.searching() && !this.foundTables().length && !this.foundForms().length,
  );
  /** Whether New offers what was searched for as the name: when nothing is found, and no label was asked for. */
  protected readonly offerNew = computed(
    () =>
      this.nothingFound() && this.parsedQuery().tokens.every((token) => token.label === undefined),
  );
  /** The labels of the open table or form, as its draft has them. */
  protected readonly openLabels = computed<readonly string[]>(() =>
    this.savedForm()
      ? formLabels(this.formKindName(), this.formDraft())
      : (this.draft()?.labels ?? []),
  );
  /** Why the open item's labels can't be changed now; null when they can. */
  protected readonly labelsLocked = computed(() => {
    if (this.savedForm()) {
      return null;
    }
    if (this.saved()?.table === null) {
      return 'Fix this table in the Raw tab first';
    }
    return this.rawError() ? 'Fix the JSON first' : null;
  });
  /** Which name field is open under its heading, to add a table or a form; null: neither. */
  protected readonly adding = signal<'table' | 'form' | 'body' | null>(null);
  private readonly newName = viewChild<ElementRef<HTMLInputElement>>('newName');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** The table or form to roll. */
  protected readonly rollTable = signal('');

  /**
   * The page's drafts: the open table or form, and the project's name and description while they are edited (which
   * the header tracks itself).
   */
  private readonly drafts = inject(UnsavedDrafts, { self: true });

  constructor() {
    this.drafts.track(this.dirty);
    // A name field opened to add a table or form is typed in at once.
    effect(() => this.newName()?.nativeElement.focus());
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

  /** A list's count beside its heading: how many there are, or while searching, how many of them were found. */
  protected countText(found: number, total: number): string {
    return this.searching() ? `${found} of ${total}` : `${total}`;
  }

  /** The Labels heading's count: how many labels there are, or how many of them the search's words find. */
  protected labelCountText(): string {
    const total = this.projectLabels().length;
    return this.parsedQuery().words.length
      ? `${this.shownLabels().length} of ${total}`
      : `${total}`;
  }

  /** A label of the list clicked: shows only what carries it, or, when the search names it already, all again. */
  protected toggleLabel(name: string): void {
    this.query.set(toggleLabelQuery(this.query(), name));
  }

  protected readonly namesLabel = namesLabel;
  protected readonly mostLabels = MOST_LABELS;

  /** The open form's name as it will be saved, which says how it keeps its labels. */
  private formKindName(): string {
    return toFormName(this.formNameDraft()) || this.savedForm()?.name || '';
  }

  /** The open table's or form's labels changed: an unsaved change, saved or reverted with the rest. */
  protected setLabels(labels: readonly string[]): void {
    if (this.savedForm()) {
      this.formDraft.set(withFormLabels(this.formKindName(), this.formDraft() ?? '', labels));
      return;
    }
    const draft = this.draft();
    if (draft && !this.labelsLocked()) {
      this.draft.set(withTableLabels(draft, labels));
      this.syncRaw();
    }
  }

  /** Enter in the search: opens the best found, a table before a form found as well. */
  protected openFirstFound(event: Event): void {
    event.preventDefault();
    const tables = this.foundTables();
    const forms = this.foundForms();
    const best =
      forms.length && (!tables.length || forms[0].rank < tables[0].rank) ? forms[0] : tables[0];
    if (this.searching() && best) {
      this.select(best.item.name);
    }
  }

  /** Escape in the search: empties it, showing every table and form again. */
  protected clearSearch(event: Event): void {
    if (this.query()) {
      event.preventDefault();
      event.stopPropagation();
      this.query.set('');
    }
  }

  /**
   * Opens the name field under the heading to add a table or a form, with the name given (what was searched for, when
   * nothing was found); the button again closes it. In a project that holds as many as it can, it says so instead.
   */
  protected startAdding(kind: 'table' | 'form' | 'body', name = ''): void {
    if (this.adding() === kind && !name) {
      this.adding.set(null);
      return;
    }
    const full =
      kind === 'table'
        ? this.limitsService.roomProblem('tablesPerProject', this.tables().length, 1)
        : this.limitsService.roomProblem('formsPerProject', this.forms().length, 1);
    if (full) {
      this.error.set(full);
      return;
    }
    ({ table: this.newTable, form: this.newForm, body: this.newBody })[kind].set(name.trim());
    this.adding.set(kind);
  }

  /** Whether the form of this name holds a hit location table, by its text as the lists read it. */
  private isBody(name: string): boolean {
    return isHitLocationsForm(name, this.formTexts().get(name) ?? '');
  }

  /**
   * A hit location table's name in the list: the table's, which campaigns copy it by, as its text gives it; else its
   * form's without the extension (usually the same, but a form's name cannot differ from another's only in case).
   */
  protected bodyName(name: string): string {
    return this.bodyNames().get(name) || formLabel(name);
  }

  /**
   * The open hit location table's text, as Design or Text gives it. Renaming the table renames its form after it, so
   * the two keep one name; other changes leave the form's name as it is.
   */
  protected setBodyText(text: string): void {
    const before = tableNameIn(this.formDraft() ?? '');
    this.formDraft.set(text);
    const name = tableNameIn(text);
    if (name && name !== before) {
      this.formNameDraft.set(toFormName(`${name}.yaml`));
    }
  }

  /** Escape in a name field: closes it without adding. */
  protected stopAdding(event: Event): void {
    event.stopPropagation();
    this.adding.set(null);
  }

  /** Scrolls the list to the open table or form, once it is shown: on arrival, and after adding one. */
  private revealSelected(): void {
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector('.table-button[aria-current="true"]')
          ?.scrollIntoView?.({ block: 'nearest' }),
      { injector: this.injector },
    );
  }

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
          this.showInAddress(saved.name);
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
        // What the search finds it by; the save is done whether or not these come
        void this.loadTexts().catch(() => undefined);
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
          this.showInAddress(saved.name);
        }
      }
      if (saved.name !== form.name) {
        if (this.rollTable() === form.name) {
          this.rollTable.set(saved.name);
        }
        await this.loadTables();
      } else {
        this.formTexts.update((texts) => new Map(texts).set(saved.name, saved.content));
      }
    } catch (e) {
      if (this.savedForm() === form) {
        this.saveError.set(errorText(e, 'Could not save the form.'));
      }
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * Adds a hit location table as a form named after it: without locations on a D20, with Total HP in the corner, as
   * a campaign's new table starts.
   */
  protected async createBody(event: Event): Promise<void> {
    event.preventDefault();
    const name = this.newBody().trim().slice(0, MAX_HIT_LOCATION_NAME);
    if (!name) {
      return;
    }
    if (this.dirty()) {
      this.error.set('Save or revert the changes to the open one first.');
      return;
    }
    this.error.set(null);
    const content = hitLocationFormText({
      id: null,
      name,
      rolls: onlyRoll(20),
      locations: [],
      totalBox: freeSpot(2, 2, []),
      rollBox: null,
    });
    try {
      const created = await firstValueFrom(
        this.api.createForm(this.projectId, toFormName(`${name}.yaml`), content),
      );
      this.newBody.set('');
      this.adding.set(null);
      this.query.set('');
      await this.loadTables();
      this.showForm(created, true);
      this.revealSelected();
    } catch (e) {
      this.error.set(errorText(e, 'Could not add the hit location table.'));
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
      this.adding.set(null);
      this.query.set('');
      await this.loadTables();
      this.showForm(created, true);
      this.revealSelected();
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
      this.adding.set(null);
      this.query.set('');
      await this.loadTables();
      this.show(created);
      this.revealSelected();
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
      this.showInAddress(null);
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
      downloadText(form.name, form.content, 'text/plain');
      return;
    }
    const saved = this.saved();
    if (saved && saved.table === null) {
      downloadText(
        `${safeFileName(saved.name, 'table')}.json5`,
        saved.raw ?? '',
        'application/json',
      );
      return;
    }
    const table = saved?.table;
    if (table) {
      downloadText(
        `${safeFileName(table.name, 'table')}.json`,
        tableFileText(table),
        'application/json',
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
      const asked = this.route.snapshot.queryParamMap?.get('open');
      const first =
        [...this.tables(), ...this.forms()].find((t) => t.name === asked)?.name ??
        (this.tables()[0] ?? this.forms()[0])?.name;
      if (first) {
        await this.open(first);
        this.revealSelected();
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
      if (result.added.length) {
        this.notices.success(`Added ${result.added.join(', ')}.`);
      }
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

  /**
   * The table and form lists, in {@link NAME_ORDER} (as the browser's language sorts them, not as the server's
   * database does), and the texts they are found by.
   */
  private async loadTables(): Promise<void> {
    const [tables, forms, texts] = await Promise.all([
      firstValueFrom(this.api.tables(this.projectId)),
      firstValueFrom(this.api.forms(this.projectId)),
      firstValueFrom(this.api.texts(this.projectId)),
    ]);
    this.tables.set(
      [...tables].sort((a, b) => NAME_ORDER.compare(this.shown(a.name), this.shown(b.name))),
    );
    this.forms.set([...forms].sort((a, b) => NAME_ORDER.compare(a.name, b.name)));
    this.setTexts(texts);
    const names = [...tables, ...forms].map((t) => t.name);
    if (!names.includes(this.rollTable())) {
      const selected = this.selected();
      this.rollTable.set(selected && names.includes(selected) ? selected : (names[0] ?? ''));
    }
  }

  /** The texts the search finds the tables and forms by, read again after a table was saved. */
  private async loadTexts(): Promise<void> {
    this.setTexts(await firstValueFrom(this.api.texts(this.projectId)));
  }

  private setTexts(texts: GeneratorSearchTexts): void {
    this.tableTexts.set(new Map(Object.entries(texts.tables)));
    this.formTexts.set(new Map(Object.entries(texts.forms)));
    this.tableLabels.set(new Map(Object.entries(texts.tableLabels ?? {})));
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

  private show(table: GeneratorTable): void {
    this.clearOpen();
    this.selected.set(table.name);
    this.showInAddress(table.name);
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

  /**
   * Keeps the address in step with the table or form open (`?open=`, none when nothing is), so each has a link of its
   * own to share or bookmark, and a reload opens it again. Replaces the history entry: Back still leaves the project.
   */
  private showInAddress(name: string | null): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { open: name },
      replaceUrl: true,
    });
  }

  /** Opens the form; {@code roll} makes it the one to roll as well. */
  private showForm(form: GeneratorForm, roll: boolean): void {
    this.clearOpen();
    this.selected.set(form.name);
    this.showInAddress(form.name);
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
