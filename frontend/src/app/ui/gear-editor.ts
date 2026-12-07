import { NgTemplateOutlet } from '@angular/common';
import { downloadText, sheetFileName } from '../core/download';
import {
  Component,
  computed,
  ElementRef,
  input,
  linkedSignal,
  model,
  untracked,
  viewChildren,
} from '@angular/core';
import {
  describeGear,
  MAX_DAMAGE,
  MAX_DURABILITY,
  MAX_GEAR_CHANGE,
  MAX_GEAR_NAME,
  MAX_WEAPON_SKILL,
  WEAPON_TYPES,
  weaponTypeLabel,
  weaponTypeOf,
} from '../core/gear';
import { gearMatches } from '../core/gear-files';
import { gearLibraryToYaml } from '../core/gear-yaml';
import { CampaignStat, Gear, GearArmor, HitLocation } from '../core/models';
import { Icon } from './icon';
import { checkedOf, numberOf, valueOf } from './dom-events';

/** Numbers the editors' skill lists, so two editors on a page (gear and weapons) do not share an id. */
let nextId = 0;

/**
 * Whether a number field's input event comes from its arrows or the arrow keys, not from typing: a plain event, or
 * (in Firefox) the replacing of its text.
 */
function isStep(event: Event): boolean {
  const type = (event as InputEvent).inputType;
  return !type || type === 'insertReplacementText';
}

/** The server takes at most this many pieces of gear, in the library and on a sheet. */
export const MAX_GEAR = 100;

/** Why a list of gear cannot be saved (a missing or repeated name), or null. */
export function gearProblem(list: readonly Gear[]): string | null {
  const names = new Set<string>();
  for (const g of list) {
    const name = g.name.trim().toLowerCase();
    if (!name) {
      return 'Every piece of gear needs a name.';
    }
    if (names.has(name)) {
      return `There are two pieces of gear called ${g.name.trim()}.`;
    }
    names.add(name);
    if (g.skills.some((s) => !s.name.trim())) {
      return `A skill modifier of ${g.name.trim()} needs the skill's name.`;
    }
    if (new Set(g.armor.map((a) => a.location)).size < g.armor.length) {
      return `${g.name.trim()} has armor points at the same place twice.`;
    }
  }
  return null;
}

/**
 * The gear with its names trimmed, for saving: a stat or skill changed twice keeps the first change, and stats the
 * campaign no longer has, armor of 0 points and modifiers of 0 are left out.
 */
export function cleanGear(list: readonly Gear[], stats: readonly CampaignStat[]): Gear[] {
  const statIds = new Set(stats.map((s) => s.id));
  return list.map((g) => ({
    ...g,
    name: g.name.trim(),
    ...(g.weapon ? { damage: g.damage?.trim() || null, skill: g.skill?.trim() || null } : {}),
    armor: g.armor.filter((a) => a.ap),
    stats: g.stats
      .filter((s) => s.change)
      .filter(
        (s, i, all) => statIds.has(s.statId) && all.findIndex((o) => o.statId === s.statId) === i,
      ),
    skills: g.skills
      .filter((s) => s.change)
      .map((s) => ({ ...s, name: s.name.trim() }))
      .filter(
        (s, i, all) => all.findIndex((o) => o.name.toLowerCase() === s.name.toLowerCase()) === i,
      ),
  }));
}

/**
 * Edits a list of gear: each piece's name, armor points (with armor) at every location or at chosen hit locations,
 * and modifiers of stats and skills. With {@code showActive} each piece has an On box too (a sheet's gear). With
 * {@code weapons} the pieces are weapons, which also have damage, the skill they are used with and a max durability.
 */
