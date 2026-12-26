import { CHOICE_HINT, RollChoiceAsked } from '../../difficulty-ring';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, output, signal, TemplateRef } from '@angular/core';
import { weaponTypeLabel } from '../../../core/gear';
import { Gear, StatModifierStyle, WeaponType } from '../../../core/models';
import { ClickOnce } from '../../../ui/click-once';
import { Icon } from '../../../ui/icon';
import { weaponIcon } from '../../../ui/icons';
import { Stepper } from '../../../ui/stepper';
import { GEAR_LIST_STYLES } from './sheet-styles';
import { checkedOf } from '../../../ui/dom-events';

/** A weapon with the row of the sheet's skill it is used with (null: none, or the sheet has no such skill). */
export interface WeaponRow<Skill = unknown> {
  gear: Gear;
  skill: (Skill & { name: string }) | null;
}

/**
 * The sheet's weapons: equipped or not, an icon of their type (melee, thrown or ranged; a blank of its width for one
 * without a type when others have one), the skill they are used with (shown by {@code skillValue}, given the skill's
 * row), what they do, and durability on a second line folded away, to step down and up (from 0 to its max) unless
 * read only.
 */
@Component({
  selector: 'app-sheet-weapon-list',
  imports: [ClickOnce, Icon, NgTemplateOutlet, Stepper],
  template: `
    <ul class="plain-list gear-list weapon-list">
      @for (w of rows(); track w.gear.id) {
        @let g = w.gear;
        @let open = unfolded().has(g.id!);
        <li [class.off]="!g.active">
          <label [title]="g.active ? 'Equipped' : 'Not equipped'">
            <input
              type="checkbox"
              [checked]="g.active"
              [disabled]="readOnly()"
              (change)="activeChange.emit({ id: g.id!, active: checkedOf($event) })"
            />
            @if (g.weaponType) {
              @let type = typeLabel(g.weaponType);
              <span class="weapon-type" role="img" [title]="type" [attr.aria-label]="type">
                <app-icon [name]="weaponIcon(g.weaponType)" [size]="14" />
              </span>
            } @else if (anyTyped()) {
              <span class="weapon-type"></span>
            }
            @if (rolls() && w.skill && g.active) {
              <button
                type="button"
                class="roll"
                appClickOnce
                [title]="
                  'Attack with ' +
                  shown()(g.name) +
                  ': roll ' +
                  shown()(w.skill.name) +
                  (chooses() ? hint : '')
                "
                (click)="
                  $event.shiftKey
                    ? chose.emit({ name: w.skill.name, event: $event })
                    : rolled.emit({ kind: 'SKILL', name: w.skill.name })
                "
                (contextmenu)="chose.emit({ name: w.skill.name, event: $event })"
              >
                {{ shown()(g.name) }}
              </button>
            } @else {
              {{ shown()(g.name) }}
            }
          </label>
          @if (w.skill; as skill) {
            <span class="weapon-skill" [title]="shown()(skill.name)">
              <ng-container
                *ngTemplateOutlet="
                  skillValue();
                  context: { $implicit: skill, modifierStyle: modifierStyle() }
                "
              />
            </span>
          } @else if (g.skill) {
            <span class="weapon-skill" [title]="'The sheet has no skill ' + shown()(g.skill)">
              <span class="missing" [attr.aria-label]="'No skill ' + shown()(g.skill)">-</span>
            </span>
          } @else {
            <span></span>
          }
          @if (rolls() && g.active && g.damage) {
            <button
              type="button"
              class="roll effects"
              appClickOnce
              [title]="'Roll the damage of ' + shown()(g.name) + ': ' + shown()(g.damage)"
              (click)="rolled.emit({ kind: 'DAMAGE', name: g.id! })"
            >
              {{ describe()(g) }}
            </button>
          } @else {
            <span class="effects">{{ describe()(g) }}</span>
          }
          @if (g.durabilityMax == null) {
            <span></span>
          } @else {
            <button
              type="button"
              class="fold-arrow"
              [class.open]="open"
              [attr.aria-expanded]="open"
              [attr.aria-label]="(open ? 'Show less of ' : 'Show more of ') + shown()(g.name)"
              [title]="open ? 'Hide the durability' : 'Show the durability'"
              (click)="toggle(g.id!)"
            >
              <app-icon name="chevron-down" [size]="14" />
            </button>
          }
          @if (g.durabilityMax != null && open) {
            <div class="more">
              <span class="more-label">Durability</span>
              @let durability = g.durability ?? 0;
              @if (readOnly()) {
                <span class="durability">
                  <ng-container *ngTemplateOutlet="durabilityValue" />
                </span>
              } @else {
                <app-stepper
                  class="durability"
                  [value]="durability"
                  [max]="g.durabilityMax"
                  [less]="'Lower the durability of ' + shown()(g.name)"
                  [more]="'Raise the durability of ' + shown()(g.name)"
                  (valueChange)="durabilityChange.emit({ weapon: g, durability: $event })"
                >
                  <ng-container *ngTemplateOutlet="durabilityValue" />
                </app-stepper>
              }
              <ng-template #durabilityValue>
                <span class="value" title="Durability left / max" [class.broken]="durability <= 0"
                  >{{ durability }}/{{ g.durabilityMax }}</span
                >
              </ng-template>
            </div>
          }
        </li>
      }
    </ul>
  `,
  styles: [
    GEAR_LIST_STYLES,
    `
      .weapon-list {
        display: grid;
        grid-template-columns: auto auto 1fr auto;
        column-gap: var(--space-md);
      }
      .weapon-list li {
        display: grid;
        grid-column: 1 / -1;
        grid-template-columns: subgrid;
      }
      .weapon-type {
        display: inline-flex;
        flex: none;
        width: 14px;
        color: var(--muted);
      }
      .weapon-skill {
        display: inline-flex;
        align-items: center;
        gap: var(--space-xs);
      }
      .weapon-skill .missing {
        color: var(--muted);
      }
      .fold-arrow {
        display: inline-flex;
        align-self: center;
        margin-left: auto;
        padding: var(--space-2xs);
        border: none;
        background: none;
        color: var(--muted);
        cursor: pointer;
        transition: transform 0.15s;
      }
      .fold-arrow.open {
        transform: rotate(180deg);
      }
      .more {
        grid-column: 1 / -1;
        display: flex;
        align-items: center;
        gap: var(--space-sm);
        padding-left: var(--space-xl);
        font-size: var(--text-sm);
      }
      .more-label {
        color: var(--muted);
      }
      .durability .value {
        color: var(--text);
        font-size: var(--text-sm);
        font-variant-numeric: tabular-nums;
      }
      .durability .broken {
        color: var(--error);
      }
    `,
  ],
})
export class SheetWeaponList {
  readonly rows = input.required<readonly WeaponRow[]>();
  readonly readOnly = input(false);
  /** What a weapon does, e.g. "1D8". */
  readonly describe = input.required<(gear: Gear) => string>();
  /** Text as shown, with the sheet's derived values filled in for their {@code {name}} references. */
  readonly shown = input<(text: string | null | undefined) => string>((text) => text ?? '');
  /** Shows the value (and experience) of the skill a weapon is used with, given the skill's row. */
  readonly skillValue = input.required<TemplateRef<unknown>>();
  /** How the part shows changed values, given to {@code skillValue} as {@code modifierStyle}; null: as the campaign does. */
  readonly modifierStyle = input<StatModifierStyle | null>(null);
  readonly activeChange = output<{ id: string; active: boolean }>();
  readonly durabilityChange = output<{ weapon: Gear; durability: number }>();
  /**
   * Whether a click on a weapon that is on rolls: its name an attack with its skill, what it does its damage (not
   * where the sheet is only shown).
   */
  readonly rolls = input(false);
  /** A weapon was clicked to roll: its skill by name, or its damage by the id of its gear. */
  readonly rolled = output<{ kind: 'SKILL' | 'DAMAGE'; name: string }>();
  /** Whether the campaign offers a choice of how hard to roll, which the attacks' tooltips then mention. */
  readonly chooses = input(false);
  /** A weapon's name was right-clicked (or Shift+clicked) to choose how hard to attack: its skill by name. */
  readonly chose = output<RollChoiceAsked>();
  protected readonly hint = CHOICE_HINT;

  /** The weapons whose second line (durability) is unfolded, by id; folded by default. */
  protected readonly unfolded = signal<ReadonlySet<string>>(new Set());

  protected toggle(id: string): void {
    this.unfolded.update((ids) => {
      const next = new Set(ids);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  /** Some weapon has a type, so those without one leave its room, and the names line up. */
  protected readonly anyTyped = computed(() => this.rows().some((r) => r.gear.weaponType));
  protected readonly weaponIcon = weaponIcon;

  /** E.g. "Ranged weapon". */
  protected typeLabel(type: WeaponType): string {
    return `${weaponTypeLabel(type)} weapon`;
  }

  protected readonly checkedOf = checkedOf;
}
