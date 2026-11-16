import { HttpErrorResponse } from '@angular/common/http';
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
import { NgTemplateOutlet } from '@angular/common';
import { BoardStore } from '../../core/board.store';
import {
  armorPoints,
  armorTitle,
  describeGear,
  gearFromInput,
  gearOfKind,
  gearToInput,
  MAX_GEAR_NAME,
  skillGear,
  statGear,
} from '../../core/gear';
import {
  CampaignSkill,
  CampaignStat,
  CharacterSheet,
  Gear,
  HitPoints,
  SheetInput,
  SheetValue,
  StatModifierStyle,
  Token,
} from '../../core/models';
import {
  downloadText,
  gearFromYaml,
  MAX_EXPERIENCE,
  MAX_SHEET_VALUE,
  sheetFileName,
  sheetFromYaml,
  sheetTable,
  sheetToYaml,
  withoutUnknownNames,
} from '../../core/sheet-yaml';
import { locationsOf, tableOf } from '../../core/hit-tables';
import { DescriptionView } from '../description-view';
import { ExperienceStepper } from '../../ui/experience-stepper';
import { SheetSection } from './sheet-section';
import { cleanGear, GearEditor, gearProblem, MAX_GEAR } from '../../ui/gear-editor';
import { Icon } from '../../ui/icon';

/** The lowest current HP a hit location (or Total HP) may have. */
export const MIN_CURRENT_HP = -999;
/** Changed current HP is saved once it has not been changed for this long. */
export const HP_SAVE_DELAY_MS = 10_000;

/** A current HP not saved yet: of Total HP (locationId null) or of a hit location. */
interface PendingHp {
  locationId: string | null;
  value: number;
}

/** The values being edited, as typed: stats, max HP and base armor points by id; empty means not set. */
interface Draft {
  stats: Record<string, string>;
  skills: { name: string; value: string; experience: string; held: string }[];
  total: string;
  locations: Record<string, string>;
  totalAp: string;
  locationAp: Record<string, string>;
  gear: Gear[];
  weapons: Gear[];
  /** The hit location table chosen; null: the campaign's first. */
  tableId: string | null;
  description: string;
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

function copyGear(g: Gear): Gear {
  return {
    ...g,
    armor: g.armor.map((a) => ({ ...a })),
    stats: g.stats.map((s) => ({ ...s })),
    skills: g.skills.map((s) => ({ ...s })),
  };
}

function sheetValue(text: string): number | null {
  const value = Number(text.trim());
  return text.trim() && Number.isInteger(value) && value >= 0 && value <= MAX_SHEET_VALUE
    ? value
    : null;
}

/** Experience as typed: a whole number from 0 up; anything else is none. */
function experienceValue(text: string): number {
  const value = Number(text.trim());
  return Number.isInteger(value) && value > 0 && value <= MAX_EXPERIENCE ? value : 0;
}

const TOTAL = 'total';

/** The GM sees every sheet; a player those of the PCs they control. */
export function canSeeSheet(
  token: Token,
  isGm: boolean,
  selfId: string | null | undefined,
): boolean {
  return (
    isGm ||
    (token.type === 'PC' && !!token.ownerParticipantId && token.ownerParticipantId === selfId)
  );
}

export function errorText(e: unknown, fallback: string): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : fallback;
}

/** Where the folded sheet sections are remembered, in this browser. */
const FOLDED_SECTIONS_KEY = 'rrpg.sheet.foldedSections';

function readFoldedSections(): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(FOLDED_SECTIONS_KEY) ?? '[]');
    return new Set(Array.isArray(stored) ? stored.filter((s) => typeof s === 'string') : []);
  } catch {
    return new Set();
  }
}

