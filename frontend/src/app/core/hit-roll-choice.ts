import { Injectable, signal } from '@angular/core';
import { HitLocationTable } from './models';
import { isRecord } from './plain-values';
import { readJson, writeJson } from './storage';

/** Where the picks are kept: the name of the roll picked, by the table's id. */
const HIT_ROLL_KEY = 'rrpg.hitRolls';

/** A table's identity and hit rolls, all a pick needs. */
type Rolled = Pick<HitLocationTable, 'id' | 'rolls'>;

/**
 * The hit roll picked for each hit location table (melee, ranged, ...), shared by the board's hit point figure and the
 * sheets, so a pick in one shows in the others. Remembered in this browser (localStorage, shared by its tabs) by the
 * roll's name, so the figure opens on the roll last used; a table without a pick, or whose roll picked has since been
 * renamed or removed, uses its first.
 */
@Injectable({ providedIn: 'root' })
export class HitRollChoice {
  private readonly picks = signal<Record<string, string>>(readPicks());

  /** The index of the roll picked for the table: the one last picked, else 0 (also for a table not saved yet). */
  indexOf(table: Rolled | null | undefined): number {
    const name = table?.id ? this.picks()[table.id] : undefined;
    if (!table || name === undefined) {
      return 0;
    }
    const key = name.toLowerCase();
    return Math.max(
      0,
      table.rolls.findIndex((r) => r.name.trim().toLowerCase() === key),
    );
  }

  /** Picks the table's roll at {@code index}; a table not saved yet, or an index it has no roll at, is not kept. */
  pick(table: Rolled, index: number): void {
    const roll = table.rolls[index];
    if (!table.id || !roll) {
      return;
    }
    const picks = { ...this.picks(), [table.id]: roll.name.trim() };
    this.picks.set(picks);
    writeJson(HIT_ROLL_KEY, picks);
  }
}

/** The picks kept, leaving out what is not a roll's name (edited by hand, say). */
function readPicks(): Record<string, string> {
  const kept = readJson(HIT_ROLL_KEY, isRecord, {});
  return Object.fromEntries(
    Object.entries(kept).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}
