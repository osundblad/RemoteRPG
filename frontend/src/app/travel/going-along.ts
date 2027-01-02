import { totalHpWound } from '../board/state-badges';
import type { MapState, Token, TravelParty } from '../core/models';
import { byLabel, pcsOf, peopleIn, whose } from './parties';

/** Those of a party on a travel map who can come along to another map. */
export interface GoingAlong {
  readonly party: TravelParty;
  /** Who comes: the PCs, and then the NPCs, each by name. Never nobody. */
  readonly people: readonly Token[];
  /** How many are in the party, with those who are on the other map already or down. */
  readonly of: number;
  /** How many NPCs of those who come carry a light that is lit, to a dark map: the players may see it shine. */
  readonly lights: number;
}

/**
 * Who can come along from a travel map to another: those of the party that goes there, and those of each party of NPCs
 * in the same hex, without those on that map already and the NPCs at 0 hit points or below ({@code totalHpUsed}: the
 * campaign keeps Total HP), so that the dead do not come back. A party of which nobody can is left out, and nobody
 * goes along to a travel map, whose people are in its parties.
 */
export function goingAlong(
  maps: readonly MapState[],
  from: MapState,
  to: MapState,
  { party, hex }: { readonly party: TravelParty; readonly hex: number | null },
  totalHpUsed: boolean,
): GoingAlong[] {
  const { travel, tokens: kept } = from;
  if (!travel || to.travel) {
    return [];
  }
  const there = new Set(to.tokens.map(whose));
  const npcs = kept.filter(({ type }) => type === 'NPC').sort(byLabel);
  const people = [...pcsOf(maps, from), ...npcs];
  const comes = (who: Token) =>
    !there.has(whose(who)) && !(who.type === 'NPC' && totalHpWound(who, totalHpUsed)?.down);
  const patrols = travel.parties.filter(
    (other) => other.kind === 'NPC' && hex !== null && other.hex === hex,
  );
  return [party, ...patrols]
    .map((one) => {
      // A campaign file changed by hand may have a PC among NPCs, whom the players would see arrive
      const all = peopleIn(travel, one, one.kind === 'NPC' ? npcs : people, kept);
      const coming = all.filter(comes);
      const lit = coming.filter(({ type, light }) => to.dark && type === 'NPC' && light?.lit);
      return { party: one, people: coming, of: all.length, lights: lit.length };
    })
    .filter((one) => one.people.length);
}
