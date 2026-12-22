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