@Component({
  selector: 'app-gear-editor',
  imports: [Icon, NgTemplateOutlet],
  template: `
    @if (compact() && gear().length) {
      <div class="selection">
        <label>
          <input
            type="checkbox"
            [checked]="allShownSelected()"
            (change)="selectAllShown(checkedOf($event))"
          />
          Select all
        </label>
        <button
          type="button"
          class="small"
          [disabled]="!selectedShown().size"
          [title]="'Delete the ' + selectedShown().size + ' selected'"
          (click)="removeSelected()"
        >
          Delete
        </button>
      </div>
    }
    <ul class="gear" [class.compact]="compact()" [attr.aria-label]="weapons() ? 'Weapons' : 'Gear'">
      @for (g of gear(); track $index; let i = $index) {
        @if (shown(g)) {
          <li [class.open]="compact() && isOpen(i)">
            @if (compact()) {
              <div class="row">
                <input
                  type="checkbox"
                  class="pick"
                  [attr.aria-label]="'Select ' + (g.name.trim() || noun())"
                  [checked]="selected().has(i)"
                  (change)="select(i, checkedOf($event))"
                />
                @if (isOpen(i)) {
                  <button
                    type="button"
                    class="icon toggle"
                    aria-expanded="true"
                    [attr.aria-label]="'Close ' + (g.name.trim() || noun())"
                    title="Close"
                    (click)="toggle(i)"
                  >
                    <app-icon name="chevron-down" [size]="14" />
                  </button>
                  <ng-container *ngTemplateOutlet="head; context: { $implicit: g, i: i }" />
                } @else {
                  <button
                    type="button"
                    class="toggle"
                    aria-expanded="false"
                    title="Open to edit"
                    (click)="toggle(i)"
                  >
                    <app-icon class="mark" name="chevron-right" [size]="14" />
                    <span class="title">{{ g.name.trim() || '(no name)' }}</span>
                    <span class="summary">{{ summary(g) }}</span>
                  </button>
                }
              </div>
            }
            @if (isOpen(i)) {
              @if (!compact()) {
                <div class="head">
                  <ng-container *ngTemplateOutlet="head; context: { $implicit: g, i: i }" />
                </div>
              }
              @if (weapons()) {
                <div class="weapon">
                  <label>
                    <span class="caption">Damage</span>
                    <input
                      type="text"
                      [attr.aria-label]="'Damage of ' + (g.name || 'the weapon')"
                      [maxLength]="maxDamage"
                      [value]="g.damage ?? ''"
                      (input)="edit(i, { damage: valueOf($event) })"
                    />
                  </label>
                  <label>
                    <span class="caption">Skill</span>
                    <input
                      type="text"
                      [attr.list]="skillNames().length ? skillListId : null"
                      [attr.aria-label]="'Skill of ' + (g.name || 'the weapon')"
                      [maxLength]="maxSkill"
                      [value]="g.skill ?? ''"
                      (input)="edit(i, { skill: valueOf($event) })"
                    />
                  </label>
                  <label title="Max durability">
                    <span class="caption">Durability</span>
                    <input
                      type="number"
                      min="0"
                      [max]="maxDurability"
                      [attr.aria-label]="'Durability of ' + (g.name || 'the weapon')"
                      [value]="g.durabilityMax ?? ''"
                      (input)="setDurability(i, $event)"
                    />
                  </label>
                  <label>
                    <span class="caption">Type</span>
                    <select
                      [attr.aria-label]="'Type of ' + (g.name || 'the weapon')"
                      (change)="edit(i, { weaponType: weaponTypeOf(valueOf($event)) })"
                    >
                      <option value="" [selected]="!g.weaponType">None</option>
                      @for (t of weaponTypes; track t) {
                        <option [value]="t" [selected]="g.weaponType === t">
                          {{ weaponTypeLabel(t) }}
                        </option>
                      }
                    </select>
                  </label>
                </div>
              }
              <ul class="changes">
                @if (armor()) {
                  @for (a of g.armor; track $index; let j = $index) {
                    <li>
                      @if (locations().length || a.location !== null) {
                        <select
                          [attr.aria-label]="'Where the armor of ' + (g.name || 'the gear') + ' is'"
                          (change)="editArmor(i, j, { location: locationOf($event) })"
                        >
                          <option value="" [selected]="a.location === null">Everywhere</option>
                          @for (l of locations(); track l.id) {
                            <option [value]="l.number" [selected]="l.number === a.location">
                              {{ l.name }}
                            </option>
                          }
                          @if (a.location !== null && !hasLocation(a.location)) {
                            <option [value]="a.location" selected>Location {{ a.location }}</option>
                          }
                        </select>
                      } @else {
                        <span class="where">Total HP</span>
                      }
                      <input
                        type="number"
                        [min]="-maxChange"
                        [max]="maxChange"
                        [attr.aria-label]="
                          'AP of ' + (g.name || 'the gear') + ' at ' + whereName(a)
                        "
                        [value]="a.ap"
                        (input)="setNumber($event, (ap) => editArmor(i, j, { ap }))"
                      />
                      <span class="unit">AP</span>
                      <button
                        type="button"
                        class="trash"
                        aria-label="Remove the armor points"
                        title="Remove the armor points"
                        (click)="removeArmor(i, j)"
                      >
                        <app-icon name="trash" [size]="16" />
                      </button>
                    </li>
                  }
                }
                @for (s of g.stats; track $index; let j = $index) {
                  <li>
                    <select
                      [attr.aria-label]="'Stat modified by ' + (g.name || 'the gear')"
                      (change)="editStat(i, j, { statId: valueOf($event) })"
                    >
                      @for (stat of stats(); track stat.id) {
                        <option [value]="stat.id" [selected]="stat.id === s.statId">
                          {{ stat.abbreviation }}
                        </option>
                      }
                    </select>
                    <span class="modifier" [class.plus]="s.change > 0">
                      <input
                        type="number"
                        [min]="-maxChange"
                        [max]="maxChange"
                        required
                        [attr.aria-label]="'Modifier of the stat by ' + (g.name || 'the gear')"
                        [value]="s.change"
                        (input)="
                          setModifier($event, s.change, (change) => editStat(i, j, { change }))
                        "
                        (blur)="showNumber($event, s.change)"
                      />
                    </span>
                    <button
                      type="button"
                      class="trash"
                      aria-label="Remove the stat modifier"
                      title="Remove the stat modifier"
                      (click)="removeStat(i, j)"
                    >
                      <app-icon name="trash" [size]="16" />
                    </button>
                  </li>
                }
                @if (g.skills.length) {
                  <!-- the fields below are named for screen readers one by one -->
                  <li class="caption" aria-hidden="true">Skill modifiers</li>
                }
                @for (s of g.skills; track $index; let j = $index) {
                  <li>
                    <input
                      type="text"
                      class="skill"
                      [attr.list]="skillNames().length ? skillListId : null"
                      [attr.aria-label]="'Skill modified by ' + (g.name || 'the gear')"
                      [maxLength]="maxName"
                      [value]="s.name"
                      (input)="editSkill(i, j, { name: valueOf($event) })"
                    />
                    <span class="modifier" [class.plus]="s.change > 0">
                      <input
                        type="number"
                        [min]="-maxChange"
                        [max]="maxChange"
                        required
                        [attr.aria-label]="
                          'Modifier of ' + (s.name || 'the skill') + ' by ' + (g.name || 'the gear')
                        "
                        [value]="s.change"
                        (input)="
                          setModifier($event, s.change, (change) => editSkill(i, j, { change }))
                        "
                        (blur)="showNumber($event, s.change)"
                      />
                    </span>
                    <button
                      type="button"
                      class="trash"
                      aria-label="Remove the skill modifier"
                      title="Remove the skill modifier"
                      (click)="removeSkill(i, j)"
                    >
                      <app-icon name="trash" [size]="16" />
                    </button>
                  </li>
                }
              </ul>
              <div class="add-change">
                @if (armor()) {
                  <button
                    type="button"
                    class="small"
                    [disabled]="freeLocation(g) === undefined"
                    (click)="addArmor(i)"
                  >
                    Add AP
                  </button>
                }
                @if (stats().length) {
                  <button type="button" class="small" (click)="addStat(i)">
                    Add stat modifier
                  </button>
                }
                <button type="button" class="small" (click)="addSkill(i)">
                  Add skill modifier
                </button>
              </div>
            }
          </li>
        }
      } @empty {
        <li class="empty">{{ emptyText() }}</li>
      }
      @if (gear().length && !anyShown()) {
        <li class="empty">
          No {{ weapons() ? 'weapons match' : 'gear matches' }} '{{ filter().trim() }}'.
        </li>
      }
    </ul>
    <!-- the first line of a piece's editor: On (on a sheet), its name, download and delete -->
    <ng-template #head let-g let-i="i">
      @if (showActive()) {
        <label class="on" title="Its changes only apply while it is on">
          <input
            type="checkbox"
            [checked]="g.active !== false"
            (change)="edit(i, { active: checkedOf($event) })"
          />
          On
        </label>
      }
      <input
        #name
        type="text"
        class="name"
        [placeholder]="weapons() ? 'Weapon' : 'Gear'"
        [attr.aria-label]="weapons() ? 'Weapon name' : 'Gear name'"
        [maxLength]="maxName"
        [value]="g.name"
        (input)="edit(i, { name: valueOf($event) })"
      />
      <button
        type="button"
        class="icon"
        [attr.aria-label]="'Download ' + (g.name.trim() || noun())"
        title="Download as a file, to upload to another sheet or library"
        [disabled]="!g.name.trim()"
        (click)="download(g)"
      >
        <app-icon name="export" [size]="14" />
      </button>
      <button
        type="button"
        class="trash"
        [attr.aria-label]="'Remove ' + (g.name || noun())"
        title="Delete"
        (click)="remove(i)"
      >
        <app-icon name="trash" [size]="16" />
      </button>
    </ng-template>
    @if (skillNames().length) {
      <datalist [id]="skillListId">
        @for (name of skillNames(); track name) {
          <option [value]="name"></option>
        }
      </datalist>
    }
    <div class="add">
      <button
        type="button"
        class="small"
        [attr.aria-label]="addTitle() ?? null"
        [attr.title]="addTitle() ?? null"
        [disabled]="full()"
        (click)="add()"
      >
        {{ addLabel() }}
      </button>
      <ng-content />
    </div>
  `,
  styles: `
    .gear,
    .changes {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .gear {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    .gear > li {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      padding: var(--space-xs);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
    }
    .gear.compact {
      max-height: 50vh;
      overflow-y: auto;
      gap: var(--space-2xs);
    }
    .gear.compact > li {
      padding: var(--space-2xs) var(--space-xs);
    }
    .gear.compact > li.open {
      padding-bottom: var(--space-sm);
    }
    .row,
    .selection {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .selection {
      margin-bottom: 0.3rem;
      font-size: var(--text-sm);
    }
    .selection label {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .toggle {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: baseline;
      gap: var(--space-sm);
      padding: var(--space-2xs) var(--space-xs);
      border: none;
      background: none;
      color: inherit;
      text-align: left;
      cursor: pointer;
    }
    /* the chevron closing an open piece, before its name field: an icon button's padding, not the toggle's */
    .toggle.icon {
      flex: none;
      padding: var(--space-xs);
      color: var(--muted);
    }
    .row .name {
      flex: 1;
      min-width: 0;
    }
    .toggle .mark {
      color: var(--muted);
    }
    .toggle .title {
      white-space: nowrap;
    }
    .toggle .summary {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .gear > li.empty {
      border: none;
      padding: 0;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .head,
    .changes li,
    .add-change {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .weapon {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) max-content max-content;
      gap: var(--space-xs);
      padding-left: var(--space-md);
      font-size: var(--text-sm);
    }
    .weapon label {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
    }
    /* Small and muted on its own: a field in a label inherits the label's text size and color. */
    .caption {
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .weapon input {
      min-width: 0;
    }
    .name,
    .skill {
      flex: 1;
      min-width: 0;
    }
    input[type='number'] {
      width: 3.6rem;
    }
    .where,
    .unit,
    .on {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .changes {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      padding-left: var(--space-md);
      font-size: var(--text-sm);
    }
    .changes .caption {
      margin-bottom: calc(var(--space-2xs) - var(--space-xs));
    }
    /* A number field cannot hold a "+", so it is drawn in front of the number, where a "-" would be. */
    .modifier {
      position: relative;
    }
    .modifier.plus:not(:has(:invalid))::before {
      content: '+' / '';
      position: absolute;
      top: 50%;
      left: var(--space-md);
      transform: translateY(-50%);
      pointer-events: none;
    }
    /* Room for three digits, their sign and the browser's arrows. */
    .modifier input {
      width: 4.8rem;
    }
    .modifier.plus:not(:has(:invalid)) input {
      padding-left: calc(var(--space-md) + 0.65em);
    }
    .add {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin-top: 0.3rem;
    }
    .add > button {
      flex: none;
      white-space: nowrap;
    }
  `,
})
export class GearEditor {
  /** The list being edited. */
  readonly gear = model.required<Gear[]>();
  readonly stats = input.required<readonly CampaignStat[]>();
  /** The hit locations armor can be at; none when the campaign does not use them. */
  readonly locations = input<readonly HitLocation[]>([]);
  /** Suggested skill names. */
  readonly skillNames = input<readonly string[]>([]);
  protected readonly skillListId = `gear-skill-names-${nextId++}`;
  /** The campaign has armor points: gear has AP. */
  readonly armor = input(false);
  /** Each piece has an On box (gear on a sheet). */
  readonly showActive = input(false);
  readonly emptyText = input('No gear.');
  /** The button adding a new, empty piece; what is put inside the editor goes next to it. */
  readonly addLabel = input('Add gear');
  /** What the add button does, for its tooltip and screen readers, when {@link addLabel} is short (e.g. "New..."). */
  readonly addTitle = input<string>();
  /** The pieces are weapons, with damage and durability. */
  readonly weapons = input(false);
  /** Shows only the pieces whose name, damage or skill has this in it; a piece without a name yet always shows. */
  readonly filter = input('');
  /**
   * One line per piece (its name and what it does) that opens to its editor when clicked, one at a time, with boxes
   * to select pieces and remove them together; the list scrolls instead of growing taller than half the screen.
   */
  readonly compact = input(false);
  /**
   * How many pieces may still be added, when the server's limit counts other pieces too (null: as many as the limit
   * leaves for this list).
   */
  readonly room = input<number | null>(null);

