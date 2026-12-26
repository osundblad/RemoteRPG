import { Roll, RollResult } from './models';

/** The dice log keeps this many rolls, like the server. */
export const MAX_ROLLS = 200;

/**
 * The log with more rolls added: each roll once (the GM gets a public roll on both board topics), oldest first, at
 * most {@link MAX_ROLLS}, and without hidden rolls when {@code hideHidden} (the GM seeing the board as the players),
 * except those made in the player view.
 */
export function mergeRolls(
  current: readonly Roll[],
  added: readonly Roll[],
  hideHidden: boolean,
): Roll[] {
  const byId = new Map(current.map((r) => [r.id, r]));
  added.forEach((r) => byId.set(r.id, r));
  return [...byId.values()]
    .filter((r) => !(hideHidden && r.hidden && !r.preview))
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-MAX_ROLLS);
}

/** What a roll is for can be at most this long: the server refuses a longer one ({@code DiceRolls.MAX_LABEL}). */
const MAX_ROLL_LABEL = 80;

/**
 * What the log says a hit location roll is for, e.g. "Hit location of Orc (Ranged)". The name of the PC or NPC is
 * shortened in its middle where the whole would be too long, so that the note of which roll it is stays, and so does
 * the end of the name, where the number of one of several stands.
 */
export function hitLocationLabel(name: string, note: string): string {
  const before = 'Hit location of ';
  const room = MAX_ROLL_LABEL - before.length - note.length;
  if (name.length <= room) {
    return before + name + note;
  }
  const characters = [...name];
  const kept = room - 1; // beside the dots
  const end = asManyAsFit([...characters].reverse(), Math.floor(kept / 2))
    .reverse()
    .join('');
  const start = asManyAsFit(characters, kept - end.length).join('');
  return `${before}${start}…${end}${note}`;
}

/** The first of the characters that together are no longer than the room, none cut in two. */
function asManyAsFit(characters: readonly string[], room: number): string[] {
  let length = 0;
  const over = characters.findIndex((character) => (length += character.length) > room);
  return characters.slice(0, over < 0 ? characters.length : over);
}

/** A roll made this soon after the same one, in milliseconds, goes on under its heading. */
const CONTINUES_MS = 5000;
/** At most this many rolls stand under one heading, so that the name above them stays in view in a small log. */
const MOST_UNDER_ONE = 5;

/**
 * The ids of the rolls that go on under the heading of the one before them in the log: quick clicks on a die, the same
 * dice by the same person for the same thing, with nothing in between. Not hidden ones, each shown to the players on its
 * own; nor those with several results, whose lines would run together with the next's.
 */
export function continuedRolls(rolls: readonly Roll[]): ReadonlySet<string> {
  const continued = new Set<string>();
  let under = 1;
  rolls.forEach((roll, i) => {
    const before = rolls[i - 1];
    if (before && under < MOST_UNDER_ONE && continues(roll, before)) {
      continued.add(roll.id);
      under++;
    } else {
      under = 1;
    }
  });
  return continued;
}

function continues(roll: Roll, before: Roll): boolean {
  return (
    standsAlone(roll) &&
    standsAlone(before) &&
    roll.participantId === before.participantId &&
    roll.name === before.name &&
    !!roll.admin === !!before.admin &&
    (roll.tokenId ?? null) === (before.tokenId ?? null) &&
    (roll.label ?? null) === (before.label ?? null) &&
    roll.notation === before.notation &&
    new Date(roll.at).getTime() - new Date(before.at).getTime() <= CONTINUES_MS
  );
}

/** Whether it is a roll of one result that everybody sees. */
function standsAlone(roll: Roll): boolean {
  return !roll.note && !roll.hidden && !roll.pcs?.length && roll.results.length === 1;
}

/**
 * The card a result is, for a card drawn for initiative: a single part with its name and no dice or numbers; null for
 * a roll of the dice.
 */
export function cardDrawn(result: RollResult): string | null {
  const [part, ...others] = result.parts;
  return part && !others.length && part.label && !part.terms.length && !part.formula
    ? part.label
    : null;
}

/**
 * The total of a result as the log shows it: the card drawn ("K♠"), Success or Failure for a test, a formula's text,
 * or the number. A test rolled from a sheet that reached a level has it first: "Special, Success", or with the total
 * when there was nothing to succeed at ("Natural 20 (23)").
 */
export function outcomeOf(result: RollResult): string {
  const card = cardDrawn(result);
  if (card !== null) {
    return card;
  }
  const level = result.level || null;
  if (result.success != null) {
    const outcome = result.success ? 'Success' : 'Failure';
    return level ? `${level}, ${outcome}` : outcome;
  }
  const total = result.text ?? String(result.total);
  return level ? `${level} (${total})` : total;
}
