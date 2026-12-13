import { DifficultyRings, ringPoint, RollChoiceAsked } from '../difficulty-ring';
import { FileButton } from '../../ui/file-button';
import { UnsavedWork } from '../../ui/unsaved-work';
import { NgTemplateOutlet } from '@angular/common';
import { downloadText, sheetFileName } from '../../core/download';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { fillDerived } from '../../core/derived-references';
import { experienceStepNames } from '../../core/experience';
import { describeGear, gearOfKind } from '../../core/gear';
import {
  CampaignSkill,
  CampaignStat,
  CharacterSheet,
  fieldLabel,
  Gear,
  HitPoints,
  Resource,
  ResourceAmount,
  SheetField,
  SheetLayout,
  SheetLayoutNode,
  SheetRollKind,
  SheetValue,
  StatModifierStyle,
  Token,
} from '../../core/models';
import {
  DropSide,
  effectiveLayout,
  fieldOfPart,
  hpOfPart,
  isResourcesPart,
  isSkillsPart,
  leftOut,
  newId,
  part as layoutPart,
  orderedStats,
  partLabel,
  placedItems,
  placedParts,
  resourceOfPart,
  sectionOf,
  skillGroups,
  statOfPart,
  statOrder,
  valueOfPart,
} from '../../core/sheet-layout';
import {
  MAX_SHEET_VALUE,
  sheetFromYaml,
  sheetTable,
  sheetToYaml,
  withoutUnknownNames,
} from '../../core/sheet-yaml';
import { tableOf } from '../../core/hit-tables';
import { BoardActions } from '../../pages/board/board-actions';
import { CreatureSaving } from '../creature-saving';
import { DescriptionView } from '../description-view';
import { Stepper } from '../../ui/stepper';
import { errorText } from '../../core/api-error';
import { SheetSection } from './sheet-section';
import { CharacterSheetForm } from './sheet/character-sheet-form';
import { ModifiedValue } from './sheet/modified-value';
import {
  DraftContext,
  draftOfInput,
  draftOfSheet,
  inputOf,
  SheetDraft,
  sheetOfDraft,
} from './sheet/sheet-draft';
import { SheetGearList } from './sheet/sheet-gear-list';
import { HpRow, SheetHitPoints } from './sheet/sheet-hit-points';
import { hpRowsOf, skillRowsOf, statRowsOf, weaponRowsOf } from './sheet/sheet-rows';
import { armorUsed, gearLocationsOf, MIN_CURRENT_HP } from './sheet/sheet-rules';
import { SheetSkills, SkillRow } from './sheet/sheet-skills';
import { SheetStats, StatRow } from './sheet/sheet-stats';
import { SheetLayoutView } from './sheet/sheet-layout-view';
import { derivedLabel, SheetValues } from './sheet/sheet-values';
import { SheetPlayEdits } from './sheet/sheet-play-edits';
import { SheetWeaponList } from './sheet/sheet-weapon-list';
import { ResourceChange, SheetResources } from './sheet/sheet-resources';
import { ResourceChanges } from '../resource-changes';
import { gearProblem } from '../../ui/gear-editor';
import { Icon } from '../../ui/icon';
import { CARD_CORNER_STYLES } from './card-corner-styles';

export { canSeeSheet } from './sheet/sheet-rules';

/** How a layout names an HP row placed on its own: {@code total}, or the hit location's name in lower case. */
function hpKeyOf(row: HpRow): string {
  return row.locationId === null ? 'total' : row.name.toLowerCase();
}

/**
 * The sheet of the selected PC/NPC's character, for the GM and the player controlling the PC: stats, skills, and HP
 * as current / max, in total and per hit location the campaign uses. Current HP is changed here, and saved once it
 * has not been changed for {@link HP_SAVE_DELAY_MS} (or when another token is selected); the rest comes from a sheet
 * file, uploaded and downloaded with the buttons (the file's name and type are not used), or from the form. When the
 * campaign tracks experience, each skill has + and - buttons that change its experience at once. The GM's buttons
 * change the experience held back from the player instead, shown after what the player sees, until the GM grants it
 * to every character in the campaign's skills. While the form is open, Download gives the form's values and Upload puts a file's values
 * in the form. Hovering a stat shows - and + by its abbreviation, which lower or raise it temporarily (a modifier kept
 * on the sheet, shown the campaign's way); clicking a modified value takes the modifier away. The sheet's gear is
 * turned on and off here, and so are its weapons, below it. A weapon shows the skill it is used with, with its value
 * and experience buttons like in the skills list; its durability left, on a second line folded behind an arrow, is
 * stepped down and up here too. Edit sheet adds copies from the campaign's library and new gear of the character's own. While on, it changes the stats, skills and armor
 * points shown (never below 0). With armor, each HP row shows its armor points. The character's description comes
 * first: one for all its tokens, on every map, shown to everybody who sees one of them.
 */