  protected readonly maxName = MAX_GEAR_NAME;
  protected readonly maxChange = MAX_GEAR_CHANGE;
  protected readonly maxDamage = MAX_DAMAGE;
  protected readonly maxDurability = MAX_DURABILITY;
  protected readonly maxSkill = MAX_WEAPON_SKILL;
  protected readonly weaponTypes = WEAPON_TYPES;
  protected readonly weaponTypeLabel = weaponTypeLabel;
  protected readonly weaponTypeOf = weaponTypeOf;
  protected shown(g: Gear): boolean {
    return !g.name.trim() || gearMatches(g, this.filter());
  }

  protected readonly anyShown = computed(() => this.gear().some((g) => this.shown(g)));

  /**
   * How many pieces there are; a computed signal, so that what follows it changes only when the number does (a
   * linked signal on the list itself would start again at every edit).
   */
  private readonly count = computed(() => this.gear().length);
  /** The piece to open when the list changes length next (the one just added). */
  private openNext: number | null = null;
  /**
   * The pieces open in compact mode, by index. A change in the number of pieces keeps open only those without a name
   * (and opens one just added); typing a name leaves a piece open, so its name field stays where the user is typing.
   */
  protected readonly expanded = linkedSignal<number, ReadonlySet<number>>({
    source: this.count,
    computation: () => {
      const open = new Set(
        untracked(this.gear)
          .map((g, i) => (g.name.trim() ? -1 : i))
          .filter((i) => i >= 0),
      );
      if (this.openNext !== null) {
        open.add(this.openNext);
      }
      this.openNext = null;
      return open;
    },
  });
  /** The pieces selected in compact mode, by index; a change in the number of pieces clears them. */
  protected readonly selected = linkedSignal<number, ReadonlySet<number>>({
    source: this.count,
    computation: () => new Set(),
  });
  /**
   * The selected pieces that the filter shows: the ones Delete removes. A piece ticked and then hidden by the filter
   * stays ticked for when it shows again, but is not deleted unseen.
   */
  protected readonly selectedShown = computed<ReadonlySet<number>>(() => {
    const gear = this.gear();
    return new Set([...this.selected()].filter((i) => gear[i] && this.shown(gear[i])));
  });
  protected readonly allShownSelected = computed(() => {
    const shown = this.gear()
      .map((g, i) => (this.shown(g) ? i : -1))
      .filter((i) => i >= 0);
    return shown.length > 0 && shown.every((i) => this.selected().has(i));
  });

