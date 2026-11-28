import { entryName } from '../core/combat';
import { CampaignState, Combat, Participant, Token } from '../core/models';
import { IconName, stateIcon } from '../ui/icons';

/** A state a PC or NPC is in, as shown to the viewer. */
export interface ShownState {
  id: string;
  name: string;
  icon: IconName;
  /** Null when the state lasts until cleared, or the viewer is not told. */
  turnsLeft: number | null;
  /** The name of the fight's entry on whose turns its turns count down, when another's; missing else. */
  turnOf?: string;
}

/**
 * The token's states in the campaign's order; {@code showTurns} false leaves out how many turns they have left, and
 * on whose turns they count. {@code entryNames} names the fight's entries (see {@link fightEntryNames}).
 */
export function shownStates(
  token: Token,
  campaignStates: readonly CampaignState[],
  showTurns: boolean,
  entryNames: (entryId: string) => string | null = () => null,
): ShownState[] {
  const own = new Map(token.states.map((s) => [s.stateId, s]));
  return campaignStates
    .filter((s): s is CampaignState & { id: string } => !!s.id && own.has(s.id))
    .map((s) => {
      const state = own.get(s.id)!;
      const turnOf = showTurns && state.turnOf ? entryNames(state.turnOf) : null;
      return {
        id: s.id,
        name: s.name,
        icon: stateIcon(s.icon),
        turnsLeft: showTurns ? (state.turnsLeft ?? null) : null,
        ...(turnOf ? { turnOf } : {}),
      };
    });
}

/** The names of the entries of the map's fight by their ids, as the viewer knows them; none without a fight. */
export function fightEntryNames(
  combat: Combat | null | undefined,
  tokens: readonly Token[],
): (entryId: string) => string | null {
  return (entryId) => {
    const entry = combat?.entries.find((e) => e.id === entryId);
    return entry ? entryName(entry, tokens) : null;
  };
}

/** How many turns a state has left, and on whose turns when another's: "2 turns left on Orc 1's turns". */
export function shownTurnsText(state: ShownState): string | null {
  if (state.turnsLeft === null) {
    return null;
  }
  const left = turnsLeftText(state.turnsLeft);
  return state.turnOf ? `${left} on ${state.turnOf}'s turns` : left;
}

/** Who controls the token: GM, or the name of the player who does. */
export function controllerName(token: Token, participants: readonly Participant[]): string {
  if (!token.ownerParticipantId) {
    return 'GM';
  }
  return (
    participants.find((p) => p.id === token.ownerParticipantId)?.displayName ?? 'Player who left'
  );
}

export function turnsLeftText(turns: number): string {
  return `${turns} ${turns === 1 ? 'turn' : 'turns'} left`;
}