@Component({
  selector: 'app-character-sheet-panel',
  imports: [
    FileButton,
    CharacterSheetForm,
    DescriptionView,
    Icon,
    ModifiedValue,
    NgTemplateOutlet,
    SheetGearList,
    SheetHitPoints,
    SheetLayoutView,
    SheetSection,
    SheetSkills,
    SheetStats,
    SheetValues,
    SheetWeaponList,
    SheetResources,
    Stepper,
  ],
  template: `
    <fieldset [class.bare]="bare()">
      @if (bare()) {
        <!-- In the sheet window, whose title bar has the name and the pencil. -->
      } @else if (draft()) {
        <legend class="ellipsis" [title]="'Edit ' + name()">Edit {{ name() }}</legend>
      } @else if (!readOnly()) {
        <legend
          class="ellipsis editable"
          tabindex="0"
          [title]="name() + ': double-click to edit the sheet'"
          (dblclick)="requestEdit()"
          (keydown.f2)="requestEdit()"
        >
          {{ name() }}
        </legend>
        <button
          type="button"
          class="corner icon"
          aria-label="Edit sheet"
          title="Edit the sheet: description, stats, skills, hit points, gear and weapons"
          (click)="requestEdit()"
        >
          <app-icon name="edit" [size]="14" />
        </button>
        @if (canOpenWindow()) {
          <button
            type="button"
            class="corner icon pop-out"
            aria-label="Open the sheet in a window"
            title="Open the sheet in a window of its own, wide enough for the campaign's layout"
            (click)="openWindow()"
          >
            <app-icon name="pop-out" [size]="14" />
          </button>
        }
      } @else {
        <legend class="ellipsis" [title]="name()">{{ name() }}</legend>
      }
      @if (draft(); as d) {
        <app-character-sheet-form
          [draft]="d"
          [layout]="formLayout()"
          (draftChange)="draft.set($event)"
          [stats]="stats()"
          [skills]="skills()"
          [hitPoints]="hitPoints()"
          [trackExperience]="trackExperience()"
          [fields]="fields()"
          [resources]="resources()"
          [pc]="token().type === 'PC'"
          [library]="library()"
          [sheet]="sheet()"
          [isGm]="isGm()"
          (problems)="problems.set($event)"
          (notice)="notice.set($event)"
        />
      } @else if (sheet(); as s) {
        @if (!hasValues()) {
          <p class="hint">
            @if (readOnly()) {
              No sheet yet.
            } @else {
              No sheet yet: press the pencil (or double-click the name) to fill it in, or upload a
              sheet file.
            }
          </p>
        }
        <app-sheet-layout-view
          [layout]="tree()"
          [partTemplate]="part"
          [shown]="shownNode"
          [design]="design()"
          [selected]="selected()"
          [drop]="drop()"
        />
        <!-- A part of the sheet, where the layout puts it: a section, a skill group, or one stat, value or HP row. -->
        <ng-template #part let-node>
          @switch (sectionOf(node.part)) {
            @case ('description') {
              <app-description-view [text]="shown(s.description) || null" [placeholder]="null" />
            }
            @case ('fields') {
              <app-sheet-values
                label="Attributes"
                [arrange]="node.look ?? 'flow'"
                [align]="node.look === 'list' ? 'right' : node.look === 'boxes' ? 'below' : 'left'"
                [values]="sectionFields()"
              />
            }
            @case ('field') {
              @if (fieldOf(node.part); as row) {
                <app-sheet-values
                  label="Attributes"
                  [align]="node.valueAlign ?? 'right'"
                  [values]="[{ name: node.label || row.name, value: row.value }]"
                />
              }
            }
            @case ('stats') {
              <app-sheet-section
                heading="Stats"
                rememberAs="stats"
                [hideHeading]="!!node.hideTitle"
              >
                @if (statRows().length) {
                  <ng-container
                    *ngTemplateOutlet="
                      statsView;
                      context: {
                        $implicit: statRows(),
                        look: node.look,
                        modifierStyle: node.modifierStyle,
                      }
                    "
                  />
                }
                <app-sheet-values
                  arrange="list"
                  [label]="derivedLabel('stats')"
                  [values]="valuesIn('stats')"
                />
              </app-sheet-section>
            }
            @case ('stat') {
              @if (statRowOf(node.part); as row) {
                <ng-container
                  *ngTemplateOutlet="
                    statsView;
                    context: {
                      $implicit: [row],
                      look: node.look,
                      modifierStyle: node.modifierStyle,
                    }
                  "
                />
              }
            }
            @case ('value') {
              @if (valueOf(node.part); as value) {
                <app-sheet-values
                  [label]="derivedLabel(value.section)"
                  [align]="node.valueAlign ?? 'right'"
                  [values]="[
                    { name: node.label || value.name, value: value.value, error: value.error },
                  ]"
                />
              }
            }
            @case ('skills') {
              <app-sheet-section
                [heading]="partLabel(node.part)"
                [rememberAs]="node.part"
                [hideHeading]="!!node.hideTitle"
              >
                @if (skillRowsIn(node.part).length) {
                  <app-sheet-skills
                    [rows]="skillRowsIn(node.part)"
                    [skillValue]="skillValue"
                    [modifierStyle]="node.modifierStyle ?? null"
                    [rolls]="!readOnly()"
                    [chooses]="chooses()"
                    (rolled)="roll('SKILL', $event)"
                    (chose)="choose('SKILL', $event)"
                  />
                }
                @if (skillValuesPart() === node.part) {
                  <app-sheet-values
                    arrange="list"
                    [label]="derivedLabel('skills')"
                    [values]="valuesIn('skills')"
                  />
                }
              </app-sheet-section>
            }
            @case ('hp') {
              <app-sheet-section
                heading="Hit points"
                rememberAs="hp"
                [hideHeading]="!!node.hideTitle"
              >
                @if (hpRows().length) {
                  <ng-container
                    *ngTemplateOutlet="
                      hpView;
                      context: { $implicit: hpRows(), heal: true, look: node.look }
                    "
                  />
                }
                <app-sheet-values
                  arrange="list"
                  [label]="derivedLabel('hp')"
                  [values]="valuesIn('hp')"
                />
              </app-sheet-section>
            }
            @case ('hp-row') {
              @if (hpRowOf(node.part); as row) {
                <ng-container
                  *ngTemplateOutlet="
                    hpView;
                    context: { $implicit: [row], heal: false, look: node.look }
                  "
                />
              }
            }
            @case ('resources') {
              <app-sheet-section
                heading="Resources"
                rememberAs="resources"
                [hideHeading]="!!node.hideTitle"
              >
                <app-sheet-resources
                  [rows]="sectionResources()"
                  [look]="node.look ?? null"
                  [readOnly]="readOnly()"
                  [isGm]="isGm()"
                  (changed)="changeResource($event)"
                />
              </app-sheet-section>
            }
            @case ('resource') {
              @if (resourceOf(node.part); as amount) {
                <app-sheet-resources
                  [rows]="[amount]"
                  [look]="node.look ?? null"
                  [readOnly]="readOnly()"
                  [isGm]="isGm()"
                  (changed)="changeResource($event)"
                />
              }
            }
            @case ('gear') {
              <app-sheet-section
                heading="Gear/Effects"
                rememberAs="gear"
                class="gear"
                role="group"
                aria-label="Gear/Effects"
                [hideHeading]="!!node.hideTitle"
              >
                <app-sheet-gear-list
                  [gear]="sheetGear()"
                  [look]="node.look ?? null"
                  [readOnly]="readOnly()"
                  [describe]="describeGear"
                  [shown]="shown"
                  (activeChange)="edits.setGearActive($event.id, $event.active)"
                />
                <app-sheet-values
                  arrange="list"
                  [label]="derivedLabel('gear')"
                  [values]="valuesIn('gear')"
                />
              </app-sheet-section>
            }
            @case ('weapons') {
              <app-sheet-section
                heading="Weapons"
                rememberAs="weapons"
                class="gear"
                role="group"
                aria-label="Weapons"
                [hideHeading]="!!node.hideTitle"
              >
                <app-sheet-weapon-list
                  [rows]="weaponRows()"
                  [readOnly]="readOnly()"
                  [describe]="describeGear"
                  [shown]="shown"
                  [skillValue]="skillValue"
                  [modifierStyle]="node.modifierStyle ?? null"
                  (activeChange)="edits.setGearActive($event.id, $event.active)"
                  (durabilityChange)="edits.setDurability($event.weapon, $event.durability)"
                  [rolls]="!readOnly()"
                  [chooses]="chooses()"
                  (rolled)="roll($event.kind, $event.name)"
                  (chose)="choose('SKILL', $event)"
                />
                <app-sheet-values
                  arrange="list"
                  [label]="derivedLabel('weapons')"
                  [values]="valuesIn('weapons')"
                />
              </app-sheet-section>
            }
          }
        </ng-template>
        <!-- The stats as their part shows them: its look, and its way of showing changed values or the campaign's. -->
        <ng-template #statsView let-rows let-look="look" let-style="modifierStyle">
          <app-sheet-stats
            [rows]="rows"
            [readOnly]="readOnly()"
            [maxValue]="maxValue"
            [look]="look ?? null"
            [modifierStyle]="style ?? modifierStyle()"
            (stepped)="stepStat($event.statId, $event.step)"
            (modifierReset)="edits.setModifier($event, 0)"
            [rolls]="!readOnly()"
            [chooses]="chooses()"
            (rolled)="roll('STAT', $event)"
            (chose)="choose('STAT', $event)"
          />
        </ng-template>
        <ng-template #hpView let-rows let-heal="heal" let-look="look">
          <app-sheet-hit-points
            [rows]="rows"
            [look]="look ?? null"
            [readOnly]="readOnly()"
            [canHeal]="heal"
            [minHp]="minHp"
            [table]="hpTable()"
            [unsaved]="heal && edits.pending().size > 0"
            (edited)="
              edits.editHp($event.row.key, $event.row.locationId, $event.row.max, $event.text)
            "
            (healAll)="edits.healAll()"
            (saveNow)="edits.save()"
          />
        </ng-template>
        <ng-template #skillValue let-skill let-style="modifierStyle">
          <span
            class="value"
            [class.lowered]="skill.change < 0"
            [class.raised]="skill.change > 0"
            [title]="skill.title"
          >
            @if (skill.change) {
              <span
                class="modified"
                [appModifiedValue]="skill"
                [modifierStyle]="style ?? modifierStyle()"
              ></span>
            } @else {
              {{ skill.value }}
            }
          </span>
          @if (trackExperience()) {
            @if (isGm()) {
              <span
                class="xp-seen"
                title="Experience the player sees"
                [attr.aria-label]="'Experience in ' + skill.shown"
                >{{ skill.experience ?? 0 }}</span
              >
            }
            @if (readOnly()) {
              <span class="xp-seen" [attr.aria-label]="'Experience in ' + skill.shown">{{
                edits.experienceOf(skill)
              }}</span>
            } @else {
              @let xp = experienceStepNames(skill.shown, isGm());
              <app-stepper
                class="xp"
                [value]="edits.experienceOf(skill)"
                [label]="xp.label"
                [less]="xp.less"
                [more]="xp.more"
                [accent]="isGm()"
                (valueChange)="edits.changeExperience(skill.name, $event)"
              />
            }
          }
        </ng-template>
        @if (inFullSheet().length) {
          <p class="more">
            <button type="button" class="link" (click)="openWindow()">
              {{ inFullSheet().join(', ') }}: in the full sheet
            </button>
          </p>
        }
      } @else if (!problems().length) {
        <p class="hint">Loading...</p>
      }
      @if (problems().length) {
        <ul class="problems problem" role="alert">
          @for (p of problems(); track $index) {
            <li>{{ p }}</li>
          }
        </ul>
      }
      @if (notice(); as text) {
        <p class="hint" role="status">{{ text }}</p>
      }
      @if (!readOnly()) {
        @if (draft()) {
          <div class="actions">
            @if (draft()) {
              <button
                type="button"
                class="small primary"
                [disabled]="saving()"
                (click)="saveDraft()"
              >
                {{ saving() ? 'Saving...' : 'Save' }}
              </button>
              <button type="button" class="small" (click)="editingDone.emit()">Cancel</button>
            }
          </div>
        }
        <!-- The sheet as a file, kept apart from saving the form. -->
        <div class="actions files" role="group" aria-label="Sheet file">
          <button
            type="button"
            class="small"
            [title]="
              draft()
                ? 'Download the form as a sheet file (YAML), with max HP'
                : 'Download the sheet as a file (YAML), with max HP'
            "
            [disabled]="!sheet()"
            (click)="download()"
          >
            <app-icon name="export" [size]="14" /> Download
          </button>
          <button
            type="button"
            class="small"
            appFileButton
            accept=".yaml,.yml,application/yaml,text/yaml"
            fileInputName="fileInput"
            [title]="
              draft()
                ? 'Fill the form from a sheet file (YAML), replacing what is in it; Save keeps it'
                : 'Replace the sheet with one from a file (YAML); current HP is kept, up to the new max'
            "
            (picked)="upload($event)"
          >
            <app-icon name="import" [size]="14" /> Upload
          </button>
          @if (isGm() && token().type === 'NPC') {
            <button
              type="button"
              class="small"
              title="Keep this NPC's sheet and look among the campaign's creatures (Campaign › Creatures), with max HP, to add again from + NPC"
              [disabled]="!sheet()"
              (click)="saveToLibrary()"
            >
              <app-icon name="creatures" [size]="14" /> Save to campaign
            </button>
          }
        </div>
      }
    </fieldset>
  `,
  styles: `
    ${CARD_CORNER_STYLES}
    fieldset.bare {
      margin: 0;
      padding: 0;
      border: none;
      min-width: 0;
    }
    /* Left of the pencil. */
    .corner.pop-out {
      right: calc(var(--space-sm) + 2rem);
    }
    legend {
      max-width: calc(100% - 6rem);
    }
    .gear {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    .problems {
      margin: 0;
      padding: 0 0 0 var(--space-lg);
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      font-size: var(--text-sm);
      list-style: disc;
    }
    .value {
      font-weight: 600;
    }
    .xp-seen {
      min-width: 1rem;
      text-align: right;
      color: var(--muted);
      font-size: var(--text-xs);
      font-variant-numeric: tabular-nums;
    }
    .more {
      margin: 0;
      font-size: var(--text-sm);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
    }
  `,
})
export class CharacterSheetPanel {
  /** Loads and saves the sheet, and tells of changes to it made elsewhere. */
  private readonly actions = inject(BoardActions);
  private readonly resourceChanges = inject(ResourceChanges);
  private readonly creatureSaving = inject(CreatureSaving);
  private readonly rings = inject(DifficultyRings);

