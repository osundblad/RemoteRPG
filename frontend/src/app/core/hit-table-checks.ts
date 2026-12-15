import { inGrid, overlap } from './hit-figure';
import { HitLocation, HitLocationTable, RollRange } from './models';
import { MAX_DIE, MAX_LOCATIONS, MAX_NAME, MIN_DIE } from './rules-limits';

/**
 * The checks of a hit location table as it is edited, in a campaign's table dialog or a table project's page: what
 * keeps it from being saved, and which rolls hit no location.
 */

/** The server takes at most this many locations, names of at most this many characters, and dice with this many sides. */
export const MAX_HIT_LOCATIONS = MAX_LOCATIONS;
export const MAX_HIT_LOCATION_NAME = MAX_NAME;
export { MAX_DIE, MIN_DIE };

/** Whole numbers from {@code min} to {@code max}. */
export function inRange(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

/**
 * The rolls of the {@code die} of the hit roll at {@code index} that no location covers, as ranges such as "13-15".
 * Only the die's own rolls are looked at, so a range being typed (say "to 999999999") or a die too large to be allowed
 * costs no more than the largest die.
 */
export function uncoveredRolls(
  locations: readonly HitLocation[],
  index: number,
  die: number,
): string[] {
  die = Math.min(die, MAX_DIE);
  const covered = new Set<number>();
  for (const l of locations) {
    const range = l.rolls[index];
    if (!range) {
      continue;
    }
    for (let roll = Math.max(1, range.from); roll <= Math.min(die, range.to); roll++) {
      covered.add(roll);
    }
  }
  const ranges: string[] = [];
  let start: number | null = null;
  for (let roll = 1; roll <= die + 1; roll++) {
    const free = roll <= die && !covered.has(roll);
    if (free && start === null) {
      start = roll;
    } else if (!free && start !== null) {
      ranges.push(start === roll - 1 ? `${start}` : `${start}-${roll - 1}`);
      start = null;
    }
  }
  return ranges;
}

/**
 * Why a table cannot be saved, or null; {@code totalHp} tells whether its Total HP box counts. What is about one of
 * several hit rolls starts with the roll's name.
 */
export function tableProblem(table: HitLocationTable, totalHp: boolean): string | null {
  const several = table.rolls.length > 1;
  const of = (index: number) => (several ? `${table.rolls[index].name.trim()}: ` : '');
  const rollNames = new Set<string>();
  for (const [i, roll] of table.rolls.entries()) {
    const name = roll.name.trim();
    if (several && !name) {
      return 'Every hit roll needs a name.';
    }
    if (several && rollNames.has(name.toLowerCase())) {
      return `There are two hit rolls called ${name}.`;
    }
    rollNames.add(name.toLowerCase());
    if (!inRange(roll.die, MIN_DIE, MAX_DIE)) {
      return `${of(i)}The die must have from ${MIN_DIE} to ${MAX_DIE} sides.`;
    }
  }
  const names = new Set<string>();
  for (const l of table.locations) {
    const name = l.name.trim();
    if (!name) {
      return 'Every hit location needs a name.';
    }
    if (names.has(name.toLowerCase())) {
      return `There are two hit locations called ${name}.`;
    }
    names.add(name.toLowerCase());
    for (const [i, roll] of table.rolls.entries()) {
      const range = l.rolls[i];
      if (!range) {
        continue;
      }
      if (!inRange(range.from, 1, roll.die) || !inRange(range.to, 1, roll.die)) {
        return `${of(i)}The rolls of ${name} must be from 1 to ${roll.die}.`;
      }
      if (range.from > range.to) {
        return `${of(i)}The lowest roll of ${name} is above its highest.`;
      }
    }
  }
  const placed = table.locations.filter((l) => l.box);
  for (const [i, l] of placed.entries()) {
    if (!inGrid(l.box!)) {
      return `The box of ${l.name.trim()} is outside the figure.`;
    }
    const other = placed.slice(i + 1).find((o) => overlap(l.box!, o.box!));
    if (other) {
      return `The boxes of ${l.name.trim()} and ${other.name.trim()} overlap.`;
    }
  }
  const totalBox = totalHp ? table.totalBox : null;
  if (totalBox) {
    if (!inGrid(totalBox)) {
      return 'The box of Total HP is outside the figure.';
    }
    const other = placed.find((o) => overlap(totalBox, o.box!));
    if (other) {
      return `The boxes of Total HP and ${other.name.trim()} overlap.`;
    }
  }
  const rollBox = table.rollBox ?? null;
  if (rollBox) {
    if (!inGrid(rollBox)) {
      return 'The box of the roll button is outside the figure.';
    }
    const other = placed.find((o) => overlap(rollBox, o.box!));
    if (other) {
      return `The boxes of the roll button and ${other.name.trim()} overlap.`;
    }
    if (totalBox && overlap(rollBox, totalBox)) {
      return 'The boxes of Total HP and the roll button overlap.';
    }
  }
  for (const i of table.rolls.keys()) {
    const hit = table.locations
      .map((l) => ({ name: l.name.trim(), range: l.rolls[i] }))
      .filter((l): l is { name: string; range: RollRange } => !!l.range)
      .sort((a, b) => a.range.from - b.range.from);
    for (let k = 1; k < hit.length; k++) {
      if (hit[k].range.from <= hit[k - 1].range.to) {
        return `${of(i)}${hit[k - 1].name} and ${hit[k].name} share rolls.`;
      }
    }
  }
  return null;
}

/**
 * Why a table cannot be saved, or null: a name missing or taken by one of {@code otherNames} (ignoring case), or what
 * {@link tableProblem} finds; {@code totalHp} tells whether its Total HP box counts.
 */
export function hitTableProblem(
  table: HitLocationTable,
  otherNames: readonly string[],
  totalHp: boolean,
): string | null {
  const name = table.name.trim();
  if (!name) {
    return 'Every table needs a name.';
  }
  if (otherNames.some((n) => n.trim().toLowerCase() === name.toLowerCase())) {
    return `There are two tables called ${name}.`;
  }
  return tableProblem(table, totalHp);
}

/** The die of a table rolled for in one way, "D20"; the dice of several by name, "Melee D20, Ranged D6". */
export function diceText(table: HitLocationTable): string {
  return table.rolls.length === 1
    ? `D${table.rolls[0].die}`
    : table.rolls.map((r) => `${r.name} D${r.die}`).join(', ');
}

/** How many locations a table has: "1 location", "6 locations". */
export function locationsText(table: HitLocationTable): string {
  const n = table.locations.length;
  return n === 1 ? '1 location' : `${n} locations`;
}
