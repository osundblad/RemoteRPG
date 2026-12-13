import { Component, computed, ElementRef, inject, viewChildren } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import {
  DEFAULT_RESTS,
  MAX_RESOURCE_FORMULA,
  MAX_RESOURCE_NAME,
  MAX_RESOURCES,
  MAX_REST_NAME,
  MAX_RESTS,
  MOST_OF_A_RESOURCE,
  Resource,
  Rest,
} from '../core/models';
import { Icon } from '../ui/icon';
import { SaveBar } from '../ui/save-bar';
import { SaveRun } from '../ui/save-run';
import { checkedOf, valueOf } from '../ui/dom-events';
import { ReorderHandle, ReorderRow, RowReorder } from '../ui/row-reorder';
import { CampaignListDraft } from './campaign-draft';

/** What a resource's maximum is: a number, a formula, each character's own, or none (a counter). */
export type MaxKind = 'NUMBER' | 'FORMULA' | 'OWN' | 'NONE';

/** The choices of the maximum, in the order the select shows them. */
export const MAX_KINDS: readonly { value: MaxKind; label: string }[] = [
  { value: 'NUMBER', label: 'A number' },
  { value: 'FORMULA', label: 'A formula' },
  { value: 'OWN', label: "Each character's own" },
  { value: 'NONE', label: 'No maximum' },
];

/**
 * A resource as the editor holds it: its maximum as typed, and its rest by its place in the rests being edited, so
 * renaming a rest keeps the resources it brings back (null: nothing brings it back).
 */
export interface ResourceRow {
  id: string | null;
  name: string;
  kind: MaxKind;
  max: string;
  formula: string;
  pcsOnly: boolean;
  rest: number | null;
  restEmpties: boolean;
  everyone: boolean;
}

/** The editor's row of a saved resource, with its rest found by name among the rests. */
export function rowOf(resource: Resource, rests: readonly Rest[]): ResourceRow {
  const kind: MaxKind = resource.ownMax
    ? 'OWN'
    : resource.formula
      ? 'FORMULA'
      : resource.max !== null && resource.max !== undefined
        ? 'NUMBER'
        : 'NONE';
  const rest = resource.rest
    ? rests.findIndex((r) => r.name.toLowerCase() === resource.rest?.toLowerCase())
    : -1;
  return {
    id: resource.id,
    name: resource.name,
    kind,
    max: kind === 'NUMBER' ? String(resource.max) : '',
    formula: resource.formula ?? '',
    pcsOnly: !!resource.pcsOnly,
    rest: rest === -1 ? null : rest,
    restEmpties: !!resource.restEmpties,
    everyone: !!resource.everyone,
  };
}

/** The resource a row saves as, its rest by the name the rests give it. */
export function resourceOf(row: ResourceRow, rests: readonly Rest[]): Resource {
  return {
    id: row.id,
    name: row.name.trim(),
    max: row.kind === 'NUMBER' ? Number(row.max.trim()) : null,
    formula: row.kind === 'FORMULA' ? row.formula.trim() : null,
    ownMax: row.kind === 'OWN',
    pcsOnly: row.pcsOnly,
    rest: row.rest === null ? null : (rests[row.rest]?.name.trim() ?? null),
    restEmpties: row.restEmpties,
    everyone: row.everyone,
  };
}

/** Why a resource cannot be saved, or null: the server checks the same, and also what a formula reads. */
function problemOf(row: ResourceRow): string | null {
  const name = row.name.trim();
  if (row.kind === 'NUMBER') {
    const max = row.max.trim();
    if (!/^\d+$/.test(max) || Number(max) > MOST_OF_A_RESOURCE) {
      return `${name}: the maximum is a number from 0 to ${MOST_OF_A_RESOURCE}.`;
    }
  }
  if (row.kind === 'FORMULA') {
    const formula = row.formula.trim();
    if (!formula) {
      return `${name}: write the formula of the maximum, e.g. $POW.`;
    }
    if (formula.includes('$[')) {
      return `${name}: a maximum cannot roll on tables.`;
    }
  }
  return null;
}