  readonly token = input.required<Token>();
  readonly stats = input.required<readonly CampaignStat[]>();
  /** The campaign's skills, which the downloaded file lists whether the sheet has them or not. */
  readonly skills = input<readonly CampaignSkill[]>([]);
  readonly hitPoints = input.required<HitPoints>();
  /** The campaign's attributes, such as a race (missing: none). */
  readonly fields = input<readonly SheetField[]>([]);
  /** The campaign's resources (missing: none), which Edit sheet edits. */
  readonly resources = input<readonly Resource[]>([]);
  /** The campaign tracks experience in skills: each has + and - buttons. */
  readonly trackExperience = input(false);
  /** How a stat temporarily lowered or raised is shown, and a stat or skill changed by gear. */
  /** How the campaign shows changed values: the way of a part that has none of its own. */
  readonly modifierStyle = input<StatModifierStyle>('CHEVRON');
  /** The campaign's library of gear, which copies are added to the sheet from. */
  readonly library = input<readonly Gear[]>([]);
  /** Shows the stats, skills and max HP as a form, opened by Edit sheet. */
  readonly editing = input(false);
  /** The PC/NPC's name and type, as the title says them. */
  protected readonly name = computed(() => `${this.token().label} (${this.token().type})`);
  /** Only shows the sheet: no buttons, inputs or steppers, and nothing is saved from here. */
  readonly readOnly = input(false);
  /** The pencil on the sheet's title, or a double-click or F2 on its name: open the form (Edit sheet). */
  readonly editRequested = output<void>();
  /** How the campaign's sheets are laid out (null: the default layout). */
  readonly layout = input<SheetLayout | null | undefined>(null);
  /**
   * Leaves out the name and the buttons on it, and the frame around the sheet: for the sheet window, whose title bar
   * has the name and the pencil.
   */
  readonly bare = input(false);
  /** Shows the button that opens the sheet in a window of its own (not in that window itself). */
  readonly canOpenWindow = input(false);
  /** In the sheet designer: draws every component, empty ones too, with the selection and the drop marked. */
  /** The Sheet panel's own layout (null: it shows the full sheet's), used where {@link view} is the panel. */
  readonly panelLayout = input<SheetLayout | null | undefined>(null);
  /**
   * Where the sheet is shown: the Sheet panel, whose own layout shows only what it places and whose pencil opens the
   * full sheet's window to edit, or the window, the full sheet.
   */
  readonly view = input<'panel' | 'window'>('window');
  readonly design = input(false);
  readonly selected = input<ReadonlySet<string>>(new Set());
  readonly drop = input<{ id: string; side: DropSide } | null>(null);
  /** Save or Cancel in the form. */
  readonly editingDone = output<void>();