  /** Whether the piece's editor shows: always outside compact mode, else while it is open. */
  protected isOpen(index: number): boolean {
    return !this.compact() || this.expanded().has(index);
  }

  /**
   * Closes the piece, or opens it instead of the other open pieces with a name (those without one stay open, as they
   * still need one).
   */
  protected toggle(index: number): void {
    this.expanded.update((open) => {
      if (open.has(index)) {
        const next = new Set(open);
        next.delete(index);
        return next;
      }
      const gear = this.gear();
      return new Set([...[...open].filter((i) => !gear[i]?.name.trim()), index]);
    });
  }

  /**
   * What a piece does in a line: a weapon's damage, its armor and changes, then a weapon's durability (on a sheet what
   * is left of it, e.g. 3/12), skill and type; on a sheet "off" when it is off.
   */
  protected summary(g: Gear): string {
    const parts = [describeGear(g, this.stats(), this.locations(), this.armor())];
    if (g.weapon && g.durabilityMax != null) {
      parts.push(
        this.showActive() && g.durability != null
          ? `${g.durability}/${g.durabilityMax}`
          : `${g.durabilityMax}`,
      );
    }
    if (g.weapon && g.skill?.trim()) {
      parts.push(g.skill.trim());
    }
    if (g.weapon && g.weaponType) {
      parts.push(weaponTypeLabel(g.weaponType));
    }
    if (this.showActive() && g.active === false) {
      parts.push('off');
    }
    return parts.filter((p) => p).join(' · ');
  }

