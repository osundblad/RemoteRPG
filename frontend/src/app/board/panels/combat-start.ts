import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FightChoice, fightChoices, fightEntries } from '../../core/combat';
import { CombatCommands } from '../../core/commands/combat-commands';
import { InitiativeRules, NewCombatEntry, Token } from '../../core/models';
import { checkedOf, valueOf } from '../../ui/dom-events';
import { Icon } from '../../ui/icon';

/** A free entry being written: a name, a value or none, and whether the players see it. */
interface FreeEntry {
  label: string;
  value: string;
  hidden: boolean;
}

/** The longest name of a free entry, as the server takes it. */
const MAX_LABEL = 100;

/**
 * GM: who is in a fight, before it starts (Start fight) or as they join it (+ Add to fight). Every PC/NPC on the map
 * not in the fight yet is listed, ticked when the players know of it: every PC, and the NPCs shown to them; hidden NPCs
 * are listed unticked, and can be ticked. With the rules' "one per name", NPCs called the same but for their number
 * share a value and a turn, which Separate undoes. Surprised PCs/NPCs are ticked as such when the rules give surprise
 * an effect. Free entries, such as "Lair actions", get a name, a value or none (the GM types it later) and may be kept
 * from the players.
 */
@Component({
  selector: 'app-combat-start',
  imports: [Icon],
  template: `
    <form
      class="start"
      [attr.aria-label]="adding() ? 'Add to the fight' : 'Start a fight'"
      (submit)="$event.preventDefault(); submit()"
    >
      <h3>{{ adding() ? 'Add to the fight' : 'Start a fight' }}</h3>
      @if (groups().length) {
        <ul class="choices" aria-label="PCs and NPCs">
          @for (group of groups(); track group.id) {
            <li class="group" [class.shared]="group.members.length > 1">
              @if (group.members.length > 1) {
                <div class="shares">
                  <span>Share a value</span>
                  <button
                    type="button"
                    class="small"
                    title="Give each of them a value and a turn of their own"
                    (click)="separate(group.id)"
                  >
                    Separate
                  </button>
                </div>
              }
              @for (c of group.members; track c.token.id) {
                <div class="choice">
                  <label class="tick">
                    <input
                      type="checkbox"
                      [checked]="c.ticked"
                      (change)="update(c, { ticked: checkedOf($event) })"
                    />
                    <app-icon [name]="c.token.type === 'PC' ? 'pc' : 'npc'" [size]="12" />
                    <span class="ellipsis">{{ c.token.label }}</span>
                    @if (!c.token.revealed) {
                      <app-icon
                        name="eye-off"
                        [size]="12"
                        title="Hidden from the players: they do not see it in the fight either"
                      />
                    }
                  </label>
                  @if (surpriseCounts()) {
                    <label class="surprised" title="Surprised as the fight starts">
                      <input
                        type="checkbox"
                        [checked]="c.surprised"
                        [disabled]="!c.ticked"
                        (change)="update(c, { surprised: checkedOf($event) })"
                      />
                      Surprised
                    </label>
                  }
                </div>
              }
            </li>
          }
        </ul>
      } @else {
        <p class="hint">
          {{
            adding()
              ? 'Every PC and NPC on the map is in the fight.'
              : 'There are no PCs or NPCs on this map.'
          }}
        </p>
      }

      @for (free of free(); track $index) {
        <div class="free" role="group" aria-label="Free entry">
          <input
            type="text"
            class="label"
            placeholder="Lair actions"
            aria-label="Name of the free entry"
            [attr.maxlength]="maxLabel"
            [value]="free.label"
            (input)="updateFree($index, { label: valueOf($event) })"
          />
          <input
            type="number"
            class="value"
            step="1"
            placeholder="Value"
            aria-label="Its value"
            title="Its initiative value; leave it empty to type it later"
            [value]="free.value"
            (input)="updateFree($index, { value: valueOf($event) })"
          />
          <label title="Hidden from the players: they see neither it nor its turn">
            <input
              type="checkbox"
              [checked]="free.hidden"
              (change)="updateFree($index, { hidden: checkedOf($event) })"
            />
            Hidden
          </label>
          <button
            type="button"
            class="icon"
            aria-label="Remove the free entry"
            (click)="removeFree($index)"
          >
            <app-icon name="close" [size]="12" />
          </button>
        </div>
      }
      <button
        type="button"
        class="small"
        title="An entry of no PC/NPC, such as lair actions or a trap"
        (click)="addFree()"
      >
        + Free entry
      </button>

      <div class="actions">
        <button type="button" class="small" (click)="closed.emit()">Cancel</button>
        <button type="submit" class="small primary" [disabled]="!entries().length">
          {{ adding() ? 'Add' : 'Start fight' }}
        </button>
      </div>
    </form>
  `,
  styles: `
    .start {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      padding: var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      font-size: var(--text-sm);
    }
    h3 {
      margin: 0;
      font-size: var(--text-sm);
    }
    .choices {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      max-height: 14rem;
      overflow-y: auto;
    }
    .group.shared {
      padding: var(--space-2xs) var(--space-xs);
      border-left: 2px solid var(--accent);
    }
    .shares {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .choice,
    .free,
    .actions {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .tick {
      flex: 1 1 auto;
      min-width: 0;
      display: inline-flex;
      align-items: center;
      gap: var(--space-2xs);
    }
    .surprised {
      flex: none;
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .free .label {
      flex: 1 1 auto;
      min-width: 0;
    }
    .free .value {
      width: 4rem;
    }
    .hint {
      margin: 0;
      color: var(--muted);
    }
    .actions {
      justify-content: flex-end;
    }
  `,
})
export class CombatStart {
  /** The PCs and NPCs on the map. */
  readonly tokens = input.required<readonly Token[]>();
  /** The campaign's initiative rules. */
  readonly rules = input.required<InitiativeRules>();
  /** The tokens in the fight already: then this adds to it rather than starting one. */
  readonly inFight = input<readonly string[] | null>(null);
  /** Cancelled, or sent. */
  readonly closed = output();

