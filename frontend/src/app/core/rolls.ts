import { Roll } from './models';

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
