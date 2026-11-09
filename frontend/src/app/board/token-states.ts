import { CampaignState, Participant, Token } from '../core/models';
import { IconName, stateIcon } from '../ui/icons';

/** A state a PC or NPC is in, as shown to the viewer. */
export interface ShownState {
  id: string;
  name: string;
  icon: IconName;
  /** Null when the state lasts until cleared, or the viewer is not told. */
  turnsLeft: number | null;
}

/** The token's states in the campaign's order; {@code showTurns} false leaves out how many turns they have left. */
export function shownStates(
  token: Token,
  campaignStates: readonly CampaignState[],
  showTurns: boolean,
): ShownState[] {
  const left = new Map(token.states.map((s) => [s.stateId, s.turnsLeft]));
  return campaignStates
    .filter((s): s is CampaignState & { id: string } => !!s.id && left.has(s.id))
    .map((s) => ({
      id: s.id,
      name: s.name,
      icon: stateIcon(s.icon),
      turnsLeft: showTurns ? (left.get(s.id) ?? null) : null,
    }));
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