  /**
   * Offers one piece as a file named after it, with {@code gear} or {@code weapons} by name as a campaign settings file
   * has them, so either Upload button takes it.
   */
  protected download(g: Gear): void {
    const [piece] = cleanGear([g], this.stats());
    downloadText(sheetFileName(piece.name), gearLibraryToYaml([piece], this.stats()));
  }

  protected select(index: number, on: boolean): void {
    this.selected.update((set) => {
      const next = new Set(set);
      if (on) {
        next.add(index);
      } else {
        next.delete(index);
      }
      return next;
    });
  }

  /** Selects the pieces the filter shows, or none. */
  protected selectAllShown(on: boolean): void {
    this.selected.set(
      on ? new Set(this.gear().flatMap((g, i) => (this.shown(g) ? [i] : []))) : new Set<number>(),
    );
  }

  /** Deletes the selected pieces the filter shows (see {@link selectedShown}). */
  protected removeSelected(): void {
    const selected = this.selectedShown();
    this.gear.update((list) => list.filter((_, i) => !selected.has(i)));
  }
  protected readonly noun = computed(() => (this.weapons() ? 'weapon' : 'gear'));
  protected readonly full = computed(() => (this.room() ?? MAX_GEAR - this.gear().length) <= 0);

  private readonly nameInputs = viewChildren<ElementRef<HTMLInputElement>>('name');

