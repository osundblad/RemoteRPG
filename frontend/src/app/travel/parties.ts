import type { Token, TravelMap, TravelParty } from '../core/models';

/** How many parties a travel map may have, those of NPCs too, as the server's TravelParties. */
export const MAX_PARTIES = 20;

/** The party that has the PCs not in another: the first, which is always there. */
export function firstParty(travel: TravelMap): TravelParty {
  return travel.parties[0];
}

/** The parties of the players' PCs, the first one first. */
export function playerParties(travel: TravelMap): TravelParty[] {
  return travel.parties.filter((party) => party.kind === 'PLAYERS');
}

/** The party with the id; null when the map has none (any more). */
export function partyById(travel: TravelMap, id: string | null): TravelParty | null {
  return travel.parties.find((party) => party.id === id) ?? null;
}

/** What tells which party somebody is in. */
export type Traveler = Partial<Pick<Token, 'id' | 'characterId' | 'ownerParticipantId'>>;

/**
 * The party a PC or NPC is in: by its character, or, as the players are not told those, by its token when that is the
 * travel map's own ({@code kept}), and else by whose it is. A player with PCs in several parties that are only on other
 * maps so has all of them in one of those.
 */
export function partyOf(
  travel: TravelMap,
  who: Traveler,
  kept: readonly Token[] = [],
): TravelParty {
  const { id, characterId, ownerParticipantId } = who;
  const isKept = !characterId && !!id && kept.some((token) => token.id === id);
  return (
    travel.parties.find((party) =>
      characterId
        ? party.members.includes(characterId)
        : isKept
          ? !!party.tokens?.includes(id)
          : !!ownerParticipantId && !!party.players?.includes(ownerParticipantId),
    ) ?? firstParty(travel)
  );
}

/** Those of the PCs and NPCs that are in the party. */
export function peopleIn(
  travel: TravelMap,
  party: TravelParty,
  people: readonly Token[],
  kept: readonly Token[] = [],
): Token[] {
  return people.filter((who) => partyOf(travel, who, kept).id === party.id);
}

/** The parties with these, each in place of the one with its id, new ones last. */
export function withParties(
  parties: readonly TravelParty[],
  changed: readonly TravelParty[],
): TravelParty[] {
  const kept = parties.map((party) => changed.find((other) => other.id === party.id) ?? party);
  return [...kept, ...changed.filter((party) => !parties.some((other) => other.id === party.id))];
}

/** The parties with another, whose PCs leave those they were in. */
export function withAdded(parties: readonly TravelParty[], added: TravelParty): TravelParty[] {
  return caughtUp([...parties.map((party) => without(party, added.members)), added]);
}

/** The parties without one, whose PCs join the first: that is then as far on as the two were. */
export function withRemoved(parties: readonly TravelParty[], id: string): TravelParty[] {
  const gone = parties.find((party) => party.id === id);
  const rest = parties.filter((party) => party.id !== id);
  if (gone?.kind === 'PLAYERS') {
    rest[0] = { ...rest[0], behind: Math.min(rest[0].behind ?? 0, gone.behind ?? 0) };
  }
  return caughtUp(rest);
}

/** The parties with these characters in another than they were; the first has those in no other, so it lists none. */
export function withJoined(
  parties: readonly TravelParty[],
  characterIds: readonly string[],
  partyId: string,
): TravelParty[] {
  return parties.map((party, i) => {
    const left = without(party, characterIds);
    return i && party.id === partyId
      ? { ...left, members: [...left.members, ...characterIds] }
      : left;
  });
}

/** The parties with the one of the players' that has come furthest up with the in-game time, as the server has them. */
export function caughtUp(parties: readonly TravelParty[]): TravelParty[] {
  const least = Math.min(
    ...parties.filter((party) => party.kind === 'PLAYERS').map((party) => party.behind ?? 0),
  );
  return parties.map((party) =>
    party.kind === 'PLAYERS' && least ? { ...party, behind: (party.behind ?? 0) - least } : party,
  );
}

function without(party: TravelParty, characters: readonly string[]): TravelParty {
  return party.members.some((id) => characters.includes(id))
    ? { ...party, members: party.members.filter((id) => !characters.includes(id)) }
    : party;
}
