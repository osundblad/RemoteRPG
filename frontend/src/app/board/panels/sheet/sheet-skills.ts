import { ClickOnce } from '../../../ui/click-once';
import { CHOICE_HINT, RollChoiceAsked } from '../../difficulty-ring';
import { NgTemplateOutlet } from '@angular/common';
import { Component, input, output, TemplateRef } from '@angular/core';
import { StatModifierStyle } from '../../../core/models';
import { ChangedValue } from './modified-value';

/**
 * A skill as the sheet shows it: {@code base} from the sheet and {@code value} with the gear that is on; {@code shown}
 * is its name with the sheet's derived values filled in, and {@code title} says what changes it (empty: nothing).
 */
export interface SkillRow extends ChangedValue {
  name: string;
  shown: string;
  title: string;
  experience?: number;
  heldExperience?: number | null;
}

/** The sheet's skills: each name, and its value (and experience) shown by {@code skillValue}, given the skill's row. */
@Component({
  selector: 'app-sheet-skills',
  imports: [ClickOnce, NgTemplateOutlet],
  template: `
    <ul class="plain-list skills" aria-label="Skills">
      @for (skill of rows(); track skill.name) {
        <li>
          @if (rolls()) {
            <button
              type="button"
              class="roll skill-name"
              appClickOnce
              [title]="'Roll ' + skill.shown + ' (' + skill.value + ')' + (chooses() ? hint : '')"
              (click)="
                $event.shiftKey
                  ? chose.emit({ name: skill.name, event: $event })
                  : rolled.emit(skill.name)
              "
              (contextmenu)="chose.emit({ name: skill.name, event: $event })"
            >
              {{ skill.shown }}
            </button>
          } @else {
            <span class="skill-name">{{ skill.shown }}</span>
          }
          <ng-container
            *ngTemplateOutlet="
              skillValue();
              context: { $implicit: skill, modifierStyle: modifierStyle() }
            "
          />
        </li>
      }
    </ul>
  `,
  styles: `
    /* The list is part of the section around it. */
    :host {
      display: contents;
    }
    /* A block of the sheet's layout may put the skills in columns. */
    .skills {
      display: grid;
      grid-template-columns: var(--block-columns, minmax(0, 1fr));
      gap: var(--space-2xs) var(--space-md);
      font-size: var(--text-sm);
    }
    .skills li {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .skill-name {
      flex: 1;
      min-width: 0;
    }
  `,
})
export class SheetSkills {
  readonly rows = input.required<readonly SkillRow[]>();
  /** Shows the value (and experience) of a skill, given its row. */
  readonly skillValue = input.required<TemplateRef<unknown>>();
  /** How the part shows changed values, given to {@code skillValue} as {@code modifierStyle}; null: as the campaign does. */
  readonly modifierStyle = input<StatModifierStyle | null>(null);
  /** Whether a click on a skill's name rolls a test of it (not where the sheet is only shown). */
  readonly rolls = input(false);
  /** A skill's name was clicked to roll it: its name. */
  readonly rolled = output<string>();
  /** Whether the campaign offers a choice of how hard to roll, which the tooltips then mention. */
  readonly chooses = input(false);
  /** A skill's name was right-clicked (or Shift+clicked) to choose how hard to roll it. */
  readonly chose = output<RollChoiceAsked>();
  protected readonly hint = CHOICE_HINT;
}