  protected readonly checkedOf = checkedOf;
  protected readonly valueOf = valueOf;

  /**
   * Takes a typed whole number within the limits, empty being 0; anything else is still being typed. That includes a
   * lone minus sign, for which a number field's value is empty too: storing 0 would write it over the minus.
   */
  protected setNumber(event: Event, set: (value: number) => void): void {
    const text = valueOf(event).trim();
    const value = Number(text);
    if (text && Number.isInteger(value) && Math.abs(value) <= MAX_GEAR_CHANGE) {
      set(value);
    } else if (!text && !(event.target as HTMLInputElement).validity.badInput) {
      set(0);
    }
  }

  /**
   * Takes a modifier typed or stepped to, never 0, as 0 modifies nothing: stepping onto 0 goes on to the other side of
   * it, and while 0 or nothing is typed the modifier stays what it was (see {@link showNumber}).
   */
  protected setModifier(event: Event, before: number, set: (value: number) => void): void {
    const value = numberOf(event);
    if (value !== 0) {
      if (Number.isInteger(value) && Math.abs(value) <= MAX_GEAR_CHANGE) {
        set(value);
      }
    } else if (isStep(event)) {
      set(before > 0 ? -1 : 1);
    }
  }

  /** Shows the number kept, in place of what was typed and not taken, when the field is left. */
  protected showNumber(event: Event, value: number): void {
    (event.target as HTMLInputElement).value = String(value);
  }

