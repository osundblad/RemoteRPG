import { FileButton } from '../../../ui/file-button';
import { Component, computed, DestroyRef, inject, input, model, output } from '@angular/core';
import { holdsNumbers, isAttributeNumber } from '../../../core/attributes';
import { fillDerived } from '../../../core/derived-references';
import { describeGear, gearOfKind, MAX_GEAR_NAME } from '../../../core/gear';
import { fileData, readGearFiles } from '../../../core/gear-files';
import { tableOf } from '../../../core/hit-tables';
import { NgTemplateOutlet } from '@angular/common';
import {
  CampaignSkill,
  CampaignStat,
  CharacterSheet,
  fieldLabel,
  Gear,
  HitLocation,
  HitPoints,
  MAX_FIELD_VALUE,
  Resource,
  SheetField,
  SheetLayout,
  SheetLayoutNode,
  SheetValue,
} from '../../../core/models';
import {
  DEFAULT_LAYOUT,
  fieldOfPart,
  HP_TOTAL,
  hpOfPart,
  orderedStats,
  partLabel,
  placedItems,
  resourceOfPart,
  sectionOf,
  statOfPart,
  statOrder,
  valueOfPart,
} from '../../../core/sheet-layout';
import { MAX_SHEET_VALUE } from '../../../core/sheet-yaml';
import { GearEditor, MAX_GEAR } from '../../../ui/gear-editor';
import { GearPicker } from '../../../ui/gear-picker';
import { Icon } from '../../../ui/icon';
import { SheetSection } from '../sheet-section';
import { SheetLayoutView } from './sheet-layout-view';
import { editedLocations, editsTotal, ResourceDraft, SheetDraft } from './sheet-draft';
import { armorUsed, gearLocationsOf } from './sheet-rules';
import { HP_LIST_STYLES, STATS_GRID_STYLES } from './sheet-styles';
import { derivedLabel, SheetValues } from './sheet-values';
import { valueOf } from '../../../ui/dom-events';

/** The gear and the weapons are edited alike, each in a section of its own: what tells them apart. */
const GEAR_SECTIONS = [
  {
    weapons: false,
    heading: 'Gear/Effects',
    rememberAs: 'gear',
    label: 'Edit gear',
    emptyText: 'No gear.',
    addTitle: 'New gear',
    pickLabel: "Add gear from the campaign's library",
    pickPlaceholder: 'Add gear...',
    uploadLabel: 'Upload gear',
    uploadTitle:
      'Add the gear and weapons in files (YAML, or ZIP archives of them): gear, sheet or campaign settings files',
  },
  {
    weapons: true,
    heading: 'Weapons',
    rememberAs: 'weapons',
    label: 'Edit weapons',
    emptyText: 'No weapons.',
    addTitle: 'New weapon',
    pickLabel: "Add a weapon from the campaign's library",
    pickPlaceholder: 'Add weapon...',
    uploadLabel: 'Upload weapons',
    uploadTitle:
      'Add the weapons in files (YAML, or ZIP archives of them): weapons, sheet or campaign settings files',
  },
] as const;

/**
 * Edit sheet: the character's description, stats, skills (with their experience when the campaign tracks it, and for
 * the GM what is held back from the player), max HP and base armor points, the hit location table, and the sheet's
 * gear and weapons, with copies added from the campaign's library and from files. Every change goes into
 * {@link draft}; saving it is up to the sheet panel.
 */
