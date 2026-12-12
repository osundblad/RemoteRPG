import { Component, computed, ElementRef, inject, viewChildren } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { DERIVED_SECTIONS, DerivedSection, DerivedValue } from '../core/models';
import { Icon } from '../ui/icon';
import { SaveBar } from '../ui/save-bar';
import { CampaignListDraft } from './campaign-draft';
import { MAX_STAT_NAME } from './campaign-stats-editor';
import { SaveRun } from '../ui/save-run';
import { valueOf } from '../ui/dom-events';

/** The server takes at most this many derived values. */
export const MAX_DERIVED_VALUES = 20;

const SECTION_LABELS: Record<DerivedSection, string> = {
  stats: 'Stats',
  skills: 'Skills',
  hp: 'Hit points',
  gear: 'Gear',
  weapons: 'Weapons',
  none: 'None (not shown)',
};

/**
 * GM: the values every sheet shows worked out from its stats, which may roll the tables of the campaign's table
 * projects. Edited as a draft and saved for the whole campaign, apart from the stats.
 */
@Component({
  selector: 'app-campaign-derived-values-editor',
  imports: [SaveBar, Icon],
  template: `
    <p class="hint">
      Shown on every sheet, at the end of a section (with None only where a text says
      <code>{{ reference }}</code> or the sheet layout places it), worked out from the sheet's stats
      as they are now (with temporary changes and gear): <code>{{ example }}</code>. Read stats as
      <code>$ABBR</code> and attributes by their key; <code>cond ? a : b</code> chooses, and
      <code>$[table value=$STY+$STO]</code> rolls a table of the campaign's table projects (under
      Table projects) as forms do (a range table: a sheet's values roll no dice).
    </p>
    <ul class="plain-list derived">
      @for (value of derivedDraft(); track $index; let i = $index) {
        <li>
          <input
            #derivedName
            type="text"
            class="name"
            aria-label="Derived value name"
            placeholder="Name"
            [maxLength]="maxName"
            [value]="value.name"
            (input)="updateDerived(i, { name: valueOf($event) })"
          />
          <select
            aria-label="Derived value section"
            title="The sheet section it is shown at the end of"
            (change)="updateDerived(i, { section: sectionOf($event) })"
          >
            @for (section of sections; track section) {
              <option [value]="section" [selected]="section === value.section">
                {{ sectionLabels[section] }}
              </option>
            }
          </select>
          <input
            type="text"
            class="formula"
            aria-label="Derived value formula"
            placeholder="$STR + $SIZ > 25 ? '+1D6' : ''"
            [value]="value.formula"
            (input)="updateDerived(i, { formula: valueOf($event) })"
          />
          <button
            type="button"
            class="trash"
            [attr.aria-label]="'Remove ' + (value.name || 'derived value')"
            title="Remove from the list"
            (click)="removeDerived(i)"
          >
            <app-icon name="trash" [size]="16" />
          </button>
        </li>
      } @empty {
        <li class="empty">No derived values.</li>
      }
    </ul>

    <app-save-bar
      [dirty]="dirty()"
      [run]="saveRun"
      [problem]="problem()"
      (revert)="revert()"
      (save)="save()"
    >
      <button type="button" [disabled]="derivedDraft().length >= maxDerived" (click)="addDerived()">
        Add derived value
      </button>
    </app-save-bar>
  `,
  styles: `
    .hint {
      margin: 0 0 var(--space-sm);
    }
    .derived {
      margin: 0 0 var(--space-md);
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .derived .name {
      flex: 0 1 10rem;
    }
    .formula {
      flex: 2;
      min-width: 0;
      font-family: var(--font-mono);
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    li.empty {
      color: var(--muted);
    }
    .name {
      flex: 1;
      min-width: 0;
    }
  `,
})
export class CampaignDerivedValuesEditor {
  private readonly board = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);

  protected readonly maxName = MAX_STAT_NAME;
  protected readonly maxDerived = MAX_DERIVED_VALUES;
  protected readonly sections = DERIVED_SECTIONS;
  protected readonly sectionLabels = SECTION_LABELS;
  protected readonly reference = '{name}';
  protected readonly example = "Skadebonus: $STY + $STO > 25 ? '+T6' : ''";

  /** The derived values as saved and as edited. */
  private readonly derived = new CampaignListDraft<DerivedValue>(
    () => this.board.board()?.derivedValues ?? [],
  );
  /** The derived values being edited; starts again from the saved ones whenever they change. */
  protected readonly derivedDraft = this.derived.draft;
  private readonly derivedNameInputs = viewChildren<ElementRef<HTMLInputElement>>('derivedName');
  protected readonly saveRun = new SaveRun();

  protected readonly dirty = this.derived.dirty;

  /** Why the draft cannot be saved, or null. */
  protected readonly problem = computed(() => {
    const derivedNames = new Set<string>();
    for (const value of this.derivedDraft()) {
      const name = value.name.trim();
      if (!name) {
        return 'Every derived value needs a name.';
      }
      if (derivedNames.has(name.toLowerCase())) {
        return `There are two derived values called ${name}.`;
      }
      if (!value.formula.trim()) {
        return `${name} needs a formula.`;
      }
      derivedNames.add(name.toLowerCase());
    }
    return null;
  });

  protected updateDerived(index: number, change: Partial<DerivedValue>): void {
    this.derived.update(index, change);
    this.saveRun.error.set(null);
  }

  protected removeDerived(index: number): void {
    this.derived.remove(index);
  }

  protected addDerived(): void {
    this.derived.addAndFocus({ name: '', section: 'weapons', formula: '' }, this.derivedNameInputs);
  }

  protected sectionOf(event: Event): DerivedSection {
    return valueOf(event) as DerivedSection;
  }

  protected revert(): void {
    this.derived.revert();
    this.saveRun.error.set(null);
  }

  /**
   * Saves the derived values with the campaign's table projects as saved (the same list, so projects being chosen under
   * Table projects stay as they are); the campaign's stats stay as they are saved.
   */
  protected async save(): Promise<void> {
    await this.saveRun.run(
      () =>
        this.campaignCommands.saveCampaignStats(
          [...(this.board.board()?.stats ?? [])],
          undefined,
          this.derivedDraft().map((d) => ({
            name: d.name.trim(),
            section: d.section,
            formula: d.formula.trim(),
          })),
          (this.board.board()?.tablesProjectIds ?? []) as string[],
        ),
      'Could not save the derived values.',
    );
  }

  protected readonly valueOf = valueOf;
}