  /** A click on a skill, a stat or a weapon of the sheet: rolls it, for the dice log. */
  protected roll(kind: SheetRollKind, name: string): void {
    this.actions.sheetRoll(this.token().id, kind, name);
  }

  /** Whether the campaign offers a choice of how hard to roll a test, on a sheet that rolls. */
  protected readonly chooses = computed(() => !this.readOnly() && this.rings.offered());

  /**
   * A right-click (or Shift+click) on a skill or stat: opens the ring of difficulties at the pointer, keeping the
   * browser's menu from opening. Without a choice to make (no difficulties, no modifier), it rolls as a click does.
   */
  protected choose(kind: 'SKILL' | 'STAT', { name, event }: RollChoiceAsked): void {
    const label = kind === 'STAT' ? (this.stats().find((s) => s.id === name)?.name ?? name) : name;
    event.preventDefault();
    if (!this.rings.openFor({ tokenId: this.token().id, kind, name, label, ...ringPoint(event) })) {
      this.roll(kind, name);
    }
  }

  protected readonly maxValue = MAX_SHEET_VALUE;
  /** The GM's experience changes are held back from the player until granted. */
  protected readonly isGm = this.actions.isGm;
  /** The values in Edit sheet, while it is open. */
  protected readonly draft = signal<SheetDraft | null>(null);
  protected readonly saving = signal(false);
  /** What an upload left out, e.g. stats the campaign does not have. */
  protected readonly notice = signal<string | null>(null);