@Component({
  selector: 'app-character-sheet-form',
  imports: [
    FileButton,
    GearEditor,
    GearPicker,
    Icon,
    NgTemplateOutlet,
    SheetLayoutView,
    SheetSection,
    SheetValues,
  ],
  template: `
    @let d = draft();
    <div class="edit" [class.dice]="dice()" role="group" aria-label="Edit sheet">
      <app-sheet-layout-view
        [layout]="layout()"
        [partTemplate]="part"
        [shown]="shownNode"
        [fitContent]="true"
      />
      <!-- A part of the sheet, edited where the full sheet's layout puts it. -->
      <ng-template #part let-node>
        @switch (sectionOf(node.part)) {
          @case ('description') {
            @if (!dice()) {
              <label class="description"
                >Description
                <textarea
                  rows="4"
                  maxlength="2000"
                  placeholder="Markdown"
                  [value]="d.description"
                  (input)="editDraft({ description: valueOf($event) })"
                ></textarea>
              </label>
            }
          }
          @case ('fields') {
            <ng-container
              *ngTemplateOutlet="fieldInputs; context: { $implicit: sectionFields() }"
            />
          }
          @case ('field') {
            @if (campaignField(node.part); as field) {
              <ng-container
                *ngTemplateOutlet="
                  fieldInputs;
                  context: {
                    $implicit: [field],
                    label: node.label,
                    placed: true,
                    below: node.valueAlign === 'below',
                  }
                "
              />
            }
          }
          @case ('stats') {
            <app-sheet-section heading="Stats" rememberAs="stats" [hideHeading]="!!node.hideTitle">
              <ng-container
                *ngTemplateOutlet="statInputs; context: { $implicit: sectionStats() }"
              />
            </app-sheet-section>
          }
          @case ('stat') {
            @if (statOf(node.part); as stat) {
              <ng-container *ngTemplateOutlet="statInputs; context: { $implicit: [stat] }" />
            }
          }
          @case ('value') {
            @if (derivedValueOf(node.part); as value) {
              <div
                class="derived"
                title="Worked out from the sheet when it is saved; not edited here"
              >
                <app-sheet-values
                  [label]="derivedLabel(value.section)"
                  [align]="node.valueAlign ?? 'right'"
                  [values]="[
                    { name: node.label || value.name, value: value.value, error: value.error },
                  ]"
                />
              </div>
            }
          }
          @case ('skills') {
            @if (node.part === 'skills') {
              <app-sheet-section
                heading="Skills"
                rememberAs="skills"
                [hideHeading]="!!node.hideTitle"
              >
                <ul class="plain-list skills" aria-label="Skills">
                  @for (skill of d.skills; track $index; let i = $index) {
                    <li>
                      <input
                        type="text"
                        class="name-field"
                        maxlength="60"
                        placeholder="Skill"
                        aria-label="Skill name"
                        [readOnly]="!!skill.nameLock"
                        [attr.title]="skill.nameLock ?? null"
                        [value]="skill.name"
                        (input)="editSkill(i, { name: valueOf($event) })"
                      />
                      <input
                        class="value-field"
                        [type]="numberType()"
                        min="0"
                        [max]="maxValue"
                        [attr.aria-label]="'Value of ' + (skill.name || 'the skill')"
                        [readOnly]="!!skill.valueLock"
                        [attr.title]="cellTitle(skill.valueLock, skill.value)"
                        [value]="skill.value"
                        (input)="editSkill(i, { value: valueOf($event) })"
                      />
                      @if (trackExperience()) {
                        <input
                          type="number"
                          class="xp-field"
                          min="0"
                          placeholder="XP"
                          title="Experience"
                          [attr.aria-label]="'Experience in ' + (skill.name || 'the skill')"
                          [value]="skill.experience"
                          (input)="editSkill(i, { experience: valueOf($event) })"
                        />
                        @if (isGm()) {
                          <input
                            type="number"
                            class="xp-field held-field"
                            min="0"
                            placeholder="Held"
                            title="Experience held back from the player"
                            [attr.aria-label]="'Held experience in ' + (skill.name || 'the skill')"
                            [value]="skill.held"
                            (input)="editSkill(i, { held: valueOf($event) })"
                          />
                        }
                      }
                      <button
                        type="button"
                        class="trash"
                        [attr.aria-label]="'Remove ' + (skill.name || 'skill')"
                        title="Remove the skill"
                        (click)="removeSkill(i)"
                      >
                        <app-icon name="trash" [size]="16" />
                      </button>
                    </li>
                  }
                </ul>
                <button type="button" class="small add-skill" (click)="addSkill()">
                  Add skill
                </button>
              </app-sheet-section>
            } @else {
              <!-- Every skill is edited in Skills: a skill's group follows its name, which is typed there. -->
              <p class="group-note">{{ partLabel(node.part) }}: edited in Skills</p>
            }
          }
          @case ('hp') {
            <app-sheet-section
              heading="Hit points"
              rememberAs="hp"
              [hideHeading]="!!node.hideTitle"
            >
              @if (tableChoices().length) {
                <label class="table">
                  Hit locations
                  <select
                    aria-label="Hit location table"
                    [disabled]="locks().has('table')"
                    [attr.title]="locks().get('table') ?? null"
                    (change)="setTable($event)"
                  >
                    @for (table of tableChoices(); track table.id) {
                      <option [value]="table.id" [selected]="table === editTable()">
                        {{ table.name }}
                      </option>
                    }
                  </select>
                </label>
              }
              @if (sectionTotal() || sectionLocations().length) {
                <ng-container
                  *ngTemplateOutlet="
                    hpInputs;
                    context: { total: sectionTotal(), locations: sectionLocations(), columns: true }
                  "
                />
              }
            </app-sheet-section>
          }
          @case ('hp-row') {
            @if (hpRowShown(node.part)) {
              <ng-container
                *ngTemplateOutlet="
                  hpInputs;
                  context: {
                    total: isTotalPart(node.part),
                    locations: locationsOf(node.part),
                    columns: false,
                  }
                "
              />
            }
          }
          @case ('gear') {
            <ng-container *ngTemplateOutlet="gearEdit; context: { $implicit: gearSections[0] }" />
          }
          @case ('weapons') {
            <ng-container *ngTemplateOutlet="gearEdit; context: { $implicit: gearSections[1] }" />
          }
          @case ('resources') {
            @if (!dice()) {
              <app-sheet-section
                heading="Resources"
                rememberAs="resources"
                [hideHeading]="!!node.hideTitle"
              >
                <ng-container
                  *ngTemplateOutlet="resourceInputs; context: { $implicit: sectionResources() }"
                />
              </app-sheet-section>
            }
          }
          @case ('resource') {
            @if (resourceRowOf(node.part); as row) {
              <ng-container *ngTemplateOutlet="resourceInputs; context: { $implicit: [row] }" />
            }
          }
        }
      </ng-template>
      <!-- How much of each resource, and each character's own maximum where it has one (empty: none). -->
      <ng-template #resourceInputs let-rows>
        <div class="resource-inputs">
          @for (row of rows; track row.resource.id) {
            @let name = row.resource.name;
            <div class="resource-input">
              <span class="name">{{ name }}</span>
              @if (row.resource.ownMax) {
                <label>
                  Max
                  <input
                    type="text"
                    inputmode="numeric"
                    placeholder="None"
                    [attr.aria-label]="name + ': its own maximum'"
                    title="This character's maximum; leave it empty when it doesn't have it"
                    [value]="row.edited?.max ?? ''"
                    (input)="editResource(row.resource.id, { max: valueOf($event) })"
                  />
                </label>
              }
              @if (row.edited && (!row.resource.ownMax || row.edited.max.trim())) {
                <label>
                  Now
                  <input
                    type="text"
                    inputmode="numeric"
                    [attr.aria-label]="name + ': how much'"
                    [value]="row.edited.current"
                    (input)="editResource(row.resource.id, { current: valueOf($event) })"
                  />
                </label>
              }
            </div>
          }
        </div>
      </ng-template>
      <ng-template
        #fieldInputs
        let-shownFields
        let-label="label"
        let-placed="placed"
        let-below="below"
      >
        <div class="fields" [class.placed]="placed" [class.below]="below">
          @for (field of shownFields; track field.key) {
            @let called = label || fieldLabel(field);
            @if (field.choices?.length) {
              <label>
                <span>{{ called }}</span>
                <select
                  [attr.aria-label]="called"
                  [disabled]="locks().has('fields.' + field.key)"
                  [attr.title]="locks().get('fields.' + field.key) ?? null"
                  [value]="d.fields[field.key] ?? ''"
                  (change)="editField(field.key, $event)"
                >
                  <option value="" [selected]="!d.fields[field.key]">Not set</option>
                  @for (choice of field.choices; track choice) {
                    <option [value]="choice" [selected]="d.fields[field.key] === choice">
                      {{ choice }}
                    </option>
                  }
                </select>
              </label>
            } @else {
              <label>
                <span>{{ called }}</span>
                <input
                  type="text"
                  [class.invalid]="invalidNumber(field, d.fields[field.key])"
                  [attr.aria-invalid]="invalidNumber(field, d.fields[field.key]) || null"
                  [attr.title]="
                    locks().get('fields.' + field.key) ??
                    (invalidNumber(field, d.fields[field.key])
                      ? 'A number, such as 2, +2 or -1.5; not kept as it is'
                      : null)
                  "
                  [readOnly]="locks().has('fields.' + field.key)"
                  [maxLength]="maxFieldValue"
                  [attr.aria-label]="called"
                  [value]="d.fields[field.key] ?? ''"
                  (input)="editField(field.key, $event)"
                />
              </label>
            }
          }
        </div>
      </ng-template>
      <ng-template #statInputs let-shownStats>
        <div class="stats">
          @for (stat of shownStats; track stat.id) {
            <label [title]="stat.name">
              <span>{{ stat.abbreviation }}</span>
              <input
                [type]="numberType()"
                min="0"
                [max]="maxValue"
                [attr.aria-label]="stat.name"
                [readOnly]="locks().has('stats.' + stat.id)"
                [attr.title]="cellTitle(locks().get('stats.' + stat.id), d.stats[stat.id!])"
                [value]="d.stats[stat.id!] ?? ''"
                (input)="editStat(stat.id!, $event)"
              />
            </label>
          }
        </div>
      </ng-template>
      <ng-template #hpInputs let-total="total" let-locations="locations" let-columns="columns">
        <ul class="plain-list hp" aria-label="Max hit points">
          @if (total) {
            <li>
              <span class="name">Total HP</span>
              <input
                [type]="numberType()"
                min="0"
                [max]="maxValue"
                aria-label="Max HP of Total HP"
                [readOnly]="locks().has('total')"
                [attr.title]="cellTitle(locks().get('total'), d.total)"
                [value]="d.total"
                (input)="editDraft({ total: valueOf($event) })"
              />
              @if (totalArmor()) {
                <input
                  [type]="numberType()"
                  class="ap-field"
                  min="0"
                  [max]="maxValue"
                  placeholder="AP"
                  aria-label="AP of Total HP"
                  [readOnly]="locks().has('totalAp')"
                  [attr.title]="cellTitle(locks().get('totalAp'), d.totalAp, 'Base armor points')"
                  [value]="d.totalAp"
                  (input)="editDraft({ totalAp: valueOf($event) })"
                />
              }
            </li>
          }
          @if (columns && locations.length) {
            <li class="caps-label hp-columns" aria-hidden="true">
              <span class="spacer-col"></span>
              <span class="hp-col">HP</span>
              @if (locationArmor()) {
                <span class="ap-col">AP</span>
              }
            </li>
          }
          @for (location of locations; track location.id) {
            <li>
              <span class="name">{{ location.name }}</span>
              <input
                [type]="numberType()"
                min="0"
                [max]="maxValue"
                [attr.placeholder]="columns ? null : 'HP'"
                [attr.aria-label]="'Max HP of ' + location.name"
                [readOnly]="locks().has('locations.' + location.id)"
                [attr.title]="
                  cellTitle(locks().get('locations.' + location.id), d.locations[location.id!])
                "
                [value]="d.locations[location.id!] ?? ''"
                (input)="editLocation(location.id!, $event)"
              />
              @if (locationArmor()) {
                <input
                  [type]="numberType()"
                  class="ap-field"
                  min="0"
                  [max]="maxValue"
                  placeholder="AP"
                  [readOnly]="locks().has('locationAp.' + location.id)"
                  [attr.title]="
                    cellTitle(
                      locks().get('locationAp.' + location.id),
                      d.locationAp[location.id!],
                      'Base armor points'
                    )
                  "
                  [attr.aria-label]="'AP of ' + location.name"
                  [value]="d.locationAp[location.id!] ?? ''"
                  (input)="editLocationAp(location.id!, $event)"
                />
              }
            </li>
          }
        </ul>
      </ng-template>
      <ng-template #gearEdit let-section>
        @let library = section.weapons ? libraryWeapons() : libraryGear();
        <app-sheet-section
          [heading]="section.heading"
          [rememberAs]="section.rememberAs"
          class="gear-edit"
          role="group"
          [attr.aria-label]="section.label"
        >
          <app-gear-editor
            [gear]="section.weapons ? d.weapons : d.gear"
            (gearChange)="editGear(section.weapons, $event)"
            [stats]="stats()"
            [locations]="gearLocations()"
            [skillNames]="skillNames()"
            [armor]="armor()"
            [showActive]="true"
            [compact]="true"
            [weapons]="section.weapons"
            [room]="gearRoom()"
            [emptyText]="section.emptyText"
            addLabel="New..."
            [addTitle]="section.addTitle"
          >
            @if (library.length) {
              <app-gear-picker
                class="add-gear"
                [label]="section.pickLabel"
                [placeholder]="section.pickPlaceholder"
                [options]="library"
                [describe]="describeGear"
                [disabled]="gearRoom() <= 0"
                (picked)="addGear($event)"
              />
            }
            <button
              type="button"
              class="small icon upload"
              appFileButton
              accept=".yaml,.yml,.zip,application/yaml,text/yaml,application/zip"
              [multiple]="true"
              fileInputName="gearFile"
              [attr.aria-label]="section.uploadLabel"
              [title]="section.uploadTitle"
              [disabled]="gearRoom() <= 0"
              (picked)="uploadGear($event, section.weapons)"
            >
              <app-icon name="import" [size]="14" />
            </button>
          </app-gear-editor>
          @let rolled = section.weapons ? rolledWeapons() : rolledGear();
          @if (rolled.length) {
            <ul
              class="plain-list rolled"
              [attr.aria-label]="section.weapons ? 'Rolled weapons' : 'Rolled gear'"
            >
              @for (line of rolled; track $index) {
                <li title="Rolled each time: change it in the text">
                  <app-icon name="dice" [size]="14" />
                  <code>{{ line }}</code>
                </li>
              }
            </ul>
          }
        </app-sheet-section>
      </ng-template>
      <p class="hint">Empty or invalid values (not 0 to {{ maxValue }}) are left out.</p>
    </div>
  `,
  styles: [
    STATS_GRID_STYLES,
    HP_LIST_STYLES,
    `
      /* The form is part of the sheet panel, in the place of the sheet. */
      :host {
        display: contents;
      }
      .resource-inputs {
        display: flex;
        flex-direction: column;
        gap: var(--space-2xs);
        font-size: var(--text-sm);
      }
      .resource-input {
        display: flex;
        align-items: center;
        gap: var(--space-sm);
      }
      .resource-input .name {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .resource-input label {
        display: inline-flex;
        align-items: center;
        gap: var(--space-2xs);
        color: var(--muted);
      }
      .resource-input input {
        width: 3rem;
      }
      .gear-edit,
      .description,
      .derived {
        display: flex;
        flex-direction: column;
        gap: var(--space-xs);
      }
      /* The library search takes the room the New... and upload buttons leave in their row. */
      .add-gear {
        flex: 1;
        min-width: 0;
        font-size: var(--text-sm);
      }
      /* Square like other icon buttons, not as wide as a small button with words. */
      .upload {
        flex: none;
        align-self: stretch;
        padding: var(--space-xs);
      }
      .skills {
        display: flex;
        flex-direction: column;
        gap: var(--space-2xs);
        font-size: var(--text-sm);
      }
      .skills li {
        display: flex;
        align-items: center;
        gap: var(--space-sm);
      }
      .edit {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm);
      }
      .edit .stats label {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-2xs);
        color: var(--muted);
        font-size: var(--text-xs);
      }
      .edit .stats input {
        width: 100%;
      }
      .edit .hp .ap-field {
        width: 3rem;
      }
      .edit .skills li {
        gap: var(--space-xs);
      }
      .edit .skills .name-field {
        flex: 1;
        min-width: 0;
      }
      .edit .skills .value-field {
        width: 3.6rem;
      }
      /* A creature's form: cells take dice and formulas, which need more room than numbers. */
      .edit.dice .skills .value-field,
      .edit.dice .hp input {
        width: 7rem;
      }
      /* Dice such as nd(2,6)+3 need wider stat cells than numbers: the layout's columns give way. */
      .edit.dice .stats {
        grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
      }
      .edit input[readonly] {
        color: var(--muted);
        background: var(--panel-sunken);
      }
      .rolled {
        display: flex;
        flex-direction: column;
        gap: var(--space-2xs);
        margin-top: var(--space-xs);
        color: var(--muted);
        font-size: var(--text-sm);
      }
      .rolled li {
        display: flex;
        align-items: center;
        gap: var(--space-xs);
      }
      .edit .skills .xp-field {
        width: 3rem;
      }
      .held-field {
        border-style: dashed;
      }
      /* A derived value keeps its place in the layout, greyed: it is worked out, not typed. */
      .derived {
        opacity: 0.6;
      }
      .fields {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-xs) var(--space-md);
      }
      .fields label {
        display: flex;
        align-items: center;
        gap: var(--space-xs);
        font-size: var(--text-sm);
      }
      /* An attribute placed on its own fills its place: its field takes the room its name leaves, and shrinks with a
         narrow place rather than running out of it. */
      .fields.placed label {
        flex: 1 1 auto;
        min-width: 0;
      }
      .fields.placed :is(input, select) {
        flex: 1 1 0;
        width: 0;
        min-width: 3em;
      }
      /* Its value below (the layout's value align), the name stands above the field, which is as wide as the place. */
      .fields.below label {
        flex-direction: column;
        align-items: stretch;
      }
      .fields.below :is(input, select) {
        flex: none;
        width: 100%;
      }
      .fields input.invalid {
        border-color: var(--error);
      }
      .fields label span {
        color: var(--muted);
      }
      .group-note {
        margin: 0;
        color: var(--muted);
        font-size: var(--text-sm);
        font-style: italic;
      }
      .edit > .small,
      .add-skill {
        align-self: flex-start;
      }
      .edit .table {
        display: flex;
        align-items: center;
        gap: var(--space-sm);
        font-size: var(--text-sm);
      }
    `,
  ],
})
export class CharacterSheetForm {
  /** The values being edited. */
  readonly draft = model.required<SheetDraft>();
  readonly stats = input.required<readonly CampaignStat[]>();
  /** The campaign's skills, offered as the skills gear changes. */
  readonly skills = input<readonly CampaignSkill[]>([]);
  readonly hitPoints = input.required<HitPoints>();
  /** The campaign tracks experience in skills: each has a field for it. */
  readonly trackExperience = input(false);
  /** The campaign's library of gear, which copies are added to the sheet from. */
  readonly library = input<readonly Gear[]>([]);
  /** The sheet as saved: the hit points it has are edited, and its derived values fill in the text shown. */
  readonly sheet = input<CharacterSheet | null>(null);
  /** The GM also edits the experience held back from the player. */
  readonly isGm = input(false);
  /** The campaign's attributes, such as a race (missing: none). */
  readonly fields = input<readonly SheetField[]>([]);
  /** The campaign's resources (missing: none). */
  readonly resources = input<readonly Resource[]>([]);
  /** Whether the character is a PC, which has the resources only PCs have. */
  readonly pc = input(true);
  /**
   * The full sheet's layout (as {@code effectiveLayout} completes it), which places the form's sections as it places
   * the sheet's: a stat or HP row placed on its own is edited there, and its section leaves it out.
   */
  readonly layout = input<SheetLayout>(DEFAULT_LAYOUT);
  /**
   * A library creature's form is edited (see core/creature-form): a number cell also takes dice or a formula (3T6,
   * 2T6+3), and the description is left to the creature's own field.
   */
  readonly dice = input(false);
  /** Why a cell can only be changed in the form's text, by cell: stats.id, total, totalAp, locations.id, ... */
  readonly locks = input<ReadonlyMap<string, string>>(new Map());
  /** The entries of a creature's form that roll into its gear and its weapons, as written; kept as they are. */
  readonly rolledGear = input<readonly string[]>([]);
  readonly rolledWeapons = input<readonly string[]>([]);
  /** What reading gear files found wrong; empty when nothing was. */
  readonly problems = output<string[]>();
  /** What adding gear from files did and left out. */
  readonly notice = output<string>();

