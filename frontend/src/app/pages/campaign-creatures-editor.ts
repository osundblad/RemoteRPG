import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { lengthText, squareOf } from '../board/distances';
import { ImageColorSelector } from '../board/image-color-selector';
import { CharacterSheetPanel } from '../board/panels/character-sheet-panel';
import { CharacterSheetForm } from '../board/panels/sheet/character-sheet-form';
import { emptySheet, SheetDraft, sheetOfInput } from '../board/panels/sheet/sheet-draft';
import { tokenSizeChoices } from '../board/token-size-choices';
import { errorText } from '../core/api-error';
import { BoardStore } from '../core/board.store';
import { CampaignImages } from '../core/commands/campaign-images';
import { PicturePlace, PictureUploads } from '../uploads/picture-uploads.service';
import {
  Brought,
  broughtParts,
  CreatureBodies,
  noRoomText,
  sentence,
} from '../core/creature-bodies';
import {
  FormSheet,
  formParts,
  formSheet,
  formTableName,
  formWithDraft,
  hasDice,
} from '../core/creature-form';
import { CreatureLibrary } from '../core/creature-library';
import { formLabels, withFormLabels } from '../core/form-labels';
import { countLabels } from '../core/labels';
import {
  copyOf,
  creatureChoices,
  creatureNamed,
  creatureSummary,
  endsInNumber,
  formChoices,
  formLabel,
  formTitle,
  leftOutText,
  libraryName,
  MissingTable,
  NpcForm,
  tableComesText,
} from '../core/creatures';
import { downloadBlob, downloadText, safeFileName, sheetFileName } from '../core/download';
import { cutName } from '../core/plain-values';
import { fileData, GearFileData } from '../core/gear-files';
import { broughtText, LibraryBody } from '../core/library-bodies';
import { Creature, HitPoints, SheetInput, Token } from '../core/models';
import { sheetFromYaml, SheetLook, sheetToYaml } from '../core/sheet-yaml';
import { SettingsService } from '../core/settings.service';
import { effectiveLayout } from '../core/sheet-layout';
import { uploadFailure } from '../core/upload-failure';
import { BoardActions } from './board/board-actions';
import { DRAGONBANE_CREATURES, playsSystem } from './creatures/bundled-creatures';
import {
  creatureArchive,
  CreatureContext,
  CreatureFile,
  creatureYaml,
  readCreatureFiles,
} from './creatures/creature-files';
import { FormTextEditor } from './creatures/form-text-editor';
import { SheetPreview } from './sheet-designer/sheet-preview';
import { valueOf } from '../ui/dom-events';
import { FileButton } from '../ui/file-button';
import { Icon } from '../ui/icon';
import { Modal, ModalActions } from '../ui/modal';
import { NoticeService } from '../ui/notices';
import { SaveBar } from '../ui/save-bar';
import { SaveRun } from '../ui/save-run';
import { SearchField } from '../ui/search-field';
import { SegmentedControl } from '../ui/segmented-control';
import { LimitsService } from '../core/limits';

/** A creature in the list being edited: a key that stays while it is edited (new ones have no id yet). */
interface Row {
  key: string;
  creature: Creature;
}

/** An NPC rolled as a sample: the text it rolled, its name, sheet and look, or why it could not be rolled. */
interface Sample {
  text: string;
  name: string | null;
  sheet: SheetInput;
  look: SheetLook;
  problem: string | null;
}

/** The Edit sheet window: the creature whose form it is, the form read for the sheet form, and the form's values. */
interface SheetEditing {
  key: string;
  name: string;
  read: FormSheet;
  draft: SheetDraft;
}

/** Copy to campaign of a form whose name the library has: replace that creature, or copy under another name. */
interface Copying {
  form: NpcForm;
  existing: Creature;
  naming: boolean;
  name: string;
  problem: string | null;
}

let nextKey = 0;

/**
 * GM: the campaign's creature library, the NPCs added again and again from + NPC on the board, each a form rolled anew
 * for every NPC (a form without dice gives the same NPC each time). Two lists with one search: the campaign's
 * creatures, with tick boxes to delete several and a row that opens to change a creature's name, size, picture, color,
 * description and form (as text, beside a sample of what it rolls, or in the board's sheet form, whose cells then
 * take dice); and the NPC forms of the campaign's table projects, to roll a sample of or copy into the campaign.
 * Creatures come from Save to library on the board, from sheet files and ZIP archives (Upload creatures), from New
 * creature, from the table projects, and for a Drakar & Demoner campaign from the monsters that come with RemoteRPG.
 * Edited as a draft: Save keeps it, sending only what changed, so a creature saved from the board meanwhile stays.
 * A creature whose form names a hit location table the campaign lacks brings it along from the campaign's table
 * projects (or with the monsters that come with RemoteRPG): the save copies it into the campaign, and a saved
 * creature's sample has a button to copy it at once.
 */