  /** The campaign has armor points: per hit location when it uses them, else for Total HP. */
  protected readonly armor = computed(() => armorUsed(this.hitPoints()));
  /** The hit locations of the sheet's table gear can cover; none when the campaign does not use them. */
  protected readonly gearLocations = computed(() =>
    gearLocationsOf(this.hitPoints(), tableOf(this.hitPoints(), this.sheet())),
  );

  protected readonly minHp = MIN_CURRENT_HP;
  protected readonly sheet = signal<CharacterSheet | null>(null);
  protected readonly sheetGear = computed(() => gearOfKind(this.sheet()?.gear, false));
  /** The sheet's weapons, with the durability changed here and not saved yet. */
  protected readonly sheetWeapons = computed(() => {
    const edits = this.edits.durabilities.edits();
    return gearOfKind(this.sheet()?.gear, true).map((g) =>
      g.id && edits.has(g.id) ? { ...g, durability: edits.get(g.id)! } : g,
    );
  });
  /** The sheet's derived values by the section they are shown in. */
  private readonly derivedBySection = computed(() => {
    const bySection = new Map<string, SheetValue[]>();
    for (const value of this.sheet()?.values ?? []) {
      bySection.set(value.section, [...(bySection.get(value.section) ?? []), value]);
    }
    return bySection;
  });

  /** The derived values shown at the end of {@code section}, in the campaign's order, but those placed on their own. */
  protected valuesIn(section: string): SheetValue[] {
    const placed = this.placed().values;
    return (this.derivedBySection().get(section) ?? []).filter(
      (v) => !placed.has(v.name.toLowerCase()),
    );
  }
  protected readonly problems = signal<string[]>([]);
  /** Only the id: the token object is replaced whenever it moves, which must not reload the sheet. */
  private readonly tokenId = computed(() => this.token().id);
  /** Current HP, experience, modifiers, gear and durability changed in play, and saved. */
  protected readonly edits: SheetPlayEdits = new SheetPlayEdits({
    actions: this.actions,
    tokenId: this.tokenId,
    sheet: this.sheet,
    problems: this.problems,
    notice: this.notice,
    isGm: this.isGm,
    hpRows: () => this.hpRows(),
  });