  protected readonly maxValue = MAX_SHEET_VALUE;
  protected readonly numberType = computed(() => (this.dice() ? 'text' : 'number'));
  protected readonly maxGear = MAX_GEAR;
  protected readonly gearSections = GEAR_SECTIONS;
  protected readonly libraryGear = computed(() => gearOfKind(this.library(), false));
  protected readonly libraryWeapons = computed(() => gearOfKind(this.library(), true));

  /** Total HP is edited when the campaign uses it, or the sheet has it. */
  protected readonly editTotal = computed(() => editsTotal(this.hitPoints(), this.sheet()));
  /** The hit location table of the form: the one chosen in it, at first the sheet's. */
  protected readonly editTable = computed(() => tableOf(this.hitPoints(), this.draft()));
  /** The tables the form offers, when the campaign uses hit locations and has more than one table. */
  protected readonly tableChoices = computed(() => {
    const hp = this.hitPoints();
    return hp.enabled && hp.hitLocationsUsed && hp.tables.length > 1 ? hp.tables : [];
  });
  /** The table's hit locations edited: all of them when the campaign uses them, else those the sheet has. */
  protected readonly editLocations = computed(() =>
    editedLocations(this.hitPoints(), this.editTable(), this.sheet()),
  );
  /** The campaign has armor points: per hit location when it uses them, else for Total HP. */
  protected readonly armor = computed(() => armorUsed(this.hitPoints()));
  protected readonly locationArmor = computed(
    () => this.armor() && this.hitPoints().hitLocationsUsed,
  );
  protected readonly totalArmor = computed(
    () => this.armor() && !this.hitPoints().hitLocationsUsed,
  );
  /** The hit locations of the form's table gear can cover; none when the campaign does not use them. */
  protected readonly gearLocations = computed(() =>
    gearLocationsOf(this.hitPoints(), this.editTable()),
  );
  protected readonly skillNames = computed(() =>
    this.skills()
      .filter((s) => !s.group)
      .map((s) => s.name),
  );
  /** How many more pieces the form may get: gear and weapons count together. */
  protected readonly gearRoom = computed(() => {
    const d = this.draft();
    return MAX_GEAR - d.gear.length - d.weapons.length;
  });

