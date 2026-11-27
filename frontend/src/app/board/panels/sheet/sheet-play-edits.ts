import { Signal, signal, WritableSignal } from '@angular/core';
import { errorText } from '../../../core/api-error';
import { CharacterSheet, Gear } from '../../../core/models';
import { SerialEdits } from '../../../core/serial-edits';
import { BoardActions } from '../../../pages/board/board-actions';
import { HP_SAVE_DELAY_MS, HpRow } from './sheet-hit-points';
import { TOTAL_HP_KEY } from './sheet-rows';
import { MIN_CURRENT_HP } from './sheet-rules';

/** A current HP not saved yet: of Total HP (locationId null) or of a hit location. */
interface PendingHp {
  locationId: string | null;
  value: number;
  /** The current HP saved when this was typed; when the saved value changes before it is saved, it is dropped. */
  base: number | undefined;
}

/** What the edits made in play work with: the sheet shown and whose it is, and where they say what went wrong. */
export interface SheetPlayContext {
  actions: BoardActions;
  /** The token whose sheet is shown; an answer for another one is not shown. */
  tokenId: Signal<string>;
  /** The sheet shown, which each change's answer replaces. */
  sheet: WritableSignal<CharacterSheet | null>;
  problems: WritableSignal<string[]>;
  notice: WritableSignal<string | null>;
  /** The GM's experience changes are held back from the player until granted. */
  isGm: Signal<boolean>;
  /** The HP rows the Hit points section shows, which Heal all sets to max. */
  hpRows: () => readonly HpRow[];
}

/**
 * The changes made to a sheet in play, outside Edit sheet: current HP (saved once it has not been changed for
 * {@link HP_SAVE_DELAY_MS}, or at once by Heal all), experience in skills, stats' temporary modifiers, gear on or
 * off and weapons' durability left (each saved at once, quick changes one after another in order). Each answer, the
 * sheet as stored, is shown while its token's sheet still is.
 */
export class SheetPlayEdits {
  /** Current HP changed here and not saved yet, by row key; they belong to {@link pendingTokenId}. */
  readonly pending = signal<ReadonlyMap<string, PendingHp>>(new Map());
  private pendingTokenId: string | null = null;
  /** Experience changed with + and -, by skill name. */
  readonly experience = new SerialEdits<string, number>();
  /** Stat modifiers changed with - and +, by stat id. */
  readonly modifiers = new SerialEdits<string, number>();
  /** What is left of weapons' durability, changed with - and +, by gear id. */
  readonly durabilities = new SerialEdits<string, number>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly actions: BoardActions;
  private readonly tokenId: Signal<string>;
  private readonly sheet: WritableSignal<CharacterSheet | null>;
  private readonly problems: WritableSignal<string[]>;
  private readonly notice: WritableSignal<string | null>;
  private readonly isGm: Signal<boolean>;
  private readonly hpRows: () => readonly HpRow[];

  constructor(context: SheetPlayContext) {
    ({
      actions: this.actions,
      tokenId: this.tokenId,
      sheet: this.sheet,
      problems: this.problems,
      notice: this.notice,
      isGm: this.isGm,
      hpRows: this.hpRows,
    } = context);
  }

  /** Another sheet is shown: the experience, modifiers and durability changed on the last one are forgotten. */
  clear(): void {
    this.experience.clear();
    this.modifiers.clear();
    this.durabilities.clear();
  }

  /** Turns a piece of the sheet's gear on or off at once. */
  async setGearActive(gearId: string, active: boolean): Promise<void> {
    const tokenId = this.tokenId();
    this.problems.set([]);
    try {
      const sheet = await this.actions.setSheetGearActive(tokenId, gearId, active);
      if (this.tokenId() === tokenId) {
        this.sheet.set(sheet);
      }
    } catch (e) {
      this.problems.set([errorText(e, 'Could not change the gear.')]);
    }
  }