  protected readonly hasValues = computed(() => {
    const s = this.sheet();
    return (
      !!s &&
      (s.stats.length > 0 ||
        s.skills.length > 0 ||
        !!s.total ||
        s.locations.length > 0 ||
        !!s.gear?.length ||
        !!s.resources?.length ||
        Object.keys(s.fields ?? {}).length > 0)
    );
  });

  /** In the panel with a layout of its own: it shows only what it places, the rest is in the full sheet. */
  private readonly ownPanel = computed(() => this.view() === 'panel' && !!this.panelLayout());
  /**
   * The layout the sheet is drawn with: the panel's own, as it is; else the full sheet's, with whatever it leaves out
   * below it.
   */
  protected readonly tree = computed(() => {
    const catalog = { stats: this.stats(), skills: this.skills(), hitPoints: this.hitPoints() };
    if (!this.ownPanel()) {
      return effectiveLayout(this.layout(), catalog);
    }
    const own = effectiveLayout(this.panelLayout(), catalog, { complete: false });
    // Resources are spent in play, so the panel shows them below what it places when it places none of them.
    if (this.design() || placedParts(own).some(isResourcesPart)) {
      return own;
    }
    const id = newId(new Set(placedParts(own)));
    return { ...own, children: [...own.children, layoutPart('resources', { id })] };
  });
  /** The full sheet's layout, which Edit sheet follows wherever it is open. */
  protected readonly formLayout = computed(() =>
    effectiveLayout(this.layout(), {
      stats: this.stats(),
      skills: this.skills(),
      hitPoints: this.hitPoints(),
    }),
  );
  /**
   * The sections the panel's own layout leaves to the full sheet that have something on this sheet; in the designer,
   * every one, as it designs for all sheets.
   */
  protected readonly inFullSheet = computed(() =>
    this.ownPanel()
      ? leftOut(this.tree())
          .filter((name) => this.design() || this.shownNode({ id: name, kind: 'part', part: name }))
          .map(partLabel)
      : [],
  );
  /** What the layout places on its own, which the sections then leave out. */
  private readonly placed = computed(() => placedItems(this.tree()));

  /** The campaign's attributes that the sheet has a value for, in the campaign's order. */
  private readonly fieldRows = computed(() => {
    const values = this.sheet()?.fields ?? {};
    return this.fields()
      .filter((f) => values[f.key])
      .map((f) => ({ key: f.key, name: fieldLabel(f), value: values[f.key] }));
  });
  /** The attributes the Attributes section shows: those not placed on their own. */
  protected readonly sectionFields = computed(() => {
    const placed = this.placed().fields;
    return this.fieldRows().filter((r) => !placed.has(r.key.toLowerCase()));
  });

  /** The resources the Resources section shows: those of the sheet not placed on their own. */
  protected readonly sectionResources = computed(() => {
    const placed = this.placed().resources;
    return (this.sheet()?.resources ?? []).filter((r) => !placed.has(r.name.toLowerCase()));
  });

  /** A resource placed on its own, or null when the sheet does not have it. */
  protected resourceOf(part: string): ResourceAmount | null {
    const name = resourceOfPart(part)?.toLowerCase();
    return this.sheet()?.resources?.find((r) => r.name.toLowerCase() === name) ?? null;
  }

  /** Saves a change to one of the sheet's resources at once. */
  protected changeResource(change: ResourceChange): void {
    const { amount, ...typed } = change;
    void this.resourceChanges.change(this.tokenId(), this.token().label, amount, typed);
  }

  /** An attribute placed on its own, or null when the sheet has no value for it. */
  protected fieldOf(part: string): { key: string; name: string; value: string } | null {
    const key = fieldOfPart(part)?.toLowerCase();
    return this.fieldRows().find((r) => r.key.toLowerCase() === key) ?? null;
  }

  /** Every stat with its value from the sheet, the temporary modifier and the gear that is on, in the layout's order. */
  private readonly allStatRows = computed(() =>
    statRowsOf(
      this.sheet(),
      orderedStats(this.stats(), statOrder(this.tree())),
      this.edits.modifiers.edits(),
    ),
  );
  /** The stats the Stats section shows: those not placed on their own. */
  protected readonly statRows = computed(() => {
    const placed = this.placed().stats;
    return this.allStatRows().filter((r) => !placed.has(r.abbreviation.toLowerCase()));
  });
  /** The weapons, each with the row of the sheet's skill it is used with (by name, ignoring case; null: none). */
  protected readonly weaponRows = computed(() =>
    weaponRowsOf(this.sheetWeapons(), this.skillRows()),
  );
  /** The skills with their values from the sheet ({@code base}) and with the gear that is on ({@code value}). */
  protected readonly skillRows = computed(() => skillRowsOf(this.sheet()));
  /** The skills each skills part shows: those of a placed group in its part, the rest in {@code skills}. */
  private readonly skillRowsByPart = computed(() => {
    const groups = skillGroups(this.skills());
    const placed = this.placed().groups;
    const byPart = new Map<string, SkillRow[]>();
    for (const skill of this.skillRows()) {
      const group = groups.get(skill.name.toLowerCase()) ?? null;
      const part = group !== null && placed.has(group) ? `skills:${group}` : 'skills';
      byPart.set(part, [...(byPart.get(part) ?? []), skill]);
    }
    return byPart;
  });
  /**
   * The skills part the derived values of the skills are shown in: the skills part, or when it has no skills of its
   * own the last skill group's part that has some.
   */
  protected readonly skillValuesPart = computed(() => {
    const byPart = this.skillRowsByPart();
    if (byPart.has('skills')) {
      return 'skills';
    }
    return (
      placedParts(this.tree())
        .filter((p) => byPart.has(p) && p !== 'skills')
        .at(-1) ?? 'skills'
    );
  });
  /** Every row of Total HP and the hit locations, as far as the campaign tracks and uses them. */
  /** The hit location table of the sheet's hit points, whose hit rolls may be picked from; null without locations. */
  protected readonly hpTable = computed(() =>
    this.hitPoints().hitLocationsUsed ? tableOf(this.hitPoints(), this.sheet()) : null,
  );
  private readonly allHpRows = computed(() =>
    hpRowsOf(this.sheet(), this.hitPoints(), this.edits.pending()),
  );
  /** The HP rows the Hit points section shows: those not placed on their own. */
  protected readonly hpRows = computed(() => {
    const placed = this.placed().hp;
    return this.allHpRows().filter((r) => !placed.has(hpKeyOf(r)));
  });