  protected readonly partLabel = partLabel;
  protected readonly sectionOf = sectionOf;
  /** What the layout places on its own, which the sections then leave out. */
  private readonly placed = computed(() => placedItems(this.layout()));
  /** The stats in the order the layout's Stats part shows them. */
  private readonly orderedStats = computed(() =>
    orderedStats(this.stats(), statOrder(this.layout())),
  );
  /** The stats edited in the Stats section: those not placed on their own. */
  protected readonly sectionStats = computed(() => {
    const placed = this.placed().stats;
    return this.orderedStats().filter((s) => !placed.has(s.abbreviation.toLowerCase()));
  });
  /** Total HP is edited in the Hit points section, unless it is placed on its own. */
  protected readonly sectionTotal = computed(
    () => this.editTotal() && !this.placed().hp.has('total'),
  );
  /** The hit locations edited in the Hit points section: those not placed on their own. */
  protected readonly sectionLocations = computed(() => {
    const placed = this.placed().hp;
    return this.editLocations().filter((l) => !placed.has(l.name.toLowerCase()));
  });

  /** The stat a stat's part places, or null when the campaign has none of that abbreviation. */
  protected statOf(part: string): CampaignStat | null {
    const abbreviation = statOfPart(part)?.toLowerCase();
    return this.stats().find((s) => s.abbreviation.toLowerCase() === abbreviation) ?? null;
  }

