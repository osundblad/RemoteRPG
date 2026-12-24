import {
  Combat,
  CombatEntry,
  InitiativeDeck,
  InitiativeRules,
  NewCombatEntry,
  Token,
} from './models';
import { NUMBERED_ORDER } from './name-order';

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUITS = ['♣', '♦', '♥', '♠'];

/** How many cards the deck has: ten, or 52 and two Jokers. */
export function deckSize(deck: InitiativeDeck): number {
  return deck === 'ONE_TO_TEN' ? 10 : 54;
}

/** Every card of the deck, from the lowest: 1 to 10, or the deuce of clubs to the ace of spades and the Jokers. */
export function deckCards(deck: InitiativeDeck): number[] {
  return Array.from({ length: deckSize(deck) }, (_, i) => i + 1);
}

/**
 * A card as it is written, as the server numbers them: of ten, its number; of playing cards, 1 to 52 by rank and then
 * suit (1 the two of clubs, 52 the ace of spades) and 53 and 54 the Jokers.
 */
export function cardName(deck: InitiativeDeck, card: number): string {
  if (deck === 'ONE_TO_TEN') {
    return String(card);
  }
  if (card > 52) {
    return 'Joker';
  }
  return RANKS[Math.floor((card - 1) / 4)] + SUITS[(card - 1) % 4];
}

/**
 * The turn each entry is of its PC/NPC, for those with more than one a round (an entry and its extra turns), counted
 * in the order: 1 for the first of them. Entries of PCs/NPCs with one turn are left out.
 */
export function turnNumbers(entries: readonly CombatEntry[]): Map<string, number> {
  const byOwn = new Map<string, string[]>();
  for (const e of entries) {
    const own = e.extraOf ?? e.id;
    byOwn.set(own, [...(byOwn.get(own) ?? []), e.id]);
  }
  const numbers = new Map<string, number>();
  for (const ids of byOwn.values()) {
    if (ids.length > 1) {
      ids.forEach((id, i) => numbers.set(id, i + 1));
    }
  }
  return numbers;
}

/** The entry whose turn it is; null while gathering, between rounds, or during a turn the viewer may not know of. */
export function currentEntry(combat: Combat | null | undefined): CombatEntry | null {
  return combat?.entries.find((e) => e.id === combat.current) ?? null;
}

/** Whether the entry is still to have its turn this round: not acted, held or passed over. */
export function waiting(entry: CombatEntry): boolean {
  return !entry.acted && !entry.held && !entry.passed;
}

/**
 * The entry whose turn comes next, as the viewer can tell: the first after the current one still to act. Entries
 * whose tokens all are in a state that keeps them from acting may yet be passed over; the server decides.
 */
export function nextEntry(combat: Combat | null | undefined): CombatEntry | null {
  const current = currentEntry(combat);
  if (!combat || !current) {
    return null;
  }
  const after = combat.entries.slice(combat.entries.indexOf(current) + 1);
  return after.find(waiting) ?? null;
}

/**
 * The entries as the viewer's tracker shows them: a player's leaves out those of NPCs whose tokens it has not got (out
 * of sight); free entries always show, as the server sends only those the viewer may see. Each keeps only the tokens
 * the viewer has.
 */
export function shownEntries(combat: Combat, tokens: readonly Token[]): CombatEntry[] {
  const known = new Set(tokens.map((t) => t.id));
  return combat.entries
    .map((e) =>
      e.tokenIds.length ? { ...e, tokenIds: e.tokenIds.filter((id) => known.has(id)) } : e,
    )
    .filter((e) => e.label !== null || e.tokenIds.length > 0);
}

/** Whether the participant controls every PC of the entry, as the server decides who may end its turn. */
export function controls(
  entry: CombatEntry,
  tokens: readonly Token[],
  participantId: string | null,
): boolean {
  if (!participantId || entry.tokenIds.length === 0) {
    return false;
  }
  const byId = new Map(tokens.map((t) => [t.id, t]));
  return entry.tokenIds.every((id) => {
    const token = byId.get(id);
    return token?.type === 'PC' && token.ownerParticipantId === participantId;
  });
}

/** The entry's name: a free entry's label, or its PCs'/NPCs' names. */
export function entryName(entry: CombatEntry, tokens: readonly Token[]): string {
  if (entry.label !== null) {
    return entry.label;
  }
  const byId = new Map(tokens.map((t) => [t.id, t]));
  return entry.tokenIds.map((id) => byId.get(id)?.label ?? '?').join(', ');
}

/** The tokens of the entries, as the board draws rings around them. */
export function tokensOf(entry: CombatEntry | null): readonly string[] {
  return entry?.tokenIds ?? [];
}

/** A name without a number at its end: "Orc 2" and "Orc #3" are "Orc"; "Orc" has none, and stays apart. */
export function baseName(label: string): string | null {
  const match = /^(.*?)[\s#-]*\d+$/.exec(label.trim());
  return match && match[1] ? match[1].toLowerCase() : null;
}

/** A PC/NPC as the Start fight list has it: ticked, and the entry it is in. */
export interface FightChoice {
  token: Token;
  ticked: boolean;
  surprised: boolean;
  /** Its group's number, shared with the NPCs it shares a value with; its own when alone. */
  group: number;
}

/**
 * What Start fight offers: every PC/NPC on the map, PCs first, ticked when the players know of it (every PC, the NPCs
 * shown to them). With "one per name" NPCs called the same but for their number share a group, which the GM can change.
 */
export function fightChoices(tokens: readonly Token[], rules: InitiativeRules): FightChoice[] {
  const sorted = [...tokens].sort(
    (a, b) =>
      (a.type === b.type ? 0 : a.type === 'PC' ? -1 : 1) ||
      NUMBERED_ORDER.compare(a.label, b.label),
  );
  const groups = new Map<string, number>();
  return sorted.map((token, i) => {
    const base =
      token.type === 'NPC' && rules.npcsAlike === 'BY_NAME' ? baseName(token.label) : null;
    let group = i;
    if (base !== null) {
      const key = `${base}|${token.revealed}`;
      group = groups.get(key) ?? i;
      groups.set(key, group);
    }
    return { token, ticked: token.type === 'PC' || token.revealed, surprised: false, group };
  });
}

/** The entries Start fight sends: the ticked PCs/NPCs, those of a group together, surprised when any of them is. */
export function fightEntries(choices: readonly FightChoice[]): NewCombatEntry[] {
  const byGroup = new Map<number, FightChoice[]>();
  for (const choice of choices.filter((c) => c.ticked)) {
    byGroup.set(choice.group, [...(byGroup.get(choice.group) ?? []), choice]);
  }
  return [...byGroup.values()].map((members) => ({
    tokenIds: members.map((m) => m.token.id),
    surprised: members.some((m) => m.surprised),
  }));
}

/** What a fight's round is called, and its stage, for the tracker's heading. */
export function roundText(combat: Combat, round: number): string {
  switch (combat.stage) {
    case 'GATHERING':
      return `Round ${round}: initiative`;
    case 'ROUND_OVER':
      return `Round ${round} is over`;
    default:
      return `Round ${round}`;
  }
}
