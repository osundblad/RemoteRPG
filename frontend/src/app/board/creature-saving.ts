import { inject, Injectable, signal } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { SheetCommands } from '../core/commands/sheet-commands';
import { errorText } from '../core/api-error';
import { CreatureLibrary } from '../core/creature-library';
import { formParts } from '../core/creature-form';
import { creatureNamed, libraryName } from '../core/creatures';
import { CharacterSheet, Creature, Token } from '../core/models';
import { sheetToYaml } from '../core/sheet-yaml';
import { NoticeService } from '../ui/notices';
import { LimitsService } from '../core/limits';

/** A creature to save under a name the library has already: replace that one, or save it under another name. */
export interface CreatureClash {
  creature: Creature;
  existing: Creature;
}

/**
 * Save to library (GM): keeps a PC's or NPC's sheet and look in the campaign's creature library, under its name
 * without its number ("Orc 3" is saved as Orc). The sheet becomes the creature's form as Download writes it, without
 * dice, at full health: max HP only, weapons at full durability, gear on or off as it is, no experience; states and
 * wounds stay with the token, and its description is the creature's. When the library has a creature of that name,
 * {@link clash} asks whether to replace it or save under another name.
 */
@Injectable({ providedIn: 'root' })
export class CreatureSaving {
  private readonly store = inject(BoardStore);
  private readonly sheets = inject(SheetCommands);
  private readonly library = inject(CreatureLibrary);
  /** What came of a save, told in a notice. */
  private readonly notices = inject(NoticeService);
  private readonly limits = inject(LimitsService).limits;

  /** The creature waiting for an answer about the one of its name, shown as a dialog on the board. */
  readonly clash = signal<CreatureClash | null>(null);

  /**
   * Saves the token as a creature: with its sheet as the panel shows it, or as the server has it when not given
   * (from the token's menu on the board).
   */
  async saveToken(token: Token, sheet?: CharacterSheet | null): Promise<void> {
    try {
      const shown = sheet ?? (await this.sheets.loadSheet(token.id));
      const creature = this.creatureOf(token, shown);
      const existing = creatureNamed(await this.library.load(), creature.name);
      if (existing) {
        this.clash.set({ creature, existing });
        return;
      }
      await this.write(creature);
    } catch (e) {
      this.notices.error(
        errorText(e, `Could not save ${libraryName(token.label)} to the library.`),
      );
    }
  }

  /** Replaces the library's creature of the same name with the one waiting. */
  replace(): Promise<void> {
    const clash = this.clash();
    this.clash.set(null);
    return clash ? this.write({ ...clash.creature, id: clash.existing.id }) : Promise.resolve();
  }

  /** Saves the creature waiting under another name; rejects with why the name is not taken, the dialog staying. */
  async saveAs(name: string): Promise<void> {
    const clash = this.clash();
    if (!clash) {
      return;
    }
    const creature = { ...clash.creature, name: name.trim() };
    await this.library.save({ saved: [creature], removed: [] });
    this.clash.set(null);
    this.saved(creature.name);
  }

  /** Drops the creature waiting. */
  cancel(): void {
    this.clash.set(null);
  }

  private async write(creature: Creature): Promise<void> {
    try {
      await this.library.save({ saved: [creature], removed: [] });
      this.saved(creature.name);
    } catch (e) {
      this.notices.error(errorText(e, `Could not save ${creature.name} to the library.`));
    }
  }

  private saved(name: string): void {
    this.notices.success(`Saved ${name} to the campaign (Campaign › Creatures).`);
  }

  /** The token as a creature: its sheet written as a sheet file, as Download gives it, without experience. */
  private creatureOf(token: Token, sheet: CharacterSheet): Creature {
    const board = this.store.board();
    // A token's name may be longer than a creature's: the end is cut off.
    const name = libraryName(token.label).slice(0, this.limits().creatureNameLength).trim();
    const fresh: CharacterSheet = {
      ...sheet,
      skills: sheet.skills.map((s) => ({ ...s, experience: 0, heldExperience: null })),
      // A new creature starts with full resources: only each character's own maximum is its own.
      resources: (sheet.resources ?? [])
        .filter((r) => board?.resources?.some((c) => c.id === r.id && c.ownMax))
        .map((r) => ({ ...r, current: r.max ?? 0 })),
    };
    const parts = board
      ? formParts(
          sheetToYaml(
            token.type,
            name,
            fresh,
            board.stats,
            board.skills,
            board.hitPoints,
            board.fields ?? [],
            {},
            board.resources ?? [],
          ),
        )
      : null;
    return {
      id: null,
      name,
      form: parts?.form ?? '',
      description: parts?.description ?? null,
      size: token.size ?? 1,
      color: token.color,
      imageId: token.imageId ?? null,
      source: null,
    };
  }
}
