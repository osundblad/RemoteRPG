import { Component, computed, inject } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { DEFAULT_TESTS, TestLevel, TestRules } from '../core/models';
import { TEST_PRESETS, testPresetOf } from '../core/test-presets';
import { valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { SaveBar } from '../ui/save-bar';
import { SaveRun } from '../ui/save-run';
import { CampaignDraft } from './campaign-draft';

/** As the server: how many levels, how long a level's name and a formula may be. */
export const MAX_TEST_LEVELS = 10;
export const MAX_LEVEL_NAME = 40;
export const MAX_TEST_FORMULA = 500;

/** What a level does to the roll's success, as its select offers it. */
type LevelOutcome = 'success' | 'failure' | 'mark';

const OUTCOMES: readonly { value: LevelOutcome; label: string }[] = [
  { value: 'success', label: 'Succeeds' },
  { value: 'failure', label: 'Fails' },
  { value: 'mark', label: 'Only marks it' },
];

/** What a saved draft sends: the formulas and levels trimmed. */
function cleaned(rules: TestRules): TestRules {
  return {
    ...rules,
    skillRoll: rules.skillRoll.trim(),
    skillTarget: rules.skillTarget.trim(),
    statRoll: rules.statRoll.trim(),
    statTarget: rules.statTarget.trim(),
    levels: rules.levels.map((l) => ({ ...l, name: l.name.trim(), when: l.when.trim() })),
  };
}

/**
 * GM: how the tests rolled from the sheets are rolled and judged. A click on a skill, a stat or a weapon on a sheet
 * rolls the skill's or stat's formula and compares it with its target (at most or at least it); the first level whose
 * condition holds names the result, and may make it a success or a failure. A preset of a game fills in every
 * setting, each of which can then be changed. Edited as a draft and saved for the whole campaign; the server checks
 * the formulas against the campaign's stats, attributes and derived values.
 */
@Component({
  selector: 'app-campaign-tests-editor',
  imports: [Icon, SaveBar],
  template: `
    @let rules = draft();
    <p class="hint">
      A click on a skill, a stat or a weapon on a sheet rolls it in the Dice log. A formula reads
      the value rolled as <code>$value</code> and the sheet as derived values do
      (<code>$DEX</code>); a level's condition also reads <code>$roll</code> (what the roll came
      to), <code>$dice</code> (its dice alone) and <code>$target</code>. Without a target, the roll
      says its total and only the levels judge it.
    </p>
    <div class="fields">
      <label for="tests-preset" class="preset-label">Preset</label>
      <div class="preset">
        <select
          id="tests-preset"
          title="Fills in every setting below as the game has it"
          (change)="applyPreset(valueOf($event))"
        >
          <option value="" [selected]="!preset()">Custom</option>
          @for (p of presets; track p.id) {
            <option [value]="p.id" [selected]="preset()?.id === p.id">{{ p.name }}</option>
          }
        </select>
        @if (preset()?.note; as note) {
          <span class="aside">{{ note }}</span>
        }
      </div>

      <label for="tests-skill-roll">Skill roll</label>
      <div class="pair">
        <input
          id="tests-skill-roll"
          type="text"
          class="formula"
          placeholder="d100"
          title="What is rolled for a skill"
          [maxLength]="maxFormula"
          [value]="rules.skillRoll"
          (input)="update({ skillRoll: valueOf($event) })"
        />
        <label for="tests-skill-target">against</label>
        <input
          id="tests-skill-target"
          type="text"
          class="formula"
          placeholder="No target"
          title="What a skill's roll is judged against; empty: nothing, the roll says its total"
          [maxLength]="maxFormula"
          [value]="rules.skillTarget"
          (input)="update({ skillTarget: valueOf($event) })"
        />
      </div>

      <label for="tests-stat-roll">Stat roll</label>
      <div class="pair">
        <input
          id="tests-stat-roll"
          type="text"
          class="formula"
          placeholder="d100"
          title="What is rolled for a stat"
          [maxLength]="maxFormula"
          [value]="rules.statRoll"
          (input)="update({ statRoll: valueOf($event) })"
        />
        <label for="tests-stat-target">against</label>
        <input
          id="tests-stat-target"
          type="text"
          class="formula"
          placeholder="No target"
          title="What a stat's roll is judged against; empty: nothing, the roll says its total"
          [maxLength]="maxFormula"
          [value]="rules.statTarget"
          (input)="update({ statTarget: valueOf($event) })"
        />
      </div>

      <label for="tests-compare">Succeeds</label>
      <select
        id="tests-compare"
        title="Whether a roll succeeds at or under its target (roll under), or at or over it (meet or beat)"
        (change)="update({ compare: valueOf($event) === 'AT_LEAST' ? 'AT_LEAST' : 'AT_MOST' })"
      >
        <option value="AT_MOST" [selected]="rules.compare === 'AT_MOST'">
          At most the target (roll under)
        </option>
        <option value="AT_LEAST" [selected]="rules.compare === 'AT_LEAST'">
          At least the target (meet or beat)
        </option>
      </select>
    </div>

    <h3>Levels</h3>
    <ul class="plain-list levels" aria-label="Levels">
      @for (level of rules.levels; track $index; let i = $index) {
        <li>
          <input
            type="text"
            class="name"
            aria-label="Level name"
            placeholder="Critical"
            [maxLength]="maxName"
            [value]="level.name"
            (input)="updateLevel(i, { name: valueOf($event) })"
          />
          <input
            type="text"
            class="formula"
            aria-label="Level condition"
            placeholder="$roll <= $target / 20"
            [maxLength]="maxFormula"
            [value]="level.when"
            (input)="updateLevel(i, { when: valueOf($event) })"
          />
          <select
            aria-label="Level outcome"
            title="Whether the roll succeeds or fails at this level, or the level only marks it (a natural 20)"
            (change)="updateLevel(i, { success: successOf(valueOf($event)) })"
          >
            @for (o of outcomes; track o.value) {
              <option [value]="o.value" [selected]="o.value === outcomeOf(level)">
                {{ o.label }}
              </option>
            }
          </select>
          <button
            type="button"
            class="trash"
            [attr.aria-label]="'Remove ' + (level.name || 'level')"
            title="Remove from the list"
            (click)="removeLevel(i)"
          >
            <app-icon name="trash" [size]="16" />
          </button>
        </li>
      } @empty {
        <li class="empty">No levels: a roll is a success or a failure.</li>
      }
    </ul>

    <app-save-bar
      [dirty]="dirty()"
      [run]="saveRun"
      [problem]="problem()"
      (revert)="revert()"
      (save)="save()"
    >
      <button
        type="button"
        title="The first level whose condition holds is the result"
        [disabled]="rules.levels.length >= maxLevels"
        (click)="addLevel()"
      >
        Add level
      </button>
    </app-save-bar>
  `,
  styles: `
    .hint {
      margin: 0 0 var(--space-sm);
    }
    .fields {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      align-items: center;
      gap: var(--space-sm) var(--space-md);
      margin-bottom: var(--space-md);
    }
    .fields > select {
      justify-self: start;
      max-width: 100%;
    }
    .preset {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--space-xs);
    }
    .preset-label {
      align-self: start;
      padding-top: var(--space-sm);
    }
    .pair {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-xs) var(--space-sm);
    }
    .pair .formula {
      flex: 1 1 10rem;
    }
    h3 {
      margin: 0 0 var(--space-sm);
      font-size: var(--text-md);
    }
    .levels {
      margin: 0 0 var(--space-md);
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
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
      flex: 0 1 9rem;
      min-width: 0;
    }
    .formula {
      flex: 2;
      min-width: 0;
      font-family: var(--font-mono);
    }
    .aside {
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
})
export class CampaignTestsEditor {
  private readonly board = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);

  protected readonly presets = TEST_PRESETS;
  protected readonly outcomes = OUTCOMES;
  protected readonly maxFormula = MAX_TEST_FORMULA;
  protected readonly maxName = MAX_LEVEL_NAME;
  protected readonly maxLevels = MAX_TEST_LEVELS;

  /** The rules as saved and as edited. */
  private readonly tests = new CampaignDraft<TestRules>(
    () => this.board.board()?.settings.tests ?? DEFAULT_TESTS,
  );
  /** What is being edited; starts again from the saved rules whenever those change. */
  protected readonly draft = this.tests.draft;
  protected readonly dirty = this.tests.dirty;
  protected readonly saveRun = new SaveRun();

  /** The preset the rules being edited are, or null (Custom). */
  protected readonly preset = computed(() => testPresetOf(cleaned(this.draft())));

  /** Why the draft cannot be saved, or null. */
  protected readonly problem = computed(() => {
    const rules = this.draft();
    if (!rules.skillRoll.trim() || !rules.statRoll.trim()) {
      return 'Give what is rolled for a skill and for a stat.';
    }
    if (rules.levels.some((l) => !l.name.trim())) {
      return 'Give every level a name.';
    }
    const unnamed = rules.levels.find((l) => !l.when.trim());
    if (unnamed) {
      return `Give the level ${unnamed.name.trim()} its condition.`;
    }
    const names = rules.levels.map((l) => l.name.trim().toLowerCase());
    if (new Set(names).size < names.length) {
      return 'Two levels have the same name.';
    }
    return null;
  });

  protected update(change: Partial<TestRules>): void {
    this.draft.update((rules) => ({ ...rules, ...change }));
    this.saveRun.error.set(null);
  }

  protected updateLevel(index: number, change: Partial<TestLevel>): void {
    this.update({
      levels: this.draft().levels.map((l, i) => (i === index ? { ...l, ...change } : l)),
    });
  }

  protected addLevel(): void {
    this.update({ levels: [...this.draft().levels, { name: '', when: '', success: true }] });
  }

  protected removeLevel(index: number): void {
    this.update({ levels: this.draft().levels.filter((_, i) => i !== index) });
  }

  protected outcomeOf(level: TestLevel): LevelOutcome {
    return level.success === null ? 'mark' : level.success ? 'success' : 'failure';
  }

  protected successOf(outcome: string): boolean | null {
    return outcome === 'mark' ? null : outcome === 'success';
  }

  /** Fills in every setting as the preset has them; Custom (empty) leaves them as they are. */
  protected applyPreset(id: string): void {
    const preset = TEST_PRESETS.find((p) => p.id === id);
    if (preset) {
      this.update(structuredClone(preset.rules));
    }
  }

  protected revert(): void {
    this.tests.revert();
    this.saveRun.error.set(null);
  }

  protected async save(): Promise<void> {
    await this.saveRun.run(
      () => this.campaignCommands.saveTests(cleaned(this.draft())),
      'Could not save the tests.',
    );
  }

  protected readonly valueOf = valueOf;
}
