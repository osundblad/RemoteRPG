import { Component, computed, inject } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { DEFAULT_TESTS, TestCheck, TestDifficulty, TestLevel, TestRules } from '../core/models';
import { TEST_PRESETS, testPresetOf } from '../core/test-presets';
import { valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { SaveBar } from '../ui/save-bar';
import { SaveRun } from '../ui/save-run';
import { CampaignDraft } from './campaign-draft';

/** As the server: how many levels and difficulties, how long a name and a formula may be. */
export const MAX_TEST_LEVELS = 10;
export const MAX_TEST_DIFFICULTIES = 10;
export const MAX_LEVEL_NAME = 40;
export const MAX_TEST_FORMULA = 500;

/** What a level does to the roll's success, as its select offers it. */
type LevelOutcome = 'success' | 'failure' | 'mark';

const OUTCOMES: readonly { value: LevelOutcome; label: string }[] = [
  { value: 'success', label: 'Succeeds' },
  { value: 'failure', label: 'Fails' },
  { value: 'mark', label: 'Only marks it' },
];

/** A check trimmed. */
function cleanedCheck(check: TestCheck): TestCheck {
  return { roll: check.roll.trim(), target: check.target.trim() };
}

/** What a saved draft sends: the formulas, levels and difficulties trimmed. */
function cleaned(rules: TestRules): TestRules {
  return {
    ...rules,
    skillRoll: rules.skillRoll.trim(),
    skillTarget: rules.skillTarget.trim(),
    statRoll: rules.statRoll.trim(),
    statTarget: rules.statTarget.trim(),
    levels: rules.levels.map((l) => ({
      ...l,
      name: l.name.trim(),
      when: l.when.trim(),
      ...(l.confirm ? { confirm: cleanedCheck(l.confirm) } : {}),
    })),
    difficulties: rules.difficulties.map((d) => ({
      ...d,
      name: d.name.trim(),
      target: d.target.trim(),
      ...(d.first ? { first: cleanedCheck(d.first) } : {}),
    })),
  };
}

/** Whether a check is missing its roll or its target. */
function unfinished(check: TestCheck | null | undefined): boolean {
  return !!check && (!check.roll.trim() || !check.target.trim());
}

/**
 * GM: how the tests rolled from the sheets are rolled and judged. A click on a skill, a stat or a weapon on a sheet
 * rolls the skill's or stat's formula and compares it with its target (at most or at least it); the first level whose
 * condition holds names the result, and may make it a success or a failure, unless a roll that confirms it does not.
 * Difficulties are chosen before a roll, on the sheet: each its own target, or a roll that must succeed first. A
 * preset of a game fills in every setting, each of which can then be changed. Edited as a draft and saved for the whole campaign; the server checks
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
      to), <code>$dice</code> (its dice alone) and <code>$target</code>. Every formula reads
      <code>$mod</code>, the modifier the roller chooses on the sheet, for the formulas to add where
      the game adds it. Without a target, the roll says its total and only the levels judge it.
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
          <div class="row">
            <input
              type="text"
              class="name"
              aria-label="Level name"
              placeholder="Critical"
              title="Shown with the roll; a level that succeeds or fails may have none"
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
              class="confirm-toggle"
              [class.active]="!!level.confirm"
              [attr.aria-pressed]="!!level.confirm"
              title="Confirm the level with a roll of its own: when that does not confirm it, the next levels are tried"
              (click)="toggleConfirm(i)"
            >
              Confirm
            </button>
            <button
              type="button"
              class="trash"
              [attr.aria-label]="'Remove ' + (level.name || 'level')"
              title="Remove from the list"
              (click)="removeLevel(i)"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          </div>
          @if (level.confirm; as confirm) {
            <div class="row check">
              <span>confirmed by</span>
              <input
                type="text"
                class="formula"
                aria-label="Confirmation roll"
                placeholder="1T20"
                [maxLength]="maxFormula"
                [value]="confirm.roll"
                (input)="updateLevel(i, { confirm: { ...confirm, roll: valueOf($event) } })"
              />
              <span>against</span>
              <input
                type="text"
                class="formula"
                aria-label="Confirmation target"
                placeholder="$value"
                [maxLength]="maxFormula"
                [value]="confirm.target"
                (input)="updateLevel(i, { confirm: { ...confirm, target: valueOf($event) } })"
              />
              <select
                aria-label="Confirmed when"
                title="Whether the confirmation confirms the level by succeeding (a perfect roll) or by failing (a fumble)"
                (change)="
                  updateLevel(i, {
                    confirmedBy: valueOf($event) === 'FAILURE' ? 'FAILURE' : 'SUCCESS',
                  })
                "
              >
                <option value="SUCCESS" [selected]="level.confirmedBy !== 'FAILURE'">
                  when it succeeds
                </option>
                <option value="FAILURE" [selected]="level.confirmedBy === 'FAILURE'">
                  when it fails
                </option>
              </select>
            </div>
          }
        </li>
      } @empty {
        <li class="empty">No levels: a roll is a success or a failure.</li>
      }
    </ul>

    <h3>Difficulties</h3>
    <ul class="plain-list levels" aria-label="Difficulties">
      @for (difficulty of rules.difficulties; track $index; let i = $index) {
        <li>
          <div class="row">
            <input
              type="text"
              class="name"
              aria-label="Difficulty name"
              [placeholder]="i === 0 ? 'Normal' : 'Hard'"
              [maxLength]="maxName"
              [value]="difficulty.name"
              (input)="updateDifficulty(i, { name: valueOf($event) })"
            />
            <input
              type="text"
              class="formula"
              aria-label="Difficulty target"
              placeholder="The test's own target"
              title="What the roll is judged against at this difficulty; $target is the test's own target"
              [maxLength]="maxFormula"
              [value]="difficulty.target"
              (input)="updateDifficulty(i, { target: valueOf($event) })"
            />
            <button
              type="button"
              class="confirm-toggle"
              [class.active]="!!difficulty.first"
              [attr.aria-pressed]="!!difficulty.first"
              title="A roll that must succeed first, or the test fails without being rolled"
              (click)="toggleFirst(i)"
            >
              Roll first
            </button>
            <button
              type="button"
              class="trash"
              [attr.aria-label]="'Remove ' + (difficulty.name || 'difficulty')"
              title="Remove from the list"
              (click)="removeDifficulty(i)"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          </div>
          @if (difficulty.first; as first) {
            <div class="row check">
              <span>first</span>
              <input
                type="text"
                class="formula"
                aria-label="First roll"
                placeholder="1T20"
                [maxLength]="maxFormula"
                [value]="first.roll"
                (input)="updateDifficulty(i, { first: { ...first, roll: valueOf($event) } })"
              />
              <span>against</span>
              <input
                type="text"
                class="formula"
                aria-label="First roll's target"
                placeholder="1"
                [maxLength]="maxFormula"
                [value]="first.target"
                (input)="updateDifficulty(i, { first: { ...first, target: valueOf($event) } })"
              />
            </div>
          }
        </li>
      } @empty {
        <li class="empty">No difficulties: every roll is judged as the targets say.</li>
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
      <button
        type="button"
        title="Chosen before a roll on the sheet; the first is used unless another is chosen"
        [disabled]="rules.difficulties.length >= maxDifficulties"
        (click)="addDifficulty()"
      >
        Add difficulty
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
      flex-direction: column;
      gap: var(--space-xs);
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    /* A level's confirmation and a difficulty's first roll, under it, set in from the name. */
    .row.check {
      padding-left: var(--space-lg);
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .confirm-toggle {
      flex: none;
      padding: var(--space-xs) var(--space-sm);
      font-size: var(--text-sm);
    }
    .confirm-toggle.active {
      border-color: var(--accent);
      color: var(--accent-text);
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
  protected readonly maxDifficulties = MAX_TEST_DIFFICULTIES;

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
    if (rules.levels.some((l) => !l.name.trim() && l.success === null)) {
      return 'Give a name to every level that only marks the roll.';
    }
    const unnamed = rules.levels.find((l) => !l.when.trim());
    if (unnamed) {
      return unnamed.name.trim()
        ? `Give the level ${unnamed.name.trim()} its condition.`
        : 'Give every level its condition.';
    }
    if (rules.levels.some((l) => unfinished(l.confirm))) {
      return "Give every level's confirmation a roll and a target.";
    }
    if (rules.difficulties.some((d) => !d.name.trim())) {
      return 'Give every difficulty a name.';
    }
    const names = rules.difficulties.map((d) => d.name.trim().toLowerCase());
    if (new Set(names).size < names.length) {
      return 'Two difficulties have the same name.';
    }
    if (rules.difficulties.some((d) => unfinished(d.first))) {
      return "Give every difficulty's first roll a roll and a target.";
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

  /** Gives the level a confirmation (a d20 against the value, confirmed by success), or takes it away. */
  protected toggleConfirm(index: number): void {
    const level = this.draft().levels[index];
    if (level.confirm) {
      const { name, when, success } = level;
      this.replaceLevel(index, { name, when, success });
    } else {
      this.updateLevel(index, { confirm: { roll: '', target: '' }, confirmedBy: 'SUCCESS' });
    }
  }

  private replaceLevel(index: number, level: TestLevel): void {
    this.update({ levels: this.draft().levels.map((l, i) => (i === index ? level : l)) });
  }

  protected updateDifficulty(index: number, change: Partial<TestDifficulty>): void {
    this.update({
      difficulties: this.draft().difficulties.map((d, i) =>
        i === index ? { ...d, ...change } : d,
      ),
    });
  }

  protected addDifficulty(): void {
    this.update({ difficulties: [...this.draft().difficulties, { name: '', target: '' }] });
  }

  protected removeDifficulty(index: number): void {
    this.update({ difficulties: this.draft().difficulties.filter((_, i) => i !== index) });
  }

  /** Gives the difficulty a roll that must succeed first, or takes it away. */
  protected toggleFirst(index: number): void {
    const difficulty = this.draft().difficulties[index];
    if (difficulty.first) {
      const { name, target } = difficulty;
      this.update({
        difficulties: this.draft().difficulties.map((d, i) => (i === index ? { name, target } : d)),
      });
    } else {
      this.updateDifficulty(index, { first: { roll: '', target: '' } });
    }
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