  /** The sheet's derived value a value's part places (shown, not edited), or null when it has none of that name. */
  protected derivedValueOf(part: string): SheetValue | null {
    const name = valueOfPart(part)?.toLowerCase();
    return this.sheet()?.values?.find((v) => v.name.toLowerCase() === name) ?? null;
  }

  protected isTotalPart(part: string): boolean {
    return part.toLowerCase() === HP_TOTAL;
  }

  /** The hit location an HP row's part places, as a list of it, or none (Total HP, or a location the table lacks). */
  protected locationsOf(part: string): HitLocation[] {
    const name = hpOfPart(part)?.toLowerCase();
    return this.isTotalPart(part)
      ? []
      : this.editLocations().filter((l) => l.name.toLowerCase() === name);
  }

  /** Whether an HP row placed on its own is edited: Total HP when it is, a location when the form's table has it. */
  protected hpRowShown(part: string): boolean {
    return this.isTotalPart(part) ? this.editTotal() : this.locationsOf(part).length > 0;
  }

  /**
   * Whether a part of the layout has something to edit. Unlike on the sheet, an empty description, skills, gear or
   * weapons is shown, to be filled in; what the campaign does not have (stats, hit points) is left out.
   */
  protected readonly shownNode = (node: SheetLayoutNode): boolean => {
    if (node.kind !== 'part') {
      return true;
    }
    const part = node.part;
    switch (sectionOf(part)) {
      case 'stats':
        return this.sectionStats().length > 0;
      case 'stat':
        return !!this.statOf(part);
      case 'value':
        return !!this.derivedValueOf(part);
      case 'fields':
        return this.sectionFields().length > 0;
      case 'field':
        return !!this.campaignField(part);
      case 'hp':
        return (
          this.tableChoices().length > 0 ||
          this.sectionTotal() ||
          this.sectionLocations().length > 0
        );
      case 'hp-row':
        return this.hpRowShown(part);
      case 'resources':
        return !this.dice() && this.sectionResources().length > 0;
      case 'resource':
        return !!this.resourceRowOf(part);
      default:
        return true;
    }
  };