  protected edit(index: number, change: Partial<Gear>): void {
    this.gear.update((list) => list.map((g, i) => (i === index ? { ...g, ...change } : g)));
  }

  /** Takes a typed durability from 0 to the limit; empty is none. */
  protected setDurability(index: number, event: Event): void {
    const text = valueOf(event).trim();
    const value = Number(text);
    if (!text) {
      this.edit(index, { durabilityMax: null, durability: null });
    } else if (Number.isInteger(value) && value >= 0 && value <= MAX_DURABILITY) {
      const g = this.gear()[index];
      const left =
        g.durability == null || g.durabilityMax == null ? value : Math.min(g.durability, value);
      this.edit(index, { durabilityMax: value, durability: this.showActive() ? left : null });
    }
  }

  protected add(): void {
    this.openNext = this.gear().length;
    this.gear.update((list) => [
      ...list,
      {
        id: null,
        name: '',
        active: this.showActive() ? true : null,
        armor: [],
        stats: [],
        skills: [],
        ...(this.weapons()
          ? {
              weapon: true,
              damage: null,
              skill: null,
              durability: null,
              durabilityMax: null,
              weaponType: null,
            }
          : {}),
      },
    ]);
    setTimeout(() => this.nameInputs().at(-1)?.nativeElement.focus());
  }

  protected remove(index: number): void {
    this.gear.update((list) => list.filter((_, i) => i !== index));
  }

  protected hasLocation(number: number): boolean {
    return this.locations().some((l) => l.number === number);
  }

  protected whereName(a: GearArmor): string {
    if (a.location === null) {
      return this.locations().length ? 'every location' : 'Total HP';
    }
    return this.locations().find((l) => l.number === a.location)?.name ?? `location ${a.location}`;
  }

  protected locationOf(event: Event): number | null {
    const value = valueOf(event);
    return value ? Number(value) : null;
  }

  /** Where new armor points go: every location first, then the first hit location without any; undefined: none. */
  protected freeLocation(g: Gear): number | null | undefined {
    const places = [null, ...this.locations().map((l) => l.number!)];
    return places.find((p) => !g.armor.some((a) => a.location === p));
  }

  protected addArmor(index: number): void {
    const g = this.gear()[index];
    const location = this.freeLocation(g);
    if (location !== undefined) {
      this.edit(index, { armor: [...g.armor, { location, ap: 0 }] });
    }
  }

  protected editArmor(index: number, j: number, change: Partial<GearArmor>): void {
    const g = this.gear()[index];
    this.edit(index, { armor: g.armor.map((a, k) => (k === j ? { ...a, ...change } : a)) });
  }

  protected removeArmor(index: number, j: number): void {
    this.edit(index, { armor: this.gear()[index].armor.filter((_, k) => k !== j) });
  }

  protected addStat(index: number): void {
    const g = this.gear()[index];
    const unused =
      this.stats().find((s) => !g.stats.some((c) => c.statId === s.id)) ?? this.stats()[0];
    this.edit(index, { stats: [...g.stats, { statId: unused.id!, change: 1 }] });
  }

  protected editStat(index: number, j: number, change: Partial<Gear['stats'][number]>): void {
    const g = this.gear()[index];
    this.edit(index, { stats: g.stats.map((s, k) => (k === j ? { ...s, ...change } : s)) });
  }

  protected removeStat(index: number, j: number): void {
    this.edit(index, { stats: this.gear()[index].stats.filter((_, k) => k !== j) });
  }

  protected addSkill(index: number): void {
    const g = this.gear()[index];
    this.edit(index, { skills: [...g.skills, { name: '', change: 1 }] });
  }

  protected editSkill(index: number, j: number, change: Partial<Gear['skills'][number]>): void {
    const g = this.gear()[index];
    this.edit(index, { skills: g.skills.map((s, k) => (k === j ? { ...s, ...change } : s)) });
  }

  protected removeSkill(index: number, j: number): void {
    this.edit(index, { skills: this.gear()[index].skills.filter((_, k) => k !== j) });
  }
}