  /** Edit sheet: in the window here; from the panel, in the full sheet's window, which opens with its form. */
  protected requestEdit(): void {
    if (this.view() === 'panel') {
      this.actions.openSheetWindow(this.tokenId(), { edit: true });
    } else {
      this.editRequested.emit();
    }
  }

  /** Opens this sheet in a window of its own, over the board. */
  protected openWindow(): void {
    this.actions.openSheetWindow(this.tokenId());
  }
  protected readonly partLabel = partLabel;
  protected readonly sectionOf = sectionOf;
  protected readonly derivedLabel = derivedLabel;

  /** The skills a skills part shows. */
  protected skillRowsIn(part: string): SkillRow[] {
    return this.skillRowsByPart().get(part) ?? [];
  }

  /** The row of a stat placed on its own, or null when the sheet has no value for it. */
  protected statRowOf(part: string): StatRow | null {
    const abbreviation = statOfPart(part)?.toLowerCase();
    return this.allStatRows().find((r) => r.abbreviation.toLowerCase() === abbreviation) ?? null;
  }

  /** A derived value placed on its own, or null when the sheet has none of that name. */
  protected valueOf(part: string): SheetValue | null {
    const name = valueOfPart(part)?.toLowerCase();
    return this.sheet()?.values?.find((v) => v.name.toLowerCase() === name) ?? null;
  }

  /** An HP row placed on its own, or null when the sheet has none of that name. */
  protected hpRowOf(part: string): HpRow | null {
    const key = hpOfPart(part)?.toLowerCase();
    return this.allHpRows().find((r) => hpKeyOf(r) === key) ?? null;
  }

  /** Whether a component of the layout has something to show (texts always do); a box with nothing is left out. */
  protected readonly shownNode = (node: SheetLayoutNode): boolean => {
    if (node.kind === 'box') {
      return node.children.some((child) => this.shownNode(child));
    }
    if (node.kind !== 'part') {
      return true;
    }
    const part = node.part;
    if (isSkillsPart(part)) {
      return (
        this.skillRowsIn(part).length > 0 ||
        (this.skillValuesPart() === part && this.valuesIn('skills').length > 0)
      );
    }
    switch (sectionOf(part)) {
      case 'description':
        return !!this.sheet()?.description?.trim();
      case 'stats':
        return this.statRows().length > 0 || this.valuesIn('stats').length > 0;
      case 'stat':
        return !!this.statRowOf(part);
      case 'value':
        return !!this.valueOf(part);
      case 'fields':
        return this.sectionFields().length > 0;
      case 'field':
        return !!this.fieldOf(part);
      case 'hp':
        return this.hpRows().length > 0 || this.valuesIn('hp').length > 0;
      case 'hp-row':
        return !!this.hpRowOf(part);
      case 'gear':
        return this.sheetGear().length > 0 || this.valuesIn('gear').length > 0;
      case 'weapons':
        return this.sheetWeapons().length > 0 || this.valuesIn('weapons').length > 0;
      case 'resources':
        return this.sectionResources().length > 0;
      case 'resource':
        return !!this.resourceOf(part);
      default:
        return false;
    }
  };

  constructor() {
    effect(() => {
      const tokenId = this.tokenId();
      untracked(() => {
        void this.edits.save(); // what was changed on the token selected before
        void this.load(tokenId);
      });
    });
    effect(() => {
      const changed = this.actions.changedSheet();
      if (changed && changed.tokenIds.includes(untracked(this.tokenId))) {
        untracked(() => {
          this.sheet.set(changed);
          this.edits.dropOverriddenHp(changed);
        });
      }
    });
    effect(() => {
      const editing = this.editing();
      const sheet = this.sheet();
      untracked(() => {
        if (!editing) {
          this.draft.set(null);
        } else if (sheet && !this.draft()) {
          this.draft.set(draftOfSheet(sheet));
        }
      });
    });
    // The current HP typed and not saved yet is saved when the panel goes, and before a reload for a new version
    const untrack = inject(UnsavedWork).trackPendingSave(() => this.edits.save());
    inject(DestroyRef).onDestroy(() => {
      untrack();
      void this.edits.save();
    });
  }