  /**
   * Sets what is left of a weapon's durability at once; changes made quickly one after another are saved in order, each
   * from the value shown.
   */
  setDurability(weapon: Gear, durability: number): void {
    const tokenId = this.tokenId();
    this.problems.set([]);
    this.durabilities.set(weapon.id!, durability, async () => {
      try {
        const sheet = await this.actions.setSheetWeaponDurability(tokenId, weapon.id!, durability);
        if (this.tokenId() === tokenId) {
          this.sheet.set(sheet);
        }
      } catch (e) {
        this.problems.set([errorText(e, 'Could not change the durability.')]);
      }
    });
  }

  /** Keeps a changed current HP to save later; a value back at the stored one is nothing to save. */
  editHp(key: string, locationId: string | null, max: number, typed: string): void {
    const text = typed.trim();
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
        next.set(key, { locationId, value, base: stored });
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
  healAll(): void {
    const sheet = this.sheet();
    if (!sheet) {
      return;
    }
    const stored = new Map<string, number | undefined>([
      [TOTAL_HP_KEY, sheet.total?.current],
      ...sheet.locations.map((l) => [l.locationId, l.current] as const),
    ]);
    const rows = this.hpRows();
    const healed = new Map<string, PendingHp>();
    for (const row of [
      ...rows.filter((r) => r.locationId !== null),
      ...rows.filter((r) => r.locationId === null),
    ]) {
      if (stored.get(row.key) !== row.max) {
        healed.set(row.key, {
          locationId: row.locationId,
          value: row.max,
          base: stored.get(row.key),
        });
      }
    }
    this.problems.set([]);
    this.pendingTokenId = this.tokenId();
    this.pending.set(healed);
    void this.save();
  }

  /**
   * Someone else changed a current HP typed here and not saved yet (the GM's damage in the hit point figure, say): the
   * newer value stands, and what was typed before it is not saved over it.
   */
  dropOverriddenHp(sheet: CharacterSheet): void {
    const saved = (p: PendingHp) =>
      p.locationId === null
        ? sheet.total?.current
        : sheet.locations.find((l) => l.locationId === p.locationId)?.current;
    const pending = this.pending();
    const kept = new Map([...pending].filter(([, p]) => saved(p) === p.base));
    if (kept.size === pending.size) {
      return;
    }
    this.pending.set(kept);
    if (!kept.size) {
      clearTimeout(this.saveTimer);
      this.pendingTokenId = null;
    }
    this.notice.set(
      'The HP was changed by someone else meanwhile, so the HP typed here was not saved.',
    );
  }

  /** Saves the current HP changed here, if any. */
  async save(): Promise<void> {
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
        const sheet = await this.actions.setCurrentHp(tokenId, change.locationId, change.value);
        if (this.tokenId() === tokenId) {
          this.sheet.set(sheet);
        }
      } catch (e) {
        this.problems.set([errorText(e, 'Could not change the HP.')]);
      }
    }
  }

  /** The experience the buttons change: for the GM, what is held back from the player. */
  experienceOf(skill: CharacterSheet['skills'][number]): number {
    return (
      this.experience.edits().get(skill.name) ??
      (this.isGm() ? skill.heldExperience : skill.experience) ??
      0
    );
  }

  /**
   * Sets the experience in a skill (held, for the GM) at once; changes made quickly one after another are saved in
   * order.
   */
  changeExperience(skill: string, value: number): void {
    if (value < 0) {
      return;
    }
    const tokenId = this.tokenId();
    this.experience.set(skill, value, async () => {
      try {
        const sheet = await this.actions.setExperience(tokenId, skill, value);
        if (this.tokenId() === tokenId) {
          this.sheet.set(sheet);
        }
      } catch (e) {
        this.problems.set([errorText(e, 'Could not change the experience.')]);
      }
    });
  }

  /**
   * Sets the temporary modifier of a stat at once (0 takes it away); changes made quickly one after another are saved
   * in order.
   */
  setModifier(statId: string, modifier: number): void {
    const tokenId = this.tokenId();
    this.modifiers.set(statId, modifier, async () => {
      try {
        const sheet = await this.actions.setStatModifier(tokenId, statId, modifier);
        if (this.tokenId() === tokenId) {
          this.sheet.set(sheet);
        }
      } catch (e) {
        this.problems.set([errorText(e, 'Could not change the stat.')]);
      }
    });
  }
}