/**
 * The sheet of the selected PC/NPC's character, for the GM and the player controlling the PC: stats, skills, and HP
 * as current / max, in total and per hit location the campaign uses. Current HP is changed here, and saved once it
 * has not been changed for {@link HP_SAVE_DELAY_MS} (or when another token is selected); the rest comes from a sheet
 * file, uploaded and downloaded with the buttons (the file's name and type are not used), or from the form. When the
 * campaign tracks experience, each skill has + and - buttons that change its experience at once. The GM's buttons
 * change the experience held back from the player instead, shown after what the player sees, until Grant held
 * experience gives it to them. While the form is open, Download gives the form's values and Upload puts a file's values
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
  imports: [DescriptionView, ExperienceStepper, GearEditor, Icon, NgTemplateOutlet, SheetSection],
  template: `
    <fieldset>
      <legend>{{ token().label }} ({{ token().type }})</legend>
      @if (draft(); as d) {
        <div class="edit" role="group" aria-label="Edit sheet">
          <label class="description"
            >Description
            <textarea
              rows="4"
              maxlength="2000"
              placeholder="Markdown"
              [value]="d.description"
              (input)="editDraft({ description: text($event) })"
            ></textarea>
          </label>
          @if (stats().length) {
            <app-sheet-section
              heading="Stats"
              [folded]="isFolded('stats')"
              (foldedChange)="setFolded('stats', $event)"
            >
              <div class="stats">
                @for (stat of stats(); track stat.id) {
                  <label [title]="stat.name">
                    <span>{{ stat.abbreviation }}</span>
                    <input
                      type="number"
                      min="0"
                      [max]="maxValue"
                      [attr.aria-label]="stat.name"
                      [value]="d.stats[stat.id!] ?? ''"
                      (input)="editStat(stat.id!, $event)"
                    />
                  </label>
                }
              </div>
            </app-sheet-section>
          }
          <app-sheet-section
            heading="Skills"
            [folded]="isFolded('skills')"
            (foldedChange)="setFolded('skills', $event)"
          >
            <ul class="skills" aria-label="Skills">
              @for (skill of d.skills; track $index; let i = $index) {
                <li>
                  <input
                    type="text"
                    maxlength="60"
                    placeholder="Skill"
                    aria-label="Skill name"
                    [value]="skill.name"
                    (input)="editSkill(i, { name: text($event) })"
                  />
                  <input
                    type="number"
                    min="0"
                    [max]="maxValue"
                    [attr.aria-label]="'Value of ' + (skill.name || 'the skill')"
                    [value]="skill.value"
                    (input)="editSkill(i, { value: text($event) })"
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
                      (input)="editSkill(i, { experience: text($event) })"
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
                        (input)="editSkill(i, { held: text($event) })"
                      />
                    }
                  }
                  <button
                    type="button"
                    class="icon"
                    [attr.aria-label]="'Remove ' + (skill.name || 'skill')"
                    (click)="removeSkill(i)"
                  >
                    <app-icon name="trash" [size]="14" />
                  </button>
                </li>
              }
            </ul>
            <button type="button" class="small add-skill" (click)="addSkill()">Add skill</button>
          </app-sheet-section>
          @if (tableChoices().length || editTotal() || editLocations().length) {
            <app-sheet-section
              heading="Hit points"
              [folded]="isFolded('hp')"
              (foldedChange)="setFolded('hp', $event)"
            >
              @if (tableChoices().length) {
                <label class="table">
                  Hit locations
                  <select aria-label="Hit location table" (change)="setTable($event)">
                    @for (table of tableChoices(); track table.id) {
                      <option [value]="table.id" [selected]="table === editTable()">
                        {{ table.name }}
                      </option>
                    }
                  </select>
                </label>
              }
              @if (editTotal() || editLocations().length) {
                <ul class="hp" aria-label="Max hit points">
                  @if (editTotal()) {
                    <li>
                      <span class="name">Total HP</span>
                      <input
                        type="number"
                        min="0"
                        [max]="maxValue"
                        aria-label="Max HP of Total HP"
                        [value]="d.total"
                        (input)="editDraft({ total: text($event) })"
                      />
                      @if (totalArmor()) {
                        <input
                          type="number"
                          class="ap-field"
                          min="0"
                          [max]="maxValue"
                          placeholder="AP"
                          title="Base armor points"
                          aria-label="AP of Total HP"
                          [value]="d.totalAp"
                          (input)="editDraft({ totalAp: text($event) })"
                        />
                      }
                    </li>
                  }
                  @if (editLocations().length) {
                    <li class="hp-columns" aria-hidden="true">
                      <span class="spacer-col"></span>
                      <span class="hp-col">HP</span>
                      @if (locationArmor()) {
                        <span class="ap-col">AP</span>
                      }
                    </li>
                  }
                  @for (location of editLocations(); track location.id) {
                    <li>
                      <span class="name">{{ location.name }}</span>
                      <input
                        type="number"
                        min="0"
                        [max]="maxValue"
                        [attr.aria-label]="'Max HP of ' + location.name"
                        [value]="d.locations[location.id!] ?? ''"
                        (input)="editLocation(location.id!, $event)"
                      />
                      @if (locationArmor()) {
                        <input
                          type="number"
                          class="ap-field"
                          min="0"
                          [max]="maxValue"
                          placeholder="AP"
                          title="Base armor points"
                          [attr.aria-label]="'AP of ' + location.name"
                          [value]="d.locationAp[location.id!] ?? ''"
                          (input)="editLocationAp(location.id!, $event)"
                        />
                      }
                    </li>
                  }
                </ul>
              }
            </app-sheet-section>
          }
          <app-sheet-section
            heading="Gear/Effects"
            [folded]="isFolded('gear')"
            (foldedChange)="setFolded('gear', $event)"
            class="gear-edit"
            role="group"
            aria-label="Edit gear"
          >
            <app-gear-editor
              [gear]="d.gear"
              (gearChange)="editDraft({ gear: $event })"
              [stats]="stats()"
              [locations]="gearLocations()"
              [skillNames]="skillNames()"
              [armor]="armor()"
              [showActive]="true"
              [room]="gearRoom()"
              addLabel="New gear"
            >
              @if (libraryGear().length) {
                <select
                  class="add-gear"
                  aria-label="Add gear from the campaign's library"
                  [disabled]="gearRoom() <= 0"
                  (change)="addGear($event)"
                >
                  <option value="" selected>Add gear...</option>
                  @for (g of libraryGear(); track g.id) {
                    <option [value]="g.id">{{ g.name }}</option>
                  }
                </select>
              }
              <button
                type="button"
                class="small"
                title="Add the gear and weapons in a file (YAML): a gear, sheet or campaign settings file"
                [disabled]="gearRoom() <= 0"
                (click)="gearFile.click()"
              >
                <app-icon name="import" [size]="14" /> Upload gear
              </button>
              <input
                #gearFile
                type="file"
                accept=".yaml,.yml,application/yaml,text/yaml"
                hidden
                (change)="uploadGear($event)"
              />
            </app-gear-editor>
          </app-sheet-section>
          <app-sheet-section
            heading="Weapons"
            [folded]="isFolded('weapons')"
            (foldedChange)="setFolded('weapons', $event)"
            class="gear-edit"
            role="group"
            aria-label="Edit weapons"
          >
            <app-gear-editor
              [gear]="d.weapons"
              (gearChange)="editDraft({ weapons: $event })"
              [stats]="stats()"
              [locations]="gearLocations()"
              [skillNames]="skillNames()"
              [armor]="armor()"
              [showActive]="true"
              [weapons]="true"
              [room]="gearRoom()"
              emptyText="No weapons."
              addLabel="New weapon"
            >
              @if (libraryWeapons().length) {
                <select
                  class="add-gear"
                  aria-label="Add a weapon from the campaign's library"
                  [disabled]="gearRoom() <= 0"
                  (change)="addGear($event)"
                >
                  <option value="" selected>Add weapon...</option>
                  @for (g of libraryWeapons(); track g.id) {
                    <option [value]="g.id">{{ g.name }}</option>
                  }
                </select>
              }
              <button
                type="button"
                class="small"
                title="Add the weapons in a file (YAML): a weapons, sheet or campaign settings file"
                [disabled]="gearRoom() <= 0"
                (click)="weaponFile.click()"
              >
                <app-icon name="import" [size]="14" /> Upload weapons
              </button>
              <input
                #weaponFile
                type="file"
                accept=".yaml,.yml,application/yaml,text/yaml"
                hidden
                (change)="uploadGear($event, true)"
              />
            </app-gear-editor>
          </app-sheet-section>
          <p class="hint">Empty or invalid values (not 0 to {{ maxValue }}) are left out.</p>
        </div>
      } @else if (sheet(); as s) {
        <app-description-view [text]="s.description ?? null" [placeholder]="null" />
        @if (!hasValues()) {
          <p class="hint">
            @if (readOnly()) {
              No sheet yet.
            } @else {
              No sheet yet: download the empty sheet, fill it in and upload it.
            }
          </p>
        }
        @if (statRows().length || valuesIn('stats').length) {
          <app-sheet-section
            heading="Stats"
            [folded]="isFolded('stats')"
            (foldedChange)="setFolded('stats', $event)"
          >
            @if (statRows().length) {
              <dl class="stats" aria-label="Stats">
                @for (row of statRows(); track row.abbreviation) {
                  <div
                    [title]="row.title"
                    [class.lowered]="row.change < 0"
                    [class.raised]="row.change > 0"
                  >
                    <dt>
                      @if (readOnly()) {
                        <span class="abbreviation">{{ row.abbreviation }}</span>
                      } @else {
                        <button
                          type="button"
                          class="step"
                          [attr.aria-label]="'Lower ' + row.name"
                          [disabled]="row.temporary <= 0"
                          (click)="stepStat(row.statId, -1)"
                        >
                          -</button
                        ><span class="abbreviation">{{ row.abbreviation }}</span
                        ><button
                          type="button"
                          class="step"
                          [attr.aria-label]="'Raise ' + row.name"
                          [disabled]="row.temporary >= maxValue"
                          (click)="stepStat(row.statId, 1)"
                        >
                          +
                        </button>
                      }
                    </dt>
                    <dd [attr.aria-label]="row.title">
                      @if (row.modifier && !readOnly()) {
                        <button
                          type="button"
                          class="modified"
                          [title]="row.title + ', click to reset'"
                          (click)="setModifier(row.statId, 0)"
                        >
                          <ng-container *ngTemplateOutlet="changed; context: { $implicit: row }" />
                        </button>
                      } @else if (row.change) {
                        <span class="modified">
                          <ng-container *ngTemplateOutlet="changed; context: { $implicit: row }" />
                        </span>
                      } @else {
                        {{ row.value }}
                      }
                    </dd>
                  </div>
                }
              </dl>
            }
            <ng-container *ngTemplateOutlet="derived; context: { $implicit: 'stats' }" />
          </app-sheet-section>
        }
        @if (s.skills.length || valuesIn('skills').length) {
          <app-sheet-section
            heading="Skills"
            [folded]="isFolded('skills')"
            (foldedChange)="setFolded('skills', $event)"
          >
            @if (s.skills.length) {
              <ul class="skills" aria-label="Skills">
                @for (skill of skillRows(); track skill.name) {
                  <li>
                    <span class="skill-name">{{ skill.name }}</span>
                    <ng-container *ngTemplateOutlet="skillValue; context: { $implicit: skill }" />
                  </li>
                }
              </ul>
            }
            <ng-container *ngTemplateOutlet="derived; context: { $implicit: 'skills' }" />
          </app-sheet-section>
        }
        <ng-template #skillValue let-skill>
          <span
            class="value"
            [class.lowered]="skill.change < 0"
            [class.raised]="skill.change > 0"
            [title]="skill.title"
          >
            @if (skill.change) {
              <span class="modified"
                ><ng-container *ngTemplateOutlet="changed; context: { $implicit: skill }"
              /></span>
            } @else {
              {{ skill.value }}
            }
          </span>
          @if (trackExperience()) {
            @if (isGm()) {
              <span
                class="xp-seen"
                title="Experience the player sees"
                [attr.aria-label]="'Experience in ' + skill.name"
                >{{ skill.experience ?? 0 }}</span
              >
            }
            @if (readOnly()) {
              <span class="xp-seen" [attr.aria-label]="'Experience in ' + skill.name">{{
                experienceOf(skill)
              }}</span>
            } @else {
              <app-experience-stepper
                [value]="experienceOf(skill)"
                [skill]="skill.name"
                [held]="isGm()"
                (stepped)="changeExperience(skill.name, experienceOf(skill) + $event)"
              />
            }
          }
        </ng-template>
        @if (hpRows().length || valuesIn('hp').length) {
          <app-sheet-section
            heading="Hit points"
            [folded]="isFolded('hp')"
            (foldedChange)="setFolded('hp', $event)"
          >
            @if (hpRows().length) {
              <ul class="hp" aria-label="Hit points">
                @for (row of hpRows(); track row.key) {
                  @if (row.key === firstLocationKey()) {
                    <li class="hp-columns">
                      <span class="spacer-col">
                        @if (!hasTotalRow() && locationRowsHaveAp()) {
                          <ng-container *ngTemplateOutlet="healAllButton" />
                        }
                      </span>
                      <span class="hp-col current" aria-hidden="true">HP</span>
                      @if (locationRowsHaveAp()) {
                        <span class="ap-col" aria-hidden="true">AP</span>
                      } @else if (!hasTotalRow()) {
                        <ng-container *ngTemplateOutlet="healAllButton" />
                      } @else {
                        <span class="ap-col" aria-hidden="true"></span>
                      }
                    </li>
                  }
                  <li
                    [class.hurt]="row.current < row.max"
                    [class.down]="row.current <= 0"
                    [class.unsaved]="row.unsaved"
                  >
                    <span class="name">{{ row.name }}</span>
                    @if (readOnly()) {
                      <span class="current-hp" [attr.aria-label]="'Current HP of ' + row.name">{{
                        row.current
                      }}</span>
                    } @else {
                      <input
                        type="number"
                        [min]="minHp"
                        [max]="row.max"
                        [attr.aria-label]="'Current HP of ' + row.name"
                        [value]="row.current"
                        (input)="editHp(row.key, row.locationId, row.max, $event)"
                      />
                    }
                    <span class="max">/ {{ row.max }}</span>
                    @if (row.ap !== null) {
                      <span
                        class="ap"
                        [title]="row.apTitle"
                        [attr.aria-label]="row.ap + ' armor points at ' + row.name"
                        >{{ row.ap }}</span
                      >
                    } @else if (row.locationId !== null) {
                      <span class="ap-gap" aria-hidden="true"></span>
                    }
                    @if (row.locationId === null) {
                      <ng-container *ngTemplateOutlet="healAllButton" />
                    }
                  </li>
                }
              </ul>
              <ng-template #healAllButton>
                <span class="heal-col">
                  @if (!readOnly()) {
                    <button
                      type="button"
                      class="heal"
                      aria-label="Heal"
                      title="Heal: Total HP and every hit location back to max"
                      [disabled]="allHealed()"
                      (click)="healAll()"
                    >
                      <app-icon name="heal" [size]="16" />
                    </button>
                  }
                </span>
              </ng-template>
              @if (pending().size) {
                <p class="unsaved-note" role="status">
                  Unsaved: saved 10 s after the last change.
                  <button type="button" class="link" (click)="save()">Save now</button>
                </p>
              }
            }
            <ng-container *ngTemplateOutlet="derived; context: { $implicit: 'hp' }" />
          </app-sheet-section>
        }
        @if (sheetGear().length || valuesIn('gear').length) {
          <app-sheet-section
            heading="Gear/Effects"
            [folded]="isFolded('gear')"
            (foldedChange)="setFolded('gear', $event)"
            class="gear"
            role="group"
            aria-label="Gear/Effects"
          >
            <ul class="gear-list">
              @for (g of sheetGear(); track g.id) {
                <li [class.off]="!g.active">
                  <label
                    [title]="g.active ? 'On: its changes apply' : 'Off: its changes do not apply'"
                  >
                    <input
                      type="checkbox"
                      [checked]="g.active"
                      [disabled]="readOnly()"
                      (change)="setGearActive(g.id!, checked($event))"
                    />
                    {{ g.name }}
                  </label>
                  <span class="effects">{{ describe(g) }}</span>
                </li>
              }
            </ul>
            <ng-container *ngTemplateOutlet="derived; context: { $implicit: 'gear' }" />
          </app-sheet-section>
        }
        @if (sheetWeapons().length || valuesIn('weapons').length) {
          <app-sheet-section
            heading="Weapons"
            [folded]="isFolded('weapons')"
            (foldedChange)="setFolded('weapons', $event)"
            class="gear"
            role="group"
            aria-label="Weapons"
          >
            <ul class="gear-list weapon-list">
              @for (w of weaponRows(); track w.gear.id) {
                @let g = w.gear;
                @let open = unfolded().has(g.id!);
                <li [class.off]="!g.active">
                  <label [title]="g.active ? 'Equipped' : 'Not equipped'">
                    <input
                      type="checkbox"
                      [checked]="g.active"
                      [disabled]="readOnly()"
                      (change)="setGearActive(g.id!, checked($event))"
                    />
                    {{ g.name }}
                  </label>
                  @if (w.skill; as skill) {
                    <span class="weapon-skill" [title]="skill.name">
                      <ng-container *ngTemplateOutlet="skillValue; context: { $implicit: skill }" />
                    </span>
                  } @else if (g.skill) {
                    <span class="weapon-skill" [title]="'The sheet has no skill ' + g.skill">
                      <span class="missing" [attr.aria-label]="'No skill ' + g.skill">-</span>
                    </span>
                  } @else {
                    <span></span>
                  }
                  <span class="effects">{{ describe(g) }}</span>
                  @if (g.durabilityMax == null) {
                    <span></span>
                  } @else {
                    <button
                      type="button"
                      class="fold-arrow"
                      [class.open]="open"
                      [attr.aria-expanded]="open"
                      [attr.aria-label]="(open ? 'Show less of ' : 'Show more of ') + g.name"
                      (click)="toggleFold(g.id!)"
                    >
                      <app-icon name="chevron-down" [size]="14" />
                    </button>
                  }
                  @if (g.durabilityMax != null && open) {
                    <div class="more">
                      <span class="more-label">Durability</span>
                      <span class="durability" title="Durability left / max">
                        @if (!readOnly()) {
                          <button
                            type="button"
                            class="step"
                            [attr.aria-label]="'Lower the durability of ' + g.name"
                            [disabled]="(g.durability ?? 0) <= 0"
                            (click)="setDurability(g, (g.durability ?? 0) - 1)"
                          >
                            -
                          </button>
                        }
                        <span class="value" [class.broken]="(g.durability ?? 0) <= 0">
                          {{ g.durability ?? 0 }}/{{ g.durabilityMax }}
                        </span>
                        @if (!readOnly()) {
                          <button
                            type="button"
                            class="step"
                            [attr.aria-label]="'Raise the durability of ' + g.name"
                            [disabled]="(g.durability ?? 0) >= g.durabilityMax"
                            (click)="setDurability(g, (g.durability ?? 0) + 1)"
                          >
                            +
                          </button>
                        }
                      </span>
                    </div>
                  }
                </li>
              }
            </ul>
            <ng-container *ngTemplateOutlet="derived; context: { $implicit: 'weapons' }" />
          </app-sheet-section>
        }
        <ng-template #derived let-section>
          @if (valuesIn(section); as values) {
            @if (values.length) {
              <dl class="derived-values" [attr.aria-label]="'Derived values: ' + section">
                @for (v of values; track v.name) {
                  <div>
                    <dt>{{ v.name }}</dt>
                    @if (v.value === null) {
                      <dd class="failed" [title]="v.error ?? ''">–</dd>
                    } @else {
                      <dd>{{ v.value }}</dd>
                    }
                  </div>
                }
              </dl>
            }
          }
        </ng-template>
      } @else if (!problems().length) {
        <p class="hint">Loading...</p>
      }
      @if (problems().length) {
        <ul class="problems" role="alert">
          @for (p of problems(); track $index) {
            <li>{{ p }}</li>
          }
        </ul>
      }
      @if (notice(); as text) {
        <p class="hint" role="status">{{ text }}</p>
      }
      @if (!readOnly()) {
        <div class="actions">
          @if (draft()) {
            <button type="button" class="small primary" [disabled]="saving()" (click)="saveDraft()">
              {{ saving() ? 'Saving...' : 'Save' }}
            </button>
            <button type="button" class="small" (click)="editingDone.emit()">Cancel</button>
          } @else if (hasHeld()) {
            <button
              type="button"
              class="small"
              title="Give the player the experience held back in each skill"
              [disabled]="granting()"
              (click)="grant()"
            >
              Grant held experience
            </button>
          }
          @if (!draft()) {
            <button type="button" class="small" (click)="editRequested.emit()">Edit sheet</button>
          }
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
            [title]="
              draft()
                ? 'Fill the form from a sheet file (YAML), replacing what is in it; Save keeps it'
                : 'Replace the sheet with one from a file (YAML); current HP is kept, up to the new max'
            "
            (click)="fileInput.click()"
          >
            <app-icon name="import" [size]="14" /> Upload
          </button>
          <input
            #fileInput
            type="file"
            accept=".yaml,.yml,application/yaml,text/yaml"
            hidden
            (change)="upload($event)"
          />
        </div>
      }
    </fieldset>

    <ng-template #changed let-row>
      @switch (modifierStyle()) {
        @case ('STRUCK') {
          <s class="base">{{ row.base }}</s> <strong>{{ row.value }}</strong>
        }
        @case ('CHEVRON') {
          <span class="base">{{ row.base }}</span>
          <span class="mark">{{ row.change < 0 ? '▼' : '▲' }}</span>
          <strong>{{ row.value }}</strong>
        }
        @default {
          <strong>{{ row.value }}</strong>
          <span class="mark">({{ row.change > 0 ? '+' : '' }}{{ row.change }})</span>
        }
      }
    </ng-template>
  `,
  styles: `
    fieldset {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      min-width: 0;
      margin: 0;
      padding: 0.4rem 0.5rem;
      border: 1px solid #555;
      border-radius: 4px;
    }
    legend {
      font-weight: 600;
    }
    .hint {
      margin: 0;
      color: var(--muted);
      font-size: 0.85rem;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(4.2rem, 1fr));
      gap: 0.25rem;
      margin: 0;
    }
    .stats div {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 0.15rem;
      border: 1px solid #444;
      border-radius: 4px;
    }
    .stats dt {
      display: flex;
      align-items: center;
      gap: 0.2rem;
      color: var(--muted);
      font-size: 0.7rem;
    }
    .stats .step {
      padding: 0 0.2rem;
      border: none;
      background: none;
      color: var(--accent);
      font-size: 0.8rem;
      font-weight: 700;
      line-height: 1;
      cursor: pointer;
      opacity: 0;
    }
    .stats div:hover .step:not(:disabled),
    .stats .step:focus-visible {
      opacity: 1;
    }
    @media (hover: none) {
      .stats .step:not(:disabled) {
        opacity: 1;
      }
    }
    .stats .step:disabled {
      cursor: default;
    }
    .stats dd {
      margin: 0;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .modified {
      display: inline-flex;
      align-items: baseline;
      gap: 0.2rem;
      padding: 0;
      border: none;
      background: none;
      color: inherit;
      font: inherit;
    }
    button.modified {
      cursor: pointer;
    }
    .modified .base {
      color: var(--muted);
      font-weight: 400;
    }
    .lowered .mark {
      color: #ff6b5b;
    }
    .raised .mark {
      color: #46c46a;
    }
    .hp .ap-gap {
      width: 3rem;
      flex-shrink: 0;
    }
    .hp .ap {
      width: 3rem;
      flex-shrink: 0;
      color: #9ab8ff;
      font-size: 0.8rem;
      text-align: center;
      white-space: nowrap;
    }
    .gear,
    .gear-edit,
    .description {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }
    .derived-values {
      display: flex;
      flex-direction: column;
      gap: 0.1rem;
      margin: 0.2rem 0 0;
      font-size: 0.85rem;
    }
    .derived-values div {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .derived-values dt {
      color: var(--muted);
    }
    .derived-values dd {
      margin: 0;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .derived-values dd.failed {
      color: var(--muted);
      font-weight: 400;
      cursor: help;
    }
    .gear-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      font-size: 0.85rem;
    }
    .gear-list li {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 0.5rem;
    }
    .gear-list label {
      display: flex;
      align-items: center;
      gap: 0.3rem;
      cursor: pointer;
    }
    .gear-list .effects {
      color: var(--muted);
      font-size: 0.8rem;
    }
    .gear-list .off label {
      color: var(--muted);
    }
    .weapon-list {
      display: grid;
      grid-template-columns: auto auto 1fr auto;
      column-gap: 0.75rem;
    }
    .weapon-list li {
      display: grid;
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
    }
    .add-gear {
      font-size: 0.85rem;
    }
    .weapon-skill {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
    }
    .weapon-skill .missing {
      color: var(--muted);
    }
    .gear-list .fold-arrow {
      display: inline-flex;
      align-self: center;
      margin-left: auto;
      padding: 0.1rem;
      border: none;
      background: none;
      color: var(--muted);
      cursor: pointer;
      transition: transform 0.15s;
    }
    .gear-list .fold-arrow.open {
      transform: rotate(180deg);
    }
    .gear-list .more {
      grid-column: 1 / -1;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding-left: 1.4rem;
      font-size: 0.8rem;
    }
    .gear-list .more-label {
      color: var(--muted);
    }
    .gear-list .durability {
      display: inline-flex;
      align-items: center;
      gap: 0.2rem;
      font-size: 0.8rem;
    }
    .gear-list .durability .step {
      padding: 0 0.35rem;
      line-height: 1.2;
    }
    .gear-list .durability .broken {
      color: #ff8a80;
    }
    .edit .hp .ap-field {
      width: 3rem;
    }
    .skills,
    .hp,
    .problems {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      font-size: 0.85rem;
    }
    .skills li {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .skill-name {
      flex: 1;
      min-width: 0;
    }
    .value {
      font-weight: 600;
    }
    .xp-seen {
      min-width: 1rem;
      text-align: right;
      color: var(--muted);
      font-size: 0.75rem;
      font-variant-numeric: tabular-nums;
    }
    .hp li {
      display: flex;
      align-items: center;
      gap: 0.3rem;
    }
    .hp .name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .hp input,
    .hp .current-hp {
      width: 3.6rem;
      flex-shrink: 0;
    }
    .hp .current-hp {
      text-align: right;
    }
    .hp .max {
      width: 2.6rem;
      flex-shrink: 0;
      color: var(--muted);
    }
    .hp .hurt .name {
      color: #ffb3a7;
    }
    .hp .down .name {
      color: #ff5252;
      font-weight: 600;
    }
    .hp .unsaved input {
      outline: 1px dashed var(--accent);
    }
    .hp li.hp-columns {
      margin: 0.2rem 0 -0.1rem;
      color: var(--muted);
      font-size: 0.7rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .hp-columns .spacer-col {
      flex: 1;
      display: flex;
      justify-content: flex-end;
    }
    .hp-columns .hp-col {
      width: 3.6rem;
      flex-shrink: 0;
      text-align: center;
    }
    .hp-columns .hp-col.current {
      width: calc(3.6rem + 0.3rem + 2.6rem);
    }
    .hp-columns .ap-col {
      width: 3rem;
      flex-shrink: 0;
      text-align: center;
    }
    .heal-col {
      display: inline-flex;
      justify-content: center;
      width: 3rem;
      flex-shrink: 0;
    }
    .heal {
      display: inline-flex;
      padding: 0.15rem;
      border: none;
      background: none;
      color: #46c46a;
      cursor: pointer;
    }
    .heal:disabled {
      color: var(--muted);
      opacity: 0.5;
      cursor: default;
    }
    .unsaved-note {
      margin: 0;
      color: var(--muted);
      font-size: 0.8rem;
    }
    .link {
      padding: 0;
      border: none;
      background: none;
      color: var(--accent);
      text-decoration: underline;
      cursor: pointer;
    }
    .problems {
      padding-left: 1.1rem;
      list-style: disc;
      color: #ff8a80;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }
    .edit {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    .edit .stats label {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.1rem;
      color: var(--muted);
      font-size: 0.7rem;
    }
    .edit .stats input {
      width: 100%;
      box-sizing: border-box;
    }
    .edit .skills li {
      display: flex;
      align-items: center;
      gap: 0.3rem;
    }
    .edit .skills input[type='text'] {
      flex: 1;
      min-width: 0;
    }
    .edit .skills input[type='number'] {
      width: 3.6rem;
    }
    .edit .skills .xp-field {
      width: 3rem;
    }
    .held-field {
      border-style: dashed;
    }
    .edit .icon {
      display: inline-flex;
      padding: 0.2rem;
    }
    .edit > .small,
    .add-skill {
      align-self: flex-start;
    }
    .edit .table {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      font-size: 0.85rem;
    }
  `,
})
export class CharacterSheetPanel {
  private readonly store = inject(BoardStore);

  readonly token = input.required<Token>();
  readonly stats = input.required<readonly CampaignStat[]>();
  /** The campaign's skills, which the downloaded file lists whether the sheet has them or not. */
  readonly skills = input<readonly CampaignSkill[]>([]);
  readonly hitPoints = input.required<HitPoints>();
  /** The campaign tracks experience in skills: each has + and - buttons. */
  readonly trackExperience = input(false);
  /** How a stat temporarily lowered or raised is shown, and a stat or skill changed by gear. */
  readonly modifierStyle = input<StatModifierStyle>('CHEVRON');
  /** The campaign's library of gear, which copies are added to the sheet from. */
  readonly library = input<readonly Gear[]>([]);
  /** Shows the stats, skills and max HP as a form, opened by Edit sheet. */
  readonly editing = input(false);
  /** Only shows the sheet: no buttons, inputs or steppers, and nothing is saved from here. */
  readonly readOnly = input(false);
  /** The Edit sheet button, by Download. */
  readonly editRequested = output<void>();
  /** Save or Cancel in the form. */
  readonly editingDone = output<void>();

  protected readonly maxValue = MAX_SHEET_VALUE;
  protected readonly maxGear = MAX_GEAR;
  protected readonly libraryGear = computed(() => gearOfKind(this.library(), false));
  protected readonly libraryWeapons = computed(() => gearOfKind(this.library(), true));
  /** The GM's experience changes are held back from the player until granted. */
  protected readonly isGm = this.store.isGm;
  protected readonly granting = signal(false);
  protected readonly draft = signal<Draft | null>(null);
  protected readonly saving = signal(false);
  /** What an upload left out, e.g. stats the campaign does not have. */
  protected readonly notice = signal<string | null>(null);

  /** Total HP is edited when the campaign uses it, or the sheet has it. */
  protected readonly editTotal = computed(() => {
    const hp = this.hitPoints();
    return (hp.enabled && hp.totalHpUsed) || !!this.sheet()?.total;
  });
  /** The hit location table of the form: the one chosen in it, else the sheet's. */
  protected readonly editTable = computed(() =>
    tableOf(this.hitPoints(), this.draft() ?? this.sheet()),
  );
  /** The tables the form offers, when the campaign uses hit locations and has more than one table. */
  protected readonly tableChoices = computed(() => {
    const hp = this.hitPoints();
    return hp.enabled && hp.hitLocationsUsed && hp.tables.length > 1 ? hp.tables : [];
  });
  /** The table's hit locations edited: all of them when the campaign uses them, else those the sheet has. */
  protected readonly editLocations = computed(() => {
    const hp = this.hitPoints();
    const had = new Set((this.sheet()?.locations ?? []).map((l) => l.locationId));
    return (this.editTable()?.locations ?? []).filter(
      (l) => l.id && ((hp.enabled && hp.hitLocationsUsed) || had.has(l.id)),
    );
  });
  /** The campaign has armor points: per hit location when it uses them, else for Total HP. */
  protected readonly armor = computed(() => {
    const hp = this.hitPoints();
    return hp.enabled && !!hp.armorEnabled;
  });
  protected readonly locationArmor = computed(
    () => this.armor() && this.hitPoints().hitLocationsUsed,
  );
  protected readonly totalArmor = computed(
    () => this.armor() && !this.hitPoints().hitLocationsUsed,
  );
  /** The hit locations of the sheet's table gear can cover; none when the campaign does not use them. */
  protected readonly gearLocations = computed(() => {
    const hp = this.hitPoints();
    return hp.enabled && hp.hitLocationsUsed
      ? (this.editTable()?.locations ?? []).filter((l) => l.id && l.number !== null)
      : [];
  });
  protected readonly skillNames = computed(() =>
    this.skills()
      .filter((s) => !s.group)
      .map((s) => s.name),
  );

  protected readonly minHp = MIN_CURRENT_HP;
  protected readonly sheet = signal<CharacterSheet | null>(null);
  protected readonly sheetGear = computed(() => gearOfKind(this.sheet()?.gear, false));
  protected readonly sheetWeapons = computed(() => gearOfKind(this.sheet()?.gear, true));
  /** The sheet's derived values by the section they are shown in. */
  private readonly derivedBySection = computed(() => {
    const bySection = new Map<string, SheetValue[]>();
    for (const value of this.sheet()?.values ?? []) {
      bySection.set(value.section, [...(bySection.get(value.section) ?? []), value]);
    }
    return bySection;
  });

  /** The derived values shown at the end of {@code section}, in the campaign's order. */
  protected valuesIn(section: string): SheetValue[] {
    return this.derivedBySection().get(section) ?? [];
  }
  /** How many more pieces the form may get: gear and weapons count together. */
  protected readonly gearRoom = computed(() => {
    const d = this.draft();
    return d ? MAX_GEAR - d.gear.length - d.weapons.length : 0;
  });
  protected readonly problems = signal<string[]>([]);
  /** Current HP changed here and not saved yet, by row key; they belong to {@link pendingTokenId}. */
  protected readonly pending = signal<ReadonlyMap<string, PendingHp>>(new Map());
  private pendingTokenId: string | null = null;
  /** Experience changed with + and - and not saved yet, by skill name. */
  private readonly experienceEdits = signal<ReadonlyMap<string, number>>(new Map());
  /** Saves one experience change at a time, in order. */
  private experienceSaving: Promise<unknown> = Promise.resolve();
  /** Stat modifiers changed with - and + and not saved yet, by stat id. */
  private readonly modifierEdits = signal<ReadonlyMap<string, number>>(new Map());
  /** Saves one stat modifier change at a time, in order. */
  private modifierSaving: Promise<unknown> = Promise.resolve();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Only the id: the token object is replaced whenever it moves, which must not reload the sheet. */
  private readonly tokenId = computed(() => this.token().id);

  protected readonly hasValues = computed(() => {
    const s = this.sheet();
    return (
      !!s &&
      (s.stats.length > 0 ||
        s.skills.length > 0 ||
        !!s.total ||
        s.locations.length > 0 ||
        !!s.gear?.length)
    );
  });

  protected readonly hasHeld = computed(
    () => this.trackExperience() && !!this.sheet()?.skills.some((s) => s.heldExperience),
  );

  /**
   * The stats with their values: {@code base} from the sheet, {@code temporary} with the temporary modifier, and
   * {@code value} also with the gear that is on (never below 0); {@code change} is how far that is from the base.
   */
  protected readonly statRows = computed(() => {
    const sheet = this.sheet();
    const values = new Map((sheet?.stats ?? []).map((v) => [v.statId, v]));
    const edits = this.modifierEdits();
    return this.stats()
      .filter((s) => s.id && values.has(s.id))
      .map((s) => {
        const v = values.get(s.id!)!;
        const modifier = edits.get(v.statId) ?? v.modifier ?? 0;
        const temporary = v.value + modifier;
        const gear = statGear(sheet, v.statId);
        const value = Math.max(0, temporary + gear.change);
        const change = value - v.value;
        return {
          statId: v.statId,
          name: s.name,
          abbreviation: s.abbreviation,
          base: v.value,
          modifier,
          temporary,
          value,
          change,
          title: this.changeTitle(s.name, v.value, value, modifier, gear.sources),
        };
      });
  });

  /** The weapons, each with the row of the sheet's skill it is used with (by name, ignoring case; null: none). */
  protected readonly weaponRows = computed(() => {
    const skills = this.skillRows();
    return this.sheetWeapons().map((gear) => {
      const name = (gear.skill?.trim() || gear.name).toLowerCase();
      return { gear, skill: (name && skills.find((s) => s.name.toLowerCase() === name)) || null };
    });
  });
  /** The weapons whose second line (durability) is unfolded, by id; folded by default. */
  protected readonly unfolded = signal<ReadonlySet<string>>(new Set());
  /** The sheet sections folded (stats, skills, hp, gear, weapons), the same on every sheet and remembered. */
  private readonly foldedSections = signal<ReadonlySet<string>>(readFoldedSections());

  protected isFolded(section: string): boolean {
    return this.foldedSections().has(section);
  }

  protected setFolded(section: string, folded: boolean): void {
    this.foldedSections.update((set) => {
      const next = new Set(set);
      if (folded) {
        next.add(section);
      } else {
        next.delete(section);
      }
      return next;
    });
    try {
      localStorage.setItem(FOLDED_SECTIONS_KEY, JSON.stringify([...this.foldedSections()]));
    } catch {
      // only remembered where storage works
    }
  }

  protected toggleFold(id: string): void {
    this.unfolded.update((ids) => {
      const next = new Set(ids);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  /** The skills with their values from the sheet ({@code base}) and with the gear that is on ({@code value}). */
  protected readonly skillRows = computed(() => {
    const sheet = this.sheet();
    return (sheet?.skills ?? []).map((skill) => {
      const gear = skillGear(sheet, skill.name);
      const value = Math.max(0, skill.value + gear.change);
      return {
        ...skill,
        base: skill.value,
        value,
        change: value - skill.value,
        title: gear.sources.length
          ? this.changeTitle(skill.name, skill.value, value, 0, gear.sources)
          : '',
      };
    });
  });

  /** E.g. "Charisma: 16 lowered to 12 (Dragonskin -4)"; just the name when nothing changes it. */
  private changeTitle(
    name: string,
    base: number,
    value: number,
    modifier: number,
    sources: string[],
  ): string {
    if (!modifier && !sources.length) {
      return name;
    }
    const how = value < base ? 'lowered' : value > base ? 'raised' : 'kept';
    const what = sources.length
      ? ` (${[...(modifier ? [`temporary ${signed(modifier)}`] : []), ...sources].join(', ')})`
      : '';
    return `${name}: ${base} ${how} to ${value}${what}`;
  }

  /** Total HP and the hit locations, as far as the campaign tracks and uses them. */
  protected readonly hpRows = computed(() => {
    const sheet = this.sheet();
    const hp = this.hitPoints();
    if (!sheet || !hp.enabled) {
      return [];
    }
    const rows: {
      key: string;
      name: string;
      locationId: string | null;
      current: number;
      max: number;
      ap: number | null;
      apTitle: string;
    }[] = [];
    const apOf = (base: number, number: number | null) => {
      const ap = armorPoints(sheet, base, number);
      return { ap: ap.change, apTitle: armorTitle(base, ap) };
    };
    const noAp = { ap: null, apTitle: '' };
    if (hp.totalHpUsed && sheet.total) {
      rows.push({
        key: TOTAL,
        name: 'Total HP',
        locationId: null,
        ...sheet.total,
        ...(this.totalArmor() ? apOf(sheet.totalAp ?? 0, null) : noAp),
      });
    }
    if (hp.hitLocationsUsed) {
      const byId = new Map(sheet.locations.map((l) => [l.locationId, l]));
      for (const location of locationsOf(hp, sheet)) {
        const l = location.id ? byId.get(location.id) : undefined;
        if (l) {
          rows.push({
            key: l.locationId,
            name: location.name,
            locationId: l.locationId,
            current: l.current,
            max: l.max,
            ...(this.locationArmor() ? apOf(l.ap ?? 0, location.number) : noAp),
          });
        }
      }
    }
    const pending = this.pending();
    return rows.map((row) => {
      const edited = pending.get(row.key);
      return { ...row, current: edited?.value ?? row.current, unsaved: !!edited };
    });
  });
  /** The row the HP and AP column headers go above: the first hit location, below Total HP. */
  protected readonly firstLocationKey = computed(
    () => this.hpRows().find((r) => r.locationId !== null)?.key ?? null,
  );
  protected readonly locationRowsHaveAp = computed(() =>
    this.hpRows().some((r) => r.locationId !== null && r.ap !== null),
  );
  protected readonly hasTotalRow = computed(() => this.hpRows().some((r) => r.locationId === null));
  /** Whether every row is at its max HP, counting changes not saved yet: nothing to heal. */
  protected readonly allHealed = computed(() => this.hpRows().every((r) => r.current >= r.max));

  constructor() {
    effect(() => {
      const tokenId = this.tokenId();
      untracked(() => {
        void this.save(); // what was changed on the token selected before
        void this.load(tokenId);
      });
    });
    effect(() => {
      const changed = this.store.changedSheet();
      if (changed && changed.tokenIds.includes(untracked(this.tokenId))) {
        untracked(() => this.sheet.set(changed));
      }
    });
    effect(() => {
      const editing = this.editing();
      const sheet = this.sheet();
      untracked(() => {
        if (!editing) {
          this.draft.set(null);
        } else if (sheet && !this.draft()) {
          this.draft.set(this.draftOf(sheet));
        }
      });
    });
    inject(DestroyRef).onDestroy(() => void this.save());
  }

  private draftOf(sheet: CharacterSheet): Draft {
    return {
      stats: Object.fromEntries(sheet.stats.map((s) => [s.statId, String(s.value)])),
      skills: sheet.skills.map((s) => ({
        name: s.name,
        value: String(s.value),
        experience: s.experience ? String(s.experience) : '',
        held: s.heldExperience ? String(s.heldExperience) : '',
      })),
      total: sheet.total ? String(sheet.total.max) : '',
      locations: Object.fromEntries(sheet.locations.map((l) => [l.locationId, String(l.max)])),
      totalAp: sheet.totalAp ? String(sheet.totalAp) : '',
      locationAp: Object.fromEntries(
        sheet.locations.filter((l) => l.ap).map((l) => [l.locationId, String(l.ap)]),
      ),
      gear: gearOfKind(sheet.gear, false).map(copyGear),
      weapons: gearOfKind(sheet.gear, true).map(copyGear),
      tableId: sheet.tableId ?? null,
      description: sheet.description ?? '',
    };
  }

  /** The table chosen in the form; the values typed for the other's locations stay for when it is chosen again. */
  protected setTable(event: Event): void {
    const tableId = (event.target as HTMLSelectElement).value;
    this.draft.update((d) => (d ? { ...d, tableId } : d));
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected describe(gear: Gear): string {
    return describeGear(gear, this.stats(), this.gearLocations(), this.armor());
  }

  /** Turns a piece of the sheet's gear on or off at once. */
  protected async setGearActive(gearId: string, active: boolean): Promise<void> {
    const tokenId = this.tokenId();
    this.problems.set([]);
    try {
      const sheet = await this.store.setSheetGearActive(tokenId, gearId, active);
      if (this.tokenId() === tokenId) {
        this.sheet.set(sheet);
      }
    } catch (e) {
      this.problems.set([errorText(e, 'Could not change the gear.')]);
    }
  }

  /** Sets what is left of a weapon's durability at once. */
  protected async setDurability(weapon: Gear, durability: number): Promise<void> {
    const tokenId = this.tokenId();
    this.problems.set([]);
    try {
      const sheet = await this.store.setSheetWeaponDurability(tokenId, weapon.id!, durability);
      if (this.tokenId() === tokenId) {
        this.sheet.set(sheet);
      }
    } catch (e) {
      this.problems.set([errorText(e, 'Could not change the durability.')]);
    }
  }

  /** Puts a copy of the piece of the library chosen in the select in the form, on; a weapon at full durability. */
  protected addGear(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const template = this.library().find((g) => g.id === select.value);
    select.value = '';
    if (template) {
      this.addToDraft([
        {
          ...template,
          active: true,
          ...(template.weapon ? { durability: template.durabilityMax ?? null } : {}),
        },
      ]);
    }
  }

  /**
   * Puts the gear and weapons in a file (a gear, sheet or campaign settings file) in the form, or only the weapons
   * ({@code weapons}: a weapons, sheet or settings file); Save keeps them.
   */
  protected async uploadGear(event: Event, weapons = false): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !this.draft()) {
      return;
    }
    const ignored: string[] = [];
    const read = gearFromYaml(await file.text(), ignored, weapons ? 'weapons' : 'gear');
    if (!read.ok || (weapons && !read.weapons.length)) {
      this.problems.set(read.ok ? ['The file has no weapons.'] : read.problems);
      return;
    }
    const emptySheet: SheetInput = { stats: {}, skills: {}, hp: { total: null, locations: {} } };
    const known = withoutUnknownNames(
      { ...emptySheet, gear: weapons ? [] : read.gear, weapons: read.weapons },
      this.stats(),
      this.editTable()?.locations ?? [],
    );
    ignored.push(...known.ignored);
    const gear = [
      ...(known.sheet.gear ?? []).map((g) => gearFromInput(g, this.stats(), true)),
      ...(known.sheet.weapons ?? []).map((g) => gearFromInput(g, this.stats(), true, true)),
    ];
    const room = this.gearRoom();
    if (gear.length > room) {
      ignored.push(...gear.slice(room).map((g) => `${g.name} (at most ${this.maxGear} gear)`));
    }
    this.problems.set([]);
    this.addToDraft(gear.slice(0, Math.max(room, 0)));
    const left = ignored.length ? ` Left out: ${ignored.join(', ')}.` : '';
    this.notice.set(
      `${weapons ? 'Weapons' : 'Gear'} added from ${file.name}; Save keeps it.${left}`,
    );
  }

  /** Adds copies of the gear and weapons to the form; a name already taken gets a number. */
  private addToDraft(gear: readonly Gear[]): void {
    const d = this.draft();
    if (!d || !gear.length) {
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
    this.draft.update((d) =>
      d ? { ...d, locationAp: { ...d.locationAp, [locationId]: this.text(event) } } : d,
    );
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected editDraft(change: Partial<Draft>): void {
    this.draft.update((d) => (d ? { ...d, ...change } : d));
  }

  protected editStat(statId: string, event: Event): void {
    this.draft.update((d) => (d ? { ...d, stats: { ...d.stats, [statId]: this.text(event) } } : d));
  }

  protected editLocation(locationId: string, event: Event): void {
    this.draft.update((d) =>
      d ? { ...d, locations: { ...d.locations, [locationId]: this.text(event) } } : d,
    );
  }

  protected editSkill(index: number, change: Partial<Draft['skills'][number]>): void {
    this.draft.update((d) =>
      d ? { ...d, skills: d.skills.map((s, i) => (i === index ? { ...s, ...change } : s)) } : d,
    );
  }

  protected addSkill(): void {
    this.draft.update((d) =>
      d ? { ...d, skills: [...d.skills, { name: '', value: '', experience: '', held: '' }] } : d,
    );
  }

  protected removeSkill(index: number): void {
    this.draft.update((d) => (d ? { ...d, skills: d.skills.filter((_, i) => i !== index) } : d));
  }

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
    const input = this.inputOf(d);
    this.saving.set(true);
    this.problems.set([]);
    this.notice.set(null);
    try {
      await this.save();
      this.sheet.set(await this.store.uploadSheet(this.tokenId(), input));
      this.editingDone.emit();
    } catch (e) {
      this.problems.set([errorText(e, 'Could not save the sheet.')]);
    } finally {
      this.saving.set(false);
    }
  }

  private async load(tokenId: string): Promise<void> {
    this.sheet.set(null);
    this.draft.set(null);
    this.experienceEdits.set(new Map());
    this.modifierEdits.set(new Map());
    this.problems.set([]);
    this.notice.set(null);
    try {
      const sheet = await this.store.loadSheet(tokenId);
      if (this.tokenId() === tokenId) {
        this.sheet.set(sheet);
      }
    } catch (e) {
      this.problems.set([errorText(e, 'Could not load the sheet.')]);
    }
  }

  /** Keeps a changed current HP to save later; a value back at the stored one is nothing to save. */
  protected editHp(key: string, locationId: string | null, max: number, event: Event): void {
    const text = (event.target as HTMLInputElement).value.trim();
    const value = Number(text);
    if (!text || !Number.isInteger(value)) {
      return; // still typing, e.g. a lone minus sign
    }
    if (value < MIN_CURRENT_HP || value > max) {
      this.problems.set([`Current HP must be from ${MIN_CURRENT_HP} to ${max}.`]);
      return;
    }
    this.problems.set([]);
    const sheet = this.sheet();
    const stored =
      locationId === null
        ? sheet?.total?.current
        : sheet?.locations.find((l) => l.locationId === locationId)?.current;
    this.pendingTokenId = this.tokenId();
    this.pending.update((map) => {
      const next = new Map(map);
      if (value === stored) {
        next.delete(key);
      } else {
        next.set(key, { locationId, value });
      }
      return next;
    });
    clearTimeout(this.saveTimer);
    if (this.pending().size) {
      this.saveTimer = setTimeout(() => void this.save(), HP_SAVE_DELAY_MS);
    }
  }

  /**
   * Sets Total HP and every hit location back to max, saved at once. Total HP goes last, so healing a location that
   * also raises Total HP cannot leave it short of max.
   */
  protected healAll(): void {
    const sheet = this.sheet();
    if (!sheet) {
      return;
    }
    const stored = new Map<string, number | undefined>([
      [TOTAL, sheet.total?.current],
      ...sheet.locations.map((l) => [l.locationId, l.current] as const),
    ]);
    const rows = this.hpRows();
    const healed = new Map<string, PendingHp>();
    for (const row of [
      ...rows.filter((r) => r.locationId !== null),
      ...rows.filter((r) => r.locationId === null),
    ]) {
      if (stored.get(row.key) !== row.max) {
        healed.set(row.key, { locationId: row.locationId, value: row.max });
      }
    }
    this.problems.set([]);
    this.pendingTokenId = this.tokenId();
    this.pending.set(healed);
    void this.save();
  }

  /** Saves the current HP changed here, if any. */
  protected async save(): Promise<void> {
    clearTimeout(this.saveTimer);
    const tokenId = this.pendingTokenId;
    const changes = [...this.pending().values()];
    this.pending.set(new Map());
    this.pendingTokenId = null;
    if (!tokenId) {
      return;
    }
    for (const change of changes) {
      try {
        const sheet = await this.store.setCurrentHp(tokenId, change.locationId, change.value);
        if (this.tokenId() === tokenId) {
          this.sheet.set(sheet);
        }
      } catch (e) {
        this.problems.set([errorText(e, 'Could not change the HP.')]);
      }
    }
  }

  /** The form's values as a sheet file gives them, leaving out empty and invalid values. */
  private inputOf(d: Draft): SheetInput {
    const input: SheetInput = { stats: {}, skills: {}, hp: { total: null, locations: {} } };
    const experience: Record<string, number> = {};
    const held: Record<string, number> = {};
    for (const stat of this.stats()) {
      const value = sheetValue(d.stats[stat.id!] ?? '');
      if (value !== null) {
        input.stats[stat.abbreviation] = value;
      }
    }
    for (const skill of d.skills) {
      const value = sheetValue(skill.value);
      const name = skill.name.trim();
      if (name && value !== null && !(name in input.skills)) {
        input.skills[name] = value;
        if (experienceValue(skill.experience)) {
          experience[name] = experienceValue(skill.experience);
        }
        if (experienceValue(skill.held)) {
          held[name] = experienceValue(skill.held);
        }
      }
    }
    input.hp.total = this.editTotal() ? sheetValue(d.total) : null;
    const table = this.editTable();
    if (table && table !== this.hitPoints().tables[0]) {
      input.hp.table = table.name;
    }
    const locationAp: Record<string, number> = {};
    for (const location of this.editLocations()) {
      const value = sheetValue(d.locations[location.id!] ?? '');
      if (value !== null) {
        input.hp.locations[location.name] = value;
        const ap = sheetValue(d.locationAp[location.id!] ?? '');
        if (ap) {
          locationAp[location.name] = ap;
        }
      }
    }
    const totalAp = sheetValue(d.totalAp);
    if (totalAp) {
      input.hp.ap = totalAp;
    }
    if (Object.keys(locationAp).length) {
      input.hp.locationAp = locationAp;
    }
    // Without gear (or weapons) in the form or on the sheet there is nothing to replace.
    if (d.gear.length || this.sheetGear().length) {
      input.gear = cleanGear(d.gear, this.stats()).map((g) => gearToInput(g, this.stats(), true));
    }
    if (d.weapons.length || this.sheetWeapons().length) {
      input.weapons = cleanGear(d.weapons, this.stats()).map((g) =>
        gearToInput(g, this.stats(), true, true),
      );
    }
    return {
      ...input,
      description: d.description.trim(),
      ...(Object.keys(experience).length ? { experience } : {}),
      // The GM's form always says what is held, so emptying the fields takes it away.
      ...(this.isGm() ? { heldExperience: held } : {}),
    };
  }

  /** The form's values as a sheet, for downloading. */
  private sheetOfDraft(d: Draft, sheet: CharacterSheet): CharacterSheet {
    const input = this.inputOf(d);
    const key = (name: string) => name.trim().toLowerCase();
    const statIds = new Map(this.stats().map((s) => [key(s.abbreviation), s.id!]));
    return {
      ...sheet,
      stats: Object.entries(input.stats).map(([abbreviation, value]) => ({
        statId: statIds.get(key(abbreviation))!,
        value,
      })),
      skills: Object.entries(input.skills).map(([name, value]) => ({
        name,
        value,
        experience: input.experience?.[name] ?? 0,
        heldExperience: input.heldExperience?.[name] || null,
      })),
      total: input.hp.total === null ? null : { max: input.hp.total, current: input.hp.total },
      locations: this.editLocations()
        .filter((l) => l.name in input.hp.locations)
        .map((l) => {
          const max = input.hp.locations[l.name];
          return { locationId: l.id!, max, current: max, ap: input.hp.locationAp?.[l.name] ?? 0 };
        }),
      totalAp: input.hp.ap ?? 0,
      gear: cleanGear([...d.gear, ...d.weapons], this.stats()),
      tableId: d.tableId,
      description: input.description,
    };
  }

  /**
   * A file's values as the form's, matched to the campaign's stats and hit locations. A file without held experience
   * leaves what the form held in the skills it still has.
   */
  private draftOfInput(input: SheetInput, before: Draft): Draft {
    const key = (name: string) => name.trim().toLowerCase();
    const stats = new Map(Object.entries(input.stats).map(([k, v]) => [key(k), v]));
    const experience = new Map(Object.entries(input.experience ?? {}).map(([k, v]) => [key(k), v]));
    const held = input.heldExperience
      ? new Map(Object.entries(input.heldExperience).map(([k, v]) => [key(k), String(v)]))
      : new Map(before.skills.map((s) => [key(s.name), s.held]));
    const locations = new Map(Object.entries(input.hp.locations).map(([k, v]) => [key(k), v]));
    const locationValue = (l: { number: number | null; name: string }) =>
      (l.number !== null ? locations.get(String(l.number)) : undefined) ??
      locations.get(key(l.name));
    const table = sheetTable(input, this.hitPoints()).table;
    const tableLocations = (table?.locations ?? []).filter((l) => l.id);
    const aps = new Map(Object.entries(input.hp.locationAp ?? {}).map(([k, v]) => [key(k), v]));
    const locationAp = (l: { number: number | null; name: string }) =>
      (l.number !== null ? aps.get(String(l.number)) : undefined) ?? aps.get(key(l.name));
    const text = (value: number | null | undefined) => (value == null ? '' : String(value));
    return {
      stats: Object.fromEntries(
        this.stats().map((s) => [s.id!, text(stats.get(key(s.abbreviation)))]),
      ),
      skills: Object.entries(input.skills).map(([name, value]) => ({
        name,
        value: String(value),
        experience: text(experience.get(key(name)) || null),
        held: held.get(key(name)) ?? '',
      })),
      total: text(input.hp.total),
      locations: {
        ...before.locations,
        ...Object.fromEntries(tableLocations.map((l) => [l.id!, text(locationValue(l))])),
      },
      totalAp: text(input.hp.ap || null),
      locationAp: {
        ...before.locationAp,
        ...Object.fromEntries(tableLocations.map((l) => [l.id!, text(locationAp(l) || null)])),
      },
      gear: input.gear ? input.gear.map((g) => gearFromInput(g, this.stats(), true)) : before.gear,
      weapons: input.weapons
        ? input.weapons.map((g) => {
            const weapon = gearFromInput(g, this.stats(), true, true);
            const had = before.weapons.find((w) => key(w.name) === key(weapon.name));
            // Like current HP, what is left of a weapon's durability stays when the file is read again.
            return had?.durability != null && weapon.durabilityMax != null
              ? { ...weapon, durability: Math.min(had.durability, weapon.durabilityMax) }
              : weapon;
          })
        : before.weapons,
      tableId: table?.id ?? null,
      description: input.description ?? before.description,
    };
  }

  /** The experience the buttons change: for the GM, what is held back from the player. */
  protected experienceOf(skill: CharacterSheet['skills'][number]): number {
    return (
      this.experienceEdits().get(skill.name) ??
      (this.isGm() ? skill.heldExperience : skill.experience) ??
      0
    );
  }

  /**
   * Sets the experience in a skill (held, for the GM) at once; changes made quickly one after another are saved in
   * order.
   */
  protected changeExperience(skill: string, value: number): void {
    if (value < 0) {
      return;
    }
    const tokenId = this.tokenId();
    this.experienceEdits.update((map) => new Map(map).set(skill, value));
    const settled = () =>
      this.experienceEdits.update((map) => {
        if (map.get(skill) !== value) {
          return map;
        }
        const next = new Map(map);
        next.delete(skill);
        return next;
      });
    this.experienceSaving = this.experienceSaving.then(async () => {
      try {
        const sheet = await this.store.setExperience(tokenId, skill, value);
        if (this.tokenId() === tokenId) {
          this.sheet.set(sheet);
        }
      } catch (e) {
        this.problems.set([errorText(e, 'Could not change the experience.')]);
      } finally {
        settled();
      }
    });
  }

  /** Lowers (-1) or raises (+1) a stat temporarily, keeping it from 0 to the max value. */
  protected stepStat(statId: string, step: number): void {
    const row = this.statRows().find((r) => r.statId === statId);
    if (row && row.temporary + step >= 0 && row.temporary + step <= MAX_SHEET_VALUE) {
      this.setModifier(statId, row.modifier + step);
    }
  }

  /**
   * Sets the temporary modifier of a stat at once (0 takes it away); changes made quickly one after another are saved
   * in order.
   */
  protected setModifier(statId: string, modifier: number): void {
    const tokenId = this.tokenId();
    this.modifierEdits.update((map) => new Map(map).set(statId, modifier));
    const settled = () =>
      this.modifierEdits.update((map) => {
        if (map.get(statId) !== modifier) {
          return map;
        }
        const next = new Map(map);
        next.delete(statId);
        return next;
      });
    this.modifierSaving = this.modifierSaving.then(async () => {
      try {
        const sheet = await this.store.setStatModifier(tokenId, statId, modifier);
        if (this.tokenId() === tokenId) {
          this.sheet.set(sheet);
        }
      } catch (e) {
        this.problems.set([errorText(e, 'Could not change the stat.')]);
      } finally {
        settled();
      }
    });
  }

  protected async grant(): Promise<void> {
    const tokenId = this.tokenId();
    this.granting.set(true);
    this.problems.set([]);
    try {
      await this.experienceSaving;
      const sheet = await this.store.grantHeldExperience(tokenId);
      if (this.tokenId() === tokenId) {
        this.sheet.set(sheet);
      }
    } catch (e) {
      this.problems.set([errorText(e, 'Could not grant the held experience.')]);
    } finally {
      this.granting.set(false);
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
      d ? this.sheetOfDraft(d, saved) : saved,
      this.stats(),
      this.skills(),
      this.hitPoints(),
    );
    downloadText(sheetFileName(token.label), text);
  }

  protected async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    const read = sheetFromYaml(await file.text());
    if (!read.ok) {
      this.problems.set(read.problems);
      return;
    }
    const table = sheetTable(read.sheet, this.hitPoints());
    const known = withoutUnknownNames(table.sheet, this.stats(), table.table?.locations ?? []);
    const ignored = [...read.ignored, ...table.ignored, ...known.ignored];
    this.problems.set([]);
    const left = ignored.length ? `Left out: ${ignored.join(', ')}.` : null;
    const draft = this.draft();
    if (draft) {
      this.draft.set(this.draftOfInput(known.sheet, draft));
      this.notice.set(`Filled in from ${file.name}; Save keeps it.${left ? ` ${left}` : ''}`);
      return;
    }
    this.notice.set(left);
    await this.save(); // the new max HP caps the saved current HP
    try {
      this.sheet.set(await this.store.uploadSheet(this.tokenId(), known.sheet));
    } catch (e) {
      this.problems.set([errorText(e, 'Could not upload the sheet.')]);
    }
  }
}