/** What the folded options of a resource say, so they show while folded: who has it, what brings it back. */
export function optionsSummary(row: ResourceRow, rests: readonly Rest[]): string {
  const rest = row.rest === null ? null : rests[row.rest]?.name.trim();
  return [
    row.pcsOnly ? 'PCs only' : 'PCs and NPCs',
    rest ? `${row.restEmpties ? 'emptied' : 'back'} on ${rest}` : 'nothing brings it back',
    ...(row.everyone ? ['everyone sees it'] : []),
  ].join(' · ');
}

/**
 * GM: the campaign's resources, what sheets spend and get back (magic points, spell slots, arrows, Bennies), and its
 * rests, which bring them back. Each resource shows its name and maximum; who has it, its rest and whether everyone
 * sees it are folded under it. Both are edited as one draft and saved together.
 */
@Component({
  selector: 'app-campaign-resources-editor',
  imports: [SaveBar, Icon, ReorderRow, ReorderHandle],
  template: `
    <p class="hint">
      What sheets spend and get back: magic points, spell slots, arrows, luck, or Bennies the GM
      hands out. A maximum is a number, a formula reading the sheet's stats and attributes
      (<code>$POW</code>), each character's own (a sheet without one doesn't have it), or none, for
      a counter such as arrows. A new resource starts full.
    </p>
    <ul class="plain-list resources">
      @for (resource of draft(); track $index; let i = $index) {
        <li [appReorderRow]="reorder" [reorderIndex]="i" [reorderCount]="draft().length">
          <div class="line">
            <app-reorder-handle [label]="'Move ' + (resource.name.trim() || 'resource')" />
            <input
              #resourceName
              type="text"
              class="name"
              aria-label="Resource name"
              placeholder="Name, e.g. Magic points"
              [maxLength]="maxName"
              [value]="resource.name"
              (input)="update(i, { name: valueOf($event) })"
            />
            <select
              class="kind"
              [attr.aria-label]="'Maximum of ' + (resource.name.trim() || 'the new resource')"
              (change)="update(i, { kind: kindOf($event) })"
            >
              @for (kind of kinds; track kind.value) {
                <option [value]="kind.value" [selected]="kind.value === resource.kind">
                  {{ kind.label }}
                </option>
              }
            </select>
            @switch (resource.kind) {
              @case ('NUMBER') {
                <input
                  type="text"
                  inputmode="numeric"
                  class="max"
                  [attr.aria-label]="
                    'Maximum number of ' + (resource.name.trim() || 'the new resource')
                  "
                  placeholder="3"
                  maxlength="3"
                  [value]="resource.max"
                  (input)="update(i, { max: valueOf($event) })"
                />
              }
              @case ('FORMULA') {
                <input
                  type="text"
                  class="formula"
                  [attr.aria-label]="
                    'Maximum formula of ' + (resource.name.trim() || 'the new resource')
                  "
                  placeholder="$POW"
                  [maxLength]="maxFormula"
                  [value]="resource.formula"
                  (input)="update(i, { formula: valueOf($event) })"
                />
              }
              @default {
                <span class="max"></span>
              }
            }
            <button
              type="button"
              class="trash"
              [attr.aria-label]="'Remove ' + (resource.name.trim() || 'resource')"
              title="Remove the resource; what the sheets have of it goes"
              (click)="remove(i)"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          </div>
          <details class="options">
            <summary>{{ summaryOf(resource) }}</summary>
            <div class="option-grid">
              <label>
                For
                <select (change)="update(i, { pcsOnly: valueOf($event) === 'PCS' })">
                  <option value="ALL" [selected]="!resource.pcsOnly">PCs and NPCs</option>
                  <option value="PCS" [selected]="resource.pcsOnly">PCs only</option>
                </select>
              </label>
              <label>
                Comes back on
                <select (change)="update(i, { rest: restOf($event) })">
                  <option value="" [selected]="resource.rest === null">
                    Nothing (by hand only)
                  </option>
                  @for (rest of rests(); track $index; let r = $index) {
                    <option [value]="r" [selected]="resource.rest === r">
                      {{ rest.name.trim() || 'Rest ' + (r + 1) }}
                    </option>
                  }
                </select>
              </label>
              <label class="check">
                <input
                  type="checkbox"
                  [checked]="resource.restEmpties"
                  (change)="update(i, { restEmpties: checkedOf($event) })"
                />
                Counts up: starts at 0 and the rest empties it, like failed death saves
              </label>
              <label class="check">
                <input
                  type="checkbox"
                  [checked]="resource.everyone"
                  (change)="update(i, { everyone: checkedOf($event) })"
                />
                Everyone sees it: every PC's count shows to all, and its changes go in the Dice log
              </label>
            </div>
          </details>
        </li>
      } @empty {
        <li class="empty">No resources.</li>
      }
    </ul>

    <h5 class="rests-heading">Rests</h5>
    <p class="hint">
      The GM gives a rest to the PCs on the shown map from the turn bar. A rest also brings back
      what the rests above it bring back, so put the shortest first.
    </p>
    <ul class="plain-list rests">
      @for (rest of rests(); track $index; let r = $index) {
        <li>
          <input
            #restName
            type="text"
            class="name"
            aria-label="Rest name"
            placeholder="Name, e.g. Short rest"
            [maxLength]="maxRestName"
            [value]="rest.name"
            (input)="updateRest(r, { name: valueOf($event) })"
          />
          <label class="check">
            <input
              type="checkbox"
              [checked]="rest.heals"
              (change)="updateRest(r, { heals: checkedOf($event) })"
            />
            Also heals fully
          </label>
          <button
            type="button"
            class="trash"
            [attr.aria-label]="'Remove ' + (rest.name.trim() || 'rest')"
            title="Remove the rest; what it brought back comes back on nothing"
            [disabled]="rests().length === 1"
            (click)="removeRest(r)"
          >
            <app-icon name="trash" [size]="16" />
          </button>
        </li>
      }
    </ul>
    <button
      type="button"
      class="add-rest"
      [disabled]="rests().length >= maxRests"
      (click)="addRest()"
    >
      Add rest
    </button>

    <app-save-bar
      [dirty]="dirty()"
      [run]="saveRun"
      [problem]="problem()"
      (revert)="revert()"
      (save)="save()"
    >
      <button type="button" [disabled]="draft().length >= maxResources" (click)="add()">
        Add resource
      </button>
    </app-save-bar>
  `,
  styles: `
    .hint {
      margin: 0 0 var(--space-sm);
    }
    .resources,
    .rests {
      margin: 0 0 var(--space-md);
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    /* The same columns on every line, whichever maximum it has: the names line up and the choice is never cut. */
    .line {
      display: grid;
      grid-template-columns: auto minmax(6rem, 1fr) 12.5rem 9rem auto;
      align-items: center;
      gap: var(--space-sm);
    }
    .rests li {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .name {
      flex: 1;
      min-width: 0;
    }
    .kind,
    .formula {
      width: 100%;
      min-width: 0;
    }
    .max {
      width: 4rem;
    }
    .formula {
      font-family: var(--font-mono);
    }
    .options {
      margin: var(--space-xs) 0 0 calc(16px + var(--space-sm) * 2);
    }
    .options summary {
      color: var(--muted);
      font-size: var(--text-sm);
      cursor: pointer;
    }
    .option-grid {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      padding: var(--space-xs) 0;
    }
    .option-grid label:not(.check) {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .check {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .rests-heading {
      margin: var(--space-md) 0 var(--space-xs);
    }
    .add-rest {
      margin-bottom: var(--space-md);
    }
    li.empty {
      color: var(--muted);
    }
  `,
})
export class CampaignResourcesEditor {
  private readonly board = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);

  protected readonly kinds = MAX_KINDS;
  protected readonly maxName = MAX_RESOURCE_NAME;
  protected readonly maxFormula = MAX_RESOURCE_FORMULA;
  protected readonly maxResources = MAX_RESOURCES;
  protected readonly maxRests = MAX_RESTS;
  protected readonly maxRestName = MAX_REST_NAME;

  private readonly savedRests = computed(() => {
    const rests = this.board.board()?.rests;
    return rests?.length ? rests : DEFAULT_RESTS;
  });

  /** The rests as saved and as edited. */
  private readonly restDraft = new CampaignListDraft<Rest>(() => [...this.savedRests()]);
  protected readonly rests = this.restDraft.draft;

  /** The resources as saved and as edited, each with its rest by its place among the saved rests. */
  private readonly resourceDraft = new CampaignListDraft<ResourceRow>(() =>
    (this.board.board()?.resources ?? []).map((r) => rowOf(r, this.savedRests())),
  );
  protected readonly draft = this.resourceDraft.draft;

  protected readonly dirty = computed(() => this.resourceDraft.dirty() || this.restDraft.dirty());
  protected readonly saveRun = new SaveRun();
  private readonly nameInputs = viewChildren<ElementRef<HTMLInputElement>>('resourceName');
  private readonly restInputs = viewChildren<ElementRef<HTMLInputElement>>('restName');

  /** Why the draft cannot be saved, or null; the server checks the same, and what a formula reads. */
  protected readonly problem = computed(() => {
    const restNames = new Set<string>();
    for (const rest of this.rests()) {
      const name = rest.name.trim();
      if (!name) {
        return 'Every rest needs a name.';
      }
      if (restNames.has(name.toLowerCase())) {
        return `There are two rests called ${name}.`;
      }
      restNames.add(name.toLowerCase());
    }
    const names = new Set<string>();
    for (const row of this.draft()) {
      const name = row.name.trim();
      if (!name) {
        return 'Every resource needs a name.';
      }
      if (names.has(name.toLowerCase())) {
        return `There are two resources called ${name}.`;
      }
      names.add(name.toLowerCase());
      const problem = problemOf(row);
      if (problem) {
        return problem;
      }
    }
    return null;
  });

  protected summaryOf(row: ResourceRow): string {
    return optionsSummary(row, this.rests());
  }

  protected update(index: number, change: Partial<ResourceRow>): void {
    this.resourceDraft.update(index, change);
    this.saveRun.error.set(null);
  }

  protected remove(index: number): void {
    this.resourceDraft.remove(index);
  }

  protected add(): void {
    this.resourceDraft.addAndFocus(
      {
        id: null,
        name: '',
        kind: 'NUMBER',
        max: '',
        formula: '',
        pcsOnly: false,
        rest: this.rests().length - 1,
        restEmpties: false,
        everyone: false,
      },
      this.nameInputs,
    );
  }

  protected readonly reorder = new RowReorder('application/x-rrpg-campaign-resource', (from, to) =>
    this.resourceDraft.move(from, to),
  );

  protected updateRest(index: number, change: Partial<Rest>): void {
    this.restDraft.update(index, change);
    this.saveRun.error.set(null);
  }

  /** Takes a rest away: what it brought back comes back on nothing, and the later rests move up a place. */
  protected removeRest(index: number): void {
    this.restDraft.remove(index);
    this.draft.update((rows) =>
      rows.map((row) =>
        row.rest === null || row.rest < index
          ? row
          : { ...row, rest: row.rest === index ? null : row.rest - 1 },
      ),
    );
  }

  protected addRest(): void {
    this.restDraft.addAndFocus({ name: '', heals: false }, this.restInputs);
  }

  protected kindOf(event: Event): MaxKind {
    const value = valueOf(event);
    return MAX_KINDS.find((k) => k.value === value)?.value ?? 'NONE';
  }

  protected restOf(event: Event): number | null {
    const value = valueOf(event);
    return value === '' ? null : Number(value);
  }

  protected revert(): void {
    this.resourceDraft.revert();
    this.restDraft.revert();
    this.saveRun.error.set(null);
  }

  protected async save(): Promise<void> {
    const rests = this.rests().map((r) => ({ name: r.name.trim(), heals: r.heals }));
    const resources = this.draft().map((row) => resourceOf(row, rests));
    await this.saveRun.run(
      () => this.campaignCommands.saveResources(resources, rests),
      'Could not save the resources.',
    );
  }

  protected readonly valueOf = valueOf;
  protected readonly checkedOf = checkedOf;
}