@Component({
  selector: 'app-campaign-creatures-editor',
  providers: [SheetPreview, { provide: BoardActions, useExisting: SheetPreview }],
  imports: [
    CharacterSheetForm,
    CharacterSheetPanel,
    FileButton,
    FormTextEditor,
    Icon,
    ImageColorSelector,
    Modal,
    ModalActions,
    NgTemplateOutlet,
    RouterLink,
    SaveBar,
    SearchField,
    SegmentedControl,
  ],
  template: `
    @if (loadProblem(); as text) {
      <p class="problem" role="alert">{{ text }}</p>
    }
    <app-search-field
      class="search"
      label="Search creatures"
      placeholder="Search creatures and forms..."
      tip="Shows the creatures and forms whose name or label has the text in it, else whose form has it."
      [labels]="searchLabels()"
      [(value)]="query"
    />
    <section aria-labelledby="campaign-creatures-heading">
      <div class="list-head">
        <h4 id="campaign-creatures-heading">Campaign creatures</h4>
        @if (shown().length) {
          <label class="select-all">
            <input
              type="checkbox"
              [checked]="allChosen()"
              [indeterminate]="someChosen() && !allChosen()"
              (change)="chooseAll()"
            />
            Select all
          </label>
          <button
            type="button"
            class="small"
            [disabled]="!someChosen()"
            [title]="'Take the creatures ticked out of the campaign (Save keeps it)'"
            (click)="deleteChosen()"
          >
            <app-icon name="trash" [size]="14" /> Delete
          </button>
        }
      </div>
      <ul class="plain-list creatures" aria-label="Creatures">
        @for (row of shown(); track row.key) {
          @let c = row.creature;
          @let spread = library.spread(c.form);
          <li [class.open]="openKey() === row.key">
            <div class="row">
              <input
                type="checkbox"
                [attr.aria-label]="'Select ' + (c.name || 'the new creature')"
                [checked]="chosen().has(row.key)"
                (change)="choose(row.key)"
              />
              <button
                type="button"
                class="summary"
                [attr.aria-expanded]="openKey() === row.key"
                [title]="openKey() === row.key ? 'Close' : 'Open to edit'"
                (click)="toggleOpen(row)"
              >
                <app-icon
                  class="chevron"
                  [name]="openKey() === row.key ? 'chevron-down' : 'chevron-right'"
                  [size]="14"
                />
                @if (c.imageId) {
                  <img class="picture" [src]="imageUrl(c.imageId, 64)" alt="" />
                } @else {
                  <span class="picture" [style.background]="c.color"></span>
                }
                <span class="name ellipsis">{{ c.name || 'New creature' }}</span>
                @if (foundLines().get(c); as line) {
                  <span class="found ellipsis" title="Found in its form">{{ line }}</span>
                }
                @if (rolls(c.form)) {
                  <span class="badge" title="Rolled anew for each NPC added"
                    ><app-icon name="dice" [size]="12"
                  /></span>
                }
                @if (spread?.problem) {
                  <span class="mark problem-mark" [title]="spread?.problem ?? ''">Problem</span>
                } @else if (spread && leftOutText(spread); as left) {
                  <span class="mark" [title]="markTitle(left, spread.table)">Doesn't fit</span>
                }
                <span class="more ellipsis">{{ summary(c, spread) }}</span>
              </button>
            </div>
            @if (openKey() === row.key) {
              <div class="details">
                <label class="field"
                  >Name
                  <input
                    [attr.maxlength]="limits().creatureNameLength"
                    aria-describedby="creature-name-hint"
                    [value]="c.name"
                    (input)="patch(row.key, { name: valueOf($event) })"
                  />
                </label>
                <p class="hint" id="creature-name-hint">
                  A name can't end in a number: the NPCs are numbered after it ({{
                    c.name || 'Orch'
                  }}
                  1, {{ c.name || 'Orch' }} 2).
                </p>
                <div class="field" title="How many squares across the NPCs added are">
                  <span
                    >Size (squares)
                    @if (lengthText(c.size, square()); as length) {
                      <span class="length">· {{ length }}</span>
                    }
                  </span>
                  <app-segmented-control
                    label="Creature size"
                    [options]="sizeChoices()"
                    [value]="c.size"
                    (picked)="patch(row.key, { size: $event })"
                  />
                </div>
                <app-image-color-selector
                  imageType="TOKEN"
                  imageTitle="Picture (optional)"
                  colorTitle="Shown with the initials when the NPC has no picture"
                  [loadImages]="loadImages"
                  [imageUrl]="imageUrl"
                  [currentImageId]="c.imageId"
                  [clearable]="!!c.imageId"
                  [resetKey]="row.key"
                  [color]="c.color"
                  (fileChosen)="uploadPicture(row.key, $event)"
                  (imageChosen)="setPicture(row.key, $event.id)"
                  (cleared)="setPicture(row.key, null)"
                  (colorChange)="patch(row.key, { color: $event })"
                />
                <label class="field"
                  >Description
                  <textarea
                    rows="3"
                    [attr.maxlength]="maxDescription"
                    [value]="c.description ?? ''"
                    (input)="patch(row.key, { description: valueOf($event) || null })"
                  ></textarea>
                </label>
                <p class="hint">
                  Shown to the players once the NPC is revealed. Left empty, each NPC has the
                  description its form rolls.
                </p>
                @if (c.source; as source) {
                  <p class="hint">
                    Copied from {{ formLabel(source.name)
                    }}{{
                      projectName(source.projectId) ? ' · ' + projectName(source.projectId) : ''
                    }}. Later changes there don't change it.
                  </p>
                }
                <div class="form-columns">
                  <div class="form-text">
                    <span class="caps-label">Form</span>
                    <app-form-text-editor
                      label="Form"
                      describedBy="creature-form-hint"
                      [maxLength]="limits().creatureFormLength"
                      [value]="c.form"
                      (valueChange)="patch(row.key, { form: $event })"
                      (roll)="showSample(row)"
                    />
                    <p class="hint" id="creature-form-hint">
                      Numbers are the same for every NPC. <code>{{ '\${3T6}' }}</code> rolls dice
                      for each one, <code>{{ '\${fys=3T6}' }}</code> also keeps the roll as
                      <code>$fys</code> for lines below, <code>$[table]</code> rolls one of the
                      campaign's tables. More in <a routerLink="/help">Help</a>.
                    </p>
                    <div class="actions">
                      <button
                        type="button"
                        class="small"
                        [disabled]="!openRead()?.ok"
                        [title]="editSheetTitle()"
                        (click)="editSheet(row)"
                      >
                        <app-icon name="edit" [size]="14" /> Edit sheet
                      </button>
                      <button
                        type="button"
                        class="small"
                        [title]="
                          c.imageId
                            ? 'Download the creature as a ZIP archive: its sheet file (YAML) with its look, and its picture, to upload again here'
                            : 'Download the creature as a sheet file (YAML) with its look, to upload again here'
                        "
                        [disabled]="!c.name.trim()"
                        (click)="downloadOne(c)"
                      >
                        <app-icon name="export" [size]="14" /> Download creature
                      </button>
                    </div>
                  </div>
                  <div class="sample">
                    <ng-container
                      *ngTemplateOutlet="sampleView; context: { key: row.key, row: row }"
                    />
                  </div>
                </div>
              </div>
            }
          </li>
        } @empty {
          <li class="none">
            @if (draft().length) {
              No creature matches that.
            } @else {
              No creatures yet. A creature is an NPC you add again and again, with fixed or rolled
              values.
            }
          </li>
        }
      </ul>
      <div class="adds">
        <button type="button" class="small" [disabled]="room() <= 0" (click)="addNew()">
          <app-icon name="plus" [size]="14" /> New creature
        </button>
        <button
          type="button"
          class="small"
          appFileButton
          accept=".yaml,.yml,.zip,application/yaml,text/yaml,application/zip"
          [multiple]="true"
          fileInputName="creatureFile"
          title="Add the creatures in sheet files and forms (YAML), or in ZIP archives of them with their pictures; one with a name the campaign has replaces it"
          (picked)="upload($event)"
        >
          <app-icon name="import" [size]="14" /> Upload creatures
        </button>
        @if (playsDragonbane()) {
          <button
            type="button"
            class="small"
            title="Add the monsters that come with RemoteRPG for Drakar & Demoner, those the campaign does not have yet"
            (click)="addBundled()"
          >
            Add Drakar &amp; Demoner creatures
          </button>
        }
      </div>
    </section>
    <section class="rolled" aria-labelledby="table-forms-heading">
      <h4 id="table-forms-heading">From table projects</h4>
      <p class="hint">{{ formsHint() }}</p>
      @if (formsShown().length) {
        <ul class="plain-list creatures" aria-label="Forms of the table projects">
          @for (found of formsShown(); track formKey(found.item)) {
            @let f = found.item;
            @let key = 'form:' + formKey(f);
            @let copy = copyOf(f, creatures());
            <li [class.open]="openKey() === key">
              <div class="row">
                <button
                  type="button"
                  class="summary"
                  [attr.aria-expanded]="openKey() === key"
                  [title]="openKey() === key ? 'Close' : 'Open to see what it makes'"
                  (click)="toggleForm(f)"
                >
                  <app-icon
                    class="chevron"
                    [name]="openKey() === key ? 'chevron-down' : 'chevron-right'"
                    [size]="14"
                  />
                  <span class="picture die"><app-icon name="dice" [size]="16" /></span>
                  <span class="name ellipsis">{{ formTitle(f) }}</span>
                  <span class="more ellipsis"
                    >{{ found.line ? found.line + ' · ' : '' }}{{ f.label }} · {{ f.project
                    }}{{ copy ? ' · in campaign as ' + copy.name : '' }}</span
                  >
                </button>
                <button
                  type="button"
                  class="small copy"
                  [attr.aria-label]="'Copy ' + f.label + ' to campaign'"
                  title="Copy the form into the campaign as a creature of its own, to change there (Save keeps it)"
                  [disabled]="room() <= 0"
                  (click)="copyToCampaign(f)"
                >
                  <app-icon name="creatures" [size]="14" /> Copy to campaign
                </button>
              </div>
              @if (openKey() === key) {
                <div class="details">
                  <p class="hint">
                    The table project's form, as it rolls. Copy it to the campaign to change it
                    there; Edit in Tables changes it for every campaign that links {{ f.project }}.
                  </p>
                  <div class="actions">
                    <a
                      class="button small"
                      title="Open the form on the Tables page"
                      [routerLink]="['/generator', f.form.projectId]"
                      [queryParams]="{ open: f.form.name }"
                      >Edit in Tables</a
                    >
                  </div>
                  <ng-container *ngTemplateOutlet="sampleView; context: { key: key, form: f }" />
                </div>
              }
            </li>
          }
        </ul>
      }
    </section>
    <ng-template #sampleView let-key="key" let-row="row" let-form="form">
      <div class="actions">
        <button
          type="button"
          class="small"
          [disabled]="rolling() === key"
          title="Roll it once, to see what it makes (nothing is added); Ctrl+Enter in the form too"
          (click)="row ? showSample(row) : rollTableSample(form)"
        >
          <app-icon name="dice" [size]="14" />
          {{
            rolling() === key ? 'Rolling...' : samples().has(key) ? 'Roll again' : 'Roll a sample'
          }}
        </button>
        @if (form && samples().get(key); as s) {
          @if (!s.problem) {
            <button
              type="button"
              class="small"
              title="Add this NPC to the campaign's creatures with these values, the same each time (Save keeps it)"
              [disabled]="room() <= 0"
              (click)="keepSample(s, form)"
            >
              <app-icon name="creatures" [size]="14" /> Add this one to campaign
            </button>
          }
        }
      </div>
      @if (samples().get(key); as s) {
        @if (s.problem) {
          <p class="problem" role="alert">
            {{ s.problem }}
            @if (form) {
              <a
                class="button small"
                [routerLink]="['/generator', form.form.projectId]"
                [queryParams]="{ open: form.form.name }"
                >Edit in Tables</a
              >
            }
          </p>
        } @else {
          @if (library.spread(s.text); as spread) {
            @if (leftOutText(spread); as left) {
              <p class="hint">Left out: {{ left }}.</p>
            }
            @if (spread.table?.body; as body) {
              <p class="hint brings">
                {{ tableComesText(spread.table)
                }}{{
                  form
                    ? '.'
                    : unsaved(row)
                      ? ': Save copies it into the campaign.'
                      : ' as NPCs are added.'
                }}
                @if (row && !unsaved(row)) {
                  <button
                    type="button"
                    class="small"
                    title="Copy the hit location table into the campaign now; it keeps its copy, which later changes to the table project leave as it is"
                    [disabled]="copyingTable()"
                    (click)="copyTable(body)"
                  >
                    Copy {{ body.table.name }} from {{ body.project }}
                  </button>
                }
              </p>
            }
          }
          <app-character-sheet-panel
            [token]="sampleToken(key, s)"
            [stats]="context().stats"
            [skills]="context().skills"
            [hitPoints]="context().hitPoints"
            [fields]="context().fields ?? []"
            [modifierStyle]="board()?.statModifierStyle ?? 'CHEVRON'"
            [library]="board()?.gear ?? []"
            [layout]="board()?.sheetLayout"
            [readOnly]="true"
          />
        }
      }
    </ng-template>
    <app-save-bar
      [dirty]="dirty()"
      [run]="saveRun"
      [problem]="problem()"
      (revert)="revert()"
      (save)="save()"
    >
      <button
        type="button"
        title="Download every creature as a ZIP archive of sheet files, with their pictures, to upload again here or in another campaign"
        [disabled]="!draft().length || downloading()"
        (click)="downloadAll()"
      >
        {{ downloading() ? 'Downloading...' : 'Download creatures' }}
      </button>
    </app-save-bar>

    @if (editing(); as e) {
      <app-modal
        [heading]="'Edit ' + (e.name || 'the new creature')"
        width="44rem"
        [closeOnBackdrop]="false"
        (canceled)="editing.set(null)"
      >
        <p class="hint modal-hint">
          A cell takes a number, the same for every NPC, or dice such as 3T6 or 2T6+3, rolled for
          each. Grayed cells hold formulas or tables: change those in the text.
        </p>
        <app-character-sheet-form
          [draft]="e.draft"
          (draftChange)="editing.set({ ...e, draft: $event })"
          [stats]="context().stats"
          [skills]="context().skills"
          [hitPoints]="context().hitPoints"
          [fields]="context().fields ?? []"
          [library]="board()?.gear ?? []"
          [sheet]="e.read.sheet"
          [layout]="formLayout()"
          [isGm]="true"
          [dice]="true"
          [locks]="e.read.locks"
          [rolledGear]="e.read.rolledGear"
          [rolledWeapons]="e.read.rolledWeapons"
          (problems)="sheetProblems.set($event)"
        />
        @if (sheetProblems().length) {
          <ul class="problems problem" role="alert">
            @for (p of sheetProblems(); track $index) {
              <li>{{ p }}</li>
            }
          </ul>
        }
        <app-modal-actions>
          <button type="button" (click)="editing.set(null)">Cancel</button>
          <button
            type="button"
            class="primary"
            title="Write the sheet into the creature's form (Save keeps it)"
            [disabled]="sheetProblems().length > 0"
            (click)="takeSheet(e)"
          >
            Done
          </button>
        </app-modal-actions>
      </app-modal>
    }

    @if (copying(); as c) {
      <app-modal
        [heading]="'Replace ' + c.existing.name + ' in the campaign?'"
        (canceled)="copying.set(null)"
      >
        <p class="message">
          The campaign already has a creature named {{ c.existing.name }}. Replace its form with
          {{ c.form.label }}, or copy it under another name.
        </p>
        @if (c.naming) {
          <label class="field"
            >Name in the campaign
            <input
              [attr.maxlength]="limits().creatureNameLength"
              [value]="c.name"
              (input)="copying.set({ ...c, name: valueOf($event), problem: null })"
              (keydown.enter)="copyAs()"
            />
          </label>
          @if (c.problem; as text) {
            <p class="problem" role="alert">{{ text }}</p>
          }
        }
        <app-modal-actions>
          <button type="button" (click)="copying.set(null)">Cancel</button>
          @if (c.naming) {
            <button type="button" class="primary" [disabled]="!c.name.trim()" (click)="copyAs()">
              Copy
            </button>
          } @else {
            <button type="button" (click)="copying.set({ ...c, naming: true })">Copy as…</button>
            <button type="button" class="primary" (click)="replaceWithCopy()">Replace</button>
          }
        </app-modal-actions>
      </app-modal>
    }
  `,
  styles: `
    .search {
      width: 100%;
      margin: 0 0 var(--space-sm);
    }
    .list-head {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin: 0 0 var(--space-xs);
    }
    .list-head h4 {
      flex: 1;
      margin: 0;
    }
    .select-all {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      font-size: var(--text-sm);
    }
    .creatures {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      margin: 0;
    }
    .creatures > li {
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
    }
    .creatures > li.none {
      padding: var(--space-sm);
      border-style: dashed;
      color: var(--muted);
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      padding: 0 0 0 var(--space-sm);
    }
    .summary {
      display: flex;
      flex: 1;
      align-items: center;
      gap: var(--space-sm);
      min-width: 0;
      padding: var(--space-xs) var(--space-sm);
      border: none;
      border-radius: var(--radius-sm);
      background: none;
      text-align: left;
      cursor: pointer;
    }
    .summary:hover {
      background: var(--tint-hover);
    }
    /* Right when closed, down when open, as the Gear editor's rows. */
    .summary .chevron {
      flex: none;
      color: var(--muted);
    }
    .rolled .row {
      padding-right: var(--space-sm);
    }
    .rolled .copy {
      flex: none;
    }
    .picture {
      flex: none;
      width: 1.75rem;
      height: 1.75rem;
      border-radius: 50%;
      object-fit: cover;
    }
    /* A table project's form has a die where a creature has its picture. */
    .picture.die {
      display: grid;
      place-items: center;
      background: var(--panel-sunken);
    }
    .badge {
      display: inline-flex;
      flex: none;
      color: var(--muted);
    }
    .rolled h4 {
      margin: var(--space-md) 0 var(--space-2xs);
    }
    .rolled .hint {
      margin: 0 0 var(--space-xs);
    }
    .name {
      flex: none;
      max-width: 45%;
      font-weight: 600;
    }
    .more {
      flex: 1;
      min-width: 0;
      color: var(--muted);
      font-size: var(--text-sm);
      text-align: right;
    }
    /* The line of its form a creature was found by: dimmed, giving way to the name and marks. */
    .found {
      flex: 0 1 auto;
      min-width: 0;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .mark {
      flex: none;
      padding: 0 var(--space-xs);
      border-radius: var(--radius-sm);
      background: var(--warning-fill, var(--accent-fill));
      font-size: var(--text-sm);
    }
    .problem-mark {
      color: var(--danger, inherit);
    }
    .details {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      padding: var(--space-sm);
      border-top: 1px solid var(--border);
    }
    .details .hint {
      margin: calc(-1 * var(--space-xs)) 0 0;
    }
    /* The form's text beside the NPC it rolls. */
    .form-columns {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: var(--space-sm);
      align-items: start;
    }
    .form-text,
    .sample {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      min-width: 0;
    }
    .form-text .hint {
      margin: 0;
    }
    .length {
      color: var(--muted);
      font-weight: normal;
    }
    .actions,
    .adds {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
    .adds {
      margin: var(--space-sm) 0 0;
    }
    .problem {
      margin: 0 0 var(--space-sm);
    }
    .modal-hint,
    .message {
      margin: 0 0 var(--space-sm);
    }
    /* Where the hit location table a creature names comes from, with the button that copies it at once. */
    .brings {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs);
    }
    app-save-bar {
      margin-top: 0.6rem;
    }
  `,
})
export class CampaignCreaturesEditor {
  private readonly store = inject(BoardStore);
  protected readonly library = inject(CreatureLibrary);
  private readonly preview = inject(SheetPreview);
  private readonly campaignImages = inject(CampaignImages);
  private readonly uploads = inject(PictureUploads);
  private readonly settings = inject(SettingsService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  /** What came of a copy or an upload, told in a notice: the list changes, and Save keeps it. */
  private readonly notices = inject(NoticeService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /** The hit location tables the creatures name that the campaign lacks, which come along from its table projects. */
  private readonly bodies = inject(CreatureBodies);

  protected readonly board = this.store.board;
  private readonly limitsService = inject(LimitsService);
  protected readonly limits = this.limitsService.limits;
  protected readonly maxDescription = 2000;
  protected readonly summary = creatureSummary;
  protected readonly rolls = hasDice;
  protected readonly formLabel = formLabel;
  protected readonly formTitle = formTitle;
  protected readonly copyOf = copyOf;
  protected readonly leftOutText = leftOutText;
  protected readonly tableComesText = tableComesText;
  protected readonly lengthText = lengthText;
  protected readonly valueOf = valueOf;
  protected readonly imageUrl = (imageId: string, size?: number) =>
    this.store.imageUrl(imageId, size);
  protected readonly loadImages = () => this.campaignImages.listTokenImages();

  /** The campaign's lists the sheets are read and written against. */
  protected readonly context = computed<CreatureContext>(() => {
    const board = this.board();
    return {
      stats: board?.stats ?? [],
      skills: board?.skills ?? [],
      hitPoints: board?.hitPoints ?? {
        enabled: false,
        totalHpUsed: false,
        hitLocationsUsed: false,
        armorEnabled: false,
        tables: [],
      },
      fields: board?.fields ?? [],
      isGm: true,
    } as CreatureContext;
  });
  /** The full sheet's layout, which Edit sheet follows, as on the board. */
  protected readonly formLayout = computed(() => {
    const { stats, skills, hitPoints } = this.context();
    return effectiveLayout(this.board()?.sheetLayout, { stats, skills, hitPoints });
  });
  protected readonly square = computed(() => squareOf(null, this.board()?.settings.distances));
  protected readonly sizeChoices = computed(() => tokenSizeChoices(this.square()));
  protected readonly playsDragonbane = computed(() =>
    playsSystem(DRAGONBANE_CREATURES, this.context().stats),
  );

  /** The library as saved, and the list being edited, which starts again from it whenever it changes. */
  private readonly stored = this.library.creatures;
  protected readonly draft = linkedSignal<Row[]>(() =>
    this.stored().map((c) => ({ key: c.id ?? `new-${nextKey++}`, creature: { ...c } })),
  );
  protected readonly creatures = computed(() => this.draft().map((r) => r.creature));
  protected readonly room = computed(
    () => this.limits().creaturesPerCampaign - this.draft().length,
  );

  /**
   * Shows only the creatures and forms that hold this, as + NPC finds them (see {@link creatureChoices} and
   * {@link formChoices}): by name or the name their form gives, else by their form's text.
   */
  protected readonly query = signal('');
  /** The creatures the search finds, best first. */
  private readonly found = computed(() =>
    creatureChoices(this.creatures(), this.query(), [], { operators: true }),
  );
  /** The labels of the creatures' forms and the table projects' forms, which the search completes. */
  protected readonly searchLabels = computed(() =>
    countLabels([
      ...this.creatures().map((c) => formLabels('creature.yaml', c.form)),
      ...this.library.forms().map((f) => formLabels(f.form.name, f.content)),
    ]),
  );
  /** The creatures the search finds, in the order they are kept (a row does not move while its name is edited). */
  protected readonly shown = computed(() => {
    if (!this.query().trim()) {
      return this.draft();
    }
    const found = new Set(this.found().map((f) => f.item));
    return this.draft().filter((r) => found.has(r.creature));
  });
  /** The line of its form each creature found only by its form was found by. */
  protected readonly foundLines = computed(
    () => new Map(this.found().flatMap((f) => (f.line ? [[f.item, f.line] as const] : []))),
  );
  /** The rows ticked, by key. */
  protected readonly chosen = signal<ReadonlySet<string>>(new Set());
  protected readonly someChosen = computed(() =>
    this.shown().some((r) => this.chosen().has(r.key)),
  );
  protected readonly allChosen = computed(
    () => this.shown().length > 0 && this.shown().every((r) => this.chosen().has(r.key)),
  );
  /** The row open, by key (a form's: form: and its key), or null. */
  protected readonly openKey = signal<string | null>(null);
  /** The open creature's form read for the sheet form, or null when none is open. */
  protected readonly openRead = computed(() => {
    const row = this.draft().find((r) => r.key === this.openKey());
    return row ? formSheet(row.creature.form, this.context()) : null;
  });
  /** What Edit sheet does for the open creature, or why its form can't be shown as a sheet. */
  protected readonly editSheetTitle = computed(() => {
    const read = this.openRead();
    return !read || read.ok
      ? "Edit the form on the campaign's sheet: cells take numbers or dice (3T6)"
      : `Can't be shown as a sheet: ${read.problem}`;
  });
  protected readonly editing = signal<SheetEditing | null>(null);
  protected readonly sheetProblems = signal<string[]>([]);
  protected readonly copying = signal<Copying | null>(null);
  /** Whether a hit location table is being copied into the campaign (a creature row's Copy). */
  protected readonly copyingTable = signal(false);

  protected readonly saveRun = new SaveRun();
  protected readonly loadProblem = signal<string | null>(null);
  protected readonly downloading = signal(false);

  /** What Save sends: the creatures new or changed, and the ids of those taken off. */
  private readonly changes = computed(() => {
    const before = new Map(this.stored().map((c) => [c.id, JSON.stringify(c)]));
    const kept = new Set(this.draft().map((r) => r.creature.id));
    return {
      saved: this.draft()
        .map((r) => r.creature)
        .filter((c) => !c.id || before.get(c.id) !== JSON.stringify(c)),
      removed: this.stored()
        .flatMap((c) => (c.id && !kept.has(c.id) ? [c.id] : []))
        .sort(),
    };
  });
  protected readonly dirty = computed(
    () => this.changes().saved.length > 0 || this.changes().removed.length > 0,
  );
  /** Why the list cannot be saved, or null: as the server checks it. */
  protected readonly problem = computed(() => {
    const seen = new Set<string>();
    const stored = new Map(this.stored().map((c) => [c.id, c]));
    for (const { creature } of this.draft()) {
      const name = creature.name.trim();
      const before = stored.get(creature.id);
      const problem = nameProblem(
        name,
        seen,
        this.limitsService.lengthProblem('creatureNameLength', 'A name', name, before?.name),
      );
      if (problem) {
        return problem;
      }
      const tooLong = this.limitsService.lengthProblem(
        'creatureFormLength',
        'A form',
        creature.form,
        before?.form,
      );
      if (tooLong) {
        return `${name}: ${tooLong}.`;
      }
      seen.add(name.toLowerCase());
    }
    const present = this.stored().length;
    return this.limitsService.roomProblem(
      'creaturesPerCampaign',
      present,
      this.draft().length - present,
    );
  });

  /** The NPC forms of the campaign's table projects that the search finds, best first. */
  protected readonly formsShown = computed(() =>
    formChoices(this.library.forms(), this.query(), { operators: true }),
  );
  /** What the list of the table projects' forms is, or why it is empty. */
  protected readonly formsHint = computed(() => {
    const linked = this.board()?.tablesProjectIds ?? [];
    if (!linked.length) {
      return 'Link a table project under Table projects to use its NPC forms here.';
    }
    const gone = this.library.projects().some((p) => p.name === null)
      ? ' A linked table project is gone.'
      : '';
    return this.library.forms().length
      ? `The NPC forms of the campaign's table projects: roll a sample, or copy one into the campaign to change it there. + NPC offers them too.${gone}`
      : `The linked projects have no NPC forms (forms whose first line is type: NPC).${gone}`;
  });
  /** The samples rolled, by the key of the row they were rolled for. */
  protected readonly samples = signal<ReadonlyMap<string, Sample>>(new Map());
  /** The key of the row a sample is being rolled for, or null. */
  protected readonly rolling = signal<string | null>(null);
  /** The campaign's linked projects, in order: their forms are read again when they change. */
  private readonly projectsKey = computed(() => (this.board()?.tablesProjectIds ?? []).join(','));

  constructor() {
    this.library
      .load()
      .then((creatures) => {
        this.openAsked(creatures);
        return this.library.measure(creatures.map((c) => c.form));
      })
      .catch((e: unknown) => {
        this.loadProblem.set(errorText(e, 'Could not load the creature library.'));
      });
    effect(() => {
      this.projectsKey();
      untracked(() => void this.library.loadProjects().catch(() => undefined));
    });
  }

  /** Opens the creature the page was opened for (+ NPC's Edit on Campaign page), when the library has it. */
  private openAsked(creatures: readonly Creature[]): void {
    const id = this.route?.snapshot.queryParamMap.get('creature');
    const row = id && creatures.some((c) => c.id === id) && this.draft().find((r) => r.key === id);
    if (row) {
      this.openKey.set(row.key);
      this.showSample(row);
    }
  }

  protected formKey(form: NpcForm): string {
    return `${form.form.projectId}/${form.form.name}`;
  }

  /** The name of a table project the campaign links, or null when it links it no more. */
  protected projectName(projectId: string): string | null {
    return this.library.projects().find((p) => p.id === projectId)?.name ?? null;
  }

  /**
   * Shows what the creature's form makes: read as it is when it has no dice, else rolled once on the campaign's
   * table projects (nothing is added).
   */
  protected showSample(row: Row): void {
    const form = row.creature.form;
    if (!hasDice(form)) {
      this.setSample(row.key, form, null);
      return;
    }
    void this.roll(row.key, async () => {
      const [roll] = await this.library.rollForms([form], 1);
      return roll?.rolls?.[0] ?? { problem: roll?.problem ?? 'It rolled nothing.' };
    });
  }

  /** Rolls a table project's form once and shows the NPC it made. */
  protected rollTableSample(form: NpcForm): void {
    void this.roll(`form:${this.formKey(form)}`, async () => {
      const [text] = await this.library.rollTable(form.form, 1);
      return text ?? { problem: 'It rolled nothing.' };
    });
  }

  private async roll(
    key: string,
    rolled: () => Promise<string | { problem: string }>,
  ): Promise<void> {
    this.rolling.set(key);
    try {
      const result = await rolled();
      if (typeof result === 'string') {
        this.setSample(key, result, null);
      } else {
        this.setSample(key, '', result.problem);
      }
    } catch (e) {
      this.setSample(key, '', errorText(e, 'Could not roll it.'));
    } finally {
      this.rolling.set(null);
    }
  }

  /** Reads a rolled text as the row's sample, and gives the sheet panel its sheet. */
  private setSample(key: string, text: string, problem: string | null): void {
    const read = problem ? null : sheetFromYaml(text.trim() ? text : '{}');
    const sample: Sample = read?.ok
      ? { text, name: read.name, sheet: read.sheet, look: read.look, problem: null }
      : {
          text,
          name: null,
          sheet: emptyInput(),
          look: {},
          problem: problem ?? `It rolls no sheet: ${read && !read.ok ? read.problems[0] : ''}`,
        };
    if (!sample.problem) {
      const id = `sample-${key}`;
      this.preview.show(id, sheetOfInput(sample.sheet, id, this.context()));
    }
    this.samples.set(new Map(this.samples()).set(key, sample));
  }

  /** A creature's mark's words: what its NPCs leave out, and where the hit location table they name comes from. */
  protected markTitle(left: string, table: MissingTable | null): string {
    const comes = tableComesText(table);
    return `Left out: ${left}${comes ? `. ${comes}.` : ''}`;
  }

  /** Whether the row's creature is new or changed, so Save sends it (and the hit location table it brings). */
  protected unsaved(row: Row | undefined): boolean {
    return !!row && (!row.creature.id || this.changes().saved.includes(row.creature));
  }

  /**
   * A saved creature's Copy: copies the hit location table it names into the campaign at once, rather than as NPCs of
   * it are added. Its mark goes once the campaign has the table.
   */
  protected async copyTable(body: LibraryBody): Promise<void> {
    this.copyingTable.set(true);
    const brought = await this.bodies.copy([body]).finally(() => this.copyingTable.set(false));
    const name = body.table.name.trim();
    if (brought.failed) {
      this.notices.error(`Could not copy the hit location table ${name}: ${brought.failed.reason}`);
    } else if (brought.full.length) {
      this.notices.warning(`${sentence(noRoomText(brought.full, this.context().hitPoints))}.`);
    } else {
      this.notices.success(`Copied the hit location table ${name} from ${body.project}.`);
    }
  }

  /**
   * The hit location tables creatures whose forms are these bring when saved (see {@link CreatureBodies.plan}), told
   * after a notice's "Save keeps it": ", with the hit location table Kentaurer (from Drakar & Demoner)"; empty for
   * none.
   */
  private bringing(forms: readonly string[]): string {
    const with_ = broughtText(this.bodies.plan(forms.map(formTableName)).bring);
    return with_ ? `, ${with_}` : '';
  }

  /** The made-up NPC a sample is shown on. */
  protected sampleToken(key: string, sample: Sample): Token {
    const row = this.draft().find((r) => r.key === key);
    return {
      id: `sample-${key}`,
      type: 'NPC',
      label: sample.name ?? row?.creature.name ?? 'Sample',
      description: null,
      x: 0,
      y: 0,
      color: row?.creature.color ?? this.settings.tokenPaletteColors()[0],
      ownerParticipantId: null,
      imageId: row?.creature.imageId ?? null,
      visionRadius: 0,
      revealed: true,
      characterId: `sample-${key}`,
    } as Token;
  }

  /** Adds a table project's sample to the campaign's creatures, with its values, without dice; Save keeps it. */
  protected keepSample(sample: Sample, form: NpcForm): void {
    if (this.tooLongToCopy(form, sample.text)) {
      return;
    }
    const parts = formParts(sample.text);
    this.addRow({
      ...this.blank(),
      name: this.freeName(libraryName(sample.name ?? formTitle(form))),
      // The labels of the form it was rolled from, which rolling leaves out of what it makes.
      form: withFormLabels('creature.yaml', parts.form, formLabels(form.form.name, form.content)),
      description: parts.description,
      size: sample.look.size ?? 1,
      color: sample.look.color ?? this.settings.tokenPaletteColors()[0],
      source: form.form,
    });
  }

  /**
   * Copies a table project's form into the campaign as a creature, named as its NPCs are: its text, without the name
   * and look, which the creature gets. When the library has a creature of that name, asks to replace it or copy under
   * another name.
   */
  protected copyToCampaign(form: NpcForm): void {
    if (this.tooLongToCopy(form, form.content)) {
      return;
    }
    const name = libraryName(formTitle(form)).slice(0, this.limits().creatureNameLength).trim();
    const existing = creatureNamed(this.creatures(), name);
    if (existing) {
      this.copying.set({ form, existing, naming: false, name, problem: null });
      return;
    }
    this.addCopy(form, name);
  }

  /**
   * Whether a table project's form, or what it rolled, is longer than a creature's can be, and says so: it is not read
   * then, which takes long for a very long one. The name and the description may come on top, as they are taken out.
   */
  private tooLongToCopy(form: NpcForm, text: string): boolean {
    const { creatureFormLength, creatureNameLength, descriptionLength } = this.limits();
    if (text.length <= creatureFormLength + creatureNameLength + descriptionLength) {
      return false;
    }
    this.notices.error(
      `Could not copy it. The form of ${formTitle(form)} can be at most ${creatureFormLength} characters.`,
    );
    return true;
  }

  private copyOfForm(form: NpcForm): Pick<Creature, 'form' | 'description' | 'source'> & {
    look: SheetLook;
  } {
    const parts = formParts(form.content);
    return {
      form: parts.form,
      description: parts.description,
      source: form.form,
      look: parts.look,
    };
  }

  private addCopy(form: NpcForm, name: string): void {
    const { look, ...copied } = this.copyOfForm(form);
    this.addRow({
      ...this.blank(),
      ...copied,
      name,
      size: look.size ?? 1,
      color: look.color ?? this.settings.tokenPaletteColors()[0],
    });
    this.copied(name, form);
  }

  /** The copy dialog's Replace: the creature of that name gets the form, keeping its name, picture and color. */
  protected replaceWithCopy(): void {
    const copying = this.copying();
    if (!copying) {
      return;
    }
    const row = this.draft().find((r) => r.creature === copying.existing);
    const { look, ...copied } = this.copyOfForm(copying.form);
    if (row) {
      this.patch(row.key, { ...copied, size: look.size ?? row.creature.size });
      this.openKey.set(row.key);
      this.dropSample(row.key);
    }
    this.copying.set(null);
    this.copied(copying.existing.name, copying.form);
  }

  /** The copy dialog's Copy as…: under the name typed, when the library may have it. */
  protected copyAs(): void {
    const copying = this.copying();
    if (!copying) {
      return;
    }
    const name = copying.name.trim();
    const problem = nameProblem(
      name,
      new Set(this.creatures().map((c) => c.name.trim().toLowerCase())),
      this.limitsService.lengthProblem('creatureNameLength', 'A name', name),
    );
    if (problem) {
      this.copying.set({ ...copying, problem });
      return;
    }
    this.copying.set(null);
    this.addCopy(copying.form, name);
  }

  /**
   * Tells what was copied and puts the cursor in the copy's name, open in the campaign's list (which may be out of
   * sight above the table projects' forms): it is the copy that is changed, not the form it came from.
   */
  private copied(name: string, form: NpcForm): void {
    const parts = formParts(form.content);
    const bringing = this.bringing([parts.form]);
    this.notices.show(
      parts.problem || parts.ignored.length ? 'warning' : 'info',
      `Copied as ${name}. Later changes to ${form.label} don't change this copy.` +
        (bringing ? ` Save keeps it${bringing}.` : '') +
        (parts.ignored.length ? ` Left out: ${parts.ignored.join('; ')}.` : '') +
        (parts.problem ? ` Its size and color could not be read: ${parts.problem}.` : ''),
    );
    afterNextRender(
      () => {
        const name = this.host.nativeElement.querySelector<HTMLInputElement>(
          'ul[aria-label="Creatures"] > li.open .details input',
        );
        name?.focus({ preventScroll: true });
        // In the middle of the view: clear of the notices at the top, and of what it rolls filling in below.
        name?.scrollIntoView?.({ block: 'center' });
      },
      { injector: this.injector },
    );
  }

  /** The name, or with " copy" (and more) after it while the library has it. */
  private freeName(name: string): string {
    let free = name;
    while (creatureNamed(this.creatures(), free)) {
      free = `${free} copy`.slice(0, this.limits().creatureNameLength);
    }
    return free;
  }

  private dropSample(key: string): void {
    const samples = new Map(this.samples());
    if (samples.delete(key)) {
      this.samples.set(samples);
    }
  }

  /** A creature with nothing in it yet, in the first color of the token palette. */
  private blank(): Creature {
    return {
      id: null,
      name: '',
      form: '',
      description: null,
      size: 1,
      color: this.settings.tokenPaletteColors()[0],
      imageId: null,
      source: null,
    };
  }

  /** Adds a creature to the list and opens it, showing what it makes. */
  private addRow(creature: Creature): Row {
    const row: Row = { key: `new-${nextKey++}`, creature };
    this.draft.update((rows) => [...rows, row]);
    this.query.set('');
    this.openKey.set(row.key);
    this.showSample(row);
    return row;
  }

  /** Opens the row, showing what its form makes, or closes it. */
  protected toggleOpen(row: Row): void {
    if (this.openKey() === row.key) {
      this.openKey.set(null);
      return;
    }
    this.openKey.set(row.key);
    if (!this.samples().has(row.key)) {
      this.showSample(row);
    }
  }

  /** Opens a table project's form, rolling a sample of it, or closes it. */
  protected toggleForm(form: NpcForm): void {
    const key = `form:${this.formKey(form)}`;
    if (this.openKey() === key) {
      this.openKey.set(null);
      return;
    }
    this.openKey.set(key);
    if (!this.samples().has(key)) {
      this.rollTableSample(form);
    }
  }

  protected choose(key: string): void {
    const chosen = new Set(this.chosen());
    if (!chosen.delete(key)) {
      chosen.add(key);
    }
    this.chosen.set(chosen);
  }

  /** Ticks every creature shown, or none when they all are. */
  protected chooseAll(): void {
    const all = this.allChosen();
    const chosen = new Set(this.chosen());
    for (const row of this.shown()) {
      if (all) {
        chosen.delete(row.key);
      } else {
        chosen.add(row.key);
      }
    }
    this.chosen.set(chosen);
  }

  /** Takes the creatures ticked (and shown) off the list; Save keeps it. */
  protected deleteChosen(): void {
    const gone = new Set(this.shown().flatMap((r) => (this.chosen().has(r.key) ? [r.key] : [])));
    this.draft.update((rows) => rows.filter((r) => !gone.has(r.key)));
    this.chosen.set(new Set([...this.chosen()].filter((k) => !gone.has(k))));
    if (this.openKey() && gone.has(this.openKey()!)) {
      this.openKey.set(null);
    }
  }

  protected patch(key: string, change: Partial<Creature>): void {
    this.draft.update((rows) =>
      rows.map((r) => (r.key === key ? { ...r, creature: { ...r.creature, ...change } } : r)),
    );
  }

  /** Uploads a picture chosen from the computer for the creature (pictures are the campaign's at once). */
  protected async uploadPicture(key: string, file: File): Promise<void> {
    try {
      await this.uploads.uploadTo(this.pictureOf(key), file);
    } catch (e) {
      this.notices.error(uploadFailure('picture', e));
    }
  }

  /** Makes a picture the campaign has the creature's, or (null) takes it away. */
  protected setPicture(key: string, imageId: string | null): void {
    this.uploads.set(this.pictureOf(key), imageId);
  }

  /** The picture of a creature in the list here, which Save keeps; the board has no part in it. */
  private pictureOf(key: string): PicturePlace {
    return {
      key: `creature ${key}`,
      type: 'TOKEN',
      onBoard: false,
      now: () => this.draft().find((r) => r.key === key)?.creature.imageId,
      put: (imageId) => this.patch(key, { imageId }),
    };
  }

  /**
   * A new creature whose form lists the campaign's stats, Total HP and hit locations without values, open in Edit
   * sheet to fill in.
   */
  protected addNew(): void {
    const { stats, skills, hitPoints, fields } = this.context();
    const template = sheetToYaml(
      'NPC',
      '',
      emptySheet('new'),
      stats,
      skills,
      hitPoints,
      fields ?? [],
    );
    const row = this.addRow({ ...this.blank(), form: formParts(template).form });
    this.editSheet(row);
  }

  /** Opens Edit sheet on the creature's form, its cells taking dice. */
  protected editSheet(row: Row): void {
    const read = formSheet(row.creature.form, this.context());
    if (!read.ok) {
      return;
    }
    this.sheetProblems.set([]);
    this.editing.set({ key: row.key, name: row.creature.name, read, draft: read.draft });
  }

  /** Done in Edit sheet: what changed is written into the creature's form, and what it makes is shown again. */
  protected takeSheet(editing: SheetEditing): void {
    const row = this.draft().find((r) => r.key === editing.key);
    this.editing.set(null);
    if (!row) {
      return;
    }
    const form = formWithDraft(row.creature.form, editing.draft, this.context());
    this.patch(editing.key, { form });
    this.showSample({ ...row, creature: { ...row.creature, form } });
  }

  protected revert(): void {
    this.draft.set(
      this.stored().map((c) => ({ key: c.id ?? `new-${nextKey++}`, creature: { ...c } })),
    );
    this.chosen.set(new Set());
    this.openKey.set(null);
    this.samples.set(new Map());
    this.saveRun.error.set(null);
  }

  /**
   * Saves what changed, with copies of the hit location tables the creatures saved name that the campaign lacks and
   * its table projects have, which the server adds in the same save; then tells which came along, or found no room.
   */
  protected async save(): Promise<void> {
    const { saved, removed } = this.changes();
    const clean = saved.map((c) => ({
      ...c,
      name: c.name.trim(),
      description: c.description?.trim() || null,
    }));
    const names = clean.map((c) => formTableName(c.form));
    const hitPoints = this.context().hitPoints;
    let plan = this.bodies.plan(names);
    const campaign = this.store.me()?.sessionId;
    const done = await this.saveRun.run(async () => {
      // A Save before the table projects were read would bring nothing.
      if (names.some((n) => n) && !this.library.projectsLoaded()) {
        await this.library.loadProjects().catch(() => undefined);
        if (this.store.me()?.sessionId !== campaign) {
          throw new Error('The campaign they are for is no longer open.');
        }
        plan = this.bodies.plan(names);
      }
      const hitLocationTables = this.bodies.copies(plan.bring);
      const creatures = await this.library.save({
        saved: clean,
        removed,
        ...(hitLocationTables.length ? { hitLocationTables } : {}),
      });
      void this.library.measure(creatures.map((c) => c.form));
      return creatures;
    }, 'Could not save the creature library.');
    if (done) {
      this.chosen.set(new Set());
      this.openKey.set(null);
      this.samples.set(new Map());
      this.tellBrought({ added: plan.bring, full: plan.full, failed: null }, hitPoints);
    }
  }

  /** Tells what hit location tables a save brought into the campaign, and which found no room; nothing for none. */
  private tellBrought(brought: Brought, hitPoints: HitPoints): void {
    const parts = broughtParts(brought, hitPoints);
    if (parts.length) {
      this.notices.show(brought.full.length ? 'warning' : 'success', `Saved, ${parts.join('; ')}.`);
    }
  }

  /** Puts the creatures in files in the list: a name it has replaces that creature's form and look. */
  protected async upload(files: File[]): Promise<void> {
    if (!files.length) {
      return;
    }
    const campaign = this.store.requireSessionId();
    const read = await readCreatureFiles(await fileData(files));
    await this.merge(
      campaign,
      read.creatures,
      [...read.ignored, ...read.problems],
      'replace',
      files.map((f) => f.name),
    );
  }

  /** Adds the bundled Drakar & Demoner monsters the list does not have yet. */
  protected async addBundled(): Promise<void> {
    const encoder = new TextEncoder();
    const data: GearFileData[] = DRAGONBANE_CREATURES.files.map((f) => ({
      name: f.name,
      bytes: encoder.encode(f.text),
    }));
    const campaign = this.store.requireSessionId();
    const read = await readCreatureFiles(data);
    await this.merge(campaign, read.creatures, [...read.ignored, ...read.problems], 'keep', [
      `${DRAGONBANE_CREATURES.system} creatures`,
    ]);
  }

  /**
   * The table project's form a creature file of before rolled, by its name with or without its extension (ignoring
   * case), in the first of the campaign's table projects that has it.
   */
  private formNamed(name: string): NpcForm | undefined {
    const wanted = formLabel(name.trim()).toLowerCase();
    return this.library.forms().find((f) => f.label.toLowerCase() === wanted);
  }

  /**
   * Puts creatures read from files in the list, uploading their pictures: one with a name the list has replaces its
   * form and look ({@code 'replace'}) or is passed over ({@code 'keep'}); the rest are added while there is room. A
   * file of before that named a table project's form gets a copy of it. The pictures go up first and the list is
   * changed after, as it is then, so what the GM changes meanwhile stays. They are for the {@code campaign} they were
   * chosen in.
   */
  private async merge(
    campaign: string,
    incoming: readonly CreatureFile[],
    ignored: string[],
    same: 'replace' | 'keep',
    from: string[],
  ): Promise<void> {
    if (this.store.me()?.sessionId !== campaign) {
      return; // left while the files were read
    }
    const key = (name: string) => name.trim().toLowerCase();
    const imageIds = new Map<CreatureFile, string>();
    let smaller = 0;
    // The names the list will have, so pictures go up only for the creatures that will be added or replaced.
    const planned = new Set(this.draft().map((r) => key(r.creature.name)));
    for (const file of incoming) {
      const known = planned.has(key(file.name));
      if (known ? same === 'keep' : planned.size >= this.limits().creaturesPerCampaign) {
        continue;
      }
      planned.add(key(file.name));
      if (file.picture) {
        try {
          const picture = new File(
            [file.picture.bytes.slice().buffer as ArrayBuffer],
            file.picture.name,
            { type: file.picture.type },
          );
          const { imageId, bytes } = await this.uploads.uploadQuietly(picture, campaign);
          imageIds.set(file, imageId);
          smaller += bytes === null ? 0 : 1;
        } catch (e) {
          ignored.push(`${file.name}: ${uploadFailure('picture', e)}`);
        }
      }
    }
    if (this.store.me()?.sessionId !== campaign) {
      this.notices.warning('No creatures were added: the campaign they are for is no longer open.');
      return;
    }
    let added = 0;
    let replaced = 0;
    let kept = 0;
    /** The creatures added or replaced, whose hit location tables come along when saved. */
    const arrived: Creature[] = [];
    const rows = [...this.draft()];
    for (const file of incoming) {
      const at = rows.findIndex((r) => key(r.creature.name) === key(file.name));
      if (at >= 0 && same === 'keep') {
        kept++;
        continue;
      }
      if (at < 0 && rows.length >= this.limits().creaturesPerCampaign) {
        ignored.push(`${file.name} (at most ${this.limits().creaturesPerCampaign} creatures)`);
        continue;
      }
      const before = at >= 0 ? rows[at].creature : null;
      const linked = file.formFile ? this.formNamed(file.formFile) : undefined;
      if (file.formFile && !linked) {
        ignored.push(
          `${file.name}: form ${cutName(file.formFile)} (not in the campaign's table projects)`,
        );
      }
      const copied = linked ? this.copyOfForm(linked) : null;
      const creature: Creature = {
        id: before?.id ?? null,
        name: before?.name ?? file.name,
        form: copied?.form ?? file.form,
        description: file.description ?? copied?.description ?? null,
        // A sheet file leaves out size 1, so a file without a size is a creature of 1 square.
        size: file.size ?? 1,
        color: file.color ?? before?.color ?? this.settings.tokenPaletteColors()[0],
        imageId: imageIds.get(file) ?? before?.imageId ?? null,
        source: copied?.source ?? null,
      };
      if (at >= 0) {
        rows[at] = { ...rows[at], creature };
        replaced++;
      } else {
        rows.push({ key: `new-${nextKey++}`, creature });
        added++;
      }
      arrived.push(creature);
    }
    rows.sort((a, b) =>
      a.creature.name.localeCompare(b.creature.name, undefined, { sensitivity: 'base' }),
    );
    this.draft.set(rows);
    this.samples.set(new Map());
    const names = from.join(', ');
    const left = ignored.length ? ` Left out: ${ignored.join('; ')}.` : '';
    const had = kept ? ` ${kept} already in the campaign, kept as they are.` : '';
    const shrunk = smaller
      ? ` ${smaller} ${smaller === 1 ? 'picture was' : 'pictures were'} made smaller.`
      : '';
    const bringing = this.bringing(arrived.map((c) => c.form));
    this.notices.show(
      ignored.length ? 'warning' : 'info',
      added || replaced
        ? `${added} added and ${replaced} replaced from ${names}; Save keeps them${bringing}.${shrunk}${had}${left}`
        : `Nothing to add from ${names}.${had}${left}`,
    );
    this.saveRun.error.set(null);
  }

  /**
   * Offers the creature as a sheet file with its look, or with a picture as a ZIP archive of the file and the
   * picture, as Upload creatures reads them again.
   */
  protected async downloadOne(creature: Creature): Promise<void> {
    if (!creature.imageId) {
      downloadText(sheetFileName(creature.name), creatureYaml(creature));
      return;
    }
    const pictures = await this.pictures([creature]);
    downloadBlob(
      `${safeFileName(creature.name, 'creature')}.zip`,
      zipBlob(creatureArchive([creature], pictures)),
    );
  }

  /** Offers every creature in the list as a ZIP archive of sheet files, with their pictures beside them. */
  protected async downloadAll(): Promise<void> {
    this.downloading.set(true);
    try {
      const creatures = this.creatures();
      const archive = creatureArchive(creatures, await this.pictures(creatures));
      const campaign = this.board()?.sessionName ?? 'campaign';
      downloadBlob(`${safeFileName(`${campaign} creatures`, 'creatures')}.zip`, zipBlob(archive));
    } finally {
      this.downloading.set(false);
    }
  }

  /** The creatures' pictures, by image id; one that cannot be had is left out (its creature's file still goes). */
  private async pictures(
    creatures: readonly Creature[],
  ): Promise<Map<string, { bytes: Uint8Array; type: string }>> {
    const pictures = new Map<string, { bytes: Uint8Array; type: string }>();
    for (const imageId of new Set(creatures.flatMap((c) => c.imageId ?? []))) {
      try {
        const response = await fetch(this.store.imageUrl(imageId));
        if (response.ok) {
          const blob = await response.blob();
          pictures.set(imageId, {
            bytes: new Uint8Array(await blob.arrayBuffer()),
            type: blob.type,
          });
        }
      } catch {
        // Left out.
      }
    }
    return pictures;
  }
}

/** Why a creature can't have the name, as the server checks it ({@code taken}: the other names, in lower case; {@code tooLong}: why it is too long, or null). */
function nameProblem(
  name: string,
  taken: ReadonlySet<string>,
  tooLong: string | null,
): string | null {
  if (!name) {
    return 'Every creature needs a name.';
  }
  if (tooLong) {
    return `${name}: ${tooLong}.`;
  }
  if (endsInNumber(name)) {
    return `${name}: a creature's name can't end in a number, as the NPCs made from it are numbered.`;
  }
  if (taken.has(name.toLowerCase())) {
    return `There are two creatures called ${name}.`;
  }
  return null;
}

function zipBlob(archive: Uint8Array): Blob {
  return new Blob([archive.slice().buffer as ArrayBuffer], { type: 'application/zip' });
}

/** A sheet with nothing on it. */
function emptyInput(): SheetInput {
  return { stats: {}, skills: {}, hp: { total: null, locations: {} } };
}