  /** Gear files read after the form closed (or another token was selected) are not added to it. */
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
  }

  /** The table chosen in the form; the values typed for the other's locations stay for when it is chosen again. */
  protected setTable(event: Event): void {
    const tableId = valueOf(event);
    this.draft.update((d) => ({ ...d, tableId }));
  }

  protected describe(gear: Gear): string {
    return this.shown(describeGear(gear, this.stats(), this.gearLocations(), this.armor()));
  }

  /** Text of the sheet as shown, with its derived values filled in for their {@code {name}} references. */
  protected readonly shown = (text: string | null | undefined): string =>
    fillDerived(text, this.sheet()?.values);

  /** {@link describe} for the library pickers. */
  protected readonly describeGear = (gear: Gear): string => this.describe(gear);

  /** Puts a copy of the piece of the library picked in the form, on; a weapon at full durability. */
  protected addGear(template: Gear): void {
    this.addToDraft([
      {
        ...template,
        active: true,
        ...(template.weapon ? { durability: template.durabilityMax ?? null } : {}),
      },
    ]);
  }

  /**
   * Puts the gear and weapons in files (gear, sheet or campaign settings files, or ZIP archives of them) in the form,
   * or only the weapons ({@code weapons}: weapons, sheet or settings files); Save keeps them.
   */
  protected async uploadGear(files: File[], weapons = false): Promise<void> {
    if (!files.length) {
      return;
    }
    const read = await readGearFiles(await fileData(files), {
      weapons,
      stats: this.stats(),
      locations: this.editTable()?.locations ?? [],
      onSheet: true,
    });
    if (this.destroyed) {
      return;
    }
    const gear = [...(weapons ? [] : read.gear), ...read.weapons];
    if (!gear.length) {
      this.problems.emit(
        read.problems.length
          ? read.problems
          : [weapons ? 'The file has no weapons.' : 'The file has no gear.'],
      );
      return;
    }
    const ignored = [...read.ignored];
    const room = this.gearRoom();
    if (gear.length > room) {
      ignored.push(...gear.slice(room).map((g) => `${g.name} (at most ${this.maxGear} gear)`));
    }
    this.problems.emit(read.problems);
    this.addToDraft(gear.slice(0, Math.max(room, 0)));
    const left = ignored.length ? ` Left out: ${ignored.join(', ')}.` : '';
    const names = files.map((f) => f.name).join(', ');
    this.notice.emit(`${weapons ? 'Weapons' : 'Gear'} added from ${names}; Save keeps it.${left}`);
  }

  /** Adds copies of the gear and weapons to the form; a name already taken gets a number. */
  private addToDraft(gear: readonly Gear[]): void {
    const d = this.draft();
    if (!gear.length) {
      return;
    }
    const taken = new Set([...d.gear, ...d.weapons].map((g) => g.name.trim().toLowerCase()));
    const added = gear.map((template) => {
      let name = template.name;
      for (let n = 2; taken.has(name.toLowerCase()); n++) {
        const suffix = ` ${n}`;
        name = template.name.slice(0, MAX_GEAR_NAME - suffix.length) + suffix;
      }
      taken.add(name.toLowerCase());
      return {
        ...template,
        id: null,
        name,
        armor: template.armor.map((a) => ({ ...a })),
        stats: template.stats.map((s) => ({ ...s })),
        skills: template.skills.map((s) => ({ ...s })),
      };
    });
    this.editDraft({
      gear: [...d.gear, ...gearOfKind(added, false)],
      weapons: [...d.weapons, ...gearOfKind(added, true)],
    });
  }

  protected editLocationAp(locationId: string, event: Event): void {
    this.draft.update((d) => ({
      ...d,
      locationAp: { ...d.locationAp, [locationId]: valueOf(event) },
    }));
  }

  protected readonly valueOf = valueOf;

  protected readonly fieldLabel = fieldLabel;
  protected readonly derivedLabel = derivedLabel;
  protected readonly maxFieldValue = MAX_FIELD_VALUE;
  /** The attributes edited in the Attributes section: those not placed on their own. */
  protected readonly sectionFields = computed(() => {
    const placed = this.placed().fields;
    return this.fields().filter((f) => !placed.has(f.key.toLowerCase()));
  });

  /** The campaign's attribute an attribute's part places, or null when it has none of that key. */
  protected campaignField(part: string): SheetField | null {
    const key = fieldOfPart(part)?.toLowerCase();
    return this.fields().find((f) => f.key.toLowerCase() === key) ?? null;
  }

  /** Whether what is typed is no number where the attribute's values are: it is left out when the form is saved. */
  protected invalidNumber(field: SheetField, typed: string | undefined): boolean {
    return holdsNumbers(field) && !!typed?.trim() && !isAttributeNumber(typed.trim());
  }

  /**
   * The resources the character can have, with what the form has of them: those it has, and each one of its own
   * maximum, which it has once given one.
   */
  private readonly resourceRows = computed(() => {
    const edited = this.draft().resources ?? {};
    return this.resources()
      .filter((r) => r.id && (edited[r.id] || (r.ownMax && (this.pc() || !r.pcsOnly))))
      .map((resource) => ({ resource, edited: resource.id ? edited[resource.id] : undefined }));
  });

  /** The resources the Resources section edits: those not placed on their own. */
  protected readonly sectionResources = computed(() => {
    const placed = this.placed().resources;
    return this.resourceRows().filter((r) => !placed.has(r.resource.name.toLowerCase()));
  });

  /** A resource placed on its own, with what the form has of it; null when the character cannot have it. */
  protected resourceRowOf(part: string) {
    const name = resourceOfPart(part)?.toLowerCase();
    return this.resourceRows().find((r) => r.resource.name.toLowerCase() === name) ?? null;
  }

  /** How much of a resource, or its own maximum, typed. */
  protected editResource(id: string | null, change: Partial<ResourceDraft>): void {
    if (!id) {
      return;
    }
    this.draft.update((d) => {
      const was = d.resources?.[id] ?? { current: '', max: '', startCurrent: '', startMax: '' };
      return { ...d, resources: { ...d.resources, [id]: { ...was, ...change } } };
    });
  }

  /** An attribute chosen or typed; empty takes the value away. */
  protected editField(key: string, event: Event): void {
    const value = valueOf(event);
    this.draft.update((d) => ({ ...d, fields: { ...d.fields, [key]: value } }));
  }

  /** A cell's tooltip: what it holds and why it is locked; else what it takes (dice, in a creature's form). */
  protected cellTitle(
    lock: string | undefined,
    value: string | undefined,
    plain?: string,
  ): string | null {
    if (lock) {
      return `${value ?? ''}\n${lock}`;
    }
    return plain ?? (this.dice() ? 'A number, or dice such as 3T6 or 2T6+3' : null);
  }

  protected editDraft(change: Partial<SheetDraft>): void {
    this.draft.update((d) => ({ ...d, ...change }));
  }

  /** The gear or the weapons changed in their editor. */
  protected editGear(weapons: boolean, gear: Gear[]): void {
    this.editDraft(weapons ? { weapons: gear } : { gear });
  }

  protected editStat(statId: string, event: Event): void {
    this.draft.update((d) => ({ ...d, stats: { ...d.stats, [statId]: valueOf(event) } }));
  }

  protected editLocation(locationId: string, event: Event): void {
    this.draft.update((d) => ({
      ...d,
      locations: { ...d.locations, [locationId]: valueOf(event) },
    }));
  }

  protected editSkill(index: number, change: Partial<SheetDraft['skills'][number]>): void {
    this.draft.update((d) => ({
      ...d,
      skills: d.skills.map((s, i) => (i === index ? { ...s, ...change } : s)),
    }));
  }

  protected addSkill(): void {
    this.draft.update((d) => ({
      ...d,
      skills: [...d.skills, { name: '', value: '', experience: '', held: '' }],
    }));
  }

  protected removeSkill(index: number): void {
    this.draft.update((d) => ({ ...d, skills: d.skills.filter((_, i) => i !== index) }));
  }
}