  private readonly commands = inject(CombatCommands);
  protected readonly maxLabel = MAX_LABEL;
  protected readonly checkedOf = checkedOf;
  protected readonly valueOf = valueOf;

  protected readonly adding = computed(() => this.inFight() !== null);
  /** Surprise does something only when the rules say what. */
  protected readonly surpriseCounts = computed(
    () => !this.adding() && this.rules().surprise !== 'NOTHING',
  );

  protected readonly choices = signal<FightChoice[]>([]);
  protected readonly free = signal<FreeEntry[]>([]);

  constructor() {
    // The choices start over when the map's PCs/NPCs come or go, keeping what was ticked of those still there.
    effect(() => {
      const inFight = new Set(this.inFight() ?? []);
      const fresh = fightChoices(
        this.tokens().filter((t) => !inFight.has(t.id)),
        this.rules(),
      );
      const before = new Map(untracked(this.choices).map((c) => [c.token.id, c]));
      this.choices.set(
        fresh.map((c) => {
          const kept = before.get(c.token.id);
          return kept ? { ...c, ticked: kept.ticked, surprised: kept.surprised } : c;
        }),
      );
    });
  }

  /** The choices by group, in their order. */
  protected readonly groups = computed(() => {
    const groups = new Map<number, FightChoice[]>();
    for (const c of this.choices()) {
      groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
    }
    return [...groups].map(([id, members]) => ({ id, members }));
  });

  /** What Start (or Add) sends. */
  protected readonly entries = computed<NewCombatEntry[]>(() => [
    ...fightEntries(this.choices()),
    ...this.free()
      .filter((f) => f.label.trim())
      .map((f) => ({
        tokenIds: [],
        label: f.label.trim(),
        value: f.value.trim() === '' ? null : Math.trunc(Number(f.value)),
        hidden: f.hidden,
      }))
      .filter((f) => f.value === null || Number.isFinite(f.value)),
  ]);

  protected update(choice: FightChoice, change: Partial<FightChoice>): void {
    this.choices.update((all) =>
      all.map((c) => (c.token.id === choice.token.id ? { ...c, ...change } : c)),
    );
  }

  /** Gives each member of the group a group of its own. */
  protected separate(group: number): void {
    this.choices.update((all) =>
      all.map((c, i) => (c.group === group ? { ...c, group: all.length + i } : c)),
    );
  }

  protected addFree(): void {
    this.free.update((all) => [...all, { label: '', value: '', hidden: false }]);
  }

  protected updateFree(index: number, change: Partial<FreeEntry>): void {
    this.free.update((all) => all.map((f, i) => (i === index ? { ...f, ...change } : f)));
  }

  protected removeFree(index: number): void {
    this.free.update((all) => all.filter((_, i) => i !== index));
  }

  protected submit(): void {
    const entries = this.entries();
    if (!entries.length) {
      return;
    }
    if (this.adding()) {
      this.commands.add(entries);
    } else {
      this.commands.start(entries);
    }
    this.closed.emit();
  }
}