  protected describe(gear: Gear): string {
    return this.shown(describeGear(gear, this.stats(), this.gearLocations(), this.armor()));
  }

  /** Text of the sheet as shown, with its derived values filled in for their {@code {name}} references. */
  protected readonly shown = (text: string | null | undefined): string =>
    fillDerived(text, this.sheet()?.values);

  /** {@link describe} for the gear and weapon lists. */
  protected readonly describeGear = (gear: Gear): string => this.describe(gear);

  /** Saves the form as the sheet, leaving out empty and invalid values; current HP is capped at the new max. */
  protected async saveDraft(): Promise<void> {
    const d = this.draft();
    if (!d) {
      return;
    }
    const gearIssue = gearProblem([...d.gear, ...d.weapons]);
    if (gearIssue) {
      this.problems.set([gearIssue]);
      return;
    }
    const input = inputOf(d, this.sheet(), this.draftContext());
    // The form is this token's, even if another one is selected while the save runs.
    const tokenId = this.tokenId();
    this.saving.set(true);
    this.problems.set([]);
    this.notice.set(null);
    try {
      await this.edits.save();
      const saved = await this.actions.uploadSheet(tokenId, input);
      if (this.tokenId() === tokenId) {
        this.sheet.set(saved);
        this.editingDone.emit();
      }
    } catch (e) {
      this.problems.set([errorText(e, 'Could not save the sheet.')]);
    } finally {
      this.saving.set(false);
    }
  }

  private async load(tokenId: string): Promise<void> {
    this.sheet.set(null);
    this.draft.set(null);
    this.edits.clear();
    this.problems.set([]);
    this.notice.set(null);
    try {
      const sheet = await this.actions.loadSheet(tokenId);
      if (this.tokenId() === tokenId) {
        this.sheet.set(sheet);
      }
    } catch (e) {
      if (this.tokenId() === tokenId) {
        this.problems.set([errorText(e, 'Could not load the sheet.')]);
      }
    }
  }

  /** What the form's values are read against. */
  private draftContext(): DraftContext {
    return {
      stats: this.stats(),
      hitPoints: this.hitPoints(),
      isGm: this.isGm(),
      fields: this.fields(),
      resources: this.resources(),
    };
  }

  protected readonly experienceStepNames = experienceStepNames;

  /** Lowers (-1) or raises (+1) a stat temporarily, keeping it from 0 to the max value. */
  protected stepStat(statId: string, step: number): void {
    // Among all the stats: one placed on its own is not in the Stats section's rows.
    const row = this.allStatRows().find((r) => r.statId === statId);
    if (row && row.temporary + step >= 0 && row.temporary + step <= MAX_SHEET_VALUE) {
      this.edits.setModifier(statId, row.modifier + step);
    }
  }

  protected download(): void {
    const saved = this.sheet();
    const token = this.token();
    if (!saved) {
      return;
    }
    const d = this.draft();
    const text = sheetToYaml(
      token.type,
      token.label,
      d ? sheetOfDraft(d, saved, this.draftContext()) : saved,
      this.stats(),
      this.skills(),
      this.hitPoints(),
      this.fields(),
      { size: token.size ?? 1, color: token.color },
      this.resources(),
    );
    downloadText(sheetFileName(token.label), text);
  }

  /** GM: keeps the NPC in the creature library, its sheet as Download gives it (the form's while it is open). */
  protected saveToLibrary(): void {
    const saved = this.sheet();
    if (!saved) {
      return;
    }
    const d = this.draft();
    void this.creatureSaving.saveToken(
      this.token(),
      d ? sheetOfDraft(d, saved, this.draftContext()) : saved,
    );
  }

  protected async upload(files: File[]): Promise<void> {
    const [file] = files;
    if (!file) {
      return;
    }
    // The file is for this token: dropped if another is selected while it is read, and uploaded to this one.
    const tokenId = this.tokenId();
    const text = await file.text();
    if (this.tokenId() !== tokenId) {
      return;
    }
    const read = sheetFromYaml(text);
    if (!read.ok) {
      this.problems.set(read.problems);
      return;
    }
    const table = sheetTable(read.sheet, this.hitPoints());
    const known = withoutUnknownNames(
      table.sheet,
      this.stats(),
      table.table?.locations ?? [],
      this.fields(),
    );
    const ignored = [...read.ignored, ...table.ignored, ...known.ignored];
    this.problems.set([]);
    const left = ignored.length ? `Left out: ${ignored.join(', ')}.` : null;
    const draft = this.draft();
    if (draft) {
      this.draft.set(draftOfInput(known.sheet, draft, this.draftContext()));
      this.notice.set(`Filled in from ${file.name}; Save keeps it.${left ? ` ${left}` : ''}`);
      return;
    }
    this.notice.set(left);
    await this.edits.save(); // the new max HP caps the saved current HP
    try {
      const uploaded = await this.actions.uploadSheet(tokenId, known.sheet);
      if (this.tokenId() === tokenId) {
        this.sheet.set(uploaded);
      }
    } catch (e) {
      this.problems.set([errorText(e, 'Could not upload the sheet.')]);
    }
  }
}
