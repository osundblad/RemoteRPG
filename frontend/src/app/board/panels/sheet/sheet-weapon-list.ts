import { NgTemplateOutlet } from '@angular/common';
import { Component, input, output, signal, TemplateRef } from '@angular/core';
import { Gear } from '../../../core/models';
import { Icon } from '../../../ui/icon';
import { GEAR_LIST_STYLES } from './sheet-styles';

/** A weapon with the row of the sheet's skill it is used with (null: none, or the sheet has no such skill). */
export interface WeaponRow<Skill = unknown> {
  gear: Gear;
  skill: (Skill & { name: string }) | null;
}

/**
 * The sheet's weapons: equipped or not, the skill they are used with (shown by {@code skillValue}, given the skill's
 * row), what they do, and durability on a second line folded away, to step down and up unless read only.
 */
@Component({
  selector: 'app-sheet-weapon-list',
  imports: [Icon, NgTemplateOutlet],
  template: `
    <ul class="gear-list weapon-list">
      @for (w of rows(); track w.gear.id) {
        @let g = w.gear;
        @let open = unfolded().has(g.id!);
        <li [class.off]="!g.active">
          <label [title]="g.active ? 'Equipped' : 'Not equipped'">
            <input
              type="checkbox"
              [checked]="g.active"
              [disabled]="readOnly()"
              (change)="activeChange.emit({ id: g.id!, active: checked($event) })"
            />
            {{ shown()(g.name) }}
          </label>
          @if (w.skill; as skill) {
            <span class="weapon-skill" [title]="shown()(skill.name)">
              <ng-container *ngTemplateOutlet="skillValue(); context: { $implicit: skill }" />
            </span>
          } @else if (g.skill) {
            <span class="weapon-skill" [title]="'The sheet has no skill ' + shown()(g.skill)">
              <span class="missing" [attr.aria-label]="'No skill ' + shown()(g.skill)">-</span>
            </span>
          } @else {
            <span></span>
          }
          <span class="effects">{{ describe()(g) }}</span>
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
              <span class="durability" title="Durability left / max">
                @if (!readOnly()) {
                  <button
                    type="button"
                    class="step"
                    [attr.aria-label]="'Lower the durability of ' + shown()(g.name)"
                    title="Lower the durability"
                    [disabled]="(g.durability ?? 0) <= 0"
                    (click)="
                      durabilityChange.emit({ weapon: g, durability: (g.durability ?? 0) - 1 })
                    "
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
                    [attr.aria-label]="'Raise the durability of ' + shown()(g.name)"
                    title="Raise the durability"
                    [disabled]="(g.durability ?? 0) >= g.durabilityMax"
                    (click)="
                      durabilityChange.emit({ weapon: g, durability: (g.durability ?? 0) + 1 })
                    "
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
      .durability {
        display: inline-flex;
        align-items: center;
        gap: var(--space-xs);
        font-size: var(--text-sm);
      }
      .durability .step {
        padding: 0 var(--space-xs);
        line-height: 1.2;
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
  readonly activeChange = output<{ id: string; active: boolean }>();
  readonly durabilityChange = output<{ weapon: Gear; durability: number }>();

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

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }
}
